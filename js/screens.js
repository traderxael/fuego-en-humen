// Screens: full-screen menu, victory and defeat overlays.
// Browser global `Screens`; also guarded for Node tooling consistency.
//
// All show/hide logic lives here so js/main.js only reacts to phase flips.
// Buttons wired here reload the page (an honest full reset).

var Screens = (function () {
  var els = null;

  function cache() {
    if (els || typeof document === 'undefined') return els;
    els = {
      menu: document.getElementById('menu-screen'),
      victory: document.getElementById('victory-screen'),
      defeat: document.getElementById('defeat-screen'),
      briefing: document.getElementById('briefing-screen'),
      pauseOverlay: document.getElementById('pause-overlay'),
      defeatCause: document.getElementById('defeat-cause'),
      menuRecord: document.getElementById('menu-record'),
      menuRecordValue: document.getElementById('menu-record-value'),
      victoryRecordBadge: document.getElementById('victory-record-badge'),
      statWaves: document.getElementById('stat-waves'),
      statScore: document.getElementById('stat-score'),
      statKills: document.getElementById('stat-kills'),
      statHeadshots: document.getElementById('stat-headshots'),
      statAccuracy: document.getElementById('stat-accuracy'),
      statBestStreak: document.getElementById('stat-best-streak'),
      statParries: document.getElementById('stat-parries'),
      defeatScore: document.getElementById('defeat-score'),
      defeatKills: document.getElementById('defeat-kills'),
      defeatHeadshots: document.getElementById('defeat-headshots'),
      defeatRecord: document.getElementById('defeat-record'),
      toast: document.getElementById('intro-toast'),
      btnRetry: document.getElementById('btn-retry'),
      briefKicker: document.getElementById('brief-kicker'),
      briefTitle: document.getElementById('brief-title'),
      briefDate: document.getElementById('brief-date'),
      briefPlace: document.getElementById('brief-place'),
      briefUnit: document.getElementById('brief-unit'),
      briefBody: document.getElementById('brief-body'),
      briefFacts: document.getElementById('brief-facts'),
      victoryTitle: document.querySelector('#victory-screen .screen-title'),
      victoryNote: document.getElementById('victory-historical-note'),
      btnNextBattle: document.getElementById('btn-next-battle'),
      btnMenuReturn: document.getElementById('btn-menu-return'),
      campaignGrid: document.getElementById('campaign-selector'),
      difficultyPicker: document.getElementById('difficulty-picker'),
      codexDialog: document.getElementById('codex-dialog'),
      codexContent: document.getElementById('codex-content'),
      codexMedalsCount: document.getElementById('codex-medals-count'),
    };
    return els;
  }

  var lightDismissBound = false;
  function ensureDialogLightDismissFallback(dialog) {
    if (lightDismissBound || !dialog || typeof HTMLDialogElement === 'undefined') return;
    lightDismissBound = true;
    if (!('closedBy' in HTMLDialogElement.prototype)) {
      var outside = function (ev) {
        var r = dialog.getBoundingClientRect();
        return ev.clientX < r.left || ev.clientX > r.right || ev.clientY < r.top || ev.clientY > r.bottom;
      };
      var pressedOutside = false;
      dialog.addEventListener('pointerdown', function (ev) { pressedOutside = outside(ev); });
      dialog.addEventListener('pointerup', function (ev) { if (pressedOutside && outside(ev)) dialog.close(); });
    }
    dialog.addEventListener('close', function () {
      dialog.returnValue = '';
    });
  }

  function renderCampaignSelector(missions, activeId, progress, onSelect) {
    var e = cache();
    if (!e || !e.campaignGrid || !Array.isArray(missions)) return;
    e.campaignGrid.innerHTML = '';
    var doneMap = (progress && progress.completed) || {};
    var scoreMap = (progress && progress.bestScores) || {};
    for (var i = 0; i < missions.length; i++) {
      (function (m) {
        var btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'campaign-card' + (m.id === activeId ? ' is-active' : '') + (doneMap[m.id] ? ' is-done' : '');
        btn.setAttribute('data-mission-id', m.id);
        var isSecondWar = (m.war || '').indexOf('Segunda') !== -1;
        var badge = doneMap[m.id]
          ? '<span class="cc-badge cc-done">✓ ' + (scoreMap[m.id] || 0) + ' pts</span>'
          : '<span class="cc-badge">' + (m.waves ? m.waves.length : 10) + ' fases</span>';
        btn.innerHTML = '<div class="cc-top"><span class="cc-war ' + (isSecondWar ? 'cc-war-2' : '') + '">'
          + (isSecondWar ? '2.ª Guerra' : '1.ª Guerra') + '</span>' + badge + '</div>'
          + '<div class="cc-title">' + (m.shortTitle || m.title) + '</div>'
          + '<div class="cc-date">' + (m.date || '') + '</div>';
        btn.addEventListener('click', function () {
          if (typeof onSelect === 'function') onSelect(m.id);
        });
        e.campaignGrid.appendChild(btn);
      })(missions[i]);
    }
  }

  function renderDifficultyPicker(activeDiff, onSelect) {
    var e = cache();
    if (!e || !e.difficultyPicker) return;
    var btns = e.difficultyPicker.querySelectorAll('[data-difficulty]');
    for (var i = 0; i < btns.length; i++) {
      var b = btns[i];
      var d = b.getAttribute('data-difficulty');
      b.classList.toggle('is-active', d === activeDiff);
      if (!b.dataset.bound) {
        b.dataset.bound = '1';
        b.addEventListener('click', (function (diffId) {
          return function () {
            if (typeof onSelect === 'function') onSelect(diffId);
          };
        })(d));
      }
    }
  }

  function openCodexDialog(codexEntries, medals, progress, initialTab) {
    var e = cache();
    if (!e || !e.codexDialog || !e.codexContent) return;
    ensureDialogLightDismissFallback(e.codexDialog);
    var unlocked = (progress && progress.medals) || {};
    var unlockedCount = Object.keys(unlocked).length;
    if (e.codexMedalsCount) {
      e.codexMedalsCount.textContent = unlockedCount + '/' + ((medals && medals.length) || 10);
    }

    function renderTab(tab) {
      var tabs = e.codexDialog.querySelectorAll('[data-codex-tab]');
      for (var t = 0; t < tabs.length; t++) {
        tabs[t].classList.toggle('is-active', tabs[t].getAttribute('data-codex-tab') === tab);
      }
      e.codexContent.innerHTML = '';
      if (tab === 'medals') {
        var grid = document.createElement('div');
        grid.className = 'medals-grid';
        var list = medals || [];
        for (var i = 0; i < list.length; i++) {
          var m = list[i];
          var isUnlocked = !!unlocked[m.id];
          var card = document.createElement('div');
          card.className = 'medal-card' + (isUnlocked ? ' is-unlocked' : ' is-locked');
          card.innerHTML = '<div class="medal-icon">' + (m.icon || '★') + '</div>'
            + '<div class="medal-info"><div class="medal-name">' + m.title + '</div>'
            + '<div class="medal-desc">' + m.desc + '</div></div>'
            + '<div class="medal-status">' + (isUnlocked ? 'Desbloqueada' : 'Bloqueada') + '</div>';
          grid.appendChild(card);
        }
        e.codexContent.appendChild(grid);
      } else {
        var entries = codexEntries || [];
        for (var j = 0; j < entries.length; j++) {
          var item = entries[j];
          var art = document.createElement('article');
          art.className = 'codex-entry';
          art.innerHTML = '<div class="codex-cat">' + (item.category || '') + '</div>'
            + '<h2 class="codex-entry-title">' + (item.title || '') + '</h2>'
            + '<p class="codex-entry-body">' + (item.body || '') + '</p>'
            + '<div class="codex-entry-src">' + (item.source || '') + '</div>';
          e.codexContent.appendChild(art);
        }
      }
    }

    var tabBtns = e.codexDialog.querySelectorAll('[data-codex-tab]');
    for (var ti = 0; ti < tabBtns.length; ti++) {
      tabBtns[ti].onclick = (function (tb) {
        return function () { renderTab(tb.getAttribute('data-codex-tab')); };
      })(tabBtns[ti]);
    }
    renderTab(initialTab || 'codex');
    if (typeof e.codexDialog.showModal === 'function' && !e.codexDialog.open) {
      e.codexDialog.showModal();
    }
  }

  function setVisible(el, visible) {
    if (!el) return;
    if (visible) el.classList.remove('hidden');
    else el.classList.add('hidden');
  }

  function showMenu() {
    var e = cache();
    if (!e) return;
    setVisible(e.menu, true);
    setVisible(e.victory, false);
    setVisible(e.defeat, false);
  }

  function hideMenu() {
    var e = cache();
    if (e) setVisible(e.menu, false);
  }

  function hideAll() {
    var e = cache();
    if (!e) return;
    setVisible(e.menu, false);
    setVisible(e.victory, false);
    setVisible(e.defeat, false);
    setVisible(e.briefing, false);
    if (e.pauseOverlay) e.pauseOverlay.style.display = 'none';
  }

  // The briefing: the historical frame of the mission, with the sources.
  function showBriefing(mission) {
    var e = cache();
    if (!e || !mission) return;
    hideAll();
    if (e.briefKicker) e.briefKicker.textContent = mission.kicker || '';
    if (e.briefTitle) e.briefTitle.textContent = mission.title || '';
    if (e.briefDate) e.briefDate.textContent = mission.date || '';
    if (e.briefPlace) e.briefPlace.textContent = mission.place || '';
    if (e.briefUnit) e.briefUnit.textContent = mission.unit || '';
    if (e.briefBody) {
      e.briefBody.innerHTML = '';
      var brief = mission.brief || [];
      for (var i = 0; i < brief.length; i++) {
        var p = document.createElement('p');
        p.textContent = brief[i];
        e.briefBody.appendChild(p);
      }
    }
    if (e.briefFacts) {
      e.briefFacts.innerHTML = '';
      var facts = mission.facts || [];
      for (var f = 0; f < facts.length; f++) {
        var fact = facts[f];
        var box = document.createElement('div');
        box.className = 'brief-fact';
        var tag = document.createElement('div');
        tag.className = 'brief-fact-tag';
        tag.textContent = fact.tag || '';
        var text = document.createElement('div');
        text.className = 'brief-fact-text';
        text.textContent = fact.text || '';
        var src = document.createElement('div');
        src.className = 'brief-fact-source';
        src.textContent = fact.source || '';
        box.appendChild(tag);
        box.appendChild(text);
        box.appendChild(src);
        e.briefFacts.appendChild(box);
      }
    }
    setVisible(e.briefing, true);
  }

  function hideBriefing() {
    var e = cache();
    if (!e) return;
    setVisible(e.briefing, false);
  }

  function setBestRecord(best) {
    var e = cache();
    if (!e || !e.menuRecord || !e.menuRecordValue) return;
    var val = Math.max(0, Math.floor(best || 0));
    e.menuRecordValue.textContent = String(val);
    if (val > 0) e.menuRecord.classList.remove('hidden');
    else e.menuRecord.classList.add('hidden');
  }

  function showVictory(stats) {
    var e = cache();
    if (!e) return;
    stats = stats || {};
    hideAll();
    if (e.statWaves) e.statWaves.textContent = String(stats.wavesRepelled != null ? stats.wavesRepelled : 10);
    if (e.statScore) e.statScore.textContent = String(stats.score != null ? stats.score : 0);
    if (e.statKills) e.statKills.textContent = String(stats.kills != null ? stats.kills : 0);
    if (e.statHeadshots) e.statHeadshots.textContent = String(stats.headshots != null ? stats.headshots : 0);
    if (e.statAccuracy) {
      var acc = stats.shots > 0 ? Math.min(100, Math.round((stats.hits / stats.shots) * 100)) : 0;
      e.statAccuracy.textContent = acc + '%';
    }
    if (e.statBestStreak) e.statBestStreak.textContent = '×' + (stats.bestStreak != null ? Number(stats.bestStreak).toFixed(2).replace(/\.00$/, '') : '1');
    if (e.statParries) e.statParries.textContent = String(stats.parries != null ? stats.parries : 0);
    if (e.victoryRecordBadge) {
      if (stats.isNewRecord) e.victoryRecordBadge.classList.remove('hidden');
      else e.victoryRecordBadge.classList.add('hidden');
    }
    if (e.victoryTitle) {
      if (stats.missionId === 'taku-1859') {
        e.victoryTitle.innerHTML = '¡Victoria histórica en los Fuertes de Taku!<br />Las cañoneras británicas retroceden por el río Hai.';
      } else if (stats.missionTitle) {
        e.victoryTitle.innerHTML = 'Resististe hasta el último.<br />' + stats.missionTitle + ' queda en la memoria.';
      } else {
        e.victoryTitle.innerHTML = 'Resististe hasta el último.<br />Humen cayó: el parte de 1841 no dice otra cosa.';
      }
    }
    if (e.victoryNote) {
      if (stats.missionId === 'taku-1859') {
        e.victoryNote.textContent = '25 de junio de 1859: Sengge Rinchen hundió las cañoneras HMS Plover, Lee y Kestrel. En agosto de 1860, una expedición anglo-francesa mucho mayor regresaría con artillería rayada Armstrong.';
        e.victoryNote.classList.remove('hidden');
      } else {
        e.victoryNote.classList.add('hidden');
      }
    }
    if (e.btnNextBattle) {
      if (stats.nextMission) {
        e.btnNextBattle.textContent = 'Siguiente: ' + (stats.nextMission.shortTitle || stats.nextMission.title) + ' ▸';
        e.btnNextBattle.classList.remove('hidden');
        e.btnNextBattle.onclick = function () {
          if (typeof stats.onNextMission === 'function') stats.onNextMission(stats.nextMission.id);
        };
      } else {
        e.btnNextBattle.classList.add('hidden');
      }
    }
    if (e.btnMenuReturn) {
      e.btnMenuReturn.onclick = function () {
        if (typeof stats.onReturnMenu === 'function') stats.onReturnMenu();
        else window.location.reload();
      };
    }
    setVisible(e.victory, true);
  }

  // Cause-of-defeat detection, evaluated at the moment of the flip.
  // playerHp hit 0 -> the soldier fell; otherwise the fort was taken.
  function detectDefeatCause(state) {
    if (state && (state.playerHp || 0) <= 0) return 'soldier';
    return 'fort';
  }

  // cause: 'soldier' | 'fort' (anything else falls back to a line naming both).
  function showDefeat(cause, stats) {
    var e = cache();
    if (!e) return;
    stats = stats || {};
    hideAll();
    var checkpoint = null;
    if (typeof CheckpointLogic !== 'undefined' && typeof window !== 'undefined') {
      try { checkpoint = CheckpointLogic.load(window.localStorage); } catch (error) { checkpoint = null; }
    }
    if (e.btnRetry) {
      e.btnRetry.textContent = checkpoint ? 'Reintentar fase ' + checkpoint.wave : 'Reintentar';
    }
    if (e.defeatScore) e.defeatScore.textContent = String(stats.score != null ? stats.score : 0);
    if (e.defeatKills) e.defeatKills.textContent = String(stats.kills != null ? stats.kills : 0);
    if (e.defeatHeadshots) e.defeatHeadshots.textContent = String(stats.headshots != null ? stats.headshots : 0);
    if (e.defeatRecord) e.defeatRecord.textContent = String(stats.bestScore != null ? stats.bestScore : 0);
    if (e.defeatCause) {
      e.defeatCause.textContent = cause === 'soldier'
        ? 'Has caído defendiendo la muralla.'
        : cause === 'fort'
          ? 'El fuerte ha sido tomado por los británicos.'
          : 'La guarnición ha sido masacrada o el fuerte ha caído.';
    }
    setVisible(e.defeat, true);
  }

  // Battle-start / wave-change toast; CSS animation handles the 4 s auto-hide.
  function showIntroToast(text) {
    var e = cache();
    var el = e && e.toast;
    if (!el) return;
    if (typeof text === 'string' && text.length > 0) el.textContent = text;
    el.classList.remove('toast-show');
    void el.offsetWidth;
    el.classList.add('toast-show');
  }

  return {
    showMenu: showMenu,
    hideMenu: hideMenu,
    hideAll: hideAll,
    showBriefing: showBriefing,
    hideBriefing: hideBriefing,
    showVictory: showVictory,
    showDefeat: showDefeat,
    setBestRecord: setBestRecord,
    detectDefeatCause: detectDefeatCause,
    showIntroToast: showIntroToast,
    renderCampaignSelector: renderCampaignSelector,
    renderDifficultyPicker: renderDifficultyPicker,
    openCodexDialog: openCodexDialog,
  };
})();

if (typeof document !== 'undefined') {
  document.addEventListener('click', function (ev) {
    var id = ev.target && ev.target.id;
    if (id === 'btn-again' || id === 'btn-retry') {
      window.location.reload();
    }
  });
}

if (typeof module !== 'undefined') module.exports = { Screens: Screens };
