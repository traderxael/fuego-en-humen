const test = require('node:test');
const assert = require('node:assert/strict');

const THREE = require('../vendor/three.min.js');
global.THREE = THREE;
global.PhysicsLogic = require('../js/logic/physics');
const EnemyAI = require('../js/logic/enemy-ai');
global.EnemyAI = EnemyAI;
const Enemies = require('../js/enemies');

function makeCoverPoints() {
  return [
    {
      id: 'cover-left',
      x: -8,
      z: -14,
      radius: 1.7,
      slots: [
        { x: -8.85, z: -15.05 },
        { x: -7.15, z: -15.05 },
      ],
    },
    {
      id: 'cover-right',
      x: 8,
      z: -14,
      radius: 1.7,
      slots: [
        { x: 7.15, z: -15.05 },
        { x: 8.85, z: -15.05 },
      ],
    },
  ];
}

function makeUnit(archetype, x, z, idx = 0) {
  const u = EnemyAI.initSoldierAI({
    kind: 'soldier',
    archetype,
    hp: 60,
    maxHp: 60,
    cooldown: 0.4,
    offsetX: 0,
    targetX: x,
    dead: false,
    breached: false,
    body: { position: { x, y: 0.9, z }, velocity: { x: 0, y: 0, z: 0 } },
  }, idx);
  return { userData: u, position: u.body.position };
}

test('EnemyAI officer aura boosts morale, synchronizes platoon volleys, and officer death triggers morale shock', () => {
  const squad = EnemyAI.createSquadState();
  squad.orderCooldown = 0;
  squad.volleyTimer = 0.05;

  const officer = makeUnit('officer', 0, -16, 0);
  const r1 = makeUnit('rifleman', -4, -14, 1);
  const r2 = makeUnit('rifleman', 4, -14, 2);
  const enemies = [officer, r1, r2];
  const playerPos = { x: 0, y: 0.9, z: 10 };

  EnemyAI.updateSquad(squad, enemies, playerPos, 6, makeCoverPoints(), 0.1);
  assert.strictEqual(squad.officerAlive, true);
  assert.strictEqual(r1.userData.nearOfficer, true);
  assert.strictEqual(r2.userData.nearOfficer, true);
  assert.ok(squad.volleyActive > 0, 'officer triggers synchronized platoon volley');

  const orders = EnemyAI.popOrders(squad);
  assert.ok(orders.some((o) => o.kind === 'volley'), 'emits volley tactical order');

  // During active officer volley, nearby riflemen kneel and get faster volley cooldown.
  const dec = EnemyAI.decideSoldier(r1.userData, {
    pos: r1.userData.body.position,
    playerPos,
    wallZ: 6,
    distPlayer: 24,
    canSeePlayer: true,
    squad,
    coverPoints: makeCoverPoints(),
    dt: 0.016,
  });
  assert.strictEqual(dec.state, 'shoot');
  assert.strictEqual(dec.crouch, true, 'front rank kneels for synchronized platoon volley');
  assert.ok(dec.cooldownMult < 0.75);

  // Killing the officer shocks squad morale and suppresses nearby soldiers.
  officer.userData.dead = true;
  EnemyAI.notifyComradeDown(squad, enemies, officer);
  assert.ok(squad.officerShockTimer >= EnemyAI.OFFICER_SHOCK_SECONDS - 0.01);
  assert.ok(r1.userData.suppression >= 0.35, 'nearby rifleman suppressed by officer death');
  const shockOrders = EnemyAI.popOrders(squad);
  assert.ok(shockOrders.some((o) => o.kind === 'officer_down'));

  // Under shock + suppression, rifleman falls back or ducks to cover instead of standing in open sand.
  const shockDec = EnemyAI.decideSoldier(r1.userData, {
    pos: r1.userData.body.position,
    playerPos,
    wallZ: 6,
    distPlayer: 24,
    canSeePlayer: true,
    squad,
    coverPoints: makeCoverPoints(),
    dt: 0.016,
  });
  assert.ok(shockDec.state === 'retreat' || shockDec.state === 'cover', `expected retreat/cover, got ${shockDec.state}`);
});

test('EnemyAI suppressed riflemen claim beach cover (max 2 per barricade) and crouch-reload behind it', () => {
  const squad = EnemyAI.createSquadState();
  const covers = makeCoverPoints();
  const r1 = makeUnit('rifleman', -8, -19, 0);
  const r2 = makeUnit('rifleman', -7, -19, 1);
  const r3 = makeUnit('rifleman', -7.5, -19, 2);
  const enemies = [r1, r2, r3];
  const playerPos = { x: 0, y: 0.9, z: 12 };

  EnemyAI.notifyIncomingFire(enemies, { x: -7.5, z: -19 }, 6, 0.75);
  assert.ok(r1.userData.suppression >= EnemyAI.SUPPRESSION_COVER_THRESHOLD);

  EnemyAI.updateSquad(squad, enemies, playerPos, 6, covers, 0.016);

  // R1 and R2 take the 2 slots of cover-left; R3 respects MAX_COVER_OCCUPANTS=2 and picks cover-right or waits.
  const d1 = EnemyAI.decideSoldier(r1.userData, {
    pos: r1.userData.body.position,
    playerPos,
    wallZ: 6,
    distPlayer: 30,
    canSeePlayer: true,
    squad,
    coverPoints: covers,
    dt: 0.016,
  });
  const d2 = EnemyAI.decideSoldier(r2.userData, {
    pos: r2.userData.body.position,
    playerPos,
    wallZ: 6,
    distPlayer: 30,
    canSeePlayer: true,
    squad,
    coverPoints: covers,
    dt: 0.016,
  });
  const d3 = EnemyAI.decideSoldier(r3.userData, {
    pos: r3.userData.body.position,
    playerPos,
    wallZ: 6,
    distPlayer: 30,
    canSeePlayer: true,
    squad,
    coverPoints: covers,
    dt: 0.016,
  });

  assert.strictEqual(d1.state, 'cover');
  assert.strictEqual(d2.state, 'cover');
  assert.strictEqual(r1.userData.coverId, 'cover-left');
  assert.strictEqual(r2.userData.coverId, 'cover-left');
  assert.notStrictEqual(r3.userData.coverId, 'cover-left', 'third soldier must not overcrowd 2-slot cover');

  // Once R1 reaches its cover slot while reloading, it crouches behind the sandbags.
  r1.userData.body.position.x = -8.85;
  r1.userData.body.position.z = -15.05;
  r1.userData.reloadAnimT = 1.2;
  const dCover = EnemyAI.decideSoldier(r1.userData, {
    pos: r1.userData.body.position,
    playerPos,
    wallZ: 6,
    distPlayer: 27,
    canSeePlayer: true,
    squad,
    coverPoints: covers,
    dt: 0.016,
  });
  assert.strictEqual(dCover.state, 'cover');
  assert.strictEqual(dCover.crouch, true, 'soldier kneels behind beach cover while reloading');
  assert.strictEqual(dCover.wantFire, false);
});

test('EnemyAI Royal Marines flank opposite the player, rocketeers shift lanes, and breached troops intercept', () => {
  const squad = EnemyAI.createSquadState();
  const marine = makeUnit('marine', 0, -24, 0);
  const rocketeer = makeUnit('rocketeer', -4, -22, 1);
  const breached = makeUnit('marine', 2, 10, 2);
  breached.userData.breached = true;

  // Player camps on the WEST parapet (x = -12) -> squad directs marines to EAST flank (+X)!
  const playerPos = { x: -12, y: 0.9, z: 10 };
  const playerVel = { x: 4, z: 0 };
  EnemyAI.updateSquad(squad, [marine, rocketeer, breached], playerPos, 6, [], 0.1);
  assert.strictEqual(squad.flankSide, 1, 'marines pick east flank opposite west-camping player');

  const mDec = EnemyAI.decideSoldier(marine.userData, {
    pos: marine.userData.body.position,
    playerPos,
    wallZ: 6,
    distPlayer: 36,
    canSeePlayer: true,
    squad,
    coverPoints: [],
    dt: 0.1,
  });
  assert.strictEqual(mDec.state, 'flank');
  assert.ok(mDec.moveTarget.x > 0, `marine should flank east (+X), got ${mDec.moveTarget.x}`);

  // Rocketeer targets near player's fort sector, then repositions after firing/hit.
  const rFire = EnemyAI.decideSoldier(rocketeer.userData, {
    pos: rocketeer.userData.body.position,
    playerPos,
    wallZ: 6,
    distPlayer: 33,
    canSeePlayer: true,
    squad,
    coverPoints: [],
    dt: 0.1,
  });
  assert.strictEqual(rFire.state, 'shoot');
  assert.ok(rFire.rocketTargetX < 0, 'rocketeer leads rocket toward player fort sector');

  rocketeer.userData.repositionTimer = 3.0;
  const rMove = EnemyAI.decideSoldier(rocketeer.userData, {
    pos: rocketeer.userData.body.position,
    playerPos,
    wallZ: 6,
    distPlayer: 33,
    canSeePlayer: true,
    squad,
    coverPoints: [],
    dt: 0.1,
  });
  assert.strictEqual(rMove.state, 'reposition');
  assert.ok(rMove.moveTarget && Math.abs(rMove.moveTarget.x - (-4)) > 2);

  // Breached marine intercepts moving player ahead of current position.
  breached.userData.flankSide = 1;
  const bDec = EnemyAI.decideSoldier(breached.userData, {
    pos: breached.userData.body.position,
    playerPos,
    playerVel,
    wallZ: 6,
    distPlayer: 4.0,
    canSeePlayer: true,
    squad,
    coverPoints: [],
    dt: 0.1,
  });
  assert.strictEqual(bDec.state, 'flank');
  assert.ok(bDec.moveTarget.x > playerPos.x, 'intercept target leads positive player velocity');

  // Predictive aiming leads moving player and suppression widens spread.
  const aim = EnemyAI.computeAimTarget({ x: 0, y: 0.9, z: -15 }, playerPos, playerVel, marine.userData, 0.75);
  assert.ok(aim.x > playerPos.x, 'predictive aim leads moving player');
  const calmSpread = EnemyAI.computeSpread(0.012, { nearOfficer: true, suppression: 0 }, false);
  const suppSpread = EnemyAI.computeSpread(0.012, { nearOfficer: false, suppression: 0.9 }, true);
  assert.ok(suppSpread > calmSpread * 2, 'suppressed moving fire is much less accurate than officer-led steady fire');
});

test('Enemies integrates EnemyAI suppression, tactical orders, and live squad state cleanly', () => {
  const shots = [];
  const orders = [];
  const physics = {
    addEnemyBody(pivot) {
      return {
        pivot,
        alive: true,
        static: false,
        kind: 'soldier',
        body: {
          position: { x: pivot.position.x, y: 0.9, z: pivot.position.z },
          velocity: { x: 0, y: 0, z: 0 },
          quaternion: { setFromEuler() {} },
        },
      };
    },
    ragdoll(entry) { entry.alive = false; },
    removeBody() {},
    lineOfSight() { return true; },
    fireMusket(opts) { shots.push(opts); },
    spawnDebris() {},
  };
  Enemies.bindPhysics(physics);
  const scene = new THREE.Scene();
  const enemies = [];
  Enemies.spawnWave(scene, {
    count: 3,
    interval: 0.05,
    hp: 60,
    damage: 10,
    artillery: 0,
    archetypes: ['officer', 'rifleman', 'rifleman'],
  }, enemies, 2);

  const player = {
    enemies,
    state: { fortIntegrity: 100 },
    physics: { playerBody: { position: { x: 0, y: 0.9, z: 16 }, velocity: { x: 0, y: 0, z: 0 } } },
  };
  const world = { fort: { position: { z: 20 } }, beachCover: makeCoverPoints() };

  // Trickle spawn all 3 soldiers.
  Enemies.updateEnemies(0.1, player, world, { onTacticalOrder: (o) => orders.push(o) });
  Enemies.updateEnemies(0.1, player, world, { onTacticalOrder: (o) => orders.push(o) });
  assert.strictEqual(enemies.length, 3);

  // Notify incoming artillery blast near rifleman -> raises suppression.
  const rifle = enemies.find((e) => e.userData.archetype === 'rifleman');
  const affected = Enemies.notifySuppression(enemies, rifle.userData.body.position, 6, 0.8);
  assert.ok(affected >= 1);
  assert.ok(rifle.userData.suppression >= 0.4);

  // Kill the officer -> triggers officer_down tactical order & squad shock.
  const officer = enemies.find((e) => e.userData.archetype === 'officer');
  Enemies.applyHit(officer, 500, { x: 0, z: -1 }, null, 'cannon');
  Enemies.updateEnemies(0.05, player, world, { onTacticalOrder: (o) => orders.push(o) });
  assert.ok(orders.some((o) => o.kind === 'officer_down'), 'killing officer fires officer_down tactical order');
  assert.ok(Enemies.getSquadState().officerShockTimer > 0, 'squad enters morale shock');
});
