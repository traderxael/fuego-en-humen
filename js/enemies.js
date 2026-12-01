// Enemy waves and AI: British landing force attacking the Humen fort.
// Browser global `Enemies`; also guarded for Node tooling.
//
// Physics integration:
//   Enemies.bindPhysics(physics) before spawnWave.
//   Every soldier is a THREE.Group pivot (body centre y=0.9) whose visual is
//   offset -0.9 so the feet sit on the ground. A cannon-es box body follows
//   the pivot; AI steers body velocities, so walls, soldiers and knockback are
//   resolved by the solver.
//   Musket shots are real projectiles (spawned in physics); a soldier only
//   fires when it has line of sight, otherwise it keeps advancing.
//   Deaths ragdoll the body; the pivot stays as a corpse for CORPSE_SECONDS.
//
// Contract:
//   Enemies.bindPhysics(physics)
//   Enemies.spawnWave(scene, waveDef, spawnInto, waveIndex) -> Array<pivot>
//   Enemies.updateEnemies(dt, player, world, callbacks)
//     callbacks.onEnemyDamagePlayer(dmg)   soldier melee hit the player
//     callbacks.onEnemyDamageFort(dmg)     fallback melee channel
//     callbacks.onEnemyReachWall(enemy)    soldier swinging at the parapet
//     callbacks.onEnemyKilled(enemy)       enemy hp reached 0 (already removed)
//     callbacks.effects                    js/effects.js instance (optional)
//   Enemies.applyHit(enemy, damage, dir, point, kind) -> boolean
//   Enemies.flashEnemy(enemy)
//   Enemies.pendingSpawns() -> number
//   Enemies.updateCorpses(dt)
//
// Artillery: static cannon on the beach, one per wave from wave 2. Fires a
// ballistic cannonball every ARTILLERY_INTERVAL seconds at the fort courtyard;
// fort damage and player blast are applied by physics on impact.

var Enemies = (function () {
  var steerFn = (typeof steerTowards !== 'undefined')
    ? steerTowards
    : (typeof require !== 'undefined' ? require('./logic/combat').steerTowards : null);

  var isHeadshotFn = (typeof isHeadshot !== 'undefined')
    ? isHeadshot
    : (typeof require !== 'undefined' ? require('./logic/combat').isHeadshot : null);

  var COMBAT_CFG = (typeof COMBAT !== 'undefined')
    ? COMBAT
    : (typeof require !== 'undefined' ? require('./logic/config').COMBAT : null) || {
      headshotMult: 1.85, headshotMinHeight: 1.38,
    };

  var ModelsRef = (typeof Models !== 'undefined')
    ? Models
    : (typeof require !== 'undefined' ? require('./models') : null);

  var RigRef = (typeof Rig !== 'undefined')
    ? Rig
    : (typeof require !== 'undefined' ? require('./rig/humanoid') : null);

  var AnimRef = (typeof RigAnim !== 'undefined')
    ? RigAnim
    : (typeof require !== 'undefined' ? require('./rig/anim') : null);

  var EnemyAIRef = (typeof EnemyAI !== 'undefined')
    ? EnemyAI
    : (typeof require !== 'undefined' ? require('./logic/enemy-ai') : null);

  // Clips are stateless (they are a pure function of time), so one instance is
  // shared by every soldier and the animator keeps its own clock.
  var CLIP = {};
  function clip(name) {
    if (CLIP[name]) return CLIP[name];
    if (!AnimRef) return null;
    var C = AnimRef.Clips;
    switch (name) {
      case 'idle': CLIP[name] = C.idle(); break;
      case 'walk': CLIP[name] = C.walk(1); break;
      case 'aim': CLIP[name] = C.aim(); break;
      case 'reload': CLIP[name] = C.reload ? C.reload() : C.idle(); break;
      case 'melee': CLIP[name] = C.melee(); break;
      case 'officerIdle': CLIP[name] = C.officerIdle ? C.officerIdle() : C.idle(); break;
      case 'officerMelee': CLIP[name] = C.officerMelee ? C.officerMelee() : C.melee(); break;
      case 'rocketeerFire': CLIP[name] = C.rocketeerFire ? C.rocketeerFire() : C.aim(); break;
      case 'fire': CLIP[name] = C.fire(); break;
      case 'hit': CLIP[name] = C.hit(); break;
      case 'death': CLIP[name] = C.death(); break;
      case 'limp': CLIP[name] = C.limp(); break;
      case 'kneel': CLIP[name] = C.kneel(); break;
      case 'climb': CLIP[name] = C.climb ? C.climb() : C.walk(1); break;
      default: return null;
    }
    return CLIP[name];
  }

  var SPAWN_POINTS = [
    { x: -24, z: -40 },
    { x: -12, z: -43 },
    { x: 0, z: -38 },
    { x: 12, z: -43 },
    { x: 24, z: -40 },
  ];

  var SPEED = 2.4;               // soldier advance speed, m/s
  var SHOOT_RANGE = 30;          // m from player: stop and shoot
  var MELEE_RANGE = 2.5;         // m from player or north wall: melee
  var WALL_HALF_SPAN = 18;       // aim at the middle 36 m of the 40 m parapet
  var SEPARATION_RADIUS = 1.4;   // m; push apart closer soldiers
  var SEPARATION_PUSH = 1.1;     // lateral shove (m/s at contact)
  var SHOOT_COOLDOWN = 2.6;      // s between soldier shots
  var MELEE_COOLDOWN = 1.1;      // s between melee swings
  var LOW_FORT_INTEGRITY = 50;   // below this soldiers rush the wall for melee
  var ARTILLERY_HP = 90;
  var ARTILLERY_INTERVAL = 6.0;  // s between artillery rounds
  var ARTILLERY_DAMAGE = 8;      // fort damage per artillery round
  var FLASH_SECONDS = 0.08;      // 80 ms emissive hit flash
  var FLASH_HEX = 0xffdd66;
  var CRIT_FLASH_HEX = 0xffe875;
  var ROCKET_INTERVAL = 6.5;
  var LADDER_XS = [-13, -5, 5, 13];
  var CORPSE_SECONDS = 12;
  var ENEMY_TURN_RATE = 5.0;     // rad/s
  var ENEMY_ACCEL = 14;          // m/s^2 toward desired velocity
  var ENEMY_DECEL = 18;
  var ENEMY_SPREAD = 0.012;      // radians, musket dispersion
  var ENEMY_MUZZLE_Y = 0.35;     // above the body centre -> world ~1.25 m
  var ARTILLERY_TARGET = { minX: -14, maxX: 14, minZ: 8, maxZ: 16 };
  var CENTER_Y = (typeof GamePhysics !== 'undefined' && GamePhysics.ENEMY_CENTER_Y) || 0.9;

  var physicsRef = null;

  // Trickle-spawn state (one wave pending at a time; main.js spawns the next
  // wave only after the previous one is fully cleared).
  var pending = {
    remaining: 0,
    interval: 1,
    timer: 0,
    waveDef: null,
    waveIndex: 1,
    spawnInto: null,
    scene: null,
    spawnedCount: 0,
    spawnPoints: SPAWN_POINTS,
    diffMults: null,
  };

  var corpses = [];
  var squad = EnemyAIRef ? EnemyAIRef.createSquadState() : null;
  var prevPlayerPos = null;

  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }

  // --- Animation ---------------------------------------------------------
  // The rig follows the AI: marching while advancing, shouldered musket or
  // reloading between shots, crouching in beach cover, officer saber stance,
  // bayonet thrust at wall.
  function updateEnemyAnim(enemy, dt, speed) {
    var u = enemy.userData;
    var anim = u.animator;
    if (!anim) return;
    if (u.reloadDelay > 0) u.reloadDelay = Math.max(0, u.reloadDelay - dt);
    else if (u.reloadAnimT > 0) u.reloadAnimT = Math.max(0, u.reloadAnimT - dt);
    if (u.rocketAnimT > 0) u.rocketAnimT = Math.max(0, u.rocketAnimT - dt);

    var reloadingNow = (u.aiState === 'shoot' || u.crouchingInCover) && u.archetype !== 'rocketeer' && u.archetype !== 'officer' && u.reloadAnimT > 0 && u.reloadDelay <= 0;
    var want = u.aiState === 'climb' ? 'climb'
      : (u.rocketAnimT > 0 && u.archetype === 'rocketeer') ? 'rocketeerFire'
        : u.crouchingInCover ? 'kneel'
          : reloadingNow ? 'reload'
            : u.aiState === 'shoot' ? (u.archetype === 'officer' ? 'officerIdle' : (u.kneelShooter ? 'kneel' : 'aim'))
              : u.aiState === 'melee' ? (u.archetype === 'officer' ? 'officerMelee' : 'melee')
                : 'advance';
    if (want !== u.animState) {
      u.animState = want;
      if (want === 'melee' || want === 'officerMelee') anim.play(clip(want), { fade: 0.1 });
      else if (want === 'rocketeerFire') anim.play(clip('rocketeerFire'), { fade: 0.14, restart: true });
      else if (want === 'reload') anim.play(clip('reload'), { fade: 0.18, restart: true });
      else if (want === 'climb') anim.play(clip('climb'), { fade: 0.14 });
      else if (want === 'kneel') anim.play(clip('kneel'), { fade: 0.24 });
      else if (want === 'officerIdle') anim.play(clip('officerIdle'), { fade: 0.22 });
      else if (want === 'aim') anim.play(clip('aim'), { fade: 0.24 });
      else anim.play(clip('walk'), { fade: 0.24 });
    }
    anim.speed = want === 'advance' ? clamp((speed || 0) / SPEED, 0.35, 2.4) : 1;
    anim.update(dt);
  }

  // An officer on the field steadies the column: better aim, faster advance.
  function officerAlive(enemies) {
    for (var i = 0; i < enemies.length; i++) {
      var e = enemies[i];
      if (e && e.userData && e.userData.archetype === 'officer' && !e.userData.dead) return true;
    }
    return false;
  }

  function approach(value, target, maxDelta) {
    if (value < target) return Math.min(value + maxDelta, target);
    if (value > target) return Math.max(value - maxDelta, target);
    return value;
  }

  function angleTowards(current, target, maxStep) {
    if (typeof PhysicsLogic !== 'undefined' && PhysicsLogic.turnTowards) {
      return PhysicsLogic.turnTowards(current, target, maxStep);
    }
    var delta = target - current;
    return current + clamp(delta, -maxStep, maxStep);
  }

  function bindPhysics(physics) { physicsRef = physics; }

  function pendingSpawns() { return pending.remaining; }

  function resolveWaveIndex(waveDef, waveIndex) {
    if (typeof waveIndex === 'number' && isFinite(waveIndex)) return waveIndex;
    var waves = null;
    if (typeof WAVES !== 'undefined') waves = WAVES;
    else if (typeof require !== 'undefined') {
      try { waves = require('./logic/config').WAVES; } catch (e) { waves = null; }
    }
    var idx = waves ? waves.indexOf(waveDef) : -1;
    return idx >= 0 ? idx + 1 : 1;
  }

  function playerPosition(player) {
    var pb = player && player.physics && player.physics.playerBody;
    if (pb && pb.position) return pb.position;
    var cam = player && player.camera;
    if (cam) {
      if (typeof cam.getWorldPosition === 'function' && typeof THREE !== 'undefined') {
        return cam.getWorldPosition(new THREE.Vector3());
      }
      if (cam.position) return cam.position;
    }
    if (player && player.position) return player.position;
    return { x: 0, y: 1.7, z: 24 };
  }

  function northWallZ(world) {
    if (world && world.fort && world.fort.position && typeof world.fort.position.z === 'number') {
      return world.fort.position.z - 14; // fort-local north parapet offset
    }
    return 6;
  }

  function collectEmissiveMaterials(root) {
    var mats = [];
    if (!root || typeof root.traverse !== 'function') return mats;
    root.traverse(function (node) {
      if (!node || !node.material) return;
      var list = Array.isArray(node.material) ? node.material : [node.material];
      for (var i = 0; i < list.length; i++) {
        var m = list[i];
        if (m && m.emissive) {
          mats.push({ m: m, hex: m.emissive.getHex(), intensity: m.emissiveIntensity || 1 });
        }
      }
    });
    return mats;
  }

  function flashEnemy(enemy, critical) {
    if (!enemy) return;
    if (!enemy.userData.flashMats) enemy.userData.flashMats = collectEmissiveMaterials(enemy);
    var mats = enemy.userData.flashMats;
    var hex = critical ? CRIT_FLASH_HEX : FLASH_HEX;
    for (var i = 0; i < mats.length; i++) {
      mats[i].m.emissive.setHex(hex);
      mats[i].m.emissiveIntensity = critical ? 1.4 : 0.9;
    }
    enemy.userData.flashT = critical ? FLASH_SECONDS * 1.4 : FLASH_SECONDS;
  }

  function tickFlash(enemy, dt) {
    var t = enemy.userData.flashT || 0;
    if (t <= 0) return;
    t -= dt;
    enemy.userData.flashT = t;
    if (t > 0) return;
    var mats = enemy.userData.flashMats || [];
    for (var i = 0; i < mats.length; i++) {
      mats[i].m.emissive.setHex(mats[i].hex);
      mats[i].m.emissiveIntensity = mats[i].intensity;
    }
  }

  function trackMaterials(enemy) {
    enemy.userData.flashMats = collectEmissiveMaterials(enemy);
    enemy.userData.flashT = 0;
  }

  // Archetypes of the landing force. The officer is the one whose fall
  // breaks the momentum of the column.
  var ARCHETYPES = {
    rifleman: { variant: 'british', hp: 1, damage: 1, speed: 1, score: 100, label: 'Fusilero' },
    marine: { variant: 'marine', hp: 1.3, damage: 1.15, speed: 1.25, score: 175, label: 'Royal Marine' },
    officer: { variant: 'officer', hp: 1.9, damage: 1.25, speed: 1.1, score: 400, label: 'Oficial' },
    rocketeer: { variant: 'marine', hp: 1.25, damage: 1.1, speed: 0.9, score: 275, label: 'Cohetero Congreve' },
  };

  function attachRigWeapon(rig, visual, archetype) {
    if (!rig || !rig.weapon || !visual) return;
    var kind = archetype === 'officer' ? 'saber' : 'musket';
    if (ModelsRef && typeof ModelsRef.attachWeaponToSoldier === 'function') {
      ModelsRef.attachWeaponToSoldier(visual, rig.weapon, kind);
      return;
    }
    visual.add(rig.weapon);
    rig.weapon.position.set(0.24, 1.08, -0.05);
    rig.weapon.rotation.set(0.72, 0, 0);
    rig.weapon.scale.setScalar(1);
    if (visual.userData) visual.userData.attachedWeapon = rig.weapon;
  }

  function attachGlbVisual(pivot, rig, u) {
    if (!ModelsRef || typeof ModelsRef.hasBritishModel !== 'function' || !ModelsRef.hasBritishModel()) return null;
    if (typeof ModelsRef.makeBritishSoldier !== 'function') return null;
    var visual = ModelsRef.makeBritishSoldier();
    if (!visual) return null;
    visual.position.y = -CENTER_Y;
    attachRigWeapon(rig, visual, u ? u.archetype : 'rifleman');
    pivot.add(visual);
    if (u) u.visual = visual;
    return visual;
  }

  function makeSoldier(waveDef, archetypeName, waveIndex, spawnIndex, diffMults) {
    if (!RigRef || typeof RigRef.buildSoldier !== 'function') {
      throw new Error('Enemies.spawnWave: Rig.buildSoldier unavailable');
    }
    var arch = ARCHETYPES[archetypeName] || ARCHETYPES.rifleman;
    var dm = diffMults || {};
    var hpMult = typeof dm.enemyHpMult === 'number' ? dm.enemyHpMult : 1;
    var dmgMult = typeof dm.enemyDmgMult === 'number' ? dm.enemyDmgMult : 1;
    var rateMult = typeof dm.aiRateMult === 'number' ? dm.aiRateMult : 1;
    var rig = RigRef.buildSoldier({ faction: 'british', variant: arch.variant });
    var pivot = new THREE.Group();
    pivot.position.y = CENTER_Y;
    // The animator starts with no clip, so the march has to be started here:
    // the AI only plays a new clip when the state actually changes.
    var animator = AnimRef ? new AnimRef.Animator(rig) : null;
    if (animator) {
      animator.play(clip('walk'), { fade: 0 });
      animator.time = Math.random() * 1.05;
    }
    var wIdx = waveIndex || 1;
    var flankSpan = wIdx >= 4 ? 5.5 : 2.5;
    var maxHp = Math.max(10, Math.round(waveDef.hp * arch.hp * hpMult));
    pivot.userData = {
      type: 'british-soldier',
      kind: 'soldier',
      hp: maxHp,
      maxHp: maxHp,
      damage: Math.max(4, Math.round(waveDef.damage * arch.damage * dmgMult)),
      aiRateMult: rateMult,
      speedMult: arch.speed || 1,
      aiState: 'advance',
      animState: 'advance',
      cooldown: 0.5 + Math.random() * 1.2, // desync first volley
      offsetX: (Math.random() * 2 - 1) * flankSpan,
      targetX: 0,
      yaw: Math.PI,
      stagger: 0,
      reloadDelay: 0,
      reloadAnimT: 0,
      rocketAnimT: 0,
      crouchingInCover: false,
      rig: rig,
      animator: animator,
      archetype: archetypeName || 'rifleman',
      label: arch.label || 'Soldado',
      waveIndex: wIdx,
      kneelShooter: (archetypeName === 'rifleman' || !archetypeName) && Math.random() < 0.5,
      score: arch.score,
      lastHitCritical: false,
      breached: false,
      climbProgress: 0,
      dead: false,
    };
    if (EnemyAIRef && typeof EnemyAIRef.initSoldierAI === 'function') {
      EnemyAIRef.initSoldierAI(pivot.userData, spawnIndex || 0);
    }
    if (archetypeName === 'rocketeer' && ModelsRef && typeof ModelsRef.makeRocketeerPack === 'function') {
      var pack = ModelsRef.makeRocketeerPack();
      if (pack) {
        pack.position.set(0, 1.12 - CENTER_Y, 0.22);
        pivot.add(pack);
        pivot.userData.rocketeerPack = pack;
      }
    }
    if (!attachGlbVisual(pivot, rig, pivot.userData)) {
      rig.group.position.y = -CENTER_Y; // pivot sits at the body centre
      pivot.add(rig.group);
    }
    return pivot;
  }

  function refreshSoldierVisuals(list) {
    if (!Array.isArray(list) || !ModelsRef || typeof ModelsRef.makeBritishSoldier !== 'function') return 0;
    var refreshed = 0;
    for (var i = 0; i < list.length; i++) {
      var enemy = list[i];
      var u = enemy && enemy.userData;
      if (!u || u.kind !== 'soldier' || u.dead || u.visual) continue;
      if (!attachGlbVisual(enemy, u.rig, u)) continue;
      if (u.rig && u.rig.group && u.rig.group.parent) u.rig.group.parent.remove(u.rig.group);
      trackMaterials(enemy);
      refreshed++;
    }
    return refreshed;
  }

  function makeArtillery(diffMults) {
    if (!ModelsRef || typeof ModelsRef.makeCannon !== 'function') {
      throw new Error('Enemies.spawnWave: Models.makeCannon unavailable');
    }
    var dm = diffMults || {};
    var hpMult = typeof dm.enemyHpMult === 'number' ? dm.enemyHpMult : 1;
    var fortMult = typeof dm.fortDmgMult === 'number' ? dm.fortDmgMult : 1;
    var gun = ModelsRef.makeCannon();
    var maxHp = Math.max(40, Math.round(ARTILLERY_HP * hpMult));
    gun.userData = {
      type: 'enemy-artillery',
      kind: 'artillery',
      label: 'Artillería británica',
      hp: maxHp,
      maxHp: maxHp,
      damage: Math.max(4, Math.round(ARTILLERY_DAMAGE * fortMult)),
      aiState: 'static',
      cooldown: ARTILLERY_INTERVAL * 0.5, // first round lands sooner
      yaw: Math.PI,
      dead: false,
    };
    return gun;
  }

  function placeSoldier(enemy, spawnList, index) {
    var sp = spawnList[index % spawnList.length];
    var jitterX = (Math.random() * 2 - 1) * 1.5;
    var jitterZ = (Math.random() * 2 - 1) * 2.0;
    enemy.position.set(clamp(sp.x + jitterX, -30, 30), CENTER_Y, sp.z + jitterZ);
    enemy.userData.targetX = clamp(sp.x, -WALL_HALF_SPAN, WALL_HALF_SPAN);
    enemy.rotation.y = Math.PI; // model faces -Z; face the fort (+Z)
    return enemy;
  }

  function attachBody(enemy, kind) {
    if (!physicsRef) return null;
    var entry = physicsRef.addEnemyBody(enemy, kind);
    enemy.userData.entry = entry;
    enemy.userData.body = entry.body;
    return entry;
  }

  function archetypeFor(waveDef, index) {
    var list = waveDef && waveDef.archetypes;
    if (!list || !list.length) return 'rifleman';
    return list[index % list.length];
  }

  function spawnIntoWave(scene, waveDef, into, spawnIndex) {
    var enemy = makeSoldier(waveDef, archetypeFor(waveDef, spawnIndex), pending.waveIndex, spawnIndex, pending.diffMults);
    placeSoldier(enemy, pending.spawnPoints || SPAWN_POINTS, spawnIndex);
    scene.add(enemy);
    trackMaterials(enemy);
    attachBody(enemy, 'soldier');
    if (into) into.push(enemy);
    return enemy;
  }

  function spawnWave(scene, waveDef, spawnInto, waveIndex, diffMults) {
    if (!scene) throw new Error('Enemies.spawnWave: scene is required');
    if (!waveDef) throw new Error('Enemies.spawnWave: waveDef is required');
    var into = Array.isArray(spawnInto) ? spawnInto : [];
    var index = resolveWaveIndex(waveDef, waveIndex);

    if (EnemyAIRef && typeof EnemyAIRef.createSquadState === 'function') {
      squad = EnemyAIRef.createSquadState();
    }
    prevPlayerPos = null;

    pending.waveDef = waveDef;
    pending.waveIndex = index;
    pending.interval = waveDef.interval || 1;
    pending.timer = pending.interval;
    pending.spawnInto = into;
    pending.scene = scene;
    pending.spawnPoints = SPAWN_POINTS;
    pending.diffMults = diffMults || null;

    var first = makeSoldier(waveDef, archetypeFor(waveDef, 0), index, 0, pending.diffMults);
    placeSoldier(first, SPAWN_POINTS, Math.floor(Math.random() * SPAWN_POINTS.length));
    scene.add(first);
    trackMaterials(first);
    attachBody(first, 'soldier');
    into.push(first);
    pending.remaining = Math.max(0, (waveDef.count || 0) - 1);
    pending.spawnedCount = 1;

    // Objective artillery: a gun crew on the beach. It is not a body to
    // count against the wave, but it is the priority target.
    var gunCount = typeof waveDef.artillery === 'number'
      ? waveDef.artillery
      : (index >= 2 ? 1 : 0);
    for (var gi = 0; gi < gunCount; gi++) {
      var gun = makeArtillery(pending.diffMults);
      var gx = (Math.random() * 2 - 1) * 20;
      gun.position.set(gx, 0, -36 - Math.random() * 4 - gi * 5);
      gun.rotation.y = Math.PI; // barrel toward the fort
      scene.add(gun);
      trackMaterials(gun);
      attachBody(gun, 'artillery');
      into.push(gun);
    }

    return into;
  }

  // Hits are applied by main.js (projectiles and melee both route here).
  function applyHit(enemy, damage, dir, point, kind) {
    if (!enemy || !enemy.userData) return false;
    var u = enemy.userData;
    if (typeof u.hp !== 'number' || u.hp <= 0) return false;
    var finalDamage = damage;
    var isCrit = false;
    if (u.kind === 'soldier' && (kind === 'musket' || kind === 'shotgun' || kind === 'jingal') && point && isHeadshotFn) {
      var feetY = (u.body ? u.body.position.y : enemy.position.y) - CENTER_Y;
      if (isHeadshotFn(point.y, feetY)) {
        finalDamage = Math.round(damage * (COMBAT_CFG.headshotMult || 1.85));
        isCrit = true;
      }
    }
    u.lastHitCritical = isCrit;
    u.hp -= finalDamage;
    flashEnemy(enemy, isCrit);

    var dx = dir && Number.isFinite(dir.x) ? dir.x : 0;
    var dz = dir && Number.isFinite(dir.z) ? dir.z : 1;
    var len = Math.hypot(dx, dz);
    if (len < 1e-6) { dx = 0; dz = 1; len = 1; }
    dx /= len;
    dz /= len;
    u.lastHitDir = { x: dx, z: dz };
    u.lastHitKind = kind;
    u.stagger = Math.max(u.stagger || 0, isCrit ? 0.42 : 0.28);
    if (EnemyAIRef && typeof EnemyAIRef.applySuppression === 'function') {
      EnemyAIRef.applySuppression(u, isCrit ? 0.72 : (kind === 'shotgun' ? 0.22 : 0.45));
    }
    if (u.archetype === 'rocketeer') {
      u.repositionTimer = 3.2;
      u.repositionTarget = null;
    }
    var rightX = Math.cos(u.yaw || 0);
    var rightZ = -Math.sin(u.yaw || 0);
    var hitSide = (dx * rightX + dz * rightZ) >= 0 ? 1 : -1;
    if (u.animator) {
      var hitClip = (AnimRef && AnimRef.Clips && AnimRef.Clips.hit)
        ? AnimRef.Clips.hit(hitSide, isCrit)
        : clip('hit');
      u.animator.playAdditive(hitClip, 1);
    }
    if (u.visual && ModelsRef && typeof ModelsRef.triggerSoldierHit === 'function') {
      ModelsRef.triggerSoldierHit(u.visual, { critical: isCrit, side: hitSide });
    }

    var body = u.body;
    if (body && u.kind === 'soldier') {
      var strength = kind === 'cannon' ? 2.0
        : (kind === 'sable' ? 2.4
          : (kind === 'jingal' ? 1.8
            : (kind === 'shotgun' ? 0.12 : 0.7)));
      body.velocity.x += dx * strength;
      body.velocity.z += dz * strength;
    }
    return true;
  }

  function removeDead(list, i) {
    var enemy = list[i];
    var u = enemy.userData || {};
    u.dead = true;
    var dir = u.lastHitDir || { x: 0, z: -1 };

    if (EnemyAIRef) {
      if (typeof EnemyAIRef.releaseCover === 'function') EnemyAIRef.releaseCover(u, squad);
      if (typeof EnemyAIRef.notifyComradeDown === 'function') EnemyAIRef.notifyComradeDown(squad, list, enemy);
    }

    // The corpse leaves the AI loop, so clear any hit-flash emissive here.
    var mats = u.flashMats || [];
    for (var m = 0; m < mats.length; m++) {
      mats[m].m.emissive.setHex(mats[m].hex);
      mats[m].m.emissiveIntensity = mats[m].intensity;
    }
    u.flashT = 0;

    if (u.kind === 'soldier') {
      if (ModelsRef && typeof ModelsRef.playSoldierDeath === 'function') {
        ModelsRef.playSoldierDeath(u.visual);
      } else if (ModelsRef && typeof ModelsRef.stopSoldierAnimation === 'function') {
        ModelsRef.stopSoldierAnimation(u.visual);
      }
      if (physicsRef && u.entry) physicsRef.ragdoll(u.entry, dir.x, dir.z);
      if (u.animator) {
        u.animator.play(clip('death'), {
          fade: 0.05,
          onEnd: function () {
            if (u.animator) u.animator.play(clip('limp'), { fade: 0.2 });
          },
        });
      }
      corpses.push({ enemy: enemy, timer: CORPSE_SECONDS });
      list.splice(i, 1);
      return enemy;
    }

    // Artillery: the gun is removed outright, with a debris burst.
    if (physicsRef) {
      physicsRef.spawnDebris(
        { x: enemy.position.x, y: 0.8, z: enemy.position.z },
        { x: 0, y: 1, z: 0 },
        5
      );
      if (u.body) physicsRef.removeBody(u.body);
    }
    if (enemy.parent) enemy.parent.remove(enemy);
    list.splice(i, 1);
    return enemy;
  }

  function updateCorpses(dt) {
    for (var i = corpses.length - 1; i >= 0; i--) {
      var c = corpses[i];
      if (c.enemy && c.enemy.userData) {
        if (ModelsRef && typeof ModelsRef.updateSoldierAnimation === 'function' && c.enemy.userData.visual) {
          ModelsRef.updateSoldierAnimation(c.enemy.userData.visual, dt, 0, 'dead');
        } else if (c.enemy.userData.animator) {
          c.enemy.userData.animator.update(dt);
        }
      }
      c.timer -= dt;
      if (c.timer > 0) continue;
      var body = c.enemy && c.enemy.userData ? c.enemy.userData.body : null;
      if (physicsRef && body) physicsRef.removeBody(body);
      if (c.enemy && c.enemy.parent) c.enemy.parent.remove(c.enemy);
      corpses.splice(i, 1);
    }
  }

  function fireMusket(enemy, playerPos, effects, eyeHeightOffset, playerVel, moving) {
    var body = enemy.userData.body;
    if (!body) return;
    var pos = body.position;
    var eye = { x: pos.x, y: pos.y + ENEMY_MUZZLE_Y, z: pos.z };
    // Predictive upper-body aim (mild lead when moving, penalized under suppression).
    var target = (EnemyAIRef && typeof EnemyAIRef.computeAimTarget === 'function')
      ? EnemyAIRef.computeAimTarget(pos, playerPos, playerVel, enemy.userData, eyeHeightOffset)
      : { x: playerPos.x, y: playerPos.y + (typeof eyeHeightOffset === 'number' ? eyeHeightOffset : 0.75), z: playerPos.z };
    var dx = target.x - eye.x;
    var dy = target.y - eye.y;
    var dz = target.z - eye.z;
    var len = Math.hypot(dx, dy, dz) || 1;
    var dir = { x: dx / len, y: dy / len, z: dz / len };
    var muzzle = {
      x: eye.x + dir.x * 0.45,
      y: eye.y + dir.y * 0.45,
      z: eye.z + dir.z * 0.45,
    };
    var spread = (EnemyAIRef && typeof EnemyAIRef.computeSpread === 'function')
      ? EnemyAIRef.computeSpread(ENEMY_SPREAD, enemy.userData, moving)
      : ENEMY_SPREAD;
    if (physicsRef) {
      physicsRef.fireMusket({
        from: muzzle,
        dir: dir,
        spread: spread,
        damage: enemy.userData.damage || 10,
        owner: 'enemy',
      });
    }
    if (effects && typeof effects.muzzleFlash === 'function') {
      effects.muzzleFlash(muzzle, dir);
    }
    if (enemy.userData.animator) enemy.userData.animator.playAdditive(clip('fire'), 1);
    if (enemy.userData.visual && ModelsRef && typeof ModelsRef.triggerSoldierFire === 'function') {
      ModelsRef.triggerSoldierFire(enemy.userData.visual);
    }
    enemy.userData.reloadDelay = 0.28;
    enemy.userData.reloadAnimT = 1.65;
    flashEnemy(enemy);
    if (typeof sfx !== 'undefined' && sfx && typeof sfx.enemyShot === 'function') {
      sfx.enemyShot(muzzle);
    }
  }

  function fireCongreveRocket(enemy, wallZ, effects, targetXOverride) {
    var body = enemy.userData.body;
    if (!body) return;
    var pos = body.position;
    var muzzle = { x: pos.x, y: pos.y + 0.55, z: pos.z + 0.4 };
    var baseTx = typeof targetXOverride === 'number' ? targetXOverride : pos.x;
    var tx = clamp(baseTx + (Math.random() - 0.5) * 7.5, -15, 15);
    var tz = wallZ + 2 + Math.random() * 10;
    var target = { x: tx, y: 0.4, z: tz };
    if (physicsRef && typeof physicsRef.fireRocket === 'function') {
      physicsRef.fireRocket({
        from: muzzle,
        target: target,
        owner: 'enemy',
        speed: 38,
        blastRadius: 3.8,
        blastDamage: 22,
        fortDamage: 7,
      });
    } else if (physicsRef && typeof physicsRef.fireCannon === 'function') {
      physicsRef.fireCannon({
        from: muzzle,
        target: target,
        owner: 'enemy',
        speed: 45,
        blastRadius: 3.4,
        blastDamage: 20,
        fortDamage: 7,
      });
    }
    if (effects && typeof effects.muzzleFlash === 'function') {
      effects.muzzleFlash(muzzle, { x: 0, y: 0.25, z: 1 }, { big: true });
    }
    if (enemy.userData.animator) enemy.userData.animator.playAdditive(clip('fire'), 1);
    if (enemy.userData.visual && ModelsRef && typeof ModelsRef.triggerSoldierFire === 'function') {
      ModelsRef.triggerSoldierFire(enemy.userData.visual);
    }
    enemy.userData.rocketAnimT = 0.9;
    enemy.userData.repositionTimer = 3.5;
    enemy.userData.repositionTarget = null;
    flashEnemy(enemy);
    if (typeof sfx !== 'undefined' && sfx) {
      if (typeof sfx.rocketLaunch === 'function') sfx.rocketLaunch(muzzle);
      else if (typeof sfx.enemyShot === 'function') sfx.enemyShot(muzzle);
    }
  }

  function nearestLadderX(x) {
    var best = LADDER_XS[0];
    var bestDist = Math.abs(x - best);
    for (var i = 1; i < LADDER_XS.length; i++) {
      var d = Math.abs(x - LADDER_XS[i]);
      if (d < bestDist) { bestDist = d; best = LADDER_XS[i]; }
    }
    return best;
  }

  function staggerEnemy(enemy, seconds, awayFromPos) {
    if (!enemy || !enemy.userData || enemy.userData.dead) return;
    var u = enemy.userData;
    u.stagger = Math.max(u.stagger || 0, seconds || 1.4);
    if (u.animator) {
      var parryHit = (AnimRef && AnimRef.Clips && AnimRef.Clips.hit)
        ? AnimRef.Clips.hit(1, true)
        : clip('hit');
      u.animator.playAdditive(parryHit, 1);
    }
    if (u.visual && ModelsRef && typeof ModelsRef.triggerSoldierHit === 'function') {
      ModelsRef.triggerSoldierHit(u.visual, { parry: true, critical: true });
    }
    if (u.body && awayFromPos) {
      var dx = u.body.position.x - awayFromPos.x;
      var dz = u.body.position.z - awayFromPos.z;
      var len = Math.hypot(dx, dz) || 1;
      u.body.velocity.x += (dx / len) * 3.2;
      u.body.velocity.z += (dz / len) * 3.2;
    }
  }

  function fireArtillery(enemy, effects) {
    enemy.updateMatrixWorld(true);
    var muzzle = enemy.localToWorld(new THREE.Vector3(0, 0.87, -1.42));
    var tx = ARTILLERY_TARGET.minX + Math.random() * (ARTILLERY_TARGET.maxX - ARTILLERY_TARGET.minX);
    var tz = ARTILLERY_TARGET.minZ + Math.random() * (ARTILLERY_TARGET.maxZ - ARTILLERY_TARGET.minZ);
    var target = { x: tx, y: 0.2, z: tz };
    if (physicsRef) {
      physicsRef.fireCannon({
        from: { x: muzzle.x, y: muzzle.y, z: muzzle.z },
        target: target,
        owner: 'enemy',
        speed: 62,
        blastRadius: 3.4,
        blastDamage: 25,
        fortDamage: ARTILLERY_DAMAGE,
      });
    }
    var dx = target.x - muzzle.x;
    var dz = target.z - muzzle.z;
    var len = Math.hypot(dx, dz) || 1;
    var dir = { x: dx / len, y: 0.15, z: dz / len };
    if (effects && typeof effects.muzzleFlash === 'function') {
      effects.muzzleFlash(muzzle, dir, { big: true });
    }
    if (typeof enemy.userData.triggerRecoil === 'function') enemy.userData.triggerRecoil();
    flashEnemy(enemy);
    if (typeof sfx !== 'undefined' && sfx) {
      if (typeof sfx.cannon === 'function') sfx.cannon(muzzle);
      else if (typeof sfx.enemyShot === 'function') sfx.enemyShot(muzzle);
    }
  }

  function knockDownLadder(enemies, ladderX, wallZOverride) {
    if (!Array.isArray(enemies)) return 0;
    var wallZ = typeof wallZOverride === 'number' ? wallZOverride : 6;
    var knocked = 0;
    for (var i = 0; i < enemies.length; i++) {
      var e = enemies[i];
      var u = e && e.userData;
      if (!u || u.dead || u.aiState !== 'climb') continue;
      var ex = u.climbX != null ? u.climbX : (u.body ? u.body.position.x : e.position.x);
      if (Math.abs(ex - ladderX) > 2.2) continue;
      u.aiState = 'advance';
      u.tacticalState = 'suppressed';
      u.climbProgress = 0;
      u.stagger = Math.max(u.stagger || 0, 1.8);
      if (u.body) {
        u.body.position.y = CENTER_Y;
        u.body.position.z = wallZ - 2.6;
        u.body.velocity.z = -4.2;
        u.body.velocity.y = 1.4;
      } else {
        e.position.y = CENTER_Y;
        e.position.z = wallZ - 2.6;
      }
      applyHit(e, 35, { x: 0, z: -1 }, null, 'ladder');
      knocked++;
    }
    return knocked;
  }

  function getPriorityThreat(enemies) {
    if (!Array.isArray(enemies)) return null;
    var bestOfficer = null;
    var bestArtillery = null;
    var bestRocketeer = null;
    for (var i = 0; i < enemies.length; i++) {
      var e = enemies[i];
      var u = e && e.userData;
      if (!u || u.dead || !(u.hp > 0)) continue;
      if (u.archetype === 'officer' && !bestOfficer) bestOfficer = u;
      else if (u.kind === 'artillery' && !bestArtillery) bestArtillery = u;
      else if (u.archetype === 'rocketeer' && !bestRocketeer) bestRocketeer = u;
    }
    var pick = bestOfficer || bestArtillery || bestRocketeer;
    if (!pick) return null;
    return {
      label: pick.label || (pick.kind === 'artillery' ? 'Artillería británica' : 'Oficial británico'),
      hp: Math.max(0, pick.hp),
      maxHp: pick.maxHp || Math.max(1, pick.hp),
      kind: pick.archetype || pick.kind,
    };
  }

  function notifySuppression(enemies, point, radius, amount) {
    if (!EnemyAIRef || typeof EnemyAIRef.notifyIncomingFire !== 'function') return 0;
    return EnemyAIRef.notifyIncomingFire(enemies, point, radius, amount);
  }

  function getSquadState() {
    return squad;
  }

  function updateEnemies(dt, player, world, callbacks) {
    dt = clamp(dt || 0, 0, 0.1);
    callbacks = callbacks || {};
    updateCorpses(dt);
    var enemies = (player && Array.isArray(player.enemies)) ? player.enemies : [];
    var playerPos = playerPosition(player);
    var playerVel = { x: 0, z: 0 };
    var pb = player && player.physics && player.physics.playerBody;
    if (pb && pb.velocity && isFinite(pb.velocity.x) && isFinite(pb.velocity.z)) {
      playerVel.x = pb.velocity.x;
      playerVel.z = pb.velocity.z;
    } else if (prevPlayerPos && dt > 1e-4) {
      playerVel.x = (playerPos.x - prevPlayerPos.x) / dt;
      playerVel.z = (playerPos.z - prevPlayerPos.z) / dt;
    }
    prevPlayerPos = { x: playerPos.x, z: playerPos.z };

    var wallZ = northWallZ(world);
    var fortIntegrity = (player && player.state && typeof player.state.fortIntegrity === 'number')
      ? player.state.fortIntegrity
      : 100;
    var wallRush = fortIntegrity < LOW_FORT_INTEGRITY;
    var coverPoints = (world && Array.isArray(world.beachCover)) ? world.beachCover : [];
    var effects = callbacks.effects || null;

    // --- Trickle spawning ---
    if (pending.remaining > 0) {
      pending.timer -= dt;
      while (pending.timer <= 0 && pending.remaining > 0) {
        var idx = pending.spawnedCount || 0;
        spawnIntoWave(pending.scene, pending.waveDef, pending.spawnInto, idx);
        pending.spawnedCount = idx + 1;
        pending.remaining -= 1;
        pending.timer += pending.interval;
      }
    }

    // --- Squad-level tactical director (Officer aura, volleys, morale, flanks, cover) ---
    function flushTacticalOrders() {
      if (!EnemyAIRef || !squad || typeof EnemyAIRef.popOrders !== 'function') return;
      var orders = EnemyAIRef.popOrders(squad);
      for (var oi = 0; oi < orders.length; oi++) {
        var ord = orders[oi];
        if ((ord.kind === 'volley' || ord.kind === 'flank') && ModelsRef && typeof ModelsRef.triggerSoldierMelee === 'function') {
          for (var ok = 0; ok < enemies.length; ok++) {
            var oe = enemies[ok];
            if (oe && oe.userData && oe.userData.archetype === 'officer' && !oe.userData.dead && oe.userData.visual) {
              ModelsRef.triggerSoldierMelee(oe.userData.visual);
              break;
            }
          }
        }
        if (typeof callbacks.onTacticalOrder === 'function') callbacks.onTacticalOrder(ord);
      }
    }
    if (EnemyAIRef && squad && typeof EnemyAIRef.updateSquad === 'function') {
      EnemyAIRef.updateSquad(squad, enemies, playerPos, wallZ, coverPoints, dt);
      flushTacticalOrders();
    }
    var officer = officerAlive(enemies);

    // --- Per-enemy AI (backwards so splice-on-death is safe) ---
    for (var i = enemies.length - 1; i >= 0; i--) {
      var enemy = enemies[i];
      if (!enemy || !enemy.userData) continue;
      var u = enemy.userData;

      if (typeof u.hp === 'number' && u.hp <= 0) {
        var deadEnemy = removeDead(enemies, i);
        if (typeof callbacks.onEnemyKilled === 'function') callbacks.onEnemyKilled(deadEnemy);
        continue;
      }

      tickFlash(enemy, dt);

      if (u.kind === 'artillery') {
        if (typeof u.updateRecoil === 'function') u.updateRecoil(dt);
        u.cooldown -= dt;
        if (u.cooldown <= 0) {
          u.cooldown = ARTILLERY_INTERVAL;
          fireArtillery(enemy, effects);
        }
        continue;
      }

      var body = u.body;
      if (!body) continue;
      var pos = body.position;
      var dx = playerPos.x - pos.x;
      var dz = playerPos.z - pos.z;
      var distPlayer = Math.hypot(dx, dz);
      var distWall = wallZ - pos.z;
      var eyeOffset = (player && typeof player.getEyeHeightOffset === 'function')
        ? player.getEyeHeightOffset()
        : 0.75;
      var playerChest = { x: playerPos.x, y: playerPos.y + Math.min(0.35, eyeOffset), z: playerPos.z };
      var playerHead = { x: playerPos.x, y: playerPos.y + eyeOffset, z: playerPos.z };
      var eye = { x: pos.x, y: pos.y + ENEMY_MUZZLE_Y, z: pos.z };
      var aimPitch = Math.atan2(playerHead.y - eye.y, Math.max(1.5, distPlayer));
      var canSeeChest = physicsRef
        ? physicsRef.lineOfSight(eye, playerChest)
        : true;
      var canSeePlayer = physicsRef
        ? physicsRef.lineOfSight(eye, playerHead)
        : true;
      var atWall = !u.breached && distWall <= MELEE_RANGE;
      var atPlayer = distPlayer <= MELEE_RANGE && canSeeChest;

      function syncSoldierVisual(moveSpeed) {
        updateEnemyAnim(enemy, dt, moveSpeed);
        if (u.kind === 'soldier' && u.visual && ModelsRef && typeof ModelsRef.updateSoldierAnimation === 'function') {
          var reloadingNow = (u.aiState === 'shoot' || u.crouchingInCover) && u.archetype !== 'rocketeer' && u.archetype !== 'officer' && u.reloadAnimT > 0 && u.reloadDelay <= 0;
          ModelsRef.updateSoldierAnimation(u.visual, dt, moveSpeed, reloadingNow ? 'reload' : u.aiState, {
            archetype: u.archetype,
            kneel: u.crouchingInCover || (u.aiState === 'shoot' && u.kneelShooter),
            aimPitch: aimPitch,
            reloading: reloadingNow,
          });
        }
      }

      function triggerMeleeStrike() {
        if (u.visual && ModelsRef && typeof ModelsRef.triggerSoldierMelee === 'function') {
          ModelsRef.triggerSoldierMelee(u.visual);
        }
        if (u.animator) {
          var mName = u.archetype === 'officer' ? 'officerMelee' : 'melee';
          u.animator.play(clip(mName), { fade: 0.06, restart: true });
        }
      }

      if (u.stagger > 0) {
        u.stagger -= dt;
        u.yaw = angleTowards(u.yaw, Math.atan2(dx, dz) + Math.PI, ENEMY_TURN_RATE * dt);
        enemy.rotation.y = u.yaw;
        body.quaternion.setFromEuler(0, u.yaw, 0);
        syncSoldierVisual(0);
        continue;
      }

      // Active bamboo ladder climb in waves >= 5 for marines reaching the north parapet.
      if (u.aiState === 'climb') {
        u.climbProgress = (u.climbProgress || 0) + dt * 0.55;
        var p = clamp(u.climbProgress, 0, 1);
        var lx = u.climbX != null ? u.climbX : pos.x;
        var climbY = p < 0.55
          ? CENTER_Y + (p / 0.55) * 1.45
          : 2.35 - ((p - 0.55) / 0.45) * 1.45;
        var climbZ = (wallZ - 0.9) + p * 2.5;
        pos.x = approach(pos.x, lx, 4 * dt);
        pos.y = climbY;
        pos.z = climbZ;
        body.velocity.x = 0;
        body.velocity.y = 0;
        body.velocity.z = 0;
        u.yaw = Math.PI;
        enemy.rotation.y = u.yaw;
        body.quaternion.setFromEuler(0, u.yaw, 0);
        syncSoldierVisual(SPEED);
        if (p >= 1) {
          u.breached = true;
          u.aiState = 'advance';
          pos.y = CENTER_Y;
        }
        continue;
      }

      var desiredX = 0;
      var desiredZ = 0;
      u.crouchingInCover = false;

      if (atPlayer) {
        u.aiState = 'melee';
        u.tacticalState = 'melee';
        u.yaw = angleTowards(u.yaw, Math.atan2(dx, dz) + Math.PI, ENEMY_TURN_RATE * dt);
        u.cooldown -= dt;
        if (u.cooldown <= 0) {
          u.cooldown = MELEE_COOLDOWN;
          triggerMeleeStrike();
          if (typeof callbacks.onEnemyDamagePlayer === 'function') {
            callbacks.onEnemyDamagePlayer(u.damage || 10, enemy);
          }
        }
      } else if (atWall && u.archetype === 'marine' && (u.waveIndex || 1) >= 5 && !u.breached) {
        var lxTarget = nearestLadderX(pos.x);
        var nowTime = (player && player.state && player.state.time) || 0;
        var ladderBlocked = false;
        if (world && Array.isArray(world.ladders)) {
          for (var liCheck = 0; liCheck < world.ladders.length; liCheck++) {
            var lc = world.ladders[liCheck];
            if (Math.abs(lc.position.x - lxTarget) < 1.2 && lc.userData && (lc.userData.knockedUntil || 0) > nowTime) {
              ladderBlocked = true;
            }
          }
        }
        if (!ladderBlocked && Math.abs(pos.x - lxTarget) <= 2.4) {
          u.aiState = 'climb';
          u.tacticalState = 'climb';
          u.climbX = lxTarget;
          u.climbProgress = 0;
          if (world && Array.isArray(world.ladders)) {
            for (var li = 0; li < world.ladders.length; li++) {
              if (Math.abs(world.ladders[li].position.x - lxTarget) < 1.2) {
                world.ladders[li].visible = true;
              }
            }
          }
        } else {
          u.aiState = 'advance';
          u.tacticalState = 'flank';
          desiredX = Math.sign(lxTarget - pos.x) * SPEED * (u.speedMult || 1);
          desiredZ = 0;
          u.yaw = angleTowards(u.yaw, Math.atan2(desiredX, 0.2) + Math.PI, ENEMY_TURN_RATE * dt);
        }
      } else if (atWall) {
        u.aiState = 'melee';
        u.tacticalState = 'melee';
        u.yaw = angleTowards(u.yaw, Math.PI, ENEMY_TURN_RATE * dt);
        u.cooldown -= dt;
        if (u.cooldown <= 0) {
          u.cooldown = MELEE_COOLDOWN;
          triggerMeleeStrike();
          if (typeof callbacks.onEnemyReachWall === 'function') {
            callbacks.onEnemyReachWall(enemy);
          } else if (typeof callbacks.onEnemyDamageFort === 'function') {
            callbacks.onEnemyDamageFort(u.damage || 10);
          }
          var nowWallT = (player && player.state && player.state.time) || 0;
          if (world && Array.isArray(world.ladders)) {
            for (var ldi = 0; ldi < world.ladders.length; ldi++) {
              var ld = world.ladders[ldi];
              if (!ld.userData || (ld.userData.knockedUntil || 0) <= nowWallT) ld.visible = true;
            }
          }
          if (effects && typeof effects.impact === 'function') {
            effects.impact({ x: pos.x, y: 1.0, z: wallZ - 0.7 }, { x: 0, y: 0, z: -1 }, 'wall');
          }
        }
      } else if (EnemyAIRef && typeof EnemyAIRef.decideSoldier === 'function') {
        var decision = EnemyAIRef.decideSoldier(u, {
          pos: pos,
          playerPos: playerPos,
          playerVel: playerVel,
          wallZ: wallZ,
          wallHalfSpan: WALL_HALF_SPAN,
          shootRange: SHOOT_RANGE,
          distPlayer: distPlayer,
          canSeePlayer: canSeePlayer,
          wallRush: wallRush,
          squad: squad,
          coverPoints: coverPoints,
          ladderXs: LADDER_XS,
          dt: dt,
        });

        u.crouchingInCover = !!decision.crouch;
        var hasMove = !!(decision.moveTarget && decision.paceMult > 0.01);

        if (u.archetype === 'rocketeer' && decision.state === 'shoot' && decision.wantFire) {
          u.aiState = 'shoot';
          u.yaw = angleTowards(u.yaw, Math.PI, ENEMY_TURN_RATE * dt);
          u.cooldown -= dt;
          if (u.cooldown <= 0) {
            u.cooldown = ROCKET_INTERVAL;
            fireCongreveRocket(enemy, wallZ, effects, decision.rocketTargetX);
          }
        } else {
          if (hasMove) {
            var dir = steerFn({ x: pos.x, z: pos.z }, decision.moveTarget);
            var pace = SPEED * (u.speedMult || 1) * decision.paceMult * (officer ? 1.08 : 1);
            desiredX = dir.x * pace;
            desiredZ = dir.z * pace;

            // Soft separation keeps squads in realistic skirmish / line spacing.
            for (var j = 0; j < enemies.length; j++) {
              if (j === i) continue;
              var other = enemies[j];
              if (!other || !other.userData || !other.userData.body) continue;
              var op = other.userData.body.position;
              var ox = pos.x - op.x;
              var oz = pos.z - op.z;
              var od = Math.hypot(ox, oz);
              if (od > 0.0001 && od < SEPARATION_RADIUS) {
                var push = (SEPARATION_RADIUS - od) * SEPARATION_PUSH;
                desiredX += (ox / od) * push;
                desiredZ += (oz / od) * push;
              }
            }
          }

          if (decision.wantFire && canSeePlayer) {
            u.aiState = hasMove ? 'advance' : 'shoot';
            u.yaw = angleTowards(u.yaw, Math.atan2(dx, dz) + Math.PI, ENEMY_TURN_RATE * dt);
            u.cooldown -= dt;
            if (u.cooldown <= 0) {
              u.cooldown = SHOOT_COOLDOWN * (decision.cooldownMult || 1) * (u.aiRateMult || 1);
              fireMusket(enemy, playerPos, effects, eyeOffset, playerVel, hasMove);
            }
          } else if (hasMove) {
            u.aiState = 'advance';
            // Keep facing the fort while strafing/repositioning laterally, else face travel vector.
            var targetYaw = (decision.state === 'reposition' && canSeePlayer)
              ? Math.atan2(dx, dz) + Math.PI
              : Math.atan2(desiredX, desiredZ) + Math.PI;
            u.yaw = angleTowards(u.yaw, targetYaw, ENEMY_TURN_RATE * dt);
          } else {
            // Holding crouched cover / recovering suppression while facing threat.
            u.aiState = 'shoot';
            u.cooldown = Math.max(0, (u.cooldown || 0) - dt);
            u.yaw = angleTowards(u.yaw, Math.atan2(dx, dz) + Math.PI, ENEMY_TURN_RATE * dt);
          }
        }
      } else if (u.archetype === 'rocketeer' && pos.z >= -32 && pos.z <= wallZ - 12) {
        u.aiState = 'shoot';
        u.yaw = angleTowards(u.yaw, Math.PI, ENEMY_TURN_RATE * dt);
        u.cooldown -= dt;
        if (u.cooldown <= 0) {
          u.cooldown = ROCKET_INTERVAL;
          fireCongreveRocket(enemy, wallZ, effects);
        }
      } else if (!u.breached && !wallRush && distPlayer <= SHOOT_RANGE && canSeePlayer) {
        u.aiState = 'shoot';
        u.yaw = angleTowards(u.yaw, Math.atan2(dx, dz) + Math.PI, ENEMY_TURN_RATE * dt);
        u.cooldown -= dt;
        if (u.cooldown <= 0) {
          u.cooldown = SHOOT_COOLDOWN * (officer ? 0.78 : 1);
          fireMusket(enemy, playerPos, effects, eyeOffset, playerVel, false);
        }
      } else {
        u.aiState = 'advance';
        var goal = u.breached
          ? { x: playerPos.x, z: playerPos.z }
          : { x: clamp((u.targetX || 0) + (u.offsetX || 0), -WALL_HALF_SPAN, WALL_HALF_SPAN), z: wallZ };
        var fallbackDir = steerFn({ x: pos.x, z: pos.z }, goal);
        var fallbackPace = SPEED * (u.speedMult || 1) * (officer ? 1.12 : 1);
        desiredX = fallbackDir.x * fallbackPace;
        desiredZ = fallbackDir.z * fallbackPace;
        u.yaw = angleTowards(u.yaw, Math.atan2(fallbackDir.x, fallbackDir.z) + Math.PI, ENEMY_TURN_RATE * dt);
      }

      var wantsMove = Math.abs(desiredX) + Math.abs(desiredZ) > 0.05;
      var rate = (wantsMove ? ENEMY_ACCEL : ENEMY_DECEL) * dt;
      body.velocity.x = approach(body.velocity.x, desiredX, rate);
      body.velocity.z = approach(body.velocity.z, desiredZ, rate);
      enemy.rotation.y = u.yaw;
      body.quaternion.setFromEuler(0, u.yaw, 0);
      syncSoldierVisual(Math.hypot(body.velocity.x, body.velocity.z));
    }
    flushTacticalOrders();
  }

  return {
    bindPhysics: bindPhysics,
    spawnWave: spawnWave,
    updateEnemies: updateEnemies,
    applyHit: applyHit,
    staggerEnemy: staggerEnemy,
    flashEnemy: flashEnemy,
    pendingSpawns: pendingSpawns,
    updateCorpses: updateCorpses,
    refreshSoldierVisuals: refreshSoldierVisuals,
    notifySuppression: notifySuppression,
    getSquadState: getSquadState,
    knockDownLadder: knockDownLadder,
    getPriorityThreat: getPriorityThreat,
    SPAWN_POINTS: SPAWN_POINTS,
    CORPSE_SECONDS: CORPSE_SECONDS,
  };
})();

if (typeof module !== 'undefined') module.exports = Enemies;
