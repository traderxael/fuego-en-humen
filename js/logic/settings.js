// Persistent user settings: mouse sensitivity, FOV, volumes, voice, and quality.
// Works as a browser global `Settings` and as a CommonJS module for Node tests.

var Settings = (function () {
  var KEY = 'fuego-en-humen:settings';

  var DEFAULTS = {
    sensitivity: 1.0,
    fov: 75,
    musicVolume: 0.32,
    sfxVolume: 0.5,
    voiceEnabled: true,
    quality: 'high',
    difficulty: 'veteran',
  };

  function clamp(v, lo, hi) {
    return v < lo ? lo : (v > hi ? hi : v);
  }

  function parseSettings(raw) {
    var src = raw;
    if (typeof raw === 'string') {
      try { src = JSON.parse(raw); } catch (e) { src = null; }
    }
    if (!src || typeof src !== 'object') src = {};

    var sens = Number(src.sensitivity);
    var fov = Number(src.fov);
    var music = Number(src.musicVolume);
    var sfxVol = Number(src.sfxVolume);
    var quality = (src.quality === 'low' || src.quality === 'medium' || src.quality === 'high')
      ? src.quality
      : DEFAULTS.quality;
    var difficulty = (src.difficulty === 'recruit' || src.difficulty === 'veteran' || src.difficulty === 'historical')
      ? src.difficulty
      : DEFAULTS.difficulty;

    return {
      sensitivity: Number.isFinite(sens) ? Math.round(clamp(sens, 0.3, 2.5) * 100) / 100 : DEFAULTS.sensitivity,
      fov: Number.isFinite(fov) ? Math.round(clamp(fov, 60, 100)) : DEFAULTS.fov,
      musicVolume: Number.isFinite(music) ? Math.round(clamp(music, 0, 1) * 100) / 100 : DEFAULTS.musicVolume,
      sfxVolume: Number.isFinite(sfxVol) ? Math.round(clamp(sfxVol, 0, 1) * 100) / 100 : DEFAULTS.sfxVolume,
      voiceEnabled: typeof src.voiceEnabled === 'boolean' ? src.voiceEnabled : DEFAULTS.voiceEnabled,
      quality: quality,
      difficulty: difficulty,
    };
  }

  function load() {
    try {
      if (typeof localStorage === 'undefined') return parseSettings(null);
      return parseSettings(localStorage.getItem(KEY));
    } catch (e) {
      return parseSettings(null);
    }
  }

  function save(cfg) {
    var clean = parseSettings(cfg);
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(KEY, JSON.stringify(clean));
      }
    } catch (e) { /* storage unavailable */ }
    return clean;
  }

  return {
    KEY: KEY,
    DEFAULTS: DEFAULTS,
    parseSettings: parseSettings,
    load: load,
    save: save,
  };
})();

if (typeof module !== 'undefined') module.exports = Settings;
