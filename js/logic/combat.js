// Pure combat math: reloads, damage application and steering.
// Works as a browser global script and as a CommonJS module for Node tests.

var logicConfig = (typeof module !== 'undefined' && module.exports)
  ? require('./config')
  : {
    WEAPONS: WEAPONS,
    WAVES: WAVES,
    PLAYER_HP: PLAYER_HP,
    FORT_INTEGRITY: FORT_INTEGRITY,
    MEDKIT: (typeof MEDKIT !== 'undefined' ? MEDKIT : null),
    COMBAT: (typeof COMBAT !== 'undefined' ? COMBAT : null),
  };

function startReload(weapon, state) {
  var def = logicConfig.WEAPONS[weapon];
  var reloadTime = def ? def.reloadTime : 0;
  if (!Number.isFinite(reloadTime) || reloadTime <= 0) return false; // no reload for weapons without a reloadTime
  var now = state.time || 0;
  if (state.reloadingUntil > now) return false; // already reloading
  state.reloadingUntil = now + reloadTime;
  return true;
}

function applyWaveDamage(state, amount) {
  state.fortIntegrity = Math.max(0, state.fortIntegrity - amount);
  if (state.fortIntegrity <= 0) state.phase = 'defeat';
  return state.fortIntegrity;
}

function applyPlayerDamage(state, amount) {
  state.playerHp = Math.max(0, state.playerHp - amount);
  if (state.playerHp <= 0) state.phase = 'defeat';
  return state.playerHp;
}

function startHeal(state, fromStation) {
  if (!state || state.phase !== 'playing') return false;
  if ((state.playerHp || 0) <= 0 || state.playerHp >= logicConfig.PLAYER_HP) return false;
  var now = state.time || 0;
  if ((state.healingUntil || 0) > now) return false;
  if (!fromStation) {
    if ((state.medkits || 0) <= 0) return false;
    state.medkits -= 1;
  }
  var dur = (logicConfig.MEDKIT && typeof logicConfig.MEDKIT.healDuration === 'number')
    ? logicConfig.MEDKIT.healDuration
    : 1.8;
  state.healingUntil = now + dur;
  return true;
}

function applyPlayerHeal(state, amount) {
  if (!state || (state.playerHp || 0) <= 0) return state ? state.playerHp : 0;
  var heal = typeof amount === 'number' ? amount : ((logicConfig.MEDKIT && logicConfig.MEDKIT.healAmount) || 45);
  state.playerHp = Math.min(logicConfig.PLAYER_HP, Math.max(0, state.playerHp + Math.max(0, heal)));
  return state.playerHp;
}

function steerTowards(from, to) {
  var fromX = from ? from.x : 0;
  var fromZ = from ? from.z : 0;
  var toX = to ? to.x : 0;
  var toZ = to ? to.z : 0;
  var dx = toX - fromX;
  var dz = toZ - fromZ;
  var len = Math.hypot(dx, dz);
  if (!Number.isFinite(len) || len === 0) return { x: 1, z: 0 };
  return { x: dx / len, z: dz / len };
}

// Low-HP heartbeat cadence: null when safe/dead, 1.1s at 30 HP down to
// 0.55s at 1 HP. The caller owns the clock so pause freezes the beat.
function heartbeatInterval(hp) {
  if (!Number.isFinite(hp) || hp > 30 || hp <= 0) return null;
  var t = (30 - hp) / 29;
  return 1.1 - t * 0.55;
}

// Reload animation progress 0..1 (0 at start, 1 at the deadline). Returns 0
// when not reloading or for weapons without a valid reloadTime. The caller
// shapes the viewmodel dip from this; pause freezes state.time so it holds.
function reloadProgress(reloadingUntil, now, reloadTime) {
  if (!Number.isFinite(reloadTime) || reloadTime <= 0) return 0;
  if (!(reloadingUntil > 0)) return 0;
  var remaining = reloadingUntil - now;
  return Math.max(0, Math.min(1, 1 - remaining / reloadTime));
}

function isHeadshot(hitY, enemyFeetY) {
  if (!Number.isFinite(hitY) || !Number.isFinite(enemyFeetY)) return false;
  var minH = (logicConfig.COMBAT && typeof logicConfig.COMBAT.headshotMinHeight === 'number')
    ? logicConfig.COMBAT.headshotMinHeight
    : 1.38;
  return (hitY - enemyFeetY) >= minH;
}

function resolveActiveReload(progress, attempted) {
  if (attempted) return 'ignore';
  if (!Number.isFinite(progress)) return 'jam';
  var start = (logicConfig.COMBAT && typeof logicConfig.COMBAT.activeReloadStart === 'number')
    ? logicConfig.COMBAT.activeReloadStart
    : 0.52;
  var end = (logicConfig.COMBAT && typeof logicConfig.COMBAT.activeReloadEnd === 'number')
    ? logicConfig.COMBAT.activeReloadEnd
    : 0.68;
  if (progress >= start && progress <= end) return 'perfect';
  return 'jam';
}

function resolveMeleeDefense(damage, isBlocking, blockStartedAt, now) {
  var dmg = Number.isFinite(damage) ? Math.max(0, damage) : 0;
  if (!isBlocking) return { damage: dmg, parried: false, blocked: false };
  var parryWin = (logicConfig.COMBAT && typeof logicConfig.COMBAT.parryWindow === 'number')
    ? logicConfig.COMBAT.parryWindow
    : 0.35;
  var mult = (logicConfig.COMBAT && typeof logicConfig.COMBAT.blockDamageMult === 'number')
    ? logicConfig.COMBAT.blockDamageMult
    : 0.35;
  if (Number.isFinite(blockStartedAt) && Number.isFinite(now) && (now - blockStartedAt) >= 0 && (now - blockStartedAt) <= parryWin) {
    return { damage: 0, parried: true, blocked: true };
  }
  return { damage: dmg > 0 ? Math.max(1, Math.round(dmg * mult)) : 0, parried: false, blocked: true };
}

if (typeof module !== 'undefined') module.exports = { startReload, applyWaveDamage, applyPlayerDamage, startHeal, applyPlayerHeal, steerTowards, heartbeatInterval, reloadProgress, isHeadshot, resolveActiveReload, resolveMeleeDefense };
