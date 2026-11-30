// Cinematic engine: letterboxed sequences with continuous multi-shot 3D stages,
// multi-keyframe camera direction (pos, look, fov, roll), per-sequence sky/fog/lighting
// grading, visual fade cuts, chapter title card, timed audio/shake cues, handheld battle
// motion, segmented progress UI, subtitles and historical cards.
//
// Browser global `Cinematics`; also guarded for Node tooling consistency.

var Cinematics = (function () {
  var active = null;
  var DEFAULT_FOV = 52;

  function easeInOut(u) {
    if (u <= 0) return 0;
    if (u >= 1) return 1;
    return u * u * (3 - 2 * u);
  }

  function lerp(a, b, t) {
    return a + (b - a) * t;
  }

  function el(id) {
    if (typeof document === 'undefined') return null;
    return document.getElementById(id);
  }

  function showCaption(caption) {
    var card = el('cine-caption');
    if (!card) return;
    if (!caption) {
      card.classList.add('hidden');
      return;
    }
    var tag = card.querySelector('.cine-caption-tag');
    var text = card.querySelector('.cine-caption-text');
    var source = card.querySelector('.cine-caption-source');
    if (tag) tag.textContent = caption.tag || '';
    if (text) text.textContent = caption.text || '';
    if (source) source.textContent = caption.source || '';
    card.classList.remove('hidden');
  }

  function showSubtitle(sub) {
    var box = el('cine-subtitle');
    if (!box) return;
    if (!sub) {
      box.classList.add('hidden');
      return;
    }
    var speaker = box.querySelector('.cine-speaker');
    var line = box.querySelector('.cine-line');
    if (speaker) speaker.textContent = sub.speaker ? sub.speaker + ':' : '';
    if (line) line.textContent = sub.text || '';
    box.classList.remove('hidden');
  }

  function setTopMeta(def) {
    var kickerEl = el('cine-seq-kicker');
    var titleEl = el('cine-seq-title');
    if (kickerEl) kickerEl.textContent = def && def.kicker ? def.kicker : '';
    if (titleEl) titleEl.textContent = def && def.title ? def.title : '';
  }

  function setTitleCard(def, visible) {
    var card = el('cine-title-card');
    if (!card) return;
    if (!def) {
      card.classList.remove('is-visible');
      card.classList.add('hidden');
      return;
    }
    var kEl = card.querySelector('.cine-title-kicker');
    var mEl = card.querySelector('.cine-title-main');
    var sEl = card.querySelector('.cine-title-sub');
    if (kEl) kEl.textContent = def.kicker || '';
    if (mEl) mEl.textContent = def.title || '';
    if (sEl) sEl.textContent = def.subtitle || '';
    if (visible) {
      card.classList.remove('hidden');
      card.classList.add('is-visible');
    } else {
      card.classList.remove('is-visible');
      card.classList.add('hidden');
    }
  }

  function updateTitleCard(stateObj) {
    var card = el('cine-title-card');
    if (!card) return;
    if (!stateObj || !stateObj.def || stateObj.shotIndex !== 0) {
      card.classList.remove('is-visible');
      card.classList.add('hidden');
      return;
    }
    var t = stateObj.shotTime || 0;
    if (t >= 0.18 && t < 3.45) {
      card.classList.remove('hidden');
      card.classList.add('is-visible');
    } else if (t >= 3.45 && t < 4.15) {
      card.classList.remove('is-visible');
    } else if (t >= 4.15) {
      card.classList.remove('is-visible');
      card.classList.add('hidden');
    }
  }

  function setFadeOpacity(alpha) {
    var fadeEl = el('cine-fade');
    if (!fadeEl || !fadeEl.style) return;
    var clamped = Math.max(0, Math.min(1, alpha || 0));
    fadeEl.style.opacity = clamped.toFixed(3);
  }

  function updateFade(stateObj, shot) {
    if (!stateObj || !shot) {
      setFadeOpacity(0);
      return;
    }
    var t = stateObj.shotTime || 0;
    var dur = shot.duration || 0;
    var inDur = stateObj.shotIndex === 0 ? 0.65 : 0.36;
    var fadeIn = t < inDur ? (1 - easeInOut(t / inDur)) * (stateObj.shotIndex === 0 ? 1.0 : 0.82) : 0;
    var fadeOut = 0;
    var isLast = stateObj.shotIndex >= stateObj.def.shots.length - 1;
    if (!isLast && dur > 1.2) {
      var rem = dur - t;
      if (rem >= 0 && rem < 0.24) {
        fadeOut = (1 - rem / 0.24) * 0.55;
      }
    }
    setFadeOpacity(Math.max(fadeIn, fadeOut));
  }

  function buildProgressTicks(def) {
    var ticksEl = el('cine-progress-ticks');
    if (!ticksEl || typeof document === 'undefined') return;
    ticksEl.innerHTML = '';
    if (!def || !def.shots || def.shots.length < 2) return;
    var total = def.shots.length;
    for (var i = 1; i < total; i++) {
      var tick = document.createElement('span');
      tick.className = 'cine-tick';
      tick.style.left = ((i / total) * 100).toFixed(2) + '%';
      ticksEl.appendChild(tick);
    }
  }

  function setOverlay(on) {
    var root = el('cinematic');
    if (root) root.classList.toggle('active', !!on);
  }

  function updateProgressUI(stateObj, u) {
    var stepEl = el('cine-step');
    var fillEl = el('cine-progress-fill');
    var nextBtn = el('btn-cine-next');
    if (!stateObj || !stateObj.def || !stateObj.def.shots) {
      if (stepEl) stepEl.textContent = '';
      if (fillEl) fillEl.style.width = '0%';
      if (nextBtn) nextBtn.textContent = 'Siguiente ▸';
      return;
    }
    var total = stateObj.def.shots.length;
    var idx = Math.max(0, Math.min(total - 1, stateObj.shotIndex));
    if (stepEl) stepEl.textContent = 'Plano ' + (idx + 1) + ' / ' + total;
    var overall = total > 0 ? ((idx + (u || 0)) / total) * 100 : 0;
    if (fillEl) fillEl.style.width = Math.max(0, Math.min(100, overall)).toFixed(1) + '%';
    if (nextBtn) {
      nextBtn.textContent = (idx >= total - 1) ? 'Continuar ▸' : 'Siguiente ▸';
    }
  }

  function cameraState(shot, u) {
    var keys = shot.camera || [];
    if (!keys.length) return null;
    var clampedU = Math.max(0, Math.min(1, u || 0));
    var a = keys[0];
    var b = keys[keys.length - 1];
    for (var i = 0; i < keys.length - 1; i++) {
      if (clampedU >= keys[i].t && clampedU <= keys[i + 1].t) {
        a = keys[i];
        b = keys[i + 1];
        break;
      }
    }
    var span = Math.max(1e-6, b.t - a.t);
    var k = easeInOut((clampedU - a.t) / span);
    var fovA = a.fov != null ? a.fov : DEFAULT_FOV;
    var fovB = b.fov != null ? b.fov : fovA;
    var rollA = a.roll != null ? a.roll : 0;
    var rollB = b.roll != null ? b.roll : rollA;
    return {
      pos: [
        lerp(a.pos[0], b.pos[0], k),
        lerp(a.pos[1], b.pos[1], k),
        lerp(a.pos[2], b.pos[2], k),
      ],
      look: [
        lerp(a.look[0], b.look[0], k),
        lerp(a.look[1], b.look[1], k),
        lerp(a.look[2], b.look[2], k),
      ],
      fov: lerp(fovA, fovB, k),
      roll: lerp(rollA, rollB, k),
    };
  }

  var _look = new THREE.Vector3();

  function applyCamera(camera, state, elapsed, shake, handheld) {
    if (!state || !camera) return;
    var t = elapsed || 0;
    var sx = 0;
    var sy = 0;
    var rollOffset = 0;
    if (handheld && t > 0) {
      // Multi-frequency organic handheld breathing & subtle camera weave.
      sx += Math.sin(t * 1.35) * 0.032 + Math.sin(t * 3.1) * 0.012;
      sy += Math.cos(t * 1.75) * 0.024 + Math.sin(t * 2.65) * 0.009;
      rollOffset += Math.sin(t * 1.15) * 0.0055;
    }
    if (shake && shake > 0.001) {
      sx += Math.sin(t * 37.0) * shake * 0.24 + Math.cos(t * 61.0) * shake * 0.08;
      sy += Math.cos(t * 43.0) * shake * 0.18 + Math.sin(t * 53.0) * shake * 0.06;
      rollOffset += Math.sin(t * 31.0) * shake * 0.018;
    }
    camera.position.set(state.pos[0] + sx, state.pos[1] + sy, state.pos[2]);
    _look.set(state.look[0], state.look[1], state.look[2]);
    camera.lookAt(_look);
    var totalRoll = (state.roll || 0) + rollOffset;
    if (Math.abs(totalRoll) > 1e-5 && typeof camera.rotateZ === 'function') {
      camera.rotateZ(totalRoll);
    }
    if (state.fov != null && typeof camera.fov === 'number' && Math.abs(camera.fov - state.fov) > 1e-4) {
      camera.fov = state.fov;
      if (typeof camera.updateProjectionMatrix === 'function') camera.updateProjectionMatrix();
    }
  }

  function restoreFov(stateObj) {
    if (!stateObj || !stateObj.ctx || !stateObj.ctx.camera) return;
    var cam = stateObj.ctx.camera;
    if (typeof cam.fov === 'number') {
      cam.fov = stateObj.savedFov || 75;
      if (typeof cam.updateProjectionMatrix === 'function') cam.updateProjectionMatrix();
    }
  }

  function findSceneLights(scene) {
    var result = { sun: null, hemi: null };
    if (!scene || !Array.isArray(scene.children)) return result;
    for (var i = 0; i < scene.children.length; i++) {
      var child = scene.children[i];
      if (!result.sun && child && child.isDirectionalLight) result.sun = child;
      if (!result.hemi && child && child.isHemisphereLight) result.hemi = child;
    }
    return result;
  }

  function snapshotLighting(scene) {
    var lights = findSceneLights(scene);
    var snap = {};
    if (lights.sun) {
      snap.sun = lights.sun;
      snap.sunColor = lights.sun.color && lights.sun.color.clone ? lights.sun.color.clone() : null;
      snap.sunIntensity = lights.sun.intensity;
      snap.sunPos = lights.sun.position && lights.sun.position.clone ? lights.sun.position.clone() : null;
    }
    if (lights.hemi) {
      snap.hemi = lights.hemi;
      snap.hemiSky = lights.hemi.color && lights.hemi.color.clone ? lights.hemi.color.clone() : null;
      snap.hemiGround = lights.hemi.groundColor && lights.hemi.groundColor.clone ? lights.hemi.groundColor.clone() : null;
      snap.hemiIntensity = lights.hemi.intensity;
    }
    return snap;
  }

  function applyLighting(scene, cfg) {
    if (!scene || !cfg) return;
    var lights = findSceneLights(scene);
    if (lights.sun) {
      if (cfg.sunColor != null && lights.sun.color && lights.sun.color.setHex) {
        lights.sun.color.setHex(cfg.sunColor);
      }
      if (cfg.sunIntensity != null) lights.sun.intensity = cfg.sunIntensity;
      if (cfg.sunPos && lights.sun.position && lights.sun.position.set) {
        lights.sun.position.set(cfg.sunPos[0], cfg.sunPos[1], cfg.sunPos[2]);
      }
    }
    if (lights.hemi) {
      if (cfg.hemiSky != null && lights.hemi.color && lights.hemi.color.setHex) {
        lights.hemi.color.setHex(cfg.hemiSky);
      }
      if (cfg.hemiGround != null && lights.hemi.groundColor && lights.hemi.groundColor.setHex) {
        lights.hemi.groundColor.setHex(cfg.hemiGround);
      }
      if (cfg.hemiIntensity != null) lights.hemi.intensity = cfg.hemiIntensity;
    }
  }

  function restoreLighting(stateObj) {
    if (!stateObj || !stateObj.savedLights) return;
    var snap = stateObj.savedLights;
    if (snap.sun) {
      if (snap.sunColor && snap.sun.color && snap.sun.color.copy) snap.sun.color.copy(snap.sunColor);
      if (snap.sunIntensity != null) snap.sun.intensity = snap.sunIntensity;
      if (snap.sunPos && snap.sun.position && snap.sun.position.copy) snap.sun.position.copy(snap.sunPos);
    }
    if (snap.hemi) {
      if (snap.hemiSky && snap.hemi.color && snap.hemi.color.copy) snap.hemi.color.copy(snap.hemiSky);
      if (snap.hemiGround && snap.hemi.groundColor && snap.hemi.groundColor.copy) snap.hemi.groundColor.copy(snap.hemiGround);
      if (snap.hemiIntensity != null) snap.hemi.intensity = snap.hemiIntensity;
    }
  }

  function applyAtmosphere(scene, atmo) {
    if (!scene || !atmo) return;
    if (atmo.bg != null) scene.background = new THREE.Color(atmo.bg);
    if (atmo.fogColor != null && typeof THREE.Fog === 'function') {
      scene.fog = new THREE.Fog(atmo.fogColor, atmo.fogNear || 20, atmo.fogFar || 120);
    }
  }

  function restoreAtmosphere(stateObj) {
    if (!stateObj || !stateObj.ctx || !stateObj.ctx.scene) return;
    stateObj.ctx.scene.background = stateObj.savedBg || null;
    stateObj.ctx.scene.fog = stateObj.savedFog || null;
  }

  function fireShotCues(stateObj, shot) {
    if (!stateObj || !shot || !Array.isArray(shot.cues)) return;
    for (var i = 0; i < shot.cues.length; i++) {
      if (stateObj.firedCues[i]) continue;
      var cue = shot.cues[i];
      if (!cue || stateObj.shotTime < cue.t) continue;
      stateObj.firedCues[i] = true;
      if (cue.shake) addCineShake(cue.shake);
      if (stateObj.ctx && typeof stateObj.ctx.onCue === 'function') {
        stateObj.ctx.onCue(cue, shot, stateObj.shotIndex);
      } else if (cue.audio && typeof sfx !== 'undefined' && sfx && typeof sfx[cue.audio] === 'function') {
        try { sfx[cue.audio](); } catch (e) { /* audio non-critical */ }
      }
    }
  }

  // --- Sequences ----------------------------------------------------------
  var SEQUENCES = {
    // The destruction of the opium, Zhenkou beach (Humen), 3–25 June 1839.
    'humen-1839': {
      id: 'humen-1839',
      kicker: 'Prólogo · 3 – 25 de junio de 1839',
      title: 'La Destrucción del Opio en Humen',
      subtitle: 'Playa de Zhenkou, Humen · Comisario Imperial Lin Zexu',
      atmosphere: { bg: 0xdfb988, fogColor: 0xd9b88c, fogNear: 28, fogFar: 138 },
      lighting: {
        sunColor: 0xffd79e,
        sunIntensity: 1.32,
        sunPos: [34, 24, -36],
        hemiSky: 0xffe4bd,
        hemiGround: 0xa67c4e,
        hemiIntensity: 0.78,
      },
      handheld: false,
      shots: [
        {
          duration: 16.5,
          camera: [
            { t: 0, pos: [14.5, 6.2, -26], look: [0, 1.5, -10.5], fov: 50 },
            { t: 0.5, pos: [1.5, 4.5, -22.8], look: [0, 1.4, -10.8], fov: 47 },
            { t: 1, pos: [-11.5, 4.2, -23], look: [0, 1.4, -10.5], fov: 45 },
          ],
          caption: {
            tag: 'Humen (Zhenkou) · 3 de junio de 1839',
            text: 'El comisario imperial Lin Zexu ordena destruir el opio entregado por el superintendente Charles Elliot. En vez de quemarlo —lo que dejaba residuos recuperables—, 500 obreros lo disuelven en fosas de piedra y madera (~45 × 23 m) con agua de mar, sal y cal viva, vaciándolas con la marea baja.',
            source: 'MIT Visualizing Cultures · Archivo Qing (Lin Zexu) · Wikipedia',
          },
          subtitle: {
            speaker: 'Comisario Lin Zexu',
            text: 'Ni una sola caja regresará intacta al mar. Que la sal, la cal viva y la marea borren este veneno de nuestras costas.',
          },
          voiceKey: 'cine-1839-0',
          narration: 'Tres de junio de mil ochocientos treinta y nueve. En la playa de Zhenkou, en Humen, el comisario Lin Zexu ordena disolver el opio confiscado con sal y cal viva. Ni una sola caja regresará intacta al mar.',
          audio: 'waveHorn',
          stage: function (ctx) { return Scenes.opiumDestruction(ctx); },
        },
        {
          duration: 17.5,
          camera: [
            { t: 0, pos: [-8.2, 2.3, -18.2], look: [0, 0.9, -13.2], fov: 43 },
            { t: 1, pos: [7.4, 2.5, -17.6], look: [0, 0.9, -13.2], fov: 40 },
          ],
          caption: {
            tag: '23 días de cal viva (3 – 25 de junio de 1839)',
            text: 'Entre el 3 y el 25 de junio se disolvieron 19.187 cajas y 2.119 sacos de opio: 2.376.254 jin (entre 1.150 y 1.400 toneladas métricas, más de 2,3 millones de libras). La reacción exotérmica de la cal hervía el agua ante testigos chinos y extranjeros.',
            source: 'MIT Visualizing Cultures · Destruction of opium at Humen (1839)',
          },
          subtitle: {
            speaker: 'Maestro Xu',
            text: 'Durante veintitrés días el agua hierve con la cal viva; los obreros remueven las fosas antes de alzar la compuerta.',
          },
          voiceKey: 'cine-1839-1',
          narration: 'Durante veintitrés días, del tres al veinticinco de junio, quinientos obreros disolvieron diecinueve mil ciento ochenta y siete cajas y dos mil ciento diecinueve sacos de opio: más de mil ciento cincuenta toneladas neutralizadas con cal viva ante testigos extranjeros.',
        },
        {
          duration: 13.6,
          camera: [
            { t: 0, pos: [-4.4, 2.4, -10.8], look: [0, 2.1, -5.0], fov: 40 },
            { t: 1, pos: [3.6, 2.5, -10.2], look: [0, 2.1, -5.0], fov: 37 },
          ],
          caption: {
            tag: 'De Humen a Chuenpi · 7 de enero de 1841',
            text: 'Londres responde enviando su expedición naval. El 7 de enero de 1841, en la Segunda Batalla de Chuenpi, los británicos toman los fuertes exteriores de Shajiao y Dajiao; debuta en combate el vapor de hierro Nemesis (teniente W. H. Hall), cuyos cohetes Congreve destruyen 11 juncos de guerra.',
            source: 'Royal Museums Greenwich · Second Battle of Chuenpi (7 ene 1841)',
          },
          subtitle: {
            speaker: 'Sargento Chen',
            text: 'Desde el pabellón, el comisario vigiló cada carga. Año y medio después respondieron los barcos de hierro en Shajiao y Dajiao.',
          },
          voiceKey: 'cine-1839-2',
          narration: 'Desde el pabellón, el comisario vigiló cada carga. El siete de enero de mil ochocientos cuarenta y uno, el vapor de hierro Némesis debutó en Chuenpi destruyendo once juncos y tomando Shajiao y Dajiao.',
        },
        {
          duration: 13.0,
          camera: [
            { t: 0, pos: [-2.5, 2.8, -21], look: [0, 1.6, -62], fov: 46 },
            { t: 1, pos: [3.0, 5.2, -31], look: [0, 1.5, -66], fov: 52 },
          ],
          caption: {
            tag: '20 meses después · Rumbo al Bogue',
            text: 'Tras rechazar Londres y el emperador Daoguang la Convención de Chuenpi, la escuadra del comodoro Sir Gordon Bremer avanza hacia los fuertes interiores de Humen. Veinte meses y veintitrés días separan el 3 de junio de 1839 del asalto final del 26 de febrero de 1841.',
            source: 'First Opium War · Convention of Chuenpi / Battle of the Bogue',
          },
          voiceKey: 'cine-1839-3',
          narration: 'Veinte meses y veintitrés días separan la destrucción del opio del asalto final a la bocana de Humen. Rechazada la tregua de Chuenpi, la escuadra avanza hacia nuestra batería de Weiyuan.',
          audio: 'cannon',
          cues: [
            { t: 4.8, audio: 'cannon', shake: 0.16 },
          ],
        },
      ],
    },

    // The squadron forces the strait, 23 February 1841.
    'humen-squadron': {
      id: 'humen-squadron',
      kicker: 'Acto II · 23 de febrero de 1841',
      title: 'La Escuadra en el Bogue',
      subtitle: 'HEIC Nemesis y las pinazas fuerzan el paso de Anunghoy',
      atmosphere: { bg: 0x5c7285, fogColor: 0x627789, fogNear: 26, fogFar: 145 },
      lighting: {
        sunColor: 0xcfe2f5,
        sunIntensity: 0.94,
        sunPos: [-42, 30, -18],
        hemiSky: 0x8ea8c0,
        hemiGround: 0x354756,
        hemiIntensity: 0.72,
      },
      handheld: true,
      shots: [
        {
          duration: 14.0,
          camera: [
            { t: 0, pos: [-13.5, 6.2, -12], look: [0, 2.4, -38], fov: 54, roll: -0.015 },
            { t: 1, pos: [9.5, 4.8, -17], look: [0, 2.4, -38], fov: 47, roll: 0.015 },
          ],
          caption: {
            tag: '23 de febrero de 1841 · Boca del Tigre',
            text: 'La escuadra británica (navíos HMS Blenheim de 74 cañones y Melville de 72, fragatas Calliope, Samarang, Herald y Alligator, corbeta Modeste, Sulphur y vapores Nemesis, Madagascar y Queen) embiste la bocana contra 30 juncos de guerra, más de 506 piezas y unos 2.000 defensores en Wangtong y Anunghoy.',
            source: 'London Gazette n.º 19987 (11 jun 1841) · Battle of the Bogue',
          },
          subtitle: {
            speaker: 'Vigía de Anunghoy',
            text: '¡Vela y humo en la garganta del río! El vapor de hierro Nemesis embiste la cadena del Bogue.',
          },
          voiceKey: 'cine-squadron-0',
          narration: 'Veintitrés de febrero de mil ochocientos cuarenta y uno. Doce buques británicos, encabezados por los navíos Blenheim y Melville y el vapor de hierro Némesis, fuerzan la bocana contra treinta juncos chinos.',
          audio: 'waveHorn',
          cues: [
            { t: 2.4, audio: 'rocketLaunch', shake: 0.14 },
            { t: 4.5, audio: 'explosion', shake: 0.25 },
            { t: 7.2, audio: 'cannon', shake: 0.22 },
            { t: 9.8, audio: 'rocketLaunch', shake: 0.14 },
          ],
          stage: function (ctx) { return Scenes.squadronApproach(ctx); },
        },
        {
          duration: 13.6,
          camera: [
            { t: 0, pos: [-18.5, 6.2, -21], look: [0, 2.4, -34], fov: 48, roll: 0.018 },
            { t: 0.5, pos: [-15.5, 6.4, -33], look: [0, 2.4, -33], fov: 46, roll: 0.005 },
            { t: 1, pos: [-12.5, 5.8, -44], look: [-0.5, 2.3, -31], fov: 45, roll: -0.014 },
          ],
          caption: {
            tag: 'El paso posterior de Anunghoy',
            text: 'El capitán Thomas Herbert y el plenipotenciario Charles Elliot navegan en el Nemesis (teniente W. H. Hall) hacia la espalda de Anunghoy con pinazas del Calliope, Samarang, Herald y Alligator. Asaltan una batería enmascarada de 20 cañones (e inutilizan otros 60 desmontados): 20–30 bajas chinas y cero bajas británicas.',
            source: 'London Gazette n.º 19987 (11 jun 1841) · parte del cap. T. Herbert',
          },
          subtitle: {
            speaker: 'Almirante Guan Tianpei',
            text: 'Sus ruedas remontan la corriente sin viento y lanzan cohetes incendiarios. ¡Asegurad la batería de retaguardia!',
          },
          voiceKey: 'cine-squadron-1',
          narration: 'Sin depender del viento, el Némesis remonta el paso posterior de Anunghoy con cohetes incendiarios e inutiliza ochenta piezas de la batería enmascarada sin sufrir una sola baja británica.',
          audio: 'cannon',
          cues: [
            { t: 1.8, audio: 'rocketLaunch', shake: 0.16 },
            { t: 4.2, audio: 'explosion', shake: 0.28 },
            { t: 7.4, audio: 'cannon', shake: 0.24 },
          ],
        },
      ],
    },

    // The rear assault, 26 February 1841, 11:00–13:30.
    'humen-assault': {
      id: 'humen-assault',
      kicker: 'Acto III · 26 de febrero de 1841 · 11:00 – 13:30',
      title: 'El Asalto por la Retaguardia',
      subtitle: 'Anunghoy y Wangtong Norte · Almirante Guan Tianpei',
      atmosphere: { bg: 0x523426, fogColor: 0x5a3928, fogNear: 18, fogFar: 105 },
      lighting: {
        sunColor: 0xff9e5e,
        sunIntensity: 1.20,
        sunPos: [26, 24, 34],
        hemiSky: 0xd99268,
        hemiGround: 0x452d22,
        hemiIntensity: 0.66,
      },
      handheld: true,
      shots: [
        {
          duration: 14.8,
          camera: [
            { t: 0, pos: [5.5, 2.4, 14.5], look: [0, 2.6, 0.2], fov: 52, roll: -0.02 },
            { t: 1, pos: [-5.5, 3.0, 9.8], look: [0, 2.6, 0.2], fov: 46, roll: 0.02 },
          ],
          caption: {
            tag: '26 de febrero de 1841 · 11:00 – 13:20',
            text: 'Tras horas de calma chicha, a las 11:00 sopla la brisa y los navíos HMS Blenheim (74) y HMS Melville (72) arrasan los parapetos de Anunghoy. A las 13:20, el capitán Sir Humphrey Fleming Senhouse desembarca en la batería sur con unos 300 Royal Marines y marineros; a las 13:30 las fortificaciones caen.',
            source: 'London Gazette n.º 19987 (11 jun 1841) · parte de Sir H. F. Senhouse',
          },
          subtitle: {
            speaker: 'Sargento Chen',
            text: '¡Las hojas del portón ceden bajo los hachazos! ¡Cerrad la brecha en la puerta norte!',
          },
          voiceKey: 'cine-assault-0',
          narration: 'Veintiséis de febrero de mil ochocientos cuarenta y uno. A las once el Blenheim y el Melville abren fuego cerrado sobre Anunghoy; a la una y veinte el capitán Senhouse desembarca con trescientos marines y el portón cede.',
          audio: 'cannon',
          cues: [
            { t: 1.8, audio: 'enemyShot', shake: 0.14 },
            { t: 3.6, audio: 'explosion', shake: 0.34 },
            { t: 6.2, audio: 'enemyShot', shake: 0.14 },
            { t: 8.8, audio: 'cannon', shake: 0.30 },
            { t: 11.8, audio: 'explosion', shake: 0.26 },
          ],
          stage: function (ctx) { return Scenes.rearAssault(ctx); },
        },
        {
          duration: 12.5,
          camera: [
            { t: 0, pos: [-13.5, 4.8, 10.5], look: [-2.5, 3.3, 0.8], fov: 48, roll: 0.025 },
            { t: 1, pos: [-5.0, 6.2, 7.6], look: [-1.5, 3.5, 0.5], fov: 44, roll: -0.015 },
          ],
          caption: {
            tag: '13:30 · El asalto del mayor T. S. Pratt',
            text: 'Desde los vapores Nemesis y Madagascar, el mayor Thomas Simson Pratt (26.º Cameronians) desembarca 1.037 soldados en Wangtong Norte: regimientos 26.º y 49.º, 37.º de Infantería Nativa de Madrás, Voluntarios de Bengala y Royal Marines. El mayor Johnstone guía las escalas y el capitán Ellis fuerza la puerta.',
            source: 'London Gazette n.º 19987 (11 jun 1841) · despacho del mayor T. S. Pratt',
          },
          subtitle: {
            speaker: 'Maestro Xu',
            text: 'Apoyan las escalas de bambú contra el granito mientras las balas barren el parapeto.',
          },
          voiceKey: 'cine-assault-1',
          narration: 'A la una y media, mil treinta y siete soldados al mando del mayor Thomas Simson Pratt trepan las escalas contra el granito de Wangtong mientras la artillería naval barre el parapeto.',
          audio: 'explosion',
          cues: [
            { t: 1.6, audio: 'enemyShot', shake: 0.16 },
            { t: 4.4, audio: 'cannon', shake: 0.30 },
            { t: 7.2, audio: 'explosion', shake: 0.28 },
          ],
        },
        {
          duration: 13.2,
          camera: [
            { t: 0, pos: [-2.1, 5.1, 3.6], look: [0, 5.35, -0.7], fov: 40, roll: -0.01 },
            { t: 1, pos: [0.9, 5.4, 2.4], look: [0, 5.35, -0.7], fov: 34, roll: 0.008 },
          ],
          caption: {
            tag: 'Almirante Guan Tianpei (关天培, 1781–1841)',
            text: 'Comandante en jefe naval de Guangdong. Con unos 400 defensores en las baterías de Anunghoy (Jingyuan/Weiyuan), rechaza retirarse, confía su sello imperial de almirante (提督大印) a un soldado para el emperador Daoguang y cae en la puerta tras recibir más de una decena de heridas (bayoneta en el pecho según el parte británico).',
            source: 'Archivo Qing · London Gazette (1841) · Guan Tianpei',
          },
          subtitle: {
            speaker: 'Almirante Guan Tianpei',
            text: 'Lleva mi sello al emperador. Yo juré guardar estas baterías con mi vida; no daré un paso atrás.',
          },
          voiceKey: 'cine-assault-2',
          narration: 'Lleva mi sello al emperador. Yo, Guan Tianpei, juré guardar estas baterías con mi vida; rendirse sería traición. No daré un paso atrás.',
          cues: [
            { t: 1.2, audio: 'cannon', shake: 0.22 },
            { t: 5.5, audio: 'enemyShot', shake: 0.12 },
            { t: 9.2, audio: 'explosion', shake: 0.24 },
          ],
        },
      ],
    },

    // The fort is taken: the honest historical ending.
    'humen-fall': {
      id: 'humen-fall',
      kicker: 'Epílogo · 26 – 27 de febrero de 1841',
      title: 'La Caída de Humen',
      subtitle: 'Salva de honor del HMS Blenheim y campana en silencio',
      atmosphere: { bg: 0x2f2d44, fogColor: 0x38344c, fogNear: 24, fogFar: 130 },
      lighting: {
        sunColor: 0xffaa70,
        sunIntensity: 0.80,
        sunPos: [-36, 16, 28],
        hemiSky: 0x7a7da8,
        hemiGround: 0x3b2c2a,
        hemiIntensity: 0.64,
      },
      handheld: false,
      shots: [
        {
          duration: 15.4,
          camera: [
            { t: 0, pos: [-2.8, 2.5, 16.5], look: [-1.0, 2.1, 6.2], fov: 48 },
            { t: 1, pos: [5.2, 3.1, 13.5], look: [-1.0, 2.1, 6.2], fov: 43 },
          ],
          caption: {
            tag: 'Balance del 26 de febrero de 1841',
            text: 'Los británicos capturan 339 piezas de artillería ese día (167 en Wangtong) y sufren solo 5 heridos, sin muertos en el asalto principal. Las fuerzas Qing pierden más de 500 hombres entre muertos y heridos —incluidos Guan Tianpei y unos 400 defensores— y 1.300 se rinden en Wangtong.',
            source: 'London Gazette n.º 19987 (11 jun 1841) · Battle of the Bogue',
          },
          subtitle: {
            speaker: 'Maestro Xu',
            text: 'Cañones de bronce clavados sobre sus cureñas rotas; la campana de Humen enmudece bajo otro pabellón.',
          },
          voiceKey: 'cine-fall-0',
          narration: 'Cayeron trescientas treinta y nueve piezas de artillería, más de quinientos defensores muertos o heridos y mil trescientos prisioneros frente a solo cinco heridos británicos. La campana de Humen enmudece bajo otro pabellón.',
          audio: 'cannon',
          cues: [
            { t: 0.9, audio: 'bellToll' },
            { t: 6.8, audio: 'bellToll' },
          ],
          stage: function (ctx) { return Scenes.theFall(ctx); },
        },
        {
          duration: 14.2,
          camera: [
            { t: 0, pos: [6.4, 3.8, 15.2], look: [-1.4, 4.95, 0.8], fov: 50 },
            { t: 1, pos: [-4.4, 6.0, 13.6], look: [-1.4, 4.95, 0.8], fov: 50 },
          ],
          caption: {
            tag: '27 de febrero de 1841 · Salva de minuto',
            text: 'Al día siguiente, la familia de Guan Tianpei reclama su cadáver; el capitán Senhouse ordena despedirlo desde el navío de línea HMS Blenheim (74 cañones) con una salva de honor minuto a minuto. La campana capturada por Senhouse en Humen fue donada por su viuda en 1844 a St Mary’s Church, Gosforth (Northumberland).',
            source: 'Battle of the Bogue · Guan Tianpei · St Mary’s Church, Gosforth',
          },
          subtitle: {
            speaker: 'Parte naval del HMS Blenheim',
            text: 'Salva de honor minuto a minuto por el valiente almirante Guan Tianpei, caído frente a su batería.',
          },
          voiceKey: 'cine-fall-1',
          narration: 'El veintisiete de febrero, la familia del almirante Guan Tianpei reclamó su cuerpo, y el navío de línea británico Blenheim, de setenta y cuatro cañones, lo despidió con una salva de honor minuto a minuto.',
          cues: [
            { t: 1.4, audio: 'cannon', shake: 0.12 },
            { t: 4.6, audio: 'bellToll' },
            { t: 8.4, audio: 'cannon', shake: 0.10 },
          ],
        },
        {
          duration: 17.4,
          camera: [
            { t: 0, pos: [4.8, 6.8, 11.0], look: [0, 1.8, -44], fov: 50 },
            { t: 0.5, pos: [1.8, 8.6, 13.5], look: [0, 1.8, -46], fov: 54 },
            { t: 1, pos: [0, 10.4, 16.5], look: [0, 1.6, -48], fov: 57 },
          ],
          caption: {
            tag: 'Cantón (1841) y Tratado de Nankín (29 ago 1842)',
            text: 'Con el río abierto, el 27 de mayo de 1841 Cantón paga 6 millones de dólares de plata de rescate ante el mayor general Sir Hugh Gough. El 29 de agosto de 1842, a bordo del HMS Cornwallis, se firma el Tratado de Nankín: cesión perpetua de Hong Kong, 21 millones de dólares en indemnizaciones y apertura de cinco puertos (Cantón, Shanghái, Ningbo, Fuzhou y Xiamen).',
            source: 'Treaty of Nanking (29 ago 1842) · Ransom of Canton (27 may 1841)',
          },
          subtitle: {
            speaker: 'Maestro Xu',
            text: 'Las murallas de Humen cayeron en un día, pero su memoria permaneció intacta en la piedra.',
          },
          voiceKey: 'cine-fall-2',
          narration: 'Cantón pagó seis millones de dólares de rescate en mayo de mil ochocientos cuarenta y uno. El veintinueve de agosto de mil ochocientos cuarenta y dos, el Tratado de Nankín cedió Hong Kong y abrió cinco puertos, pero la memoria de Humen permanece en la piedra.',
          cues: [
            { t: 1.2, audio: 'bellToll' },
            { t: 6.5, audio: 'cannon', shake: 0.08 },
          ],
        },
      ],
    },
  };

  // --- Player -------------------------------------------------------------
  function start(id, ctx) {
    var def = SEQUENCES[id];
    if (!def) return false;
    stop();
    var cam = ctx && ctx.camera;
    var scn = ctx && ctx.scene;
    var savedFov = (cam && typeof cam.fov === 'number') ? cam.fov : 75;
    var savedBg = (scn && scn.background && typeof scn.background.clone === 'function')
      ? scn.background.clone()
      : (scn ? scn.background : null);
    var savedFog = (scn && scn.fog && typeof scn.fog.clone === 'function')
      ? scn.fog.clone()
      : (scn ? scn.fog : null);
    var savedLights = snapshotLighting(scn);

    active = {
      def: def,
      ctx: ctx || {},
      savedFov: savedFov,
      savedBg: savedBg,
      savedFog: savedFog,
      savedLights: savedLights,
      shotIndex: -1,
      shotTime: 0,
      stageTime: 0,
      stage: null,
      waiting: false,
      elapsed: 0,
      shake: 0,
      firedCues: {},
    };
    if (scn && def.atmosphere) applyAtmosphere(scn, def.atmosphere);
    if (scn && def.lighting) applyLighting(scn, def.lighting);
    setTopMeta(def);
    setTitleCard(def, false);
    buildProgressTicks(def);
    setOverlay(true);
    nextShot();
    return true;
  }

  function nextShot() {
    if (!active) return;
    active.shotIndex++;
    active.shotTime = 0;
    active.firedCues = {};
    if (active.shotIndex >= active.def.shots.length) {
      finish();
      return;
    }
    var shot = active.def.shots[active.shotIndex];
    showCaption(shot.caption || null);
    showSubtitle(shot.subtitle || null);
    updateProgressUI(active, 0);
    updateTitleCard(active);
    updateFade(active, shot);
    blurCineButtons();

    // Keep previous 3D stage alive across shots unless this shot supplies a new stage!
    if (shot.stage && active.ctx.scene) {
      if (active.stage && active.stage.dispose) active.stage.dispose();
      active.stage = shot.stage(active.ctx);
      active.stageTime = 0;
      if (active.stage && active.stage.group && active.ctx.scene) {
        active.ctx.scene.add(active.stage.group);
      }
    }

    applyCamera(active.ctx.camera, cameraState(shot, 0), active.elapsed, active.shake, false);
    if (active.ctx && typeof active.ctx.onShot === 'function') {
      active.ctx.onShot(shot, active.shotIndex);
    }
  }

  function blurCineButtons() {
    var nb = el('btn-cine-next');
    var sb = el('btn-cine-skip');
    if (nb && typeof nb.blur === 'function') nb.blur();
    if (sb && typeof sb.blur === 'function') sb.blur();
  }

  function teardownUI() {
    showCaption(null);
    showSubtitle(null);
    setTitleCard(null, false);
    setTopMeta(null);
    setFadeOpacity(0);
    updateProgressUI(null, 0);
    buildProgressTicks(null);
    blurCineButtons();
    setOverlay(false);
  }

  function finish() {
    var prev = active;
    var ctx = prev ? prev.ctx : null;
    if (prev && prev.stage && prev.stage.dispose) prev.stage.dispose();
    active = null;
    restoreFov(prev);
    restoreAtmosphere(prev);
    restoreLighting(prev);
    teardownUI();
    if (ctx && typeof ctx.onEnd === 'function') ctx.onEnd();
  }

  function stop() {
    if (!active) return;
    var prev = active;
    if (prev.stage && prev.stage.dispose) prev.stage.dispose();
    active = null;
    restoreFov(prev);
    restoreAtmosphere(prev);
    restoreLighting(prev);
    teardownUI();
  }

  function isActive() {
    return !!active;
  }

  function addCineShake(amount) {
    if (!active) return;
    active.shake = Math.min(1.5, Math.max(active.shake || 0, amount || 0.25));
  }

  function update(dt) {
    if (!active) return false;
    var shot = active.def.shots[active.shotIndex];
    if (!shot) { finish(); return false; }
    active.shotTime += dt;
    active.stageTime += dt;
    active.elapsed += dt;
    active.shake = Math.max(0, (active.shake || 0) - dt * 1.8);

    fireShotCues(active, shot);

    var u = shot.duration > 0 ? Math.min(1, active.shotTime / shot.duration) : 1;
    applyCamera(active.ctx.camera, cameraState(shot, u), active.elapsed, active.shake, !!active.def.handheld);
    updateProgressUI(active, u);
    updateTitleCard(active);
    updateFade(active, shot);

    if (active.stage && active.stage.update) active.stage.update(active.stageTime, dt);

    if (u >= 1) {
      var last = active.shotIndex >= active.def.shots.length - 1;
      if (last && active.ctx.waitForInput) {
        active.waiting = true;
        showSubtitle({ speaker: '', text: active.ctx.continueText || 'Pulsa para continuar' });
        return true;
      }
      nextShot();
    }
    return true;
  }

  // Called from a click or a key press while the engine waits for input.
  function confirm() {
    if (!active || !active.waiting) return false;
    active.waiting = false;
    showSubtitle(null);
    finish();
    return true;
  }

  function advanceOrConfirm() {
    if (!active) return false;
    if (active.waiting) return confirm();
    // Require at least 0.35s on current shot so start click/key doesn't double-skip.
    if (active.shotTime < 0.35) return false;
    nextShot();
    return true;
  }

  function skip() {
    if (!active) return false;
    finish();
    return true;
  }

  return {
    start: start,
    stop: stop,
    update: update,
    confirm: confirm,
    advanceOrConfirm: advanceOrConfirm,
    skip: skip,
    addCineShake: addCineShake,
    isActive: isActive,
    cameraState: cameraState,
    SEQUENCES: SEQUENCES,
  };
})();

if (typeof module !== 'undefined') module.exports = Cinematics;
