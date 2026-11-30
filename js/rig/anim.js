// Animation system for the procedural rigs.
//
// Model: a clip never rotates the arms. It places the musket and the two
// hand targets (in the chest's local frame) and animates the torso, head and
// legs. A two bone analytic IK then solves the shoulders, elbows and fists,
// so the hands are always exactly on the weapon or on the cartridge pouch.
//
// A clip is { name, duration, loop, fn(t, pose) }.
//
// Browser global `RigAnim`; also guarded for Node tooling consistency.

var RigAnim = (function () {
  var DOWN = new THREE.Vector3(0, -1, 0);
  var IDENTITY = new THREE.Quaternion();

  var _v1 = new THREE.Vector3();
  var _v2 = new THREE.Vector3();
  var _v3 = new THREE.Vector3();
  var _v4 = new THREE.Vector3();
  var _v5 = new THREE.Vector3();
  var _v6 = new THREE.Vector3();
  var _q1 = new THREE.Quaternion();
  var _q2 = new THREE.Quaternion();
  var _q3 = new THREE.Quaternion();
  var _q4 = new THREE.Quaternion();
  var _e1 = new THREE.Euler();
  // Dedicated temporaries for the IK solver: solveArm() reuses _v1.._v6, so
  // the hand targets must live in their own vectors.
  var _t1 = new THREE.Vector3();
  var _t2 = new THREE.Vector3();
  var _t3 = new THREE.Vector3();
  var _t4 = new THREE.Vector3();
  var _t5 = new THREE.Vector3();
  var _q5 = new THREE.Quaternion();
  var _q6 = new THREE.Quaternion();
  var FORWARD = new THREE.Vector3(0, 0, -1);

  function createSpring(value) {
    return { pos: value || 0, vel: 0 };
  }

  // Sub-stepped damped harmonic oscillator (unconditionally stable at low FPS).
  function stepSpring(spring, target, stiffness, damping, dt) {
    var remain = Math.min(Math.max(dt || 0, 0), 0.1);
    if (!spring || remain <= 0) return spring ? spring.pos : 0;
    var k = stiffness != null ? stiffness : 180;
    var d = damping != null ? damping : 20;
    var maxStep = 1 / 120;
    while (remain > 0) {
      var h = remain > maxStep ? maxStep : remain;
      var acc = (target - spring.pos) * k - spring.vel * d;
      spring.vel += acc * h;
      spring.pos += spring.vel * h;
      remain -= h;
    }
    if (!isFinite(spring.pos) || !isFinite(spring.vel)) {
      spring.pos = target;
      spring.vel = 0;
    }
    return spring.pos;
  }

  function ensureTmp() {
    // The temporaries are created eagerly, so nothing else is needed here.
  }

  // --- Pose ---------------------------------------------------------------
  // targets.rightMode / leftMode: 1 = the hand follows the musket, 0 = the
  // hand uses the free target. Values in between blend between the two, so a
  // reload can move a hand to the pouch and back without popping.
  function createPose(rig) {
    var bones = {};
    for (var i = 0; i < rig.boneNames.length; i++) {
      var n = rig.boneNames[i];
      bones[n] = { p: new THREE.Vector3(), q: new THREE.Quaternion() };
    }
    return {
      bones: bones,
      rig: rig,
      targets: {
        right: new THREE.Vector3(),
        left: new THREE.Vector3(),
        rightMode: 1,
        leftMode: 1,
      },
    };
  }

  function resetPose(pose, rig) {
    for (var i = 0; i < rig.boneNames.length; i++) {
      var n = rig.boneNames[i];
      var slot = pose.bones[n];
      if (!slot) continue;
      slot.p.copy(rig.rest[n].p);
      slot.q.copy(rig.rest[n].q);
    }
    var t = pose.targets;
    t.rightMode = 1;
    t.leftMode = 1;
    t.right.copy(rig.ik ? rig.ik.grip : ZERO);
    t.left.copy(rig.ik ? rig.ik.barrel : ZERO);
  }

  var ZERO = new THREE.Vector3();

  function applyHold(pose, rig) {
    if (!rig.hold) return;
    for (var name in rig.hold) {
      var slot = pose.bones[name];
      if (!slot) continue;
      slot.q.copy(rig.hold[name].q);
    }
  }

  function setEuler(pose, name, x, y, z) {
    var slot = pose.bones[name];
    if (!slot) return;
    _e1.set(x, y, z, 'XYZ');
    slot.q.setFromEuler(_e1);
  }

  // Rotates on top of whatever the pose already holds (sway, additive kicks).
  function addEuler(pose, name, x, y, z) {
    var slot = pose.bones[name];
    if (!slot) return;
    _e1.set(x, y, z, 'XYZ');
    _q2.setFromEuler(_e1);
    slot.q.multiply(_q2);
  }

  function setQuat(pose, name, q) {
    var slot = pose.bones[name];
    if (!slot) return;
    slot.q.copy(q);
  }

  function offsetPos(pose, name, x, y, z) {
    var slot = pose.bones[name];
    if (!slot) return;
    slot.p.x += x;
    slot.p.y += y;
    slot.p.z += z;
  }

  // Hands: mode 1 follows the musket, 0 uses the given free target.
  function setHand(pose, side, x, y, z) {
    var t = pose.targets;
    if (side === 'R') {
      t.rightMode = 0;
      t.right.set(x, y, z);
    } else {
      t.leftMode = 0;
      t.left.set(x, y, z);
    }
  }

  function setHandMode(pose, side, mode) {
    if (side === 'R') pose.targets.rightMode = mode;
    else pose.targets.leftMode = mode;
  }

  // --- Sampling -----------------------------------------------------------
  function sample(clip, time, pose, rig) {
    resetPose(pose, rig);
    applyHold(pose, rig);
    if (!clip) return pose;
    var t = clip.duration > 0 ? time % clip.duration : 0;
    if (clip.loop === false && time > clip.duration) t = clip.duration;
    if (typeof clip.fn === 'function') clip.fn(t, pose);
    return pose;
  }

  // Samples an additive delta clip starting from zero translation & identity
  // rotation so applyAdditive never doubles rest bone offsets or hold poses.
  function sampleAdditive(clip, time, delta, rig) {
    for (var i = 0; i < rig.boneNames.length; i++) {
      var n = rig.boneNames[i];
      var slot = delta.bones[n];
      if (!slot) continue;
      slot.p.set(0, 0, 0);
      slot.q.copy(IDENTITY);
    }
    if (!clip) return delta;
    var t = clip.duration > 0 ? time % clip.duration : 0;
    if (clip.loop === false && time > clip.duration) t = clip.duration;
    if (typeof clip.fn === 'function') clip.fn(t, delta);
    return delta;
  }

  function applyAdditive(base, delta, weight) {
    var w = weight != null ? Math.max(0, weight) : 1;
    var qw = Math.min(1, w);
    for (var name in delta.bones) {
      var slot = base.bones[name];
      if (!slot) continue;
      var d = delta.bones[name];
      if (qw < 1) {
        _q3.copy(IDENTITY).slerp(d.q, qw);
        slot.q.multiply(_q3);
      } else {
        slot.q.multiply(d.q);
      }
      slot.p.x += d.p.x * w;
      slot.p.y += d.p.y * w;
      slot.p.z += d.p.z * w;
    }
  }

  function blend(a, b, w, out) {
    var rig = out.rig || a.rig;
    for (var i = 0; i < rig.boneNames.length; i++) {
      var n = rig.boneNames[i];
      var pa = a.bones[n];
      var pb = b.bones[n];
      var po = out.bones[n];
      if (!pa || !pb || !po) continue;
      po.p.lerpVectors(pa.p, pb.p, w);
      po.q.copy(pa.q).slerp(pb.q, w);
    }
    out.targets.rightMode = a.targets.rightMode + (b.targets.rightMode - a.targets.rightMode) * w;
    out.targets.leftMode = a.targets.leftMode + (b.targets.leftMode - a.targets.leftMode) * w;
    out.targets.right.lerpVectors(a.targets.right, b.targets.right, w);
    out.targets.left.lerpVectors(a.targets.left, b.targets.left, w);
    return out;
  }

  // --- Two bone IK --------------------------------------------------------
  // Solves the shoulder, elbow and wrist so the hand lands on `target`, both
  // given in the chest's local frame.
  function solveArm(pose, rig, side, target, weaponDir, gripWeight) {
    var ik = rig.ik;
    if (!ik) return;
    var shoulder = side === 'R' ? ik.shoulderR : ik.shoulderL;
    var L1 = side === 'R' ? ik.L1R : ik.L1L;
    var L2 = side === 'R' ? ik.L2R : ik.L2L;

    _v1.copy(target).sub(shoulder);
    var d = _v1.length();
    if (d < 1e-5) {
      _v1.set(0, -1, 0);
      d = 0.001;
    } else {
      _v1.divideScalar(d);
    }
    var dc = Math.max(Math.abs(L1 - L2) + 0.02, Math.min((L1 + L2) * 0.995, d));

    // Adaptive elbow pole: flares slightly outward when the hand lifts toward
    // shoulder height (aiming, reloading, blocking, climbing) so arms never clip the ribcage.
    var lift = Math.max(0, Math.min(1, (target.y - (shoulder.y - 0.34)) / 0.36));
    var outX = (side === 'R' ? 1 : -1) * (0.26 + 0.22 * lift);
    _v2.set(outX, -1 + 0.18 * lift, 0.58 - 0.16 * lift).normalize();

    _v3.crossVectors(_v1, _v2);
    if (_v3.lengthSq() < 1e-8) _v3.set(1, 0, 0);
    else _v3.normalize();

    var cosA = (L1 * L1 + dc * dc - L2 * L2) / (2 * L1 * dc);
    var a = Math.acos(Math.max(-1, Math.min(1, cosA)));
    _q1.setFromAxisAngle(_v3, a);

    _v4.copy(_v1).applyQuaternion(_q1).normalize();
    _q2.setFromUnitVectors(DOWN, _v4);

    _v5.copy(shoulder).addScaledVector(_v4, L1);
    _v6.copy(target).sub(_v5);
    if (_v6.lengthSq() < 1e-8) _v6.copy(_v4);
    else _v6.normalize();
    _q3.setFromUnitVectors(DOWN, _v6);

    _q4.copy(_q2).invert().multiply(_q3);

    setQuat(pose, 'shoulder' + side, IDENTITY);
    setQuat(pose, 'upperArm' + side, _q2);
    setQuat(pose, 'forearm' + side, _q4);

    // Align the wrist subtly toward the weapon axis when gripping the stock/hilt.
    var gw = gripWeight != null ? Math.max(0, Math.min(1, gripWeight)) : 0;
    if (weaponDir && gw > 0.01 && pose.bones['hand' + side]) {
      _q5.setFromUnitVectors(DOWN, weaponDir);
      _q6.copy(_q3).invert().multiply(_q5);
      _q5.copy(IDENTITY).slerp(_q6, gw * (side === 'R' ? 0.28 : 0.14));
      setQuat(pose, 'hand' + side, _q5);
    } else if (pose.bones['hand' + side]) {
      setQuat(pose, 'hand' + side, IDENTITY);
    }
  }

  // Places the hands on the weapon (or on their free targets) and solves the
  // arms. Uses the live weapon bone position (`pose.bones.weapon.p`) so hand
  // IK always tracks offsets from slashes, reloads, heals and recoil.
  function solveArms(rig, pose) {
    var ik = rig.ik;
    if (!ik) return;
    var wq = pose.bones.weapon ? pose.bones.weapon.q : IDENTITY;
    var wp = pose.bones.weapon ? pose.bones.weapon.p : ik.weaponRest;

    var grip = _t1.copy(ik.grip).applyQuaternion(wq).add(wp);
    var barrel = _t2.copy(ik.barrel).applyQuaternion(wq).add(wp);

    var right = _t3.copy(pose.targets.right).lerp(grip, pose.targets.rightMode);
    var left = _t4.copy(pose.targets.left).lerp(barrel, pose.targets.leftMode);

    _t5.copy(FORWARD).applyQuaternion(wq).normalize();

    solveArm(pose, rig, 'R', right, _t5, pose.targets.rightMode);
    solveArm(pose, rig, 'L', left, _t5, pose.targets.leftMode);
  }

  function applyPose(rig, pose) {
    for (var i = 0; i < rig.boneNames.length; i++) {
      var n = rig.boneNames[i];
      var bone = rig.byName[n];
      var slot = pose.bones[n];
      if (!bone || !slot) continue;
      bone.position.copy(slot.p);
      bone.quaternion.copy(slot.q);
    }
  }

  // --- Animator -----------------------------------------------------------
  function Animator(rig, options) {
    options = options || {};
    this.rig = rig;
    this.pose = createPose(rig);
    this.current = createPose(rig);
    this.previous = createPose(rig);
    this.delta = createPose(rig);
    this.clip = null;
    this.prevClip = null;
    this.time = 0;
    this.prevTime = 0;
    this.fade = 1;
    this.fadeDur = options.fade != null ? options.fade : 0.14;
    this.speed = 1;
    this.onEnd = options.onEnd || null;
    this.additive = null;
    this.additiveTime = 0;
    this.additiveSpeed = 1;
    this.additiveWeight = 1;
  }

  Animator.prototype.play = function (clip, opts) {
    opts = opts || {};
    if (!clip) return this;
    if (this.clip === clip && !opts.restart) {
      if (opts.fade != null) this.fadeDur = opts.fade;
      return this;
    }
    this.prevClip = this.clip;
    this.prevTime = this.time;
    this.clip = clip;
    this.time = 0;
    this.fade = this.prevClip ? 0 : 1;
    this.fadeDur = opts.fade != null ? opts.fade : this.fadeDur;
    this.speed = opts.speed != null ? opts.speed : 1;
    this.onEnd = opts.onEnd || null;
    return this;
  };

  Animator.prototype.playAdditive = function (clip, weight, speed) {
    if (!clip) return this;
    this.additive = clip;
    this.additiveTime = 0;
    this.additiveWeight = weight != null ? weight : 1;
    this.additiveSpeed = speed != null ? speed : 1;
    return this;
  };

  Animator.prototype.stopAdditive = function () {
    this.additive = null;
    return this;
  };

  Animator.prototype.update = function (dt) {
    dt = Math.min(Math.max(dt || 0, 0), 0.1);
    if (this.clip) {
      this.time += dt * this.speed;
      if (this.clip.loop === false && this.time >= this.clip.duration) {
        this.time = this.clip.duration;
        if (this.onEnd) this.onEnd(this);
      }
    }
    if (this.prevClip) this.prevTime += dt;

    sample(this.clip, this.time, this.current, this.rig);
    if (this.prevClip && this.fade < 1) {
      sample(this.prevClip, this.prevTime, this.previous, this.rig);
      this.fade = Math.min(1, this.fade + dt / (this.fadeDur || 0.14));
      blend(this.previous, this.current, smooth(this.fade), this.pose);
    } else {
      this.fade = 1;
      for (var i = 0; i < this.rig.boneNames.length; i++) {
        var n = this.rig.boneNames[i];
        var src = this.current.bones[n];
        var dst = this.pose.bones[n];
        if (!src || !dst) continue;
        dst.p.copy(src.p);
        dst.q.copy(src.q);
      }
      this.pose.targets.rightMode = this.current.targets.rightMode;
      this.pose.targets.leftMode = this.current.targets.leftMode;
      this.pose.targets.right.copy(this.current.targets.right);
      this.pose.targets.left.copy(this.current.targets.left);
    }

    if (this.additive) {
      this.additiveTime += dt * this.additiveSpeed;
      if (this.additiveTime >= this.additive.duration) {
        this.additive = null;
      } else {
        sampleAdditive(this.additive, this.additiveTime, this.delta, this.rig);
        applyAdditive(this.pose, this.delta, this.additiveWeight);
      }
    }

    // The arms are solved last so they follow the final weapon transform.
    solveArms(this.rig, this.pose);
    applyPose(this.rig, this.pose);
    return this;
  };

  // --- Clip library -------------------------------------------------------
  function smooth(u) {
    if (u <= 0) return 0;
    if (u >= 1) return 1;
    return u * u * (3 - 2 * u);
  }

  // 0..1 ramp between two times.
  function ramp(t, t0, t1) {
    return smooth((t - t0) / Math.max(1e-6, t1 - t0));
  }

  function Clips() { }

  // Port arms: the musket carried across the body, muzzle up.
  var PORT_X = 1.05;
  var PORT_Y = 0.3;

  // Musket shouldered, pointing downrange.
  var AIM_X = 0.02;
  var AIM_Y = 0.05;

  Clips.idle = function () {
    return {
      name: 'idle',
      duration: 4.2,
      loop: true,
      fn: function (t, pose) {
        var b = Math.sin((t * Math.PI * 2) / 4.2);
        var b2 = Math.sin((t * Math.PI * 2) / 2.1 + 0.7);
        setEuler(pose, 'weapon', PORT_X + b * 0.012, PORT_Y + b2 * 0.02, 0);
        addEuler(pose, 'chest', 0.022 * b, 0.012 * b2, 0);
        addEuler(pose, 'head', -0.03 * b, 0.05 * b2, 0);
        offsetPos(pose, 'hips', 0, 0.004 * b, 0);
      },
    };
  };

  // Marching cycle; `power` scales the stride and the lean.
  Clips.walk = function (power) {
    var amp = power || 1;
    var period = 1.05 / Math.max(0.35, amp);
    return {
      name: 'walk',
      duration: period,
      loop: true,
      fn: function (t, pose) {
        var p = t * Math.PI * 2;
        var s = Math.sin(p);
        var c = Math.cos(p);
        var stride = 0.5 * amp;
        setEuler(pose, 'thighR', s * stride, 0, 0);
        setEuler(pose, 'thighL', -s * stride, 0, 0);
        var kneeR = Math.max(0, -Math.sin(p - 0.75)) * (0.9 * amp);
        var kneeL = Math.max(0, -Math.sin(p + Math.PI - 0.75)) * (0.9 * amp);
        setEuler(pose, 'shinR', kneeR, 0, 0);
        setEuler(pose, 'shinL', kneeL, 0, 0);
        setEuler(pose, 'footR', -s * 0.2 * amp + kneeR * 0.28, 0, 0);
        setEuler(pose, 'footL', s * 0.2 * amp + kneeL * 0.28, 0, 0);
        offsetPos(pose, 'hips', 0, Math.abs(c) * 0.035 * amp - 0.017 * amp, 0);
        setEuler(pose, 'hips', 0, -s * 0.11 * amp, 0);
        addEuler(pose, 'chest', 0.04 * amp, s * 0.07 * amp, 0);
        addEuler(pose, 'head', -0.035 * amp, -s * 0.05 * amp, 0);
        // The musket rides with the stride.
        setEuler(pose, 'weapon', PORT_X - s * 0.05 * amp, PORT_Y + s * 0.06 * amp, 0);
        offsetPos(pose, 'weapon', 0, c * 0.012 * amp, 0);
      },
    };
  };

  Clips.run = function () {
    return Clips.walk(1.55);
  };

  // Musket shouldered, aimed downrange.
  Clips.aim = function () {
    return {
      name: 'aim',
      duration: 3.6,
      loop: true,
      fn: function (t, pose) {
        var b = Math.sin(t * 1.9);
        setEuler(pose, 'weapon', AIM_X + b * 0.006, AIM_Y, 0);
        setEuler(pose, 'chest', 0, 0.14, 0);
        setEuler(pose, 'head', 0, -0.12, 0);
        addEuler(pose, 'chest', b * 0.012, 0, 0);
      },
    };
  };

  // Recoil kick, layered additively over whatever the soldier is doing.
  // Drives the weapon bone + torso so the IK solver pulls both arms back naturally.
  Clips.fire = function () {
    return {
      name: 'fire',
      duration: 0.45,
      loop: false,
      additive: true,
      fn: function (t, pose) {
        var attack = ramp(t, 0, 0.04);
        var decay = Math.exp(-9.5 * t);
        var kick = attack * decay;
        var settle = Math.sin(t * Math.PI * 3.5) * Math.exp(-7 * t) * 0.25;
        addEuler(pose, 'chest', -0.14 * kick + 0.04 * settle, 0.08 * kick, 0);
        addEuler(pose, 'head', 0.16 * kick, -0.04 * kick, 0);
        addEuler(pose, 'weapon', 0.46 * kick - 0.08 * settle, 0.04 * kick, 0);
        offsetPos(pose, 'weapon', 0, 0.025 * kick, 0.095 * kick);
        offsetPos(pose, 'hips', 0, -0.025 * kick, 0.02 * kick);
      },
    };
  };

  // Loading a flintlock: bite the cartridge, prime the pan, ram the charge.
  Clips.reload = function () {
    return {
      name: 'reload',
      duration: 2.6,
      loop: false,
      fn: function (t, pose) {
        var lower = ramp(t, 0.05, 0.5);
        var grab = ramp(t, 0.5, 0.9);
        var raise = ramp(t, 0.9, 1.3);
        var ram = ramp(t, 1.3, 1.95);
        var back = ramp(t, 1.95, 2.6);

        var tilt = lower * (1 - back);
        setEuler(pose, 'weapon', AIM_X + tilt * 0.85, AIM_Y + tilt * 0.3, 0);
        addEuler(pose, 'chest', -0.05 * tilt, 0.05 * tilt, 0);
        addEuler(pose, 'head', tilt * 0.2, 0, 0);

        // The right hand leaves the stock and digs the cartridge out of the
        // pouch worn on the left hip, then goes back to the stock.
        var atPouch = ramp(t, 0.45, 0.8) * (1 - ramp(t, 1.15, 1.5));
        setHandMode(pose, 'R', 1 - atPouch);
        if (atPouch > 0) {
          var ik = pose.rig.ik;
          setHand(pose, 'R', ik.pouch.x, ik.pouch.y - 0.05 * grab, ik.pouch.z);
        }

        // The left hand takes the ramrod and pushes the charge home.
        var push = ram * (1 - back);
        setHandMode(pose, 'L', 1 - push * 0.9);
        if (push > 0) {
          var ik2 = pose.rig.ik;
          setHand(pose, 'L', ik2.barrel.x, ik2.barrel.y - 0.03, ik2.barrel.z + push * 0.12);
        }
      },
    };
  };

  // Bayonet charge.
  Clips.melee = function () {
    return {
      name: 'melee',
      duration: 0.7,
      loop: false,
      fn: function (t, pose) {
        var wind = ramp(t, 0, 0.22);
        var thrust = ramp(t, 0.22, 0.38);
        var back = ramp(t, 0.38, 0.7);
        var push = thrust * (1 - back);
        setEuler(pose, 'weapon', AIM_X + wind * 0.5 - push * 0.35, AIM_Y - wind * 0.1, 0);
        setEuler(pose, 'chest', 0, 0.14 + wind * 0.12 - push * 0.1, 0);
        addEuler(pose, 'chest', -push * 0.18, 0, 0);
        addEuler(pose, 'head', wind * 0.08, 0, 0);
        offsetPos(pose, 'hips', 0, 0, push * 0.12);
        // The left hand slides forward on the barrel to drive the thrust.
        var ik = pose.rig.ik;
        setHandMode(pose, 'L', 1 - push * 0.85);
        if (push > 0) {
          setHand(pose, 'L', ik.barrel.x, ik.barrel.y, ik.barrel.z + push * 0.14);
        }
      },
    };
  };

  // Directional flinch when a round or parry lands.
  Clips.hit = function (side, critical) {
    var dir = side === -1 ? -1 : 1;
    var scale = critical ? 1.55 : 1.0;
    return {
      name: 'hit',
      duration: critical ? 0.46 : 0.36,
      loop: false,
      additive: true,
      fn: function (t, pose) {
        var snap = ramp(t, 0, 0.05) * Math.exp(-7.5 * t);
        addEuler(pose, 'chest', -0.18 * scale * snap, dir * 0.16 * scale * snap, dir * 0.08 * snap);
        addEuler(pose, 'head', -0.32 * scale * snap, -dir * 0.18 * scale * snap, dir * 0.12 * snap);
        addEuler(pose, 'weapon', 0.24 * scale * snap, dir * 0.18 * scale * snap, dir * 0.14 * snap);
        offsetPos(pose, 'weapon', dir * 0.04 * snap, 0.03 * snap, 0.05 * snap);
      },
    };
  };

  // Archetype 3rd-person clips: British officer saber stance/slash & rocketeer launch.
  Clips.officerIdle = function () {
    return {
      name: 'officerIdle',
      duration: 3.4,
      loop: true,
      fn: function (t, pose) {
        var b = Math.sin(t * 1.85);
        setEuler(pose, 'chest', -0.04 + 0.015 * b, -0.12, 0);
        setEuler(pose, 'head', 0.02, 0.10 + 0.04 * Math.sin(t * 0.9), 0);
        setEuler(pose, 'weapon', 0.88 + b * 0.04, -0.22, -0.18);
        offsetPos(pose, 'weapon', 0.06, 0.12 + b * 0.01, -0.08);
        setHandMode(pose, 'L', 0);
        setHand(pose, 'L', -0.20, -0.28, 0.04);
      },
    };
  };

  Clips.officerMelee = function () {
    return {
      name: 'officerMelee',
      duration: 0.68,
      loop: false,
      fn: function (t, pose) {
        var wind = ramp(t, 0, 0.22);
        var swing = ramp(t, 0.22, 0.40);
        var back = ramp(t, 0.40, 0.68);
        var act = 1 - back;
        var sweep = (swing - 0.35 * wind) * act;
        setEuler(pose, 'weapon', 0.95 + wind * 0.65 - swing * 1.35 * act, -0.35 + sweep * 1.15, -0.2 + sweep * 0.5);
        offsetPos(pose, 'weapon', 0.08 - sweep * 0.22, 0.18 - sweep * 0.14, -0.10 - sweep * 0.18);
        setEuler(pose, 'chest', -0.06 * wind + 0.14 * sweep, -0.22 * wind + 0.32 * sweep, 0);
        offsetPos(pose, 'hips', 0, 0, -0.10 * sweep);
        setHandMode(pose, 'L', 0);
        setHand(pose, 'L', -0.22, -0.24, 0.06);
      },
    };
  };

  Clips.rocketeerFire = function () {
    return {
      name: 'rocketeerFire',
      duration: 0.9,
      loop: false,
      fn: function (t, pose) {
        var lift = ramp(t, 0, 0.28);
        var hold = ramp(t, 0.28, 0.55);
        var back = ramp(t, 0.55, 0.9);
        var act = lift * (1 - back);
        setEuler(pose, 'chest', -0.16 * act, 0.18 * act, 0);
        setEuler(pose, 'head', 0.10 * act, -0.12 * act, 0);
        setEuler(pose, 'weapon', 0.65 + 0.35 * act, 0.45, 0);
        setHandMode(pose, 'R', 1 - act);
        if (act > 0) {
          setHand(pose, 'R', 0.16, 0.22 - 0.05 * hold, 0.16);
        }
      },
    };
  };

  // The knees go and the body folds. The physics ragdoll takes the body the
  // rest of the way down, so this clip only covers the first instant.
  Clips.death = function () {
    return {
      name: 'death',
      duration: 0.45,
      loop: false,
      fn: function (t, pose) {
        var buckle = ramp(t, 0, 0.22);
        var slump = ramp(t, 0.08, 0.45);
        setEuler(pose, 'thighR', -0.55 * buckle, 0, 0.08 * buckle);
        setEuler(pose, 'thighL', -0.42 * buckle, 0, -0.1 * buckle);
        setEuler(pose, 'shinR', 0.95 * buckle, 0, 0);
        setEuler(pose, 'shinL', 1.05 * buckle, 0, 0);
        offsetPos(pose, 'hips', 0, -0.16 * buckle, 0.04 * buckle);
        setEuler(pose, 'hips', 0.12 * buckle, 0.1 * buckle, 0);
        setEuler(pose, 'spine', -0.2 * slump, 0, 0.06 * slump);
        setEuler(pose, 'chest', -0.16 * slump, 0.06 * slump, 0);
        setEuler(pose, 'head', -0.22 * slump, 0.12 * slump, 0.08 * slump);
        // The musket slips from the hands.
        setEuler(pose, 'weapon', 0.5 * slump, 0.2 * slump, 0);
        offsetPos(pose, 'weapon', 0, -0.18 * slump, 0.04 * slump);
        setHandMode(pose, 'R', 1 - slump);
        setHandMode(pose, 'L', 1 - slump);
        if (slump > 0) {
          setHand(pose, 'R', 0.16, -0.46, 0.06);
          setHand(pose, 'L', -0.14, -0.48, 0.1);
        }
      },
    };
  };

  // Final resting pose of a corpse: arms hanging, musket on the ground.
  Clips.limp = function () {
    return {
      name: 'limp',
      duration: 1,
      loop: false,
      fn: function (t, pose) {
        var drop = ramp(t, 0, 0.3);
        setEuler(pose, 'thighR', -0.18 * drop, 0, 0.05 * drop);
        setEuler(pose, 'thighL', -0.12 * drop, 0, -0.07 * drop);
        setEuler(pose, 'shinR', 0.3 * drop, 0, 0);
        setEuler(pose, 'shinL', 0.36 * drop, 0, 0);
        offsetPos(pose, 'hips', 0, -0.1 * drop, 0);
        setEuler(pose, 'spine', -0.1 * drop, 0.04 * drop, 0);
        setEuler(pose, 'chest', -0.08 * drop, 0.04 * drop, 0);
        setEuler(pose, 'head', -0.12 * drop, 0.08 * drop, 0.05 * drop);
        setEuler(pose, 'weapon', 1.45 * drop, 0.25 * drop, 0);
        offsetPos(pose, 'weapon', 0.04 * drop, -0.52 * drop, 0.06 * drop);
        setHandMode(pose, 'R', 0);
        setHandMode(pose, 'L', 0);
        setHand(pose, 'R', 0.26, -0.54, 0.05);
        setHand(pose, 'L', -0.26, -0.54, 0.09);
      },
    };
  };

  // Artillery crew at its gun: musket held low across the body.
  Clips.kneel = function () {
    return {
      name: 'kneel',
      duration: 3.2,
      loop: true,
      fn: function (t, pose) {
        var b = Math.sin(t * 1.6);
        setEuler(pose, 'thighR', -1.35, 0, 0.22);
        setEuler(pose, 'thighL', -1.2, 0, -0.26);
        setEuler(pose, 'shinR', 1.9, 0, 0);
        setEuler(pose, 'shinL', 1.7, 0, 0);
        setEuler(pose, 'footR', 0.35, 0, 0);
        setEuler(pose, 'footL', 0.35, 0, 0);
        offsetPos(pose, 'hips', 0, -0.52, -0.06);
        setEuler(pose, 'hips', 0.24, 0.1, 0);
        setEuler(pose, 'chest', 0.22, 0, 0);
        addEuler(pose, 'chest', 0.02 * b, 0, 0);
        setEuler(pose, 'head', -0.18, 0, 0);
        setEuler(pose, 'weapon', 0.55 + b * 0.01, 0.55, 0);
      },
    };
  };

  // Third-person bandaging clip.
  Clips.heal = function () {
    return {
      name: 'heal',
      duration: 1.8,
      loop: false,
      fn: function (t, pose) {
        var raise = ramp(t, 0.0, 0.3);
        var back = ramp(t, 1.45, 1.8);
        var act = raise * (1 - back);
        setEuler(pose, 'weapon', PORT_X + 0.35 * act, PORT_Y + 0.4 * act, 0);
        addEuler(pose, 'chest', 0.14 * act, 0, 0);
        addEuler(pose, 'head', 0.2 * act, 0, 0);
        setHandMode(pose, 'L', 1 - act);
        setHandMode(pose, 'R', 1 - act);
        if (act > 0) {
          var ang = (t - 0.3) * Math.PI * 3.8;
          setHand(pose, 'L', -0.08, -0.08, -0.26);
          setHand(pose, 'R', -0.06 + Math.cos(ang) * 0.06, -0.06 + Math.sin(ang) * 0.05, -0.24);
        }
      },
    };
  };

  // --- First person viewmodel clips ---------------------------------------
  // The viewmodel rig lives in camera space: it is scaled down and offset so
  // the hands sit where the weapon is expected.
  function vmWeapon(pose, x, y, z) {
    setEuler(pose, 'weapon', x, y, z);
  }

  Clips.vmIdle = function () {
    return {
      name: 'vmIdle',
      duration: 4,
      loop: true,
      fn: function (t, pose) {
        var b = Math.sin(t * 1.5);
        // The musket rests angled across the lower right of the view: the
        // barrel points up and to the left, the stock sits near the camera.
        vmWeapon(pose, 0.12 + b * 0.012, 0.95, 0.2);
        addEuler(pose, 'chest', b * 0.01, 0, 0);
      },
    };
  };

  Clips.vmFire = function () {
    return {
      name: 'vmFire',
      duration: 0.38,
      loop: false,
      additive: true,
      fn: function (t, pose) {
        var attack = ramp(t, 0, 0.035);
        var decay = Math.exp(-10.5 * t);
        var k = attack * decay;
        var rebound = Math.sin(t * Math.PI * 5.2) * Math.exp(-9 * t) * 0.16;
        addEuler(pose, 'chest', -0.10 * k + 0.03 * rebound, 0.05 * k, 0);
        addEuler(pose, 'weapon', 0.42 * k - 0.10 * rebound, 0.04 * k, -0.04 * k);
        offsetPos(pose, 'weapon', 0.01 * k, 0.035 * k, 0.12 * k);
      },
    };
  };

  Clips.vmTrabucoFire = function () {
    return {
      name: 'vmTrabucoFire',
      duration: 0.48,
      loop: false,
      additive: true,
      fn: function (t, pose) {
        var attack = ramp(t, 0, 0.04);
        var decay = Math.exp(-7.6 * t);
        var k = attack * decay;
        var rebound = Math.sin(t * Math.PI * 4.0) * Math.exp(-7 * t) * 0.22;
        addEuler(pose, 'chest', -0.18 * k + 0.05 * rebound, 0.09 * k, -0.04 * k);
        addEuler(pose, 'weapon', 0.62 * k - 0.14 * rebound, 0.08 * k, -0.10 * k);
        offsetPos(pose, 'weapon', 0.025 * k, 0.06 * k, 0.19 * k);
      },
    };
  };

  Clips.vmHolster = function () {
    return {
      name: 'vmHolster',
      duration: 0.11,
      loop: false,
      fn: function (t, pose) {
        var k = ramp(t, 0, 0.11);
        vmWeapon(pose, 0.12 + 0.65 * k, 0.95 + 0.25 * k, 0.2 + 0.22 * k);
        offsetPos(pose, 'weapon', 0.04 * k, -0.26 * k, 0.06 * k);
        addEuler(pose, 'chest', 0.06 * k, 0, 0);
      },
    };
  };

  Clips.vmEquip = function (weaponKey) {
    var key = weaponKey || 'mosquete';
    return {
      name: 'vmEquip',
      duration: 0.16,
      loop: false,
      fn: function (t, pose) {
        var p = ramp(t, 0, 0.16);
        var inv = 1 - p;
        // Tiny authoritative overshoot as the weapon settles into the hands.
        var settle = Math.sin(p * Math.PI) * 0.035;
        if (key === 'sable') {
          vmWeapon(pose, 0.36 - 0.65 * inv + settle, 0.72 + 0.45 * inv, -0.25 - 0.55 * inv);
          offsetPos(pose, 'weapon', -0.02 + 0.10 * inv, 0.05 - 0.24 * inv + settle * 0.3, -0.05 + 0.08 * inv);
          setHandMode(pose, 'L', 0);
          setHand(pose, 'L', -0.16, -0.18, -0.22);
        } else if (key === 'trabuco') {
          vmWeapon(pose, 0.14 + 0.52 * inv - settle, 0.88 + 0.18 * inv, 0.16 + 0.22 * inv);
          offsetPos(pose, 'weapon', 0.01 + 0.04 * inv, 0.01 - 0.24 * inv + settle * 0.25, -0.02 + 0.06 * inv);
        } else {
          vmWeapon(pose, 0.12 + 0.48 * inv - settle, 0.95 + 0.22 * inv, 0.2 + 0.16 * inv);
          offsetPos(pose, 'weapon', 0.03 * inv, -0.22 * inv + settle * 0.25, 0.05 * inv);
        }
        addEuler(pose, 'chest', 0.05 * inv, -0.04 * inv, 0);
      },
    };
  };

  Clips.vmReloadPerfect = function () {
    return {
      name: 'vmReloadPerfect',
      duration: 0.26,
      loop: false,
      additive: true,
      fn: function (t, pose) {
        var snap = Math.sin(ramp(t, 0, 0.12) * Math.PI);
        var settle = ramp(t, 0.10, 0.26);
        addEuler(pose, 'weapon', -0.16 * snap + 0.04 * (1 - settle), -0.08 * snap, 0.14 * snap);
        offsetPos(pose, 'weapon', 0, 0.04 * snap, -0.045 * snap);
        addEuler(pose, 'chest', -0.035 * snap, 0, 0);
      },
    };
  };

  Clips.vmReloadJam = function () {
    return {
      name: 'vmReloadJam',
      duration: 0.34,
      loop: false,
      additive: true,
      fn: function (t, pose) {
        var env = ramp(t, 0, 0.04) * (1 - ramp(t, 0.22, 0.34));
        var shake = Math.sin(t * Math.PI * 16);
        addEuler(pose, 'weapon', 0.08 * env, 0.14 * shake * env, 0.22 * shake * env);
        offsetPos(pose, 'weapon', 0.035 * shake * env, -0.02 * env, 0.02 * env);
        addEuler(pose, 'chest', 0.04 * env, 0.03 * shake * env, 0);
      },
    };
  };

  // Dedicated blunderbuss (Trabuco) reload: lift flared bronze mouth upright,
  // pour powder, drop handful of heavy lead shot, tap stock to seat, cock lock.
  Clips.vmTrabucoReload = function () {
    return {
      name: 'vmTrabucoReload',
      duration: 2.0,
      loop: false,
      fn: function (t, pose) {
        var lift = ramp(t, 0.0, 0.26);
        var pour = ramp(t, 0.30, 0.80);
        var shot = ramp(t, 0.82, 1.28);
        var tap = Math.sin(ramp(t, 1.32, 1.62) * Math.PI);
        var back = ramp(t, 1.64, 2.0);
        var act = lift * (1 - back);

        vmWeapon(
          pose,
          0.14 + 0.62 * act - 0.12 * tap,
          0.88 - 0.36 * act,
          0.16 + 0.22 * act + 0.08 * tap
        );
        offsetPos(
          pose,
          'weapon',
          0.01 - 0.06 * act,
          0.01 - 0.07 * act + 0.055 * tap,
          -0.02 + 0.06 * act
        );
        addEuler(pose, 'chest', -0.04 * act + 0.03 * tap, 0.05 * act, 0);

        var rFree = ramp(t, 0.14, 0.32) * (1 - ramp(t, 1.58, 1.88));
        setHandMode(pose, 'R', 1 - rFree);
        if (rFree > 0) {
          var ik = pose.rig.ik;
          var rx = ik.pouch.x, ry = ik.pouch.y, rz = ik.pouch.z;
          if (t < 0.80) {
            rx = ik.pouch.x + (-0.04 - ik.pouch.x) * pour;
            ry = ik.pouch.y + (0.14 - ik.pouch.y) * pour;
            rz = ik.pouch.z + (-0.34 - ik.pouch.z) * pour;
          } else if (t < 1.32) {
            var dip = Math.sin(shot * Math.PI);
            rx = -0.04 + 0.05 * dip;
            ry = 0.14 - 0.10 * dip;
            rz = -0.34 + 0.06 * dip;
          } else {
            var kCock = ramp(t, 1.32, 1.58);
            rx = -0.04 + (0.08 - (-0.04)) * kCock;
            ry = 0.14 + (-0.04 - 0.14) * kCock;
            rz = -0.34 + (-0.18 - (-0.34)) * kCock;
          }
          setHand(pose, 'R', rx, ry, rz);
        }
      },
    };
  };

  // 4-stage flintlock reload:
  //   0.00..0.65: prime pan from cartridge pouch
  //   0.65..1.25: tilt muzzle upright and pour powder
  //   1.25..2.15: two visible ramrod plunges down the barrel
  //   2.15..2.60: settle back into ready posture
  Clips.vmReload = function () {
    return {
      name: 'vmReload',
      duration: 2.6,
      loop: false,
      fn: function (t, pose) {
        var intoPrime = ramp(t, 0.0, 0.3);
        var intoPour = ramp(t, 0.65, 0.95);
        var intoRam = ramp(t, 1.25, 1.45);
        var back = ramp(t, 2.15, 2.6);
        var active = intoPrime * (1 - back);

        // Tilt musket upright across the chest for powder + ramrod access
        var pitch = 0.12 + 0.23 * active + 0.36 * intoPour * (1 - back);
        var yaw = 0.95 - 0.1 * active - 0.3 * intoPour * (1 - back);
        var roll = 0.2 + 0.12 * active;
        vmWeapon(pose, pitch, yaw, roll);
        offsetPos(pose, 'weapon', -0.05 * intoPour * (1 - back), -0.06 * active, 0.05 * active);
        addEuler(pose, 'chest', -0.05 * active, 0.04 * active, 0);

        // Right hand animation through pouch -> pan -> muzzle -> 2 ramrod strokes
        var rFree = ramp(t, 0.15, 0.4) * (1 - ramp(t, 2.15, 2.5));
        setHandMode(pose, 'R', 1 - rFree);
        if (rFree > 0) {
          var ik = pose.rig.ik;
          var rx = ik.pouch.x, ry = ik.pouch.y, rz = ik.pouch.z;
          if (t < 0.65) {
            var kPrime = ramp(t, 0.3, 0.6);
            rx = ik.pouch.x + (0.06 - ik.pouch.x) * kPrime;
            ry = ik.pouch.y + (-0.02 - ik.pouch.y) * kPrime;
            rz = ik.pouch.z + (-0.18 - ik.pouch.z) * kPrime;
          } else if (t < 1.25) {
            var kPour = ramp(t, 0.65, 1.0);
            rx = 0.06 + (-0.06 - 0.06) * kPour;
            ry = -0.02 + (0.14 - (-0.02)) * kPour;
            rz = -0.18 + (-0.36 - (-0.18)) * kPour;
          } else {
            var stroke = Math.sin(((t - 1.25) / 0.9) * Math.PI * 2);
            var plunge = Math.max(0, stroke);
            rx = -0.06 + 0.02 * plunge;
            ry = 0.15 - 0.14 * plunge;
            rz = -0.36 + 0.08 * plunge;
          }
          setHand(pose, 'R', rx, ry, rz);
        }

        // Left hand stays braced on the fore-stock while ramming
        if (intoRam > 0 && back < 1) {
          var ik2 = pose.rig.ik;
          var lFree = intoRam * (1 - back) * 0.45;
          setHandMode(pose, 'L', 1 - lFree);
          setHand(pose, 'L', ik2.barrel.x - 0.03, ik2.barrel.y - 0.02, ik2.barrel.z + 0.04);
        }
      },
    };
  };

  // First-person healing animation: lower weapon, bring left forearm up and wrap bandage with right hand.
  Clips.vmHeal = function () {
    return {
      name: 'vmHeal',
      duration: 1.8,
      loop: false,
      fn: function (t, pose) {
        var raise = ramp(t, 0.0, 0.3);
        var back = ramp(t, 1.45, 1.8);
        var act = raise * (1 - back);

        // Lower weapon smoothly out of the way across the chest
        vmWeapon(pose, 0.12 + 0.45 * act, 0.95 + 0.22 * act, 0.2 + 0.15 * act);
        offsetPos(pose, 'weapon', 0.02 * act, -0.14 * act, 0.04 * act);
        addEuler(pose, 'chest', 0.04 * act, 0, 0);

        setHandMode(pose, 'L', 1 - act);
        setHandMode(pose, 'R', 1 - act);
        if (act > 0) {
          var ang = (t - 0.3) * Math.PI * 3.8;
          setHand(pose, 'L', -0.06, -0.04, -0.32);
          setHand(pose, 'R', -0.05 + Math.cos(ang) * 0.055, -0.03 + Math.sin(ang) * 0.045, -0.30);
        }
      },
    };
  };

  Clips.vmMelee = function () {
    return {
      name: 'vmMelee',
      duration: 0.65,
      loop: false,
      fn: function (t, pose) {
        var wind = ramp(t, 0, 0.2);
        var thrust = ramp(t, 0.2, 0.36);
        var back = ramp(t, 0.36, 0.65);
        var push = thrust * (1 - back);
        vmWeapon(pose, 0.12 + wind * 0.4 - push * 0.3, 0.95 - wind * 0.35, 0.2);
        addEuler(pose, 'chest', -push * 0.14, 0, 0);
      },
    };
  };

  Clips.vmSprint = function () {
    return {
      name: 'vmSprint',
      duration: 0.72,
      loop: true,
      fn: function (t, pose) {
        var p = (t / 0.72) * Math.PI * 2;
        var s = Math.sin(p);
        var c = Math.cos(p * 2);
        vmWeapon(pose, 0.52 + c * 0.04, 0.62 + s * 0.08, 0.18 - s * 0.06);
        offsetPos(pose, 'weapon', s * 0.025, c * 0.015 - 0.03, 0.02);
        addEuler(pose, 'chest', 0.06 + c * 0.015, s * 0.03, 0);
        offsetPos(pose, 'chest', s * 0.012, c * 0.018, 0);
      },
    };
  };

  Clips.vmAim = function () {
    return {
      name: 'vmAim',
      duration: 3,
      loop: true,
      fn: function (t, pose) {
        var b = Math.sin(t * 1.7);
        vmWeapon(pose, 0.10 + b * 0.006, 0.35, 0.1);
        // Shouldering the musket brings it to the middle of the view; the
        // chest slides sideways only, so the sleeves stay out of the frame.
        offsetPos(pose, 'chest', -0.30, -0.02, 0);
        addEuler(pose, 'chest', 0.012 * b, 0, 0);
      },
    };
  };

  // --- Saber (2) & Trabuco (3) viewmodel clips ----------------------------
  Clips.vmSabreIdle = function () {
    return {
      name: 'vmSabreIdle',
      duration: 3.4,
      loop: true,
      fn: function (t, pose) {
        var b = Math.sin(t * 1.8);
        var b2 = Math.sin(t * 0.9 + 0.5);
        vmWeapon(pose, 0.36 + b * 0.02, 0.72 + b2 * 0.018, -0.25 + b * 0.012);
        offsetPos(pose, 'weapon', -0.02, 0.05 + b * 0.008, -0.05);
        addEuler(pose, 'chest', 0.02 * b, -0.04, 0);
        setHandMode(pose, 'L', 0);
        setHand(pose, 'L', -0.16, -0.18, -0.22);
      },
    };
  };

  Clips.vmSabreSprint = function () {
    return {
      name: 'vmSabreSprint',
      duration: 0.68,
      loop: true,
      fn: function (t, pose) {
        var p = (t / 0.68) * Math.PI * 2;
        var s = Math.sin(p);
        var c = Math.cos(p * 2);
        vmWeapon(pose, 0.08 + c * 0.04, 0.98 + s * 0.12, -0.58 + s * 0.08);
        offsetPos(pose, 'weapon', 0.05 + s * 0.02, -0.07 + c * 0.018, -0.02);
        addEuler(pose, 'chest', 0.08, -0.08 + s * 0.05, 0);
        setHandMode(pose, 'L', 0);
        setHand(pose, 'L', -0.18, -0.16 + s * 0.03, -0.24);
      },
    };
  };

  // 3-step Qing saber combo:
  //   0 (default): diagonal downward cleave (top-right -> bottom-left)
  //   1 (or -1):   rising backhand slash (bottom-left -> top-right)
  //   2:           authoritative forward lunge thrust & horizontal follow-through
  Clips.vmSabreSlash = function (stepOrSide) {
    var step = stepOrSide === 2 ? 2 : (stepOrSide === -1 || stepOrSide === 1 ? 1 : 0);
    var dur = step === 2 ? 0.44 : 0.38;
    return {
      name: 'vmSabreSlash',
      duration: dur,
      loop: false,
      fn: function (t, pose) {
        if (step === 2) {
          var wind = ramp(t, 0, 0.12);
          var lunge = ramp(t, 0.12, 0.26);
          var rec = ramp(t, 0.26, dur);
          var act = 1 - rec;
          var drive = lunge * act;
          vmWeapon(
            pose,
            0.36 - 0.18 * wind - 0.38 * drive,
            0.72 - 0.45 * wind * (1 - lunge) + 0.15 * drive - 0.65 * drive * drive,
            -0.25 + 1.15 * drive
          );
          offsetPos(pose, 'weapon', -0.02 + 0.06 * wind - 0.18 * drive, 0.05 + 0.04 * wind - 0.05 * drive, -0.05 + 0.08 * wind - 0.28 * drive);
          addEuler(pose, 'chest', -0.10 * drive, 0.16 * drive, -0.04 * drive);
        } else if (step === 1) {
          var w1 = ramp(t, 0, 0.10);
          var s1 = ramp(t, 0.10, 0.23);
          var r1 = ramp(t, 0.23, dur);
          var a1 = 1 - r1;
          var sw1 = (s1 - 0.38 * w1) * a1;
          vmWeapon(
            pose,
            0.36 - 0.35 * w1 + 0.72 * sw1,
            0.72 + 0.68 * w1 - 1.48 * sw1,
            -0.25 - 0.85 * sw1
          );
          offsetPos(pose, 'weapon', -0.02 - 0.12 * w1 + 0.20 * sw1, 0.05 - 0.12 * w1 + 0.14 * sw1, -0.05 - 0.14 * sw1);
          addEuler(pose, 'chest', 0.05 * sw1, -0.16 * sw1, 0);
        } else {
          var w0 = ramp(t, 0, 0.11);
          var s0 = ramp(t, 0.11, 0.24);
          var r0 = ramp(t, 0.24, dur);
          var a0 = 1 - r0;
          var sw0 = (s0 - 0.35 * w0) * a0;
          vmWeapon(
            pose,
            0.36 + w0 * 0.52 - s0 * 1.05 * a0,
            0.72 - 0.58 * w0 + 1.42 * sw0,
            -0.25 + 0.78 * sw0
          );
          offsetPos(pose, 'weapon', -0.02 + 0.06 * w0 - 0.18 * sw0, 0.05 + 0.10 * w0 - 0.14 * sw0, -0.08 - 0.14 * sw0);
          addEuler(pose, 'chest', -0.09 * sw0, 0.15 * sw0, 0);
        }
        setHandMode(pose, 'L', 0);
        setHand(pose, 'L', -0.16, -0.18, -0.22);
      },
    };
  };

  Clips.vmSabreBlock = function () {
    return {
      name: 'vmSabreBlock',
      duration: 2.0,
      loop: true,
      fn: function (t, pose) {
        var b = Math.sin(t * 2.2);
        vmWeapon(pose, 0.12 + b * 0.01, -0.62, 0.95);
        offsetPos(pose, 'weapon', -0.16, 0.16, -0.12);
        offsetPos(pose, 'chest', -0.18, 0.0, 0);
        setHandMode(pose, 'L', 0);
        setHand(pose, 'L', -0.10, -0.06, -0.28);
      },
    };
  };

  Clips.vmSabreBlockHit = function () {
    return {
      name: 'vmSabreBlockHit',
      duration: 0.24,
      loop: false,
      additive: true,
      fn: function (t, pose) {
        var k = ramp(t, 0, 0.03) * Math.exp(-14 * t);
        var vib = Math.sin(t * Math.PI * 22) * Math.exp(-12 * t) * 0.05;
        addEuler(pose, 'weapon', 0.22 * k, -0.18 * k + vib, -0.24 * k);
        offsetPos(pose, 'weapon', 0.03 * k, -0.035 * k, 0.075 * k);
        addEuler(pose, 'chest', 0.08 * k, 0.06 * k, 0);
      },
    };
  };

  Clips.vmParryRiposte = function () {
    return {
      name: 'vmParryRiposte',
      duration: 0.34,
      loop: false,
      additive: true,
      fn: function (t, pose) {
        var k = ramp(t, 0, 0.035) * Math.exp(-9.5 * t);
        addEuler(pose, 'weapon', -0.42 * k, 0.56 * k, -0.34 * k);
        offsetPos(pose, 'weapon', 0.06 * k, 0.05 * k, -0.09 * k);
        addEuler(pose, 'chest', -0.08 * k, -0.16 * k, 0);
      },
    };
  };

  Clips.vmTrabucoIdle = function () {
    return {
      name: 'vmTrabucoIdle',
      duration: 3.6,
      loop: true,
      fn: function (t, pose) {
        var b = Math.sin(t * 1.6);
        vmWeapon(pose, 0.14 + b * 0.012, 0.88, 0.16);
        offsetPos(pose, 'weapon', 0.01, 0.01, -0.02);
        addEuler(pose, 'chest', b * 0.012, 0, 0);
      },
    };
  };

  Clips.vmTrabucoSprint = function () {
    return {
      name: 'vmTrabucoSprint',
      duration: 0.76,
      loop: true,
      fn: function (t, pose) {
        var p = (t / 0.76) * Math.PI * 2;
        var s = Math.sin(p);
        var c = Math.cos(p * 2);
        vmWeapon(pose, 0.42 + c * 0.04, 0.72 + s * 0.07, 0.24 - s * 0.05);
        offsetPos(pose, 'weapon', 0.01 + s * 0.02, -0.04 + c * 0.016, 0.02);
        addEuler(pose, 'chest', 0.06 + c * 0.015, s * 0.035, 0);
        offsetPos(pose, 'chest', s * 0.01, c * 0.016, 0);
      },
    };
  };

  Clips.vmTrabucoAim = function () {
    return {
      name: 'vmTrabucoAim',
      duration: 3.0,
      loop: true,
      fn: function (t, pose) {
        var b = Math.sin(t * 1.7);
        vmWeapon(pose, 0.12 + b * 0.006, 0.32, 0.08);
        offsetPos(pose, 'chest', -0.28, -0.03, 0);
        addEuler(pose, 'chest', 0.012 * b, 0, 0);
      },
    };
  };

  // --- 3rd-person ladder climbing clip -----------------------------------
  Clips.climb = function () {
    return {
      name: 'climb',
      duration: 0.9,
      loop: true,
      fn: function (t, pose) {
        var p = (t / 0.9) * Math.PI * 2;
        var s = Math.sin(p);
        setEuler(pose, 'weapon', 1.35, 0.25, 0.1);
        setEuler(pose, 'chest', 0.22, s * 0.08, 0);
        setEuler(pose, 'head', -0.25, 0, 0);
        setEuler(pose, 'thighR', -0.65 + s * 0.45, 0, 0.12);
        setEuler(pose, 'thighL', -0.65 - s * 0.45, 0, -0.12);
        setEuler(pose, 'shinR', 0.85 - s * 0.4, 0, 0);
        setEuler(pose, 'shinL', 0.85 + s * 0.4, 0, 0);
        setHandMode(pose, 'R', 0);
        setHandMode(pose, 'L', 0);
        setHand(pose, 'R', 0.22, 0.18 + s * 0.16, -0.26);
        setHand(pose, 'L', -0.22, 0.18 - s * 0.16, -0.26);
      },
    };
  };

  return {
    createSpring: createSpring,
    stepSpring: stepSpring,
    createPose: createPose,
    resetPose: resetPose,
    setEuler: setEuler,
    addEuler: addEuler,
    setQuat: setQuat,
    offsetPos: offsetPos,
    setHand: setHand,
    setHandMode: setHandMode,
    sample: sample,
    sampleAdditive: sampleAdditive,
    blend: blend,
    applyPose: applyPose,
    applyAdditive: applyAdditive,
    solveArms: solveArms,
    solveArm: solveArm,
    Animator: Animator,
    Clips: Clips,
    ramp: ramp,
    smooth: smooth,
  };
})();

if (typeof module !== 'undefined') module.exports = RigAnim;
