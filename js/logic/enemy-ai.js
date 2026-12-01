// Pure tactical AI for the 1841 British landing force (Battle of the Bogue).
// Browser global `EnemyAI`; CommonJS export for Node unit tests.
//
// Features:
//   - Squad director: Officer command aura, synchronized platoon volleys,
//     morale shock / rout when an Officer is killed, dynamic flank balancing.
//   - Suppression & threat awareness: hits, near-misses and fallen comrades
//     raise suppression, pushing soldiers to seek beach cover, crouch-reload,
//     or sidestep evasively instead of standing still in open sand.
//   - Archetype specialization:
//       * rifleman  : fire-and-maneuver bounds, beach cover + kneeling volleys,
//                     lateral strafe when reloading in open sand, angle seeking.
//       * marine    : opposite-flank assault specialists, evasive weave under
//                     fire, ladder rush & courtyard intercept flanking.
//       * officer   : mid-field commander rallying troops, coordinating volleys
//                     & flank orders, leading bayonet charges on low fort HP.
//       * rocketeer : standoff specialist shifting launch lanes after firing
//                     or taking damage, targeting the player's fort sector.

var EnemyAI = (function () {
  var OFFICER_AURA_RADIUS = 18;
  var COVER_SEARCH_RADIUS = 16;
  var COVER_ARRIVAL_RADIUS = 1.15;
  var MAX_COVER_OCCUPANTS = 2;
  var SUPPRESSION_COVER_THRESHOLD = 0.42;
  var SUPPRESSION_DECAY_BASE = 0.22;
  var SUPPRESSION_DECAY_OFFICER = 0.48;
  var OFFICER_SHOCK_SECONDS = 4.6;
  var VOLLEY_INTERVAL = 7.2;
  var VOLLEY_WINDOW = 1.65;
  var ORDER_COOLDOWN = 9.5;
  var DEFAULT_LADDER_XS = [-13, -5, 5, 13];

  function clamp(v, lo, hi) {
    return v < lo ? lo : (v > hi ? hi : v);
  }

  function dist2D(ax, az, bx, bz) {
    return Math.hypot(ax - bx, az - bz);
  }

  function createSquadState() {
    return {
      time: 0,
      officerAlive: false,
      officerPos: null,
      officerCount: 0,
      officerShockTimer: 0,
      morale: 1.0,
      volleyTimer: 4.5,
      volleyActive: 0,
      orderCooldown: 3.0,
      flankSide: 1,
      coverOccupancy: {},
      pendingOrders: [],
    };
  }

  function initSoldierAI(u, spawnIndex) {
    if (!u) return u;
    var idx = spawnIndex || 0;
    u.aiId = 'en-' + idx + '-' + Math.floor(Math.random() * 1e6);
    u.suppression = 0;
    u.morale = 1.0;
    u.tacticalState = 'advance';
    u.boundPhase = (idx % 2 === 0) ? 'move' : 'cover_fire';
    u.boundTimer = 1.6 + (idx % 4) * 0.7;
    u.strafeDir = (idx % 2 === 0) ? 1 : -1;
    u.strafeTimer = 1.4 + (idx % 3) * 0.5;
    u.weavePhase = idx * 1.37;
    u.flankSide = (idx % 2 === 0) ? -1 : 1;
    u.coverId = null;
    u.coverSlotIndex = -1;
    u.coverTarget = null;
    u.peekTimer = 0;
    u.repositionTarget = null;
    u.repositionTimer = 0;
    u.maxHp = u.hp || 50;
    u.nearOfficer = false;
    u.volleyReady = false;
    return u;
  }

  function pushOrder(squad, kind, speaker, text, pos) {
    if (!squad) return;
    if (squad.orderCooldown > 0 && kind !== 'officer_down') return;
    squad.orderCooldown = kind === 'officer_down' ? 4.5 : ORDER_COOLDOWN;
    squad.pendingOrders.push({
      kind: kind,
      speaker: speaker,
      text: text,
      pos: pos ? { x: pos.x, z: pos.z } : null,
      time: squad.time,
    });
  }

  function popOrders(squad) {
    if (!squad || !squad.pendingOrders || !squad.pendingOrders.length) return [];
    var out = squad.pendingOrders.slice();
    squad.pendingOrders.length = 0;
    return out;
  }

  function applySuppression(u, amount) {
    if (!u || u.dead) return 0;
    var mult = u.archetype === 'officer' ? 0.55 : (u.archetype === 'marine' ? 0.78 : 1.0);
    if (u.nearOfficer) mult *= 0.72;
    u.suppression = clamp((u.suppression || 0) + (amount || 0.25) * mult, 0, 1);
    return u.suppression;
  }

  function notifyIncomingFire(enemies, point, radius, amount) {
    if (!Array.isArray(enemies) || !point) return 0;
    var r = radius || 6.5;
    var baseAmt = amount != null ? amount : 0.42;
    var affected = 0;
    for (var i = 0; i < enemies.length; i++) {
      var e = enemies[i];
      var u = e && e.userData;
      if (!u || u.dead || u.kind !== 'soldier' || !u.body) continue;
      var d = dist2D(u.body.position.x, u.body.position.z, point.x, point.z);
      if (d <= r) {
        var falloff = 1 - (d / r) * 0.65;
        applySuppression(u, baseAmt * falloff);
        affected++;
      }
    }
    return affected;
  }

  function notifyComradeDown(squad, enemies, deadEnemy) {
    if (!deadEnemy || !deadEnemy.userData) return;
    var du = deadEnemy.userData;
    var pos = du.body ? du.body.position : deadEnemy.position;
    var isOfficer = du.archetype === 'officer';

    if (squad && isOfficer) {
      squad.officerShockTimer = OFFICER_SHOCK_SECONDS;
      squad.morale = clamp((squad.morale || 1) - 0.42, 0.25, 1.0);
      squad.volleyActive = 0;
      pushOrder(
        squad,
        'officer_down',
        'Sargento Chen',
        '¡Cayó su oficial! Sin mando, los casacas rojas vacilan y buscan refugio.',
        pos
      );
    }

    if (!Array.isArray(enemies) || !pos) return;
    var radius = isOfficer ? 22 : 7.0;
    for (var i = 0; i < enemies.length; i++) {
      var e = enemies[i];
      var u = e && e.userData;
      if (!u || u.dead || u.kind !== 'soldier' || !u.body || e === deadEnemy) continue;
      var d = dist2D(u.body.position.x, u.body.position.z, pos.x, pos.z);
      if (d <= radius) {
        applySuppression(u, isOfficer ? 0.52 : 0.34);
        u.morale = clamp((u.morale != null ? u.morale : 1) - (isOfficer ? 0.35 : 0.14), 0.15, 1.0);
      }
    }
  }

  // Updates global squad awareness once per frame before individual decisions.
  function updateSquad(squad, enemies, playerPos, wallZ, coverPoints, dt) {
    if (!squad) return;
    squad.time += dt;
    squad.orderCooldown = Math.max(0, (squad.orderCooldown || 0) - dt);
    squad.officerShockTimer = Math.max(0, (squad.officerShockTimer || 0) - dt);
    squad.volleyActive = Math.max(0, (squad.volleyActive || 0) - dt);

    // Find live officers & count living soldiers.
    var officers = [];
    var soldiers = 0;
    var riflemenInRange = 0;
    var marinesAlive = 0;
    for (var i = 0; i < enemies.length; i++) {
      var e = enemies[i];
      var u = e && e.userData;
      if (!u || u.dead || u.kind !== 'soldier' || !u.body) continue;
      soldiers++;
      if (u.archetype === 'officer') officers.push(u);
      else if (u.archetype === 'marine') marinesAlive++;
      else if (u.archetype === 'rifleman') {
        if (dist2D(u.body.position.x, u.body.position.z, playerPos.x, playerPos.z) <= 32) {
          riflemenInRange++;
        }
      }
    }

    squad.officerCount = officers.length;
    squad.officerAlive = officers.length > 0;
    squad.officerPos = officers.length > 0
      ? { x: officers[0].body.position.x, z: officers[0].body.position.z }
      : null;

    // Preferred marine flank is OPPOSITE the player's parapet position.
    if (playerPos && Math.abs(playerPos.x) > 3.5) {
      squad.flankSide = playerPos.x >= 0 ? -1 : 1;
    }

    // Recover squad morale smoothly when an officer is standing.
    var targetMorale = squad.officerAlive ? 1.0 : (squad.officerShockTimer > 0 ? 0.35 : 0.72);
    var moraleRate = squad.officerAlive ? 0.25 : 0.12;
    if (squad.morale < targetMorale) squad.morale = Math.min(targetMorale, squad.morale + moraleRate * dt);
    else squad.morale = Math.max(targetMorale, squad.morale - 0.15 * dt);

    // Officer-coordinated platoon volley timing.
    if (squad.officerAlive && riflemenInRange >= 2 && squad.officerShockTimer <= 0) {
      squad.volleyTimer -= dt;
      if (squad.volleyTimer <= 0) {
        squad.volleyTimer = VOLLEY_INTERVAL;
        squad.volleyActive = VOLLEY_WINDOW;
        pushOrder(
          squad,
          'volley',
          'Oficial británico',
          '«¡Primera fila rodilla en tierra! ¡Apunten al parapeto... FUEGO en descarga!»',
          squad.officerPos
        );
      }
    } else if (squad.officerAlive && marinesAlive >= 2 && Math.abs(playerPos.x) > 6 && squad.orderCooldown <= 0) {
      var sideLabel = squad.flankSide > 0 ? 'flanco este' : 'flanco oeste';
      pushOrder(
        squad,
        'flank',
        'Oficial británico',
        '«¡Royal Marines, cargad por el ' + sideLabel + ' hacia las escalas!»',
        squad.officerPos
      );
    }

    // Rebuild active cover occupancy map cleanly each tick.
    var occ = {};
    if (Array.isArray(coverPoints)) {
      for (var c = 0; c < coverPoints.length; c++) {
        occ[coverPoints[c].id] = [];
      }
    }
    for (var j = 0; j < enemies.length; j++) {
      var en = enemies[j];
      var eu = en && en.userData;
      if (!eu || eu.dead || eu.kind !== 'soldier') continue;
      // Check officer proximity for each soldier.
      eu.nearOfficer = false;
      if (eu.body) {
        for (var oi = 0; oi < officers.length; oi++) {
          var op = officers[oi].body.position;
          if (dist2D(eu.body.position.x, eu.body.position.z, op.x, op.z) <= OFFICER_AURA_RADIUS) {
            eu.nearOfficer = true;
            break;
          }
        }
      }
      // Decay suppression & recover individual morale.
      var dec = eu.nearOfficer ? SUPPRESSION_DECAY_OFFICER : SUPPRESSION_DECAY_BASE;
      eu.suppression = Math.max(0, (eu.suppression || 0) - dec * dt);
      eu.morale = clamp((eu.morale != null ? eu.morale : 1) + (eu.nearOfficer ? 0.14 : 0.06) * dt, 0.15, 1.0);
      if (eu.coverId && occ[eu.coverId]) {
        occ[eu.coverId].push(eu.aiId || j);
      }
    }
    squad.coverOccupancy = occ;
  }

  // Finds the best available beach cover slot between the soldier and the fort wall.
  function selectCover(u, pos, playerPos, wallZ, coverPoints, squad) {
    if (!Array.isArray(coverPoints) || !coverPoints.length) return null;
    var occ = (squad && squad.coverOccupancy) || {};

    // Keep current cover if still tactically useful (not behind the soldier by > 8 m).
    if (u.coverId) {
      for (var ci = 0; ci < coverPoints.length; ci++) {
        var existing = coverPoints[ci];
        if (existing.id === u.coverId && existing.z < wallZ - 3.5 && existing.z >= pos.z - 8.5) {
          var slot = existing.slots && existing.slots[u.coverSlotIndex >= 0 ? u.coverSlotIndex : 0];
          if (slot) return { cover: existing, slotIndex: u.coverSlotIndex >= 0 ? u.coverSlotIndex : 0, x: slot.x, z: slot.z };
        }
      }
    }

    var best = null;
    var bestScore = Infinity;
    for (var i = 0; i < coverPoints.length; i++) {
      var cp = coverPoints[i];
      if (!cp || !cp.slots || !cp.slots.length) continue;
      var users = occ[cp.id] || [];
      if (users.length >= MAX_COVER_OCCUPANTS && users.indexOf(u.aiId) === -1) continue;
      // Cover should be roughly forward or nearby (not retreating all the way into the sea).
      if (cp.z < pos.z - 7.5 || cp.z > wallZ - 3.5) continue;
      var d = dist2D(pos.x, pos.z, cp.x, cp.z);
      if (d > COVER_SEARCH_RADIUS) continue;
      // Prefer cover closer to the soldier and advancing toward the fort.
      var forwardBonus = cp.z > pos.z ? -2.2 : 1.5;
      var crowdPenalty = users.length * 3.0;
      var score = d + forwardBonus + crowdPenalty;
      if (score < bestScore) {
        bestScore = score;
        var slotIdx = users.length % cp.slots.length;
        best = { cover: cp, slotIndex: slotIdx, x: cp.slots[slotIdx].x, z: cp.slots[slotIdx].z };
      }
    }

    if (best) {
      u.coverId = best.cover.id;
      u.coverSlotIndex = best.slotIndex;
      if (occ[best.cover.id] && occ[best.cover.id].indexOf(u.aiId) === -1) {
        occ[best.cover.id].push(u.aiId);
      }
    }
    return best;
  }

  function releaseCover(u, squad) {
    if (!u || !u.coverId) return;
    if (squad && squad.coverOccupancy && squad.coverOccupancy[u.coverId]) {
      var arr = squad.coverOccupancy[u.coverId];
      var idx = arr.indexOf(u.aiId);
      if (idx >= 0) arr.splice(idx, 1);
    }
    u.coverId = null;
    u.coverSlotIndex = -1;
  }

  function pickFlankLadderX(flankSide, posX, ladderXs) {
    var xs = Array.isArray(ladderXs) && ladderXs.length ? ladderXs : DEFAULT_LADDER_XS;
    var best = xs[0];
    var bestScore = Infinity;
    for (var i = 0; i < xs.length; i++) {
      var lx = xs[i];
      var sideMatch = (flankSide > 0 && lx > 0) || (flankSide < 0 && lx < 0);
      var score = Math.abs(lx - posX) + (sideMatch ? -10 : 6);
      if (score < bestScore) {
        bestScore = score;
        best = lx;
      }
    }
    return best;
  }

  // Predictive aiming: mild lead on moving targets, penalized under suppression,
  // sharpened under Officer leadership.
  function computeAimTarget(pos, playerPos, playerVel, u, eyeHeightOffset) {
    var targetY = playerPos.y + (typeof eyeHeightOffset === 'number' ? eyeHeightOffset : 0.75);
    var vx = (playerVel && isFinite(playerVel.x)) ? playerVel.x : 0;
    var vz = (playerVel && isFinite(playerVel.z)) ? playerVel.z : 0;
    var dist = dist2D(pos.x, pos.z, playerPos.x, playerPos.z);
    // Mild realistic lead (0.18..0.38 s), capped so player can still dodge.
    var leadTime = clamp((dist / 65) * (u && u.nearOfficer ? 0.36 : 0.22), 0, 0.38);
    if (u && (u.suppression || 0) > 0.35) leadTime *= 0.35;
    return {
      x: playerPos.x + clamp(vx * leadTime, -1.6, 1.6),
      y: targetY,
      z: playerPos.z + clamp(vz * leadTime, -1.2, 1.2),
    };
  }

  // Compute dynamic musket spread (tighter under Officer/kneeling, wider when suppressed/moving).
  function computeSpread(baseSpread, u, moving) {
    var sp = baseSpread || 0.012;
    if (u && u.nearOfficer) sp *= 0.78;
    if (u && u.kneelShooter) sp *= 0.86;
    if (u && (u.suppression || 0) > 0.25) sp *= (1 + u.suppression * 1.45);
    if (u && (u.morale != null && u.morale < 0.6)) sp *= 1.3;
    if (moving) sp *= 1.55;
    return sp;
  }

  // Core per-soldier tactical decision function.
  // Returns:
  //   {
  //     state: 'advance' | 'flank' | 'cover' | 'shoot' | 'retreat' | 'reposition',
  //     moveTarget: { x, z } | null,
  //     paceMult: number,
  //     crouch: boolean,
  //     wantFire: boolean,
  //     fireOnMove: boolean,
  //     cooldownMult: number,
  //     rocketTargetX: number | null,
  //   }
  function decideSoldier(u, ctx) {
    var pos = ctx.pos;
    var playerPos = ctx.playerPos;
    var playerVel = ctx.playerVel || { x: 0, z: 0 };
    var wallZ = ctx.wallZ;
    var wallHalfSpan = ctx.wallHalfSpan || 18;
    var shootRange = ctx.shootRange || 30;
    var distPlayer = ctx.distPlayer;
    var canSeePlayer = ctx.canSeePlayer;
    var wallRush = !!ctx.wallRush;
    var squad = ctx.squad;
    var coverPoints = ctx.coverPoints || [];
    var ladderXs = ctx.ladderXs || DEFAULT_LADDER_XS;
    var dt = ctx.dt || 0.016;
    var arch = u.archetype || 'rifleman';

    // Tick individual tactical timers.
    u.boundTimer = (u.boundTimer || 0) - dt;
    u.strafeTimer = (u.strafeTimer || 0) - dt;
    if (u.strafeTimer <= 0) {
      u.strafeTimer = 1.6 + ((Math.abs(Math.sin((squad ? squad.time : 0) + (u.weavePhase || 0)))) * 1.4);
      u.strafeDir = -(u.strafeDir || 1);
    }
    if (Math.abs(pos.x) > wallHalfSpan + 4) {
      u.strafeDir = pos.x > 0 ? -1 : 1;
    }

    var hpRatio = u.maxHp > 0 ? (u.hp / u.maxHp) : 1;
    var suppressed = (u.suppression || 0) >= SUPPRESSION_COVER_THRESHOLD;
    var shockActive = squad && squad.officerShockTimer > 0 && arch !== 'officer';
    var reloading = (u.reloadAnimT || 0) > 0.15 && (u.reloadDelay || 0) <= 0;

    // 1. BREACHED INSIDE COURTYARD: pursue & flank player with velocity intercept!
    if (u.breached) {
      releaseCover(u, squad);
      var interceptX = playerPos.x + clamp((playerVel.x || 0) * 0.45, -2.5, 2.5);
      var interceptZ = playerPos.z + clamp((playerVel.z || 0) * 0.45, -2.5, 2.5);
      // Flanking offset spreads breached soldiers around the player instead of conga-lining.
      var flankOff = (distPlayer > 4.5) ? (u.flankSide || 1) * 2.4 : 0;
      u.tacticalState = 'flank';
      return {
        state: 'flank',
        moveTarget: {
          x: clamp(interceptX + flankOff, -wallHalfSpan + 1, wallHalfSpan - 1),
          z: interceptZ,
        },
        paceMult: 1.18,
        crouch: false,
        wantFire: false,
        fireOnMove: false,
        cooldownMult: 1,
      };
    }

    // 2. CONGREVE ROCKETEER: standoff specialist shifting laterally & aiming toward player sector.
    if (arch === 'rocketeer') {
      var inRocketBand = pos.z >= -32 && pos.z <= wallZ - 12;
      if (inRocketBand) {
        // Reposition laterally right after launching or when suppressed/hit!
        if ((u.repositionTimer || 0) > 0 || suppressed) {
          u.repositionTimer = Math.max(0, (u.repositionTimer || 0) - dt);
          if (!u.repositionTarget) {
            u.repositionTarget = {
              x: clamp(pos.x + (u.strafeDir || 1) * 7.5, -20, 20),
              z: clamp(pos.z - 2.5, -31, wallZ - 14),
            };
          }
          if (dist2D(pos.x, pos.z, u.repositionTarget.x, u.repositionTarget.z) > 1.2) {
            u.tacticalState = 'reposition';
            return {
              state: 'reposition',
              moveTarget: u.repositionTarget,
              paceMult: 1.05,
              crouch: false,
              wantFire: false,
              fireOnMove: false,
              cooldownMult: 1,
            };
          }
          u.repositionTarget = null;
        }
        u.tacticalState = 'shoot';
        return {
          state: 'shoot',
          moveTarget: null,
          paceMult: 0,
          crouch: false,
          wantFire: true,
          fireOnMove: false,
          cooldownMult: 1,
          rocketTargetX: clamp(playerPos.x + (u.offsetX || 0) * 0.65, -15, 15),
        };
      }
      // Advance into standoff band.
      u.tacticalState = 'advance';
      return {
        state: 'advance',
        moveTarget: { x: clamp((u.targetX || 0) + (u.offsetX || 0), -20, 20), z: wallZ - 18 },
        paceMult: 1.0,
        crouch: false,
        wantFire: false,
        fireOnMove: false,
        cooldownMult: 1,
      };
    }

    // 3. MORALE COLLAPSE / WOUNDED RETREAT: brief tactical fallback to cover or regroup.
    if ((shockActive && (u.suppression || 0) >= 0.35) || (hpRatio < 0.32 && (u.suppression || 0) >= 0.65 && arch !== 'marine')) {
      var retreatCover = selectCover(u, pos, playerPos, wallZ, coverPoints, squad);
      var retreatTarget = retreatCover
        ? { x: retreatCover.x, z: retreatCover.z }
        : { x: clamp(pos.x + (u.strafeDir || 1) * 5, -24, 24), z: Math.max(-36, pos.z - 5.5) };
      var inRetreatCover = retreatCover && dist2D(pos.x, pos.z, retreatCover.x, retreatCover.z) <= COVER_ARRIVAL_RADIUS;
      u.tacticalState = inRetreatCover ? 'cover' : 'retreat';
      return {
        state: u.tacticalState,
        moveTarget: inRetreatCover ? null : retreatTarget,
        paceMult: inRetreatCover ? 0 : 1.15,
        crouch: inRetreatCover,
        wantFire: false,
        fireOnMove: false,
        cooldownMult: 1.35,
      };
    }

    // 4. ROYAL MARINE: aggressive opposite-flank assault & evasive weave to bamboo ladders!
    if (arch === 'marine') {
      var flankSide = squad ? squad.flankSide : (u.flankSide || 1);
      var targetLadderX = pickFlankLadderX(flankSide, pos.x, ladderXs);
      var weaveOffset = Math.sin((squad ? squad.time : 0) * 2.6 + (u.weavePhase || 0)) * (suppressed ? 3.2 : 1.8);
      var goalX = clamp(targetLadderX + weaveOffset * clamp((wallZ - pos.z) / 18, 0, 1), -wallHalfSpan, wallHalfSpan);

      // Marines only pause briefly for a snap volley if in mid-range, clear LOS, and NOT rushing ladders.
      if (!wallRush && distPlayer <= 20 && distPlayer > 10 && canSeePlayer && (u.cooldown || 0) <= 0 && !suppressed) {
        u.tacticalState = 'flank';
        return {
          state: 'flank',
          moveTarget: { x: goalX, z: wallZ },
          paceMult: 0.72,
          crouch: false,
          wantFire: true,
          fireOnMove: true,
          cooldownMult: 1.25,
        };
      }

      u.tacticalState = 'flank';
      return {
        state: 'flank',
        moveTarget: { x: goalX, z: wallZ },
        paceMult: suppressed ? 1.25 : 1.12,
        crouch: false,
        wantFire: false,
        fireOnMove: false,
        cooldownMult: 1,
      };
    }

    // 5. OFFICER: tactical command position behind vanguard; charges on low fort HP.
    if (arch === 'officer') {
      if (wallRush) {
        releaseCover(u, squad);
        u.tacticalState = 'advance';
        return {
          state: 'advance',
          moveTarget: { x: clamp(playerPos.x * 0.6, -wallHalfSpan, wallHalfSpan), z: wallZ },
          paceMult: 1.22,
          crouch: false,
          wantFire: false,
          fireOnMove: false,
          cooldownMult: 0.85,
        };
      }
      var idealZ = wallZ - 18;
      if (suppressed) {
        var offCover = selectCover(u, pos, playerPos, wallZ, coverPoints, squad);
        if (offCover) {
          var atOffCover = dist2D(pos.x, pos.z, offCover.x, offCover.z) <= COVER_ARRIVAL_RADIUS;
          u.tacticalState = 'cover';
          return {
            state: 'cover',
            moveTarget: atOffCover ? null : { x: offCover.x, z: offCover.z },
            paceMult: atOffCover ? 0 : 1.12,
            crouch: atOffCover,
            wantFire: atOffCover && canSeePlayer && distPlayer <= shootRange,
            fireOnMove: false,
            cooldownMult: 0.85,
          };
        }
      }
      if (pos.z < idealZ - 2) {
        u.tacticalState = 'advance';
        return {
          state: 'advance',
          moveTarget: { x: clamp((u.targetX || 0) * 0.5, -14, 14), z: idealZ },
          paceMult: 1.05,
          crouch: false,
          wantFire: false,
          fireOnMove: false,
          cooldownMult: 0.85,
        };
      }
      if (distPlayer <= shootRange && canSeePlayer) {
        u.tacticalState = 'shoot';
        // Subtle lateral command pacing when not firing.
        var paceTarget = (u.cooldown || 0) > 0.6
          ? { x: clamp(pos.x + (u.strafeDir || 1) * 3.5, -16, 16), z: idealZ }
          : null;
        return {
          state: 'shoot',
          moveTarget: paceTarget,
          paceMult: paceTarget ? 0.55 : 0,
          crouch: false,
          wantFire: true,
          fireOnMove: false,
          cooldownMult: 0.85,
        };
      }
      u.tacticalState = 'advance';
      return {
        state: 'advance',
        moveTarget: { x: clamp(playerPos.x * 0.5, -14, 14), z: wallZ - 10 },
        paceMult: 1.0,
        crouch: false,
        wantFire: false,
        fireOnMove: false,
        cooldownMult: 0.85,
      };
    }

    // 6. RIFLEMAN (26th & 49th Foot): cover-seeking, kneeling volleys, reload strafing & fire-and-maneuver bounds!
    if (wallRush) {
      releaseCover(u, squad);
      u.tacticalState = 'advance';
      return {
        state: 'advance',
        moveTarget: { x: clamp((u.targetX || 0) + (u.offsetX || 0), -wallHalfSpan, wallHalfSpan), z: wallZ },
        paceMult: 1.15,
        crouch: false,
        wantFire: false,
        fireOnMove: false,
        cooldownMult: 1,
      };
    }

    // 6a. Under suppression or reloading with nearby beach cover -> sprint to cover & crouch-reload!
    if ((suppressed || reloading) && coverPoints.length > 0) {
      var cover = selectCover(u, pos, playerPos, wallZ, coverPoints, squad);
      if (cover) {
        var atCover = dist2D(pos.x, pos.z, cover.x, cover.z) <= COVER_ARRIVAL_RADIUS;
        var readyToPeek = atCover && !reloading && (u.cooldown || 0) <= 0.15 && canSeePlayer && distPlayer <= shootRange;
        u.tacticalState = 'cover';
        return {
          state: 'cover',
          moveTarget: atCover ? null : { x: cover.x, z: cover.z },
          paceMult: atCover ? 0 : 1.18,
          crouch: atCover && !readyToPeek,
          wantFire: readyToPeek,
          fireOnMove: false,
          cooldownMult: u.nearOfficer ? 0.8 : 1.0,
        };
      }
    }

    // 6b. Synchronized Platoon Volley when Officer calls it!
    if (squad && squad.volleyActive > 0 && u.nearOfficer && distPlayer <= shootRange && canSeePlayer) {
      u.tacticalState = 'shoot';
      return {
        state: 'shoot',
        moveTarget: null,
        paceMult: 0,
        crouch: true, // front rank kneels for synchronized British platoon volley
        wantFire: true,
        fireOnMove: false,
        cooldownMult: 0.68,
      };
    }

    // 6c. In firing range with clear LOS -> fire, strafe while reloading, or bound forward between volleys!
    if (distPlayer <= shootRange && canSeePlayer) {
      // Ready to shoot immediately (also preserves single-step test expectations cleanly!).
      if ((u.cooldown || 0) <= 0 && !reloading) {
        u.tacticalState = 'shoot';
        return {
          state: 'shoot',
          moveTarget: null,
          paceMult: 0,
          crouch: !!u.kneelShooter,
          wantFire: true,
          fireOnMove: false,
          cooldownMult: u.nearOfficer ? 0.78 : 1.0,
        };
      }
      // Reloading in open sand without cover: tactical lateral sidestep instead of freezing!
      if (reloading) {
        u.tacticalState = 'reposition';
        return {
          state: 'reposition',
          moveTarget: {
            x: clamp(pos.x + (u.strafeDir || 1) * 4.2, -wallHalfSpan, wallHalfSpan),
            z: clamp(pos.z + 1.4, -38, wallZ - 6),
          },
          paceMult: 0.62,
          crouch: false,
          wantFire: false,
          fireOnMove: false,
          cooldownMult: 1,
        };
      }
      // Fire-and-maneuver bounding: alternate holding ground & bounding forward 6–8 m toward the wall.
      if (u.boundTimer <= 0) {
        u.boundPhase = u.boundPhase === 'move' ? 'cover_fire' : 'move';
        u.boundTimer = u.boundPhase === 'move' ? 2.4 : 3.2;
      }
      if (u.boundPhase === 'move' && pos.z < wallZ - 8) {
        releaseCover(u, squad);
        u.tacticalState = 'advance';
        return {
          state: 'advance',
          moveTarget: {
            x: clamp((u.targetX || 0) + (u.offsetX || 0) + (u.strafeDir || 1) * 2.2, -wallHalfSpan, wallHalfSpan),
            z: Math.min(wallZ - 6, pos.z + 7.5),
          },
          paceMult: 1.05,
          crouch: false,
          wantFire: false,
          fireOnMove: false,
          cooldownMult: u.nearOfficer ? 0.78 : 1.0,
        };
      }
      u.tacticalState = 'shoot';
      return {
        state: 'shoot',
        moveTarget: null,
        paceMult: 0,
        crouch: !!u.kneelShooter,
        wantFire: true,
        fireOnMove: false,
        cooldownMult: u.nearOfficer ? 0.78 : 1.0,
      };
    }

    // 6d. In range but player ducked behind parapet (!canSeePlayer): shift laterally to seek firing angle while closing in.
    if (distPlayer <= shootRange && !canSeePlayer) {
      u.tacticalState = 'flank';
      return {
        state: 'flank',
        moveTarget: {
          x: clamp(pos.x + (u.strafeDir || 1) * 6.5, -wallHalfSpan, wallHalfSpan),
          z: Math.min(wallZ, pos.z + 6.0),
        },
        paceMult: 1.05,
        crouch: false,
        wantFire: false,
        fireOnMove: false,
        cooldownMult: 1,
      };
    }

    // 6e. Out of shooting range on the outer beach: advance purposefully, angling toward beach cover if available.
    u.tacticalState = 'advance';
    return {
      state: 'advance',
      moveTarget: {
        x: clamp((u.targetX || 0) + (u.offsetX || 0), -wallHalfSpan, wallHalfSpan),
        z: wallZ,
      },
      paceMult: u.nearOfficer ? 1.12 : 1.0,
      crouch: false,
      wantFire: false,
      fireOnMove: false,
      cooldownMult: 1,
    };
  }

  return {
    OFFICER_AURA_RADIUS: OFFICER_AURA_RADIUS,
    COVER_SEARCH_RADIUS: COVER_SEARCH_RADIUS,
    MAX_COVER_OCCUPANTS: MAX_COVER_OCCUPANTS,
    SUPPRESSION_COVER_THRESHOLD: SUPPRESSION_COVER_THRESHOLD,
    OFFICER_SHOCK_SECONDS: OFFICER_SHOCK_SECONDS,
    createSquadState: createSquadState,
    initSoldierAI: initSoldierAI,
    updateSquad: updateSquad,
    popOrders: popOrders,
    applySuppression: applySuppression,
    notifyIncomingFire: notifyIncomingFire,
    notifyComradeDown: notifyComradeDown,
    selectCover: selectCover,
    releaseCover: releaseCover,
    computeAimTarget: computeAimTarget,
    computeSpread: computeSpread,
    decideSoldier: decideSoldier,
  };
})();

if (typeof module !== 'undefined') module.exports = EnemyAI;
