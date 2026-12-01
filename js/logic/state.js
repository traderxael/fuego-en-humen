// Pure game state machine: game state creation, phase transitions and wave progression.
// Works as a browser global script and as a CommonJS module for Node tests.

var logicConfig = (typeof module !== 'undefined' && module.exports)
  ? require('./config')
  : {
    PLAYER_HP: PLAYER_HP,
    FORT_INTEGRITY: FORT_INTEGRITY,
    WEAPONS: WEAPONS,
    WAVES: WAVES,
    MEDKIT: (typeof MEDKIT !== 'undefined' ? MEDKIT : null),
    GRENADE: (typeof GRENADE !== 'undefined' ? GRENADE : null),
  };

var LEGAL_TRANSITIONS = {
  menu: ['playing'],
  playing: ['paused', 'intermission', 'victory', 'defeat'],
  paused: ['playing'],
  intermission: ['playing', 'defeat'],
  victory: [],
  defeat: [],
};

function createGameState(opts) {
  var o = opts || {};
  var initialMedkits = (logicConfig.MEDKIT && typeof logicConfig.MEDKIT.initialCharges === 'number')
    ? logicConfig.MEDKIT.initialCharges
    : 2;
  var initialGrenades = (logicConfig.GRENADE && typeof logicConfig.GRENADE.initialCharges === 'number')
    ? logicConfig.GRENADE.initialCharges
    : 2;
  var totalWaves = (typeof o.totalWaves === 'number' && o.totalWaves > 0)
    ? o.totalWaves
    : logicConfig.WAVES.length;
  return {
    phase: 'menu',
    wave: 1,
    totalWaves: totalWaves,
    missionId: o.missionId || 'humen-1841',
    difficulty: o.difficulty || 'veteran',
    playerHp: logicConfig.PLAYER_HP,
    fortIntegrity: logicConfig.FORT_INTEGRITY,
    score: 0,
    time: 0,
    reloadingUntil: 0,
    medkits: initialMedkits,
    healingUntil: 0,
    grenades: initialGrenades,
    grenadeRechargeKills: 0,
    grenadeCooldownUntil: 0,
    allyOrder: 'free',
    crouching: false,
    blocking: false,
    activeReloadState: 'idle',
    stats: {
      shots: 0,
      hits: 0,
      kills: 0,
      headshots: 0,
      parries: 0,
      cannonsFired: 0,
      jingalsFired: 0,
      bestStreak: 1,
      laddersKnocked: 0,
      barrelsDetonated: 0,
      grenadeKills: 0,
      shipsDamaged: 0,
      officersKilled: 0,
    },
  };
}

function setPhase(state, phase) {
  var allowed = LEGAL_TRANSITIONS[state.phase] || [];
  if (allowed.indexOf(phase) === -1) return false;
  state.phase = phase;
  return true;
}

function nextWave(state, totalWaves) {
  var maxWaves = (typeof totalWaves === 'number' && totalWaves > 0)
    ? totalWaves
    : (state.totalWaves || logicConfig.WAVES.length);
  if (state.wave >= maxWaves) {
    state.phase = 'victory';
    return state;
  }
  state.wave += 1;
  state.phase = 'playing';
  return state;
}

if (typeof module !== 'undefined') module.exports = { createGameState, setPhase, nextWave };
