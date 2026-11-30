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

    // --- Ground: sandy beach strip + inland dirt ---
    var sand = new THREE.Mesh(
      new THREE.PlaneGeometry(240, 120),
      new THREE.MeshStandardMaterial({ color: 0xe3cd9a, roughness: 1.0 })
    );
    sand.rotation.x = -Math.PI / 2;
    sand.position.set(0, 0, 10);
    sand.receiveShadow = true;
    group.add(sand);

    // Dirt courtyard inside the fort
    var dirt = new THREE.Mesh(
      new THREE.PlaneGeometry(40, 28),
      new THREE.MeshStandardMaterial({ color: 0xb59a6e, roughness: 1.0 })
    );
    dirt.rotation.x = -Math.PI / 2;
    dirt.position.set(0, 0.02, 24);
    dirt.receiveShadow = true;
    group.add(dirt);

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

    // --- Dynamic Wave Atmosphere (Day -> Sunset -> Night -> Dawn -> Storm) ---
    var currentAtmosphere = 'day';
    function setAtmosphereForWave(wave) {
      var w = wave || 1;
      var skyHex = 0x9fc7e8;
      var fogHex = 0x9fc7e8;
      var hemiSky = 0xcfe8ff;
      var hemiGround = 0xe6cf9a;
      var hemiInt = 0.85;
      var sunHex = 0xfff2d8;
      var sunInt = 1.1;
      var sunPos = [40, 60, -20];
      var torchBase = 0;
      currentAtmosphere = 'day';

      if (w >= 4 && w <= 6) {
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

      // Rocking fleet (British ships, Nemesis steamer, Qing war junks)
      for (var si2 = 0; si2 < ships.length; si2++) {
        var sh = ships[si2];
        sh.position.y = (sh.userData.baseY || -0.5) + Math.sin(t * 0.8 + si2 * 1.3) * 0.18;
        sh.rotation.z = Math.sin(t * 0.65 + si2) * 0.028;
        sh.rotation.x = Math.cos(t * 0.55 + si2 * 0.7) * 0.016;
      }
      for (var sti = 0; sti < steamers.length; sti++) {
        var st = steamers[sti];
        st.position.y = -0.35 + Math.sin(t * 1.05 + sti) * 0.14;
        st.rotation.z = Math.sin(t * 0.8 + sti) * 0.022;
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
