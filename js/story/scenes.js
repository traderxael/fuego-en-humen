// 3D staging for the cinematics: Blender-crafted PBR .glb landmarks paired with
// 52-bone rigged GLB soldiers & commanders armed via RightHand weapon mounts,
// animated wave-vertex seas, sculpted Pearl River cliffs, true 3D Congreve rockets,
// flickering firelight, volumetric particle plumes and shockwave shake.
//
// Browser global `Scenes`; also guarded for Node tooling consistency.

var Scenes = (function () {
  var MODEL_URLS = {
    opium: 'assets/models/cinematics/humen-1839-opium.glb',
    squadron: 'assets/models/cinematics/humen-squadron-bogue.glb',
    assault: 'assets/models/cinematics/humen-assault-breach.glb',
    fall: 'assets/models/cinematics/humen-fall-memorial.glb',
  };

  var modelCache = {};
  var pendingCallbacks = {};

  function mat(color, opts) {
    opts = opts || {};
    return new THREE.MeshStandardMaterial({
      color: color,
      roughness: opts.roughness != null ? opts.roughness : 0.9,
      metalness: opts.metalness != null ? opts.metalness : 0.0,
      flatShading: opts.flat !== false,
      transparent: !!opts.transparent,
      opacity: opts.opacity != null ? opts.opacity : 1,
      emissive: opts.emissive || 0x000000,
      emissiveIntensity: opts.emissiveIntensity != null ? opts.emissiveIntensity : 1,
    });
  }

  function box(w, h, d, color, x, y, z, opts) {
    var m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat(color, opts));
    m.position.set(x || 0, y || 0, z || 0);
    m.castShadow = opts && opts.castShadow === false ? false : true;
    m.receiveShadow = true;
    return m;
  }

  function plane(w, h, color, x, y, z, opts) {
    var m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat(color, opts));
    m.rotation.x = -Math.PI / 2;
    m.position.set(x || 0, y || 0, z || 0);
    m.receiveShadow = true;
    return m;
  }

  // Subdivided sea surface with animated vertex waves (disposed cleanly with its stage).
  function createAnimatedSea(w, d, segX, segZ, color, y, z, opts) {
    opts = opts || {};
    var geo = new THREE.PlaneGeometry(w, d, segX || 28, segZ || 20);
    var posAttr = geo.attributes && geo.attributes.position ? geo.attributes.position : null;
    var baseX = null;
    var baseY = null;
    if (posAttr) {
      baseX = new Float32Array(posAttr.count);
      baseY = new Float32Array(posAttr.count);
      for (var i = 0; i < posAttr.count; i++) {
        baseX[i] = posAttr.getX(i);
        baseY[i] = posAttr.getY(i);
      }
    }
    var m = new THREE.Mesh(geo, mat(color, {
      roughness: opts.roughness != null ? opts.roughness : 0.30,
      metalness: opts.metalness != null ? opts.metalness : 0.08,
      flat: opts.flat != null ? opts.flat : true,
      transparent: opts.transparent !== false,
      opacity: opts.opacity != null ? opts.opacity : 0.92,
    }));
    m.rotation.x = -Math.PI / 2;
    m.position.set(0, y || 0, z || 0);
    m.receiveShadow = true;
    m.userData.seaAnim = {
      baseX: baseX,
      baseY: baseY,
      amp: opts.amp != null ? opts.amp : 0.14,
      speed: opts.speed != null ? opts.speed : 1.4,
      basePosY: y || 0,
    };
    return m;
  }

  function updateAnimatedSea(seaMesh, t) {
    if (!seaMesh || !seaMesh.userData || !seaMesh.userData.seaAnim) return;
    var anim = seaMesh.userData.seaAnim;
    var posAttr = seaMesh.geometry && seaMesh.geometry.attributes && seaMesh.geometry.attributes.position;
    if (!posAttr || !anim.baseX || !anim.baseY) {
      seaMesh.position.y = anim.basePosY + Math.sin(t * anim.speed) * anim.amp * 0.4;
      return;
    }
    var amp = anim.amp;
    var sp = anim.speed;
    for (var i = 0; i < posAttr.count; i++) {
      var bx = anim.baseX[i];
      var by = anim.baseY[i];
      var wave =
        Math.sin(bx * 0.085 + t * sp) * amp +
        Math.cos(by * 0.11 - t * sp * 0.82) * amp * 0.65 +
        Math.sin((bx + by) * 0.055 + t * sp * 1.25) * amp * 0.35;
      posAttr.setZ(i, wave);
    }
    posAttr.needsUpdate = true;
    if (typeof seaMesh.geometry.computeVertexNormals === 'function') {
      seaMesh.geometry.computeVertexNormals();
    }
  }

  // Sculpted low-poly coastal headland / island massif to frame river-mouth horizons.
  function createCoastalHeadland(spec) {
    var g = new THREE.Group();
    g.position.set(spec.x || 0, spec.y || 0, spec.z || 0);
    var rockColor = spec.rockColor || 0x4f554a;
    var peakColor = spec.peakColor || 0x3f4c3d;
    var baseRadius = spec.radius || 24;
    var height = spec.height || 14;
    var count = spec.peaks || 3;
    for (var i = 0; i < count; i++) {
      var ratio = i === 0 ? 1.0 : (0.68 - i * 0.12);
      var cone = new THREE.Mesh(
        new THREE.ConeGeometry(baseRadius * ratio, height * ratio, 7),
        mat(i === 0 ? peakColor : rockColor, { roughness: 0.96 })
      );
      cone.scale.set(1.25 + (i % 2) * 0.3, 1, 0.85 + (i % 3) * 0.18);
      cone.position.set(
        (i === 0 ? 0 : ((i % 2 === 0 ? 1 : -1) * baseRadius * 0.55)),
        height * ratio * 0.42 - 1.2,
        (i - 1) * baseRadius * 0.25
      );
      cone.rotation.y = i * 1.1;
      cone.receiveShadow = true;
      g.add(cone);
    }
    return g;
  }

  // Elongated 3D Congreve incendiary rocket with brass warhead, guide stick and glowing exhaust cone.
  function createCongreveRocket() {
    var g = new THREE.Group();
    var body = new THREE.Mesh(
      new THREE.CylinderGeometry(0.08, 0.08, 0.95, 7),
      mat(0xa88240, { roughness: 0.4, metalness: 0.7 })
    );
    body.rotation.x = Math.PI / 2;
    g.add(body);
    var nose = new THREE.Mesh(
      new THREE.ConeGeometry(0.085, 0.28, 7),
      mat(0xb82b1c, { roughness: 0.5 })
    );
    nose.rotation.x = Math.PI / 2;
    nose.position.z = 0.60;
    g.add(nose);
    var stick = new THREE.Mesh(
      new THREE.CylinderGeometry(0.022, 0.022, 2.2, 5),
      mat(0x5b3c22, { roughness: 0.9 })
    );
    stick.rotation.x = Math.PI / 2;
    stick.position.set(0.05, -0.04, -1.25);
    g.add(stick);
    var flame = new THREE.Mesh(
      new THREE.ConeGeometry(0.14, 0.65, 6),
      mat(0xffaa2b, { roughness: 0.2, emissive: 0xff5a00, emissiveIntensity: 2.0 })
    );
    flame.rotation.x = -Math.PI / 2;
    flame.position.z = -0.78;
    g.add(flame);
    g.userData.flame = flame;
    return g;
  }

  function addPointLight(parent, color, intensity, distance, x, y, z) {
    if (typeof THREE.PointLight !== 'function') return null;
    var light = new THREE.PointLight(color, intensity, distance || 16);
    light.position.set(x || 0, y || 0, z || 0);
    light.castShadow = false;
    parent.add(light);
    return light;
  }

  function markSharedSubtree(root) {
    if (!root || !root.traverse) return;
    root.traverse(function (node) {
      node.userData = node.userData || {};
      node.userData.sharedAsset = true;
      if (node.isMesh) {
        node.castShadow = true;
        node.receiveShadow = true;
      }
    });
  }

  function indexNodesByName(root) {
    var map = {};
    if (!root || !root.traverse) return map;
    root.traverse(function (node) {
      if (node.name && !map[node.name]) map[node.name] = node;
    });
    return map;
  }

  function registerModel(key, root) {
    if (!key || !root) return null;
    markSharedSubtree(root);
    modelCache[key] = root;
    return root;
  }

  function hasModel(key) {
    return !!modelCache[key];
  }

  function loadCinematicModel(key, url, onDone) {
    var cb = typeof url === 'function' ? url : onDone;
    var resolvedUrl = (typeof url === 'string' && url) ? url : MODEL_URLS[key];

    if (modelCache[key]) {
      if (typeof cb === 'function') cb(modelCache[key]);
      return true;
    }

    if (typeof THREE === 'undefined' || typeof THREE.GLTFLoader !== 'function' || typeof window === 'undefined' || !resolvedUrl) {
      if (typeof cb === 'function') cb(null);
      return false;
    }

    if (pendingCallbacks[key]) {
      if (typeof cb === 'function') pendingCallbacks[key].push(cb);
      return true;
    }

    pendingCallbacks[key] = typeof cb === 'function' ? [cb] : [];
    var loader = new THREE.GLTFLoader();
    loader.load(
      resolvedUrl,
      function (gltf) {
        var root = gltf && gltf.scene ? gltf.scene : null;
        if (root) registerModel(key, root);
        var list = pendingCallbacks[key] || [];
        delete pendingCallbacks[key];
        for (var i = 0; i < list.length; i++) list[i](root);
      },
      undefined,
      function (err) {
        if (typeof console !== 'undefined' && console.warn) {
          console.warn('No se pudo cargar el modelo cinemático GLB (' + key + '):', err);
        }
        var list = pendingCallbacks[key] || [];
        delete pendingCallbacks[key];
        for (var i = 0; i < list.length; i++) list[i](null);
      }
    );
    return true;
  }

  function preloadModels(onAllDone) {
    var keys = Object.keys(MODEL_URLS);
    if (!keys.length) {
      if (typeof onAllDone === 'function') onAllDone(modelCache);
      return;
    }
    var remaining = keys.length;
    function step() {
      remaining--;
      if (remaining <= 0 && typeof onAllDone === 'function') onAllDone(modelCache);
    }
    for (var i = 0; i < keys.length; i++) {
      loadCinematicModel(keys[i], MODEL_URLS[keys[i]], step);
    }
  }

  function mountBlenderSet(key, targetGroup, transform, onMounted) {
    var holder = { mounted: false, root: null, nodes: {}, base: {} };
    var disposed = false;

    function attach(template) {
      if (disposed || !template || !targetGroup) return;
      var clone = template.clone(true);
      markSharedSubtree(clone);
      if (transform) {
        if (transform.pos) clone.position.set(transform.pos[0], transform.pos[1], transform.pos[2]);
        if (transform.rotY != null) clone.rotation.y = transform.rotY;
        if (transform.scale != null) clone.scale.setScalar(transform.scale);
      }
      targetGroup.add(clone);
      holder.mounted = true;
      holder.root = clone;
      holder.nodes = indexNodesByName(clone);
      Object.keys(holder.nodes).forEach(function (n) {
        var obj = holder.nodes[n];
        holder.base[n] = {
          px: obj.position.x,
          py: obj.position.y,
          pz: obj.position.z,
          rx: obj.rotation.x,
          ry: obj.rotation.y,
          rz: obj.rotation.z,
        };
      });
      if (typeof onMounted === 'function') onMounted(holder);
    }

    if (modelCache[key]) {
      attach(modelCache[key]);
    } else {
      loadCinematicModel(key, MODEL_URLS[key], function (tpl) {
        if (tpl) attach(tpl);
      });
    }

    holder.cancel = function () { disposed = true; };
    return holder;
  }

  function buildWeaponForFigure(kind) {
    if (!kind || typeof Rig === 'undefined' || !Rig) return null;
    var pal = { leather: 0x5c3a22 };
    if (kind === 'saber' && typeof Rig.buildOfficerSaber === 'function') return Rig.buildOfficerSaber(pal);
    if (kind === 'musket' && typeof Rig.buildMusket === 'function') return Rig.buildMusket(pal);
    return null;
  }

  function wrapGlbFigure(glbSoldier, clipName, t, opts) {
    opts = opts || {};
    markSharedSubtree(glbSoldier);
    if (opts.weapon && typeof Models !== 'undefined' && typeof Models.attachWeaponToSoldier === 'function') {
      var wMesh = buildWeaponForFigure(opts.weapon);
      if (wMesh) {
        markSharedSubtree(wMesh);
        Models.attachWeaponToSoldier(glbSoldier, wMesh, opts.weapon);
      }
    }
    var moveSpeed = clipName === 'walk' ? 1.8 : 0.0;
    var animOpts = {
      archetype: opts.archetype || (opts.weapon === 'saber' ? 'officer' : 'rifleman'),
      aimPitch: opts.aimPitch || 0,
    };
    if (typeof Models.updateSoldierAnimation === 'function') {
      Models.updateSoldierAnimation(glbSoldier, t || 0, moveSpeed, clipName || 'idle', animOpts);
    }
    glbSoldier.userData.glbUpdate = function (dt, speed, state, extraOpts) {
      if (typeof Models.updateSoldierAnimation === 'function') {
        var merged = extraOpts ? Object.assign({}, animOpts, extraOpts) : animOpts;
        Models.updateSoldierAnimation(glbSoldier, dt, speed != null ? speed : moveSpeed, state || clipName || 'idle', merged);
      }
    };
    return { group: glbSoldier, isGlb: true };
  }

  // British soldier posed with 52-bone rigged GLB + hybrid procedural arms/weapons,
  // falling back cleanly to the 21-bone procedural IK rig in headless/Node runs.
  function figure(variant, clipName, t, opts) {
    opts = opts || {};
    var wantGlb =
      typeof Models !== 'undefined' &&
      Models &&
      typeof Models.hasBritishModel === 'function' &&
      Models.hasBritishModel() &&
      typeof Models.makeBritishSoldier === 'function';

    if (wantGlb) {
      var weaponKind = opts.weapon !== undefined
        ? opts.weapon
        : (variant === 'officer' ? 'saber' : 'musket');
      var arch = opts.archetype || (variant === 'officer' ? 'officer' : (variant === 'marine' ? 'marine' : 'rifleman'));
      return wrapGlbFigure(Models.makeBritishSoldier(), clipName || 'idle', t, {
        weapon: weaponKind,
        archetype: arch,
        aimPitch: opts.aimPitch || 0,
      });
    }

    var rig = Rig.buildSoldier({ faction: 'british', variant: variant });
    var anim = new RigAnim.Animator(rig);
    var clip = clipName === 'aim' ? RigAnim.Clips.aim()
      : clipName === 'walk' ? RigAnim.Clips.walk(1)
      : clipName === 'kneel' ? RigAnim.Clips.kneel()
      : (clipName === 'climb' && RigAnim.Clips.climb ? RigAnim.Clips.climb() : RigAnim.Clips.idle());
    anim.play(clip);
    anim.time = t || 0;
    anim.update(0);
    rig.group.userData.animator = anim;
    return rig;
  }

  // Qing defender / commander using 52-bone rigged GLB + mounted weapons when loaded,
  // else procedural rig.
  function qingFigure(t, clipName, isCommander, opts) {
    opts = opts || {};
    var hasModels = typeof Models !== 'undefined' && Models;

    if (hasModels && isCommander && typeof Models.hasCommanderModel === 'function' && Models.hasCommanderModel() && typeof Models.makeQingCommander === 'function') {
      return wrapGlbFigure(Models.makeQingCommander(), clipName || 'idle', t, {
        weapon: opts.weapon !== undefined ? opts.weapon : false,
        archetype: opts.archetype || (opts.weapon === 'saber' ? 'officer' : 'rifleman'),
        aimPitch: opts.aimPitch || 0,
      });
    }
    if (hasModels && !isCommander && typeof Models.hasQingModel === 'function' && Models.hasQingModel() && typeof Models.makeQingSoldier === 'function') {
      return wrapGlbFigure(Models.makeQingSoldier(), clipName || 'idle', t, {
        weapon: opts.weapon !== undefined ? opts.weapon : false,
        archetype: opts.archetype || 'rifleman',
        aimPitch: opts.aimPitch || 0,
      });
    }

    var rig = Rig.buildSoldier({ faction: 'qing' });
    var anim = new RigAnim.Animator(rig);
    var clip = clipName === 'aim' ? RigAnim.Clips.aim()
      : clipName === 'walk' ? RigAnim.Clips.walk(1)
      : RigAnim.Clips.idle();
    anim.play(clip);
    anim.time = t || 0;
    anim.update(0);
    rig.group.userData.animator = anim;
    return rig;
  }

  function updateFigure(fig, dt, speed, state, extraOpts) {
    if (!fig || !fig.group || !fig.group.userData) return;
    if (typeof fig.group.userData.glbUpdate === 'function') {
      fig.group.userData.glbUpdate(dt, speed, state, extraOpts);
    } else if (fig.group.userData.animator) {
      fig.group.userData.animator.update(dt);
    }
  }

  function disposeNode(node) {
    if (!node) return;
    if (node.userData && node.userData.sharedAsset) return;
    if (node.geometry && node.geometry.dispose) node.geometry.dispose();
    if (node.material) {
      var list = Array.isArray(node.material) ? node.material : [node.material];
      for (var i = 0; i < list.length; i++) {
        if (list[i] && list[i].dispose) list[i].dispose();
      }
    }
    var children = node.children || [];
    for (var c = 0; c < children.length; c++) {
      disposeNode(children[c]);
    }
  }

  function disposeGroup(group) {
    if (!group) return;
    disposeNode(group);
    if (group.parent) group.parent.remove(group);
  }

  // --- Set 1: Humen beach, 3 June 1839, the destruction of the opium -----
  function opiumDestruction(ctx) {
    var group = new THREE.Group();
    group.name = 'scene-opium-1839';

    // Dry coastal beach spanning inland behind the shoreline berm (z = -24 to +90)
    // so the opium pits (z = -13.5) and Pavilion (z = -5.4) sit cleanly on dry sand.
    group.add(plane(260, 125, 0xd8be8c, 0, -0.02, 37, { roughness: 1 }));
    // Wet tidal sand strip right along the water's edge
    group.add(plane(260, 8, 0xb89a69, 0, -0.005, -24.5, { roughness: 0.72 }));
    // Subtle surf foam bar oscillating at the shoreline
    var shoreFoam = plane(240, 1.35, 0xefe9db, 0, 0.035, -24.8, {
      roughness: 0.5,
      transparent: true,
      opacity: 0.58,
    });
    group.add(shoreFoam);
    // Animated undulating Pearl River sea starting cleanly seaward of the berm (z <= -24)
    var sea = createAnimatedSea(320, 190, 32, 22, 0x225a85, 0.02, -119, {
      amp: 0.13,
      speed: 1.35,
      opacity: 0.94,
    });
    group.add(sea);
    // Low coastal embankment separating the dissolution beach from the tide
    group.add(box(220, 0.38, 2.8, 0xc7ad79, 0, 0.17, -22.2));
    // Distant Pearl River headlands framing the horizon in Shot 3
    group.add(createCoastalHeadland({ x: -72, z: -115, radius: 34, height: 18, rockColor: 0x7b7667, peakColor: 0x626b5c, peaks: 3 }));
    group.add(createCoastalHeadland({ x: 76, z: -122, radius: 38, height: 21, rockColor: 0x797365, peakColor: 0x5c6658, peaks: 3 }));

    // Warm shadowless torch lights flanking the Imperial Pavilion
    var torchL = addPointLight(group, 0xff9b42, 2.0, 14, -2.9, 3.0, -4.6);
    var torchR = addPointLight(group, 0xff9b42, 2.0, 14, 2.9, 3.0, -4.6);

    // Procedural fallback shown only until the Blender GLB mounts.
    var fallback = new THREE.Group();
    group.add(fallback);
    var crates = [];
    for (var r = 0; r < 3; r++) {
      for (var c = 0; c < 6; c++) {
        var crate = box(1.5, 0.9, 1.1, 0x6b4a2f, -7.5 + c * 3, 0.45, -14 + r * 2.4);
        fallback.add(crate);
        crates.push(crate);
      }
    }
    var lumps = [];
    for (var l = 0; l < 10; l++) {
      var lump = new THREE.Mesh(
        new THREE.SphereGeometry(0.55, 8, 6),
        mat(0x4a3a24, { roughness: 0.95 })
      );
      lump.position.set(-8 + (l % 5) * 4, 0.5, -12 + Math.floor(l / 5) * 3);
      lump.castShadow = true;
      fallback.add(lump);
      lumps.push(lump);
    }

    var hasRealCommander = typeof Models !== 'undefined' && Models &&
      typeof Models.hasCommanderModel === 'function' && Models.hasCommanderModel();

    // Mount Blender 3D set (Pavilion, LinZexu, 3x OpiumPit, SluiceGate, LimeWater, OpiumChests, OpiumBalls, Paddles).
    var blenderSet = mountBlenderSet('opium', group, null, function (holder) {
      fallback.visible = false;
      // Hide primitive Blender LinZexu mesh when the 52-bone rigged Imperial Commissioner is present.
      if (hasRealCommander && holder.nodes && holder.nodes.LinZexu) {
        holder.nodes.LinZexu.visible = false;
      }
    });

    // Imperial Commissioner Lin Zexu + armed Qing guards facing seaward (-Z, rotation.y = 0!)
    // toward the opium dissolution pits.
    var officials = [];
    var spots = [
      { x: -2.2, y: 0.78, z: -5.4, rotY: 0.18, cmd: false, weapon: 'musket' },
      { x: 2.2, y: 0.78, z: -5.4, rotY: -0.18, cmd: false, weapon: 'musket' },
      { x: -7.4, y: 0, z: -9.8, rotY: 0.12, cmd: false, weapon: 'musket' },
      { x: 7.4, y: 0, z: -9.8, rotY: -0.12, cmd: false, weapon: 'musket' },
    ];
    if (hasRealCommander) {
      spots.unshift({ x: 0, y: 0.78, z: -5.25, rotY: 0, cmd: true, weapon: false });
    }
    for (var i = 0; i < spots.length; i++) {
      var sp = spots[i];
      var f = qingFigure(i * 0.7, 'idle', sp.cmd, { weapon: sp.weapon });
      f.group.position.set(sp.x, sp.y, sp.z);
      f.group.rotation.y = sp.rotY;
      group.add(f.group);
      officials.push(f);
    }

    // Qing laborers walking strictly along open sand walkways (never clipping pit masonry
    // or wooden bridge platforms) and facing the direction of travel.
    var walkers = [];
    var patrolRoutes = [
      { ax: -11.5, az: -8.3, bx: -4.2, bz: -8.3, speed: 0.42, phase: 0.2 },
      { ax: 4.2, az: -8.3, bx: 11.5, bz: -8.3, speed: 0.40, phase: 1.7 },
      { ax: -11.0, az: -19.2, bx: -3.2, bz: -19.2, speed: 0.36, phase: 0.9 },
      { ax: 3.2, az: -19.2, bx: 11.0, bz: -19.2, speed: 0.38, phase: 2.5 },
      { ax: -20.6, az: -10.5, bx: -20.6, bz: -16.8, speed: 0.34, phase: 1.2 },
      { ax: 20.6, az: -10.5, bx: 20.6, bz: -16.8, speed: 0.35, phase: 3.1 },
    ];
    for (var w = 0; w < patrolRoutes.length; w++) {
      var route = patrolRoutes[w];
      var wf = qingFigure(w * 0.45, 'walk', false, { weapon: false });
      wf.group.position.set(route.ax, 0, route.az);
      group.add(wf.group);
      walkers.push({ rig: wf, route: route });
    }

    // British merchant hulks waiting offshore on the animated sea.
    var hulks = [];
    for (var h = 0; h < 3; h++) {
      var ship = Models.makeShip();
      ship.position.set(-20 + h * 20, -0.35, -62 - h * 8);
      ship.rotation.y = 0.14 * (h - 1);
      ship.scale.setScalar(1.15);
      group.add(ship);
      hulks.push(ship);
    }

    var smokeTick = 0;
    var pitSpots = [-14.5, 0.0, 14.5];
    return {
      group: group,
      blenderSet: blenderSet,
      update: function (t, dt) {
        var pour = Math.max(0, Math.min(1, (t - 1.2) / 14));
        updateAnimatedSea(sea, t);
        shoreFoam.position.z = -24.6 + Math.sin(t * 1.45) * 0.55;
        shoreFoam.material.opacity = 0.44 + Math.sin(t * 1.45) * 0.16;

        if (torchL) torchL.intensity = 1.85 + Math.sin(t * 9.2) * 0.28 + Math.cos(t * 15.1) * 0.12;
        if (torchR) torchR.intensity = 1.85 + Math.cos(t * 8.7) * 0.28 + Math.sin(t * 13.7) * 0.12;

        if (blenderSet.mounted) {
          var nodes = blenderSet.nodes;
          var base = blenderSet.base;
          if (nodes.LimeWater && base.LimeWater) {
            nodes.LimeWater.position.y = base.LimeWater.py + Math.sin(t * 2.4) * 0.045;
          }
          if (nodes.OpiumBalls && base.OpiumBalls) {
            nodes.OpiumBalls.position.y = base.OpiumBalls.py - pour * 0.44;
            nodes.OpiumBalls.scale.set(1, Math.max(0.14, 1 - pour * 0.86), 1);
          }
          if (nodes.Paddles && base.Paddles) {
            nodes.Paddles.rotation.x = base.Paddles.rx + Math.sin(t * 3.1) * 0.12;
          }
          if (nodes.SluiceGate && base.SluiceGate) {
            var lift = Math.max(0, Math.min(1, (t - 4.0) / 5.5));
            nodes.SluiceGate.position.y = base.SluiceGate.py + lift * 0.72;
          }
          if (nodes.LinZexu && base.LinZexu) {
            nodes.LinZexu.rotation.y = base.LinZexu.ry + Math.sin(t * 0.6) * 0.06;
          }
        } else {
          for (var i = 0; i < lumps.length; i++) {
            var lp = lumps[i];
            var k = Math.max(0, Math.min(1, (t - 1.5 - i * 0.22) / 3.2));
            lp.position.x += Math.sin(i * 2.7) * 0.012;
            lp.position.z -= k * k * 9;
            lp.position.y = 0.5 - k * k * 1.1;
            lp.scale.setScalar(Math.max(0.05, 1 - k * 0.8));
          }
          for (var c = 0; c < crates.length; c++) {
            crates[c].rotation.y = Math.max(0, Math.min(0.5, (t - 1 - c * 0.08) * 0.05));
          }
        }

        // Dense white quicklime chemical steam rising continuously across all 3 pits.
        if (ctx && ctx.effects && typeof ctx.effects.smoke === 'function' && t > smokeTick + 0.24) {
          smokeTick = t;
          var px = pitSpots[Math.floor(t * 2.5) % pitSpots.length] + Math.sin(t * 2.3) * 2.8;
          ctx.effects.smoke(
            { x: px, y: 0.95, z: -13.5 + Math.cos(t * 1.6) * 2.2 },
            { color: 0xf0ece0, opacity: 0.34, scale: 0.62, grow: 1.05, rise: 0.72, count: 2, spread: 0.7 }
          );
        }

        for (var o = 0; o < officials.length; o++) updateFigure(officials[o], dt, 0, 'idle');
        for (var w = 0; w < walkers.length; w++) {
          var wk = walkers[w];
          var rt = wk.route;
          var s = 0.5 - 0.5 * Math.cos(t * rt.speed + rt.phase);
          var dirSign = Math.sin(t * rt.speed + rt.phase) >= 0 ? 1 : -1;
          var nx = rt.ax + (rt.bx - rt.ax) * s;
          var nz = rt.az + (rt.bz - rt.az) * s;
          var vx = (rt.bx - rt.ax) * dirSign;
          var vz = (rt.bz - rt.az) * dirSign;
          wk.rig.group.position.set(nx, 0, nz);
          if (Math.hypot(vx, vz) > 1e-4) {
            wk.rig.group.rotation.y = Math.atan2(-vx, -vz);
          }
          updateFigure(wk.rig, dt, 1.45, 'walk');
        }
        for (var hh = 0; hh < hulks.length; hh++) {
          hulks[hh].position.y = -0.35 + Math.sin(t * 0.75 + hh * 1.4) * 0.14;
          hulks[hh].rotation.z = Math.sin(t * 0.6 + hh) * 0.025;
        }
      },
      dispose: function () {
        blenderSet.cancel();
        disposeGroup(group);
      },
    };
  }

  // --- Set 2: the British squadron enters the strait, 23 February 1841 -----
  function squadronApproach(ctx) {
    var group = new THREE.Group();
    group.name = 'scene-squadron';

    // Animated stormy Pearl River Bogue strait
    var water = createAnimatedSea(400, 400, 36, 36, 0x1d476c, 0, -20, {
      amp: 0.17,
      speed: 1.55,
      opacity: 0.96,
    });
    group.add(water);

    // Sculpted coastal headlands & granite islands framing the narrow Bogue channel
    // (replacing the flat beige slab).
    group.add(createCoastalHeadland({ x: -46, z: -34, radius: 26, height: 22, rockColor: 0x484d46, peakColor: 0x39453a, peaks: 4 }));
    group.add(createCoastalHeadland({ x: -56, z: -74, radius: 34, height: 26, rockColor: 0x424a4c, peakColor: 0x364042, peaks: 3 }));
    group.add(createCoastalHeadland({ x: 48, z: -38, radius: 28, height: 20, rockColor: 0x4d5047, peakColor: 0x3b473b, peaks: 4 }));
    group.add(createCoastalHeadland({ x: 54, z: -84, radius: 36, height: 25, rockColor: 0x414a4f, peakColor: 0x354046, peaks: 3 }));
    group.add(createCoastalHeadland({ x: -12, z: -128, radius: 46, height: 24, rockColor: 0x4a5560, peakColor: 0x3d4852, peaks: 3 }));
    // Fore-shore rocky spit behind the camera
    group.add(createCoastalHeadland({ x: 0, z: 46, radius: 32, height: 9, rockColor: 0x73634b, peakColor: 0x5c5442, peaks: 3 }));

    var fortSpots = [{ x: -16, z: 26 }, { x: 14, z: 26 }];
    for (var f = 0; f < fortSpots.length; f++) {
      var wall = Models.makeFortWall(16, 3.2);
      wall.position.set(fortSpots[f].x, 0, fortSpots[f].z);
      wall.rotation.y = Math.PI;
      group.add(wall);
      var gun = Models.makeCannon();
      gun.position.set(fortSpots[f].x, 0, fortSpots[f].z - 2);
      group.add(gun);
    }

    var fallback = new THREE.Group();
    group.add(fallback);
    if (typeof Models.makeSteamer === 'function') {
      var st = Models.makeSteamer();
      st.position.set(0, -0.4, -40);
      fallback.add(st);
    }
    if (typeof Models.makeJunk === 'function') {
      var jk = Models.makeJunk();
      jk.position.set(14, -0.3, -28);
      fallback.add(jk);
    }
    if (typeof Models.makeChainBoom === 'function') {
      var boom = Models.makeChainBoom();
      boom.position.set(0, 0, -31);
      fallback.add(boom);
    }

    // Mount Blender 3D set (Nemesis, Wheel_L, Wheel_R, WakeFoam, Funnel, WarJunk, BurningJunk, IronChainBoom, AnunghoyBattery).
    var blenderSet = mountBlenderSet('squadron', group, null, function (holder) {
      fallback.visible = false;
      // Tone down the GLB BurningEmber dome from neon yellow to deep glowing charred coals
      // so our live fireColumn flames read cleanly above it.
      if (holder.nodes && holder.nodes.BurningJunk && typeof holder.nodes.BurningJunk.traverse === 'function') {
        holder.nodes.BurningJunk.traverse(function (n) {
          if (n && n.isMesh && n.material && n.material.name === 'BurningEmber') {
            var coalMat = n.material.clone();
            if (coalMat.color && coalMat.color.setHex) coalMat.color.setHex(0x3a1206);
            if (coalMat.emissive && coalMat.emissive.setHex) coalMat.emissive.setHex(0x9c2808);
            coalMat.emissiveIntensity = 0.72;
            coalMat.roughness = 0.92;
            n.material = coalMat;
          }
        });
      }
    });

    // Armed Qing defenders manning the Anunghoy shore battery
    var batteryDefenders = [];
    for (var bd = 0; bd < 3; bd++) {
      var qd = qingFigure(bd * 0.8, 'aim', false, { weapon: 'musket', aimPitch: -0.05 });
      qd.group.position.set(-22.5 + bd * 1.4, 2.3, -27.2 - bd * 1.1);
      qd.group.rotation.y = -Math.PI * 0.45;
      group.add(qd.group);
      batteryDefenders.push(qd);
    }

    var ships = [];
    var defs = [
      { x: -16, z: -58, rot: 0.14, s: 1.15 },
      { x: 18, z: -66, rot: -0.1, s: 1.22 },
      { x: -6, z: -82, rot: 0.06, s: 1.05 },
    ];
    for (var i = 0; i < defs.length; i++) {
      var ship = Models.makeShip();
      ship.position.set(defs[i].x, -0.55, defs[i].z);
      ship.rotation.y = defs[i].rot;
      ship.scale.setScalar(defs[i].s);
      group.add(ship);
      ships.push({ mesh: ship, def: defs[i] });
    }

    // Fire raft drifting across the channel — hide its solid sphere and use real fireColumn particles.
    var fireRaft = typeof Models.makeFireRaft === 'function' ? Models.makeFireRaft() : null;
    if (fireRaft) {
      fireRaft.position.set(-7.5, 0.05, -24.5);
      if (fireRaft.userData && fireRaft.userData.ember) {
        fireRaft.userData.ember.visible = false;
      }
      group.add(fireRaft);
    }

    // Dynamic firelights over the BurningJunk and drifting FireRaft (zero shadows)
    var burnLight = addPointLight(group, 0xff7020, 3.4, 24, -11, 2.6, -37);
    var raftLight = addPointLight(group, 0xff842a, 2.2, 16, -7.5, 1.6, -24.5);

    // True 3D Congreve rockets with real glowing exhaust trails fired from Nemesis.
    var rockets = [];
    for (var rk = 0; rk < 3; rk++) {
      var rmesh = createCongreveRocket();
      rmesh.visible = false;
      group.add(rmesh);
      var trail = (ctx && ctx.effects && typeof ctx.effects.trail === 'function')
        ? ctx.effects.trail({ x: 0, y: 2.5, z: -40 }, 'rocket')
        : null;
      rockets.push({
        mesh: rmesh,
        trail: trail,
        prevPos: new THREE.Vector3(0, 2.6, -40),
        nextPos: new THREE.Vector3(0, 2.6, -40),
        cycle: 3.4,
        offset: rk * 1.1,
        explodedIdx: -1,
      });
    }

    var cannonTick = 0;
    var batteryTick = 0.75;
    var steamTick = 0;
    var fireTick = 0;
    return {
      group: group,
      blenderSet: blenderSet,
      update: function (t, dt) {
        updateAnimatedSea(water, t);

        var nemX = 0;
        var nemZ = -40 + t * 0.9;
        if (blenderSet.mounted) {
          var nodes = blenderSet.nodes;
          var base = blenderSet.base;
          if (nodes.Nemesis && base.Nemesis) {
            nodes.Nemesis.position.z = base.Nemesis.pz + t * 0.9;
            nodes.Nemesis.position.y = base.Nemesis.py - 0.35 + Math.sin(t * 1.3) * 0.12;
            nodes.Nemesis.rotation.z = base.Nemesis.rz + Math.sin(t * 1.1) * 0.025;
            nemX = nodes.Nemesis.position.x;
            nemZ = nodes.Nemesis.position.z;
            if (ctx && ctx.effects && typeof ctx.effects.smoke === 'function' && t > steamTick + 0.18) {
              steamTick = t;
              // Dark coal soot billowing from Nemesis tall funnel
              ctx.effects.smoke(
                { x: nemX, y: 8.1, z: nemZ - 0.3 },
                { color: 0x262422, opacity: 0.42, scale: 0.72, grow: 1.35, rise: 1.05, vz: -0.6, count: 2 }
              );
              // White paddle-wheel churn spray on port and starboard flanks
              ctx.effects.smoke(
                { x: nemX - 3.0, y: 0.4, z: nemZ - 0.4 },
                { color: 0xdcebf5, opacity: 0.28, scale: 0.44, grow: 0.85, rise: 0.35, count: 1 }
              );
            }
          }
          if (nodes.Wheel_L) nodes.Wheel_L.rotation.x -= dt * 4.8;
          if (nodes.Wheel_R) nodes.Wheel_R.rotation.x -= dt * 4.8;
          if (nodes.WakeFoam) {
            nodes.WakeFoam.scale.z = 0.9 + Math.sin(t * 5.0) * 0.14;
          }
          if (nodes.WarJunk && base.WarJunk) {
            nodes.WarJunk.position.y = base.WarJunk.py - 0.25 + Math.sin(t * 1.2 + 1.0) * 0.14;
            nodes.WarJunk.rotation.z = base.WarJunk.rz + Math.sin(t * 0.9) * 0.03;
          }
          if (nodes.BurningJunk && base.BurningJunk) {
            nodes.BurningJunk.position.y = base.BurningJunk.py - 0.2 + Math.sin(t * 1.4 + 0.5) * 0.16;
            nodes.BurningJunk.rotation.z = base.BurningJunk.rz + 0.06 + Math.sin(t * 1.1) * 0.03;
          }
          if (nodes.IronChainBoom && base.IronChainBoom) {
            nodes.IronChainBoom.rotation.z = base.IronChainBoom.rz + Math.sin(t * 1.5) * 0.008;
          }
        }

        // Flickering fire columns on BurningJunk and FireRaft
        if (burnLight) burnLight.intensity = 3.0 + Math.sin(t * 10.5) * 0.65 + Math.cos(t * 16.3) * 0.35;
        if (raftLight) raftLight.intensity = 1.9 + Math.cos(t * 11.2) * 0.45;
        if (ctx && ctx.effects && t > fireTick + 0.11) {
          fireTick = t;
          if (typeof ctx.effects.fireColumn === 'function') {
            ctx.effects.fireColumn({ x: -11.0, y: 1.4, z: -37.0 }, dt, { force: true, scale: 1.45 });
            if (fireRaft) {
              ctx.effects.fireColumn(
                { x: fireRaft.position.x, y: 1.15, z: fireRaft.position.z + 0.2 },
                dt,
                { force: true, scale: 0.95 }
              );
            }
          } else if (typeof ctx.effects.smoke === 'function') {
            ctx.effects.smoke({ x: -11.0, y: 1.6, z: -37.0 });
          }
        }

        // 3D Congreve rocket arcs with oriented bodies & glowing rocket trails.
        for (var r = 0; r < rockets.length; r++) {
          var rok = rockets[r];
          var phaseTime = Math.max(0, t - rok.offset);
          var loopIdx = Math.floor(phaseTime / rok.cycle);
          var u = (phaseTime % rok.cycle) / rok.cycle;
          var targetX = r % 2 === 0 ? -11.0 : -19.5;
          var targetZ = r % 2 === 0 ? -37.0 : -28.0;
          if (u < 0.65) {
            var p = u / 0.65;
            var pPrev = Math.max(0, p - 0.05);
            var pNext = Math.min(1, p + 0.03);
            var rx = nemX + (targetX - nemX) * p;
            var ry = 2.6 + Math.sin(p * Math.PI) * 5.6;
            var rz = nemZ + (targetZ - nemZ) * p;
            rok.mesh.visible = true;
            rok.mesh.position.set(rx, ry, rz);
            rok.nextPos.set(
              nemX + (targetX - nemX) * pNext,
              2.6 + Math.sin(pNext * Math.PI) * 5.6,
              nemZ + (targetZ - nemZ) * pNext
            );
            rok.mesh.lookAt(rok.nextPos);
            if (rok.mesh.userData && rok.mesh.userData.flame) {
              rok.mesh.userData.flame.scale.setScalar(0.85 + Math.sin(t * 42 + r) * 0.25);
            }
            if (rok.trail) {
              rok.prevPos.set(
                nemX + (targetX - nemX) * pPrev,
                2.6 + Math.sin(pPrev * Math.PI) * 5.6,
                nemZ + (targetZ - nemZ) * pPrev
              );
              rok.trail.update(rok.prevPos, rok.mesh.position);
            } else if (ctx && ctx.effects && typeof ctx.effects.smoke === 'function' && Math.floor(t * 20) % 4 === r) {
              ctx.effects.smoke({ x: rx, y: ry, z: rz });
            }
          } else {
            rok.mesh.visible = false;
            if (rok.explodedIdx !== loopIdx) {
              rok.explodedIdx = loopIdx;
              if (ctx && ctx.effects && typeof ctx.effects.explosion === 'function') {
                ctx.effects.explosion({ x: targetX, y: 1.7, z: targetZ });
              }
              if (typeof Cinematics !== 'undefined' && Cinematics.addCineShake) {
                Cinematics.addCineShake(0.28);
              }
            }
          }
        }

        for (var i = 0; i < ships.length; i++) {
          var s = ships[i];
          s.mesh.position.z += dt * 1.1;
          s.mesh.position.y = -0.55 + Math.sin(t * 0.9 + i) * 0.14;
          s.mesh.rotation.z = Math.sin(t * 0.7 + i) * 0.024;
        }
        if (fireRaft) {
          fireRaft.position.y = 0.05 + Math.sin(t * 1.8) * 0.09;
          fireRaft.rotation.y += dt * 0.08;
        }
        for (var b = 0; b < batteryDefenders.length; b++) {
          updateFigure(batteryDefenders[b], dt, 0, 'aim');
        }

        // Nemesis bow-chaser cannon flash (crisp forward flash without an opaque white blob hiding the hull)
        if (ctx && ctx.effects && t > cannonTick + 1.45) {
          cannonTick = t;
          ctx.effects.muzzleFlash(
            { x: nemX - 1.2, y: 2.2, z: nemZ + 7.2 },
            { x: -0.35, y: 0.12, z: 0.92 },
            { big: false }
          );
        }
        // Return cannon fire from Anunghoy shore battery across the strait
        if (ctx && ctx.effects && t > batteryTick + 2.35) {
          batteryTick = t;
          ctx.effects.muzzleFlash(
            { x: -21.0, y: 2.6, z: -28.0 },
            { x: 0.92, y: 0.12, z: -0.35 },
            { big: true }
          );
        }
      },
      dispose: function () {
        for (var r = 0; r < rockets.length; r++) {
          if (rockets[r].trail && typeof rockets[r].trail.dispose === 'function') {
            rockets[r].trail.dispose();
          }
        }
        blenderSet.cancel();
        disposeGroup(group);
      },
    };
  }

  // --- Set 3: the assault on the rear wall, 26 February 1841 -------------
  function rearAssault(ctx) {
    var group = new THREE.Group();
    group.name = 'scene-assault';

    // Scorched battle-worn earth courtyard instead of bright sand
    group.add(plane(220, 220, 0x8e795c, 0, 0, 0, { roughness: 1 }));
    // Dark crater scorch decal near the breached gate
    group.add(plane(14, 10, 0x453b31, 0, 0.02, 2.2, { roughness: 1, transparent: true, opacity: 0.65 }));
    var sideWall = Models.makeFortWall(28, 4.2);
    sideWall.position.set(-20, 0, 12);
    sideWall.rotation.y = Math.PI / 2;
    group.add(sideWall);
    if (typeof Models.makeSandbagWall === 'function') {
      var bagsL = Models.makeSandbagWall(4);
      bagsL.position.set(-3.2, 0, 5.2);
      bagsL.rotation.y = 0.22;
      group.add(bagsL);
      var bagsR = Models.makeSandbagWall(4);
      bagsR.position.set(3.4, 0, 5.4);
      bagsR.rotation.y = -0.18;
      group.add(bagsR);
    }

    // Warm flickering firelights illuminating the breach and Admiral Guan Tianpei on the rampart
    var breachLight = addPointLight(group, 0xff7626, 3.0, 16, 0.4, 2.2, 1.8);
    var guanKeyLight = addPointLight(group, 0xff9b48, 2.6, 12, 0.8, 5.4, 1.6);

    var fallback = new THREE.Group();
    group.add(fallback);
    fallback.add(Models.makeFortWall(40, 4.2));

    var ladderSpots = [-7.2, -3.6, 6.4];
    for (var l = 0; l < ladderSpots.length; l++) {
      var lad = new THREE.Group();
      for (var r = 0; r < 2; r++) lad.add(box(0.09, 5.8, 0.09, 0x6b4a2f, r === 0 ? -0.32 : 0.32, 2.9, 0));
      for (var s = 0; s < 10; s++) lad.add(box(0.72, 0.07, 0.07, 0x5a3d26, 0, 0.45 + s * 0.52, 0));
      lad.position.set(ladderSpots[l], 0, 2.2);
      lad.rotation.x = -0.24;
      fallback.add(lad);
    }

    var hasRealCommander = typeof Models !== 'undefined' && Models &&
      typeof Models.hasCommanderModel === 'function' && Models.hasCommanderModel();

    var blenderSet = mountBlenderSet('assault', group, null, function (holder) {
      fallback.visible = false;
      // Hide primitive Blender GuanTianpei placeholder when real 52-bone GLB commander is present
      // (nodes.Saber & nodes.GuanTianpei remain indexed and animated for tests!).
      if (hasRealCommander && holder.nodes && holder.nodes.GuanTianpei) {
        holder.nodes.GuanTianpei.visible = false;
      }
    });

    // Heroic Admiral Guan Tianpei on the rampart beside a real bronze cannon!
    var guanHero = null;
    if (hasRealCommander) {
      guanHero = qingFigure(0.2, 'aim', true, { weapon: 'saber', archetype: 'officer' });
      guanHero.group.position.set(0, 4.2, -0.75);
      guanHero.group.rotation.y = Math.PI; // Facing +Z out over the storming British column
      group.add(guanHero.group);

      if (typeof Models.makeCannon === 'function') {
        var admiralGun = Models.makeCannon();
        if (typeof Models.upgradeCannonVisual === 'function') Models.upgradeCannonVisual(admiralGun);
        markSharedSubtree(admiralGun);
        admiralGun.position.set(1.65, 4.2, -0.6);
        admiralGun.rotation.y = Math.PI - 0.28;
        admiralGun.scale.setScalar(0.85);
        group.add(admiralGun);
      }
    }

    // Storming British column: rotation.y = 0 (facing -Z, charging INTO the gate & climbing ladders!)
    // All armed with muskets (officer with curved saber).
    var climbers = [];
    for (var i = 0; i < 10; i++) {
      var isBreach = i < 4;
      var variant = i === 0 ? 'officer' : (i % 2 === 0 ? 'marine' : 'british');
      var f = figure(variant, 'walk', i * 0.35, {
        weapon: variant === 'officer' ? 'saber' : 'musket',
        archetype: variant === 'officer' ? 'officer' : (variant === 'marine' ? 'marine' : 'rifleman'),
      });
      var ladderIdx = (i - 4) % ladderSpots.length;
      var ladderRank = Math.floor((i - 4) / ladderSpots.length);
      var lane = isBreach
        ? (-1.6 + i * 1.05)
        : ladderSpots[ladderIdx];
      var startZ = isBreach
        ? (8.2 + (i % 2) * 1.6 + Math.floor(i / 2) * 0.9)
        : (4.4 + ladderRank * 2.1);
      f.group.position.set(lane, 0, startZ);
      f.group.rotation.y = 0; // Facing -Z straight toward the breached fort wall!
      group.add(f.group);
      climbers.push({
        rig: f,
        lane: lane,
        laneZ: startZ,
        isBreach: isBreach,
        maxClimbY: ladderRank === 0 ? 2.45 : 1.25,
        climbDelay: isBreach ? 0 : (0.5 + (i - 4) * 0.45),
        nextSlashAt: 2.2 + i * 0.65,
      });
    }

    // Armed Qing garrison holding the rampart around Guan Tianpei, facing +Z down at attackers!
    var defenders = [];
    var defSpots = [-10.8, -7.2, -3.5, 3.8, 7.6];
    for (var d = 0; d < defSpots.length; d++) {
      var q = qingFigure(d * 0.6, 'aim', false, { weapon: 'musket', aimPitch: -0.28 });
      q.group.position.set(defSpots[d], 4.2, -0.95);
      q.group.rotation.y = Math.PI; // Facing +Z down toward the storming British troops!
      group.add(q.group);
      defenders.push({ rig: q, x: defSpots[d], nextFireAt: 1.2 + d * 0.75 });
    }

    // Glowing incoming hot-iron artillery shell with real ballistic trail (replacing ugly grey spheres!)
    var shell = new THREE.Mesh(
      new THREE.SphereGeometry(0.18, 8, 6),
      mat(0x2a2422, { roughness: 0.4, metalness: 0.7, emissive: 0xff5a18, emissiveIntensity: 0.85 })
    );
    shell.visible = false;
    group.add(shell);
    var shellTrail = (ctx && ctx.effects && typeof ctx.effects.trail === 'function')
      ? ctx.effects.trail({ x: 0, y: 12, z: -24 }, 'cannon')
      : null;
    var shellPrev = new THREE.Vector3(0, 12, -24);

    var blew = 0;
    var fireTick = 0;
    var guanSlashAt = 1.6;
    return {
      group: group,
      blenderSet: blenderSet,
      update: function (t, dt) {
        if (breachLight) breachLight.intensity = 2.6 + Math.sin(t * 11.4) * 0.55 + Math.cos(t * 18.2) * 0.25;
        if (guanKeyLight) guanKeyLight.intensity = 2.3 + Math.cos(t * 9.8) * 0.4;

        if (blenderSet.mounted) {
          var nodes = blenderSet.nodes;
          var base = blenderSet.base;
          if (nodes.Saber && base.Saber) {
            nodes.Saber.rotation.x = base.Saber.rx - 0.18 + Math.sin(t * 2.8) * 0.18;
          }
          if (nodes.GuanTianpei && base.GuanTianpei) {
            nodes.GuanTianpei.rotation.y = base.GuanTianpei.ry + Math.sin(t * 1.1) * 0.08;
          }
          if (nodes.Gate_L && base.Gate_L) {
            nodes.Gate_L.rotation.z = base.Gate_L.rz + Math.sin(t * 7.5) * 0.025;
          }
          if (nodes.Gate_R && base.Gate_R) {
            nodes.Gate_R.rotation.z = base.Gate_R.rz - Math.sin(t * 7.5 + 1.0) * 0.025;
          }
        }

        if (guanHero) {
          guanHero.group.rotation.y = Math.PI + Math.sin(t * 0.85) * 0.14;
          if (t > guanSlashAt && typeof Models !== 'undefined' && typeof Models.triggerSoldierMelee === 'function') {
            guanSlashAt = t + 3.8;
            Models.triggerSoldierMelee(guanHero.group);
          }
          updateFigure(guanHero, dt, 0, 'aim', { archetype: 'officer' });
        }

        for (var i = 0; i < climbers.length; i++) {
          var c = climbers[i];
          if (c.isBreach) {
            var kb = Math.max(0, Math.min(1, t / 10.5));
            var curZ = c.laneZ - kb * 6.0;
            c.rig.group.position.z = Math.max(1.3, curZ);
            var atGate = curZ <= 2.3;
            if (atGate && t > c.nextSlashAt && typeof Models !== 'undefined' && typeof Models.triggerSoldierMelee === 'function') {
              c.nextSlashAt = t + 1.7 + (i % 3) * 0.4;
              Models.triggerSoldierMelee(c.rig.group);
            }
            updateFigure(c.rig, dt * 1.1, atGate ? 0.2 : 2.1, atGate ? 'melee' : 'walk');
          } else {
            // Approach ladder base (z = 2.65), then climb cleanly on the outside face of the bamboo rungs!
            var approachSpan = 2.6;
            var localT = Math.max(0, t - c.climbDelay);
            if (localT < approachSpan) {
              var a = localT / approachSpan;
              c.rig.group.position.z = c.laneZ + (2.65 - c.laneZ) * a;
              c.rig.group.position.y = 0;
              updateFigure(c.rig, dt * 1.1, 1.9, 'walk');
            } else {
              var climbK = Math.max(0, Math.min(1, (localT - approachSpan) / 6.2));
              var yPos = climbK * (c.maxClimbY || 2.45);
              c.rig.group.position.z = 2.65 - yPos * 0.28;
              c.rig.group.position.y = yPos;
              updateFigure(c.rig, dt, 1.4, 'climb');
            }
          }
        }

        // Qing defenders firing staggered musket volleys down from the rampart
        for (var d = 0; d < defenders.length; d++) {
          var def = defenders[d];
          if (t > def.nextFireAt) {
            def.nextFireAt = t + 2.8 + (d % 3) * 0.7;
            if (typeof Models !== 'undefined' && typeof Models.triggerSoldierFire === 'function') {
              Models.triggerSoldierFire(def.rig.group);
            }
            if (ctx && ctx.effects && typeof ctx.effects.muzzleFlash === 'function') {
              ctx.effects.muzzleFlash(
                { x: def.x, y: 5.55, z: -0.25 },
                { x: 0, y: -0.35, z: 0.94 }
              );
            }
          }
          updateFigure(def.rig, dt, 0, 'aim', { aimPitch: -0.28 });
        }

        // Real breach fire columns & drifting siege smoke replacing chunky spheres
        if (ctx && ctx.effects && t > fireTick + 0.13) {
          fireTick = t;
          if (typeof ctx.effects.fireColumn === 'function') {
            ctx.effects.fireColumn({ x: -2.2, y: 0.5, z: 0.6 }, dt, { force: true, scale: 1.0 });
            ctx.effects.fireColumn({ x: 2.3, y: 0.5, z: 0.5 }, dt, { force: true, scale: 0.95 });
          }
          if (typeof ctx.effects.smoke === 'function') {
            var sx = -12 + ((Math.floor(t * 3) * 5) % 24);
            ctx.effects.smoke(
              { x: sx, y: 4.3, z: -2.2 },
              { color: 0x453e38, opacity: 0.30, scale: 0.75, grow: 1.35, rise: 0.7, count: 1 }
            );
          }
        }

        // Incoming ballistic artillery shell arc every 1.8s with glowing smoke trail.
        var period = 1.8;
        var shellU = (t % period) / period;
        var shellPrevU = Math.max(0, shellU - 0.06);
        shell.visible = true;
        var hitX = -10 + ((Math.floor(t / period) * 7) % 20);
        shell.position.set(
          hitX,
          12.0 * (1 - shellU) + 4.4 * shellU + Math.sin(shellU * Math.PI) * 3.5,
          -24 + shellU * 23
        );
        if (shellTrail) {
          shellPrev.set(
            hitX,
            12.0 * (1 - shellPrevU) + 4.4 * shellPrevU + Math.sin(shellPrevU * Math.PI) * 3.5,
            -24 + shellPrevU * 23
          );
          shellTrail.update(shellPrev, shell.position);
        }

        if (ctx && ctx.effects && t > blew + period) {
          blew = t;
          ctx.effects.explosion({ x: hitX, y: 4.6, z: -1.2 });
          if (typeof Cinematics !== 'undefined' && Cinematics.addCineShake) {
            Cinematics.addCineShake(0.32);
          }
        }
      },
      dispose: function () {
        if (shellTrail && typeof shellTrail.dispose === 'function') shellTrail.dispose();
        blenderSet.cancel();
        disposeGroup(group);
      },
    };
  }

  // --- Set 4: the fort taken, 26 February 1841, afternoon/twilight --------
  function theFall(ctx) {
    var group = new THREE.Group();
    group.name = 'scene-fall';

    // Courtyard ground (ends cleanly behind the seawall at z = -12)
    group.add(plane(240, 120, 0x9b8262, 0, 0, 48, { roughness: 1 }));
    // Animated twilight Pearl River strait extending seamlessly behind the fort wall
    var sea = createAnimatedSea(320, 190, 32, 22, 0x1d3d61, -0.02, -106, {
      amp: 0.13,
      speed: 1.05,
      opacity: 0.95,
    });
    group.add(sea);
    // Distant silhouetted twilight ridges flanking the river mouth for the elevated Shot 2 panorama
    group.add(createCoastalHeadland({ x: -64, z: -98, radius: 34, height: 20, rockColor: 0x333544, peakColor: 0x292b3b, peaks: 3 }));
    group.add(createCoastalHeadland({ x: 68, z: -104, radius: 38, height: 22, rockColor: 0x323442, peakColor: 0x272a39, peaks: 3 }));

    group.add(Models.makeFortWall(40, 4.2));
    var wall2 = Models.makeFortWall(26, 4.2);
    wall2.position.set(-22, 0, 12);
    wall2.rotation.y = Math.PI / 2;
    group.add(wall2);

    // Warm twilight brazier + rim light catching the bronze Humen Bell & captured artillery
    if (typeof Models.makeTorchBrazier === 'function') {
      var brazier = Models.makeTorchBrazier();
      brazier.position.set(2.8, 0, 8.2);
      group.add(brazier);
    }
    var bellRimLight = addPointLight(group, 0xff9b48, 2.5, 16, 2.8, 2.2, 8.2);
    var flagLight = addPointLight(group, 0xffb36c, 1.5, 14, -1.8, 6.2, 1.5);

    var fallback = new THREE.Group();
    group.add(fallback);
    for (var g = 0; g < 4; g++) {
      var gun = Models.makeCannon();
      gun.position.set(-12 + g * 8, 0, 8 + (g % 2) * 2);
      gun.rotation.y = Math.PI * 0.5 + g * 0.2;
      fallback.add(gun);
    }
    var flagFallback = box(0.08, 2.2, 3.2, 0x9c2b25, -3, 5.2, -0.5);
    fallback.add(flagFallback);
    fallback.add(box(0.12, 3.4, 0.12, 0x4a3421, -3, 5.4, -2.0));

    var blenderSet = mountBlenderSet('fall', group, null, function () {
      fallback.visible = false;
    });

    // Anchored British fleet (HMS Blenheim flagship + 2 frigates) visible across the twilight strait
    var ships = [];
    var fleetDefs = [
      { x: -18, z: -48, rot: 0.24, s: 1.35 },
      { x: 16, z: -58, rot: -0.18, s: 1.25 },
      { x: -4, z: -76, rot: 0.08, s: 1.15 },
    ];
    for (var s = 0; s < fleetDefs.length; s++) {
      var ship = Models.makeShip();
      ship.position.set(fleetDefs[s].x, -0.55, fleetDefs[s].z);
      ship.rotation.y = fleetDefs[s].rot;
      ship.scale.setScalar(fleetDefs[s].s);
      group.add(ship);
      ships.push(ship);
    }

    // Armed solemn British garrison standing watch on the captured rampart
    var holders = [];
    for (var h = 0; h < 7; h++) {
      var variant = h === 2 ? 'officer' : (h % 2 ? 'marine' : 'british');
      var f = figure(variant, 'idle', h * 0.45, {
        weapon: variant === 'officer' ? 'saber' : 'musket',
        archetype: variant === 'officer' ? 'officer' : (variant === 'marine' ? 'marine' : 'rifleman'),
      });
      f.group.position.set(-15 + h * 5, 4.2, -0.8);
      // Outer sentries look seaward (-Z), inner guard oversees the captured courtyard (+Z)
      f.group.rotation.y = (h >= 2 && h <= 4) ? Math.PI : 0;
      group.add(f.group);
      holders.push(f);
    }

    var salute = 0;
    var wispTick = 0;
    return {
      group: group,
      blenderSet: blenderSet,
      update: function (t, dt) {
        updateAnimatedSea(sea, t);
        if (bellRimLight) bellRimLight.intensity = 2.3 + Math.sin(t * 7.8) * 0.25;
        if (flagLight) flagLight.intensity = 1.4 + Math.cos(t * 6.2) * 0.12;

        if (blenderSet.mounted) {
          var nodes = blenderSet.nodes;
          var base = blenderSet.base;
          if (nodes.BellBody && base.BellBody) {
            nodes.BellBody.rotation.z = base.BellBody.rz + Math.sin(t * 1.7) * 0.085;
          }
          if (nodes.FlagCloth && base.FlagCloth) {
            nodes.FlagCloth.rotation.y = base.FlagCloth.ry + Math.sin(t * 4.2) * 0.12;
            nodes.FlagCloth.rotation.z = base.FlagCloth.rz + Math.cos(t * 3.1) * 0.035;
          }
        } else {
          flagFallback.rotation.z = Math.sin(t * 1.6) * 0.06;
        }

        // Delicate twilight ash wisps & smoldering embers near the brazier (replacing ping-pong spheres!)
        if (ctx && ctx.effects && t > wispTick + 0.32) {
          wispTick = t;
          if (typeof ctx.effects.smoke === 'function') {
            ctx.effects.smoke(
              { x: -4.8 + Math.sin(t * 0.7) * 3.5, y: 0.8, z: 7.2 + Math.cos(t * 0.6) * 2.5 },
              { color: 0x6f6873, opacity: 0.20, scale: 0.55, grow: 1.15, rise: 0.55, count: 1 }
            );
          }
          if (typeof ctx.effects.fireColumn === 'function') {
            ctx.effects.fireColumn({ x: 2.8, y: 1.3, z: 8.2 }, dt, { force: true, scale: 0.55 });
          }
        }

        for (var i = 0; i < holders.length; i++) {
          updateFigure(holders[i], dt, 0, 'idle');
        }
        for (var s2 = 0; s2 < ships.length; s2++) {
          ships[s2].position.y = -0.55 + Math.sin(t * 0.8 + s2 * 1.2) * 0.11;
          ships[s2].rotation.z = Math.sin(t * 0.65 + s2) * 0.018;
        }
        // HMS Blenheim & consorts firing dignified minute-gun honor salutes across the strait
        if (ctx && ctx.effects && t > salute + 1.25) {
          salute = t;
          var firingShip = ships[Math.floor(t / 2.5) % 2];
          ctx.effects.muzzleFlash(
            { x: firingShip.position.x + 1.5, y: 2.3, z: firingShip.position.z + 5.5 },
            { x: 0.2, y: 0.14, z: 0.95 },
            { big: true }
          );
          if (typeof ctx.effects.smoke === 'function') {
            ctx.effects.smoke(
              { x: firingShip.position.x + 1.8, y: 2.6, z: firingShip.position.z + 6.5 },
              { color: 0xe2dfd8, opacity: 0.34, scale: 0.85, grow: 1.5, rise: 0.55, count: 2 }
            );
          }
        }
      },
      dispose: function () {
        blenderSet.cancel();
        disposeGroup(group);
      },
    };
  }

  return {
    MODEL_URLS: MODEL_URLS,
    preloadModels: preloadModels,
    loadCinematicModel: loadCinematicModel,
    registerModel: registerModel,
    hasModel: hasModel,
    opiumDestruction: opiumDestruction,
    squadronApproach: squadronApproach,
    rearAssault: rearAssault,
    theFall: theFall,
    figure: figure,
    qingFigure: qingFigure,
  };
})();

if (typeof module !== 'undefined') module.exports = Scenes;
