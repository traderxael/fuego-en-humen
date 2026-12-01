// HUD: bars, ammo readout, wave counter, crosshair visibility and hit marker.
// Browser global `HUD`; also guarded for Node tooling consistency.
//
// The HUD is read-only with respect to game state: it never mutates `state`.
// This module is the sole writer of the #hud-* readouts (health, fort, ammo,
// wave) plus the bars and the hit marker.

var HUD = (function () {
  var els = null;
  var last = { hp: null, fort: null, wave: null, ammo: null, stance: null, enemies: null, score: null, mission: null, objective: null, streak: null, medkit: null, grenade: null, allyOrder: null };
  var MAX_HP = (typeof PLAYER_HP !== 'undefined') ? PLAYER_HP : 100;
  var MAX_FORT = (typeof FORT_INTEGRITY !== 'undefined') ? FORT_INTEGRITY : 100;
  var killfeedItems = [];
  var medalQueue = [];
  var medalTimer = 0;

  function cache() {
    if (els || typeof document === 'undefined') return els;
    els = {
      root: document.getElementById('hud'),
      healthBar: document.getElementById('hud-health-bar'),
      healthText: document.getElementById('hud-health'),
      medkitText: document.getElementById('hud-medkit'),
      fortBar: document.getElementById('hud-fort-bar'),
      fortText: document.getElementById('hud-fort'),
      waveText: document.getElementById('hud-wave'),
      enemiesText: document.getElementById('hud-enemies'),
      bossBar: document.getElementById('hud-boss-bar'),
      bossLabel: document.getElementById('hud-boss-label'),
      bossFill: document.getElementById('hud-boss-fill'),
      killfeed: document.getElementById('hud-killfeed'),
      medalToast: document.getElementById('hud-medal-toast'),
      compassTrack: document.getElementById('hud-compass-track'),
      compassMarkers: document.getElementById('hud-compass-markers'),
      ammoText: document.getElementById('hud-ammo'),
      stanceText: document.getElementById('hud-stance'),
      grenadeText: document.getElementById('hud-grenade'),
      allyOrderText: document.getElementById('hud-ally-order'),
      reloadBar: document.getElementById('reload-bar'),
      reloadCursor: document.getElementById('reload-cursor'),
      hudBadge: document.getElementById('hud-badge'),
      hitMarker: document.getElementById('hit-marker'),
      damageArc: document.getElementById('damage-arc'),
      cannonHint: document.getElementById('cannon-hint'),
      damage: document.getElementById('damage-vignette'),
      healVignette: document.getElementById('heal-vignette'),
      scoreText: document.getElementById('hud-score'),
      streakText: document.getElementById('hud-streak'),
      missionText: document.getElementById('hud-mission'),
      objectiveText: document.getElementById('hud-objective'),
      signalBox: document.getElementById('hud-signal'),
      radioLine: document.getElementById('radio-line'),
      beatCard: document.getElementById('beat-card'),
      hudEl: document.getElementById('hud'),
    };
    return els;
  }

  function resetCache() {
    for (var k in last) last[k] = null;
    killfeedItems.length = 0;
    medalQueue.length = 0;
    medalTimer = 0;
    radioTimer = 0;
    beatTimer = 0;
    calloutTimer = 0;
    var e = cache();
    if (e && e.killfeed) e.killfeed.innerHTML = '';
    if (e && e.bossBar) e.bossBar.classList.add('hidden');
    if (e && e.medalToast) e.medalToast.classList.add('hidden');
    if (e && e.beatCard) e.beatCard.classList.add('hidden');
    if (e && e.radioLine) e.radioLine.classList.add('hidden');
    if (e && e.hudBadge) e.hudBadge.classList.add('hidden');
  }

  function setBar(bar, ratio) {
    if (!bar) return;
    var clamped = Math.max(0, Math.min(1, ratio));
    bar.style.width = (clamped * 100).toFixed(1) + '%';
  }

  function setBarState(bar, ratio) {
    if (!bar) return;
    if (ratio <= 0.3) bar.classList.add('bar-low');
    else bar.classList.remove('bar-low');
  }

  // updateHUD(state) — call every frame; internally cached so the DOM is only
  // touched when a value actually changed.
  function updateHUD(state) {
    var e = cache();
    if (!e || !state) return;

    var hp = Math.max(0, state.playerHp || 0);
    if (hp !== last.hp) {
      last.hp = hp;
      setBar(e.healthBar, hp / MAX_HP);
      setBarState(e.healthBar, hp / MAX_HP);
      if (e.healthText) e.healthText.textContent = 'HP ' + hp;
    }

    var fort = Math.max(0, state.fortIntegrity || 0);
    if (fort !== last.fort) {
      last.fort = fort;
      setBar(e.fortBar, fort / MAX_FORT);
      setBarState(e.fortBar, fort / MAX_FORT);
      if (e.fortText) e.fortText.textContent = 'Fuerte ' + fort;
    }

    var wave = state.wave || 1;
    var activeWaves = Array.isArray(state.missionWaves) && state.missionWaves.length
      ? state.missionWaves
      : (typeof WAVES !== 'undefined' ? WAVES : []);
    var total = state.totalWaves || activeWaves.length || 3;
    var waveKey = (state.missionId || 'humen') + ':' + wave + '/' + total;
    if (waveKey !== last.wave) {
      last.wave = waveKey;
      var def = activeWaves[wave - 1] || null;
      if (e.waveText) {
        e.waveText.textContent = def && def.phase
          ? def.phase + ' · ' + wave + '/' + total
          : 'Fase ' + wave + '/' + total;
      }
      setObjective(def && def.objective ? def.objective : '');
    }

    // Ammo readout — hud.js owns this now (player.js no longer writes it).
    // Only key reload logic off the *active* weapon: the sable never reloads.
    var weapon = state.weapon || 'mosquete';
    var def = (typeof WEAPONS !== 'undefined') ? WEAPONS[weapon] : null;
    var isMelee = def ? def.type === 'melee' : weapon === 'sable';
    var weaponLabel = weapon === 'trabuco' ? 'Trabuco' : 'Mosquete';
    var reloading = !isMelee && (state.reloading === true || (state.reloadingUntil || 0) > (state.time || 0));
    var ammoKey = isMelee ? 'melee' : (reloading ? 'reload:' + weapon : 'ammo:' + weapon + ':' + state.ammo + '/' + state.clipSize);
    if (ammoKey !== last.ammo) {
      last.ammo = ammoKey;
      if (e.ammoText) {
        e.ammoText.textContent = isMelee
          ? 'Sable · 2/3'
          : reloading
            ? 'Recargando ' + weaponLabel.toLowerCase() + '…'
            : weaponLabel + ' ' + state.ammo + ' / ' + state.clipSize;
      }
    }

    var stanceStr = state.blocking ? 'En guardia · Sable'
      : (state.crouching ? 'Agachado · Cobertura' : '1 Mosquete · 2 Sable · 3 Trabuco');
    if (stanceStr !== last.stance) {
      last.stance = stanceStr;
      if (e.stanceText) e.stanceText.textContent = stanceStr;
    }

    var score = (typeof state.score === 'number') ? state.score : 0;
    if (score !== last.score) { last.score = score; if (e.scoreText) e.scoreText.textContent = 'Puntuación ' + score; }
    var missionName = (typeof state.missionTitle === 'string') ? state.missionTitle : '';
    if (missionName !== last.mission) { last.mission = missionName; if (e.missionText) e.missionText.textContent = missionName; }

    var healing = (state.healingUntil || 0) > (state.time || 0);
    var medkits = typeof state.medkits === 'number' ? state.medkits : 2;
    var medKey = healing ? 'healing' : 'med:' + medkits;
    if (medKey !== last.medkit) {
      last.medkit = medKey;
      if (e.medkitText) {
        e.medkitText.textContent = healing ? 'Vendando herida…' : 'Botiquín [H] ×' + medkits;
      }
    }

    var grenades = typeof state.grenades === 'number' ? state.grenades : 2;
    var maxG = (typeof GRENADE !== 'undefined' && GRENADE.maxCharges) ? GRENADE.maxCharges : 2;
    var gRem = (grenades < maxG && (state.grenadeCooldownUntil || 0) > (state.time || 0))
      ? Math.ceil(state.grenadeCooldownUntil - (state.time || 0))
      : 0;
    var grenKey = grenades + ':' + gRem;
    if (grenKey !== last.grenade) {
      last.grenade = grenKey;
      if (e.grenadeText) {
        e.grenadeText.textContent = grenades > 0
          ? '[Q] Huopao ×' + grenades + (gRem > 0 ? ' (+1 en ' + gRem + 's)' : '')
          : '[Q] Huopao recargando (' + gRem + 's)';
      }
    }

    var orderId = state.allyOrder || 'free';
    if (orderId !== last.allyOrder) {
      last.allyOrder = orderId;
      if (e.allyOrderText) {
        var orderLabel = orderId === 'focus' ? 'Concentrar flanco'
          : (orderId === 'defend' ? 'Defender patio' : 'Fuego libre');
        e.allyOrderText.textContent = '[F] Guarnición: ' + orderLabel;
      }
    }

    try { if (e.hudEl) { var low = hp > 0 && hp / MAX_HP <= 0.3; e.hudEl.classList.toggle('hud-low-hp', low); } } catch (err) { }
  }

  function show() {
    var e = cache();
    if (e && e.root) e.root.classList.remove('hidden');
  }

  function hide() {
    var e = cache();
    if (e && e.root) e.root.classList.add('hidden');
  }

  // Brief white (or golden critical) flash at the crosshair when an enemy is hit.
  function flashHit(critical) {
    var e = cache();
    var el = e && e.hitMarker;
    if (!el) return;
    el.classList.remove('hit-flash');
    el.classList.toggle('hit-critical', !!critical);
    void el.offsetWidth; // restart the CSS animation
    el.classList.add('hit-flash');
  }

  var calloutTimer = 0;
  function showCallout(text, kind) {
    var e = cache();
    var el = e && e.hudBadge;
    if (!el || !text) return;
    el.textContent = text;
    el.className = kind === 'parry' ? 'badge-parry' : (kind === 'jam' ? 'badge-jam' : '');
    el.classList.remove('hidden');
    calloutTimer = 1.1;
  }

  var damageArcTimer = 0;
  function showDamageDirection(relAngleRad) {
    var e = cache();
    var el = e && e.damageArc;
    if (!el || !Number.isFinite(relAngleRad)) return;
    var deg = (relAngleRad * 180) / Math.PI;
    el.style.transform = 'rotate(' + deg.toFixed(1) + 'deg)';
    el.classList.remove('hidden');
    el.classList.add('arc-active');
    damageArcTimer = 0.7;
  }

  function setEnemiesRemaining(count) {
    var e = cache();
    var el = e && e.enemiesText;
    if (!el) return;
    var n = Math.max(0, count || 0);
    if (n === last.enemies) return;
    last.enemies = n;
    el.textContent = n === 1 ? 'Enemigos: 1 restante' : 'Enemigos: ' + n + ' restantes';
  }

  function updateReloadBar(active, progress, stateName) {
    var e = cache();
    var bar = e && e.reloadBar;
    var cur = e && e.reloadCursor;
    if (!bar || !cur) return;
    if (!active) {
      bar.classList.add('hidden');
      bar.classList.remove('reload-jammed');
      return;
    }
    bar.classList.remove('hidden');
    bar.classList.toggle('reload-jammed', stateName === 'jammed');
    var pct = Math.max(0, Math.min(1, progress || 0)) * 100;
    cur.style.left = pct.toFixed(1) + '%';
  }

  function updateCompass(yaw, enemies, playerPos) {
    var e = cache();
    if (!e || !e.compassTrack || !e.compassMarkers) return;
    var normYaw = yaw || 0;
    while (normYaw > Math.PI) normYaw -= Math.PI * 2;
    while (normYaw < -Math.PI) normYaw += Math.PI * 2;
    // yaw 0 = North (-Z). Positive yaw turns left (toward West).
    var pxOffset = (normYaw / Math.PI) * 110;
    e.compassTrack.style.transform = 'translateX(calc(-50% + ' + pxOffset.toFixed(1) + 'px))';

    if (!enemies || !playerPos) {
      e.compassMarkers.innerHTML = '';
      return;
    }
    var html = '';
    for (var i = 0; i < enemies.length; i++) {
      var en = enemies[i];
      if (!en || !en.userData || en.userData.dead) continue;
      var isPriority = en.userData.kind === 'artillery' || en.userData.archetype === 'officer' || en.userData.archetype === 'rocketeer';
      if (!isPriority) continue;
      var pos = en.userData.body ? en.userData.body.position : en.position;
      if (!pos) continue;
      var dx = pos.x - playerPos.x;
      var dz = pos.z - playerPos.z;
      var bearing = Math.atan2(-dx, -dz); // 0 = -Z (North), +PI/2 = West (-X)
      var rel = bearing - normYaw;
      while (rel > Math.PI) rel -= Math.PI * 2;
      while (rel < -Math.PI) rel += Math.PI * 2;
      if (Math.abs(rel) > 1.25) continue;
      var leftPct = 50 - (rel / 1.25) * 46;
      var cls = en.userData.archetype === 'officer' ? 'compass-marker marker-officer' : 'compass-marker';
      html += '<span class="' + cls + '" style="left:' + leftPct.toFixed(1) + '%"></span>';
    }
    e.compassMarkers.innerHTML = html;
  }

  // Red vignette when the player takes damage.
  function flashDamage() {
    var e = cache();
    var el = e && e.damage;
    if (!el) return;
    el.classList.remove('hit-flash');
    void el.offsetWidth;
    el.classList.add('hit-flash');
  }

  // Green vignette when healing finishes.
  function flashHeal() {
    var e = cache();
    var el = e && e.healVignette;
    if (!el) return;
    el.classList.remove('heal-flash');
    void el.offsetWidth;
    el.classList.add('heal-flash');
  }

  var lastCannonHint = null;
  // Contextual prompt near a fort cannon; null hides it.
  function setCannonHint(text) {
    var e = cache();
    var el = e && e.cannonHint;
    if (!el || text === lastCannonHint) return;
    lastCannonHint = text;
    if (text) {
      el.textContent = text;
      el.classList.remove('hidden');
    } else {
      el.classList.add('hidden');
    }
  }

  // --- Objective ---------------------------------------------------------
  function setObjective(text) {
    var e = cache();
    var el = e && e.objectiveText;
    if (!el || text === last.objective) return;
    last.objective = text;
    el.textContent = text || '';
    el.style.display = text ? 'block' : 'none';
  }

  // --- Streak ------------------------------------------------------------
  function setStreak(multiplier) {
    var e = cache();
    var el = e && e.streakText;
    if (!el) return;
    var m = Math.round((multiplier || 1) * 100) / 100;
    if (m === last.streak) return;
    last.streak = m;
    el.textContent = 'Racha ×' + m.toFixed(2).replace(/\.00$/, '');
    el.style.color = m > 1.2 ? 'var(--ochre)' : '';
  }

  // --- Signal prompt -----------------------------------------------------
  function showSignal(html) {
    var e = cache();
    var el = e && e.signalBox;
    if (!el) return;
    if (!html) {
      el.classList.add('hidden');
      return;
    }
    el.innerHTML = html;
    el.classList.remove('hidden');
  }

  // --- Radio -------------------------------------------------------------
  var radioTimer = 0;
  function showRadio(speaker, text, seconds) {
    var e = cache();
    var el = e && e.radioLine;
    if (!el) return;
    if (!text) {
      el.classList.add('hidden');
      return;
    }
    var sp = el.querySelector('.radio-speaker');
    var tx = el.querySelector('.radio-text');
    if (sp) sp.textContent = speaker || '';
    if (tx) tx.textContent = text;
    el.classList.remove('hidden');
    radioTimer = seconds || 6;
  }

  // --- Historical beat card ---------------------------------------------
  var beatTimer = 0;
  function showBeat(beat, seconds) {
    var e = cache();
    var el = e && e.beatCard;
    if (!el) return;
    if (!beat) {
      el.classList.add('hidden');
      return;
    }
    var tag = el.querySelector('.beat-tag');
    var text = el.querySelector('.beat-text');
    var source = el.querySelector('.beat-source');
    if (tag) tag.textContent = beat.title || '';
    if (text) text.textContent = beat.text || '';
    if (source) source.textContent = beat.source || '';
    el.classList.remove('hidden');
    // Restart the entry animation.
    el.style.animation = 'none';
    void el.offsetWidth;
    el.style.animation = '';
    beatTimer = seconds || 9;
  }

  function renderKillfeed() {
    var e = cache();
    if (!e || !e.killfeed) return;
    e.killfeed.innerHTML = '';
    for (var i = 0; i < killfeedItems.length; i++) {
      var item = killfeedItems[i];
      var row = document.createElement('div');
      row.className = 'kf-item kf-' + (item.kind || 'player');
      row.textContent = item.text;
      e.killfeed.appendChild(row);
    }
  }

  function pushKillfeed(text, kind) {
    if (!text) return;
    killfeedItems.push({ text: text, kind: kind || 'player', ttl: 4.5 });
    while (killfeedItems.length > 4) killfeedItems.shift();
    renderKillfeed();
  }

  function updateBossBar(threat) {
    var e = cache();
    if (!e || !e.bossBar) return;
    if (!threat || !(threat.hp > 0)) {
      e.bossBar.classList.add('hidden');
      return;
    }
    e.bossBar.classList.remove('hidden');
    if (e.bossLabel) e.bossLabel.textContent = threat.label || 'Amenaza prioritaria';
    if (e.bossFill) {
      var pct = Math.max(0, Math.min(1, threat.hp / Math.max(1, threat.maxHp || threat.hp))) * 100;
      e.bossFill.style.width = pct.toFixed(1) + '%';
    }
  }

  function showMedalToast(medal) {
    if (!medal) return;
    medalQueue.push(medal);
    if (medalTimer <= 0) drainMedalQueue();
  }

  function drainMedalQueue() {
    var e = cache();
    if (!e || !e.medalToast) return;
    if (!medalQueue.length) {
      e.medalToast.classList.add('hidden');
      medalTimer = 0;
      return;
    }
    var m = medalQueue.shift();
    e.medalToast.innerHTML = '<span class="medal-toast-icon">' + (m.icon || '★') + '</span>'
      + '<span class="medal-toast-body"><strong>Medalla: ' + (m.title || '') + '</strong><span>' + (m.desc || '') + '</span></span>';
    e.medalToast.classList.remove('hidden');
    medalTimer = 4.4;
  }

  function tickTimers(dt) {
    if (killfeedItems.length) {
      var dirty = false;
      for (var ki = killfeedItems.length - 1; ki >= 0; ki--) {
        killfeedItems[ki].ttl -= dt;
        if (killfeedItems[ki].ttl <= 0) {
          killfeedItems.splice(ki, 1);
          dirty = true;
        }
      }
      if (dirty) renderKillfeed();
    }
    if (medalTimer > 0) {
      medalTimer -= dt;
      if (medalTimer <= 0) drainMedalQueue();
    }
    if (radioTimer > 0) {
      radioTimer -= dt;
      if (radioTimer <= 0) {
        var e = cache();
        if (e && e.radioLine) e.radioLine.classList.add('hidden');
      }
    }
    if (beatTimer > 0) {
      beatTimer -= dt;
      if (beatTimer <= 0) {
        var e2 = cache();
        if (e2 && e2.beatCard) e2.beatCard.classList.add('hidden');
      }
    }
    if (calloutTimer > 0) {
      calloutTimer -= dt;
      if (calloutTimer <= 0) {
        var e3 = cache();
        if (e3 && e3.hudBadge) e3.hudBadge.classList.add('hidden');
      }
    }
    if (damageArcTimer > 0) {
      damageArcTimer -= dt;
      if (damageArcTimer <= 0) {
        var e4 = cache();
        if (e4 && e4.damageArc) {
          e4.damageArc.classList.remove('arc-active');
          e4.damageArc.classList.add('hidden');
        }
      }
    }
  }

  return {
    updateHUD: updateHUD,
    resetCache: resetCache,
    show: show,
    hide: hide,
    flashHit: flashHit,
    showCallout: showCallout,
    showDamageDirection: showDamageDirection,
    setEnemiesRemaining: setEnemiesRemaining,
    pushKillfeed: pushKillfeed,
    updateBossBar: updateBossBar,
    showMedalToast: showMedalToast,
    updateReloadBar: updateReloadBar,
    updateCompass: updateCompass,
    flashDamage: flashDamage,
    flashHeal: flashHeal,
    setCannonHint: setCannonHint,
    setObjective: setObjective,
    setStreak: setStreak,
    showSignal: showSignal,
    showRadio: showRadio,
    showBeat: showBeat,
    tickTimers: tickTimers,
  };
})();

if (typeof module !== 'undefined') module.exports = { HUD: HUD };
