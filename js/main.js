(function () {
  const canvas = document.getElementById('game-canvas');

  const state = createGameState();
  // Debug globals only under ?debug=1 (headless smoke + verification).
  const DEBUG_MODE = window.location && /[?&]debug=1\b/.test(window.location.search);
  if (DEBUG_MODE) window.__state = state;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(
    75,
    window.innerWidth / window.innerHeight,
    0.1,
    1000
  );
  // Camera children (viewmodel) only render if the camera is in the scene graph.
  scene.add(camera);

  const renderer = new THREE.WebGLRenderer({ canvas: canvas });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const world = buildWorld(scene);

  // Effects and the rigid-body world are created before the player/enemies:
  // both modules need them, and the physics owns the shared player body.
  const effects = Effects.create(scene, camera);
  const physics = GamePhysics.create(scene, world, effects);
  Enemies.bindPhysics(physics);

  // Shared enemies array: passed to the player and filled by Enemies.
  const enemies = [];
  if (DEBUG_MODE) window.__enemies = enemies;

  function sfxCall(name, arg) {
    if (typeof sfx !== 'undefined' && sfx && typeof sfx[name] === 'function') {
      try { sfx[name](arg); } catch (e) { /* audio is non-critical */ }
    }
  }

  // Projectiles (physics) call with (enemy, damage, point, dir, kind);
  // the player's melee calls with (enemy, damage, weaponKey, dir, point).
  // Both end in Enemies.applyHit, which owns hp, flash, stagger and knockback.
  let lastShotgunHitSfxAt = 0;
  function handleEnemyHit(enemy, damage, third, fourth, fifth) {
    let dir;
    let point;
    let kind;
    if (typeof third === 'string') {
      kind = third === 'sable' ? 'sable' : 'musket';
      dir = fourth;
      point = fifth;
    } else {
      point = third;
      dir = fourth;
      kind = fifth || 'musket';
    }
    if (!Enemies.applyHit(enemy, damage, dir, point, kind)) return;
    // Allied fire kills on its own: no crosshair marker, no hit tick, no score.
    if (kind === 'ally') return;
    var isCrit = !!(enemy && enemy.userData && enemy.userData.lastHitCritical);
    var nowMs = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
    var isShotgun = kind === 'shotgun';
    if (!isShotgun || (nowMs - lastShotgunHitSfxAt) > 55) {
      lastShotgunHitSfxAt = nowMs;
      if (state.stats) state.stats.hits = (state.stats.hits || 0) + 1;
      if (kind !== 'cannon') sfxCall(isCrit ? 'headshot' : 'hit');
    } else if (isCrit) {
      sfxCall('headshot');
    }
    if (isCrit) {
      if (state.stats) state.stats.headshots = (state.stats.headshots || 0) + 1;
      HUD.showCallout('¡CRÍTICO!', 'crit');
    }
    HUD.flashHit(isCrit);
  }

  const allies = (typeof Allies !== 'undefined' && Allies)
    ? Allies.create({ world: world, physics: physics, effects: effects, sfxCall: sfxCall })
    : null;

  const player = createPlayer(camera, canvas, {
    state: state,
    enemies: enemies,
    physics: physics,
    effects: effects,
    world: world,
    onEnemyHit: handleEnemyHit,
    onHealComplete: function () {
      var bark = (typeof DIALOGUES !== 'undefined' && DIALOGUES && typeof DIALOGUES.bark === 'function')
        ? DIALOGUES.bark('chen', 'heal')
        : null;
      HUD.showRadio('Soldado Chen', bark || 'Venda firme. Sigo en pie.', 4);
    },
    onMedkitRestock: function () {
      HUD.showRadio('Puesto médico', 'Vendas y medicina herbal reabastecidas (×3).', 4);
    },
    onActiveReload: function (outcome) {
      if (outcome === 'perfect') HUD.showCallout('¡RECARGA PERFECTA!', 'reload');
      else if (outcome === 'jam') HUD.showCallout('¡ATASCO!', 'jam');
    },
    onLadderKnocked: function (lx) {
      var wallZ = (world && world.fort && world.fort.position) ? world.fort.position.z - 14 : 6;
      var knocked = (typeof Enemies.knockDownLadder === 'function')
        ? Enemies.knockDownLadder(enemies, lx, wallZ)
        : 0;
      HUD.showCallout('¡ESCALA DERRIBADA!', 'parry');
      HUD.pushKillfeed(knocked > 0 ? '🪜 Escala derribada (' + knocked + ' marines abatidos)' : '🪜 Escala de asalto derribada', 'special');
      checkMedals();
    },
    onGrenadeThrow: function () {
      HUD.showCallout('GRANADA HUOPAO', 'reload');
    },
    onCycleAllyOrder: function (focusX) {
      if (!allies || typeof allies.cycleOrder !== 'function') return null;
      var ord = allies.cycleOrder(focusX);
      state.allyOrder = ord.id;
      HUD.showCallout('ÓRDENES: ' + (ord.label || ord.id).toUpperCase(), 'parry');
      HUD.showRadio('Guarnición Qing', 'Orden recibida: ' + (ord.label || ord.id) + '.', 4);
      return ord;
    },
    canStart: function () { return missionStarted; },
  });

  // --- Mission flow & 5-Battle Campaign ----------------------------------
  let activeMission = (typeof CAMPAIGN !== 'undefined' && typeof CAMPAIGN.getMission === 'function')
    ? CAMPAIGN.getMission('humen-1841')
    : ((typeof CAMPAIGN !== 'undefined' && CAMPAIGN.mission) ? CAMPAIGN.mission : null);
  var progressData = (typeof Achievements !== 'undefined' && typeof Achievements.load === 'function')
    ? Achievements.load()
    : { medals: {}, completed: {}, bestScores: {} };
  const SCORE_CFG = (typeof SCORE !== 'undefined') ? SCORE : {
    rifleman: 100, marine: 175, officer: 400, artillery: 250,
    streakWindow: 6, streakStep: 0.25, streakMax: 3, signalKey: 'KeyG',
  };

  function activeWaves() {
    if (activeMission && Array.isArray(activeMission.waves) && activeMission.waves.length) {
      return activeMission.waves;
    }
    return WAVES;
  }

  function getDifficultyCfg() {
    var diffId = (userSettings && userSettings.difficulty) || state.difficulty || 'veteran';
    if (typeof DIFFICULTIES !== 'undefined' && DIFFICULTIES[diffId]) return DIFFICULTIES[diffId];
    return { id: 'veteran', label: 'Veterano', enemyHpMult: 1, enemyDmgMult: 1, fortDmgMult: 1, scoreMult: 1, aiRateMult: 1 };
  }

  function checkMedals() {
    if (typeof Achievements === 'undefined' || typeof Achievements.evaluateState !== 'function') return;
    var newly = Achievements.evaluateState(progressData, state);
    if (!newly || !newly.length) return;
    Achievements.save(progressData);
    for (var i = 0; i < newly.length; i++) {
      HUD.showMedalToast(newly[i]);
      HUD.pushKillfeed((newly[i].icon || '★') + ' Medalla: ' + newly[i].title, 'crit');
    }
    sfxCall('medalChime');
  }

  function maybeSpawnCommander(waveNum) {
    if (!allies || typeof allies.spawnCommander !== 'function') return;
    var cmdWave = (activeMission && activeMission.commanderWave) || 5;
    if (waveNum < cmdWave || (typeof allies.getCommander === 'function' && allies.getCommander())) return;
    var cmdName = (activeMission && activeMission.commanderName) || 'Almirante Guan Tianpei';
    allies.spawnCommander(cmdName);
    HUD.showRadio(cmdName, '¡Firme la batería! Mientras siga en pie esta muralla, el Imperio resiste.', 7);
    HUD.pushKillfeed('★ ' + cmdName + ' se une en el parapeto', 'crit');
    if (activeMission && activeMission.id === 'humen-1841') triggerBeat('guan');
  }

  let missionStarted = false;
  let streak = 1;
  let streakTimer = 0;
  let signalsUsed = {};
  let beatIndex = 0;
  let pendingBeats = [];
  let navalWarningShown = false;

  function setWorldVisible(v) {
    if (world.group) world.group.visible = v;
    for (var i = 0; i < enemies.length; i++) {
      if (enemies[i]) enemies[i].visible = v;
    }
    if (player.viewmodel) player.viewmodel.visible = v;
  }

  function exitPointerLockSafe() {
    try {
      if (document.pointerLockElement && document.exitPointerLock) document.exitPointerLock();
    } catch (e) { /* headless / unsupported */ }
  }
  function hidePauseOverlay() {
    const overlay = document.getElementById('pause-overlay');
    if (overlay) overlay.style.display = 'none';
  }
  function requestPointerLock() {
    try {
      const p = canvas.requestPointerLock();
      if (p && typeof p.catch === 'function') p.catch(function () { /* headless / cooldown */ });
    } catch (e) { /* pointer lock unavailable (e.g. headless) */ }
  }

  // --- Historical beats and radio ---------------------------------------
  let firedBeats = {};
  const seenCinematics = {};
  // Phase checkpoint: a defeat resumes from the start of the current wave.
  function checkpointStorage() {
    try { return (typeof window !== 'undefined') ? window.localStorage : null; } catch (error) { return null; }
  }
  function saveCheckpoint() {
    if (typeof CheckpointLogic === 'undefined') return;
    if (activeMission && activeMission.id !== 'humen-1841') return;
    CheckpointLogic.save(checkpointStorage(), {
      wave: state.wave,
      hp: state.playerHp,
      fort: state.fortIntegrity,
      score: state.score || 0,
    });
  }
  function clearCheckpoint() {
    if (typeof CheckpointLogic === 'undefined') return;
    CheckpointLogic.clear(checkpointStorage());
  }
  function restoreCheckpoint() {
    if (typeof CheckpointLogic === 'undefined') return false;
    if (activeMission && activeMission.id !== 'humen-1841') return false;
    var checkpoint = CheckpointLogic.load(checkpointStorage());
    if (!checkpoint) return false;
    state.wave = checkpoint.wave;
    state.playerHp = checkpoint.hp;
    state.fortIntegrity = checkpoint.fort;
    state.score = checkpoint.score;
    return true;
  }

  function triggerBeat(id) {
    if (!activeMission || !activeMission.beats) return;
    if (firedBeats[id]) return;
    firedBeats[id] = true;
    for (var i = 0; i < activeMission.beats.length; i++) {
      var beat = activeMission.beats[i];
      if (beat.id !== id) continue;
      HUD.showBeat(beat, 11);
      if (typeof Cinematics === 'undefined' || !Cinematics.isActive()) {
        narrate(beat.text, 'beat-' + id, { queue: true });
      }
      var radio = radioFor(id);
      if (radio) HUD.showRadio(radio.speaker, radio.text, 7);
      return;
    }
  }

  function radioFor(id) {
    if (!activeMission || !activeMission.radio) return null;
    for (var i = 0; i < activeMission.radio.length; i++) {
      if (activeMission.radio[i].id === id) return activeMission.radio[i];
    }
    return null;
  }

  function playRadio(id) {
    var radio = radioFor(id);
    if (radio) {
      HUD.showRadio(radio.speaker, radio.text, 7);
      if (id === 'lowFort' && (typeof Cinematics === 'undefined' || !Cinematics.isActive())) {
        narrate(radio.text, 'radio-lowfort', { queue: true });
      }
    }
  }

  // --- Scoring -----------------------------------------------------------
  function addScore(points, label) {
    var base = points || 100;
    var diffMult = getDifficultyCfg().scoreMult || 1;
    var gained = Math.round(base * streak * diffMult);
    state.score = (state.score || 0) + gained;
    return gained;
  }

  function bumpStreak() {
    streak = Math.min(SCORE_CFG.streakMax || 3, streak + (SCORE_CFG.streakStep || 0.25));
    streakTimer = SCORE_CFG.streakWindow || 6;
    HUD.setStreak(streak);
  }

  function decayStreak(dt) {
    if (streakTimer > 0) {
      streakTimer -= dt;
      if (streakTimer <= 0 && streak > 1) {
        streak = 1;
        HUD.setStreak(streak);
      }
    }
  }

  // --- Signals (call for support) ---------------------------------------
  function availableSignal() {
    if (!activeMission || !activeMission.signals) return null;
    var best = null;
    for (var i = 0; i < activeMission.signals.length; i++) {
      var sig = activeMission.signals[i];
      if (signalsUsed[sig.id]) continue;
      if ((state.score || 0) >= sig.cost && !best) best = sig;
    }
    return best;
  }

  function refreshSignalPrompt() {
    var sig = availableSignal();
    if (!sig) {
      HUD.showSignal(null);
      return;
    }
    HUD.showSignal(
      '<b>' + (SCORE_CFG.signalKey === 'KeyG' ? 'G' : SCORE_CFG.signalKey) + '</b> — ' +
      sig.label + ' <span style="opacity:.7">(' + sig.cost + ' pts)</span>'
    );
  }

  function useSignal() {
    var sig = availableSignal();
    if (!sig || state.phase !== 'playing') return false;
    signalsUsed[sig.id] = true;
    state.score = Math.max(0, (state.score || 0) - sig.cost);
    HUD.showRadio('Cuartel general', sig.text, 7);
    sfxCall('unlock');
    if (sig.id === 'reparar') {
      state.fortIntegrity = Math.min(100, state.fortIntegrity + 25);
    } else if (sig.id === 'municion') {
      if (player.refillAmmo) player.refillAmmo();
    } else if (sig.id === 'fuego') {
      // Southern reserve battery salvo: 3 real cannonballs targeting the beach assault.
      var origins = [
        { x: -10, y: 5.5, z: 32 },
        { x: 0, y: 5.5, z: 32 },
        { x: 10, y: 5.5, z: 32 },
      ];
      var fallbacks = [
        { x: -12, y: 0.3, z: -24 },
        { x: 0, y: 0.3, z: -28 },
        { x: 12, y: 0.3, z: -24 },
      ];
      for (var si = 0; si < origins.length; si++) {
        var targetPos = fallbacks[si];
        var candidate = enemies[si];
        if (candidate && candidate.position && !(candidate.userData && candidate.userData.dead)) {
          targetPos = { x: candidate.position.x, y: 0.4, z: candidate.position.z };
        }
        physics.fireCannon({
          from: origins[si],
          target: targetPos,
          owner: 'player',
          damage: 165,
          blastRadius: 8,
          speed: 62,
        });
      }
      if (effects) effects.addShake(0.45);
      sfxCall('cannon');
    }
    refreshSignalPrompt();
    return true;
  }

  // --- Cinematics --------------------------------------------------------
  function setViewmodelVisible(v) {
    if (player && player.viewmodel) player.viewmodel.visible = v;
  }

  function playCinematic(id, opts) {
    opts = opts || {};
    setWorldVisible(false);
    setViewmodelVisible(false);
    HUD.hide();
    hidePauseOverlay();
    exitPointerLockSafe();
    var ok = Cinematics.start(id, {
      scene: scene,
      camera: camera,
      effects: effects,
      waitForInput: !!opts.waitForInput,
      continueText: opts.continueText,
      onShot: function (shot) {
        if (shot && shot.audio) sfxCall(shot.audio);
        var spoken = (shot && shot.narration)
          || (shot && shot.subtitle && shot.subtitle.text)
          || (shot && shot.caption && shot.caption.text);
        if (spoken || (shot && shot.voiceKey)) narrate(spoken, shot ? shot.voiceKey : null);
      },
      onCue: function (cue) {
        if (cue && cue.audio) sfxCall(cue.audio);
      },
      onEnd: function () {
        try { if (typeof Voice !== 'undefined' && Voice && typeof Voice.stop === 'function') Voice.stop(); } catch (e) { }
        setWorldVisible(true);
        setViewmodelVisible(true);
        if (opts.onEnd) opts.onEnd();
      },
    });
    if (!ok) {
      setWorldVisible(true);
      setViewmodelVisible(true);
      if (opts.onEnd) opts.onEnd();
    }
    return ok;
  }

  function initialMissionFromUrl() {
    try {
      var params = new URLSearchParams(window.location.search || '');
      var q = params.get('batalla') || params.get('mission') || (window.location.hash || '').replace(/^#/, '');
      if (q && typeof CAMPAIGN !== 'undefined' && Array.isArray(CAMPAIGN.missions)) {
        var norm = q.toLowerCase().trim();
        for (var i = 0; i < CAMPAIGN.missions.length; i++) {
          var mid = CAMPAIGN.missions[i].id;
          if (mid === norm || mid.indexOf(norm) === 0) return mid;
        }
      }
    } catch (e) { /* ignore malformed URL */ }
    return 'humen-1841';
  }

  function syncMissionUrl(missionId) {
    try {
      if (!window.history || typeof window.history.replaceState !== 'function') return;
      if (window.location.protocol !== 'http:' && window.location.protocol !== 'https:') return;
      var url = new URL(window.location.href);
      if (missionId && missionId !== 'humen-1841') url.searchParams.set('batalla', missionId);
      else url.searchParams.delete('batalla');
      window.history.replaceState(null, '', url.pathname + url.search);
    } catch (e) { /* ignore history restrictions */ }
  }

  function selectMission(missionId) {
    if (typeof CAMPAIGN !== 'undefined' && typeof CAMPAIGN.getMission === 'function') {
      activeMission = CAMPAIGN.getMission(missionId);
    }
    var waves = activeWaves();
    state.missionId = activeMission ? activeMission.id : 'humen-1841';
    state.missionTitle = activeMission ? (activeMission.shortTitle || activeMission.title) : 'Humen, 1841';
    state.missionWaves = waves;
    state.totalWaves = waves.length;
    syncMissionUrl(state.missionId);
    if (world && typeof world.applyMissionTheme === 'function') {
      world.applyMissionTheme((activeMission && activeMission.theme) || 'humen');
    }
    if (typeof Screens !== 'undefined' && typeof Screens.renderCampaignSelector === 'function' && typeof CAMPAIGN !== 'undefined') {
      Screens.renderCampaignSelector(CAMPAIGN.missions, state.missionId, progressData, selectMission);
    }
    var cineReel = document.querySelector('.cine-reel');
    if (cineReel) cineReel.style.display = (activeMission && activeMission.hasCinematic) ? '' : 'none';
  }

  function clearActiveEnemies() {
    for (var i = enemies.length - 1; i >= 0; i--) {
      var en = enemies[i];
      if (en && en.userData && en.userData.body && physics) physics.removeBody(en.userData.body);
      if (en && en.parent) en.parent.remove(en);
    }
    enemies.length = 0;
  }

  function resetBattleFieldForMission(missionId) {
    clearActiveEnemies();
    if (allies && typeof allies.removeCommander === 'function') allies.removeCommander();
    if (allies && typeof allies.setOrder === 'function') allies.setOrder('free', 0);
    if (effects && typeof effects.clearCraters === 'function') effects.clearCraters();
    if (world && Array.isArray(world.ladders)) {
      for (var li = 0; li < world.ladders.length; li++) {
        world.ladders[li].visible = false;
        if (world.ladders[li].userData) world.ladders[li].userData.knockedUntil = 0;
      }
    }
    state.phase = 'menu';
    lastPhase = 'menu';
    state.wave = 1;
    state.playerHp = PLAYER_HP;
    state.fortIntegrity = FORT_INTEGRITY;
    state.score = 0;
    state.time = 0;
    state.reloadingUntil = 0;
    state.healingUntil = 0;
    state.medkits = (typeof MEDKIT !== 'undefined' && MEDKIT.initialCharges) ? MEDKIT.initialCharges : 2;
    state.grenades = (typeof GRENADE !== 'undefined' && GRENADE.initialCharges) ? GRENADE.initialCharges : 2;
    state.grenadeRechargeKills = 0;
    state.grenadeCooldownUntil = 0;
    state.allyOrder = 'free';
    state.stats = {
      shots: 0, hits: 0, kills: 0, headshots: 0, parries: 0,
      cannonsFired: 0, jingalsFired: 0, bestStreak: 1,
      laddersKnocked: 0, barrelsDetonated: 0, grenadeKills: 0, shipsDamaged: 0, officersKilled: 0,
    };
    streak = 1;
    streakTimer = 0;
    signalsUsed = {};
    firedBeats = {};
    hornWave = 0;
    navalWarningShown = false;
    missionStarted = false;
    if (player && player.body) {
      player.body.position.set(0, 0.9, 24);
      player.body.velocity.set(0, 0, 0);
    }
    if (player && typeof player.refillAmmo === 'function') player.refillAmmo();
    selectMission(missionId || (activeMission && activeMission.id) || 'humen-1841');
    if (typeof HUD !== 'undefined' && typeof HUD.resetCache === 'function') HUD.resetCache();
  }

  function beginMission() {
    missionStarted = true;
    var waves = activeWaves();
    state.missionWaves = waves;
    state.totalWaves = waves.length;
    state.difficulty = getDifficultyCfg().id;
    HUD.show();
    setPhase(state, 'playing');
    requestPointerLock();
    var resumed = restoreCheckpoint();
    if (state.wave > waves.length) state.wave = 1;
    if (!enemies.length) Enemies.spawnWave(scene, waves[state.wave - 1], enemies, state.wave, getDifficultyCfg());
    if (world && typeof world.setAtmosphereForWave === 'function') world.setAtmosphereForWave(state.wave);
    maybeSpawnCommander(state.wave);
    saveCheckpoint();
    refreshSignalPrompt();
    playWaveHorn();
    var wDef = waves[state.wave - 1];
    var toastMsg = (activeMission && activeMission.id !== 'humen-1841')
      ? ((activeMission.shortTitle || activeMission.title) + ' — ' + (wDef.phase || ('Fase ' + state.wave)))
      : waveToastText(state.wave);
    Screens.showIntroToast(toastMsg);
    if (!activeMission || activeMission.id === 'humen-1841') narrateWave(state.wave);
    if (state.wave === 1) {
      if (activeMission && activeMission.beats && activeMission.beats.length) {
        triggerBeat(activeMission.beats[0].id);
      } else {
        triggerBeat('landing');
      }
      playRadio('start');
    } else if (resumed) {
      HUD.showRadio('Punto de control', 'Fase ' + state.wave + ' de ' + waves.length + ' · ' + (wDef.phase || ''), 4);
    }
  }

  // Wave horn + war drums: exactly once per wave.
  let hornWave = 0;
  function playWaveHorn() {
    if (state.wave === hornWave) return;
    hornWave = state.wave;
    sfxCall('waveHorn');
    sfxCall('warDrum');
  }

  // Dialogues helper: wave toasts come from js/dialogues.js when present,
  // otherwise fall back to the default text baked in index.html.
  function waveToastText(w) {
    try {
      if (typeof DIALOGUES !== 'undefined' && DIALOGUES && typeof DIALOGUES.waveToast === 'function') {
        return DIALOGUES.waveToast(w);
      }
    } catch (e) { }
    return undefined;
  }

  // Narrator voice (js/voice.js + js/dialogues.js narrator): Maestro Xu.
  // Plays bundled neural Spanish MP3 tracks with Web Speech API fallback.
  function narrate(text, clipKey, extraOpts) {
    if (!text && !clipKey) return;
    try {
      if (typeof Voice !== 'undefined' && Voice) {
        var opts = Object.assign(
          {},
          (typeof DIALOGUES !== 'undefined' && DIALOGUES && DIALOGUES.narrator && DIALOGUES.narrator.tts)
            ? { narratorTts: DIALOGUES.narrator.tts }
            : {},
          extraOpts || {}
        );
        if (clipKey && typeof Voice.playClip === 'function') {
          Voice.playClip(clipKey, text, opts);
        } else {
          Voice.speak(text, opts);
        }
      }
    } catch (e) { }
  }
  function narrateWave(w) {
    try {
      if (typeof DIALOGUES !== 'undefined' && DIALOGUES && typeof DIALOGUES.narrateWave === 'function') {
        narrate(DIALOGUES.narrateWave(w), 'wave-' + w);
      }
    } catch (e) { }
  }
  function narrateBriefing() {
    try {
      if (typeof DIALOGUES !== 'undefined' && DIALOGUES && DIALOGUES.narrator && DIALOGUES.narrator.lines) {
        narrate(DIALOGUES.narrator.lines.briefing, 'briefing');
      }
    } catch (e) { }
  }
  function narrateEnd(moment) {
    try {
      if (typeof DIALOGUES !== 'undefined' && DIALOGUES && typeof DIALOGUES.narrateEnd === 'function') {
        var endKey = moment === 'victory'
          ? 'end-victory'
          : (moment === 'soldier' ? 'end-soldier' : (moment === 'fort' ? 'end-fort' : null));
        narrate(DIALOGUES.narrateEnd(moment), endKey);
      }
    } catch (e) { }
  }

  function unlockVoiceGesture() {
    try { if (typeof Voice !== 'undefined' && Voice && typeof Voice.unlock === 'function') Voice.unlock(); } catch (e) { }
  }

  const btnPlay = document.getElementById('btn-play');
  if (btnPlay) {
    btnPlay.addEventListener('click', function () {
      sfxCall('unlock'); // AudioContext must be created/resumed inside this gesture
      unlockVoiceGesture();
      sfxCall('ambientSea');
      sfxCall('music'); // "Al otro lado del río" — assets/audio/al_otro_lado_del_rio.mp3
      Screens.hideMenu();
      hidePauseOverlay();
      if (activeMission) {
        Screens.showBriefing(activeMission);
        if (activeMission.id === 'humen-1841') narrateBriefing();
      } else {
        beginMission();
      }
    });
  }

  const btnCodex = document.getElementById('btn-codex');
  if (btnCodex) {
    btnCodex.addEventListener('click', function () {
      if (typeof Screens !== 'undefined' && typeof Screens.openCodexDialog === 'function' && typeof CAMPAIGN !== 'undefined') {
        var medalsList = (typeof Achievements !== 'undefined' && Achievements.MEDALS) ? Achievements.MEDALS : [];
        Screens.openCodexDialog(CAMPAIGN.codex || [], medalsList, progressData, 'codex');
      }
    });
  }

  const btnDeploy = document.getElementById('btn-deploy');
  if (btnDeploy) {
    btnDeploy.addEventListener('click', function () {
      sfxCall('unlock');
      unlockVoiceGesture();
      Screens.hideBriefing();
      if (activeMission && activeMission.hasCinematic) {
        // The historical prologue for Humen, then the wall.
        playCinematic('humen-1839', {
          waitForInput: true,
          continueText: 'Pulsa para tomar la muralla',
          onEnd: function () {
            beginMission();
          },
        });
      } else {
        beginMission();
      }
    });
  }

  const btnBack = document.getElementById('btn-back');
  if (btnBack) {
    btnBack.addEventListener('click', function () {
      try { if (typeof Voice !== 'undefined' && Voice && typeof Voice.stop === 'function') Voice.stop(); } catch (e) { }
      Screens.hideBriefing();
      Screens.showMenu();
    });
  }

  const cineReelButtons = document.querySelectorAll('.cine-reel-btn[data-cine]');
  for (var cr = 0; cr < cineReelButtons.length; cr++) {
    (function (btn) {
      btn.addEventListener('click', function (ev) {
        if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
        var cineId = btn.getAttribute('data-cine');
        if (!cineId) return;
        sfxCall('unlock');
        unlockVoiceGesture();
        Screens.hideBriefing();
        playCinematic(cineId, {
          waitForInput: true,
          continueText: 'Pulsa para volver al informe',
          onEnd: function () {
            if (activeMission) Screens.showBriefing(activeMission);
            else Screens.showMenu();
          },
        });
      });
    })(cineReelButtons[cr]);
  }

  const btnMusic = document.getElementById('btn-music');
  function syncMusicButton() {
    if (!btnMusic) return;
    var muted = false;
    try { if (typeof sfx !== 'undefined' && sfx && typeof sfx.isMuted === 'function') muted = sfx.isMuted(); } catch (e) { }
    btnMusic.textContent = muted ? '♪ Música: Silenciada (M)' : '♪ Música: Al otro lado del río (M)';
    btnMusic.setAttribute('aria-pressed', muted ? 'true' : 'false');
    btnMusic.style.opacity = muted ? '0.65' : '1';
  }
  if (btnMusic) {
    btnMusic.addEventListener('click', function (ev) {
      if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
      sfxCall('unlock');
      sfxCall('toggleMusic');
      syncMusicButton();
    });
  }

  const btnVoice = document.getElementById('btn-voice');
  function syncVoiceButton() {
    if (!btnVoice) return;
    var off = false;
    try { if (typeof Voice !== 'undefined' && Voice && typeof Voice.isEnabled === 'function') off = !Voice.isEnabled(); } catch (e) { }
    btnVoice.textContent = off ? '🎙️ Voz: Silenciada (V)' : '🎙️ Voz: Maestro Xu (V)';
    btnVoice.setAttribute('aria-pressed', off ? 'false' : 'true');
    btnVoice.style.opacity = off ? '0.65' : '1';
  }
  if (btnVoice) {
    btnVoice.addEventListener('click', function (ev) {
      if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
      try { if (typeof Voice !== 'undefined' && Voice && typeof Voice.toggle === 'function') Voice.toggle(); } catch (e) { }
      syncVoiceButton();
    });
  }

  window.addEventListener('keydown', function (e) {
    if (e.code === 'KeyM') { sfxCall('unlock'); sfxCall('toggleMusic'); syncMusicButton(); }
    if (e.code === 'KeyV') { try { if (typeof Voice !== 'undefined' && Voice && typeof Voice.toggle === 'function') Voice.toggle(); } catch (err) { } syncVoiceButton(); }
    if (e.code === (SCORE_CFG.signalKey || 'KeyG') && state.phase === 'playing') {
      if (useSignal()) e.preventDefault();
    }
  });
  try { state.missionTitle = 'Humen, 1841'; } catch (e) { }
  syncMusicButton();
  syncVoiceButton();

  // --- Persistent settings & personal best record -------------------------
  var userSettings = (typeof Settings !== 'undefined' && Settings.load)
    ? Settings.load()
    : { sensitivity: 1.0, fov: 75, musicVolume: 0.32, sfxVolume: 0.5, voiceEnabled: true, quality: 'high', difficulty: 'veteran' };

  function selectDifficulty(diffId) {
    userSettings.difficulty = diffId;
    state.difficulty = diffId;
    if (typeof Settings !== 'undefined' && Settings.save) {
      userSettings = Settings.save(userSettings);
    }
    if (typeof Screens !== 'undefined' && typeof Screens.renderDifficultyPicker === 'function') {
      Screens.renderDifficultyPicker(userSettings.difficulty, selectDifficulty);
    }
  }

  function applyUserSettings(cfg) {
    if (!cfg) return;
    userSettings = cfg;
    state.difficulty = cfg.difficulty || 'veteran';
    if (player && typeof player.applySettings === 'function') player.applySettings(cfg);
    if (typeof sfx !== 'undefined' && sfx) {
      if (typeof sfx.setMusicVolume === 'function') sfx.setMusicVolume(cfg.musicVolume);
      if (typeof sfx.setSfxVolume === 'function') sfx.setSfxVolume(cfg.sfxVolume);
    }
    if (typeof Voice !== 'undefined' && Voice && typeof Voice.setEnabled === 'function') {
      Voice.setEnabled(cfg.voiceEnabled);
      syncVoiceButton();
    }
    if (effects && typeof effects.setQuality === 'function') effects.setQuality(cfg.quality);
    if (renderer) {
      var pr = cfg.quality === 'low' ? 1 : (cfg.quality === 'medium' ? Math.min(window.devicePixelRatio || 1, 1.5) : Math.min(window.devicePixelRatio || 1, 2));
      renderer.setPixelRatio(pr);
      renderer.shadowMap.enabled = cfg.quality !== 'low';
    }
    if (typeof Screens !== 'undefined' && typeof Screens.renderDifficultyPicker === 'function') {
      Screens.renderDifficultyPicker(userSettings.difficulty || 'veteran', selectDifficulty);
    }
  }
  applyUserSettings(userSettings);
  selectMission(initialMissionFromUrl());

  var bestRecordScore = (typeof Records !== 'undefined' && Records.load) ? Records.load() : 0;
  if (typeof Screens !== 'undefined' && typeof Screens.setBestRecord === 'function') {
    Screens.setBestRecord(bestRecordScore);
  }

  var settingsModal = document.getElementById('settings-modal');
  var setSensEl = document.getElementById('set-sensitivity');
  var setFovEl = document.getElementById('set-fov');
  var setMusicEl = document.getElementById('set-music');
  var setSfxEl = document.getElementById('set-sfx');
  var setVoiceEl = document.getElementById('set-voice');
  var setQualEl = document.getElementById('set-quality');
  var valSensEl = document.getElementById('val-sensitivity');
  var valFovEl = document.getElementById('val-fov');
  var valMusicEl = document.getElementById('val-music');
  var valSfxEl = document.getElementById('val-sfx');

  function syncSettingsUI(cfg) {
    if (setSensEl) setSensEl.value = String(cfg.sensitivity);
    if (valSensEl) valSensEl.textContent = Number(cfg.sensitivity).toFixed(1) + '×';
    if (setFovEl) setFovEl.value = String(cfg.fov);
    if (valFovEl) valFovEl.textContent = String(cfg.fov) + '°';
    if (setMusicEl) setMusicEl.value = String(Math.round(cfg.musicVolume * 100));
    if (valMusicEl) valMusicEl.textContent = Math.round(cfg.musicVolume * 100) + '%';
    if (setSfxEl) setSfxEl.value = String(Math.round(cfg.sfxVolume * 100));
    if (valSfxEl) valSfxEl.textContent = Math.round(cfg.sfxVolume * 100) + '%';
    if (setVoiceEl) setVoiceEl.checked = !!cfg.voiceEnabled;
    if (setQualEl) setQualEl.value = cfg.quality || 'high';
  }
  function readSettingsUI() {
    var raw = {
      sensitivity: setSensEl ? Number(setSensEl.value) : 1.0,
      fov: setFovEl ? Number(setFovEl.value) : 75,
      musicVolume: setMusicEl ? Number(setMusicEl.value) / 100 : 0.32,
      sfxVolume: setSfxEl ? Number(setSfxEl.value) / 100 : 0.5,
      voiceEnabled: setVoiceEl ? !!setVoiceEl.checked : true,
      quality: setQualEl ? setQualEl.value : 'high',
      difficulty: (userSettings && userSettings.difficulty) || 'veteran',
    };
    return (typeof Settings !== 'undefined' && Settings.save) ? Settings.save(raw) : raw;
  }
  function openSettingsModal(ev) {
    if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
    syncSettingsUI(userSettings);
    if (settingsModal) settingsModal.classList.remove('hidden');
  }
  function closeSettingsModal(ev) {
    if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
    var saved = readSettingsUI();
    applyUserSettings(saved);
    if (settingsModal) settingsModal.classList.add('hidden');
  }
  var btnSettingsMenu = document.getElementById('btn-settings-menu');
  var btnSettingsPause = document.getElementById('btn-settings-pause');
  var btnSettingsClose = document.getElementById('btn-settings-close');
  if (btnSettingsMenu) btnSettingsMenu.addEventListener('click', openSettingsModal);
  if (btnSettingsPause) btnSettingsPause.addEventListener('click', openSettingsModal);
  if (btnSettingsClose) btnSettingsClose.addEventListener('click', closeSettingsModal);
  if (settingsModal) {
    settingsModal.addEventListener('click', function (ev) { ev.stopPropagation(); });
    [setSensEl, setFovEl, setMusicEl, setSfxEl, setVoiceEl, setQualEl].forEach(function (el) {
      if (!el) return;
      el.addEventListener('input', function () {
        var next = readSettingsUI();
        syncSettingsUI(next);
        applyUserSettings(next);
      });
      el.addEventListener('change', function () {
        var next = readSettingsUI();
        syncSettingsUI(next);
        applyUserSettings(next);
      });
    });
  }

  // Handle clicks and keys during cinematics: advance shots, confirm at end, or Esc to skip.
  function handleCinematicKey(ev) {
    if (typeof Cinematics === 'undefined' || !Cinematics.isActive()) return;
    if (ev && (ev.code === 'KeyM' || ev.code === 'KeyV')) return;
    if (ev && typeof ev.stopPropagation === 'function') ev.stopPropagation();
    if (ev && ev.code === 'Escape') {
      ev.preventDefault();
      if (Cinematics.skip()) {
        setWorldVisible(true);
        setViewmodelVisible(true);
      }
      return;
    }
    if (ev && (ev.code === 'Space' || ev.code === 'Enter')) {
      ev.preventDefault();
      if (Cinematics.advanceOrConfirm() && !Cinematics.isActive()) {
        setWorldVisible(true);
        setViewmodelVisible(true);
      }
      return;
    }
    if (Cinematics.confirm()) {
      setWorldVisible(true);
      setViewmodelVisible(true);
    }
  }
  window.addEventListener('keydown', handleCinematicKey, true);
  // While a cinematic owns the screen, clicks advance/confirm or trigger the
  // explicit Skip / Next buttons without reaching the canvas (pointer lock).
  window.addEventListener('click', function (ev) {
    if (typeof Cinematics === 'undefined' || !Cinematics.isActive()) return;
    ev.stopPropagation();
    var target = ev.target;
    var isSkipBtn = target && (target.id === 'btn-cine-skip' || (target.closest && target.closest('#btn-cine-skip')));
    if (isSkipBtn) {
      if (Cinematics.skip()) {
        setWorldVisible(true);
        setViewmodelVisible(true);
      }
      return;
    }
    if (Cinematics.advanceOrConfirm() && !Cinematics.isActive()) {
      setWorldVisible(true);
      setViewmodelVisible(true);
    }
  }, true);


  // Preload Blender 3D cinematic sets + rigged British/Qing/Commander GLBs in background.
  if (typeof Scenes !== 'undefined' && typeof Scenes.preloadModels === 'function') {
    Scenes.preloadModels();
  }
  Models.loadBritishSoldierModel('assets/models/soldado-britanico-1841-rigged.glb', function () {
    Enemies.refreshSoldierVisuals(enemies);
  });
  if (typeof Models.loadQingSoldierModels === 'function') {
    Models.loadQingSoldierModels(
      'assets/models/qing-soldier-rigged.glb',
      'assets/models/guan-tianpei-rigged.glb',
      function () {
        if (allies && typeof allies.refreshVisuals === 'function') allies.refreshVisuals();
      }
    );
  }
  if (typeof Models.loadHeroModels === 'function') {
    Models.loadHeroModels(
      'assets/models/trabuco-qing.glb',
      'assets/models/cannon-bronze-humen.glb',
      function () {
        if (world && Array.isArray(world.cannons) && typeof Models.upgradeCannonVisual === 'function') {
          for (var ci = 0; ci < world.cannons.length; ci++) Models.upgradeCannonVisual(world.cannons[ci]);
        }
        if (player && typeof player.setTrabucoModel === 'function' && typeof Models.makeTrabuco === 'function') {
          var trabucoMesh = Models.makeTrabuco();
          if (trabucoMesh && trabucoMesh.userData && trabucoMesh.userData.glb) {
            player.setTrabucoModel(trabucoMesh);
          }
        }
      }
    );
  }

  function showDamageArcFrom(sourcePos) {
    if (!sourcePos || !player || !player.body) return;
    var pb = player.body.position;
    var dx = sourcePos.x - pb.x;
    var dz = sourcePos.z - pb.z;
    if (Math.hypot(dx, dz) < 0.05) return;
    var yaw = player.camera ? player.camera.rotation.y : 0;
    var fx = -Math.sin(yaw);
    var fz = -Math.cos(yaw);
    var rx = Math.cos(yaw);
    var rz = -Math.sin(yaw);
    var fwdDot = fx * dx + fz * dz;
    var rightDot = rx * dx + rz * dz;
    HUD.showDamageDirection(Math.atan2(rightDot, fwdDot));
  }

  // Both damage-to-fort channels end in this one path.
  const fortDamaged = function (dmg) {
    var scaled = Math.max(1, Math.round((dmg || 0) * (getDifficultyCfg().fortDmgMult || 1)));
    applyWaveDamage(state, scaled);
    if (state.fortIntegrity <= 50 && state.fortIntegrity > 0) playRadio('lowFort');
  };
  const playerDamaged = function (dmg) {
    applyPlayerDamage(state, dmg);
  };

  const enemyCallbacks = {
    effects: effects,
    onEnemyDamagePlayer: function (dmg, attacker) {
      var def = (player && typeof player.resolveIncomingMelee === 'function')
        ? player.resolveIncomingMelee(dmg)
        : { damage: dmg, parried: false, blocked: false };
      if (attacker) {
        var apos = attacker.userData && attacker.userData.body ? attacker.userData.body.position : attacker.position;
        showDamageArcFrom(apos);
      }
      if (def.parried) {
        if (attacker && typeof Enemies.staggerEnemy === 'function') {
          Enemies.staggerEnemy(attacker, 1.6, player.body.position);
        }
        HUD.showCallout('¡DESVÍO!', 'parry');
        checkMedals();
        return;
      }
      playerDamaged(def.damage);
      HUD.flashDamage();
      if (effects) effects.addShake(def.blocked ? 0.08 : 0.18);
      if (!def.blocked) sfxCall('hit');
    },
    onEnemyDamageFort: fortDamaged,
    onEnemyReachWall: function (enemy) {
      const dmg = (enemy && enemy.userData && enemy.userData.damage) || 10;
      fortDamaged(dmg);
    },
    onEnemyKilled: function (enemy) {
      const u = (enemy && enemy.userData) || {};
      const friendly = u.lastHitKind === 'ally';
      const label = u.kind === 'artillery' ? 'Artillería británica' : (u.label || 'Soldado británico');
      if (!friendly) {
        const base = u.kind === 'artillery' ? (SCORE_CFG.artillery || 250) : (u.score || SCORE_CFG.rifleman || 100);
        const gained = addScore(base);
        bumpStreak();
        if (state.stats) {
          state.stats.kills = (state.stats.kills || 0) + 1;
          state.stats.bestStreak = Math.max(state.stats.bestStreak || 1, streak);
          if (u.archetype === 'officer') state.stats.officersKilled = (state.stats.officersKilled || 0) + 1;
          if (u.lastHitKind === 'grenade') state.stats.grenadeKills = (state.stats.grenadeKills || 0) + 1;
        }
        if (player && typeof player.notifyGrenadeKill === 'function') player.notifyGrenadeKill();
        refreshSignalPrompt();
        var kfKind = u.lastHitCritical ? 'crit' : ((u.lastHitKind === 'grenade' || u.lastHitKind === 'barrel' || u.kind === 'artillery') ? 'special' : 'player');
        var kfPrefix = u.lastHitCritical ? '🎯 ' : (u.lastHitKind === 'grenade' ? '💣 ' : (u.lastHitKind === 'barrel' ? '💥 ' : ''));
        HUD.pushKillfeed(kfPrefix + label + ' abatido (+' + gained + ')', kfKind);
        checkMedals();
      } else {
        HUD.pushKillfeed('Guarnición Qing abatió a ' + label, 'ally');
      }
      if (u.kind === 'artillery') {
        triggerBeat('artillery');
        if (effects) {
          effects.explosion({ x: enemy.position.x, y: 0.9, z: enemy.position.z });
          effects.addShake(0.25);
        }
        sfxCall('explosion', enemy.position);
      } else if (!friendly && u.archetype === 'officer') {
        triggerBeat('officer');
        playRadio('officer');
      }
    },
    onTacticalOrder: function (order) {
      if (!order || !order.text) return;
      HUD.showRadio(order.speaker || 'Oficial británico', order.text, 5);
      if (order.kind === 'volley' || order.kind === 'flank') sfxCall('bugleCall');
    },
  };

  // Physics owns projectile/explosion damage routing. Enemy cannonballs hurt
  // the fort only when they land inside its footprint (see GamePhysics).
  const physicsCtx = {
    onEnemyHit: handleEnemyHit,
    onPlayerHit: function (damage, point, kind, origin) {
      playerDamaged(damage);
      HUD.flashDamage();
      showDamageArcFrom(origin || point);
      if (effects) effects.addShake(kind === 'cannon' || kind === 'rocket' ? 0.55 : 0.14);
      sfxCall('hit');
    },
    onWorldImpact: function (point, normal, kind) {
      if (point && typeof Enemies.notifySuppression === 'function') {
        Enemies.notifySuppression(enemies, point, kind === 'cannon' ? 10 : 5.8, kind === 'cannon' ? 0.65 : 0.36);
      }
    },
    onExplosion: function (point, owner, kind) {
      if (point && point.z < -46) sfxCall('waterSplash', point);
      else sfxCall('explosion', point);
      if (point && owner === 'player' && typeof Enemies.notifySuppression === 'function') {
        Enemies.notifySuppression(enemies, point, kind === 'barrel' ? 14 : 12, kind === 'barrel' ? 0.95 : 0.8);
      }
    },
    onBulletWhiz: function (point) {
      sfxCall('bulletWhiz', point);
    },
    onBarrelExplode: function (barrel, point) {
      if (state.stats) state.stats.barrelsDetonated = (state.stats.barrelsDetonated || 0) + 1;
      addScore(150);
      HUD.showCallout('¡BARRIL DE PÓLVORA!', 'crit');
      HUD.pushKillfeed('💥 Barril explosivo detonado (+150)', 'special');
      checkMedals();
    },
    onShipHit: function (ship, dmg, point) {
      if (!world || typeof world.damageShip !== 'function') return;
      var res = world.damageShip(ship, dmg, state.time);
      if (state.stats) state.stats.shipsDamaged = (state.stats.shipsDamaged || 0) + 1;
      if (effects && typeof effects.waterSplash === 'function') effects.waterSplash(point);
      if (res.sunk) {
        addScore(600);
        HUD.showCallout('¡' + (res.name || 'CAÑONERA').toUpperCase() + ' HUNDIDA!', 'crit');
        HUD.pushKillfeed('⚓ ' + (res.name || 'Cañonera británica') + ' hundida (+600)', 'crit');
        HUD.showRadio('Batería costera', '¡Impacto directo bajo la línea de flotación! ¡' + (res.name || 'La cañonera') + ' se va a pique!', 6);
      } else if (res.silenced) {
        addScore(350);
        HUD.showCallout('¡NAVÍO SILENCIADO!', 'parry');
        HUD.pushKillfeed('⚓ ' + (res.name || 'Navío británico') + ' silenciado (+350)', 'special');
      } else {
        addScore(200);
        HUD.pushKillfeed('⚓ Impacto naval en ' + (res.name || 'buque británico') + ' (+200)', 'special');
      }
      checkMedals();
    },
    onFortImpact: function (damage, point) {
      fortDamaged(damage);
      if (effects) effects.addShake(0.3);
    },
  };

  function buildEndStats() {
    var s = state.stats || {};
    var score = state.score || 0;
    var merged = (typeof Records !== 'undefined' && Records.mergeRecord)
      ? Records.mergeRecord(bestRecordScore, score)
      : { best: Math.max(bestRecordScore, score), isNew: score > bestRecordScore };
    bestRecordScore = merged.best;
    if (typeof Records !== 'undefined' && Records.save) Records.save(bestRecordScore);
    if (typeof Screens !== 'undefined' && typeof Screens.setBestRecord === 'function') {
      Screens.setBestRecord(bestRecordScore);
    }
    var nextM = (typeof CAMPAIGN !== 'undefined' && typeof CAMPAIGN.getNextMission === 'function' && activeMission)
      ? CAMPAIGN.getNextMission(activeMission.id)
      : null;
    return {
      missionId: activeMission ? activeMission.id : 'humen-1841',
      missionTitle: activeMission ? activeMission.title : 'Los fuertes de Humen',
      nextMission: nextM,
      onNextMission: function (nextId) {
        Screens.hideAll();
        resetBattleFieldForMission(nextId);
        if (activeMission) Screens.showBriefing(activeMission);
        else beginMission();
      },
      onReturnMenu: function () {
        Screens.hideAll();
        resetBattleFieldForMission(activeMission ? activeMission.id : 'humen-1841');
        Screens.showMenu();
      },
      wavesRepelled: activeWaves().length,
      score: score,
      kills: s.kills || 0,
      headshots: s.headshots || 0,
      shots: s.shots || 0,
      hits: s.hits || 0,
      bestStreak: s.bestStreak || 1,
      parries: s.parries || 0,
      bestScore: bestRecordScore,
      isNewRecord: merged.isNew,
    };
  }

  let lastPhase = state.phase;
  function onPhaseChanged(now) {
    if (now === 'playing') {
      Screens.hideMenu();
      HUD.show();
      return;
    }
    if (now === 'victory') {
      clearCheckpoint();
      HUD.hide();
      hidePauseOverlay();
      exitPointerLockSafe();
      sfxCall('victory');
      if (typeof Achievements !== 'undefined' && typeof Achievements.recordMissionVictory === 'function') {
        var vicMedals = Achievements.recordMissionVictory(progressData, activeMission ? activeMission.id : 'humen-1841', state.score || 0, getDifficultyCfg().id);
        Achievements.save(progressData);
        if (vicMedals && vicMedals.length) {
          for (var vi = 0; vi < vicMedals.length; vi++) HUD.showMedalToast(vicMedals[vi]);
          sfxCall('medalChime');
        }
        if (typeof Screens !== 'undefined' && typeof Screens.renderCampaignSelector === 'function' && typeof CAMPAIGN !== 'undefined') {
          Screens.renderCampaignSelector(CAMPAIGN.missions, state.missionId, progressData, selectMission);
        }
      }
      var victoryStats = buildEndStats();
      if (activeMission && activeMission.hasCinematic) {
        // The honest ending for Humen: the fort falls on 26 February 1841.
        playCinematic('humen-fall', {
          waitForInput: true,
          continueText: 'Pulsa para cerrar el parte',
          onEnd: function () {
            Screens.showVictory(victoryStats);
            narrateEnd('victory');
          },
        });
      } else {
        Screens.showVictory(victoryStats);
      }
      return;
    }
    if (now === 'defeat') {
      HUD.hide();
      hidePauseOverlay();
      exitPointerLockSafe();
      sfxCall('defeat');
      var cause = Screens.detectDefeatCause(state);
      Screens.showDefeat(cause, buildEndStats());
      narrateEnd(cause);
    }
  }

  let lastTime = performance.now();
  function animate() {
    requestAnimationFrame(animate);
    const now = performance.now();
    const dt = Math.min((now - lastTime) / 1000, 0.1);
    lastTime = now;

    // 0. Cinematics own the camera and the scene.
    if (Cinematics.isActive()) {
      Cinematics.update(dt);
      if (effects) effects.update(dt);
      renderer.render(scene, camera);
      return;
    }

    // 1. Player input -> body velocity + weapon fire (spawns projectiles).
    player.update(dt);

    if (state.phase === 'playing') {
      // 2. Enemy AI -> body velocities + enemy fire.
      Enemies.updateEnemies(dt, player, world, enemyCallbacks);
      // 2b. Qing garrison picks targets, animates and fires.
      if (allies) allies.update(dt, player, state.time);
      // 2c. Active British naval fleet telegraphed broadsides.
      if (world && typeof world.updateNavalCombat === 'function') {
        world.updateNavalCombat(dt, {
          playing: true,
          time: state.time,
          wave: state.wave,
          onNavalTelegraph: function (ship, target, warnSec) {
            var spos = ship && ship.group ? ship.group.position : { x: 0, y: 2, z: -80 };
            if (effects) {
              effects.muzzleFlash({ x: spos.x, y: 2.5, z: spos.z + 3 }, { x: 0, y: 0.2, z: 1 }, { big: true });
              if (typeof effects.telegraphRing === 'function') effects.telegraphRing(target, warnSec, 3.8);
            }
            sfxCall('cannon', spos);
            if (!navalWarningShown) {
              navalWarningShown = true;
              HUD.showRadio('Vigía del mar', '¡Andanada naval de ' + (ship.displayName || ship.name) + '! ¡Apartaos del anillo rojo!', 5);
            }
          },
          onNavalImpact: function (ship, target) {
            if (effects) {
              effects.explosion(target, { normal: { x: 0, y: 1, z: 0 }, kind: 'cannon', big: true });
              if (typeof effects.addCrater === 'function') effects.addCrater(target, 2.0);
              effects.addShake(0.32);
            }
            sfxCall('explosion', target);
            if (target.z >= 5) fortDamaged(6);
            if (player && player.body) {
              var pd = Math.hypot(player.body.position.x - target.x, player.body.position.z - target.z);
              if (pd < 4.0) {
                var blastDmg = Math.round(28 * (1 - pd / 4.0));
                if (blastDmg > 0) {
                  playerDamaged(blastDmg);
                  HUD.flashDamage();
                  showDamageArcFrom(target);
                }
              }
            }
          },
        });
      }
      // 3. Rigid bodies, projectiles, impacts, corpses.
      physics.step(dt, physicsCtx);
      // 4. Particles and camera shake decay.
      if (effects) effects.update(dt);
      // 5. Camera from the post-step body position + 3D audio listener.
      player.syncCamera(dt);
      if (typeof sfx !== 'undefined' && sfx && typeof sfx.setListener === 'function') {
        sfx.setListener(camera.position, camera.rotation.y);
      }

      // Wave-clear detection after the physics step so the last corpse does
      // not block the advance.
      if (state.phase === 'playing' && Enemies.pendingSpawns() === 0 && enemies.length === 0) {
        const waves = activeWaves();
        const prevWave = state.wave;
        nextWave(state, waves.length);
        if (state.phase === 'playing' && state.wave !== prevWave) {
          Enemies.spawnWave(scene, waves[state.wave - 1], enemies, state.wave, getDifficultyCfg());
          if (world && typeof world.setAtmosphereForWave === 'function') world.setAtmosphereForWave(state.wave);
          maybeSpawnCommander(state.wave);
          if (state.wave === 2) {
            if (activeMission && activeMission.id === 'humen-1841') triggerBeat('artillery');
            playRadio('wave2');
          }
          if (state.wave === 3) playRadio('wave3');
          if (activeMission && Array.isArray(activeMission.beats)) {
            for (var bi = 0; bi < activeMission.beats.length; bi++) {
              var bt = activeMission.beats[bi];
              if (bt.trigger && bt.trigger.type === 'wave' && bt.trigger.value === state.wave) {
                triggerBeat(bt.id);
              }
            }
          }
          saveCheckpoint();
          refreshSignalPrompt();

          var isHumen = !activeMission || activeMission.id === 'humen-1841';
          var midCine = isHumen ? (state.wave === 3 ? 'humen-squadron' : (state.wave === 7 ? 'humen-assault' : null)) : null;
          var nextWDef = waves[state.wave - 1];
          var nextToast = isHumen
            ? waveToastText(state.wave)
            : ((activeMission.shortTitle || activeMission.title) + ' — ' + (nextWDef.phase || ('Fase ' + state.wave)));
          if (midCine && !seenCinematics[midCine]) {
            seenCinematics[midCine] = true;
            setPhase(state, 'intermission');
            playCinematic(midCine, {
              waitForInput: true,
              continueText: 'Pulsa para volver a la muralla',
              onEnd: function () {
                setPhase(state, 'playing');
                HUD.show();
                requestPointerLock();
                playWaveHorn();
                Screens.showIntroToast(nextToast);
                if (isHumen) narrateWave(state.wave);
                if (state.wave === 7) triggerBeat('assault');
              },
            });
          } else {
            playWaveHorn();
            Screens.showIntroToast(nextToast);
            if (isHumen) narrateWave(state.wave);
          }
        }
      }

      decayStreak(dt);
      HUD.tickTimers(dt);
      HUD.setEnemiesRemaining(Enemies.pendingSpawns() + enemies.length);
      if (typeof HUD.updateBossBar === 'function') {
        var threat = (typeof Enemies.getPriorityThreat === 'function' ? Enemies.getPriorityThreat(enemies) : null)
          || (world && typeof world.getActiveNavalThreat === 'function' ? world.getActiveNavalThreat() : null);
        HUD.updateBossBar(threat);
      }
      HUD.updateCompass(player.camera ? player.camera.rotation.y : 0, enemies, player.body ? player.body.position : null);
      HUD.updateReloadBar(player.isReloading(), player.getReloadProgress(), state.activeReloadState);
      if (world && typeof world.setFortDamageState === 'function') {
        world.setFortDamageState(state.fortIntegrity);
      }
      if (effects && world) {
        if (typeof effects.fireColumn === 'function') {
          if (world.fireRafts) {
            for (var fri = 0; fri < world.fireRafts.length; fri++) {
              effects.fireColumn(world.fireRafts[fri].mesh.position, dt);
            }
          }
          if (world.navalTargets) {
            for (var nsi = 0; nsi < world.navalTargets.length; nsi++) {
              var nsh = world.navalTargets[nsi];
              if (nsh && (nsh.sunk || (nsh.silencedUntil || 0) > state.time) && nsh.group) {
                effects.fireColumn({ x: nsh.group.position.x, y: 1.5, z: nsh.group.position.z }, dt, { scale: 1.4 });
              }
            }
          }
          if (typeof world.getDamageSmokePoints === 'function') {
            var smokePts = world.getDamageSmokePoints();
            for (var spi = 0; spi < smokePts.length; spi++) effects.fireColumn(smokePts[spi], dt);
          }
        }
        if (typeof effects.weatherTick === 'function' && typeof world.getAtmosphere === 'function') {
          effects.weatherTick(dt, camera.position, world.getAtmosphere());
        }
      }
    } else {
      // Menu/paused: the world is frozen, but the camera still follows the
      // settled body so the menu shows the fort from eye height.
      player.syncCamera(dt);
    }

    HUD.updateHUD(state);
    if (state.phase !== lastPhase) {
      lastPhase = state.phase;
      onPhaseChanged(state.phase);
    }

    // World dynamic animations: rolling sea waves, rocking ships, waving flags, cannon recoil.
    if (world && typeof world.update === 'function') {
      world.update(dt, now / 1000);
    }

    renderer.render(scene, camera);
  }
  animate();

  window.addEventListener('resize', function () {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  });

  if (DEBUG_MODE) {
    window.__allies = allies;
    window.__player = player;
    window.__physics = physics;
    window.__effects = effects;
    window.__camera = camera;
    window.__world = world;
    window.__game = {
      state: state,
      player: player,
      physics: physics,
      effects: effects,
      enemies: enemies,
      world: world,
      camera: camera,
      scene: scene,
      renderer: renderer,
      WAVES: WAVES,
      cinematics: typeof Cinematics !== 'undefined' ? Cinematics : null,
      selectMission: selectMission,
      resetBattleFieldForMission: resetBattleFieldForMission,
      beginMission: beginMission,
      maybeSpawnCommander: maybeSpawnCommander,
      progressData: progressData,
      checkMedals: checkMedals,
      physicsCtx: physicsCtx,
    };
  }
})();
