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
    var sfxCall = typeof opts.sfxCall === 'function' ? opts.sfxCall : function () { };
    var logic = (typeof AllyLogic !== 'undefined') ? AllyLogic : null;
    var fort = world && world.fort;
    var list = [];
    var order = 'free';
    var focusX = 0;
    var commanderAlly = null;
    if (!fort || !logic) {
      return {
        list: list,
        update: function () { },
        refreshVisuals: function () { return 0; },
        setOrder: function () { return { id: 'free', label: 'Fuego libre' }; },
        cycleOrder: function () { return { id: 'free', label: 'Fuego libre' }; },
        getOrder: function () { return 'free'; },
        spawnCommander: function () { return null; },
        removeCommander: function () { },
        getCommander: function () { return null; },
      };
    }

    function attachGlbToAlly(ally) {
      if (typeof Models === 'undefined' || !Models) return false;
      var data = ally.pivot.userData;
      if (!data || data.visual) return false;
      var visual = null;
      if (ally.isCommander && typeof Models.makeQingCommander === 'function') {
        if (typeof Models.hasCommanderModel === 'function' && !Models.hasCommanderModel()) return false;
        visual = Models.makeQingCommander();
      } else {
        if (typeof Models.hasQingModel !== 'function' || !Models.hasQingModel()) return false;
        if (typeof Models.makeQingSoldier !== 'function') return false;
        visual = Models.makeQingSoldier();
      }
      if (!visual) return false;
      if (data.rig && data.rig.weapon && typeof Models.attachWeaponToSoldier === 'function') {
        Models.attachWeaponToSoldier(visual, data.rig.weapon, ally.isCommander ? 'saber' : 'musket');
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
      var dmg = ally.isCommander ? Math.round(logic.DAMAGE * 1.45) : logic.DAMAGE;
      if (physics && typeof physics.fireMusket === 'function') {
        physics.fireMusket({
          from: from,
          dir: dir,
          spread: ally.isCommander ? logic.SPREAD * 0.65 : logic.SPREAD,
          damage: dmg,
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
      var cd = ally.isCommander ? logic.FIRE_COOLDOWN * 0.8 : logic.FIRE_COOLDOWN;
      if (order === 'focus') cd *= 0.85;
      if (commanderAlly && !ally.isCommander) cd *= 0.86;
      ally.nextFireAt = time + cd;
      ally.reloadDelay = 0.26;
      ally.reloadUntil = time + Math.max(0.45, cd - 0.35);
    }

    function patrol(ally, dt, mobileIndex) {
      var targetX, targetZ;
      if (order === 'focus') {
        var slot = (mobileIndex - 1.5) * 3.4;
        targetX = Math.max(-16, Math.min(16, focusX + slot));
        targetZ = -8.5 + (mobileIndex % 2) * 2.4;
      } else if (order === 'defend') {
        var dSlots = [[-7, 3], [7, 3], [-4, 7], [4, 7]];
        var ds = dSlots[mobileIndex % dSlots.length];
        targetX = ds[0];
        targetZ = ds[1];
      } else {
        var points = ally.def.waypoints;
        var point = points[ally.waypoint % points.length];
        var px0 = ally.pivot.position.x;
        var pz0 = ally.pivot.position.z;
        if (Math.hypot(point[0] - px0, point[2] - pz0) < 0.45) {
          ally.waypoint = (ally.waypoint + 1) % points.length;
          point = points[ally.waypoint];
        }
        targetX = point[0];
        targetZ = point[2];
      }
      var px = ally.pivot.position.x;
      var pz = ally.pivot.position.z;
      var dx = targetX - px;
      var dz = targetZ - pz;
      var dist = Math.hypot(dx, dz);
      if (dist < 0.35) {
        ally.pivot.rotation.y = 0; // face seaward (-Z)
        setAnim(ally, 'idle', 0.25, 1);
        return 0;
      }
      var spd = order === 'free' ? logic.PATROL_SPEED : logic.PATROL_SPEED * 1.45;
      var step = Math.min(spd * dt, dist);
      ally.pivot.position.x = px + (dx / dist) * step;
      ally.pivot.position.z = pz + (dz / dist) * step;
      // The qing rig faces -Z, so yaw = atan2(-dx, -dz).
      ally.pivot.rotation.y = Math.atan2(-dx, -dz);
      setAnim(ally, 'walk', 0.25, 1);
      return spd;
    }

    function setOrder(mode, fx) {
      if (logic.ORDERS && logic.ORDERS[mode]) order = mode;
      if (typeof fx === 'number' && isFinite(fx)) focusX = Math.max(-20, Math.min(20, fx));
      for (var i = 0; i < list.length; i++) list[i].nextScanAt = 0;
      return (logic.ORDERS && logic.ORDERS[order]) || { id: order, label: order };
    }

    function cycleOrder(fx) {
      var next = typeof logic.nextOrder === 'function' ? logic.nextOrder(order) : 'free';
      return setOrder(next, fx);
    }

    function spawnCommander(commanderName) {
      if (commanderAlly) {
        commanderAlly.name = commanderName || commanderAlly.name;
        attachGlbToAlly(commanderAlly);
        return commanderAlly;
      }
      var pivot = new THREE.Group();
      var rig = null;
      var animator = null;
      if (typeof Rig !== 'undefined' && Rig.buildSoldier) {
        rig = Rig.buildSoldier({ faction: 'qing' });
        if (typeof RigAnim !== 'undefined' && RigAnim.Animator) {
          animator = new RigAnim.Animator(rig);
          animator.play(clip('idle'), { fade: 0 });
        }
        pivot.add(rig.group);
      }
      pivot.position.set(0, 1.35, -13.6);
      pivot.scale.setScalar(1.08);
      pivot.userData = {
        ally: true,
        commander: true,
        name: commanderName || 'Almirante Guan Tianpei',
        animState: 'idle',
        rig: rig,
        animator: animator,
        visual: null,
      };
      fort.add(pivot);
      commanderAlly = {
        pivot: pivot,
        def: { fortLocal: [0, 1.35, -13.6], mobile: false },
        mobile: false,
        isCommander: true,
        name: commanderName || 'Almirante Guan Tianpei',
        shield: null,
        waypoint: 0,
        nextScanAt: 0,
        nextFireAt: 0,
        reloadDelay: 0,
        reloadUntil: 0,
        target: null,
      };
      attachGlbToAlly(commanderAlly);
      list.push(commanderAlly);
      return commanderAlly;
    }

    function removeCommander() {
      if (!commanderAlly) return;
      var idx = list.indexOf(commanderAlly);
      if (idx >= 0) list.splice(idx, 1);
      if (commanderAlly.pivot && commanderAlly.pivot.parent) {
        commanderAlly.pivot.parent.remove(commanderAlly.pivot);
      }
      commanderAlly = null;
    }

    function update(dt, player, time) {
      var now = typeof time === 'number' ? time : 0;
      var enemies = (player && player.enemies) || [];
      var pickOpts = order === 'free' ? undefined : { order: order, focusX: focusX };
      var mobileIdx = 0;
      for (var i = 0; i < list.length; i++) {
        var ally = list[i];
        var mIdx = ally.mobile ? mobileIdx++ : 0;
        var position = worldPosition(ally);
        var eye = {
          x: position.x,
          y: position.y + logic.AIM_HEIGHT,
          z: position.z,
        };
        if (now >= ally.nextScanAt) {
          ally.nextScanAt = now + 0.4;
          ally.target = logic.pickTarget(eye, enemies, hasLineOfSight, ally.isCommander ? logic.RANGE + 8 : logic.RANGE, pickOpts);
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
          moveSpeed = patrol(ally, dt, mIdx);
          visualState = moveSpeed > 0.1 ? 'advance' : 'idle';
        } else {
          setAnim(ally, 'idle', 0.3, 1);
          visualState = 'idle';
        }
        if (data && data.visual && typeof Models !== 'undefined' && typeof Models.updateSoldierAnimation === 'function') {
          Models.updateSoldierAnimation(data.visual, dt, moveSpeed, visualState, {
            archetype: ally.isCommander ? 'officer' : 'rifleman',
            aimPitch: aimPitch,
            reloading: visualState === 'reload',
          });
        } else if (data && data.animator) {
          data.animator.update(dt);
        }
      }
    }

    return {
      list: list,
      update: update,
      refreshVisuals: refreshVisuals,
      setOrder: setOrder,
      cycleOrder: cycleOrder,
      getOrder: function () { return order; },
      spawnCommander: spawnCommander,
      removeCommander: removeCommander,
      getCommander: function () { return commanderAlly; },
    };
  }

  return { create: create };
})();

if (typeof module !== 'undefined' && module.exports) module.exports = { Allies: Allies };
