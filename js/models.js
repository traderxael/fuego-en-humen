// Low-poly model builders using THREE primitives only (no external assets).
// Browser global script exposing `Models`; optional Node guard for tooling.

var Models = (function () {
  var britishTemplate = null;
  var britishClips = null;
  var qingTemplate = null;
  var qingClips = null;
  var commanderTemplate = null;
  var commanderClips = null;
  var trabucoTemplate = null;
  var cannonTemplate = null;

  function mat(color) {
    return new THREE.MeshStandardMaterial({ color: color, roughness: 0.9, metalness: 0.0 });
  }

  function box(w, h, d, color, x, y, z) {
    var m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(color));
    m.position.set(x || 0, y || 0, z || 0);
    m.castShadow = true;
    m.receiveShadow = true;
    return m;
  }

  function cyl(rTop, rBottom, h, color, x, y, z, segments) {
    var m = new THREE.Mesh(
      new THREE.CylinderGeometry(rTop, rBottom, h, segments || 10),
      mat(color)
    );
    m.position.set(x || 0, y || 0, z || 0);
    m.castShadow = true;
    m.receiveShadow = true;
    return m;
  }

  function sphere(r, color, x, y, z) {
    var m = new THREE.Mesh(new THREE.SphereGeometry(r, 12, 10), mat(color));
    m.position.set(x || 0, y || 0, z || 0);
    m.castShadow = true;
    m.receiveShadow = true;
    return m;
  }

  function cone(r, h, color, x, y, z) {
    var m = new THREE.Mesh(new THREE.ConeGeometry(r, h, 12), mat(color));
    m.position.set(x || 0, y || 0, z || 0);
    m.castShadow = true;
    m.receiveShadow = true;
    return m;
  }

  function makeMusket() {
    var g = new THREE.Group();
    var barrel = cyl(0.03, 0.03, 1.5, 0x4a3421, 0, 0, -0.25, 8);
    barrel.rotation.x = Math.PI / 2;
    var stock = box(0.07, 0.12, 0.5, 0x6b4a2f, 0, -0.02, 0.45);
    g.add(barrel);
    g.add(stock);
    g.position.set(0.25, 1.25, 0.05);
    g.rotation.x = -0.15;
    return g;
  }

  function makeQingSoldier() {
    if (qingTemplate && typeof THREE.SkeletonUtils !== 'undefined') {
      return cloneRiggedTemplate(qingTemplate, qingClips, 'qing-soldier');
    }
    var g = new THREE.Group();
    // Blue robe: tapered body (cylinder) + shoulders
    g.add(cyl(0.22, 0.34, 1.05, 0x2e4a7a, 0, 0.55, 0, 12));
    g.add(box(0.5, 0.22, 0.3, 0x2e4a7a, 0, 1.08, 0));
    // Trousers / legs
    g.add(box(0.16, 0.5, 0.2, 0x1f3558, -0.12, 0.25, 0));
    g.add(box(0.16, 0.5, 0.2, 0x1f3558, 0.12, 0.25, 0));
    // Head
    g.add(sphere(0.16, 0xe8b98a, 0, 1.36, 0));
    // Conical hat: brim disc + cone
    var brim = cyl(0.42, 0.42, 0.04, 0xc2a878, 0, 1.48, 0, 14);
    var top = cone(0.26, 0.22, 0xc2a878, 0, 1.59, 0);
    g.add(brim);
    g.add(top);
    // Musket
    g.add(makeMusket());
    g.userData = { type: 'qing-soldier' };
    return g;
  }

  function makeQingCommander() {
    if (commanderTemplate && typeof THREE.SkeletonUtils !== 'undefined') {
      return cloneRiggedTemplate(commanderTemplate, commanderClips, 'qing-commander');
    }
    var g = makeQingSoldier();
    // Add crimson commander surcoat & gold chest ornament when falling back.
    g.add(box(0.52, 0.48, 0.33, 0x7c1814, 0, 0.92, 0));
    g.add(cyl(0.12, 0.12, 0.04, 0xd4a62a, 0, 0.96, -0.18, 12));
    g.userData = { type: 'qing-commander' };
    return g;
  }

  function fitToHeight(root, height) {
    root.updateMatrixWorld(true);
    var box = new THREE.Box3().setFromObject(root);
    var size = box.getSize(new THREE.Vector3());
    if (size.y > 1e-6) root.scale.multiplyScalar(height / size.y);
    root.updateMatrixWorld(true);
    box.setFromObject(root);
    var center = box.getCenter(new THREE.Vector3());
    root.position.x -= center.x;
    root.position.z -= center.z;
    root.position.y -= box.min.y;
    return root;
  }

  function findClipIn(clips, pattern) {
    if (!clips) return null;
    for (var i = 0; i < clips.length; i++) {
      if (pattern.test(clips[i].name)) return clips[i];
    }
    return null;
  }

  function findClip(pattern) {
    return findClipIn(britishClips, pattern);
  }

  function rootSpeed(clip) {
    if (!clip || !clip.duration) return 0;
    var tracks = clip.tracks || [];
    for (var i = 0; i < tracks.length; i++) {
      var track = tracks[i];
      if (track.name.indexOf('Hips') === -1 || !/\.position$/.test(track.name)) continue;
      var values = track.values;
      var min = Infinity;
      var max = -Infinity;
      for (var k = 2; k < values.length; k += 3) {
        min = Math.min(min, values[k]);
        max = Math.max(max, values[k]);
      }
      return (max - min) / clip.duration;
    }
    return 0;
  }

  // The clip advances the hips forward; the game already moves the pivot, so
  // keep only the vertical bob to avoid foot-slide + snap at loop.
  function stripRootMotion(clip) {
    var tracks = clip.tracks || [];
    for (var i = 0; i < tracks.length; i++) {
      var track = tracks[i];
      if (track.name.indexOf('Hips') === -1 || !/\.position$/.test(track.name)) continue;
      var values = track.values;
      var baseX = values[0];
      var baseZ = values[2];
      for (var k = 0; k < values.length; k += 3) {
        values[k] = baseX;
        values[k + 2] = baseZ;
      }
    }
  }

  var _mQ1 = new THREE.Quaternion();
  var _mQ2 = new THREE.Quaternion();
  var _mQ3 = new THREE.Quaternion();
  var _mQ4 = new THREE.Quaternion();
  var _mE1 = new THREE.Euler();

  var GLB_BONE_NAMES = [
    'Hips', 'Spine', 'Spine1', 'Spine2', 'Neck', 'Head',
    'LeftShoulder', 'LeftArm', 'LeftForeArm', 'LeftHand',
    'RightShoulder', 'RightArm', 'RightForeArm', 'RightHand',
    'LeftUpLeg', 'LeftLeg', 'RightUpLeg', 'RightLeg',
  ];

  function clampNum(v, lo, hi) {
    return v < lo ? lo : (v > hi ? hi : v);
  }

  function stepDampedSpring(spring, target, k, d, dt) {
    var remain = clampNum(dt || 0, 0, 0.1);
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

  function indexGlbBones(root) {
    var bones = {};
    var rest = {};
    if (!root || typeof root.traverse !== 'function') return { bones: bones, rest: rest };
    var want = {};
    for (var i = 0; i < GLB_BONE_NAMES.length; i++) want[GLB_BONE_NAMES[i]] = true;
    root.traverse(function (node) {
      if (node && node.name && want[node.name] && !bones[node.name]) {
        bones[node.name] = node;
        rest[node.name] = {
          p: node.position.clone(),
          q: node.quaternion.clone(),
        };
      }
    });
    return { bones: bones, rest: rest };
  }

  // Accumulates the model-space quaternion of a node relative to `root`
  // (excluding `root` itself, which carries the +Z -> -Z flip).
  function getNodeModelQuat(root, node, out) {
    out.identity();
    var cur = node;
    while (cur && cur !== root) {
      out.premultiply(cur.quaternion);
      cur = cur.parent;
    }
    return out;
  }

  // Applies an incremental rotation defined in model-aligned coordinates
  // (+Z forward, +Y up, -X right, +X left) to any Mixamo/GLB bone regardless
  // of its bind-pose local roll.
  function rotateBoneModelSpace(root, bone, rx, ry, rz) {
    if (!bone) return;
    if (Math.abs(rx) + Math.abs(ry) + Math.abs(rz) < 1e-5) return;
    getNodeModelQuat(root, bone.parent, _mQ1);
    _mE1.set(rx, ry, rz, 'XYZ');
    _mQ2.setFromEuler(_mE1);
    _mQ3.copy(_mQ1).invert().multiply(_mQ2).multiply(_mQ1);
    bone.quaternion.premultiply(_mQ3);
  }

  function setSoldierAction(anim, name, fade) {
    if (!anim || anim.current === name || !anim.actions[name]) return;
    var next = anim.actions[name];
    var previous = anim.current ? anim.actions[anim.current] : null;
    next.reset();
    next.enabled = true;
    next.setEffectiveWeight(1);
    next.play();
    if (previous && previous !== next) next.crossFadeFrom(previous, fade || 0.2, false);
    anim.current = name;
  }

  function createHybridOverlayState(root, clips) {
    var indexed = indexGlbBones(root);
    var tracked = {};
    if (Array.isArray(clips)) {
      for (var i = 0; i < clips.length; i++) {
        var tracks = clips[i] && clips[i].tracks ? clips[i].tracks : [];
        for (var j = 0; j < tracks.length; j++) {
          var tname = tracks[j] && tracks[j].name ? tracks[j].name : '';
          var dot = tname.indexOf('.');
          if (dot > 0) tracked[tname.slice(0, dot)] = true;
        }
      }
    }
    return {
      root: root,
      bones: indexed.bones,
      rest: indexed.rest,
      tracked: tracked,
      weights: { aim: 0, kneel: 0, climb: 0, reload: 0, melee: 0, stagger: 0 },
      fireKick: 0,
      meleePulse: 0,
      hitPulse: 0,
      hitSide: 1,
      hitCritical: false,
      hitParry: false,
      reloadPhase: 0,
      climbPhase: Math.random() * Math.PI * 2,
      cadenceJitter: 0.94 + Math.random() * 0.12,
      weaponKind: 'musket',
    };
  }

  function setupSoldierAnimWithClips(model, clips) {
    var hybrid = createHybridOverlayState(model, clips);
    if (!clips || !clips.length || typeof THREE.AnimationMixer !== 'function') {
      model.userData.anim = {
        mixer: null,
        actions: {},
        current: null,
        walkSpeed: 1.67,
        hybrid: hybrid,
      };
      return;
    }
    var walkClip = findClipIn(clips, /jogging/i) || findClipIn(clips, /walking/i);
    var idleClip = findClipIn(clips, /offensiveidle/i) || findClipIn(clips, /idle/i);
    var deathClip = findClipIn(clips, /dying|death/i);
    var mixer = new THREE.AnimationMixer(model);
    var actions = {};
    if (walkClip) actions.walk = mixer.clipAction(walkClip);
    if (idleClip) actions.idle = mixer.clipAction(idleClip);
    if (deathClip) actions.death = mixer.clipAction(deathClip);
    var current = null;
    if (actions.walk) {
      actions.walk.play();
      current = 'walk';
    } else if (actions.idle) {
      actions.idle.play();
      current = 'idle';
    }
    // Desynchronize march/idle phase across soldiers so squads move organically.
    var phaseSeed = Math.random() * 1.4;
    if (phaseSeed > 0) mixer.update(phaseSeed);

    model.userData.anim = {
      mixer: mixer,
      actions: actions,
      current: current,
      walkSpeed: walkClip && walkClip._rootSpeed > 0.1 ? walkClip._rootSpeed : 1.67,
      hybrid: hybrid,
    };
  }

  function setupSoldierAnim(model) {
    setupSoldierAnimWithClips(model, britishClips);
  }

  function getHybridState(model) {
    if (!model || !model.userData) return null;
    var anim = model.userData.anim;
    if (anim && anim.hybrid) return anim.hybrid;
    return null;
  }

  // Attaches a weapon directly to the GLB RightHand bone (with inverse root
  // scale so the weapon renders at true 1:1 meters), falling back gracefully
  // if the model has no humanoid skeleton.
  function attachWeaponToSoldier(visual, weaponMesh, kind) {
    if (!visual || !weaponMesh) return null;
    var h = getHybridState(visual);
    var hand = h && h.bones ? h.bones.RightHand : null;
    if (!hand && typeof visual.traverse === 'function') {
      visual.traverse(function (n) { if (!hand && n.name === 'RightHand') hand = n; });
    }
    if (hand) {
      var root = h && h.root ? h.root : visual;
      var rootScale = (root && root.scale && root.scale.x > 1e-4) ? root.scale.x : 1;
      var mount = new THREE.Group();
      mount.name = 'weapon-mount';
      // True historical ~1.45 m Brown Bess / saber proportion in world space.
      var weaponScale = 1.18 / rootScale;
      mount.scale.setScalar(weaponScale);
      mount.position.set(0, 0.05 / rootScale, 0.01 / rootScale);
      weaponMesh.position.set(0, 0.01, -0.04);
      weaponMesh.rotation.set(0, 0, 0);
      weaponMesh.scale.setScalar(1);
      mount.add(weaponMesh);
      hand.add(mount);
      visual.userData.weaponMount = mount;
      visual.userData.attachedWeapon = weaponMesh;
      if (h) h.weaponKind = kind || (weaponMesh.userData && weaponMesh.userData.type === 'officer-saber' ? 'saber' : 'musket');
      return mount;
    }
    visual.add(weaponMesh);
    weaponMesh.position.set(0.24, 1.08, -0.05);
    weaponMesh.rotation.set(0.72, 0, 0);
    weaponMesh.scale.setScalar(1);
    visual.userData.attachedWeapon = weaponMesh;
    return weaponMesh;
  }

  // Attaches a Qing rattan shield directly to the GLB LeftForeArm bone.
  function attachShieldToSoldier(visual, shieldMesh) {
    if (!visual || !shieldMesh) return null;
    var h = getHybridState(visual);
    var foreL = h && h.bones ? h.bones.LeftForeArm : null;
    if (!foreL && typeof visual.traverse === 'function') {
      visual.traverse(function (n) { if (!foreL && n.name === 'LeftForeArm') foreL = n; });
    }
    if (foreL) {
      var root = h && h.root ? h.root : visual;
      var rootScale = (root && root.scale && root.scale.x > 1e-4) ? root.scale.x : 1;
      var mount = new THREE.Group();
      mount.name = 'shield-mount';
      mount.scale.setScalar(1 / rootScale);
      mount.position.set(0.06 / rootScale, 0.11 / rootScale, 0.04 / rootScale);
      mount.rotation.set(0.2, Math.PI * 0.48, 0.1);
      shieldMesh.position.set(0, 0, 0);
      shieldMesh.rotation.set(0, 0, 0);
      mount.add(shieldMesh);
      foreL.add(mount);
      visual.userData.shieldMount = mount;
      return mount;
    }
    shieldMesh.position.set(0.3, 1.0, -0.2);
    shieldMesh.rotation.y = 0.3;
    visual.add(shieldMesh);
    return shieldMesh;
  }

  function triggerSoldierFire(visual) {
    var h = getHybridState(visual);
    if (!h) return false;
    h.fireKick = 1.0;
    return true;
  }

  function triggerSoldierMelee(visual) {
    var h = getHybridState(visual);
    if (!h) return false;
    h.meleePulse = 1.0;
    return true;
  }

  function triggerSoldierHit(visual, opts) {
    var h = getHybridState(visual);
    if (!h) return false;
    opts = opts || {};
    h.hitPulse = opts.parry ? 1.35 : (opts.critical ? 1.25 : 1.0);
    h.hitSide = opts.side === -1 ? -1 : 1;
    h.hitCritical = !!opts.critical;
    h.hitParry = !!opts.parry;
    return true;
  }

  function applyHybridPoseOverlay(anim, dt, speed, state, opts) {
    var h = anim && anim.hybrid;
    if (!h || !h.bones) return;
    opts = opts || {};
    var b = h.bones;
    var root = h.root;
    var w = h.weights;
    var lerpFast = Math.min(1, dt * 11);
    var lerpMed = Math.min(1, dt * 7);
    var dying = !!anim.dying;

    // Restore bones that have no active track (or when dt === 0 / no mixer)
    // so overlays never accumulate drift across frames.
    if (!dying) {
      for (var name in b) {
        if (!anim.mixer || dt <= 0 || !h.tracked[name]) {
          var r = h.rest[name];
          if (r) {
            b[name].position.copy(r.p);
            b[name].quaternion.copy(r.q);
          }
        }
      }
    }

    var isShoot = !dying && (state === 'shoot' || state === 'aim');
    var isReload = !dying && (state === 'reload' || !!opts.reloading);
    var isClimb = !dying && state === 'climb';
    var isMelee = !dying && state === 'melee';
    var isKneel = !dying && isShoot && !!opts.kneel;
    var arch = opts.archetype || 'rifleman';
    var isOfficer = arch === 'officer' || h.weaponKind === 'saber';
    var isMarine = arch === 'marine';
    var isRocketeer = arch === 'rocketeer';

    w.aim += ((isShoot && !isReload ? 1 : 0) - w.aim) * lerpFast;
    w.kneel += ((isKneel ? 1 : 0) - w.kneel) * lerpMed;
    w.climb += ((isClimb ? 1 : 0) - w.climb) * lerpFast;
    w.reload += ((isReload ? 1 : 0) - w.reload) * lerpMed;
    w.melee += ((isMelee ? 1 : 0) - w.melee) * lerpFast;

    if (h.fireKick > 0) h.fireKick = Math.max(0, h.fireKick - dt * 3.1);
    if (h.meleePulse > 0) h.meleePulse = Math.max(0, h.meleePulse - dt * 1.9);
    if (h.hitPulse > 0) h.hitPulse = Math.max(0, h.hitPulse - dt * (h.hitParry ? 0.95 : 2.8));

    if (dying) return;

    var aimPitch = clampNum(opts.aimPitch || 0, -0.45, 0.55);

    // 1. Archetype baseline posture (upright officer, aggressive charging marine)
    if (isMarine && speed > 0.35 && w.climb < 0.2) {
      rotateBoneModelSpace(root, b.Spine1, 0.12, 0, 0);
      rotateBoneModelSpace(root, b.Head, -0.10, 0, 0);
    } else if (isOfficer && w.melee < 0.2) {
      rotateBoneModelSpace(root, b.Spine2, -0.05, -0.14, 0);
      rotateBoneModelSpace(root, b.RightArm, -0.34, -0.12, -0.16);
      rotateBoneModelSpace(root, b.RightForeArm, -0.18, 0, 0);
    }

    // 2. Kneeling rank posture (riflemen taking knee behind firing line)
    if (w.kneel > 0.01) {
      var kn = w.kneel;
      if (b.Hips) b.Hips.position.y -= 0.38 * kn;
      rotateBoneModelSpace(root, b.RightUpLeg, -1.15 * kn, 0, -0.10 * kn);
      rotateBoneModelSpace(root, b.RightLeg, 1.55 * kn, 0, 0);
      rotateBoneModelSpace(root, b.LeftUpLeg, -0.85 * kn, 0, 0.14 * kn);
      rotateBoneModelSpace(root, b.LeftLeg, 1.25 * kn, 0, 0);
      rotateBoneModelSpace(root, b.Spine, 0.16 * kn, 0, 0);
    }

    // 3. Shouldered firing stance (calibrated on top of HumanSpOffensiveIdle
    // whose hands already sit near chest height) or rocketeer launch stance.
    if (w.aim > 0.01) {
      var a = w.aim;
      if (isRocketeer) {
        rotateBoneModelSpace(root, b.Spine2, -0.14 * a, 0.22 * a, 0);
        rotateBoneModelSpace(root, b.Head, 0.08 * a, -0.16 * a, 0);
        rotateBoneModelSpace(root, b.RightArm, -0.68 * a, 0.18 * a, -0.14 * a);
        rotateBoneModelSpace(root, b.RightForeArm, -0.26 * a, 0, 0);
      } else if (isOfficer) {
        rotateBoneModelSpace(root, b.Spine2, 0.04 * a, -0.22 * a, 0);
        rotateBoneModelSpace(root, b.RightArm, -0.45 * a, -0.14 * a, 0);
        rotateBoneModelSpace(root, b.RightForeArm, -0.16 * a, 0, 0);
      } else {
        rotateBoneModelSpace(root, b.Spine1, (0.04 - aimPitch * 0.22) * a, 0.20 * a, 0);
        rotateBoneModelSpace(root, b.Spine2, (0.04 - aimPitch * 0.38) * a, 0.22 * a, 0);
        rotateBoneModelSpace(root, b.Head, (-0.05 - aimPitch * 0.22) * a, -0.34 * a, 0.05 * a);
        rotateBoneModelSpace(root, b.RightArm, (-0.36 - aimPitch * 0.40) * a, -0.16 * a, 0.10 * a);
        rotateBoneModelSpace(root, b.RightForeArm, -0.22 * a, 0.20 * a, 0);
        rotateBoneModelSpace(root, b.LeftArm, (-0.34 - aimPitch * 0.35) * a, 0.26 * a, -0.12 * a);
        rotateBoneModelSpace(root, b.LeftForeArm, -0.18 * a, -0.16 * a, 0);
      }
    }

    // 4. Reload cycle (cartridge -> muzzle -> double ramrod plunge)
    if (w.reload > 0.01) {
      h.reloadPhase = (h.reloadPhase + dt * 0.58) % 1;
      var rl = w.reload;
      var ph = h.reloadPhase;
      var plunge = ph > 0.45 ? Math.max(0, Math.sin(((ph - 0.45) / 0.55) * Math.PI * 2)) : 0;
      rotateBoneModelSpace(root, b.Spine2, 0.10 * rl, 0.16 * rl, 0);
      rotateBoneModelSpace(root, b.Head, 0.22 * rl, -0.06 * rl, 0);
      rotateBoneModelSpace(root, b.LeftArm, -0.82 * rl, 0.24 * rl, 0);
      rotateBoneModelSpace(root, b.LeftForeArm, -0.45 * rl, 0, 0);
      var rLift = ph < 0.35 ? -0.35 : (-1.28 + plunge * 0.42);
      rotateBoneModelSpace(root, b.RightArm, rLift * rl, -0.18 * rl, 0);
      rotateBoneModelSpace(root, b.RightForeArm, (-0.52 - plunge * 0.35) * rl, 0.18 * rl, 0);
    } else {
      h.reloadPhase = 0;
    }

    // 5. Bayonet thrust / Officer saber slash
    if (w.melee > 0.01 || h.meleePulse > 0.01) {
      var mBase = w.melee;
      var u = 1 - h.meleePulse; // 0 -> 1 over strike duration
      var wind = h.meleePulse > 0 ? Math.sin(Math.min(1, u / 0.32) * Math.PI) * (u < 0.32 ? 1 : 0) : 0;
      var lunge = h.meleePulse > 0 ? Math.sin(clampNum((u - 0.22) / 0.48, 0, 1) * Math.PI) : 0;
      if (isOfficer) {
        rotateBoneModelSpace(root, b.Spine2, (0.08 * mBase - 0.16 * wind + 0.24 * lunge), (-0.35 * wind + 0.52 * lunge), 0);
        rotateBoneModelSpace(root, b.RightArm, (-0.95 * mBase - 0.85 * wind + 0.55 * lunge), (-0.38 * wind + 0.72 * lunge), -0.25 * lunge);
        rotateBoneModelSpace(root, b.RightForeArm, (-0.42 * mBase - 0.35 * wind + 0.28 * lunge), 0, 0);
      } else {
        rotateBoneModelSpace(root, b.Spine2, (0.14 * mBase - 0.12 * wind + 0.26 * lunge), (0.18 * mBase + 0.22 * wind - 0.28 * lunge), 0);
        rotateBoneModelSpace(root, b.RightArm, (-0.85 * mBase + 0.30 * wind - 0.45 * lunge), -0.14 * mBase, 0);
        rotateBoneModelSpace(root, b.RightForeArm, (-0.45 * mBase - 0.35 * wind + 0.45 * lunge), 0, 0);
        rotateBoneModelSpace(root, b.LeftArm, (-0.92 * mBase - 0.32 * lunge), 0.34 * mBase, 0);
      }
    }

    // 6. Ladder climbing (alternating high reaches & knee lifts)
    if (w.climb > 0.01) {
      h.climbPhase += dt * 7.2;
      var cl = w.climb;
      var s = Math.sin(h.climbPhase);
      rotateBoneModelSpace(root, b.Spine1, 0.22 * cl, s * 0.12 * cl, 0);
      rotateBoneModelSpace(root, b.Head, -0.34 * cl, 0, 0);
      rotateBoneModelSpace(root, b.RightArm, (-1.65 - 0.45 * s) * cl, 0, -0.16 * cl);
      rotateBoneModelSpace(root, b.RightForeArm, (-0.55 + 0.25 * s) * cl, 0, 0);
      rotateBoneModelSpace(root, b.LeftArm, (-1.65 + 0.45 * s) * cl, 0, 0.16 * cl);
      rotateBoneModelSpace(root, b.LeftForeArm, (-0.55 - 0.25 * s) * cl, 0, 0);
      rotateBoneModelSpace(root, b.RightUpLeg, (-0.75 + 0.48 * s) * cl, 0, 0);
      rotateBoneModelSpace(root, b.RightLeg, (0.95 - 0.42 * s) * cl, 0, 0);
      rotateBoneModelSpace(root, b.LeftUpLeg, (-0.75 - 0.48 * s) * cl, 0, 0);
      rotateBoneModelSpace(root, b.LeftLeg, (0.95 + 0.42 * s) * cl, 0, 0);
    }

    // 7. Additive fire recoil impulse
    if (h.fireKick > 0.01) {
      var fk = h.fireKick * h.fireKick;
      rotateBoneModelSpace(root, b.Spine2, -0.20 * fk, 0.10 * fk, 0);
      rotateBoneModelSpace(root, b.Head, -0.14 * fk, 0, 0);
      rotateBoneModelSpace(root, b.RightArm, -0.26 * fk, 0, 0);
    }

    // 8. Directional hit flinch & wide-open parry stagger
    if (h.hitPulse > 0.01) {
      var hp = Math.min(1, h.hitPulse);
      var side = h.hitSide || 1;
      if (h.hitParry) {
        rotateBoneModelSpace(root, b.Spine1, -0.28 * hp, -0.24 * hp, -0.10 * hp);
        rotateBoneModelSpace(root, b.Spine2, -0.24 * hp, -0.26 * hp, 0);
        rotateBoneModelSpace(root, b.Head, -0.32 * hp, 0.20 * hp, 0);
        rotateBoneModelSpace(root, b.RightArm, -0.95 * hp, -0.75 * hp, -0.55 * hp);
        rotateBoneModelSpace(root, b.LeftArm, -0.45 * hp, 0.45 * hp, 0.35 * hp);
      } else {
        var mult = h.hitCritical ? 1.6 : 1.0;
        rotateBoneModelSpace(root, b.Spine2, -0.22 * mult * hp, side * 0.20 * hp, side * 0.08 * hp);
        rotateBoneModelSpace(root, b.Head, -0.42 * mult * hp, -side * 0.24 * hp, side * 0.14 * hp);
        rotateBoneModelSpace(root, b.RightArm, 0.16 * hp, -side * 0.18 * hp, 0);
      }
    }

    // 9. Align the weapon mount anchored inside RightHand so the barrel/blade
    // always aims downrange when shooting and sweeps cleanly in melee while
    // physically riding the RightHand bone position at all times.
    var mount = root && root.userData ? root.userData.weaponMount : null;
    if (mount && b.RightHand) {
      var tx = 0.64;
      var ty = Math.PI + 0.36;
      var tz = -0.10;
      if (isOfficer) {
        tx = 0.78;
        ty = Math.PI - 0.16;
        tz = -0.15;
      }
      if (w.aim > 0.01) {
        var aimX = isOfficer ? 0.42 : aimPitch;
        var aimY = Math.PI;
        tx += (aimX - tx) * w.aim;
        ty += (aimY - ty) * w.aim;
        tz *= (1 - w.aim);
      }
      if (w.reload > 0.01) {
        tx += (0.98 - tx) * w.reload;
        ty += (Math.PI + 0.32 - ty) * w.reload;
        tz += (0.14 - tz) * w.reload;
      }
      if (w.melee > 0.01 || h.meleePulse > 0.01) {
        var mW = Math.max(w.melee, Math.min(1, h.meleePulse));
        var slashU = h.meleePulse > 0 ? Math.sin(clampNum((1 - h.meleePulse - 0.22) / 0.48, 0, 1) * Math.PI) : 0;
        var mX = isOfficer ? (0.45 - 1.15 * slashU) : (0.08 - 0.08 * slashU);
        var mY = isOfficer ? (Math.PI - 0.55 + 1.25 * slashU) : Math.PI;
        tx += (mX - tx) * mW;
        ty += (mY - ty) * mW;
        tz += ((isOfficer ? 0.55 * slashU : 0) - tz) * mW;
      }
      if (w.climb > 0.01) {
        tx += (1.28 - tx) * w.climb;
        ty += (Math.PI + 0.45 - ty) * w.climb;
        tz += (0.35 - tz) * w.climb;
      }
      tx += 0.38 * h.fireKick * h.fireKick;

      getNodeModelQuat(root, b.RightHand, _mQ1);
      _mE1.set(tx, ty, tz, 'YXZ');
      _mQ2.setFromEuler(_mE1);
      _mQ4.copy(_mQ1).invert().multiply(_mQ2);
      mount.quaternion.slerp(_mQ4, Math.min(1, Math.max(0.25, dt * 16)));
    }
  }

  function updateSoldierAnimation(model, dt, speed, state, opts) {
    var anim = model && model.userData && model.userData.anim;
    if (anim) {
      if (anim.mixer) {
        anim.mixer.update(dt);
        if (!anim.dying) {
          var desired = (speed > 0.35 && state !== 'shoot' && state !== 'reload') ? 'walk' : 'idle';
          if (!anim.actions[desired]) desired = anim.actions.walk ? 'walk' : (anim.actions.idle ? 'idle' : null);
          if (desired) {
            if (desired === 'walk' && anim.actions.walk) {
              var natural = anim.walkSpeed || 1.67;
              var jitter = anim.hybrid ? anim.hybrid.cadenceJitter : 1;
              var scale = (speed > 0.1 ? speed / natural : 1) * jitter;
              anim.actions.walk.setEffectiveTimeScale(clampNum(scale, 0.65, 1.85));
            }
            setSoldierAction(anim, desired, 0.18);
          }
        }
      }
      applyHybridPoseOverlay(anim, dt || 0, speed || 0, state || 'idle', opts);
    }
    // Legacy fallback only when no GLB RightHand weapon mount is present.
    var w = model && model.userData && !model.userData.weaponMount ? model.userData.attachedWeapon : null;
    if (w && (!anim || !anim.dying)) {
      var targetX = state === 'shoot' ? 0 : (state === 'melee' ? 0.25 : 0.72);
      var targetZ = state === 'melee' ? -0.24 : 0.03;
      w.rotation.x += (targetX - w.rotation.x) * Math.min(1, (dt || 0) * 10);
      w.position.z += (targetZ - w.position.z) * Math.min(1, (dt || 0) * 10);
    }
  }

  function playSoldierDeath(model) {
    var anim = model && model.userData && model.userData.anim;
    if (!anim) return false;
    anim.dying = true;
    var death = anim.actions && anim.actions.death;
    if (!death) {
      if (anim.mixer) anim.mixer.stopAllAction();
      return false;
    }
    if (typeof THREE.LoopOnce !== 'undefined') death.setLoop(THREE.LoopOnce, 1);
    death.clampWhenFinished = true;
    death.reset();
    death.enabled = true;
    death.setEffectiveWeight(1);
    death.play();
    var previous = anim.current ? anim.actions[anim.current] : null;
    if (previous && previous !== death) death.crossFadeFrom(previous, 0.15, false);
    anim.current = 'death';
    return true;
  }

  function stopSoldierAnimation(model) {
    var anim = model && model.userData && model.userData.anim;
    if (anim && anim.mixer) anim.mixer.stopAllAction();
  }

  function loadRiggedCharacter(url, height, onLoaded, label) {
    if (typeof THREE === 'undefined' || !THREE.GLTFLoader || !url) return false;
    var loader = new THREE.GLTFLoader();
    loader.load(url, function (gltf) {
      var root = gltf.scene;
      root.rotation.y = Math.PI; // exported model faces +Z; game forward is -Z
      fitToHeight(root, height || 1.92);
      var clips = gltf.animations || [];
      for (var i = 0; i < clips.length; i++) {
        var clip = clips[i];
        clip._rootSpeed = rootSpeed(clip);
        if (/jogging|walking/i.test(clip.name)) stripRootMotion(clip);
      }
      if (typeof onLoaded === 'function') onLoaded(root, clips);
    }, undefined, function (error) {
      if (typeof console !== 'undefined') console.warn('No se pudo cargar el modelo ' + (label || url) + ':', error);
      if (typeof onLoaded === 'function') onLoaded(null, []);
    });
    return true;
  }

  function loadBritishSoldierModel(url, onReady) {
    loadRiggedCharacter(url, 1.92, function (root, clips) {
      if (!root) return;
      britishClips = clips;
      britishTemplate = root;
      if (typeof onReady === 'function') onReady(root);
    }, 'británico GLB');
  }

  function loadQingSoldierModels(soldierUrl, commanderUrl, onReady) {
    var pending = (soldierUrl ? 1 : 0) + (commanderUrl ? 1 : 0);
    if (!pending) {
      if (typeof onReady === 'function') onReady();
      return;
    }
    function step() {
      pending--;
      if (pending <= 0 && typeof onReady === 'function') onReady();
    }
    if (soldierUrl) {
      loadRiggedCharacter(soldierUrl, 1.88, function (root, clips) {
        if (root) {
          qingTemplate = root;
          qingClips = clips;
        }
        step();
      }, 'Qing GLB');
    }
    if (commanderUrl) {
      loadRiggedCharacter(commanderUrl, 1.98, function (root, clips) {
        if (root) {
          commanderTemplate = root;
          commanderClips = clips;
        }
        step();
      }, 'comandante Qing GLB');
    }
  }

  function hasBritishModel() {
    return !!britishTemplate;
  }

  function hasQingModel() {
    return !!qingTemplate;
  }

  function hasCommanderModel() {
    return !!commanderTemplate;
  }

  function loadHeroModels(trabucoUrl, cannonUrl, onReady) {
    if (typeof THREE === 'undefined' || !THREE.GLTFLoader) {
      if (typeof onReady === 'function') onReady();
      return false;
    }
    var pending = (trabucoUrl ? 1 : 0) + (cannonUrl ? 1 : 0);
    if (!pending) {
      if (typeof onReady === 'function') onReady();
      return false;
    }
    function step() {
      pending--;
      if (pending <= 0 && typeof onReady === 'function') onReady();
    }
    var loader = new THREE.GLTFLoader();
    if (trabucoUrl) {
      loader.load(trabucoUrl, function (gltf) {
        if (gltf && gltf.scene) {
          gltf.scene.traverse(function (n) {
            if (n.isMesh) {
              n.castShadow = false;
              n.receiveShadow = true;
            }
          });
          trabucoTemplate = gltf.scene;
        }
        step();
      }, undefined, function () { step(); });
    }
    if (cannonUrl) {
      loader.load(cannonUrl, function (gltf) {
        if (gltf && gltf.scene) {
          gltf.scene.traverse(function (n) {
            if (n.isMesh) {
              n.castShadow = true;
              n.receiveShadow = true;
            }
          });
          cannonTemplate = gltf.scene;
        }
        step();
      }, undefined, function () { step(); });
    }
    return true;
  }

  function makeTrabuco() {
    if (trabucoTemplate) {
      var clone = trabucoTemplate.clone(true);
      clone.userData = { type: 'trabuco', glb: true };
      return clone;
    }
    var g = new THREE.Group();
    var trWoodMat = new THREE.MeshStandardMaterial({ color: 0x4b2e1b, roughness: 0.78 });
    var trBronzeMat = new THREE.MeshStandardMaterial({ color: 0xb68b3e, roughness: 0.34, metalness: 0.78 });
    var trIronMat = new THREE.MeshStandardMaterial({ color: 0x2f3136, roughness: 0.45, metalness: 0.8 });
    var trStock = new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.11, 0.46), trWoodMat);
    trStock.position.set(0, -0.025, 0.16);
    var trBarrel = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.032, 0.48, 12), trBronzeMat);
    trBarrel.rotation.x = Math.PI / 2;
    trBarrel.position.set(0, 0.02, -0.18);
    var trBell = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.036, 0.18, 14), trBronzeMat);
    trBell.rotation.x = Math.PI / 2;
    trBell.position.set(0, 0.02, -0.50);
    var trBand = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.042, 0.035, 12), trIronMat);
    trBand.rotation.x = Math.PI / 2;
    trBand.position.set(0, 0.02, -0.04);
    g.add(trStock, trBarrel, trBell, trBand);
    g.userData = { type: 'trabuco', glb: false };
    return g;
  }

  function upgradeCannonVisual(cannon) {
    if (!cannonTemplate || !cannon || !cannon.userData || !cannon.userData.recoilPivot) return false;
    var pivot = cannon.userData.recoilPivot;
    while (pivot.children.length > 0) pivot.remove(pivot.children[0]);
    var clone = cannonTemplate.clone(true);
    pivot.add(clone);
    cannon.userData.glb = true;
    return true;
  }

  function cloneRiggedTemplate(template, clips, typeName) {
    var model = THREE.SkeletonUtils.clone(template);
    model.traverse(function (node) {
      if (node.isMesh) {
        node.castShadow = true;
        node.receiveShadow = true;
        node.frustumCulled = false;
        if (node.material) node.material = node.material.clone();
      }
    });
    model.userData = { type: typeName || 'soldier' };
    setupSoldierAnimWithClips(model, clips);
    var holder = new THREE.Group();
    holder.add(model);
    holder.userData = model.userData;
    return holder;
  }

  function makeBritishSoldier() {
    if (britishTemplate && typeof THREE.SkeletonUtils !== 'undefined') {
      return cloneRiggedTemplate(britishTemplate, britishClips, 'british-soldier');
    }
    var g = new THREE.Group();
    // Red coat
    g.add(box(0.48, 1.0, 0.3, 0xb02a22, 0, 0.85, 0));
    // White trousers
    g.add(box(0.16, 0.55, 0.2, 0xe8e4da, -0.12, 0.28, 0));
    g.add(box(0.16, 0.55, 0.2, 0xe8e4da, 0.12, 0.28, 0));
    // Head
    g.add(sphere(0.16, 0xe8b98a, 0, 1.52, 0));
    // Black shako (tall cylinder) + brim
    g.add(cyl(0.16, 0.19, 0.3, 0x141414, 0, 1.75, 0, 12));
    g.add(box(0.3, 0.03, 0.2, 0x141414, 0, 1.62, -0.12));
    // Musket
    g.add(makeMusket());
    g.userData = { type: 'british-soldier' };
    return g;
  }

  function makeShip() {
    var g = new THREE.Group();
    var hullColor = 0x5a4230;
    var deckColor = 0x8a6b4a;
    // Hull: long box + bow box + forward cone wedge
    g.add(box(3.2, 1.1, 10, hullColor, 0, 0.6, 0));
    var bow = box(2.6, 1.0, 3.0, hullColor, 0, 0.55, 6.2);
    // Simple bow wedge using a scaled cone rotated forward
    var wedge = cone(1.4, 3.0, hullColor, 0, 0.6, 6.8);
    wedge.rotation.x = Math.PI / 2;
    wedge.scale.set(1, 1, 0.8);
    g.add(bow);
    g.add(wedge);
    // Deck
    g.add(box(2.8, 0.15, 9.4, deckColor, 0, 1.2, 0.4));
    // Rail strips
    g.add(box(0.15, 0.5, 9.4, hullColor, -1.5, 1.4, 0.4));
    g.add(box(0.15, 0.5, 9.4, hullColor, 1.5, 1.4, 0.4));
    // Masts (3) with white sails (thin boxes)
    var mastZs = [-3.4, 0.4, 4.2];
    var mastHs = [6.5, 8.0, 5.5];
    for (var i = 0; i < 3; i++) {
      g.add(cyl(0.07, 0.1, mastHs[i], 0x6b4a2f, 0, mastHs[i] / 2 + 1.2, mastZs[i], 8));
      var sailW = 2.2 - i * 0.25;
      var sail = box(sailW, 1.8, 0.08, 0xf2ead8, 0, mastHs[i] / 2 + 1.6, mastZs[i]);
      g.add(sail);
      var yard = cyl(0.03, 0.03, sailW + 0.6, 0x6b4a2f, 0, mastHs[i] / 2 + 2.5, mastZs[i], 6);
      yard.rotation.z = Math.PI / 2;
      g.add(yard);
    }
    // Stern cabin
    g.add(box(2.4, 0.9, 2.0, deckColor, 0, 1.7, -4.2));
    // White ensign at the stern (no lights, no shadow pass).
    var ensign = new THREE.Mesh(
      new THREE.PlaneGeometry(1.0, 0.62),
      new THREE.MeshStandardMaterial({ map: getEnsignTexture(), side: THREE.DoubleSide, roughness: 1 })
    );
    ensign.position.set(0, 3.4, -5.1);
    ensign.rotation.y = Math.PI;
    ensign.castShadow = false;
    ensign.receiveShadow = false;
    ensign.userData.type = 'ensign';
    g.add(ensign);
    g.userData = { type: 'ship' };
    return g;
  }

  function part(geometry, color, x, y, z, rx, ry, rz) {
    return { g: geometry, c: color, p: [x || 0, y || 0, z || 0], r: [rx || 0, ry || 0, rz || 0] };
  }

  function mergeParts(parts) {
    var totalVerts = 0;
    var totalIndices = 0;
    for (var i = 0; i < parts.length; i++) {
      var count = parts[i].g.attributes.position.count;
      totalVerts += count;
      totalIndices += parts[i].g.index ? parts[i].g.index.count : count;
    }
    var positions = new Float32Array(totalVerts * 3);
    var normals = new Float32Array(totalVerts * 3);
    var colors = new Float32Array(totalVerts * 3);
    var indices = new (totalVerts > 65535 ? Uint32Array : Uint16Array)(totalIndices);
    var vertexOffset = 0;
    var indexOffset = 0;
    var quaternion = new THREE.Quaternion();
    var euler = new THREE.Euler();
    var vector = new THREE.Vector3();
    var color = new THREE.Color();

    for (var p = 0; p < parts.length; p++) {
      var partDef = parts[p];
      var geometry = partDef.g;
      euler.set(partDef.r[0], partDef.r[1], partDef.r[2]);
      quaternion.setFromEuler(euler);
      color.setHex(partDef.c);
      var position = geometry.attributes.position;
      var normal = geometry.attributes.normal;
      for (var v = 0; v < position.count; v++) {
        vector.fromBufferAttribute(position, v).applyQuaternion(quaternion);
        var at = (vertexOffset + v) * 3;
        positions[at] = vector.x + partDef.p[0];
        positions[at + 1] = vector.y + partDef.p[1];
        positions[at + 2] = vector.z + partDef.p[2];
        vector.fromBufferAttribute(normal, v).applyQuaternion(quaternion);
        normals[at] = vector.x;
        normals[at + 1] = vector.y;
        normals[at + 2] = vector.z;
        colors[at] = color.r;
        colors[at + 1] = color.g;
        colors[at + 2] = color.b;
      }
      if (geometry.index) {
        for (var n = 0; n < geometry.index.count; n++) {
          indices[indexOffset + n] = geometry.index.getX(n) + vertexOffset;
        }
        indexOffset += geometry.index.count;
      } else {
        for (var q = 0; q < position.count; q++) {
          indices[indexOffset + q] = vertexOffset + q;
        }
        indexOffset += position.count;
      }
      vertexOffset += position.count;
    }

    var merged = new THREE.BufferGeometry();
    merged.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    merged.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    merged.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    merged.setIndex(new THREE.BufferAttribute(indices, 1));
    merged.computeBoundingSphere();
    return merged;
  }


  // --- Historical set dressing ------------------------------------------
  // Every prop below is merged into one vertex-coloured mesh: the whole
  // squadron plus the chain adds a handful of draw calls, no lights and no
  // colliders. Colours follow the 1841 palette (tarred hulls, ochre sails).
  var NAVY = {
    hull: 0x2a2320, deck: 0x5a4432, wood: 0x6b4a2f, iron: 0x2f2f33,
    sail: 0xa89a82, junkSail: 0x8a6a44, white: 0xe8e6e0, blue: 0x1b2a5a,
    red: 0xb3202a, stone: 0xb8a07a, roof: 0x7a3a2a, thatch: 0x8a7448,
  };

  function mergedModel(parts, options) {
    var opts = options || {};
    var material = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: opts.roughness === undefined ? 0.9 : opts.roughness,
      metalness: opts.metalness || 0,
    });
    var mesh = new THREE.Mesh(mergeParts(parts), material);
    mesh.castShadow = !!opts.castShadow;
    mesh.receiveShadow = true;
    mesh.userData.type = opts.type || 'prop';
    return mesh;
  }

  function pBox(w, h, d, color, x, y, z, rx, ry, rz) {
    return part(new THREE.BoxGeometry(w, h, d), color, x, y, z, rx, ry, rz);
  }

  function pCyl(rTop, rBottom, h, color, x, y, z, rx, ry, rz, segments) {
    return part(new THREE.CylinderGeometry(rTop, rBottom, h, segments || 8), color, x, y, z, rx, ry, rz);
  }

  function pCone(radius, h, color, x, y, z, rx, ry, rz, segments) {
    return part(new THREE.ConeGeometry(radius, h, segments || 4), color, x, y, z, rx, ry, rz);
  }

  // The Nemesis: iron paddle steamer, two wheels, funnel and a white ensign.
  function makeSteamer() {
    var parts = [];
    parts.push(pBox(3.6, 1.3, 12.0, NAVY.hull, 0, 0.65, 0));
    parts.push(pCone(1.6, 2.6, NAVY.hull, 0, 0.65, -6.8, -Math.PI / 2, 0, 0, 8));
    parts.push(pBox(3.2, 0.16, 11.2, NAVY.deck, 0, 1.33, 0));
    for (var side = -1; side <= 1; side += 2) {
      parts.push(pBox(0.55, 1.7, 2.4, NAVY.wood, side * 1.95, 1.2, 0.2));
      parts.push(pCyl(0.95, 0.95, 0.16, NAVY.iron, side * 2.28, 1.2, 0.2, 0, 0, Math.PI / 2, 12));
    }
    parts.push(pCyl(0.28, 0.28, 2.3, NAVY.iron, 0, 2.7, 1.1, 0, 0, 0, 8));
    parts.push(pBox(3.0, 0.9, 1.6, NAVY.wood, 0, 1.85, 3.6));
    for (var m = 0; m < 2; m++) {
      var mz = m === 0 ? -2.4 : 3.4;
      var mh = m === 0 ? 6.2 : 5.2;
      parts.push(pCyl(0.07, 0.09, mh, NAVY.wood, 0, 1.4 + mh / 2, mz, 0, 0, 0, 6));
      parts.push(pBox(2.0, 1.6, 0.06, NAVY.sail, 0, 1.6 + mh * 0.6, mz));
    }
    parts.push(pBox(1.2, 0.7, 0.06, NAVY.white, 0, 6.4, 4.9));
    parts.push(pBox(0.5, 0.3, 0.07, NAVY.blue, -0.34, 6.55, 4.86));
    return mergedModel(parts, { type: 'steamer', roughness: 0.75, metalness: 0.1 });
  }

  // War junk: battened sails (horizontal slats), stern cabin and fight pennant.
  function makeJunk() {
    var parts = [];
    parts.push(pBox(3.0, 1.1, 9.0, NAVY.wood, 0, 0.55, 0));
    parts.push(pBox(2.6, 0.16, 8.2, NAVY.deck, 0, 1.16, 0));
    parts.push(pBox(1.2, 0.8, 2.0, NAVY.wood, 0, 1.5, 2.9));
    var zs = [-2.8, 0.2, 3.2];
    var hs = [5.6, 6.6, 5.0];
    for (var m = 0; m < 3; m++) {
      parts.push(pCyl(0.08, 0.1, hs[m], NAVY.wood, 0, 1.2 + hs[m] / 2, zs[m], 0, 0, 0, 6));
      for (var b = 0; b < 5; b++) {
        parts.push(pBox(2.7, 0.42, 0.06, NAVY.junkSail, 0, 2.3 + b * 0.6, zs[m] - 0.12));
      }
    }
    parts.push(pBox(0.1, 1.6, 0.5, NAVY.red, 0, 8.1, 4.6));
    return mergedModel(parts, { type: 'junk', roughness: 0.95 });
  }

  // The Bogue boom: chain cables over wooden rafts, laid across the strait.
  function makeChainBoom() {
    var parts = [];
    for (var i = 0; i < 11; i++) {
      var x = -30 + i * 6;
      parts.push(pBox(6.2, 0.18, 0.18, NAVY.iron, x + 3, 0.55, 0));
      if (i % 2 === 0) {
        parts.push(pBox(2.6, 0.5, 2.2, NAVY.wood, x + 3, 0.25, 1.4));
        parts.push(pBox(0.5, 1.2, 0.5, NAVY.wood, x + 3, 0.8, 2.2));
      }
    }
    return mergedModel(parts, { type: 'chain-boom', roughness: 0.6, metalness: 0.5 });
  }

  // Fire raft: a burning hulk that drifts toward the squadron.
  function makeFireRaft() {
    var parts = [];
    parts.push(pBox(2.4, 0.35, 3.4, NAVY.wood, 0, 0.18, 0));
    parts.push(pBox(0.6, 0.3, 3.0, NAVY.wood, -0.7, 0.4, 0));
    parts.push(pBox(0.6, 0.3, 3.0, NAVY.wood, 0.7, 0.4, 0));
    parts.push(pBox(1.2, 0.8, 1.2, NAVY.thatch, 0, 0.9, 0.4));
    var raft = mergedModel(parts, { type: 'fire-raft', roughness: 0.95 });
    var ember = new THREE.Mesh(
      new THREE.SphereGeometry(0.55, 8, 6),
      new THREE.MeshStandardMaterial({
        color: 0xff7a2a, emissive: 0xff5a10, emissiveIntensity: 1.6, roughness: 0.6,
      })
    );
    ember.position.set(0, 1.5, 0.2);
    ember.castShadow = false;
    ember.userData.type = 'fire-raft-ember';
    raft.add(ember);
    raft.userData.ember = ember;
    return raft;
  }

  // Fishing village and pagodas on the shore, far from the walls.
  function makeVillage() {
    var parts = [];
    for (var p = 0; p < 2; p++) {
      var px = p * 7 - 3;
      for (var t = 0; t < 3; t++) {
        var w = 4.2 - t * 1.1;
        parts.push(pBox(w, 1.6, w, NAVY.stone, px, 0.8 + t * 1.8, 0));
        parts.push(pCone(w * 0.85, 0.9, NAVY.roof, px, 1.7 + t * 1.8, 0, 0, 0, 0, 4));
      }
      parts.push(pCone(0.7, 1.4, NAVY.roof, px, 6.6, 0, 0, 0, 0, 6));
    }
    for (var h = 0; h < 6; h++) {
      var hx = -8 + h * 3.2;
      var hz = 5 + (h % 2) * 2.4;
      parts.push(pBox(2.2, 1.4, 2.0, NAVY.stone, hx, 0.7, hz));
      parts.push(pCone(1.7, 0.8, NAVY.thatch, hx, 1.8, hz, 0, 0, 0, 4));
    }
    return mergedModel(parts, { type: 'village', roughness: 0.95 });
  }

  // Wall gun (jingal) on a wooden pintle: root stays a merged THREE.Mesh
  // (pintle stand) with a child articulated barrelPivot for spring recoil & pitch.
  function makeJingal() {
    var standParts = [];
    standParts.push(pBox(0.16, 0.46, 0.16, NAVY.wood, 0, 0.23, 0.18));
    standParts.push(pBox(0.46, 0.08, 0.34, NAVY.wood, 0, 0.48, 0.16));
    var stand = mergedModel(standParts, { type: 'jingal', roughness: 0.8, metalness: 0.3 });

    var barrelParts = [];
    barrelParts.push(pCyl(0.04, 0.055, 1.7, NAVY.iron, 0, 0.06, -0.78, Math.PI / 2, 0, 0, 8));
    barrelParts.push(pBox(0.12, 0.12, 0.42, NAVY.wood, 0, 0.06, -0.04));
    var barrelMesh = mergedModel(barrelParts, { type: 'jingal-barrel', roughness: 0.72, metalness: 0.42 });

    var barrelPivot = new THREE.Group();
    barrelPivot.position.set(0, 0.54, 0.10);
    barrelPivot.add(barrelMesh);
    stand.add(barrelPivot);

    var recoilSpring = { pos: 0, vel: 0 };
    var pitchKickSpring = { pos: 0, vel: 0 };
    stand.userData.barrelPivot = barrelPivot;
    stand.userData.recoilOffset = 0;
    stand.userData.aimPitch = 0;
    stand.userData.triggerRecoil = function () {
      recoilSpring.pos = 0.24;
      recoilSpring.vel = 0.45;
      pitchKickSpring.pos = 0.14;
      pitchKickSpring.vel = 0.6;
      this.recoilOffset = recoilSpring.pos;
      barrelPivot.position.z = 0.10 + this.recoilOffset;
      barrelPivot.rotation.x = this.aimPitch + pitchKickSpring.pos;
    };
    stand.userData.setPitch = function (rad, dt) {
      var target = clampNum(rad || 0, -0.35, 0.35);
      var k = Math.min(1, (dt || 0.016) * 8);
      this.aimPitch += (target - this.aimPitch) * k;
    };
    stand.userData.updateRecoil = function (dt) {
      var step = dt || 0.016;
      this.recoilOffset = stepDampedSpring(recoilSpring, 0, 48, 11, step);
      var kickPitch = stepDampedSpring(pitchKickSpring, 0, 56, 10, step);
      barrelPivot.position.z = 0.10 + Math.max(-0.04, this.recoilOffset);
      barrelPivot.rotation.x = this.aimPitch + kickPitch;
    };
    return stand;
  }

  // Rattan shield of the Qing braves: a lacquered disc with an iron boss.
  function makeRattanShield() {
    var parts = [];
    parts.push(pCyl(0.34, 0.34, 0.05, 0x9a7444, 0, 0, 0, Math.PI / 2, 0, 0, 14));
    parts.push(pCyl(0.36, 0.36, 0.02, 0x6b4a2f, 0, 0, 0.03, Math.PI / 2, 0, 0, 14));
    parts.push(pBox(0.14, 0.14, 0.06, 0x3a3a3d, 0, 0, 0.05));
    return mergedModel(parts, { type: 'rattan-shield', roughness: 0.95 });
  }

  // Congreve rocket rack: the battery that set the junks alight.

  // --- Fort wall facade --------------------------------------------------
  // One 256px stone canvas tiled every 3.2 m, one cached geometry per box
  // size (with UVs scaled by metres so courses never stretch), and a single
  // shared material set: the six walls cost no extra uploads.
  var STONE_TILE = 3.6;
  var stoneTexture = null;
  var wallMats = null;
  var wallGeoCache = {};

  function makeFallbackTexture(r, g, b, repeat) {
    var data = new Uint8Array([r, g, b, 255]);
    var tex = new THREE.DataTexture(data, 1, 1, THREE.RGBAFormat);
    if (repeat) {
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
    }
    tex.needsUpdate = true;
    return tex;
  }

  function getStoneTexture() {
    if (stoneTexture) return stoneTexture;
    if (typeof document === 'undefined' || !document.createElement) {
      stoneTexture = makeFallbackTexture(178, 149, 109, true);
      return stoneTexture;
    }
    var size = 256;
    var c = document.createElement('canvas');
    c.width = size;
    c.height = size;
    var g = c.getContext('2d');
    // Deep mortar bed; blocks sit on top with a visible 3px joint.
    g.fillStyle = '#7a5738';
    g.fillRect(0, 0, size, size);
    var seed = 1841;
    function rnd() {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed / 2147483648;
    }
    var rowH = 32;
    for (var row = 0; row * rowH < size; row++) {
      var y = row * rowH;
      var x = -((row % 2) * 30) - 12;
      while (x < size) {
        var w = 34 + rnd() * 34;
        var tone = 0.74 + rnd() * 0.38;
        g.fillStyle = 'rgb(' + Math.round(198 * tone) + ',' +
          Math.round(166 * tone) + ',' + Math.round(122 * tone) + ')';
        g.fillRect(x + 3, y + 3, w - 4, rowH - 4);
        // Chipped corner on some blocks.
        if (rnd() > 0.8) {
          g.fillStyle = 'rgba(104, 80, 54, 0.55)';
          g.fillRect(x + 3, y + 3, 7, 6);
        }
        x += w;
      }
    }
    g.strokeStyle = 'rgba(92, 66, 42, 0.85)';
    g.lineWidth = 3;
    for (var line = 0; line <= size; line += rowH) {
      g.beginPath();
      g.moveTo(0, line);
      g.lineTo(size, line);
      g.stroke();
    }
    g.fillStyle = 'rgba(80, 62, 44, 0.2)';
    for (var i = 0; i < 520; i++) {
      g.fillRect(Math.floor(rnd() * size), Math.floor(rnd() * size), 2 + (i % 2), 2);
    }
    stoneTexture = new THREE.CanvasTexture(c);
    stoneTexture.wrapS = THREE.RepeatWrapping;
    stoneTexture.wrapT = THREE.RepeatWrapping;
    stoneTexture.needsUpdate = true;
    return stoneTexture;
  }

  function wallMaterials() {
    if (wallMats) return wallMats;
    var tex = getStoneTexture();
    wallMats = {
      stone: new THREE.MeshStandardMaterial({ map: tex, color: 0xffffff, roughness: 0.95 }),
      stoneDark: new THREE.MeshStandardMaterial({ map: tex, color: 0xc2b19a, roughness: 0.98 }),
      stoneTrim: new THREE.MeshStandardMaterial({ map: tex, color: 0xe8d9bf, roughness: 0.9 }),
      wood: new THREE.MeshStandardMaterial({ color: 0x6b4630, roughness: 0.85 }),
      iron: new THREE.MeshStandardMaterial({ color: 0x3a3a3d, roughness: 0.6, metalness: 0.55 }),
      banner: new THREE.MeshStandardMaterial({
        map: getFlagTexture(),
        side: THREE.DoubleSide,
        roughness: 1,
        metalness: 0,
      }),
    };
    return wallMats;
  }

  // BoxGeometry lays faces in +X, -X, +Y, -Y, +Z, -Z order; each face's
  // natural size drives its UV span so a 40 m wall shows 12 stone tiles.
  function wallGeometry(w, h, d) {
    var key = w + '|' + h + '|' + d;
    if (wallGeoCache[key]) return wallGeoCache[key];
    var geo = new THREE.BoxGeometry(w, h, d);
    var uv = geo.attributes.uv;
    var spansU = [d, d, w, w, w, w];
    var spansV = [h, h, d, d, h, h];
    for (var face = 0; face < 6; face++) {
      for (var i = 0; i < 4; i++) {
        var v = face * 4 + i;
        uv.setXY(v, uv.getX(v) * spansU[face] / STONE_TILE, uv.getY(v) * spansV[face] / STONE_TILE);
      }
    }
    uv.needsUpdate = true;
    wallGeoCache[key] = geo;
    return geo;
  }

  function wallBox(parent, role, w, h, d, x, y, z, material, flat) {
    var mesh = new THREE.Mesh(wallGeometry(w, h, d), material);
    mesh.position.set(x, y, z);
    mesh.castShadow = !flat;
    mesh.receiveShadow = true;
    mesh.userData.wallRole = role;
    parent.add(mesh);
    return mesh;
  }

  function addMerlons(parent, length, height, material) {
    var margin = 1.4;
    var usable = length - margin * 2;
    var count = Math.max(2, Math.floor(usable / 1.9));
    var step = usable / count;
    var base = height + 0.26;
    for (var i = 0; i < count; i++) {
      var x = -usable / 2 + (i + 0.5) * step;
      wallBox(parent, 'merlon', 0.9, 0.4, 0.7, x, base + 0.2, 0, material, true);
    }
  }

  function addBanners(parent, length, height, face, mats) {
    for (var side = -1; side <= 1; side += 2) {
      var x = side * length / 4;
      var pole = wallBox(parent, 'banner-pole', 1.95, 0.06, 0.06,
        x, height * 0.72 + 0.55, face * 0.74, mats.iron, true);
      pole.castShadow = false;
      var cloth = new THREE.Mesh(new THREE.PlaneGeometry(1.7, 1.05), mats.banner);
      cloth.position.set(x, height * 0.72, face * 0.74);
      cloth.rotation.y = face > 0 ? 0 : Math.PI;
      cloth.castShadow = false;
      cloth.receiveShadow = false;
      cloth.userData.wallRole = 'banner';
      parent.add(cloth);
    }
  }

  function addGate(parent, face, mats) {
    // The portal wraps the wall thickness so it reads from both faces; the
    // leaves sit proud of the inner face, never buried inside the body.
    for (var side = -1; side <= 1; side += 2) {
      wallBox(parent, 'gate-jamb', 0.85, 3.5, 1.96, side * 2.2, 1.75, 0, mats.stoneDark);
      wallBox(parent, 'gate-leaf', 1.7, 3.4, 0.14, side * 0.86, 1.7, face * 0.78, mats.wood, true);
      for (var band = 0; band < 2; band++) {
        wallBox(parent, 'gate-band', 1.7, 0.14, 0.2,
          side * 0.86, 0.95 + band * 1.5, face * 0.87, mats.iron, true);
      }
    }
    wallBox(parent, 'gate-lintel', 4.7, 0.8, 1.96, 0, 3.9, 0, mats.stoneDark);
    wallBox(parent, 'gate-cornice', 5.0, 0.16, 2.12, 0, 4.38, 0, mats.stoneTrim, true);
    wallBox(parent, 'gate-sill', 3.6, 0.12, 0.7, 0, 0.06, face * 0.86, mats.stoneDark, true);
    wallBox(parent, 'gate-band', 3.4, 0.1, 0.12, 0, 1.5, face * 0.9, mats.iron, true);
    wallBox(parent, 'gate-plaque', 2.9, 0.5, 0.12, 0, 4.76, face * 0.75, mats.wood, true);
  }

  function addProvisions(parent, face, mats) {
    var barrelGeo = new THREE.CylinderGeometry(0.42, 0.42, 0.92, 12);
    var hoopGeo = new THREE.CylinderGeometry(0.45, 0.45, 0.1, 12);
    for (var i = 0; i < 2; i++) {
      var x = 5.2 + i * 1.15;
      var barrel = new THREE.Mesh(barrelGeo, mats.wood);
      barrel.position.set(x, 0.46, face * 1.35);
      barrel.castShadow = false;
      barrel.receiveShadow = true;
      barrel.userData.wallRole = 'barrel';
      parent.add(barrel);
      for (var h = 0; h < 2; h++) {
        var hoop = new THREE.Mesh(hoopGeo, mats.iron);
        hoop.position.set(x, 0.24 + h * 0.44, face * 1.35);
        hoop.castShadow = false;
        hoop.userData.wallRole = 'barrel-hoop';
        parent.add(hoop);
      }
    }
    wallBox(parent, 'crate', 0.9, 0.9, 0.9, 7.75, 0.45, face * 1.35, mats.wood, true);
    wallBox(parent, 'crate', 0.68, 0.62, 0.68, 7.85, 1.21, face * 1.35, mats.stoneDark, true);
  }

  function makeFortWall(length, height, options) {
    var opts = options || {};
    var kind = opts.kind || 'side';
    var h = height || 4;
    var face = opts.face === -1 ? -1 : 1;
    var thickness = 1.4;
    var mats = wallMaterials();
    var g = new THREE.Group();
    g.userData = { type: 'fort-wall', kind: kind };

    // Battered footing, main body, walkway lip and coping.
    wallBox(g, 'plinth', length, 0.5, thickness + 0.3, 0, 0.25, 0, mats.stoneDark);
    wallBox(g, 'body', length, h, thickness, 0, h / 2, 0, mats.stone);
    wallBox(g, 'walk', length, 0.14, thickness + 0.12, 0, h + 0.07, 0, mats.stone, true);
    wallBox(g, 'coping', length, 0.12, thickness + 0.3, 0, h + 0.2, 0, mats.stoneTrim);

    // End bastions hide the seams where two walls meet.
    var bastionH = kind === 'parapet' ? h + 0.1 : h + 0.5;
    for (var side = -1; side <= 1; side += 2) {
      var x = side * (length / 2 - 0.8);
      wallBox(g, 'bastion', 1.6, bastionH, thickness + 0.5, x, bastionH / 2, 0, mats.stone);
      wallBox(g, 'bastion-cap', 1.8, 0.1, thickness + 0.7, x, bastionH + 0.05, 0, mats.stoneTrim, true);
    }

    // The seaward parapet stays clear: no merlons above the firing line.
    if (kind !== 'parapet') addMerlons(g, length, h, mats.stone);

    if (kind === 'landward') {
      if (opts.gate) addGate(g, face, mats);
      addProvisions(g, face, mats);
    }
    if (kind === 'landward' || kind === 'side') addBanners(g, length, h, face, mats);

    return g;
  }

  function makeTower(size, height) {
    var mats = wallMaterials();
    var g = new THREE.Group();
    var s = size || 4;
    var h = height || 7;
    wallBox(g, 'tower-plinth', s + 0.4, 0.6, s + 0.4, 0, 0.3, 0, mats.stoneDark);
    wallBox(g, 'tower-base', s, h, s, 0, h / 2, 0, mats.stone);
    wallBox(g, 'tower-cornice', s + 0.5, 0.22, s + 0.5, 0, h + 0.11, 0, mats.stoneTrim);
    g.userData = { type: 'fort-tower' };
    return g;
  }

  // Unit banners: no national flag existed in 1841, so the garrison flies
  // yellow standards with a character (勇, "brave") and a red border.
  var bannerTextures = {};
  function getBannerTexture(char) {
    var glyph = char || '勇';
    if (bannerTextures[glyph]) return bannerTextures[glyph];
    if (typeof document === 'undefined' || !document.createElement) {
      var fallback = makeFallbackTexture(216, 181, 42, false);
      bannerTextures[glyph] = fallback;
      return fallback;
    }
    var c = document.createElement('canvas');
    c.width = 64; c.height = 40;
    var g = c.getContext('2d');
    g.fillStyle = '#d8b52a';
    g.fillRect(0, 0, 64, 40);
    g.strokeStyle = '#8f2a1f';
    g.lineWidth = 4;
    g.strokeRect(2, 2, 60, 36);
    g.fillStyle = '#1f2a44';
    if (typeof g.fillText === 'function') {
      g.font = 'bold 26px "Microsoft YaHei", "Noto Sans SC", sans-serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText(glyph, 32, 21);
    } else {
      g.fillRect(22, 10, 20, 20);
    }
    var texture = new THREE.CanvasTexture(c);
    texture.needsUpdate = true;
    bannerTextures[glyph] = texture;
    return texture;
  }

  function getFlagTexture() {
    return getBannerTexture('勇');
  }

  // White ensign with a simplified Union canton, flown by the squadron.
  var ensignTexture = null;
  function getEnsignTexture() {
    if (ensignTexture) return ensignTexture;
    if (typeof document === 'undefined' || !document.createElement) {
      ensignTexture = makeFallbackTexture(232, 230, 224, false);
      return ensignTexture;
    }
    var c = document.createElement('canvas');
    c.width = 48; c.height = 30;
    var g = c.getContext('2d');
    g.fillStyle = '#e8e6e0';
    g.fillRect(0, 0, 48, 30);
    g.fillStyle = '#1b2a5a';
    g.fillRect(0, 0, 20, 13);
    g.strokeStyle = '#e8e6e0';
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(0, 0); g.lineTo(20, 13);
    g.moveTo(20, 0); g.lineTo(0, 13);
    g.stroke();
    g.strokeStyle = '#b3202a';
    g.lineWidth = 1.5;
    g.beginPath();
    g.moveTo(0, 0); g.lineTo(20, 13);
    g.moveTo(20, 0); g.lineTo(0, 13);
    g.stroke();
    ensignTexture = new THREE.CanvasTexture(c);
    ensignTexture.needsUpdate = true;
    return ensignTexture;
  }

  function makeFlag() {
    var g = new THREE.Group();
    g.add(cyl(0.04, 0.05, 3.2, 0x6b4a2f, 0, 1.6, 0, 8));
    var cloth = new THREE.Mesh(
      new THREE.PlaneGeometry(1.7, 1.05, 8, 4),
      new THREE.MeshStandardMaterial({
        map: getFlagTexture(),
        side: THREE.DoubleSide,
        roughness: 1,
        metalness: 0,
      })
    );
    // Left edge meets the pole; the free edge waves in world.update().
    cloth.position.set(0.88, 2.55, 0);
    cloth.castShadow = false;
    cloth.receiveShadow = false;
    g.add(cloth);
    g.userData = { type: 'flag', cloth: cloth };
    return g;
  }


  function makeCannon() {
    var g = new THREE.Group();
    var recoilPivot = new THREE.Group();
    g.add(recoilPivot);

    var woodMat = new THREE.MeshStandardMaterial({ color: 0x5a4230, roughness: 0.85, metalness: 0.05 });
    var darkWood = new THREE.MeshStandardMaterial({ color: 0x422d1d, roughness: 0.88, metalness: 0.05 });
    var bronzeMat = new THREE.MeshStandardMaterial({ color: 0x3b352c, roughness: 0.45, metalness: 0.72 });
    var ironMat = new THREE.MeshStandardMaterial({ color: 0x222226, roughness: 0.5, metalness: 0.8 });

    // Naval truck carriage
    recoilPivot.add(new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.35, 1.6), woodMat));
    recoilPivot.children[0].position.set(0, 0.35, 0);
    recoilPivot.children[0].castShadow = true;

    // Barrel assembly (points along -Z toward sea)
    var barrelGroup = new THREE.Group();
    barrelGroup.position.set(0, 0.75, -0.35);
    barrelGroup.rotation.x = 0.08;

    var cascabel = new THREE.Mesh(new THREE.SphereGeometry(0.09, 10, 8), bronzeMat);
    cascabel.position.set(0, 0, 1.05);
    var breech = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.23, 0.55, 12), bronzeMat);
    breech.rotation.x = Math.PI / 2;
    breech.position.set(0, 0, 0.65);
    var chase = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.19, 1.45, 12), bronzeMat);
    chase.rotation.x = Math.PI / 2;
    chase.position.set(0, 0, -0.35);
    chase.castShadow = true;
    var muzzle = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.16, 0.18, 12), bronzeMat);
    muzzle.rotation.x = Math.PI / 2;
    muzzle.position.set(0, 0, -1.12);
    var trunnion = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.65, 8), bronzeMat);
    trunnion.rotation.z = Math.PI / 2;
    trunnion.position.set(0, 0, 0.25);

    barrelGroup.add(cascabel, breech, chase, muzzle, trunnion);
    recoilPivot.add(barrelGroup);

    // Wheels
    var wheels = [];
    function wheel(x, z) {
      var w = new THREE.Mesh(
        new THREE.CylinderGeometry(0.36, 0.36, 0.12, 12),
        darkWood
      );
      w.position.set(x, 0.36, z);
      w.rotation.z = Math.PI / 2;
      w.castShadow = true;
      wheels.push(w);
      return w;
    }
    recoilPivot.add(wheel(-0.45, 0.4));
    recoilPivot.add(wheel(0.45, 0.4));
    recoilPivot.add(wheel(-0.45, -0.4));
    recoilPivot.add(wheel(0.45, -0.4));

    var cannonRecoilSpring = { pos: 0, vel: 0 };
    var cannonPitchSpring = { pos: 0, vel: 0 };
    g.userData = {
      type: 'cannon',
      recoilOffset: 0,
      recoilPivot: recoilPivot,
      wheels: wheels,
      triggerRecoil: function () {
        cannonRecoilSpring.pos = 0.56;
        cannonRecoilSpring.vel = -0.35;
        cannonPitchSpring.pos = 0.11;
        cannonPitchSpring.vel = 0.45;
        this.recoilOffset = cannonRecoilSpring.pos;
        this.recoilPivot.position.z = this.recoilOffset;
        this.recoilPivot.rotation.x = cannonPitchSpring.pos;
      },
      updateRecoil: function (dt) {
        var step = dt || 0.016;
        if (Math.abs(cannonRecoilSpring.pos) > 1e-4 || Math.abs(cannonRecoilSpring.vel) > 1e-4 ||
            Math.abs(cannonPitchSpring.pos) > 1e-4 || Math.abs(cannonPitchSpring.vel) > 1e-4) {
          this.recoilOffset = Math.max(0, stepDampedSpring(cannonRecoilSpring, 0, 26, 8.8, step));
          var pitchKick = stepDampedSpring(cannonPitchSpring, 0, 46, 9.5, step);
          this.recoilPivot.position.z = this.recoilOffset;
          this.recoilPivot.rotation.x = pitchKick;
          for (var wi = 0; wi < wheels.length; wi++) {
            wheels[wi].rotation.x = this.recoilOffset / 0.36;
          }
        }
      },
    };
    if (cannonTemplate) upgradeCannonVisual(g);
    return g;
  }

  // Garrison Medical Aid Station (Puesto de botiquín; no Three.js lights so lights(scene) stays 2)
  function makeMedicalStation() {
    var g = new THREE.Group();
    var wood = mat(0x6f4e37);
    var darkWood = mat(0x432918);
    var whiteCloth = mat(0xf2efe8);
    var redCross = new THREE.MeshStandardMaterial({ color: 0xc42824, roughness: 0.6 });
    var herbGlass = new THREE.MeshStandardMaterial({ color: 0x2d7a4f, roughness: 0.25, metalness: 0.15 });
    var amberGlass = new THREE.MeshStandardMaterial({ color: 0xb87624, roughness: 0.25, metalness: 0.15 });
    var iron = new THREE.MeshStandardMaterial({ color: 0x272729, roughness: 0.48, metalness: 0.8 });

    g.add(box(1.5, 0.09, 0.9, 0x6f4e37, 0, 0.80, 0));
    [[-0.66, -0.36], [0.66, -0.36], [-0.66, 0.36], [0.66, 0.36]].forEach(function (lc) {
      g.add(box(0.09, 0.78, 0.09, 0x432918, lc[0], 0.39, lc[1]));
    });
    g.add(box(0.65, 0.02, 0.94, 0xf2efe8, 0, 0.855, 0));
    g.add(box(0.08, 0.022, 0.32, 0xc42824, 0, 0.86, 0));
    g.add(box(0.32, 0.022, 0.08, 0xc42824, 0, 0.86, 0));

    // Medical chest + open lid + cross emblem
    g.add(box(0.46, 0.24, 0.32, 0xc42824, -0.38, 0.96, 0.02));
    var lid = box(0.46, 0.05, 0.32, 0xc42824, -0.38, 1.15, -0.14);
    lid.rotation.x = -1.1;
    g.add(lid);
    g.add(box(0.18, 0.02, 0.06, 0xf2efe8, -0.38, 1.09, 0.02));
    g.add(box(0.06, 0.02, 0.18, 0xf2efe8, -0.38, 1.09, 0.02));

    // Linen bandage rolls & medicine bottles
    var roll1 = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.16, 10), whiteCloth);
    roll1.position.set(0.28, 0.90, 0.14);
    roll1.rotation.z = Math.PI / 2;
    var roll2 = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.15, 10), whiteCloth);
    roll2.position.set(0.34, 0.90, -0.02);
    roll2.rotation.z = Math.PI / 2;
    roll2.rotation.y = 0.4;
    var b1 = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.05, 0.19, 8), herbGlass);
    b1.position.set(0.52, 0.94, -0.18);
    var b2 = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.045, 0.15, 8), amberGlass);
    b2.position.set(0.41, 0.92, -0.22);
    g.add(roll1, roll2, b1, b2);

    // Pole + emissive green lantern
    var pole = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.04, 1.7, 8), iron);
    pole.position.set(-0.68, 0.85, -0.38);
    var arm = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.04, 0.04), iron);
    arm.position.set(-0.52, 1.68, -0.38);
    var lantern = new THREE.Mesh(
      new THREE.SphereGeometry(0.12, 10, 8),
      new THREE.MeshStandardMaterial({ color: 0xffd27a, emissive: 0x3ad97b, emissiveIntensity: 0.75, roughness: 0.35 })
    );
    lantern.position.set(-0.36, 1.54, -0.38);
    g.add(pole, arm, lantern);

    // Healing zone floor disc
    var zoneRing = new THREE.Mesh(
      new THREE.CylinderGeometry(1.6, 1.6, 0.02, 24),
      new THREE.MeshStandardMaterial({
        color: 0x2ecc71, emissive: 0x1e8449, emissiveIntensity: 0.5,
        transparent: true, opacity: 0.28, roughness: 0.9,
      })
    );
    zoneRing.position.set(0, 0.03, 0);
    g.add(zoneRing);

    g.userData = { type: 'medical-station', zoneRing: zoneRing, lantern: lantern, cooldownUntil: 0 };
    return g;
  }

  function makeFiringStep(length) {
    var g = new THREE.Group();
    var len = length || 4.2;
    g.add(box(len, 0.26, 1.25, 0x6f4e37, 0, 0.13, 0));
    g.add(box(len, 0.13, 0.55, 0x4a321d, 0, 0.065, 0.85));
    g.userData = { type: 'firing-step' };
    return g;
  }

  function makeAssaultLadder(height) {
    var h = height || 2.4;
    var g = new THREE.Group();
    g.add(cyl(0.038, 0.045, h, 0xa8925a, -0.32, h * 0.5, 0, 8));
    g.add(cyl(0.038, 0.045, h, 0xa8925a, 0.32, h * 0.5, 0, 8));
    var rungs = Math.max(4, Math.floor(h / 0.36));
    for (var i = 1; i < rungs; i++) {
      var y = (i / rungs) * h;
      var rung = cyl(0.024, 0.024, 0.7, 0xa8925a, 0, y, 0, 8);
      rung.rotation.z = Math.PI / 2;
      g.add(rung);
    }
    g.userData = { type: 'assault-ladder' };
    return g;
  }

  function makePowderBarrel() {
    var g = new THREE.Group();
    var body = cyl(0.32, 0.32, 0.82, 0x6f4e37, 0, 0.41, 0, 12);
    body.scale.set(1.15, 1, 1.15);
    g.add(body);
    [-0.28, -0.12, 0.12, 0.28].forEach(function (hy) {
      var hoop = cyl(0.355, 0.355, 0.04, 0x272729, 0, 0.41 + hy, 0, 12);
      hoop.scale.set(1.16, 1, 1.16);
      g.add(hoop);
    });
    g.userData = { type: 'powder-barrel' };
    return g;
  }

  function makeCannonballStack() {
    var g = new THREE.Group();
    var r = 0.11;
    g.add(box(0.9, 0.08, 0.9, 0x432918, 0, 0.04, 0));
    for (var x = -1; x <= 1; x++) {
      for (var z = -1; z <= 1; z++) {
        g.add(sphere(r, 0x272729, x * r * 2.1, r + 0.04, z * r * 2.1));
      }
    }
    var y2 = r + 0.04 + r * 1.5;
    for (var x2 = -0.5; x2 <= 0.5; x2 += 1) {
      for (var z2 = -0.5; z2 <= 0.5; z2 += 1) {
        g.add(sphere(r, 0x272729, x2 * r * 2.1, y2, z2 * r * 2.1));
      }
    }
    g.add(sphere(r, 0x272729, 0, y2 + r * 1.5, 0));
    g.userData = { type: 'cannonball-stack' };
    return g;
  }

  function makeSandbagWall(length) {
    var g = new THREE.Group();
    var len = length || 3;
    var count = Math.max(2, Math.floor(len / 0.8));
    for (var layer = 0; layer < 3; layer++) {
      var y = layer * 0.22 + 0.12;
      var offset = (layer % 2) * 0.35;
      for (var i = 0; i < count; i++) {
        var x = -len * 0.5 + (i + 0.5) * (len / count) + offset;
        g.add(box(0.68, 0.22, 0.38, 0xb5976b, x, y, 0));
      }
    }
    g.userData = { type: 'sandbag-wall' };
    return g;
  }

  function makeFlagPole(height) {
    var g = makeFlag();
    if (height && height !== 3.2) g.scale.setScalar(height / 3.2);
    g.userData.type = 'flagpole';
    g.userData.update = function (time) {
      var cloth = this.cloth;
      if (!cloth || !cloth.geometry || !cloth.geometry.attributes.position) return;
      var pos = cloth.geometry.attributes.position;
      for (var vi = 0; vi < pos.count; vi++) {
        var cx = pos.getX(vi);
        pos.setZ(vi, Math.sin(cx * 3 + (time || 0) * 4) * 0.12 * (cx / 1.7 + 0.5));
      }
      pos.needsUpdate = true;
    };
    return g;
  }

  function makeWatchtower() {
    var t = makeTower(4, 7);
    t.userData.type = 'watchtower';
    return t;
  }

  function makeTorchBrazier() {
    var g = new THREE.Group();
    var ironMat = new THREE.MeshStandardMaterial({ color: 0x26262a, roughness: 0.65, metalness: 0.72 });
    var bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.30, 0.16, 0.22, 10), ironMat);
    bowl.position.y = 1.05;
    g.add(bowl);
    var stand = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.08, 1.0, 8), ironMat);
    stand.position.y = 0.5;
    g.add(stand);
    var base = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.30, 0.08, 10), ironMat);
    base.position.y = 0.04;
    g.add(base);
    var emberMat = new THREE.MeshStandardMaterial({
      color: 0xff6e1a,
      emissive: 0xff5a00,
      emissiveIntensity: 1.8,
      roughness: 0.4,
    });
    var flame = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.42, 8), emberMat);
    flame.position.y = 1.32;
    g.add(flame);
    g.userData = { type: 'torch-brazier', flame: flame };
    return g;
  }

  function makeRocketeerPack() {
    var g = new THREE.Group();
    var woodMat = new THREE.MeshStandardMaterial({ color: 0x5c3e24, roughness: 0.85 });
    var brassMat = new THREE.MeshStandardMaterial({ color: 0xb68b3e, roughness: 0.38, metalness: 0.78 });
    var redMat = new THREE.MeshStandardMaterial({ color: 0x9c2820, roughness: 0.6 });
    var rack = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.46, 0.14), woodMat);
    g.add(rack);
    for (var i = -1; i <= 1; i++) {
      var tube = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.62, 8), brassMat);
      tube.position.set(i * 0.095, 0.08, 0.02);
      tube.rotation.x = -0.25;
      var tip = new THREE.Mesh(new THREE.ConeGeometry(0.038, 0.11, 8), redMat);
      tip.position.set(i * 0.095, 0.40, -0.06);
      tip.rotation.x = -0.25;
      g.add(tube, tip);
    }
    g.userData = { type: 'rocketeer-pack' };
    return g;
  }

  return {
    makeSteamer: makeSteamer,
    makeJunk: makeJunk,
    makeChainBoom: makeChainBoom,
    makeFireRaft: makeFireRaft,
    makeVillage: makeVillage,
    makeJingal: makeJingal,
    makeRattanShield: makeRattanShield,
    makeTower: makeTower,
    makeWatchtower: makeWatchtower,
    getBannerTexture: getBannerTexture,
    getFlagTexture: getFlagTexture,
    getEnsignTexture: getEnsignTexture,
    makeFlag: makeFlag,
    makeFlagPole: makeFlagPole,
    makeQingSoldier: makeQingSoldier,
    makeQingCommander: makeQingCommander,
    makeBritishSoldier: makeBritishSoldier,
    hasBritishModel: hasBritishModel,
    hasQingModel: hasQingModel,
    hasCommanderModel: hasCommanderModel,
    loadBritishSoldierModel: loadBritishSoldierModel,
    loadQingSoldierModels: loadQingSoldierModels,
    loadHeroModels: loadHeroModels,
    makeTrabuco: makeTrabuco,
    upgradeCannonVisual: upgradeCannonVisual,
    makeTorchBrazier: makeTorchBrazier,
    makeRocketeerPack: makeRocketeerPack,
    setupSoldierAnimWithClips: setupSoldierAnimWithClips,
    attachWeaponToSoldier: attachWeaponToSoldier,
    attachShieldToSoldier: attachShieldToSoldier,
    triggerSoldierFire: triggerSoldierFire,
    triggerSoldierMelee: triggerSoldierMelee,
    triggerSoldierHit: triggerSoldierHit,
    updateSoldierAnimation: updateSoldierAnimation,
    playSoldierDeath: playSoldierDeath,
    stopSoldierAnimation: stopSoldierAnimation,
    makeShip: makeShip,
    makeFortWall: makeFortWall,
    makeCannon: makeCannon,
    makeMedicalStation: makeMedicalStation,
    makeFiringStep: makeFiringStep,
    makeAssaultLadder: makeAssaultLadder,
    makePowderBarrel: makePowderBarrel,
    makeCannonballStack: makeCannonballStack,
    makeSandbagWall: makeSandbagWall,
  };
})();

if (typeof module !== 'undefined') module.exports = Models;
