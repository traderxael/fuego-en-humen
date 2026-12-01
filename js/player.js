// Player controller: pointer lock, physical movement (cannon-es body),
// ballistic musket, sable, jump and usable fort cannons.
// Browser global `createPlayer`; also guarded for Node tooling consistency.
//
// createPlayer(camera, domElement, hooks) -> player
//   hooks:
//     state    game state from createGameState() (mutated in place)
//     enemies  shared array of enemy pivots (filled by Enemies.spawnWave)
//     physics  result of GamePhysics.create() — REQUIRED
//     effects  js/effects.js instance (optional but expected in the browser)
//     world    buildWorld() result, for the usable cannons
//     onAmmoChange(weaponKey, ammo, clipSize, reloading)
//     onEnemyHit(enemy, damage, weaponKey, dir, point) — damage is applied by
//       the caller (main.js routes it to Enemies.applyHit)
//
// HUD / state contract (js/hud.js reads state every frame):
//   state.weapon, state.ammo, state.clipSize, state.reloading, state.time
// state.time advances only while phase === 'playing'; reload deadlines and
// cannon cooldowns use that clock.
//
// Physics contract:
//   camera = body centre + EYE_OFFSET + bob/dip/shake
//   horizontal velocity is steered toward the input with acceleration, so the
//   solver resolves wall contacts, sliding and collisions with soldiers.

var createPlayer = (function () {
  var WALK_SPEED = 4.0; // m/s
  var RUN_MULT = 1.6;
  var GROUND_ACCEL = 36; // m/s^2 toward the desired velocity
  var GROUND_DECEL = 28;
  var AIR_ACCEL = 7;
  var JUMP_SPEED = 4.4; // ~1 m jump under 9.81 gravity
  var MOUSE_SENSITIVITY = 0.0023; // rad per pixel
  var PITCH_LIMIT = 1.45; // ~83 deg
  var MELEE_ANGLE = Math.PI / 3;
  var CANNON_RANGE = 3.7; // m from the player to the nearest gun
  var CANNON_COOLDOWN = 3.5;
  var CANNON_AIM_DISTANCE = 120;
  var STEP_DISTANCE = 1.9; // metres between footstep sounds
  var STANDING_SPREAD = 0.0025; // radians
  var MOVING_SPREAD = 0.014;
  var AIR_SPREAD = 0.03;

  function approach(value, target, maxDelta) {
    if (value < target) return Math.min(value + maxDelta, target);
    if (value > target) return Math.max(value - maxDelta, target);
    return value;
  }

  function createPlayer(camera, domElement, hooks) {
    hooks = hooks || {};
    var state = hooks.state || (typeof createGameState === 'function' ? createGameState() : {
      phase: 'menu', wave: 1, playerHp: 100, fortIntegrity: 100, score: 0,
      time: 0, reloadingUntil: 0,
    });
    var enemies = Array.isArray(hooks.enemies) ? hooks.enemies : [];
    var physics = hooks.physics || null;
    if (!physics) throw new Error('createPlayer: hooks.physics is required');
    var effects = hooks.effects || null;
    var world = hooks.world || null;
    var body = physics.playerBody;

    // --- Camera rig ---
    camera.rotation.order = 'YXZ';
    camera.position.set(body.position.x, body.position.y + physics.EYE_OFFSET, body.position.z);
    camera.rotation.set(0, 0, 0); // yaw 0 = facing -Z (toward the sea)

    var WALK_SPEED_CROUCH = 0.55;
    var CROUCH_EYE_OFFSET = 0.25;
    var JINGAL_CFG = (typeof JINGAL !== 'undefined')
      ? JINGAL
      : (typeof require !== 'undefined' ? require('./logic/config').JINGAL : null) || {
        damage: 145, pierce: 2, cooldown: 3.0, range: 3.2, speed: 420,
      };
    var COMBAT_CFG = (typeof COMBAT !== 'undefined')
      ? COMBAT
      : (typeof require !== 'undefined' ? require('./logic/config').COMBAT : null) || {
        activeReloadJamPenalty: 0.35,
      };
    var GRENADE_CFG = (typeof GRENADE !== 'undefined')
      ? GRENADE
      : (typeof require !== 'undefined' ? require('./logic/config').GRENADE : null) || {
        damage: 115, blastRadius: 5.8, cooldown: 14, killsToRecharge: 3, maxCharges: 2, initialCharges: 2, speed: 23, fuse: 2.2,
      };
    var yaw = 0;
    var pitch = 0;
    var pitchKick = 0;
    var yawKick = 0;
    var recoil = 0;
    var bobPhase = 0;
    var bobBlend = 0;
    var landDip = 0;
    var meleeSwing = 0;
    var stepAccum = 0;
    var preGrounded = true;
    var preFallSpeed = 0;
    var lastGrounded = true;
    var aiming = false;      // right mouse: shoulder the musket/trabuco
    var aimProgress = 0;     // 0 = hip fire, 1 = centered iron sights
    var sprinting = false;   // running with the weapon held low
    var crouchBlend = 0;     // 0 = standing, 1 = crouched behind parapet
    var blocking = false;    // right mouse with saber: defensive guard / parry
    var blockStartedAt = -Infinity;
    var sabreComboStep = 0;
    var lastSabreSwingAt = -Infinity;
    var mouseSensitivity = MOUSE_SENSITIVITY;
    var baseFov = 75;
    var crosshairEl = typeof document !== 'undefined' ? document.getElementById('crosshair') : null;
    var lastFov = 0;

    // Secondary FPS viewmodel springs (mouse sway, strafe roll, jump/land inertia, recoil, saber tassel)
    var lookDeltaX = 0;
    var lookDeltaY = 0;
    var swayXSpring = { pos: 0, vel: 0 };
    var swayYSpring = { pos: 0, vel: 0 };
    var strafeRollSpring = { pos: 0, vel: 0 };
    var airYSpring = { pos: 0, vel: 0 };
    var landSpring = { pos: 0, vel: 0 };
    var recoilZSpring = { pos: 0, vel: 0 };
    var recoilPitchSpring = { pos: 0, vel: 0 };
    var recoilRollSpring = { pos: 0, vel: 0 };
    var tasselSpring = { pos: 0, vel: 0 };
    var hammerFallTimer = 0;
    var barrelWispTimer = 0;
    var barrelWispAccum = 0;

    // Agile weapon-swap state machine (~0.22 s holster -> mesh swap -> equip)
    var switchPhase = 'none'; // 'none' | 'holster' | 'equip'
    var switchTimer = 0;
    var pendingWeaponKey = null;
    var visualWeaponKey = 'mosquete';

    function smoothstep(edge0, edge1, x) {
      var u = Math.max(0, Math.min(1, (x - edge0) / Math.max(1e-6, edge1 - edge0)));
      return u * u * (3 - 2 * u);
    }

    function tickSpring(s, target, k, d, dt) {
      if (AnimRef && typeof AnimRef.stepSpring === 'function') {
        return AnimRef.stepSpring(s, target, k, d, dt);
      }
      var h = Math.min(Math.max(dt || 0, 0), 0.05);
      s.vel += ((target - s.pos) * k - s.vel * d) * h;
      s.pos += s.vel * h;
      return s.pos;
    }

    // --- Weapon state ---
    var clips = {
      mosquete: WEAPONS.mosquete.clipSize,
      trabuco: WEAPONS.trabuco ? WEAPONS.trabuco.clipSize : 1,
    }; // sable has no clip
    var currentKey = 'mosquete';
    var lastShotAt = {}; // per-weapon fire cooldown timestamps
    var activeReloadAttempted = false;
    var activeReloadDuration = 0;
    var reloadingWeapon = null;

    function weaponDef() {
      return WEAPONS[currentKey];
    }

    // Audio is optional: if js/audio.js failed to load, gameplay must continue.
    function sfxCall(name) {
      if (typeof sfx !== 'undefined' && sfx && typeof sfx[name] === 'function') {
        try { sfx[name](); } catch (e) { /* audio is non-critical */ }
      }
    }

    function hudHints(text) {
      if (typeof HUD !== 'undefined' && HUD && typeof HUD.setCannonHint === 'function') {
        HUD.setCannonHint(text);
      }
    }

    var MEDKIT_CFG = (typeof MEDKIT !== 'undefined')
      ? MEDKIT
      : (typeof require !== 'undefined' ? require('./logic/config').MEDKIT : null) || {
        healAmount: 45, stationHealAmount: 65, healDuration: 1.8,
        stationCooldown: 12.0, stationRange: 3.4, maxCharges: 3,
      };
    var startHealFn = (typeof startHeal !== 'undefined')
      ? startHeal
      : (typeof require !== 'undefined' ? require('./logic/combat').startHeal : null);
    var applyHealFn = (typeof applyPlayerHeal !== 'undefined')
      ? applyPlayerHeal
      : (typeof require !== 'undefined' ? require('./logic/combat').applyPlayerHeal : null);
    var reloadProgressFn = (typeof reloadProgress !== 'undefined')
      ? reloadProgress
      : (typeof require !== 'undefined' ? require('./logic/combat').reloadProgress : null);
    var resolveActiveReloadFn = (typeof resolveActiveReload !== 'undefined')
      ? resolveActiveReload
      : (typeof require !== 'undefined' ? require('./logic/combat').resolveActiveReload : null);
    var resolveMeleeDefenseFn = (typeof resolveMeleeDefense !== 'undefined')
      ? resolveMeleeDefense
      : (typeof require !== 'undefined' ? require('./logic/combat').resolveMeleeDefense : null);
    var MAX_HP = (typeof PLAYER_HP !== 'undefined') ? PLAYER_HP : 100;

    function isHealing() {
      return (state.healingUntil || 0) > (state.time || 0);
    }

    function isReloading() {
      return (state.reloadingUntil || 0) > (state.time || 0);
    }

    function syncStateAmmo() {
      var def = weaponDef();
      if (def.type === 'melee') {
        state.weapon = currentKey;
        state.ammo = null;
        state.clipSize = null;
      } else {
        state.weapon = currentKey;
        state.ammo = clips[currentKey];
        state.clipSize = def.clipSize;
      }
      state.reloading = isReloading();
      if (typeof hooks.onAmmoChange === 'function') {
        hooks.onAmmoChange(currentKey, state.ammo, state.clipSize, state.reloading);
      }
    }

    // --- Viewmodel: a skinned pair of arms holding the musket -------------
    // The rig is generated in code and posed by the animation library, so the
    // reload, the recoil and the bayonet charge are all animated.
    var viewmodel = new THREE.Group();
    viewmodel.name = 'viewmodel';
    camera.add(viewmodel);

    var vmRig = null;
    var vmAnim = null;
    var vmMusket = null;
    var vmSabre = null;
    var vmTrabuco = null;
    var vmBandage = null;
    var vmState = 'idle';

    var RigRef = (typeof Rig !== 'undefined')
      ? Rig
      : (typeof require !== 'undefined' ? require('./rig/humanoid') : null);
    var AnimRef = (typeof RigAnim !== 'undefined')
      ? RigAnim
      : (typeof require !== 'undefined' ? require('./rig/anim') : null);

    if (RigRef && AnimRef) {
      vmRig = RigRef.buildViewmodel({});
      vmRig.group.scale.setScalar(0.55);
      // Camera space: the camera looks down -Z, so the arms have to sit in
      // front of it (negative Z). These numbers put the musket grip at
      // (0.22, -0.26, -0.55) in camera space.
      vmRig.group.position.set(0.219, -1.565, -0.379);
      vmRig.group.rotation.y = 0.15;
      viewmodel.add(vmRig.group);
      vmAnim = new AnimRef.Animator(vmRig);
      vmAnim.play(AnimRef.Clips.vmIdle());
      vmMusket = vmRig.weapon;

      // Detailed Qing curved saber (Liuyedao / Yanlingdao) on the same hand.
      vmSabre = new THREE.Group();
      var steelMat = new THREE.MeshStandardMaterial({ color: 0xdce2e8, roughness: 0.2, metalness: 0.9 });
      var brassMat = new THREE.MeshStandardMaterial({ color: 0xc9a84a, roughness: 0.35, metalness: 0.78 });
      var cordMat = new THREE.MeshStandardMaterial({ color: 0x5c3420, roughness: 0.85 });
      var tasselMat = new THREE.MeshStandardMaterial({ color: 0xb82424, roughness: 0.9 });

      var bladeLower = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.065, 0.44), steelMat);
      bladeLower.position.set(0, 0.025, -0.22);
      var bladeUpper = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.058, 0.38), steelMat);
      bladeUpper.position.set(0, 0.062, -0.59);
      bladeUpper.rotation.x = 0.14;
      var bladeTip = new THREE.Mesh(new THREE.ConeGeometry(0.032, 0.16, 4), steelMat);
      bladeTip.position.set(0, 0.105, -0.82);
      bladeTip.rotation.x = -Math.PI / 2 + 0.18;

      var guard = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.016, 14), brassMat);
      guard.rotation.x = Math.PI / 2;
      guard.position.set(0, 0.02, -0.01);
      var hilt = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.026, 0.16, 8), cordMat);
      hilt.rotation.x = Math.PI / 2;
      hilt.position.set(0, 0.01, 0.08);
      var pommel = new THREE.Mesh(new THREE.SphereGeometry(0.03, 8, 6), brassMat);
      pommel.position.set(0, 0.01, 0.17);
      var tasselPivot = new THREE.Group();
      tasselPivot.position.set(0, 0.0, 0.18);
      var tassel = new THREE.Mesh(new THREE.ConeGeometry(0.025, 0.12, 8), tasselMat);
      tassel.position.set(0, -0.055, 0.01);
      tassel.rotation.x = 0.25;
      tasselPivot.add(tassel);

      vmSabre.add(bladeLower, bladeUpper, bladeTip, guard, hilt, pommel, tasselPivot);
      vmSabre.userData = { type: 'sabre', tassel: tasselPivot };
      vmSabre.position.set(0, 0, 0.02);
      vmSabre.visible = false;
      vmRig.byName.weapon.add(vmSabre);

      // Rolled white linen bandage prop attached to right hand for healing animation.
      vmBandage = new THREE.Group();
      var roll = new THREE.Mesh(
        new THREE.CylinderGeometry(0.042, 0.042, 0.11, 12),
        new THREE.MeshStandardMaterial({ color: 0xf4f0e8, roughness: 0.9 })
      );
      roll.rotation.z = Math.PI / 2;
      var bandCross = new THREE.Mesh(
        new THREE.CylinderGeometry(0.044, 0.044, 0.028, 12),
        new THREE.MeshStandardMaterial({ color: 0xc42824, roughness: 0.7 })
      );
      bandCross.rotation.z = Math.PI / 2;
      vmBandage.add(roll, bandCross);
      vmBandage.position.set(0, -0.05, -0.04);
      vmBandage.visible = false;
      if (vmRig.byName && vmRig.byName.handR) vmRig.byName.handR.add(vmBandage);

      // Qing blunderbuss (Trabuco) attached to weapon bone (upgradable with Hyper3D GLB).
      vmTrabuco = new THREE.Group();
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
      var trLock = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.045, 0.12), trIronMat);
      trLock.position.set(0.036, 0.01, 0.02);
      vmTrabuco.add(trStock, trBarrel, trBell, trBand, trLock);
      vmTrabuco.visible = false;
      vmRig.byName.weapon.add(vmTrabuco);
    }

    function setTrabucoModel(glbMesh) {
      if (!vmRig || !vmRig.byName || !vmRig.byName.weapon || !glbMesh) return false;
      if (vmTrabuco && vmTrabuco.parent) vmTrabuco.parent.remove(vmTrabuco);
      vmTrabuco = glbMesh;
      vmTrabuco.position.set(0, -0.02, 0.04);
      vmTrabuco.visible = visualWeaponKey === 'trabuco' && !isHealing();
      vmRig.byName.weapon.add(vmTrabuco);
      return true;
    }

    var VM_BASE = { x: 0, y: 0, z: 0 };
    viewmodel.position.set(VM_BASE.x, VM_BASE.y, VM_BASE.z);
    viewmodel.rotation.y = 0.08;

    // The viewmodel clip follows the weapon and the situation: idle, aiming,
    // sprinting, reloading, healing, blocking, switching or swinging.
    function vmClip(name) {
      if (!AnimRef) return null;
      var C = AnimRef.Clips;
      var shownKey = visualWeaponKey || currentKey;
      if (name === 'aim') return shownKey === 'trabuco' && C.vmTrabucoAim ? C.vmTrabucoAim() : C.vmAim();
      if (name === 'sprint') {
        if (shownKey === 'sable' && C.vmSabreSprint) return C.vmSabreSprint();
        if (shownKey === 'trabuco' && C.vmTrabucoSprint) return C.vmTrabucoSprint();
        return C.vmSprint();
      }
      if (name === 'reload') return shownKey === 'trabuco' && C.vmTrabucoReload ? C.vmTrabucoReload() : C.vmReload();
      if (name === 'heal') return C.vmHeal();
      if (name === 'melee') return C.vmMelee();
      if (name === 'holster') return C.vmHolster ? C.vmHolster() : C.vmIdle();
      if (name === 'equip') return C.vmEquip ? C.vmEquip(shownKey) : C.vmIdle();
      if (name === 'sabreIdle') return C.vmSabreIdle ? C.vmSabreIdle() : C.vmIdle();
      if (name === 'sabreBlock') return C.vmSabreBlock ? C.vmSabreBlock() : C.vmIdle();
      if (name === 'trabucoIdle') return C.vmTrabucoIdle ? C.vmTrabucoIdle() : C.vmIdle();
      return C.vmIdle();
    }

    function setVmState(next, fadeOverride) {
      if (!vmAnim || next === vmState) return;
      vmState = next;
      if (next === 'melee') return; // melee plays directly in shoot()
      if (next === 'reload' || next === 'heal' || next === 'holster' || next === 'equip') {
        var f = fadeOverride != null ? fadeOverride : (next === 'holster' || next === 'equip' ? 0.05 : 0.1);
        vmAnim.play(vmClip(next), { fade: f, restart: true });
        return;
      }
      vmAnim.play(vmClip(next), { fade: fadeOverride != null ? fadeOverride : 0.15 });
    }

    function syncViewmodel() {
      var healingNow = isHealing();
      var shownKey = visualWeaponKey || currentKey;
      if (vmMusket) vmMusket.visible = (shownKey === 'mosquete') || healingNow;
      if (vmSabre) vmSabre.visible = (shownKey === 'sable') && !healingNow;
      if (vmTrabuco) vmTrabuco.visible = (shownKey === 'trabuco') && !healingNow;
      if (vmBandage) vmBandage.visible = healingNow;
      if (!vmAnim) return;
      if (healingNow) setVmState('heal');
      else if (switchPhase === 'holster') setVmState('holster', 0.05);
      else if (switchPhase === 'equip') setVmState('equip', 0.04);
      else if (meleeSwing > 0 && shownKey === 'sable') setVmState('melee');
      else if (shownKey === 'sable') setVmState(blocking ? 'sabreBlock' : (sprinting ? 'sprint' : 'sabreIdle'));
      else if (isReloading()) setVmState('reload');
      else if (aiming) setVmState('aim');
      else if (sprinting) setVmState('sprint');
      else setVmState(shownKey === 'trabuco' ? 'trabucoIdle' : 'idle');
    }

    // --- Fort cannons (usable with E) & Medical stations (H / E) ---
    var cannons = world && Array.isArray(world.cannons) ? world.cannons : [];
    var cannonSpots = [];
    for (var ci = 0; ci < cannons.length; ci++) {
      var cp = new THREE.Vector3();
      cannons[ci].getWorldPosition(cp);
      cannonSpots.push(cp);
      if (!cannons[ci].userData.cooldownUntil) cannons[ci].userData.cooldownUntil = 0;
    }
    var activeCannon = null;

    var jingals = world && Array.isArray(world.jingals) ? world.jingals : [];
    var jingalSpots = [];
    for (var ji = 0; ji < jingals.length; ji++) {
      var jp = new THREE.Vector3();
      jingals[ji].getWorldPosition(jp);
      jingalSpots.push(jp);
      if (!jingals[ji].userData.cooldownUntil) jingals[ji].userData.cooldownUntil = 0;
    }
    var activeJingal = null;

    var medicalStations = world && Array.isArray(world.medicalStations) ? world.medicalStations : [];
    var medSpots = [];
    for (var mi = 0; mi < medicalStations.length; mi++) {
      var mp = new THREE.Vector3();
      medicalStations[mi].getWorldPosition(mp);
      medSpots.push(mp);
      if (!medicalStations[mi].userData.cooldownUntil) medicalStations[mi].userData.cooldownUntil = 0;
    }
    var activeMedStation = null;
    var activeLadder = null;
    var wasHealing = false;
    var pendingHealAmount = 0;

    function updateLadderChoice() {
      var ladders = world && Array.isArray(world.ladders) ? world.ladders : [];
      if (!ladders.length) { activeLadder = null; return; }
      var eye = camera.position;
      var fortZ = (world && world.fort && world.fort.position) ? world.fort.position.z : 20;
      var wallZ = fortZ - 14;
      var best = null;
      var bestDist = 3.8;
      for (var i = 0; i < ladders.length; i++) {
        var lad = ladders[i];
        if (!lad || !lad.visible) continue;
        var lx = lad.position.x;
        var dist = Math.hypot(lx - eye.x, wallZ - eye.z);
        if (dist <= bestDist && eye.y >= 1.4) {
          best = lad;
          bestDist = dist;
        }
      }
      activeLadder = best;
    }

    function knockDownLadder() {
      if (state.phase !== 'playing' || !activeLadder) return false;
      var now = state.time || 0;
      var lx = activeLadder.position.x;
      activeLadder.visible = false;
      if (!activeLadder.userData) activeLadder.userData = {};
      activeLadder.userData.knockedUntil = now + 8.0;
      activeLadder = null;
      sfxCall('parry');
      if (effects && typeof effects.addShake === 'function') effects.addShake(0.24);
      recoilZSpring.vel -= 1.4;
      recoilPitchSpring.vel += 1.6;
      if (state.stats) state.stats.laddersKnocked = (state.stats.laddersKnocked || 0) + 1;
      if (typeof hooks.onLadderKnocked === 'function') hooks.onLadderKnocked(lx);
      return true;
    }

    function throwGrenade() {
      if (state.phase !== 'playing' || isHealing()) return false;
      if ((state.grenades || 0) <= 0) return false;
      if (typeof physics.fireGrenade !== 'function') return false;
      var now = state.time || 0;
      state.grenades = Math.max(0, (state.grenades || 0) - 1);
      if ((state.grenadeCooldownUntil || 0) <= now) {
        state.grenadeCooldownUntil = now + (GRENADE_CFG.cooldown || 14);
      }
      if (typeof camera.updateMatrixWorld === 'function') camera.updateMatrixWorld(true);
      camera.getWorldDirection(forwardVec);
      rightVec.set(-forwardVec.z, 0, forwardVec.x);
      var from = {
        x: camera.position.x + forwardVec.x * 0.65 + rightVec.x * 0.16,
        y: camera.position.y - 0.08,
        z: camera.position.z + forwardVec.z * 0.65 + rightVec.z * 0.16,
      };
      physics.fireGrenade({
        from: from,
        dir: { x: forwardVec.x, y: forwardVec.y, z: forwardVec.z },
        speed: GRENADE_CFG.speed || 23,
        damage: GRENADE_CFG.damage || 115,
        blastRadius: GRENADE_CFG.blastRadius || 5.8,
        fuse: GRENADE_CFG.fuse || 2.2,
        owner: 'player',
      });
      sfxCall('grenadeFuse');
      sfxCall('swish');
      recoilPitchSpring.vel += 2.6;
      recoilZSpring.vel -= 1.2;
      if (typeof hooks.onGrenadeThrow === 'function') hooks.onGrenadeThrow(state.grenades);
      return true;
    }

    function notifyGrenadeKill() {
      var maxG = GRENADE_CFG.maxCharges || 2;
      if ((state.grenades || 0) >= maxG) {
        state.grenadeRechargeKills = 0;
        return false;
      }
      state.grenadeRechargeKills = (state.grenadeRechargeKills || 0) + 1;
      if (state.grenadeRechargeKills >= (GRENADE_CFG.killsToRecharge || 3)) {
        state.grenadeRechargeKills = 0;
        state.grenades = Math.min(maxG, (state.grenades || 0) + 1);
        state.grenadeCooldownUntil = state.grenades < maxG ? (state.time || 0) + (GRENADE_CFG.cooldown || 14) : 0;
        return true;
      }
      return false;
    }

    function cycleAllyOrder() {
      if (state.phase !== 'playing') return null;
      if (typeof camera.updateMatrixWorld === 'function') camera.updateMatrixWorld(true);
      camera.getWorldDirection(forwardVec);
      var focusX = Math.max(-20, Math.min(20, camera.position.x + forwardVec.x * 24));
      if (typeof hooks.onCycleAllyOrder === 'function') {
        return hooks.onCycleAllyOrder(focusX);
      }
      return null;
    }

    function updateCannonChoice(dt) {
      var eye = camera.position;
      var forward = new THREE.Vector3();
      camera.getWorldDirection(forward);
      var fx = forward.x;
      var fz = forward.z;
      var flen = Math.hypot(fx, fz) || 1;
      fx /= flen;
      fz /= flen;

      var best = null;
      var bestDist = CANNON_RANGE;
      for (var i = 0; i < cannons.length; i++) {
        var spot = cannonSpots[i];
        var dx = spot.x - eye.x;
        var dz = spot.z - eye.z;
        var dist = Math.hypot(dx, dz);
        if (dist > bestDist) continue;
        var dot = (dx / (dist || 1)) * fx + (dz / (dist || 1)) * fz;
        if (dot < 0.25) continue;
        best = cannons[i];
        bestDist = dist;
      }
      activeCannon = best;

      if (best) {
        // Turn the barrel toward the view so firing reads visually.
        best.updateMatrixWorld(true);
        var targetYaw = Math.atan2(-fx, -fz);
        var delta = targetYaw - best.rotation.y;
        while (delta > Math.PI) delta -= Math.PI * 2;
        while (delta < -Math.PI) delta += Math.PI * 2;
        var step = Math.max(-3.2 * dt, Math.min(3.2 * dt, delta));
        best.rotation.y += step;
      }
    }

    function updateJingalChoice(dt) {
      var eye = camera.position;
      var forward = new THREE.Vector3();
      camera.getWorldDirection(forward);
      var fx = forward.x;
      var fz = forward.z;
      var flen = Math.hypot(fx, fz) || 1;
      fx /= flen;
      fz /= flen;

      var best = null;
      var bestDist = JINGAL_CFG.range || 3.2;
      for (var i = 0; i < jingals.length; i++) {
        var spot = jingalSpots[i];
        var dx = spot.x - eye.x;
        var dz = spot.z - eye.z;
        var dist = Math.hypot(dx, dz);
        if (dist > bestDist) continue;
        var dot = (dx / (dist || 1)) * fx + (dz / (dist || 1)) * fz;
        if (dot < 0.25) continue;
        best = jingals[i];
        bestDist = dist;
      }
      activeJingal = best;

      if (best) {
        best.updateMatrixWorld(true);
        var targetYaw = Math.atan2(-fx, -fz);
        var delta = targetYaw - best.rotation.y;
        while (delta > Math.PI) delta -= Math.PI * 2;
        while (delta < -Math.PI) delta += Math.PI * 2;
        var step = Math.max(-3.6 * dt, Math.min(3.6 * dt, delta));
        best.rotation.y += step;
        if (best.userData && typeof best.userData.setPitch === 'function') {
          best.userData.setPitch(Math.asin(Math.max(-0.5, Math.min(0.5, forward.y))), dt);
        }
      }
    }

    function updateMedicalChoice() {
      var eye = camera.position;
      var now = state.time || 0;
      var best = null;
      var bestDist = MEDKIT_CFG.stationRange || 3.4;
      for (var i = 0; i < medicalStations.length; i++) {
        var ms = medicalStations[i];
        ms.userData.isReady = (ms.userData.cooldownUntil || 0) <= now;
        var spot = medSpots[i];
        var dist = Math.hypot(spot.x - eye.x, spot.z - eye.z);
        if (dist <= bestDist) {
          best = ms;
          bestDist = dist;
        }
      }
      activeMedStation = best;
    }

    function updateInteractHint() {
      var now = state.time || 0;
      if (isHealing()) {
        hudHints('Vendando heridas…');
        return;
      }
      if (activeLadder) {
        hudHints('E — Derribar escala de asalto');
        return;
      }
      if (activeCannon) {
        var ready = (activeCannon.userData.cooldownUntil || 0) <= now;
        hudHints(ready ? 'E — Fuego de cañón' : 'Cañón recargando…');
        return;
      }
      if (activeJingal) {
        var jReady = (activeJingal.userData.cooldownUntil || 0) <= now;
        hudHints(jReady ? 'E — Disparar Jingal (perforante)' : 'Jingal recargando…');
        return;
      }
      if (activeMedStation) {
        var stationReady = (activeMedStation.userData.cooldownUntil || 0) <= now;
        var fullHp = (state.playerHp || 0) >= MAX_HP;
        var fullBags = (state.medkits || 0) >= (MEDKIT_CFG.maxCharges || 3);
        if (fullHp && fullBags) {
          hudHints('Puesto médico — Salud y botiquines al máximo');
        } else if (stationReady) {
          hudHints('E / H — Puesto médico (+' + (MEDKIT_CFG.stationHealAmount || 65) + ' HP · Reabastece vendas)');
        } else {
          hudHints('Puesto médico reabasteciéndose…');
        }
        return;
      }
      if ((state.playerHp || MAX_HP) <= 55 && (state.medkits || 0) > 0) {
        hudHints('H — Usar botiquín (+' + (MEDKIT_CFG.healAmount || 45) + ' HP)');
        return;
      }
      hudHints(null);
    }

    function useMedkit(allowStation) {
      if (state.phase !== 'playing' || isHealing()) return false;
      var now = state.time || 0;
      var maxCharges = MEDKIT_CFG.maxCharges || 3;

      if (allowStation && activeMedStation && (activeMedStation.userData.cooldownUntil || 0) <= now) {
        var fullHp = (state.playerHp || 0) >= MAX_HP;
        if (!fullHp && startHealFn && startHealFn(state, true)) {
          state.reloadingUntil = 0; // emergency heal cancels unfinished reload
          activeMedStation.userData.cooldownUntil = now + (MEDKIT_CFG.stationCooldown || 12);
          activeMedStation.userData.isReady = false;
          state.medkits = Math.min(maxCharges, (state.medkits || 0) + 1);
          pendingHealAmount = MEDKIT_CFG.stationHealAmount || 65;
          wasHealing = true;
          aiming = false;
          sfxCall('heal');
          syncStateAmmo();
          syncViewmodel();
          return true;
        }
        if (fullHp && (state.medkits || 0) < maxCharges) {
          state.medkits = maxCharges;
          activeMedStation.userData.cooldownUntil = now + (MEDKIT_CFG.stationCooldown || 12);
          activeMedStation.userData.isReady = false;
          sfxCall('heal');
          if (typeof hooks.onMedkitRestock === 'function') hooks.onMedkitRestock();
          return true;
        }
      }

      if ((state.playerHp || 0) < MAX_HP && startHealFn && startHealFn(state, false)) {
        state.reloadingUntil = 0;
        pendingHealAmount = MEDKIT_CFG.healAmount || 45;
        wasHealing = true;
        aiming = false;
        sfxCall('heal');
        syncStateAmmo();
        syncViewmodel();
        return true;
      }
      return false;
    }

    function fireCannon() {
      if (state.phase !== 'playing' || !activeCannon) return false;
      var now = state.time || 0;
      if ((activeCannon.userData.cooldownUntil || 0) > now) return false;
      activeCannon.updateMatrixWorld(true);
      var muzzle = activeCannon.localToWorld(new THREE.Vector3(0, 0.87, -1.5));
      var forward = new THREE.Vector3();
      camera.getWorldDirection(forward);
      var eye = camera.position;
      var target = physics.aimPoint(
        { x: eye.x, y: eye.y, z: eye.z },
        { x: forward.x, y: forward.y, z: forward.z },
        CANNON_AIM_DISTANCE,
        physics.GROUP.WORLD | physics.GROUP.ENEMY
      );
      target.y = Math.max(0.4, Math.min(5, target.y));
      // The fort guns sit behind a 1.3 m parapet with no embrasures. Start the
      // ball just beyond the wall so the player's cannon is actually usable;
      // the muzzle flash still comes from the barrel.
      var fwdH = new THREE.Vector3(forward.x, 0, forward.z);
      if (fwdH.lengthSq() < 1e-6) fwdH.set(0, 0, -1);
      fwdH.normalize();
      var horizontalTarget = Math.hypot(target.x - muzzle.x, target.z - muzzle.z);
      var offset = Math.min(6.5, Math.max(0, horizontalTarget - 1));
      var shotFrom = {
        x: muzzle.x + fwdH.x * offset,
        y: muzzle.y + 0.5,
        z: muzzle.z + fwdH.z * offset,
      };
      physics.fireCannon({
        from: shotFrom,
        target: target,
        owner: 'player',
        damage: 135,
        blastRadius: 6,
        speed: 62,
      });
      if (effects) {
        effects.muzzleFlash(muzzle, forward, { big: true });
        effects.addShake(0.35);
      }
      sfxCall('cannon');
      if (typeof activeCannon.userData.triggerRecoil === 'function') activeCannon.userData.triggerRecoil();
      activeCannon.userData.cooldownUntil = now + CANNON_COOLDOWN;
      if (state.stats) state.stats.cannonsFired = (state.stats.cannonsFired || 0) + 1;
      recoil = 1.2;
      recoilZSpring.vel += 1.6;
      recoilPitchSpring.vel += 2.4;
      pitchKick += 0.035;
      return true;
    }

    function fireJingal() {
      if (state.phase !== 'playing' || !activeJingal) return false;
      var now = state.time || 0;
      if ((activeJingal.userData.cooldownUntil || 0) > now) return false;
      activeJingal.updateMatrixWorld(true);
      var muzzle = activeJingal.localToWorld(new THREE.Vector3(0, 0.35, -1.45));
      var forward = new THREE.Vector3();
      camera.getWorldDirection(forward);
      // Start ray slightly clear of the north parapet so it shoots cleanly seawards.
      var shotFrom = {
        x: muzzle.x + forward.x * 0.45,
        y: Math.max(1.58, muzzle.y),
        z: muzzle.z + forward.z * 0.45,
      };
      physics.fireMusket({
        from: shotFrom,
        dir: { x: forward.x, y: forward.y, z: forward.z },
        spread: 0.0018,
        damage: JINGAL_CFG.damage || 145,
        speed: JINGAL_CFG.speed || 420,
        pierce: JINGAL_CFG.pierce || 2,
        owner: 'player',
        kind: 'jingal',
      });
      if (effects) {
        effects.muzzleFlash(shotFrom, forward, { big: true });
        effects.addShake(0.22);
      }
      sfxCall('jingal');
      if (typeof activeJingal.userData.triggerRecoil === 'function') activeJingal.userData.triggerRecoil();
      activeJingal.userData.cooldownUntil = now + (JINGAL_CFG.cooldown || 3.0);
      if (state.stats) state.stats.jingalsFired = (state.stats.jingalsFired || 0) + 1;
      recoil = 1.05;
      recoilZSpring.vel += 1.4;
      recoilPitchSpring.vel += 2.2;
      pitchKick += 0.03;
      return true;
    }

    // --- Pointer lock + overlay ---
    var overlay = typeof document !== 'undefined' ? document.getElementById('pause-overlay') : null;

    function lockPointer() {
      try {
        var p = domElement.requestPointerLock();
        if (p && typeof p.catch === 'function') p.catch(function () { /* browser cooldown after Esc; click again */ });
      } catch (e) { /* pointer lock unavailable (e.g. headless) */ }
    }

    function onLockChange() {
      var locked = typeof document !== 'undefined' && document.pointerLockElement === domElement;
      if (locked) {
        if (state.phase === 'menu' || state.phase === 'paused') {
          if (typeof hooks.canStart !== 'function' || hooks.canStart()) setPhase(state, 'playing');
        }
        if (overlay) overlay.style.display = 'none';
      } else {
        for (var k in keys) keys[k] = false;
        if (state.phase === 'playing' && setPhase(state, 'paused') && overlay) {
          overlay.style.display = 'flex';
        }
      }
    }

    if (typeof document !== 'undefined') {
      document.addEventListener('pointerlockchange', onLockChange);
      domElement.addEventListener('click', lockPointer);
      if (overlay) overlay.addEventListener('click', lockPointer);
    }

    // --- Mouse look ---
    function onMouseMove(e) {
      if (typeof document === 'undefined' || document.pointerLockElement !== domElement) return;
      var dx = (e.movementX || 0) * mouseSensitivity;
      var dy = (e.movementY || 0) * mouseSensitivity;
      yaw -= dx;
      pitch -= dy;
      if (pitch > PITCH_LIMIT) pitch = PITCH_LIMIT;
      if (pitch < -PITCH_LIMIT) pitch = -PITCH_LIMIT;
      lookDeltaX = Math.max(-0.18, Math.min(0.18, lookDeltaX + dx));
      lookDeltaY = Math.max(-0.18, Math.min(0.18, lookDeltaY + dy));
    }
    if (typeof document !== 'undefined') document.addEventListener('mousemove', onMouseMove);

    // --- Keyboard ---
    var keys = {};
    var jumpQueued = false;
    var jumpQueuedAt = 0;

    function onKeyDown(e) {
      keys[e.code] = true;
      if (e.code === 'KeyR') reload();
      else if (e.code === 'Digit1' || e.code === 'Numpad1') switchWeapon(1);
      else if (e.code === 'Digit2' || e.code === 'Numpad2') switchWeapon(2);
      else if (e.code === 'Digit3' || e.code === 'Numpad3') switchWeapon(3);
      else if (e.code === 'KeyE') { if (!knockDownLadder() && !fireCannon() && !fireJingal()) useMedkit(true); }
      else if (e.code === 'KeyQ') throwGrenade();
      else if (e.code === 'KeyF') cycleAllyOrder();
      else if (e.code === 'KeyH') useMedkit(true);
      else if (e.code === 'Space') {
        jumpQueued = true;
        jumpQueuedAt = state.time || 0;
        if (typeof e.preventDefault === 'function') e.preventDefault();
      }
    }
    function onKeyUp(e) {
      keys[e.code] = false;
    }
    if (typeof window !== 'undefined') {
      window.addEventListener('keydown', onKeyDown);
      window.addEventListener('keyup', onKeyUp);
    }

    // --- Firing ---
    var forwardVec = new THREE.Vector3();
    var rightVec = new THREE.Vector3();
    var upVec = new THREE.Vector3();
    var muzzlePoint = new THREE.Vector3();
    var panWorldPoint = new THREE.Vector3();

    function canShoot() {
      if (state.phase !== 'playing') return false;
      if (isHealing()) return false;
      if (switchPhase === 'holster' || (switchPhase === 'equip' && switchTimer > 0.06)) return false;
      if (typeof document !== 'undefined' && document.pointerLockElement !== domElement) return false;
      return true;
    }

    function hitMelee(damage, weaponKeyName) {
      var origin = camera.getWorldPosition(new THREE.Vector3());
      var forward = new THREE.Vector3();
      camera.getWorldDirection(forward);
      var best = null;
      var bestDist = Infinity;
      for (var i = 0; i < enemies.length; i++) {
        var enemy = enemies[i];
        if (!enemy || !enemy.position) continue;
        var enemyPos = enemy.position;
        var toEnemy = new THREE.Vector3(enemyPos.x - origin.x, enemyPos.y - origin.y, enemyPos.z - origin.z);
        var dist = toEnemy.length();
        if (dist > weaponDef().range) continue;
        if (dist > 0.0001) {
          var angle = forward.angleTo(toEnemy.clone().normalize());
          if (angle > MELEE_ANGLE) continue;
        }
        var chest = { x: enemyPos.x, y: 1.15, z: enemyPos.z };
        if (!physics.lineOfSight({ x: origin.x, y: origin.y, z: origin.z }, chest)) continue;
        if (dist < bestDist) { bestDist = dist; best = enemy; }
      }
      if (best) {
        var dir = new THREE.Vector3(best.position.x - origin.x, 0, best.position.z - origin.z);
        if (dir.lengthSq() > 0) dir.normalize();
        var point = { x: best.position.x, y: 1.15, z: best.position.z };
        if (typeof hooks.onEnemyHit === 'function') {
          hooks.onEnemyHit(best, damage, weaponKeyName, { x: dir.x, y: 0, z: dir.z }, point);
        }
      }
      return best;
    }

    function shoot() {
      if (!canShoot()) return false;
      var def = weaponDef();
      var now = state.time || 0;
      if (now - (lastShotAt[currentKey] || -Infinity) < (def.fireCooldown || 0)) return false;
      if (def.type !== 'melee' && isReloading()) return false;

      if (def.type !== 'melee') {
        if ((clips[currentKey] || 0) <= 0) return false;
        clips[currentKey] -= 1;
      }
      lastShotAt[currentKey] = now;

      if (def.type === 'melee') {
        if (now - lastSabreSwingAt < 0.95) sabreComboStep = (sabreComboStep + 1) % 3;
        else sabreComboStep = 0;
        lastSabreSwingAt = now;
        meleeSwing = sabreComboStep === 2 ? 0.44 : 0.38;
        blocking = false;
        state.blocking = false;
        if (vmAnim && AnimRef) {
          var slashClip = AnimRef.Clips.vmSabreSlash ? AnimRef.Clips.vmSabreSlash(sabreComboStep) : vmClip('melee');
          vmState = 'melee';
          vmAnim.play(slashClip, { fade: 0.04, restart: true });
        }
        tasselSpring.vel += sabreComboStep === 1 ? -9.5 : 9.5;
        if (effects && typeof effects.saberSlash === 'function') {
          if (typeof camera.updateMatrixWorld === 'function') camera.updateMatrixWorld(true);
          camera.getWorldDirection(forwardVec);
          rightVec.set(1, 0, 0).applyQuaternion(camera.quaternion).normalize();
          upVec.set(0, 1, 0).applyQuaternion(camera.quaternion).normalize();
          effects.saberSlash(camera.position, forwardVec, rightVec, upVec, sabreComboStep);
        }
        hitMelee(def.damage, currentKey);
        sfxCall('swish');
      } else {
        if (typeof camera.updateMatrixWorld === 'function') camera.updateMatrixWorld(true);
        camera.getWorldDirection(forwardVec);
        rightVec.set(-forwardVec.z, 0, forwardVec.x);
        var speed = Math.min(body.velocity.x * forwardVec.x + body.velocity.z * forwardVec.z, 7);
        var spread = !physics.isGrounded() ? AIR_SPREAD : (speed > 0.8 ? MOVING_SPREAD : STANDING_SPREAD);
        if (aiming) spread *= 0.22;
        if (crouchBlend > 0.45) spread *= 0.65;
        muzzlePoint.copy(camera.position)
          .addScaledVector(forwardVec, 0.55)
          .addScaledVector(rightVec, 0.13);
        muzzlePoint.y -= 0.1;
        hammerFallTimer = 0.25;
        barrelWispTimer = 0.72;
        if (effects && typeof effects.flintSpark === 'function') {
          if (currentKey === 'mosquete' && vmMusket && vmMusket.userData && vmMusket.userData.pan) {
            vmMusket.userData.pan.getWorldPosition(panWorldPoint);
            effects.flintSpark(panWorldPoint);
          } else {
            panWorldPoint.copy(camera.position).addScaledVector(forwardVec, 0.34).addScaledVector(rightVec, 0.11);
            panWorldPoint.y -= 0.14;
            effects.flintSpark(panWorldPoint);
          }
        }
        if (state.stats) state.stats.shots = (state.stats.shots || 0) + 1;
        if ((def.pellets || 1) > 1 && typeof physics.fireShotgun === 'function') {
          var pelletSpread = (def.spread || 0.072) * (aiming ? 0.72 : 1) * (crouchBlend > 0.45 ? 0.85 : 1);
          physics.fireShotgun({
            from: { x: muzzlePoint.x, y: muzzlePoint.y, z: muzzlePoint.z },
            dir: { x: forwardVec.x, y: forwardVec.y, z: forwardVec.z },
            spread: pelletSpread,
            damage: def.damage,
            pellets: def.pellets,
            owner: 'player',
          });
          if (effects) {
            effects.muzzleFlash(muzzlePoint, forwardVec, { big: true });
            effects.addShake(aiming ? 0.16 : 0.24);
          }
          if (vmAnim && AnimRef) {
            var trFire = AnimRef.Clips.vmTrabucoFire ? AnimRef.Clips.vmTrabucoFire() : AnimRef.Clips.vmFire();
            vmAnim.playAdditive(trFire, 1.0);
          }
          recoil = 1.55;
          recoilZSpring.vel += 2.65;
          recoilPitchSpring.vel += 4.8;
          recoilRollSpring.vel += (Math.random() - 0.5) * 3.2;
          pitchKick += 0.065 + Math.random() * 0.025;
          yawKick += (Math.random() - 0.5) * 0.02;
          sfxCall('blunderbuss');
        } else {
          physics.fireMusket({
            from: { x: muzzlePoint.x, y: muzzlePoint.y, z: muzzlePoint.z },
            dir: { x: forwardVec.x, y: forwardVec.y, z: forwardVec.z },
            spread: spread,
            damage: def.damage,
            owner: 'player',
          });
          if (effects) {
            effects.muzzleFlash(muzzlePoint, forwardVec);
            effects.addShake(aiming ? 0.08 : 0.14);
          }
          if (vmAnim && AnimRef) vmAnim.playAdditive(AnimRef.Clips.vmFire(), 1);
          recoil = 1.15;
          recoilZSpring.vel += 1.65;
          recoilPitchSpring.vel += 3.1;
          recoilRollSpring.vel += (Math.random() - 0.5) * 2.0;
          pitchKick += 0.038 + Math.random() * 0.02;
          yawKick += (Math.random() - 0.5) * 0.012;
          sfxCall('shot');
        }
      }

      if (def.type !== 'melee' && clips[currentKey] === 0 && startReload(currentKey, state)) {
        activeReloadAttempted = false;
        activeReloadDuration = def.reloadTime || 2.6;
        reloadingWeapon = currentKey;
        state.activeReloadState = 'window';
        sfxCall('reload');
        if (vmAnim && (currentKey === 'mosquete' || currentKey === 'trabuco')) {
          vmState = '';
          setVmState('reload');
        }
        if (typeof hooks.onReloadStart === 'function') hooks.onReloadStart();
      }
      syncStateAmmo();
      return true;
    }

    function getReloadProgress() {
      if (!isReloading() || !reloadProgressFn) return 0;
      var dur = activeReloadDuration || (WEAPONS[currentKey] && WEAPONS[currentKey].reloadTime) || 2.6;
      return reloadProgressFn(state.reloadingUntil, state.time || 0, dur);
    }

    function reload() {
      if (state.phase !== 'playing' || isHealing()) return false;
      var curDur = activeReloadDuration || (WEAPONS[currentKey] && WEAPONS[currentKey].reloadTime) || 2.6;
      if (isReloading() && resolveActiveReloadFn && curDur > 0) {
        activeReloadDuration = curDur;
        var progress = getReloadProgress();
        var outcome = resolveActiveReloadFn(progress, activeReloadAttempted);
        if (outcome === 'perfect') {
          var targetWeapon = reloadingWeapon || currentKey;
          if (WEAPONS[targetWeapon] && WEAPONS[targetWeapon].clipSize) {
            clips[targetWeapon] = WEAPONS[targetWeapon].clipSize;
          }
          state.reloadingUntil = 0;
          state.activeReloadState = 'perfect';
          activeReloadAttempted = true;
          sfxCall('activeReload');
          if (vmAnim && AnimRef && AnimRef.Clips.vmReloadPerfect) {
            vmAnim.playAdditive(AnimRef.Clips.vmReloadPerfect(), 1);
          }
          if (typeof hooks.onActiveReload === 'function') hooks.onActiveReload('perfect');
          syncStateAmmo();
          syncViewmodel();
          return true;
        }
        if (outcome === 'jam') {
          activeReloadAttempted = true;
          state.reloadingUntil += (COMBAT_CFG.activeReloadJamPenalty || 0.35);
          state.activeReloadState = 'jammed';
          if (vmAnim && AnimRef && AnimRef.Clips.vmReloadJam) {
            vmAnim.playAdditive(AnimRef.Clips.vmReloadJam(), 1);
          }
          recoilRollSpring.vel += 2.8;
          if (typeof hooks.onActiveReload === 'function') hooks.onActiveReload('jam');
          return false;
        }
        return false;
      }
      var def = weaponDef();
      if (def && def.type !== 'melee' && (clips[currentKey] || 0) >= (def.clipSize || 1)) return false;
      var started = startReload(currentKey, state);
      if (started) {
        activeReloadAttempted = false;
        activeReloadDuration = (def && def.reloadTime) || 2.6;
        reloadingWeapon = currentKey;
        state.activeReloadState = 'window';
        sfxCall('reload');
        if (vmAnim && (currentKey === 'mosquete' || currentKey === 'trabuco')) {
          vmState = '';
          setVmState('reload');
        }
        if (typeof hooks.onReloadStart === 'function') hooks.onReloadStart();
      }
      syncStateAmmo();
      syncViewmodel();
      return started;
    }

    // A resupply from the fort's magazine (the "munición" signal).
    function refillAmmo() {
      if (WEAPONS.mosquete) clips.mosquete = WEAPONS.mosquete.clipSize;
      if (WEAPONS.trabuco) clips.trabuco = WEAPONS.trabuco.clipSize;
      state.reloadingUntil = 0;
      state.activeReloadState = 'idle';
      activeReloadAttempted = false;
      var maxCharges = MEDKIT_CFG.maxCharges || 3;
      state.medkits = Math.min(maxCharges, (state.medkits || 0) + 1);
      syncStateAmmo();
      syncViewmodel();
      return true;
    }

    var WEAPON_ORDER = ['mosquete', 'sable', 'trabuco'];
    function switchWeapon(i) {
      if (state.phase !== 'playing') return currentKey;
      var next = null;
      if (i === 1 || i === '1' || i === 'mosquete') next = 'mosquete';
      else if (i === 2 || i === '2' || i === 'sable') next = 'sable';
      else if (i === 3 || i === '3' || i === 'trabuco') next = 'trabuco';
      if (!next || next === currentKey || !WEAPONS[next]) return currentKey;
      currentKey = next;
      blocking = false;
      state.blocking = false;
      meleeSwing = 0;
      if (currentKey === 'sable') aiming = false;
      // Agile holster -> mesh swap -> equip sequence (~0.22 s), cancelable mid-swap.
      if (vmAnim && AnimRef && AnimRef.Clips.vmHolster && AnimRef.Clips.vmEquip) {
        pendingWeaponKey = next;
        if (switchPhase === 'none') {
          switchPhase = 'holster';
          switchTimer = 0.085;
          vmState = '';
        } else if (switchPhase === 'equip') {
          switchPhase = 'holster';
          switchTimer = 0.065;
          vmState = '';
        }
      } else {
        visualWeaponKey = next;
        switchPhase = 'none';
        switchTimer = 0;
        pendingWeaponKey = null;
      }
      syncViewmodel();
      syncStateAmmo();
      return currentKey;
    }

    function resolveIncomingMelee(damage) {
      var res = resolveMeleeDefenseFn
        ? resolveMeleeDefenseFn(damage, blocking && currentKey === 'sable', blockStartedAt, state.time || 0)
        : { damage: damage, parried: false, blocked: false };
      if (res.parried || res.blocked) {
        if (effects && typeof effects.parrySpark === 'function') {
          if (typeof camera.updateMatrixWorld === 'function') camera.updateMatrixWorld(true);
          camera.getWorldDirection(forwardVec);
          panWorldPoint.copy(camera.position).addScaledVector(forwardVec, 0.72);
          panWorldPoint.y -= 0.08;
          effects.parrySpark(panWorldPoint, forwardVec, !!res.parried);
        }
      }
      if (res.parried) {
        if (vmAnim && AnimRef && AnimRef.Clips.vmParryRiposte) {
          vmAnim.playAdditive(AnimRef.Clips.vmParryRiposte(), 1);
        }
        recoilRollSpring.vel -= 3.2;
        tasselSpring.vel -= 8;
        sfxCall('parry');
        if (state.stats) state.stats.parries = (state.stats.parries || 0) + 1;
      } else if (res.blocked) {
        if (vmAnim && AnimRef && AnimRef.Clips.vmSabreBlockHit) {
          vmAnim.playAdditive(AnimRef.Clips.vmSabreBlockHit(), 1);
        }
        recoilZSpring.vel += 1.1;
        recoilRollSpring.vel += 2.2;
        tasselSpring.vel += 6;
        sfxCall('parry');
      }
      return res;
    }

    if (typeof document !== 'undefined') {
      domElement.addEventListener('mousedown', function (e) {
        if (e.button === 0) shoot();
        else if (e.button === 2) {
          if (currentKey === 'sable') {
            blocking = true;
            blockStartedAt = state.time || 0;
            state.blocking = true;
          } else {
            aiming = true;
          }
          syncViewmodel();
        }
      });
      domElement.addEventListener('mouseup', function (e) {
        if (e.button === 2) {
          aiming = false;
          blocking = false;
          state.blocking = false;
          syncViewmodel();
        }
      });
      domElement.addEventListener('wheel', function (e) {
        if (state.phase !== 'playing' || document.pointerLockElement !== domElement) return;
        var idx = WEAPON_ORDER.indexOf(currentKey);
        if (idx < 0) idx = 0;
        var step = (e.deltaY || 0) > 0 ? 1 : -1;
        switchWeapon(WEAPON_ORDER[(idx + step + WEAPON_ORDER.length) % WEAPON_ORDER.length]);
      }, { passive: true });
      domElement.addEventListener('contextmenu', function (e) {
        if (e.preventDefault) e.preventDefault();
      });
    }

    // --- Per-frame update: input, weapons, cannon choice ---
    function update(dt) {
      dt = Math.min(Math.max(dt || 0, 0), 0.1);
      if (state.phase === 'playing') state.time = (state.time || 0) + dt;

      // Reload completion.
      if (isReloading() === false && state.reloadingUntil && state.reloadingUntil > 0 && (state.time || 0) >= state.reloadingUntil) {
        var doneWeapon = reloadingWeapon || 'mosquete';
        if (WEAPONS[doneWeapon] && WEAPONS[doneWeapon].reloadTime && clips[doneWeapon] < WEAPONS[doneWeapon].clipSize) {
          clips[doneWeapon] = WEAPONS[doneWeapon].clipSize;
        }
        state.reloadingUntil = 0;
        state.activeReloadState = 'idle';
        activeReloadAttempted = false;
        reloadingWeapon = null;
        syncStateAmmo();
      }

      // Heal completion.
      if (wasHealing && !isHealing()) {
        wasHealing = false;
        if (applyHealFn && pendingHealAmount > 0) {
          applyHealFn(state, pendingHealAmount);
        }
        pendingHealAmount = 0;
        state.healingUntil = 0;
        if (typeof HUD !== 'undefined' && HUD && typeof HUD.flashHeal === 'function') {
          HUD.flashHeal();
        }
        if (typeof hooks.onHealComplete === 'function') hooks.onHealComplete();
        syncStateAmmo();
      }

      // Agile weapon-swap state machine (~0.085 s holster -> swap -> 0.14 s equip).
      if (switchPhase !== 'none') {
        switchTimer -= dt;
        if (switchPhase === 'holster' && switchTimer <= 0) {
          visualWeaponKey = pendingWeaponKey || currentKey;
          switchPhase = 'equip';
          switchTimer = 0.14;
          vmState = '';
        } else if (switchPhase === 'equip' && switchTimer <= 0) {
          switchPhase = 'none';
          switchTimer = 0;
          pendingWeaponKey = null;
          vmState = '';
        }
      }

      // Smooth continuous ramrod + articulated flintlock hammer on musket.
      if (vmMusket && vmMusket.userData) {
        var reloadMusket = isReloading() && visualWeaponKey === 'mosquete' && !isHealing();
        var mDur = WEAPONS.mosquete.reloadTime || 2.6;
        var mElapsed = reloadMusket
          ? mDur - Math.max(0, (state.reloadingUntil || 0) - (state.time || 0))
          : 0;
        if (vmMusket.userData.ramrod && vmMusket.userData.ramrodBasePos) {
          var ramrod = vmMusket.userData.ramrod;
          var basePos = vmMusket.userData.ramrodBasePos;
          if (reloadMusket) {
            var extract = smoothstep(1.10, 1.30, mElapsed);
            var reseat = smoothstep(2.08, 2.30, mElapsed);
            var ramAct = extract * (1 - reseat);
            var stroke = Math.max(0, Math.sin(((mElapsed - 1.25) / 0.86) * Math.PI * 2));
            ramrod.position.set(
              basePos.x,
              basePos.y + 0.055 * ramAct,
              basePos.z - 0.50 * ramAct + 0.24 * stroke * ramAct
            );
          } else {
            ramrod.position.lerp(basePos, Math.min(1, dt * 16));
          }
        }
        if (vmMusket.userData.hammer) {
          if (hammerFallTimer > 0) hammerFallTimer = Math.max(0, hammerFallTimer - dt);
          var hammerTarget = vmMusket.userData.hammerBaseRotX != null ? vmMusket.userData.hammerBaseRotX : -0.55;
          if (hammerFallTimer > 0) {
            hammerTarget = 0.36; // flint strikes the frizzen
          } else if (reloadMusket) {
            if (mElapsed < 0.35) hammerTarget = 0.36 - 0.60 * smoothstep(0.05, 0.35, mElapsed);
            else if (mElapsed < 2.05) hammerTarget = -0.24; // half-cock while priming & ramming
            else hammerTarget = -0.24 - 0.31 * smoothstep(2.05, 2.45, mElapsed); // full-cock ready
          } else if ((clips.mosquete || 0) <= 0) {
            hammerTarget = 0.36;
          }
          var hRate = hammerFallTimer > 0 ? 45 : 14;
          vmMusket.userData.hammer.rotation.x += (hammerTarget - vmMusket.userData.hammer.rotation.x) * Math.min(1, dt * hRate);
        }
      }

      // Delicate rising smoke wisp from warm barrel right after firing.
      if (barrelWispTimer > 0 && effects && typeof effects.barrelWisp === 'function') {
        barrelWispTimer = Math.max(0, barrelWispTimer - dt);
        barrelWispAccum += dt;
        if (barrelWispAccum >= 0.14 && (visualWeaponKey === 'mosquete' || visualWeaponKey === 'trabuco')) {
          barrelWispAccum = 0;
          if (typeof camera.updateMatrixWorld === 'function') camera.updateMatrixWorld(true);
          camera.getWorldDirection(forwardVec);
          rightVec.set(-forwardVec.z, 0, forwardVec.x);
          muzzlePoint.copy(camera.position).addScaledVector(forwardVec, 0.62).addScaledVector(rightVec, 0.13);
          muzzlePoint.y -= 0.08;
          effects.barrelWisp(muzzlePoint);
        }
      }

      preGrounded = physics.isGrounded();
      preFallSpeed = body.velocity.y;

      // Horizontal input -> desired velocity. The solver turns this into
      // sliding contacts and collisions with soldiers.
      var moveX = 0;
      var moveZ = 0;
      if (state.phase === 'playing') {
        if (keys['KeyW'] || keys['ArrowUp']) moveZ += 1;
        if (keys['KeyS'] || keys['ArrowDown']) moveZ -= 1;
        if (keys['KeyD'] || keys['ArrowRight']) moveX += 1;
        if (keys['KeyA'] || keys['ArrowLeft']) moveX -= 1;
      }
      var input = moveX !== 0 || moveZ !== 0;
      var wantCrouch = !!(state.phase === 'playing' && (keys['KeyC'] || keys['ControlLeft'] || keys['ControlRight']));
      crouchBlend = approach(crouchBlend, wantCrouch ? 1 : 0, dt * 8);
      state.crouching = crouchBlend > 0.45;
      var run = !state.crouching && (keys['ShiftLeft'] || keys['ShiftRight']);
      var speed = WALK_SPEED * (run ? RUN_MULT : 1) * (1 - crouchBlend * (1 - WALK_SPEED_CROUCH));
      var targetVx = 0;
      var targetVz = 0;
      forwardVec.set(-Math.sin(yaw), 0, -Math.cos(yaw));
      rightVec.set(Math.cos(yaw), 0, -Math.sin(yaw));
      if (input) {
        var dir = new THREE.Vector3()
          .addScaledVector(forwardVec, moveZ)
          .addScaledVector(rightVec, moveX);
        if (dir.lengthSq() > 0) dir.normalize();
        targetVx = dir.x * speed;
        targetVz = dir.z * speed;
      }
      var rate;
      if (input) rate = (preGrounded ? GROUND_ACCEL : AIR_ACCEL) * dt;
      else rate = (preGrounded ? GROUND_DECEL : AIR_ACCEL * 0.35) * dt;
      body.velocity.x = approach(body.velocity.x, targetVx, rate);
      body.velocity.z = approach(body.velocity.z, targetVz, rate);

      // Jump (input buffered ~0.2 s for a little forgiveness).
      if (jumpQueued) {
        if (preGrounded && state.phase === 'playing') {
          body.velocity.y = JUMP_SPEED;
          airYSpring.vel -= 0.85;
          jumpQueued = false;
        } else if ((state.time || 0) - jumpQueuedAt > 0.2) {
          jumpQueued = false;
        }
      }

      // Head bob + footstep cadence.
      var horizontalSpeed = Math.hypot(body.velocity.x, body.velocity.z);
      var moving = horizontalSpeed > 0.4 && preGrounded;
      sprinting = !!(run && input && horizontalSpeed > 3.2 && !aiming);
      bobBlend = approach(bobBlend, moving ? 1 : 0, dt * 6);
      if (moving) bobPhase += horizontalSpeed * dt * 1.9;
      stepAccum += (moving ? horizontalSpeed : 0) * dt;
      if (stepAccum > STEP_DISTANCE * (run ? 1.15 : 1)) {
        stepAccum = 0;
        sfxCall('step');
      }

      // Weapon kicks, secondary spring-damper physics, landing dip & melee recovery.
      recoil = Math.max(0, recoil - dt * 3.2);
      pitchKick *= Math.exp(-9 * dt);
      yawKick *= Math.exp(-9 * dt);
      landDip *= Math.exp(-7 * dt);
      meleeSwing = Math.max(0, meleeSwing - dt);
      if (Math.abs(pitchKick) < 1e-5) pitchKick = 0;
      if (Math.abs(yawKick) < 1e-5) yawKick = 0;

      var strafeVel = body.velocity.x * rightVec.x + body.velocity.z * rightVec.z;
      var swayTargetX = Math.max(-0.045, Math.min(0.045, -lookDeltaX * 0.55));
      var swayTargetY = Math.max(-0.035, Math.min(0.035, lookDeltaY * 0.48));
      lookDeltaX = 0;
      lookDeltaY = 0;

      var swayAtten = 1 - aimProgress * 0.82;
      var swayX = tickSpring(swayXSpring, swayTargetX * swayAtten, 150, 17, dt);
      var swayY = tickSpring(swayYSpring, swayTargetY * swayAtten, 150, 17, dt);
      var strafeRollTarget = Math.max(-0.042, Math.min(0.042, -strafeVel * 0.009));
      var strafeRoll = tickSpring(strafeRollSpring, strafeRollTarget, 125, 17, dt);
      var airTargetY = preGrounded ? 0 : Math.max(-0.045, Math.min(0.045, -body.velocity.y * 0.008));
      var airY = tickSpring(airYSpring, airTargetY, 155, 16, dt);
      var landBounce = tickSpring(landSpring, 0, 185, 15, dt);
      var recoilZ = Math.max(-0.03, tickSpring(recoilZSpring, 0, 210, 21, dt));
      var recoilPitch = tickSpring(recoilPitchSpring, 0, 220, 19, dt);
      var recoilRoll = tickSpring(recoilRollSpring, 0, 180, 17, dt);

      if (vmSabre && vmSabre.userData && vmSabre.userData.tassel) {
        var tasselTarget = swayX * 7.5 + strafeRoll * 4.0 + Math.sin(bobPhase) * 0.14 * bobBlend;
        var tasselAngle = tickSpring(tasselSpring, tasselTarget, 82, 7.2, dt);
        vmSabre.userData.tassel.rotation.z = Math.max(-0.95, Math.min(0.95, tasselAngle));
        vmSabre.userData.tassel.rotation.x = Math.min(0.55, Math.abs(tasselAngle) * 0.35 + (sprinting ? 0.3 : 0));
      }

      // Passive Huopao grenade recharge over time.
      var maxGrenades = GRENADE_CFG.maxCharges || 2;
      if (state.phase === 'playing' && (state.grenades || 0) < maxGrenades) {
        var gNow = state.time || 0;
        if (!state.grenadeCooldownUntil || state.grenadeCooldownUntil <= 0) {
          state.grenadeCooldownUntil = gNow + (GRENADE_CFG.cooldown || 14);
        } else if (gNow >= state.grenadeCooldownUntil) {
          state.grenades = Math.min(maxGrenades, (state.grenades || 0) + 1);
          state.grenadeRechargeKills = 0;
          state.grenadeCooldownUntil = state.grenades < maxGrenades ? gNow + (GRENADE_CFG.cooldown || 14) : 0;
        }
      }

      updateLadderChoice();
      updateCannonChoice(dt);
      updateJingalChoice(dt);
      updateMedicalChoice();
      updateInteractHint();

      var targetAim = (aiming && (currentKey === 'mosquete' || currentKey === 'trabuco') && !isReloading() && !isHealing() && switchPhase === 'none') ? 1 : 0;
      aimProgress += (targetAim - aimProgress) * Math.min(1, dt * 12);

      // Smooth continuous FOV zoom during ADS
      var zoomFov = currentKey === 'trabuco' ? Math.max(46, baseFov - 16) : Math.max(42, baseFov - 25);
      var targetFov = targetAim ? zoomFov : baseFov;
      var fovDiff = targetFov - camera.fov;
      if (Math.abs(fovDiff) > 0.05) {
        camera.fov += fovDiff * Math.min(1, dt * 11);
        camera.updateProjectionMatrix();
      }

      // Hide HUD crosshair when iron sights are brought up
      if (crosshairEl) {
        if (aimProgress > 0.62) {
          crosshairEl.classList.add('crosshair-hidden');
        } else {
          crosshairEl.classList.remove('crosshair-hidden');
        }
      }

      // Viewmodel bob + spring sway + crouch cant + spring recoil + ADS centering.
      var bobBlendCurrent = bobBlend * (1 - aimProgress * 0.88);
      var bobY = Math.sin(bobPhase * 2) * 0.014 * bobBlendCurrent;
      var bobX = Math.cos(bobPhase) * 0.010 * bobBlendCurrent;
      var crouchCant = crouchBlend * (1 - aimProgress * 0.85);

      var hipX = VM_BASE.x + bobX + swayX - crouchCant * 0.014;
      var hipY = VM_BASE.y + bobY + swayY + airY + landBounce - crouchCant * 0.012;
      var hipZ = VM_BASE.z + recoilZ * 0.95 + recoil * 0.05;

      // Iron sights alignment target in camera space
      var adsX = -0.016 + swayX * 0.45;
      var adsY = -0.012 + swayY * 0.45 + landBounce * 0.35;
      var adsZ = 0.045 + recoilZ * 0.62 + recoil * 0.03;

      viewmodel.position.set(
        hipX * (1 - aimProgress) + adsX * aimProgress,
        hipY * (1 - aimProgress) + adsY * aimProgress,
        hipZ * (1 - aimProgress) + adsZ * aimProgress
      );
      viewmodel.rotation.y = (0.08 * (1 - aimProgress) - 0.005 * aimProgress) + swayX * 1.4;
      viewmodel.rotation.x = recoilPitch * 0.42 + recoil * 0.05 + swayY * 1.1;
      viewmodel.rotation.z = strafeRoll * (1 - aimProgress * 0.7) + crouchCant * 0.065 + recoilRoll * 0.28 + (
        meleeSwing > 0 ? Math.sin((0.40 - Math.min(0.40, meleeSwing)) / 0.40 * Math.PI) * 0.10 : 0
      );

      syncViewmodel();
      if (vmAnim) vmAnim.update(dt);

      state.reloading = isReloading();
      return player;
    }

    function getEyeHeightOffset() {
      return physics.EYE_OFFSET * (1 - crouchBlend) + CROUCH_EYE_OFFSET * crouchBlend;
    }

    function applySettings(cfg) {
      if (!cfg) return;
      if (typeof cfg.sensitivity === 'number' && Number.isFinite(cfg.sensitivity)) {
        mouseSensitivity = MOUSE_SENSITIVITY * Math.max(0.2, Math.min(4, cfg.sensitivity));
      }
      if (typeof cfg.fov === 'number' && Number.isFinite(cfg.fov)) {
        baseFov = Math.max(60, Math.min(100, cfg.fov));
      }
    }

    // --- Camera follows the body after the physics step ---
    function syncCamera(dt) {
      var groundedNow = physics.isGrounded();
      if (!preGrounded && groundedNow && preFallSpeed < -3) {
        landDip = Math.min(0.16, -preFallSpeed * 0.02);
        landSpring.vel -= Math.min(1.6, -preFallSpeed * 0.22);
        sfxCall('step');
      }
      lastGrounded = groundedNow;

      var shake = effects && typeof effects.getShake === 'function'
        ? effects.getShake()
        : { x: 0, y: 0, z: 0, roll: 0 };
      var bobY = Math.sin(bobPhase * 2) * 0.022 * bobBlend;
      var bobX = Math.cos(bobPhase) * 0.015 * bobBlend;
      var eyeY = body.position.y + getEyeHeightOffset() - landDip;
      camera.position.set(
        body.position.x + bobX + shake.x,
        eyeY + bobY + shake.y,
        body.position.z + shake.z
      );
      camera.rotation.x = pitch + pitchKick + shake.roll * 0.35;
      camera.rotation.y = yaw + yawKick;
      camera.rotation.z = shake.roll + strafeRollSpring.pos * 0.32;
    }

    function addShake(amount) {
      if (effects && typeof effects.addShake === 'function') effects.addShake(amount);
    }

    var player = {
      update: update,
      syncCamera: syncCamera,
      shoot: shoot,
      reload: reload,
      useMedkit: useMedkit,
      switchWeapon: switchWeapon,
      fireCannon: fireCannon,
      fireJingal: fireJingal,
      throwGrenade: throwGrenade,
      knockDownLadder: knockDownLadder,
      cycleAllyOrder: cycleAllyOrder,
      notifyGrenadeKill: notifyGrenadeKill,
      resolveIncomingMelee: resolveIncomingMelee,
      setTrabucoModel: setTrabucoModel,
      applySettings: applySettings,
      addShake: addShake,
      state: state,
      enemies: enemies,
      physics: physics,
      body: body,
      camera: camera,
      viewmodel: viewmodel,
      viewmodelAnim: vmAnim,
      viewmodelRig: vmRig,
      isReloading: isReloading,
      getReloadProgress: getReloadProgress,
      isHealing: isHealing,
      isCrouching: function () { return crouchBlend > 0.45; },
      isBlocking: function () { return blocking && currentKey === 'sable'; },
      getEyeHeightOffset: getEyeHeightOffset,
      refillAmmo: refillAmmo,
      isAiming: function () { return aiming; },
      getAimProgress: function () { return aimProgress; },
      isGrounded: function () { return lastGrounded; },
      getActiveCannon: function () { return activeCannon; },
      getActiveJingal: function () { return activeJingal; },
      getActiveLadder: function () { return activeLadder; },
    };

    syncViewmodel();
    syncStateAmmo();
    syncCamera(0);

    return player;
  }

  return createPlayer;
})();

if (typeof module !== 'undefined') module.exports = { createPlayer: createPlayer };
