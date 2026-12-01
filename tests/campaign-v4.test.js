const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const THREE = require('../vendor/three.min.js');
const { createCanvas } = require('./helpers/fake-canvas.js');

const Config = require('../js/logic/config');
const State = require('../js/logic/state');
const Settings = require('../js/logic/settings');
const Achievements = require('../js/logic/achievements');
const CAMPAIGN = require('../js/story/campaign');
const { AllyLogic } = require('../js/logic/ally');
const { sfx } = require('../js/audio');

// Prepare cannon-es + GamePhysics + Enemies in Node for physics/tactical tests
const cannonSandbox = { console, performance };
vm.createContext(cannonSandbox);
vm.runInContext(
  fs.readFileSync(path.join(__dirname, '..', 'vendor', 'cannon-es.min.js'), 'utf8'),
  cannonSandbox
);
global.THREE = THREE;
global.CANNON = cannonSandbox.CANNON;
global.PhysicsLogic = require('../js/logic/physics');
const GamePhysics = require('../js/physics');
const Enemies = require('../js/enemies');

test('CAMPAIGN defines all 5 historical Opium Wars battles with verified metadata and Codex', () => {
  assert.equal(CAMPAIGN.missions.length, 5);
  const ids = CAMPAIGN.missions.map((m) => m.id);
  assert.deepEqual(ids, ['chuenpi-1841', 'humen-1841', 'canton-1841', 'zhenjiang-1842', 'taku-1859']);

  for (const m of CAMPAIGN.missions) {
    assert.ok(m.title && m.date && m.place && m.theme, `${m.id} missing header metadata`);
    assert.ok(Array.isArray(m.waves) && m.waves.length >= 4, `${m.id} must have >= 4 waves`);
    assert.ok(Array.isArray(m.facts) && m.facts.length >= 3, `${m.id} must cite >= 3 historical facts`);
    for (const w of m.waves) {
      assert.equal(w.archetypes.length, w.count, `${m.id} wave ${w.phase} archetypes mismatch`);
      assert.ok(w.hp > 0 && w.damage > 0 && w.objective);
    }
  }

  // Humen preserves classic 10 waves; Taku 1859 is the 2nd Opium War Qing victory with naval objective
  assert.equal(CAMPAIGN.getMission('humen-1841').waves.length, 10);
  const taku = CAMPAIGN.getMission('taku-1859');
  assert.equal(taku.theme, 'taku');
  assert.equal(taku.navalObjective, true);
  assert.equal(CAMPAIGN.getNextMission('chuenpi-1841').id, 'humen-1841');
  assert.equal(CAMPAIGN.getNextMission('taku-1859'), null);

  assert.ok(Array.isArray(CAMPAIGN.codex) && CAMPAIGN.codex.length >= 6);
  for (const entry of CAMPAIGN.codex) {
    assert.ok(entry.category && entry.title && entry.body && entry.source);
  }
});

test('DIFFICULTIES, GRENADE, Settings.difficulty and State.nextWave(state, totalWaves) work cleanly', () => {
  assert.ok(Config.GRENADE && Config.GRENADE.damage >= 100 && Config.GRENADE.maxCharges === 2);
  assert.ok(Config.DIFFICULTIES.recruit && Config.DIFFICULTIES.veteran && Config.DIFFICULTIES.historical);
  assert.ok(Config.DIFFICULTIES.recruit.enemyHpMult < Config.DIFFICULTIES.veteran.enemyHpMult);
  assert.ok(Config.DIFFICULTIES.historical.enemyHpMult > Config.DIFFICULTIES.veteran.enemyHpMult);
  assert.ok(Config.DIFFICULTIES.historical.scoreMult > 1.2);

  assert.equal(Settings.parseSettings({ difficulty: 'historical' }).difficulty, 'historical');
  assert.equal(Settings.parseSettings({ difficulty: 'invalid' }).difficulty, 'veteran');

  const st = State.createGameState({ missionId: 'chuenpi-1841', totalWaves: 4, difficulty: 'historical' });
  assert.equal(st.missionId, 'chuenpi-1841');
  assert.equal(st.totalWaves, 4);
  assert.equal(st.grenades, 2);
  assert.equal(st.allyOrder, 'free');
  st.phase = 'playing';
  st.wave = 4;
  State.nextWave(st, 4);
  assert.equal(st.phase, 'victory');
});

test('Achievements unlocks medals without duplicates, tracks campaign progress and awards 5-battle veteran medal', () => {
  assert.equal(Achievements.MEDALS.length, 10);
  const data = Achievements.emptyData();
  const st = State.createGameState();
  st.stats.kills = 12;
  st.stats.headshots = 5;
  st.stats.parries = 3;
  st.stats.laddersKnocked = 2;
  st.stats.barrelsDetonated = 1;
  st.stats.officersKilled = 1;
  st.stats.shipsDamaged = 1;

  const first = Achievements.evaluateState(data, st);
  assert.equal(first.length, 7);
  const second = Achievements.evaluateState(data, st);
  assert.equal(second.length, 0, 'duplicate evaluation must not re-unlock medals');

  const humenM = Achievements.recordMissionVictory(data, 'humen-1841', 4200, 'veteran');
  assert.equal(humenM.some((m) => m.id === 'humen-defender'), true);
  assert.equal(data.bestScores['humen-1841'], 4200);

  Achievements.recordMissionVictory(data, 'chuenpi-1841', 2100, 'recruit');
  Achievements.recordMissionVictory(data, 'canton-1841', 2600, 'veteran');
  Achievements.recordMissionVictory(data, 'zhenjiang-1842', 3100, 'historical');
  const finalM = Achievements.recordMissionVictory(data, 'taku-1859', 5000, 'historical');
  assert.equal(finalM.some((m) => m.id === 'taku-victor'), true);
  assert.equal(finalM.some((m) => m.id === 'opium-wars-veteran'), true);
  assert.equal(Object.keys(data.medals).length, 10);

  const roundtrip = Achievements.parseProgress(JSON.stringify(data));
  assert.equal(Object.keys(roundtrip.medals).length, 10);
  assert.equal(roundtrip.bestScores['taku-1859'], 5000);
});

test('AllyLogic tactical orders prioritize breached climbers in defend mode and flank targets in focus mode', () => {
  assert.equal(AllyLogic.nextOrder('free'), 'focus');
  assert.equal(AllyLogic.nextOrder('focus'), 'defend');
  assert.equal(AllyLogic.nextOrder('defend'), 'free');

  const from = { x: 0, y: 1.3, z: 6 };
  const closeRifle = { position: { x: -2, y: 0.9, z: -2 }, userData: { hp: 45, archetype: 'rifleman' } };
  const breachedMarine = { position: { x: -6, y: 0.9, z: 19 }, userData: { hp: 60, archetype: 'marine', breached: true } };
  const flankOfficer = { position: { x: 14, y: 0.9, z: -8 }, userData: { hp: 90, archetype: 'officer' } };

  const freePick = AllyLogic.pickTarget(from, [closeRifle, breachedMarine, flankOfficer], () => true, 45);
  assert.equal(freePick, closeRifle);

  const defendPick = AllyLogic.pickTarget(from, [closeRifle, breachedMarine, flankOfficer], () => true, 45, { order: 'defend' });
  assert.equal(defendPick, breachedMarine);

  const focusPick = AllyLogic.pickTarget(from, [closeRifle, breachedMarine, flankOfficer], () => true, 45, { order: 'focus', focusX: 14 });
  assert.equal(focusPick, flankOfficer);
});

test('Allies supports cycling orders and spawning/removing the heroic Qing Commander on the parapet', () => {
  const clipNames = {};
  ['idle', 'walk', 'aim', 'fire'].forEach((name) => {
    clipNames[name] = () => ({ name, duration: 1, loop: true, fn() {} });
  });
  const RigAnim = {
    Clips: clipNames,
    Animator: function () { this.state = null; this.speed = 1; },
  };
  RigAnim.Animator.prototype.play = function (c) { if (c) this.state = c.name; };
  RigAnim.Animator.prototype.playAdditive = function () {};
  RigAnim.Animator.prototype.update = function () {};
  const Rig = { buildSoldier: () => ({ group: new THREE.Group(), bones: {} }) };
  const Models = { makeRattanShield: () => new THREE.Group() };

  const ctx = vm.createContext({ THREE, Rig, RigAnim, Models });
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js', 'logic', 'ally.js'), 'utf8'), ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js', 'allies.js'), 'utf8'), ctx);

  const fort = new THREE.Group();
  fort.position.set(0, 0, 20);
  const allies = ctx.Allies.create({ world: { fort }, physics: { lineOfSight: () => true, fireMusket: () => ({}) } });
  assert.equal(allies.list.length, 8);

  const ord = allies.cycleOrder(10);
  assert.equal(ord.id, 'focus');
  assert.equal(allies.getOrder(), 'focus');

  const cmd = allies.spawnCommander('Almirante Guan Tianpei');
  assert.ok(cmd && cmd.isCommander);
  assert.equal(allies.list.length, 9);
  assert.equal(allies.spawnCommander('Guan'), cmd, 'spawnCommander is idempotent');

  allies.removeCommander();
  assert.equal(allies.list.length, 8);
  assert.equal(allies.getCommander(), null);
});

test('Physics Huopao grenade, explosive powder barrel chain detonation, and naval ship cannon hits work', () => {
  const scene = new THREE.Scene();
  const barrelMesh = new THREE.Group();
  const barrel = { id: 'b1', x: 0, y: 0.55, z: -10, radius: 0.8, damage: 145, blastRadius: 6.5, exploded: false, mesh: barrelMesh };
  const ship = { id: 'plover', name: 'HMS Plover', group: new THREE.Group(), hp: 220, maxHp: 220, hitRadius: 8.5, sunk: false };
  ship.group.position.set(0, -0.5, -58);

  const world = {
    colliders: [],
    fort: { position: { x: 0, y: 0, z: 20 } },
    explosiveBarrels: [barrel],
    navalTargets: [ship],
  };
  const physics = GamePhysics.create(scene, world, null);
  const enemyPivot = new THREE.Group();
  enemyPivot.position.set(1.2, 0.9, -10);
  enemyPivot.userData = { hp: 100 };
  physics.addEnemyBody(enemyPivot, 'soldier');

  const events = { enemyHits: [], barrels: [], ships: [], explosions: [] };
  const ctx = {
    onEnemyHit(e, d, p, dir, kind) { events.enemyHits.push({ e, d, kind }); },
    onBarrelExplode(b, p) { events.barrels.push(b.id); },
    onShipHit(s, d) { events.ships.push({ id: s.id, d }); },
    onExplosion(p, owner, kind) { events.explosions.push({ owner, kind }); },
  };

  // Shoot barrel with musket -> explodes and damages nearby soldier
  physics.fireMusket({ from: { x: 0, y: 0.6, z: 0 }, dir: { x: 0, y: 0, z: -1 }, damage: 80, owner: 'player' });
  for (let i = 0; i < 30; i++) physics.step(1 / 60, ctx);
  assert.equal(barrel.exploded, true);
  assert.deepEqual(events.barrels, ['b1']);
  assert.ok(events.enemyHits.some((h) => h.kind === 'barrel' && h.d >= 90));

  // Throw Huopao grenade at a fresh target -> detonates and deals grenade blast damage
  const grenTarget = new THREE.Group();
  grenTarget.position.set(0, 0.9, -16);
  grenTarget.userData = { hp: 100 };
  physics.addEnemyBody(grenTarget, 'soldier');
  physics.fireGrenade({ from: { x: 0, y: 1.8, z: -4 }, dir: { x: 0, y: 0.0, z: -1 }, speed: 12, damage: 115, blastRadius: 6.5, fuse: 1.4, owner: 'player' });
  for (let i = 0; i < 120; i++) physics.step(1 / 60, ctx);
  assert.ok(events.enemyHits.some((h) => h.kind === 'grenade' && h.d > 30));

  // Fire fort cannon at HMS Plover gunboat -> registers naval hit
  physics.fireCannon({ from: { x: 0, y: 1.8, z: 0 }, target: { x: 0, y: 1.5, z: -58 }, owner: 'player', damage: 135, speed: 62 });
  for (let i = 0; i < 200; i++) physics.step(1 / 60, ctx);
  assert.equal(events.ships.length, 1);
  assert.equal(events.ships[0].id, 'plover');
});

test('Enemies.knockDownLadder throws climbing marines off the parapet and difficulty scales HP', () => {
  const scene = new THREE.Scene();
  const fakePhys = {
    addEnemyBody(pivot) {
      return {
        pivot, alive: true, static: false, kind: 'soldier',
        body: {
          position: { x: pivot.position.x, y: 0.9, z: pivot.position.z },
          velocity: { x: 0, y: 0, z: 0 },
          quaternion: { setFromEuler() {} },
        },
      };
    },
    ragdoll() {}, removeBody() {}, lineOfSight: () => true, fireMusket() {}, spawnDebris() {},
  };
  Enemies.bindPhysics(fakePhys);
  const enemies = [];
  Enemies.spawnWave(scene, { count: 1, interval: 1, hp: 100, damage: 10, archetypes: ['marine'], artillery: 0 }, enemies, 5, Config.DIFFICULTIES.historical);
  const marine = enemies[0];
  assert.equal(marine.userData.hp, Math.round(100 * 1.3 * 1.25));
  marine.userData.aiState = 'climb';
  marine.userData.climbX = -5;
  marine.userData.body.position.x = -5;
  marine.userData.body.position.z = 6;
  const knocked = Enemies.knockDownLadder(enemies, -5, 6);
  assert.equal(knocked, 1);
  assert.equal(marine.userData.aiState, 'advance');
  assert.ok(marine.userData.stagger >= 1.8);
  assert.ok(marine.userData.body.position.z < 5);

  const threat = Enemies.getPriorityThreat(enemies);
  assert.equal(threat, null, 'plain marine is not a priority boss threat');
});

test('buildWorld themes switch cleanly between all 5 theaters including Taku stakes & sinkable gunboats', () => {
  const ctx = vm.createContext({ THREE, document: { createElement: createCanvas } });
  for (const file of ['models', 'world']) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js', file + '.js'), 'utf8'), ctx);
  }
  const scene = new THREE.Scene();
  const world = ctx.buildWorld(scene);
  assert.equal(world.explosiveBarrels.length, 4);
  assert.equal(world.navalTargets.length, 3);
  assert.equal(world.takuStakes.visible, false);

  world.applyMissionTheme('taku');
  assert.equal(world.getThemeId(), 'taku');
  assert.equal(world.takuStakes.visible, true);
  assert.equal(world.navalTargets[1].displayName, 'HMS Plover');
  const res = world.damageShip(world.navalTargets[1], 300, 10);
  assert.equal(res.sunk, true);
  assert.equal(world.navalTargets[1].sunk, true);

  world.applyMissionTheme('zhenjiang');
  assert.equal(world.getThemeId(), 'zhenjiang');
  assert.equal(world.takuStakes.visible, false);
  assert.equal(world.navalTargets[1].sunk, false, 'theme reset restores fleet');
});

test('sfx exposes spatial audio listener and new v4 tactical synths safely in headless Node', () => {
  assert.equal(typeof sfx.setListener, 'function');
  assert.equal(typeof sfx.bulletWhiz, 'function');
  assert.equal(typeof sfx.bugleCall, 'function');
  assert.equal(typeof sfx.warDrum, 'function');
  assert.equal(typeof sfx.grenadeFuse, 'function');
  assert.equal(typeof sfx.waterSplash, 'function');
  assert.equal(typeof sfx.medalChime, 'function');
  assert.doesNotThrow(() => {
    sfx.setListener({ x: 0, y: 1.7, z: 24 }, 0.3);
    sfx.bulletWhiz({ x: 2, y: 1.6, z: 20 });
    sfx.bugleCall({ x: -10, y: 1, z: -20 });
    sfx.warDrum();
    sfx.grenadeFuse();
    sfx.waterSplash({ x: 0, y: 0, z: -60 });
    sfx.medalChime();
  });
});
