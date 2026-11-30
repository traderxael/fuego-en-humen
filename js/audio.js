// Procedural audio: Web Audio API only, no assets. Browser global `sfx`;
// also guarded for Node tooling (CommonJS export, never touches AudioContext
// at import time).
//
// Autoplay policy: the AudioContext is created/resumed only from a user
// gesture via sfx.unlock() (wired to the menu "Jugar" click and pointer
// lock). Until then — or if Web Audio is unavailable — every sfx call is a
// silent no-op, so headless/CDP runs stay clean.
//
// Levels are kept conservative and routed through one master GainNode (~0.5).

var sfx = (function () {
  var MASTER_LEVEL = 0.5;

  // null until unlock() runs inside a user gesture.
  var ctx = null;
  var master = null;
  var unlocked = false;
  var seaStarted = false;

  // --- Music: "Al otro lado del río" (assets/audio/al_otro_lado_del_rio.mp3) ---
  var MUSIC_URL = 'assets/audio/al_otro_lado_del_rio.mp3';
  var MUSIC_LEVEL = 0.32;
  var bgMusic = null;
  var musicStarted = false;
  var musicMuted = false;
  var musicDucked = false;

  function syncMusicVol() {
    if (!bgMusic) return;
    bgMusic.volume = musicMuted ? 0 : (musicDucked ? Math.min(MUSIC_LEVEL, 0.11) : MUSIC_LEVEL);
  }
  function duckMusic(on) {
    musicDucked = !!on;
    try { syncMusicVol(); } catch (e) { }
  }
  function music() {
    if (musicMuted) return bgMusic;
    if (musicStarted) {
      if (bgMusic && bgMusic.paused) { try { syncMusicVol(); bgMusic.play(); } catch (e) { } }
      return bgMusic;
    }
    if (typeof window === 'undefined' || typeof window.Audio !== 'function') return null;
    try {
      musicStarted = true;
      bgMusic = new window.Audio(MUSIC_URL);
      bgMusic.loop = true;
      syncMusicVol();
      bgMusic.preload = 'auto';
      var p = bgMusic.play();
      if (p && typeof p.catch === 'function') p.catch(function () { });
    } catch (e) {
      bgMusic = null;
    }
    return bgMusic;
  }
  function stopMusic() { try { if (bgMusic) bgMusic.pause(); } catch (e) { } }
  function setMusicVolume(v) { try { var n = Number(v); if (!Number.isFinite(n)) return; MUSIC_LEVEL = Math.max(0, Math.min(1, n)); syncMusicVol(); } catch (e) { } }
  function setSfxVolume(v) {
    try {
      var n = Number(v);
      if (!Number.isFinite(n)) return;
      MASTER_LEVEL = Math.max(0, Math.min(1, n));
      if (master && master.gain) master.gain.value = MASTER_LEVEL;
    } catch (e) { }
  }
  function isMuted() { return !!musicMuted; }
  function toggleMusic() { musicMuted = !musicMuted; try { if (typeof localStorage !== 'undefined') localStorage.setItem('fuego-music-muted', musicMuted ? '1' : '0'); } catch (e) { } if (!bgMusic) return musicMuted ? null : music(); try { if (musicMuted) bgMusic.pause(); else { syncMusicVol(); bgMusic.play(); } } catch (e) { } return bgMusic; }
  function setMuted(v) { var want = v === true; if (want === musicMuted) return; toggleMusic(); }

  function audioCtor() {
    if (typeof window === 'undefined') return null;
    return window.AudioContext || window.webkitAudioContext || null;
  }

  // Create (once) and resume the context. Must be called from a gesture.
  function unlock() {
    if (!ctx) {
      var AC = audioCtor();
      if (!AC) return null;
      try {
        ctx = new AC();
        master = ctx.createGain();
        master.gain.value = MASTER_LEVEL;
        master.connect(ctx.destination);
      } catch (e) {
        ctx = null;
        master = null;
        return null;
      }
    }
    unlocked = true;
    if (ctx.state === 'suspended' && typeof ctx.resume === 'function') {
      try {
        var p = ctx.resume();
        if (p && typeof p.catch === 'function') p.catch(function () { /* still suspended; sounds stay silent */ });
      } catch (e) { /* ignore */ }
    }
    return ctx;
  }

  // For sfx calls: returns a running context, or null (silent no-op).
  function ready() {
    if (!unlocked || !ctx) return null;
    if (ctx.state === 'suspended' && typeof ctx.resume === 'function') {
      try {
        var p = ctx.resume();
        if (p && typeof p.catch === 'function') p.catch(function () { /* still suspended; sounds stay silent */ });
      } catch (e) { /* ignore */ }
    }
    if (ctx.state !== 'running') return null; // still not running -> silent no-op, never schedule late
    return ctx;
  }

  function noiseBuffer(c, seconds) {
    var len = Math.max(1, Math.floor(c.sampleRate * (seconds || 1)));
    var buf = c.createBuffer(1, len, c.sampleRate);
    var data = buf.getChannelData(0);
    for (var i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    return buf;
  }

  // Simple attack/exp-decay gain envelope. Returns the gain node.
  function envelope(c, dest, t0, peak, attack, decay) {
    var g = c.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(Math.max(peak, 0.0001), t0 + Math.max(attack, 0.005));
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + Math.max(attack, 0.005) + Math.max(decay, 0.01));
    g.connect(dest || master);
    return g;
  }

  function playNoise(c, t0, opts) {
    var src = c.createBufferSource();
    src.buffer = noiseBuffer(c, opts.seconds || 0.3);
    var filter = c.createBiquadFilter();
    filter.type = opts.filterType || 'lowpass';
    filter.frequency.setValueAtTime(opts.freq || 800, t0);
    if (opts.freqEnd) filter.frequency.exponentialRampToValueAtTime(opts.freqEnd, t0 + (opts.seconds || 0.3));
    filter.Q.value = opts.q || 0.8;
    var g = envelope(c, master, t0, opts.peak || 0.5, opts.attack || 0.005, opts.decay || opts.seconds || 0.2);
    src.connect(filter);
    filter.connect(g);
    src.start(t0);
    src.stop(t0 + (opts.seconds || 0.3) + 0.05);
  }

  function playTone(c, t0, opts) {
    var osc = c.createOscillator();
    osc.type = opts.type || 'sine';
    osc.frequency.setValueAtTime(opts.freq || 440, t0);
    if (opts.freqEnd) osc.frequency.exponentialRampToValueAtTime(opts.freqEnd, t0 + (opts.glide || opts.seconds || 0.2));
    if (opts.detune) osc.detune.value = opts.detune;
    var g = envelope(c, master, t0, opts.peak || 0.3, opts.attack || 0.01, opts.decay || opts.seconds || 0.2);
    osc.connect(g);
    osc.start(t0);
    osc.stop(t0 + (opts.seconds || 0.2) + 0.1);
  }

  // --- Public API ---

  // Musket: Flintlock strike, explosive black powder boom, deep sub-bass and coastal echoes.
  function shot() {
    var c = ready(); if (!c) return;
    try {
      var t = c.currentTime;
      // 1. Flint strike click and pan powder flash
      playNoise(c, t, { seconds: 0.05, filterType: 'bandpass', freq: 2800, peak: 0.35, attack: 0.002, decay: 0.045, q: 2.0 });
      // 2. Main expanding muzzle blast
      playNoise(c, t, { seconds: 0.28, filterType: 'lowpass', freq: 1600, freqEnd: 160, peak: 0.85, attack: 0.003, decay: 0.26, q: 0.8 });
      // 3. Sub-bass chest thump
      playTone(c, t, { type: 'sine', freq: 62, freqEnd: 24, glide: 0.22, seconds: 0.25, peak: 0.7, attack: 0.003, decay: 0.24 });
      playTone(c, t, { type: 'square', freq: 140, freqEnd: 42, glide: 0.15, seconds: 0.18, peak: 0.35, attack: 0.003, decay: 0.16 });
      // 4. Coastal echoes bouncing across Humen bay
      playNoise(c, t + 0.16, { seconds: 0.24, filterType: 'lowpass', freq: 650, freqEnd: 120, peak: 0.26, attack: 0.02, decay: 0.22 });
      playNoise(c, t + 0.36, { seconds: 0.35, filterType: 'lowpass', freq: 420, freqEnd: 90, peak: 0.16, attack: 0.03, decay: 0.32 });
      playTone(c, t + 0.62, { type: 'sine', freq: 45, freqEnd: 20, glide: 0.4, seconds: 0.45, peak: 0.11, attack: 0.04, decay: 0.4 });
    } catch (e) { /* stay silent */ }
  }

  // Enemy fire: same shape, much softer.
  function enemyShot() {
    var c = ready(); if (!c) return;
    try {
      var t = c.currentTime;
      playNoise(c, t, { seconds: 0.16, filterType: 'lowpass', freq: 850, freqEnd: 160, peak: 0.28, attack: 0.004, decay: 0.15, q: 0.6 });
      playTone(c, t, { type: 'square', freq: 130, freqEnd: 55, glide: 0.12, seconds: 0.12, peak: 0.12, attack: 0.003, decay: 0.12 });
      playTone(c, t, { type: 'sine', freq: 58, freqEnd: 26, glide: 0.18, seconds: 0.18, peak: 0.25, attack: 0.003, decay: 0.17 });
      // Soft distant reflection
      playNoise(c, t + 0.2, { seconds: 0.22, filterType: 'lowpass', freq: 400, freqEnd: 100, peak: 0.08, attack: 0.03, decay: 0.18 });
    } catch (e) { /* stay silent */ }
  }

  // Sable: metallic swish — bandpassed noise with a fast downward sweep.
  function swish() {
    var c = ready(); if (!c) return;
    try {
      var t = c.currentTime;
      playNoise(c, t, { seconds: 0.22, filterType: 'bandpass', freq: 3400, freqEnd: 650, peak: 0.35, attack: 0.02, decay: 0.2, q: 2.2 });
      playTone(c, t, { type: 'triangle', freq: 1900, freqEnd: 700, glide: 0.18, seconds: 0.18, peak: 0.07, attack: 0.02, decay: 0.16 });
    } catch (e) { /* stay silent */ }
  }

  // Reload: paper cartridge tear, priming click, and two ramrod clinks.
  function reload() {
    var c = ready(); if (!c) return;
    try {
      var t = c.currentTime;
      playNoise(c, t + 0.08, { seconds: 0.14, filterType: 'bandpass', freq: 1800, freqEnd: 900, peak: 0.18, attack: 0.01, decay: 0.12, q: 1.5 });
      playTone(c, t + 0.35, { type: 'square', freq: 1320, seconds: 0.03, peak: 0.14, attack: 0.002, decay: 0.03 });
      [1.3, 1.8].forEach(function (offset) {
        playTone(c, t + offset, { type: 'triangle', freq: 920, freqEnd: 620, glide: 0.05, seconds: 0.06, peak: 0.16, attack: 0.002, decay: 0.05 });
      });
    } catch (e) { /* stay silent */ }
  }

  // Heal: soft cloth bandage rustle and warm relief chime.
  function heal() {
    var c = ready(); if (!c) return;
    try {
      var t = c.currentTime;
      playNoise(c, t + 0.15, { seconds: 0.45, filterType: 'bandpass', freq: 1400, freqEnd: 800, peak: 0.14, attack: 0.05, decay: 0.4, q: 1.4 });
      playNoise(c, t + 0.75, { seconds: 0.4, filterType: 'bandpass', freq: 1550, freqEnd: 950, peak: 0.12, attack: 0.04, decay: 0.35, q: 1.4 });
      playTone(c, t + 1.35, { type: 'sine', freq: 392.0, seconds: 0.25, peak: 0.14, attack: 0.01, decay: 0.24 });
      playTone(c, t + 1.5, { type: 'sine', freq: 587.33, seconds: 0.35, peak: 0.16, attack: 0.01, decay: 0.34 });
    } catch (e) { /* stay silent */ }
  }

  // Hit: low thud (sine drop).
  function hit() {
    var c = ready(); if (!c) return;
    try {
      var t = c.currentTime;
      playTone(c, t, { type: 'sine', freq: 165, freqEnd: 52, glide: 0.16, seconds: 0.2, peak: 0.5, attack: 0.004, decay: 0.19 });
      playNoise(c, t, { seconds: 0.05, filterType: 'lowpass', freq: 500, peak: 0.12, attack: 0.003, decay: 0.05 });
    } catch (e) { /* stay silent */ }
  }

  // Wave horn: low sawtooth swell, slow attack and decay (call at wave start).
  function waveHorn() {
    var c = ready(); if (!c) return;
    try {
      var t = c.currentTime;
      var dur = 2.3;
      var g = c.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.34, t + 0.55);
      g.gain.setValueAtTime(0.34, t + dur - 0.9);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      var filter = c.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 900;
      filter.Q.value = 1.1;
      [73.42, 73.42 * 1.006].forEach(function (f) { // D2, slightly detuned pair
        var o = c.createOscillator();
        o.type = 'sawtooth';
        o.frequency.value = f;
        o.connect(filter);
        o.start(t);
        o.stop(t + dur + 0.05);
      });
      filter.connect(g);
      g.connect(master);
    } catch (e) { /* stay silent */ }
  }

  // Fort / enemy cannon: deep boom with a long low rumble and coastal echoes.
  function cannon() {
    var c = ready(); if (!c) return;
    try {
      var t = c.currentTime;
      // 1. Primary detonation
      playNoise(c, t, { seconds: 0.7, filterType: 'lowpass', freq: 520, freqEnd: 55, peak: 0.95, attack: 0.004, decay: 0.65, q: 0.9 });
      // 2. Sub-bass seismic boom
      playTone(c, t, { type: 'sine', freq: 56, freqEnd: 18, glide: 0.75, seconds: 0.8, peak: 0.85, attack: 0.005, decay: 0.75 });
      playTone(c, t, { type: 'square', freq: 110, freqEnd: 35, glide: 0.35, seconds: 0.38, peak: 0.3, attack: 0.004, decay: 0.35 });
      // 3. Reverberation rolling across Anunghoy cliffs and the Pearl River
      playNoise(c, t + 0.22, { seconds: 0.5, filterType: 'lowpass', freq: 350, freqEnd: 60, peak: 0.45, attack: 0.025, decay: 0.45 });
      playNoise(c, t + 0.52, { seconds: 0.7, filterType: 'lowpass', freq: 240, freqEnd: 45, peak: 0.28, attack: 0.04, decay: 0.65 });
      playTone(c, t + 0.9, { type: 'sine', freq: 36, freqEnd: 16, glide: 0.7, seconds: 0.75, peak: 0.18, attack: 0.05, decay: 0.7 });
    } catch (e) { /* stay silent */ }
  }

  // Cannonball impact: bigger, dirtier rumble than the shot.
  function explosion() {
    var c = ready(); if (!c) return;
    try {
      var t = c.currentTime;
      playNoise(c, t, { seconds: 0.9, filterType: 'lowpass', freq: 260, freqEnd: 45, peak: 0.65, attack: 0.005, decay: 0.85, q: 0.7 });
      playTone(c, t, { type: 'sine', freq: 52, freqEnd: 22, glide: 0.7, seconds: 0.8, peak: 0.4, attack: 0.004, decay: 0.75 });
    } catch (e) { /* stay silent */ }
  }

  // Footstep / landing: short filtered thud.
  function step() {
    var c = ready(); if (!c) return;
    try {
      var t = c.currentTime;
      playNoise(c, t, { seconds: 0.07, filterType: 'lowpass', freq: 700, freqEnd: 240, peak: 0.075, attack: 0.003, decay: 0.07, q: 0.8 });
      playTone(c, t, { type: 'sine', freq: 92, freqEnd: 58, glide: 0.06, seconds: 0.07, peak: 0.05, attack: 0.002, decay: 0.06 });
    } catch (e) { /* stay silent */ }
  }

  // Trabuco: heavy wide-bore blunderbuss blast.
  function blunderbuss() {
    var c = ready(); if (!c) return;
    try {
      var t = c.currentTime;
      playNoise(c, t, { seconds: 0.04, filterType: 'bandpass', freq: 2400, peak: 0.35, attack: 0.002, decay: 0.04, q: 1.8 });
      playNoise(c, t + 0.02, { seconds: 0.38, filterType: 'lowpass', freq: 1400, freqEnd: 110, peak: 0.95, attack: 0.003, decay: 0.35, q: 0.8 });
      playTone(c, t + 0.02, { type: 'sawtooth', freq: 115, freqEnd: 28, glide: 0.25, seconds: 0.30, peak: 0.55, attack: 0.003, decay: 0.28 });
    } catch (e) { /* stay silent */ }
  }

  // Jingal wall gun: sharp supersonic crack + deep metallic ring.
  function jingal() {
    var c = ready(); if (!c) return;
    try {
      var t = c.currentTime;
      playNoise(c, t, { seconds: 0.45, filterType: 'lowpass', freq: 2200, freqEnd: 140, peak: 0.95, attack: 0.002, decay: 0.42, q: 1.1 });
      playTone(c, t, { type: 'square', freq: 210, freqEnd: 42, glide: 0.32, seconds: 0.35, peak: 0.50, attack: 0.002, decay: 0.32 });
      playTone(c, t + 0.01, { type: 'triangle', freq: 720, freqEnd: 340, glide: 0.18, seconds: 0.2, peak: 0.22, attack: 0.002, decay: 0.18 });
    } catch (e) { /* stay silent */ }
  }

  // Headshot critical ping.
  function headshot() {
    var c = ready(); if (!c) return;
    try {
      var t = c.currentTime;
      playTone(c, t, { type: 'triangle', freq: 1480, freqEnd: 1960, glide: 0.07, seconds: 0.11, peak: 0.32, attack: 0.002, decay: 0.1 });
      playTone(c, t + 0.04, { type: 'sine', freq: 2220, seconds: 0.12, peak: 0.22, attack: 0.002, decay: 0.11 });
    } catch (e) { /* stay silent */ }
  }

  // Saber parry metallic clash.
  function parry() {
    var c = ready(); if (!c) return;
    try {
      var t = c.currentTime;
      playTone(c, t, { type: 'triangle', freq: 1180, freqEnd: 740, glide: 0.18, seconds: 0.24, peak: 0.42, attack: 0.002, decay: 0.22 });
      playTone(c, t, { type: 'square', freq: 1620, freqEnd: 980, glide: 0.12, seconds: 0.14, peak: 0.22, attack: 0.001, decay: 0.13 });
      playNoise(c, t, { seconds: 0.08, filterType: 'highpass', freq: 2400, peak: 0.28, attack: 0.001, decay: 0.07 });
    } catch (e) { /* stay silent */ }
  }

  // Active reload snap.
  function activeReload() {
    var c = ready(); if (!c) return;
    try {
      var t = c.currentTime;
      playTone(c, t, { type: 'triangle', freq: 660, freqEnd: 990, glide: 0.09, seconds: 0.12, peak: 0.32, attack: 0.002, decay: 0.1 });
      playTone(c, t + 0.06, { type: 'sine', freq: 1320, seconds: 0.14, peak: 0.26, attack: 0.002, decay: 0.13 });
    } catch (e) { /* stay silent */ }
  }

  // Congreve rocket launch hiss.
  function rocketLaunch() {
    var c = ready(); if (!c) return;
    try {
      var t = c.currentTime;
      playNoise(c, t, { seconds: 0.65, filterType: 'bandpass', freq: 1200, freqEnd: 2800, peak: 0.36, attack: 0.04, decay: 0.58, q: 1.5 });
      playTone(c, t, { type: 'sawtooth', freq: 240, freqEnd: 520, glide: 0.45, seconds: 0.48, peak: 0.14, attack: 0.03, decay: 0.42 });
    } catch (e) { /* stay silent */ }
  }

  // Humen bronze fort/temple bell toll: metallic clapper strike + long inharmonic partials.
  function bellToll() {
    var c = ready(); if (!c) return;
    try {
      var t = c.currentTime;
      // Clapper strike transient
      playNoise(c, t, { seconds: 0.06, filterType: 'bandpass', freq: 1450, freqEnd: 620, peak: 0.30, attack: 0.002, decay: 0.055, q: 2.2 });
      // Resonant cast-bronze inharmonic partials (D3 hum, prime, minor-third tierce, quint, nominal, shimmer)
      var partials = [
        { freq: 146.83, peak: 0.28, decay: 3.8, detune: 0 },
        { freq: 146.83, peak: 0.16, decay: 3.5, detune: 9 },
        { freq: 293.66, peak: 0.22, decay: 3.0, detune: -4 },
        { freq: 349.23, peak: 0.15, decay: 2.3, detune: 6 },
        { freq: 440.00, peak: 0.11, decay: 1.8, detune: -7 },
        { freq: 587.33, peak: 0.09, decay: 1.4, detune: 5 },
        { freq: 880.00, peak: 0.045, decay: 0.85, detune: 11 },
      ];
      for (var i = 0; i < partials.length; i++) {
        var p = partials[i];
        playTone(c, t, {
          type: 'sine',
          freq: p.freq,
          detune: p.detune,
          seconds: p.decay,
          peak: p.peak,
          attack: 0.006,
          decay: p.decay,
        });
      }
    } catch (e) { /* stay silent */ }
  }

  // Victory: major triad arpeggio (C4 E4 G4 C5).
  function victory() {
    var c = ready(); if (!c) return;
    try {
      var t = c.currentTime;
      [261.63, 329.63, 392.0, 523.25].forEach(function (f, i) {
        playTone(c, t + i * 0.17, { type: 'triangle', freq: f, seconds: 0.34, peak: 0.3, attack: 0.01, decay: 0.33 });
      });
    } catch (e) { /* stay silent */ }
  }

  // Defeat: minor triad descent (A3 F3 D3).
  function defeat() {
    var c = ready(); if (!c) return;
    try {
      var t = c.currentTime;
      [220.0, 174.61, 146.83].forEach(function (f, i) {
        playTone(c, t + i * 0.32, { type: 'sawtooth', freq: f, seconds: 0.42, peak: 0.22, attack: 0.02, decay: 0.4 });
      });
    } catch (e) { /* stay silent */ }
  }

  // Ambient sea: looped filtered noise with a slow LFO on the gain.
  // Quiet (~ -20 dB under the master). Starts on first user gesture.
  function ambientSea() {
    var c = unlock();
    if (!c) return;
    if (seaStarted) return;
    try {
      seaStarted = true;
      var t = c.currentTime;
      var src = c.createBufferSource();
      src.buffer = noiseBuffer(c, 4);
      src.loop = true;
      var filter = c.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 480;
      filter.Q.value = 0.6;
      var seaGain = c.createGain();
      seaGain.gain.value = 0.045; // ~ -27 dB under master; audible but quiet
      var lfo = c.createOscillator();
      lfo.type = 'sine';
      lfo.frequency.value = 0.09; // slow swell, ~11 s period
      var lfoGain = c.createGain();
      lfoGain.gain.value = 0.025;
      lfo.connect(lfoGain);
      lfoGain.connect(seaGain.gain);
      src.connect(filter);
      filter.connect(seaGain);
      seaGain.connect(master);
      src.start(t);
      lfo.start(t);
    } catch (e) {
      seaStarted = false;
    }
  }

  return {
    unlock: unlock,
    music: music,
    stopMusic: stopMusic,
    setMusicVolume: setMusicVolume,
    setSfxVolume: setSfxVolume,
    duckMusic: duckMusic,
    toggleMusic: toggleMusic,
    isMuted: isMuted,
    setMuted: setMuted,
    shot: shot,
    blunderbuss: blunderbuss,
    jingal: jingal,
    headshot: headshot,
    parry: parry,
    activeReload: activeReload,
    rocketLaunch: rocketLaunch,
    bellToll: bellToll,
    enemyShot: enemyShot,
    swish: swish,
    reload: reload,
    heal: heal,
    hit: hit,
    waveHorn: waveHorn,
    victory: victory,
    defeat: defeat,
    ambientSea: ambientSea,
    cannon: cannon,
    explosion: explosion,
    step: step,
  };
})();

if (typeof module !== 'undefined') module.exports = { sfx: sfx };
