// Persistent historical medals and 5-battle campaign progress.
// Works as a browser global `Achievements` and as a CommonJS module for Node tests.

var Achievements = (function () {
  var STORAGE_KEY = 'fuego-en-humen:progress-v4';

  var ALL_MISSIONS = ['chuenpi-1841', 'humen-1841', 'canton-1841', 'zhenjiang-1842', 'taku-1859'];

  var MEDALS = [
    {
      id: 'first-blood',
      title: 'Bautismo de pólvora',
      desc: 'Abate a 10 soldados británicos en una batalla.',
      icon: '🔥',
    },
    {
      id: 'sharpshooter',
      title: 'Tirador de Weiyuan',
      desc: 'Logra 5 disparos a la cabeza en una misma batalla.',
      icon: '🎯',
    },
    {
      id: 'blade-master',
      title: 'Maestro del Liuyedao',
      desc: 'Ejecuta 3 desvíos perfectos con el sable.',
      icon: '⚔',
    },
    {
      id: 'ladder-breaker',
      title: 'Rompe-escalas',
      desc: 'Derriba 2 escalas de asalto desde el parapeto con [E].',
      icon: '🪜',
    },
    {
      id: 'powder-trap',
      title: 'Trampa de pólvora',
      desc: 'Detona un barril explosivo o logra 2 bajas con granada Huopao.',
      icon: '💣',
    },
    {
      id: 'officer-slayer',
      title: 'Sin cabeza',
      desc: 'Abate a un oficial británico para quebrar la moral enemiga.',
      icon: '🎖',
    },
    {
      id: 'ship-silencer',
      title: 'Artillero de la bocana',
      desc: 'Impacta un navío o cañonera británica con un cañón del fuerte.',
      icon: '⚓',
    },
    {
      id: 'humen-defender',
      title: 'Guardia de Guan Tianpei',
      desc: 'Completa la defensa de los Fuertes de Humen (1841).',
      icon: '🏯',
    },
    {
      id: 'taku-victor',
      title: 'Vencedor de Taku 1859',
      desc: 'Completa la victoria histórica Qing en los Fuertes de Taku.',
      icon: '🐉',
    },
    {
      id: 'opium-wars-veteran',
      title: 'Veterano de las Dos Guerras',
      desc: 'Completa las 5 batallas históricas de la campaña (1841–1859).',
      icon: '★',
    },
  ];

  var MEDAL_BY_ID = {};
  for (var i = 0; i < MEDALS.length; i++) {
    MEDAL_BY_ID[MEDALS[i].id] = MEDALS[i];
  }

  function emptyData() {
    return {
      medals: {},
      completed: {},
      bestScores: {},
    };
  }

  function parseProgress(raw) {
    var src = raw;
    if (typeof raw === 'string') {
      try { src = JSON.parse(raw); } catch (e) { src = null; }
    }
    var out = emptyData();
    if (!src || typeof src !== 'object') return out;
    if (src.medals && typeof src.medals === 'object') {
      Object.keys(src.medals).forEach(function (k) {
        if (MEDAL_BY_ID[k] && src.medals[k]) out.medals[k] = src.medals[k];
      });
    }
    if (src.completed && typeof src.completed === 'object') {
      Object.keys(src.completed).forEach(function (k) {
        if (src.completed[k]) out.completed[k] = src.completed[k];
      });
    }
    if (src.bestScores && typeof src.bestScores === 'object') {
      Object.keys(src.bestScores).forEach(function (k) {
        var n = Number(src.bestScores[k]);
        if (Number.isFinite(n) && n >= 0) out.bestScores[k] = Math.round(n);
      });
    }
    return out;
  }

  function load(storage) {
    var store = storage || (typeof localStorage !== 'undefined' ? localStorage : null);
    if (!store) return emptyData();
    try {
      return parseProgress(store.getItem(STORAGE_KEY));
    } catch (e) {
      return emptyData();
    }
  }

  function save(data, storage) {
    var clean = parseProgress(data);
    var store = storage || (typeof localStorage !== 'undefined' ? localStorage : null);
    if (store) {
      try {
        store.setItem(STORAGE_KEY, JSON.stringify(clean));
      } catch (e) { /* storage unavailable */ }
    }
    return clean;
  }

  function unlock(data, medalId) {
    if (!MEDAL_BY_ID[medalId]) return null;
    if (!data.medals) data.medals = {};
    if (data.medals[medalId]) return null;
    data.medals[medalId] = Date.now();
    return MEDAL_BY_ID[medalId];
  }

  function recordMissionVictory(data, missionId, score, difficulty) {
    if (!data.completed) data.completed = {};
    if (!data.bestScores) data.bestScores = {};
    data.completed[missionId] = {
      at: Date.now(),
      difficulty: difficulty || 'veteran',
    };
    var s = Math.max(0, Math.round(Number(score) || 0));
    if (!data.bestScores[missionId] || s > data.bestScores[missionId]) {
      data.bestScores[missionId] = s;
    }
    var unlocked = [];
    if (missionId === 'humen-1841') {
      var m1 = unlock(data, 'humen-defender');
      if (m1) unlocked.push(m1);
    }
    if (missionId === 'taku-1859') {
      var m2 = unlock(data, 'taku-victor');
      if (m2) unlocked.push(m2);
    }
    var allDone = ALL_MISSIONS.every(function (id) { return !!data.completed[id]; });
    if (allDone) {
      var m3 = unlock(data, 'opium-wars-veteran');
      if (m3) unlocked.push(m3);
    }
    return unlocked;
  }

  function evaluateState(data, state) {
    if (!state || !state.stats) return [];
    var st = state.stats;
    var newlyUnlocked = [];
    function check(id, cond) {
      if (!cond) return;
      var m = unlock(data, id);
      if (m) newlyUnlocked.push(m);
    }
    check('first-blood', (st.kills || 0) >= 10);
    check('sharpshooter', (st.headshots || 0) >= 5);
    check('blade-master', (st.parries || 0) >= 3);
    check('ladder-breaker', (st.laddersKnocked || 0) >= 2);
    check('powder-trap', (st.barrelsDetonated || 0) >= 1 || (st.grenadeKills || 0) >= 2);
    check('officer-slayer', (st.officersKilled || 0) >= 1);
    check('ship-silencer', (st.shipsDamaged || 0) >= 1);
    return newlyUnlocked;
  }

  function getMedal(id) {
    return MEDAL_BY_ID[id] || null;
  }

  return {
    STORAGE_KEY: STORAGE_KEY,
    ALL_MISSIONS: ALL_MISSIONS,
    MEDALS: MEDALS,
    emptyData: emptyData,
    parseProgress: parseProgress,
    load: load,
    save: save,
    unlock: unlock,
    recordMissionVictory: recordMissionVictory,
    evaluateState: evaluateState,
    getMedal: getMedal,
  };
})();

if (typeof module !== 'undefined') module.exports = Achievements;

