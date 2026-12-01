// Builds the low-poly Humen scene: beach, sea, U-shaped fort, cannons, ships.
// Exposes `buildWorld(scene)` -> { fort, walls, sea, ships, cannons } in the browser;
// also guarded for Node tooling consistency.

var buildWorld = (function () {
  function buildWorld(scene) {
    var group = new THREE.Group();
    group.name = 'world';
    scene.add(group);

    // --- Sky / fog / lights ---
    scene.background = new THREE.Color(0x9fc7e8);
    scene.fog = new THREE.Fog(0x9fc7e8, 60, 220);

    // The lights live in the scene, not in `group`: the cinematics hide the
    // world group, and the sets still need to be lit.
    var hemi = new THREE.HemisphereLight(0xcfe8ff, 0xe6cf9a, 0.85);
    scene.add(hemi);

    var sun = new THREE.DirectionalLight(0xfff2d8, 1.1);
    sun.position.set(40, 60, -20);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.left = -70;
    sun.shadow.camera.right = 70;
    sun.shadow.camera.top = 70;
    sun.shadow.camera.bottom = -70;
    sun.shadow.camera.far = 180;
    scene.add(sun);

    // --- Procedural ground texture (offline Canvas, safe in Node fake-canvas) ---
    function makeGroundTexture() {
      if (typeof document === 'undefined') return null;
      var canvas = document.createElement('canvas');
      canvas.width = 256;
      canvas.height = 256;
      var ctx = canvas.getContext && canvas.getContext('2d');
      if (!ctx) return null;
      ctx.fillStyle = '#e8e2d5';
      ctx.fillRect(0, 0, 256, 256);
      // Soft wind-blown sand / mud strata bands
      for (var y = 0; y < 256; y += 8) {
        ctx.fillStyle = (y % 16 === 0) ? 'rgba(130, 110, 82, 0.08)' : 'rgba(255, 250, 238, 0.07)';
        ctx.fillRect(0, y, 256, 4);
      }
      // Deterministic pebble & grit speckles
      var seed = 1841;
      for (var p = 0; p < 520; p++) {
        seed = (seed * 16807) % 2147483647;
        var px = seed % 256;
        seed = (seed * 16807) % 2147483647;
        var py = seed % 256;
        var sz = (p % 7 === 0) ? 4 : 2;
        ctx.fillStyle = (p % 3 === 0) ? 'rgba(90, 74, 52, 0.14)' : 'rgba(255, 252, 240, 0.11)';
        ctx.fillRect(px, py, sz, sz);
      }
      var tex = new THREE.CanvasTexture(canvas);
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      tex.repeat.set(16, 10);
      return tex;
    }

    var sandTex = makeGroundTexture();
    var dirtTex = sandTex ? sandTex.clone() : null;
    if (dirtTex) {
      dirtTex.repeat.set(5, 4);
      dirtTex.needsUpdate = true;
    }

    // --- Ground: sandy beach strip + inland dirt ---
    var sandMat = new THREE.MeshStandardMaterial({ color: 0xe3cd9a, map: sandTex || null, roughness: 1.0 });
    var sand = new THREE.Mesh(
      new THREE.PlaneGeometry(240, 120),
      sandMat
    );
    sand.rotation.x = -Math.PI / 2;
    sand.position.set(0, 0, 10);
    sand.receiveShadow = true;
    group.add(sand);

    // Dirt courtyard inside the fort
    var dirtMat = new THREE.MeshStandardMaterial({ color: 0xb59a6e, map: dirtTex || null, roughness: 1.0 });
    var dirt = new THREE.Mesh(
      new THREE.PlaneGeometry(40, 28),
      dirtMat
    );
    dirt.rotation.x = -Math.PI / 2;
    dirt.position.set(0, 0.02, 24);
    dirt.receiveShadow = true;
    group.add(dirt);

    // --- Sculpted Coastal Cliffs / Headlands framing the estuary ---
    var cliffMat = new THREE.MeshStandardMaterial({ color: 0x6b6254, roughness: 0.96 });
    var cliffCapMat = new THREE.MeshStandardMaterial({ color: 0x526344, roughness: 0.94 });
    var cliffGroup = new THREE.Group();
    cliffGroup.name = 'coastal-cliffs';
    var cliffDefs = [
      { x: -78, z: -52, sx: 26, sy: 16, sz: 22, rot: 0.4 },
      { x: 78, z: -48, sx: 28, sy: 18, sz: 24, rot: -0.5 },
      { x: -94, z: 10, sx: 24, sy: 14, sz: 28, rot: 0.8 },
      { x: 96, z: 14, sx: 26, sy: 15, sz: 26, rot: -0.7 },
    ];
    var cliffGeo = new THREE.ConeGeometry(1, 1, 7);
    for (var cli = 0; cli < cliffDefs.length; cli++) {
      var cl = cliffDefs[cli];
      var peak = new THREE.Group();
      peak.position.set(cl.x, 0, cl.z);
      peak.rotation.y = cl.rot;
      var rock = new THREE.Mesh(cliffGeo, cliffMat);
      rock.scale.set(cl.sx, cl.sy, cl.sz);
      rock.position.y = cl.sy * 0.42;
      rock.castShadow = false;
      rock.receiveShadow = true;
      var cap = new THREE.Mesh(cliffGeo, cliffCapMat);
      cap.scale.set(cl.sx * 0.72, cl.sy * 0.56, cl.sz * 0.72);
      cap.position.set(cl.sx * 0.28, cl.sy * 0.28, cl.sz * 0.14);
      cap.castShadow = false;
      peak.add(rock, cap);
      cliffGroup.add(peak);
    }
    group.add(cliffGroup);

    // --- Sea: plane beyond the beach (north, -Z) with transparency ---
    // Waterline at z = -45 so the landing beach (spawns at z -38..-43) is dry.
    var seaGeo = new THREE.PlaneGeometry(300, 180, 32, 20);
    var seaBaseZ = null;
    if (seaGeo.attributes && seaGeo.attributes.position) {
      var sPos = seaGeo.attributes.position;
      seaBaseZ = new Float32Array(sPos.count);
      for (var si = 0; si < sPos.count; si++) seaBaseZ[si] = sPos.getZ(si);
    }
    var sea = new THREE.Mesh(
      seaGeo,
      new THREE.MeshStandardMaterial({
        color: 0x2a6ea6,
        transparent: true,
        opacity: 0.85,
        roughness: 0.35,
        metalness: 0.05,
      })
    );
    sea.rotation.x = -Math.PI / 2;
    sea.position.set(0, 0.02, -135);
    sea.receiveShadow = true;
    group.add(sea);

    // --- Fort: U-shaped wall opening toward the sea (-Z) ---
    // Player stands inside. The seaward face is a LOW battery parapet
    // (~1.3 m + parapet lip) the player can fire over; the U opens
    // toward the sea via two angled "horn" arms extending north from
    // the side walls. No embrasures — the fort cannons are props for
    // now; the interactive cannon arrives with its own task.
    var fort = new THREE.Group();
    fort.name = 'fort';
    fort.position.set(0, 0, 20);

    var parapetHeight = 1.3;
    var wallHeight = 4;
    var walls = [];
    var colliders = []; // fort-local boxes for the physics world

    function addFortCollider(localX, localZ, angle, length, thickness, height) {
      colliders.push({
        x: fort.position.x + localX,
        z: fort.position.z + localZ,
        angle: angle || 0,
        length: length,
        thickness: thickness,
        height: height,
      });
    }

    // North battery parapet (sea side), ~40 wide, low enough to see/fire over
    var northWall = Models.makeFortWall(40, parapetHeight, { kind: 'parapet' });
    northWall.position.set(0, 0, -14);
    fort.add(northWall);
    walls.push(northWall);
    // Low seaward parapet: blocks bodies, lets musket balls clear its top.
    addFortCollider(0, -14, 0, 40, 1.4, parapetHeight);

    // Horn arms extending toward the sea at both corners (the "U" opening)
    var westArm = Models.makeFortWall(10, wallHeight, { kind: 'arm' });
    westArm.rotation.y = Math.PI / 3;
    westArm.position.set(-23, 0, -16);
    fort.add(westArm);
    walls.push(westArm);
    addFortCollider(-23, -16, Math.PI / 3, 10, 1.4, wallHeight);

    var eastArm = Models.makeFortWall(10, wallHeight, { kind: 'arm' });
    eastArm.rotation.y = -Math.PI / 3;
    eastArm.position.set(23, 0, -16);
    fort.add(eastArm);
    walls.push(eastArm);
    addFortCollider(23, -16, -Math.PI / 3, 10, 1.4, wallHeight);

    // South wall (behind player) - taller watchtower-ish, same builder
    var southWall = Models.makeFortWall(40, wallHeight + 1, { kind: 'landward', gate: true, face: -1 });
    southWall.position.set(0, 0, 14);
    fort.add(southWall);
    walls.push(southWall);
    addFortCollider(0, 14, 0, 40, 1.4, wallHeight + 1);

    // West / East side walls (connecting north and south)
    var westWall = Models.makeFortWall(28, wallHeight, { kind: 'side', face: 1 });
    westWall.rotation.y = Math.PI / 2;
    westWall.position.set(-20, 0, 0);
    fort.add(westWall);
    walls.push(westWall);
    addFortCollider(-20, 0, Math.PI / 2, 28, 1.4, wallHeight);

    var eastWall = Models.makeFortWall(28, wallHeight, { kind: 'side', face: -1 });
    eastWall.rotation.y = Math.PI / 2;
    eastWall.position.set(20, 0, 0);
    fort.add(eastWall);
    walls.push(eastWall);
    addFortCollider(20, 0, Math.PI / 2, 28, 1.4, wallHeight);

    // Small stone watchtower at the south-west corner (non-interactive prop)
    var tower = Models.makeTower(4, 7);
    tower.position.set(-18, 0, 12);
    fort.add(tower);
    var towerRoof = new THREE.Mesh(
      new THREE.ConeGeometry(3.2, 2.2, 4),
      new THREE.MeshStandardMaterial({ color: 0x8a5a3a, roughness: 0.9 })
    );
    towerRoof.position.set(-18, 8.32, 12);
    towerRoof.rotation.y = Math.PI / 4;
    towerRoof.castShadow = true;
    fort.add(towerRoof);
    addFortCollider(-18, 12, 0, 4, 4, 7);

    // --- Qing unit banners (cloth waves in world.update) ---
    var flags = [];
    var flagDefs = [
      { x: -18, y: 9.0, z: 12, phase: 0 },
      { x: -16, y: 5.0, z: 14, phase: 1.7 },
      { x: 16, y: 5.0, z: 14, phase: 3.4 },
    ];
    for (var f = 0; f < flagDefs.length; f++) {
      var flag = Models.makeFlag();
      flag.position.set(flagDefs[f].x, flagDefs[f].y, flagDefs[f].z);
      fort.add(flag);
      flags.push({ cloth: flag.userData.cloth, phase: flagDefs[f].phase });
    }

    group.add(fort);

    // --- Cannons: 4 props inside the fort facing the sea ---
    var cannons = [];
    var cannonPositions = [
      { x: -12, z: -10 },
      { x: -4, z: -11 },
      { x: 4, z: -11 },
      { x: 12, z: -10 },
    ];
    var platformGeo = new THREE.BoxGeometry(3.0, 0.12, 3.4);
    var platformMat = new THREE.MeshStandardMaterial({ color: 0x6a5136, roughness: 0.95 });
    for (var c = 0; c < cannonPositions.length; c++) {
      var platform = new THREE.Mesh(platformGeo, platformMat);
      platform.position.set(cannonPositions[c].x, 0.06, cannonPositions[c].z - 0.5);
      platform.receiveShadow = true;
      platform.castShadow = false;
      platform.userData.type = 'gun-platform';
      fort.add(platform);
      var cannon = Models.makeCannon();
      cannon.position.set(cannonPositions[c].x, 0.12, cannonPositions[c].z);
      // Barrel of makeCannon points along -Z (north, toward the sea) — no flip needed
      fort.add(cannon);
      cannons.push(cannon);
      // Carriage + barrel footprint, slightly back from the muzzle.
      addFortCollider(cannonPositions[c].x, cannonPositions[c].z - 0.4, 0, 0.8, 2.4, 1.1);
    }

    // --- Jingals (wall guns) along the seaward parapet ---
    var jingals = [];
    var jingalXs = [-18, -8, 8, 18];
    for (var jg = 0; jg < jingalXs.length; jg++) {
      var jingal = Models.makeJingal();
      jingal.position.set(jingalXs[jg], 1.54, -14);
      fort.add(jingal);
      jingals.push(jingal);
    }

    // --- Firing Banquettes (Banquetas de tiro tras el parapeto norte) ---
    var firingSteps = [];
    var stepColliders = [];
    var stepXs = [-8, 0, 8];
    for (var fsi = 0; fsi < stepXs.length; fsi++) {
      if (typeof Models.makeFiringStep === 'function') {
        var step = Models.makeFiringStep(4.2);
        step.position.set(stepXs[fsi], 0, -12.4);
        fort.add(step);
        firingSteps.push(step);
      }
      stepColliders.push({
        x: fort.position.x + stepXs[fsi],
        y: 0.13,
        z: fort.position.z - 12.4,
        angle: 0,
        length: 4.2,
        thickness: 1.25,
        height: 0.26,
      });
      stepColliders.push({
        x: fort.position.x + stepXs[fsi],
        y: 0.06,
        z: fort.position.z - 11.45,
        angle: 0,
        pitch: -0.24,
        length: 4.2,
        thickness: 0.9,
        height: 0.14,
      });
    }

    // --- Fort Torches / Braziers (4 shadowless lights for dusk/night) ---
    var torches = [];
    var torchSpots = [
      { x: -16, y: 1.3, z: -13.3 },
      { x: 16, y: 1.3, z: -13.3 },
      { x: -13, y: 0, z: 2.5 },
      { x: 13, y: 0, z: 2.5 },
    ];
    for (var ti = 0; ti < torchSpots.length; ti++) {
      var ts = torchSpots[ti];
      var brazier = typeof Models.makeTorchBrazier === 'function' ? Models.makeTorchBrazier() : new THREE.Group();
      brazier.position.set(ts.x, ts.y, ts.z);
      fort.add(brazier);
      var light = new THREE.PointLight(0xff8a30, 0, 24, 1.6);
      light.castShadow = false;
      light.position.set(ts.x, ts.y + 1.5, ts.z);
      fort.add(light);
      torches.push({
        mesh: brazier,
        flame: brazier.userData ? brazier.userData.flame : null,
        light: light,
        baseIntensity: 0,
        phase: ti * 1.7,
      });
    }

    // --- Progressive fort breach marks (hidden until integrity drops) ---
    var breachMarks = [];
    var breachCoords = [
      { x: -10, y: 0.85, z: -14.75 },
      { x: 10, y: 0.85, z: -14.75 },
      { x: -3, y: 0.9, z: -14.75 },
      { x: 4, y: 0.9, z: -14.75 },
    ];
    var breachMat = new THREE.MeshStandardMaterial({ color: 0x1b1512, roughness: 0.98 });
    var breachGeo = new THREE.BoxGeometry(2.2, 0.95, 0.25);
    for (var bi = 0; bi < breachCoords.length; bi++) {
      var bm = new THREE.Mesh(breachGeo, breachMat);
      bm.position.set(breachCoords[bi].x, breachCoords[bi].y, breachCoords[bi].z);
      bm.visible = false;
      fort.add(bm);
      breachMarks.push(bm);
    }
    var fortDamageLevel = 0;
    function setFortDamageState(integrity) {
      var val = typeof integrity === 'number' ? integrity : 100;
      fortDamageLevel = val <= 35 ? 2 : (val <= 70 ? 1 : 0);
      var visibleCount = fortDamageLevel === 2 ? 4 : (fortDamageLevel === 1 ? 2 : 0);
      for (var i = 0; i < breachMarks.length; i++) {
        breachMarks[i].visible = i < visibleCount;
      }
    }
    function getDamageSmokePoints() {
      var pts = [];
      var visibleCount = fortDamageLevel === 2 ? 4 : (fortDamageLevel === 1 ? 2 : 0);
      for (var i = 0; i < visibleCount; i++) {
        pts.push({
          x: fort.position.x + breachCoords[i].x,
          y: breachCoords[i].y + 0.45,
          z: fort.position.z + breachCoords[i].z + 0.35,
        });
      }
      return pts;
    }

    // --- Medical Aid Stations (Zonas de curación / botiquines) ---
    var medicalStations = [];
    var medSpots = [
      { x: -14.5, z: 3.5, rot: 0.35 },
      { x: 14.5, z: 3.5, rot: -0.35 },
    ];
    for (var mi = 0; mi < medSpots.length; mi++) {
      if (typeof Models.makeMedicalStation === 'function') {
        var station = Models.makeMedicalStation();
        station.position.set(medSpots[mi].x, 0, medSpots[mi].z);
        station.rotation.y = medSpots[mi].rot;
        fort.add(station);
        medicalStations.push(station);
      }
    }

    // --- Bamboo Assault Ladders (appear on exterior north wall in later phases) ---
    var ladders = [];
    var ladderXs = [-13, -5, 5, 13];
    for (var ldi = 0; ldi < ladderXs.length; ldi++) {
      if (typeof Models.makeAssaultLadder === 'function') {
        var ladder = Models.makeAssaultLadder(2.4);
        ladder.position.set(ladderXs[ldi], 0, -15.05);
        ladder.rotation.x = 0.22;
        ladder.visible = false;
        fort.add(ladder);
        ladders.push(ladder);
      }
    }

    // --- Tactical Beachhead Cover (landed sandbag breastworks & supply crates) ---
    // Kept in separate `beachCover` & `coverColliders` arrays so fort wall
    // collider contracts stay untouched while British AI can take real physical cover.
    var beachCover = [];
    var coverColliders = [];
    var coverDefs = [
      { id: 'cover-w-outer', x: -15, z: -22, rot: 0.14, len: 3.4 },
      { id: 'cover-w-inner', x: -6.5, z: -13.5, rot: 0.08, len: 3.2 },
      { id: 'cover-center', x: 0.5, z: -24.5, rot: -0.05, len: 3.6 },
      { id: 'cover-e-inner', x: 7.5, z: -13.0, rot: -0.10, len: 3.2 },
      { id: 'cover-e-outer', x: 15.5, z: -21.5, rot: -0.15, len: 3.4 },
    ];
    for (var bci = 0; bci < coverDefs.length; bci++) {
      var cd = coverDefs[bci];
      var coverGroup = new THREE.Group();
      coverGroup.position.set(cd.x, 0, cd.z);
      coverGroup.rotation.y = cd.rot;
      if (typeof Models.makeSandbagWall === 'function') {
        var sb = Models.makeSandbagWall(cd.len);
        sb.scale.set(1, 1.32, 1.25); // ~0.92 m tall: shields kneeling soldiers, clears standing fire
        coverGroup.add(sb);
      }
      if (typeof Models.makePowderBarrel === 'function') {
        var brl = Models.makePowderBarrel();
        brl.position.set(cd.len * 0.42, 0, -0.45);
        coverGroup.add(brl);
      }
      group.add(coverGroup);
      // Cover slots sit on the seaward (-Z) side, shielded from fort fire (+Z).
      beachCover.push({
        id: cd.id,
        x: cd.x,
        z: cd.z,
        radius: cd.len * 0.5,
        mesh: coverGroup,
        slots: [
          { x: cd.x - 0.85, z: cd.z - 1.05 },
          { x: cd.x + 0.85, z: cd.z - 1.05 },
        ],
      });
      coverColliders.push({
        x: cd.x,
        y: 0.46,
        z: cd.z,
        angle: cd.rot,
        length: cd.len,
        thickness: 0.72,
        height: 0.92,
      });
    }

    // --- Explosive Powder Barrels on the landing beach (shoot to detonate!) ---
    var explosiveBarrels = [];
    var expBarrelCoords = [
      { id: 'barrel-w1', x: -11.4, z: -19.5 },
      { id: 'barrel-w2', x: -2.4, z: -14.8 },
      { id: 'barrel-e1', x: 4.5, z: -16.2 },
      { id: 'barrel-e2', x: 12.2, z: -19.0 },
    ];
    var expBandMat = new THREE.MeshStandardMaterial({ color: 0xb8221e, roughness: 0.55, emissive: 0x3a0908, emissiveIntensity: 0.45 });
    var expBandGeo = new THREE.CylinderGeometry(0.36, 0.36, 0.34, 10);
    var expFuseGeo = new THREE.SphereGeometry(0.08, 6, 5);
    var expFuseMat = new THREE.MeshBasicMaterial({ color: 0xffaa33 });
    for (var ebi = 0; ebi < expBarrelCoords.length; ebi++) {
      var ebc = expBarrelCoords[ebi];
      var bGroup = new THREE.Group();
      if (typeof Models.makePowderBarrel === 'function') {
        bGroup.add(Models.makePowderBarrel());
      }
      var redBand = new THREE.Mesh(expBandGeo, expBandMat);
      redBand.position.y = 0.45;
      redBand.castShadow = false;
      var ember = new THREE.Mesh(expFuseGeo, expFuseMat);
      ember.position.set(0, 0.94, 0);
      bGroup.add(redBand, ember);
      bGroup.position.set(ebc.x, 0, ebc.z);
      bGroup.userData = { type: 'explosive-barrel', id: ebc.id };
      group.add(bGroup);
      explosiveBarrels.push({
        id: ebc.id,
        x: ebc.x,
        y: 0.55,
        z: ebc.z,
        radius: 0.78,
        damage: 145,
        blastRadius: 6.5,
        exploded: false,
        mesh: bGroup,
      });
    }
    function resetBarrels() {
      for (var i = 0; i < explosiveBarrels.length; i++) {
        explosiveBarrels[i].exploded = false;
        if (explosiveBarrels[i].mesh) explosiveBarrels[i].mesh.visible = true;
      }
    }

    // --- Taku 1859 Iron Mud Stakes (visible only in the Taku Forts theater) ---
    var takuStakes = new THREE.Group();
    takuStakes.name = 'taku-stakes';
    var stakeGeo = new THREE.ConeGeometry(0.11, 1.35, 5);
    var stakeMat = new THREE.MeshStandardMaterial({ color: 0x3b352f, roughness: 0.75, metalness: 0.45 });
    for (var sti0 = -22; sti0 <= 22; sti0 += 4) {
      var stake = new THREE.Mesh(stakeGeo, stakeMat);
      stake.position.set(sti0 + ((sti0 % 8 === 0) ? 0.6 : -0.6), 0.45, -31 + (Math.abs(sti0) % 5) * 1.1);
      stake.rotation.x = -0.38;
      stake.rotation.z = (sti0 % 3 - 1) * 0.14;
      stake.castShadow = false;
      takuStakes.add(stake);
    }
    takuStakes.visible = false;
    group.add(takuStakes);

    // --- 5-Battle Visual Themes (Chuenpi, Humen, Canton, Zhenjiang, Taku 1859) ---
    var MISSION_THEMES = {
      chuenpi: {
        sand: 0xdcc492, dirt: 0xb29668, sea: 0x2b74a8, cliff: 0x71685a, cap: 0x566845,
        sky: 0xa4cee8, fog: 0xa4cee8, hemiSky: 0xd4ebff, hemiGround: 0xe3cc96, sun: 0xfff3da,
        stakes: false, junks: true, chain: false, gunboatsClose: false, forcedWeather: null,
      },
      humen: {
        sand: 0xe3cd9a, dirt: 0xb59a6e, sea: 0x2a6ea6, cliff: 0x6b6254, cap: 0x526344,
        sky: 0x9fc7e8, fog: 0x9fc7e8, hemiSky: 0xcfe8ff, hemiGround: 0xe6cf9a, sun: 0xfff2d8,
        stakes: false, junks: true, chain: true, gunboatsClose: false, forcedWeather: null,
      },
      canton: {
        sand: 0x8f8a66, dirt: 0x7a6b54, sea: 0x3b6672, cliff: 0x555c4a, cap: 0x3f5d39,
        sky: 0x708090, fog: 0x768696, hemiSky: 0xaab8c6, hemiGround: 0x6c654d, sun: 0xe5e0d4,
        stakes: false, junks: false, chain: false, gunboatsClose: false, forcedWeather: 'storm',
      },
      zhenjiang: {
        sand: 0xc9a870, dirt: 0xa18356, sea: 0x5a705b, cliff: 0x7a654a, cap: 0x656c3d,
        sky: 0xe2c391, fog: 0xdcb985, hemiSky: 0xffe4b8, hemiGround: 0xb89660, sun: 0xffd796,
        stakes: false, junks: true, chain: false, gunboatsClose: false, forcedWeather: null,
      },
      taku: {
        sand: 0x6f6351, dirt: 0x635542, sea: 0x5d6955, cliff: 0x5b5346, cap: 0x4b513e,
        sky: 0x879088, fog: 0x848c84, hemiSky: 0xbcc4bc, hemiGround: 0x615646, sun: 0xf4e2c2,
        stakes: true, junks: false, chain: true, gunboatsClose: true, forcedWeather: null,
      },
    };
    var activeThemeId = 'humen';

    // --- Dynamic Wave Atmosphere (Day -> Sunset -> Night -> Dawn -> Storm) ---
    var currentAtmosphere = 'day';
    function setAtmosphereForWave(wave) {
      var w = wave || 1;
      var th = MISSION_THEMES[activeThemeId] || MISSION_THEMES.humen;
      var skyHex = th.sky;
      var fogHex = th.fog;
      var hemiSky = th.hemiSky;
      var hemiGround = th.hemiGround;
      var hemiInt = 0.85;
      var sunHex = th.sun;
      var sunInt = 1.1;
      var sunPos = [40, 60, -20];
      var torchBase = 0;
      currentAtmosphere = th.forcedWeather || 'day';

      if (th.forcedWeather === 'storm' && w <= 3) {
        hemiInt = 0.74;
        sunInt = 0.85;
        torchBase = 0.9;
      } else if (w >= 4 && w <= 6) {
        currentAtmosphere = 'sunset';
        skyHex = 0xd47d58; fogHex = 0xc97b5b;
        hemiSky = 0xffb88c; hemiGround = 0x7d583c; hemiInt = 0.78;
        sunHex = 0xff9254; sunInt = 1.05; sunPos = [-55, 22, -40];
        torchBase = 1.4;
      } else if (w === 7) {
        currentAtmosphere = 'night';
        skyHex = 0x162238; fogHex = 0x1a2942;
        hemiSky = 0x3b5885; hemiGround = 0x26211c; hemiInt = 0.55;
        sunHex = 0x9ab8e8; sunInt = 0.65; sunPos = [-30, 50, -35];
        torchBase = 2.8;
      } else if (w === 8) {
        currentAtmosphere = 'dawn';
        skyHex = 0x8fa3c7; fogHex = 0x9ca7c4;
        hemiSky = 0xd6d2ea; hemiGround = 0x8f7e66; hemiInt = 0.75;
        sunHex = 0xffcaa6; sunInt = 0.95; sunPos = [60, 20, -25];
        torchBase = 1.1;
      } else if (w >= 9) {
        currentAtmosphere = 'storm';
        skyHex = 0x627385; fogHex = 0x69798a;
        hemiSky = 0x9eb0c2; hemiGround = 0x6e604f; hemiInt = 0.72;
        sunHex = 0xffe4c4; sunInt = 0.9; sunPos = [35, 45, -20];
        torchBase = 1.25;
      }

      if (scene.background && scene.background.setHex) scene.background.setHex(skyHex);
      if (scene.fog && scene.fog.color && scene.fog.color.setHex) scene.fog.color.setHex(fogHex);
      if (hemi) {
        hemi.color.setHex(hemiSky);
        hemi.groundColor.setHex(hemiGround);
        hemi.intensity = hemiInt;
      }
      if (sun) {
        sun.color.setHex(sunHex);
        sun.intensity = sunInt;
        sun.position.set(sunPos[0], sunPos[1], sunPos[2]);
      }
      for (var tli = 0; tli < torches.length; tli++) {
        torches[tli].baseIntensity = torchBase;
        torches[tli].light.intensity = torchBase;
        if (torches[tli].flame) torches[tli].flame.visible = torchBase > 0 || fortDamageLevel > 0;
      }
    }
    function getAtmosphere() {
      return currentAtmosphere;
    }

    // --- Ships: 3 anchored offshore beyond the beach ---
    var ships = [];
    var shipDefs = [
      { x: -28, z: -95, rot: 0.25, scale: 1.0 },
      { x: 6, z: -115, rot: -0.15, scale: 1.25 },
      { x: 38, z: -100, rot: 0.5, scale: 0.9 },
    ];
    for (var s = 0; s < shipDefs.length; s++) {
      var ship = Models.makeShip();
      ship.position.set(shipDefs[s].x, -0.5, shipDefs[s].z);
      ship.userData.baseY = -0.5;
      ship.rotation.y = shipDefs[s].rot;
      ship.scale.setScalar(shipDefs[s].scale);
      group.add(ship);
      ships.push(ship);
    }

    // --- Historical fleet: Nemesis, war junks, the Bogue boom and rafts ---
    var steamers = [];
    var nemesis = Models.makeSteamer();
    nemesis.position.set(14, -0.35, -72);
    nemesis.rotation.y = -0.12;
    group.add(nemesis);
    steamers.push(nemesis);

    var junks = [];
    var junkDefs = [
      { x: -34, z: -64, rot: 0.18 },
      { x: -50, z: -74, rot: -0.22 },
      { x: 38, z: -66, rot: 0.34 },
    ];
    for (var j = 0; j < junkDefs.length; j++) {
      var junk = Models.makeJunk();
      junk.position.set(junkDefs[j].x, -0.3, junkDefs[j].z);
      junk.rotation.y = junkDefs[j].rot;
      group.add(junk);
      junks.push(junk);
    }

    var chain = Models.makeChainBoom();
    chain.position.set(0, 0, -52);
    group.add(chain);

    var fireRafts = [];
    var raftDefs = [
      { x: -10, z: -56, phase: 0.6 },
      { x: 18, z: -60, phase: 2.1 },
    ];
    for (var r = 0; r < raftDefs.length; r++) {
      var raft = Models.makeFireRaft();
      raft.position.set(raftDefs[r].x, 0.05, raftDefs[r].z);
      group.add(raft);
      fireRafts.push({ mesh: raft, baseY: 0.05, phase: raftDefs[r].phase, yaw: 0.2 + r * 0.5 });
    }

    var village = [];
    var villageDefs = [
      { x: -52, z: -18, rot: 0.3 },
      { x: 54, z: -12, rot: -0.4 },
    ];
    for (var v = 0; v < villageDefs.length; v++) {
      var town = Models.makeVillage();
      town.position.set(villageDefs[v].x, 0, villageDefs[v].z);
      town.rotation.y = villageDefs[v].rot;
      group.add(town);
      village.push(town);
    }

    // --- Active British Naval Targets & Telegraphed Broadsides ---
    var navalTargets = [
      { id: 'ship-west', name: 'HMS Melville', takuName: 'HMS Lee', group: ships[0], basePos: { x: -28, z: -95 }, takuPos: { x: -24, z: -64 }, hp: 260, maxHp: 260, hitRadius: 8.5, sunk: false, silencedUntil: 0, sinkDepth: 0 },
      { id: 'ship-center', name: 'HMS Blenheim', takuName: 'HMS Plover', group: ships[1], basePos: { x: 6, z: -115 }, takuPos: { x: 2, z: -58 }, hp: 320, maxHp: 320, hitRadius: 9.5, sunk: false, silencedUntil: 0, sinkDepth: 0 },
      { id: 'ship-steamer', name: 'HEIC Nemesis', takuName: 'HMS Kestrel', group: nemesis, basePos: { x: 14, z: -72 }, takuPos: { x: 26, z: -62 }, hp: 240, maxHp: 240, hitRadius: 7.8, sunk: false, silencedUntil: 0, sinkDepth: 0 },
    ];
    var navalSalvoCooldown = 11.0;
    var pendingSalvos = [];

    function resetNavalFleet() {
      var isTaku = activeThemeId === 'taku';
      navalSalvoCooldown = isTaku ? 7.5 : 11.0;
      pendingSalvos.length = 0;
      for (var i = 0; i < navalTargets.length; i++) {
        var nt = navalTargets[i];
        nt.maxHp = isTaku ? 220 : (i === 1 ? 320 : 250);
        nt.hp = nt.maxHp;
        nt.sunk = false;
        nt.silencedUntil = 0;
        nt.sinkDepth = 0;
        nt.displayName = isTaku ? nt.takuName : nt.name;
        var pos = isTaku ? nt.takuPos : nt.basePos;
        if (nt.group) {
          nt.group.position.x = pos.x;
          nt.group.position.z = pos.z;
          nt.group.rotation.x = 0;
          nt.group.rotation.z = 0;
        }
      }
    }

    function applyMissionTheme(themeId) {
      var id = MISSION_THEMES[themeId] ? themeId : 'humen';
      activeThemeId = id;
      var th = MISSION_THEMES[id];
      sandMat.color.setHex(th.sand);
      dirtMat.color.setHex(th.dirt);
      if (sea && sea.material && sea.material.color) sea.material.color.setHex(th.sea);
      cliffMat.color.setHex(th.cliff);
      cliffCapMat.color.setHex(th.cap);
      takuStakes.visible = !!th.stakes;
      for (var ji0 = 0; ji0 < junks.length; ji0++) junks[ji0].visible = !!th.junks;
      if (chain) chain.visible = !!th.chain;
      resetBarrels();
      resetNavalFleet();
      setAtmosphereForWave(1);
      return id;
    }

    function damageShip(ship, dmg, nowTime) {
      if (!ship || ship.sunk) return { sunk: false, silenced: false };
      ship.hp = Math.max(0, (ship.hp || 0) - (dmg || 100));
      var now = nowTime || 0;
      if (ship.hp <= 0) {
        if (activeThemeId === 'taku') {
          ship.sunk = true;
          return { sunk: true, silenced: true, name: ship.displayName || ship.name };
        }
        ship.silencedUntil = now + 45;
        ship.hp = Math.round(ship.maxHp * 0.4);
        return { sunk: false, silenced: true, name: ship.displayName || ship.name };
      }
      return { sunk: false, silenced: false, name: ship.displayName || ship.name };
    }

    function updateNavalCombat(dt, ctx) {
      if (!ctx || !ctx.playing) return;
      var now = ctx.time || 0;
      var wave = ctx.wave || 1;
      // Resolve telegraphed incoming shells.
      for (var pi = pendingSalvos.length - 1; pi >= 0; pi--) {
        var sv = pendingSalvos[pi];
        sv.remaining -= dt;
        if (sv.remaining <= 0) {
          pendingSalvos.splice(pi, 1);
          if (typeof ctx.onNavalImpact === 'function') ctx.onNavalImpact(sv.ship, sv.target);
        }
      }

      if (wave < 2 && activeThemeId !== 'taku') return;
      navalSalvoCooldown -= dt;
      if (navalSalvoCooldown > 0) return;

      var activeShips = [];
      for (var si = 0; si < navalTargets.length; si++) {
        var sh = navalTargets[si];
        if (!sh.sunk && (sh.silencedUntil || 0) <= now) activeShips.push(sh);
      }
      if (!activeShips.length) {
        navalSalvoCooldown = 6.0;
        return;
      }

      var shooter = activeShips[Math.floor(Math.random() * activeShips.length)];
      var interval = activeThemeId === 'taku' ? Math.max(8.5, 13.5 - wave * 0.8) : Math.max(11.0, 17.5 - wave * 0.7);
      navalSalvoCooldown = interval;
      // Aim near the north parapet / courtyard or splash dramatically on the beach.
      var hitFort = Math.random() < 0.65;
      var target = {
        x: (Math.random() * 2 - 1) * (hitFort ? 14 : 20),
        y: 0.15,
        z: hitFort ? (7 + Math.random() * 11) : (-8 - Math.random() * 16),
      };
      var warnSec = 1.4;
      pendingSalvos.push({ ship: shooter, target: target, remaining: warnSec });
      if (typeof ctx.onNavalTelegraph === 'function') {
        ctx.onNavalTelegraph(shooter, target, warnSec);
      }
    }

    function getActiveNavalThreat() {
      if (activeThemeId !== 'taku') return null;
      for (var i = 0; i < navalTargets.length; i++) {
        var nt = navalTargets[i];
        if (!nt.sunk && nt.hp > 0) {
          return {
            label: 'Cañonera ' + (nt.displayName || nt.takuName),
            hp: nt.hp,
            maxHp: nt.maxHp,
            kind: 'gunboat',
          };
        }
      }
      return null;
    }

    function update(a, b) {
      var dt = typeof b === 'number' ? a : 0.016;
      var t = typeof b === 'number' ? b : (typeof a === 'number' ? a : 0);

      // Animated sea waves
      if (seaBaseZ && sea.geometry && sea.geometry.attributes && sea.geometry.attributes.position) {
        var seaPos = sea.geometry.attributes.position;
        for (var wi = 0; wi < seaPos.count; wi++) {
          var wx = seaPos.getX(wi);
          var wy = seaPos.getY(wi);
          seaPos.setZ(wi, seaBaseZ[wi] + Math.sin(wx * 0.08 + t * 1.4) * 0.22 + Math.cos(wy * 0.11 + t * 1.1) * 0.16);
        }
        seaPos.needsUpdate = true;
      }

      // Rocking fleet (British ships, Nemesis steamer, Qing war junks) + sinking animation
      for (var nti = 0; nti < navalTargets.length; nti++) {
        var nt = navalTargets[nti];
        if (nt.sunk && nt.sinkDepth < 3.6) {
          nt.sinkDepth = Math.min(3.6, nt.sinkDepth + dt * 0.65);
        }
      }
      for (var si2 = 0; si2 < ships.length; si2++) {
        var sh = ships[si2];
        var ntMatch = si2 < 2 ? navalTargets[si2] : null;
        var sinkY = ntMatch ? ntMatch.sinkDepth : 0;
        sh.position.y = (sh.userData.baseY || -0.5) - sinkY + Math.sin(t * 0.8 + si2 * 1.3) * 0.18;
        sh.rotation.z = Math.sin(t * 0.65 + si2) * 0.028 + sinkY * 0.12;
        sh.rotation.x = Math.cos(t * 0.55 + si2 * 0.7) * 0.016 + sinkY * 0.06;
      }
      for (var sti = 0; sti < steamers.length; sti++) {
        var st = steamers[sti];
        var stSink = (sti === 0 && navalTargets[2]) ? navalTargets[2].sinkDepth : 0;
        st.position.y = -0.35 - stSink + Math.sin(t * 1.05 + sti) * 0.14;
        st.rotation.z = Math.sin(t * 0.8 + sti) * 0.022 + stSink * 0.14;
      }
      for (var ji = 0; ji < junks.length; ji++) {
        var jk = junks[ji];
        jk.position.y = -0.3 + Math.sin(t * 0.95 + ji * 1.7) * 0.15;
        jk.rotation.z = Math.sin(t * 0.72 + ji * 1.1) * 0.032;
      }

      // Torch flicker
      for (var ti2 = 0; ti2 < torches.length; ti2++) {
        var tr = torches[ti2];
        var fFlicker = 0.88 + 0.12 * Math.sin(t * 9.5 + tr.phase) * Math.cos(t * 5.2 + tr.phase);
        if (tr.baseIntensity > 0) tr.light.intensity = tr.baseIntensity * fFlicker;
        if (tr.flame) {
          tr.flame.scale.set(0.95 + 0.08 * fFlicker, 0.85 + 0.3 * fFlicker, 0.95 + 0.08 * fFlicker);
        }
      }

      for (var i = 0; i < fireRafts.length; i++) {
        var raft = fireRafts[i];
        raft.mesh.position.y = raft.baseY + Math.sin(t * 0.9 + raft.phase) * 0.06;
        raft.mesh.rotation.y = raft.yaw + t * 0.02;
      }
      for (var f2 = 0; f2 < flags.length; f2++) {
        var cloth = flags[f2].cloth;
        var pos = cloth.geometry.attributes.position;
        var phase = flags[f2].phase;
        for (var vi = 0; vi < pos.count; vi++) {
          var cx = pos.getX(vi);
          pos.setZ(vi, Math.sin(cx * 3 + t * 4 + phase) * 0.12 * (cx / 1.7 + 0.5));
        }
        pos.needsUpdate = true;
      }
      for (var ci = 0; ci < cannons.length; ci++) {
        if (cannons[ci] && cannons[ci].userData && typeof cannons[ci].userData.updateRecoil === 'function') {
          cannons[ci].userData.updateRecoil(dt);
        }
      }
      for (var jgi = 0; jgi < jingals.length; jgi++) {
        if (jingals[jgi] && jingals[jgi].userData && typeof jingals[jgi].userData.updateRecoil === 'function') {
          jingals[jgi].userData.updateRecoil(dt);
        }
      }
      for (var msi = 0; msi < medicalStations.length; msi++) {
        var ms = medicalStations[msi];
        if (!ms || !ms.userData) continue;
        var pulse = 0.5 + 0.5 * Math.sin(t * 2.8 + msi);
        var ready = ms.userData.isReady !== false;
        if (ms.userData.zoneRing && ms.userData.zoneRing.material) {
          ms.userData.zoneRing.material.opacity = ready ? (0.18 + 0.14 * pulse) : 0.08;
        }
        if (ms.userData.lantern && ms.userData.lantern.material) {
          ms.userData.lantern.material.emissiveIntensity = ready ? (0.55 + 0.35 * pulse) : 0.2;
        }
      }
    }

    return {
      group: group,
      fort: fort,
      walls: walls,
      sea: sea,
      ships: ships,
      steamers: steamers,
      junks: junks,
      chain: chain,
      fireRafts: fireRafts,
      village: village,
      jingals: jingals,
      flags: flags,
      firingSteps: firingSteps,
      stepColliders: stepColliders,
      beachCover: beachCover,
      coverColliders: coverColliders,
      explosiveBarrels: explosiveBarrels,
      resetBarrels: resetBarrels,
      takuStakes: takuStakes,
      navalTargets: navalTargets,
      resetNavalFleet: resetNavalFleet,
      damageShip: damageShip,
      updateNavalCombat: updateNavalCombat,
      getActiveNavalThreat: getActiveNavalThreat,
      applyMissionTheme: applyMissionTheme,
      getThemeId: function () { return activeThemeId; },
      torches: torches,
      medicalStations: medicalStations,
      ladders: ladders,
      setAtmosphereForWave: setAtmosphereForWave,
      getAtmosphere: getAtmosphere,
      setFortDamageState: setFortDamageState,
      getDamageSmokePoints: getDamageSmokePoints,
      update: update,
      cannons: cannons,
      colliders: colliders,
    };
  }

  return buildWorld;
})();

if (typeof module !== 'undefined') module.exports = { buildWorld: buildWorld };
