// Qing garrison that fights: eight rigged soldiers, four on the walls and
// four patrolling the courtyard. They pick the nearest British soldier with
// line of sight, aim, fire and animate with the shared rig clips. They have no
// physics bodies: they cannot be hit, pushed or hit by friendly fire, and they
// never join `enemies` (so they do not affect wave clearing).

var Allies = (function () {
  var CLIP = {};

  function clip(name) {
    if (CLIP[name]) return CLIP[name];
    if (typeof RigAnim === 'undefined' || !RigAnim.Clips) return null;
    var C = RigAnim.Clips;
    switch (name) {
      case 'idle': CLIP[name] = C.idle(); break;
      case 'walk': CLIP[name] = C.walk(1); break;
      case 'aim': CLIP[name] = C.aim(); break;
      case 'reload': CLIP[name] = typeof C.reload === 'function' ? C.reload() : null; break;
      case 'fire': CLIP[name] = C.fire(); break;
      default: return null;
    }
    return CLIP[name];
  }

  function create(options) {
    var opts = options || {};
    var world = opts.world;
    var physics = opts.physics;
    var effects = opts.effects;
    var sfxCall = typeof opts.sfxCall === 'function' ? opts.sfxCall : function () {};
    var logic = (typeof AllyLogic !== 'undefined') ? AllyLogic : null;
    var fort = world && world.fort;
    var list = [];
    if (!fort || !logic) return { list: list, update: function () {}, refreshVisuals: function () { return 0; } };

    function attachGlbToAlly(ally) {
      if (typeof Models === 'undefined' || !Models) return false;
      if (typeof Models.hasQingModel !== 'function' || !Models.hasQingModel()) return false;
      if (typeof Models.makeQingSoldier !== 'function') return false;
      var data = ally.pivot.userData;
      if (!data || data.visual) return false;
      var visual = Models.makeQingSoldier();
      if (!visual) return false;
      if (data.rig && data.rig.weapon && typeof Models.attachWeaponToSoldier === 'function') {
        Models.attachWeaponToSoldier(visual, data.rig.weapon, 'musket');
      }
      if (ally.shield) {
        if (ally.shield.parent) ally.shield.parent.remove(ally.shield);
        if (typeof Models.attachShieldToSoldier === 'function') {
          Models.attachShieldToSoldier(visual, ally.shield);
        } else {
          visual.add(ally.shield);
        }
      }
      if (data.rig && data.rig.group && data.rig.group.parent) {
        data.rig.group.parent.remove(data.rig.group);
      }
      ally.pivot.add(visual);
      data.visual = visual;
      return true;
    }

    for (var i = 0; i < logic.ALLY_DEFS.length; i++) {
      var def = logic.ALLY_DEFS[i];
      var pivot = new THREE.Group();
      var rig = null;
      var animator = null;
      if (typeof Rig !== 'undefined' && Rig.buildSoldier) {
        rig = Rig.buildSoldier({ faction: 'qing' });
        if (typeof RigAnim !== 'undefined' && RigAnim.Animator) {
          animator = new RigAnim.Animator(rig);
          animator.play(clip('idle'), { fade: 0 });
          animator.time = Math.random() * 1.6;
        }
        pivot.add(rig.group);
      } else if (typeof Models !== 'undefined' && Models.makeQingSoldier) {
        pivot.add(Models.makeQingSoldier());
      }
      pivot.position.set(def.fortLocal[0], def.fortLocal[1], def.fortLocal[2]);
      pivot.userData = { ally: true, animState: 'idle', rig: rig, animator: animator, visual: null };

      var shield = null;
      if (def.mobile && typeof Models !== 'undefined' && Models.makeRattanShield) {
        shield = Models.makeRattanShield();
        shield.position.set(0.3, 1.0, -0.2);
        shield.rotation.y = 0.3;
        pivot.add(shield);
      }

      fort.add(pivot);
      var allyObj = {
        pivot: pivot,
        def: def,
        mobile: !!def.mobile,
        shield: shield,
        waypoint: 0,
        nextScanAt: 0,
        nextFireAt: 0,
        reloadDelay: 0,
        reloadUntil: 0,
        target: null,
      };
      attachGlbToAlly(allyObj);
      list.push(allyObj);
    }

    function refreshVisuals() {
      var count = 0;
      for (var i = 0; i < list.length; i++) {
        if (attachGlbToAlly(list[i])) count++;
      }
      return count;
    }

    function setAnim(ally, name, fade, speed) {
      var data = ally.pivot.userData;
      if (!data || !data.animator) return;
      if (data.animState !== name) {
        var c = clip(name);
        if (!c) return;
        data.animState = name;
        data.animator.play(c, { fade: fade == null ? 0.2 : fade, restart: name === 'reload' });
      }
      if (speed != null) data.animator.speed = speed;
    }

    function worldPosition(ally) {
      var local = ally.pivot.position;
      return {
        x: fort.position.x + local.x,
        y: local.y,
        z: fort.position.z + local.z,
      };
    }

    function hasLineOfSight(from, to) {
      if (!physics || typeof physics.lineOfSight !== 'function') return true;
      return physics.lineOfSight(from, to);
    }

    function fire(ally, from, target, time) {
      var dx = target.position.x - from.x;
      var dy = (target.position.y + 0.1) - from.y;
      var dz = target.position.z - from.z;
      var len = Math.hypot(dx, dy, dz) || 1;
      var dir = { x: dx / len, y: dy / len, z: dz / len };
      if (physics && typeof physics.fireMusket === 'function') {
        physics.fireMusket({
          from: from,
          dir: dir,
          spread: logic.SPREAD,
          damage: logic.DAMAGE,
          owner: 'player',
          kind: 'ally',
          withTrail: false,
        });
      }
      if (effects && typeof effects.muzzleFlash === 'function') effects.muzzleFlash(from, dir);
      sfxCall('enemyShot', from);
      var data = ally.pivot.userData;
      if (data && data.animator) data.animator.playAdditive(clip('fire'), 1);
      if (data && data.visual && typeof Models !== 'undefined' && typeof Models.triggerSoldierFire === 'function') {
        Models.triggerSoldierFire(data.visual);
      }
      ally.nextFireAt = time + logic.FIRE_COOLDOWN;
      ally.reloadDelay = 0.26;
      ally.reloadUntil = time + Math.max(0.45, logic.FIRE_COOLDOWN - 0.35);
    }

    function patrol(ally, dt) {
      var points = ally.def.waypoints;
      var point = points[ally.waypoint % points.length];
      var px = ally.pivot.position.x;
      var pz = ally.pivot.position.z;
      var dx = point[0] - px;
      var dz = point[2] - pz;
      var dist = Math.hypot(dx, dz);
      if (dist < 0.45) {
        ally.waypoint = (ally.waypoint + 1) % points.length;
        point = points[ally.waypoint];
        dx = point[0] - px;
        dz = point[2] - pz;
        dist = Math.hypot(dx, dz);
        if (dist < 1e-6) return 0;
      }
      var step = Math.min(logic.PATROL_SPEED * dt, dist);
      ally.pivot.position.x = px + (dx / dist) * step;
      ally.pivot.position.z = pz + (dz / dist) * step;
      // The qing rig faces -Z, so yaw = atan2(-dx, -dz).
      ally.pivot.rotation.y = Math.atan2(-dx, -dz);
      setAnim(ally, 'walk', 0.25, 1);
      return logic.PATROL_SPEED;
    }

    function update(dt, player, time) {
      var now = typeof time === 'number' ? time : 0;
      var enemies = (player && player.enemies) || [];
      for (var i = 0; i < list.length; i++) {
        var ally = list[i];
        var position = worldPosition(ally);
        var eye = {
          x: position.x,
          y: position.y + logic.AIM_HEIGHT,
          z: position.z,
        };
        if (now >= ally.nextScanAt) {
          ally.nextScanAt = now + 0.4;
          ally.target = logic.pickTarget(eye, enemies, hasLineOfSight, logic.RANGE);
        }
        var target = ally.target;
        if (target && (!target.userData || target.userData.dead || !(target.userData.hp > 0))) {
          target = null;
          ally.target = null;
        }
        var data = ally.pivot.userData;
        var moveSpeed = 0;
        var visualState = 'idle';
        var aimPitch = 0;

        if (ally.reloadDelay > 0) ally.reloadDelay = Math.max(0, ally.reloadDelay - (dt || 0));

        if (target) {
          var tdx = target.position.x - position.x;
          var tdz = target.position.z - position.z;
          ally.pivot.rotation.y = Math.atan2(-tdx, -tdz);
          aimPitch = Math.atan2((target.position.y + 0.1) - eye.y, Math.max(1.5, Math.hypot(tdx, tdz)));
          var reloadingNow = ally.reloadDelay <= 0 && now < ally.reloadUntil && (!!(data && data.visual) || !!clip('reload'));
          if (reloadingNow) {
            setAnim(ally, 'reload', 0.18, 1);
            visualState = 'reload';
          } else {
            setAnim(ally, 'aim', 0.2, 1);
            visualState = 'shoot';
          }
          if (logic.canFire(now, ally.nextFireAt)) {
            fire(ally, eye, target, now);
            visualState = 'shoot';
          }
        } else if (ally.mobile) {
          moveSpeed = patrol(ally, dt);
          visualState = moveSpeed > 0.1 ? 'advance' : 'idle';
        } else {
          setAnim(ally, 'idle', 0.3, 1);
          visualState = 'idle';
        }
        if (data && data.visual && typeof Models !== 'undefined' && typeof Models.updateSoldierAnimation === 'function') {
          Models.updateSoldierAnimation(data.visual, dt, moveSpeed, visualState, {
            archetype: 'rifleman',
            aimPitch: aimPitch,
            reloading: visualState === 'reload',
          });
        } else if (data && data.animator) {
          data.animator.update(dt);
        }
      }
    }

    return { list: list, update: update, refreshVisuals: refreshVisuals };
  }

  return { create: create };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = { Allies: Allies };
