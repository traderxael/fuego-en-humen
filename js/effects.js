// Visual effects for the physics layer: muzzle smoke, tracers, dust, sparks,
// explosions, debris meshes and camera shake. Browser global `Effects`;
// returns null when there is no DOM (Node tests never need visuals).
//
// Contract:
//   Effects.create(scene, camera) -> effects | null
//   effects.muzzleFlash(point, dir, opts)
//   effects.impact(point, normal, kind)          kind: ground|wall|water|flesh
//   effects.explosion(point, opts)
//   effects.trail(from, kind) -> { update(a, b), dispose() }
//   effects.cannonball(point) -> Mesh
//   effects.removeCannonball(mesh)
//   effects.debrisMesh(size) -> Mesh
//   effects.update(dt)
//   effects.addShake(amount); effects.getShake() -> {x,y,z,roll}
//   effects.particleCount()

var Effects = (function () {
  var SOFT_POOL = 240;
  var GLOW_POOL = 100;

  function makeGlowTexture() {
    var size = 64;
    var canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    var ctx = canvas.getContext('2d');
    if (!ctx) return null;
    var grad = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.35, 'rgba(255,255,255,0.65)');
    grad.addColorStop(0.7, 'rgba(255,255,255,0.18)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
    var tex = new THREE.CanvasTexture(canvas);
    if (THREE.SRGBColorSpace) tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  function create(scene, camera) {
    if (typeof document === 'undefined' || typeof THREE === 'undefined') return null;
    var texture = makeGlowTexture();
    if (!texture) return null;

    var softPool = [];
    var glowPool = [];
    var shakeAmp = 0;
    var shakeTime = 0;
    var time = 0;
    var quality = 'high';
    var weatherAccum = 0;
    var fireAccum = 0;

    var muzzleLight = new THREE.PointLight(0xffb855, 0, 18, 2);
    muzzleLight.castShadow = false;
    scene.add(muzzleLight);
    var muzzleLightLife = 0;
    var muzzleLightMaxLife = 0.08;
    var muzzleLightPeak = 0;

    // Persistent impact crater ring-buffer pool (24 max, zero memory leaks).
    var MAX_CRATERS = 24;
    var craters = [];
    var craterCursor = 0;
    var craterGeo = new THREE.CircleGeometry(1, 14);
    var craterMat = new THREE.MeshBasicMaterial({
      color: 0x1c1712,
      transparent: true,
      opacity: 0.62,
      depthWrite: false,
    });
    for (var cri = 0; cri < MAX_CRATERS; cri++) {
      var cm = new THREE.Mesh(craterGeo, craterMat);
      cm.rotation.x = -Math.PI / 2;
      cm.visible = false;
      cm.renderOrder = 1;
      scene.add(cm);
      craters.push(cm);
    }

    // Active telegraphed naval-broadside warning rings.
    var telegraphRings = [];
    var ringGeo = new THREE.RingGeometry(0.76, 1.0, 28);

    // Reusable crescent ribbon mesh for Qing saber slash arcs (zero lights, zero per-swing allocation).
    var slashGroup = new THREE.Group();
    slashGroup.visible = false;
    var slashMat = new THREE.MeshBasicMaterial({
      color: 0xfff0cc,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      vertexColors: true,
    });
    var slashSegs = 16;
    var slashVerts = [];
    var slashCols = [];
    var slashIdx = [];
    var arcStart = -Math.PI * 0.30;
    var arcEnd = Math.PI * 0.30;
    for (var si = 0; si <= slashSegs; si++) {
      var u = si / slashSegs;
      var ang = arcStart + (arcEnd - arcStart) * u;
      var ca = Math.cos(ang);
      var sa = Math.sin(ang);
      var taper = Math.sin(u * Math.PI);
      var rIn = 0.46;
      var rOut = 0.48 + 0.095 * taper;
      slashVerts.push(ca * rIn, sa * rIn, 0);
      slashVerts.push(ca * rOut, sa * rOut, 0);
      slashCols.push(0.45 * taper, 0.48 * taper, 0.52 * taper);
      slashCols.push(1.0 * taper, 0.96 * taper, 0.86 * taper);
      if (si < slashSegs) {
        var b0 = si * 2;
        slashIdx.push(b0, b0 + 1, b0 + 2, b0 + 1, b0 + 3, b0 + 2);
      }
    }
    var slashGeo = new THREE.BufferGeometry();
    slashGeo.setAttribute('position', new THREE.Float32BufferAttribute(slashVerts, 3));
    slashGeo.setAttribute('color', new THREE.Float32BufferAttribute(slashCols, 3));
    slashGeo.setIndex(slashIdx);
    var slashMesh = new THREE.Mesh(slashGeo, slashMat);
    slashMesh.frustumCulled = false;
    slashGroup.add(slashMesh);
    scene.add(slashGroup);
    var slashLife = 0;
    var slashMaxLife = 0.15;
    var slashSpinDir = 1;
    var _slashMat4 = new THREE.Matrix4();
    var _slashZ = new THREE.Vector3();

    function triggerLight(point, colorHex, intensity, duration) {
      if (!point) return;
      muzzleLight.position.set(point.x, point.y + 0.15, point.z);
      muzzleLight.color.setHex(colorHex || 0xffb855);
      muzzleLightPeak = intensity || 2.5;
      muzzleLight.intensity = muzzleLightPeak;
      muzzleLightLife = duration || 0.08;
      muzzleLightMaxLife = muzzleLightLife;
    }

    function makeParticle(additive) {
      var material = new THREE.SpriteMaterial({
        map: texture,
        transparent: true,
        depthWrite: false,
        depthTest: true,
        opacity: 1,
        blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      });
      var sprite = new THREE.Sprite(material);
      sprite.visible = false;
      sprite.frustumCulled = false;
      scene.add(sprite);
      return {
        sprite: sprite,
        material: material,
        vel: new THREE.Vector3(),
        life: 0,
        maxLife: 1,
        baseOpacity: 1,
        grow: 0,
        gravity: 0,
        drag: 0,
        rotation: 0,
        spin: 0,
        active: false,
      };
    }

    for (var i = 0; i < SOFT_POOL; i++) softPool.push(makeParticle(false));
    for (var j = 0; j < GLOW_POOL; j++) glowPool.push(makeParticle(true));
    var cursorSoft = 0;
    var cursorGlow = 0;

    function spawn(pool, cursorName, opts) {
      var p;
      if (cursorName === 'soft') {
        p = softPool[cursorSoft % softPool.length];
        cursorSoft++;
      } else {
        p = glowPool[cursorGlow % glowPool.length];
        cursorGlow++;
      }
      p.active = true;
      p.sprite.visible = true;
      p.sprite.position.set(opts.x, opts.y, opts.z);
      p.vel.set(opts.vx || 0, opts.vy || 0, opts.vz || 0);
      p.life = opts.life || 0.5;
      p.maxLife = p.life;
      p.baseOpacity = opts.opacity === undefined ? 0.8 : opts.opacity;
      p.grow = opts.grow || 0;
      p.gravity = opts.gravity || 0;
      p.drag = opts.drag || 0;
      p.rotation = Math.random() * Math.PI * 2;
      p.spin = opts.spin || 0;
      var scale = opts.scale || 0.3;
      p.sprite.scale.set(scale, scale, 1);
      p.material.color.setHex(opts.color === undefined ? 0xffffff : opts.color);
      p.material.opacity = p.baseOpacity;
      p.material.rotation = p.rotation;
      return p;
    }

    function soft(opts) { return spawn(softPool, 'soft', opts); }
    function glow(opts) { return spawn(glowPool, 'glow', opts); }

    function puff(x, y, z, vx, vy, vz, opts) {
      return soft({
        x: x, y: y, z: z, vx: vx, vy: vy, vz: vz,
        life: opts.life,
        scale: opts.scale,
        grow: opts.grow,
        gravity: opts.gravity || 0,
        drag: opts.drag === undefined ? 1.4 : opts.drag,
        color: opts.color,
        opacity: opts.opacity,
      });
    }

    function update(dt) {
      dt = Math.min(Math.max(dt || 0, 0), 0.1);
      time += dt;
      shakeTime += dt;
      shakeAmp *= Math.exp(-4.5 * dt);
      if (shakeAmp < 0.001) shakeAmp = 0;
      if (muzzleLightLife > 0) {
        muzzleLightLife -= dt;
        muzzleLight.intensity = muzzleLightLife > 0
          ? muzzleLightPeak * (muzzleLightLife / Math.max(0.01, muzzleLightMaxLife))
          : 0;
      }
      if (slashLife > 0) {
        slashLife -= dt;
        if (slashLife <= 0) {
          slashGroup.visible = false;
          slashMat.opacity = 0;
        } else {
          var sProg = 1 - slashLife / slashMaxLife;
          slashMesh.rotation.z += slashSpinDir * dt * 11.5;
          var sScale = 0.92 + sProg * 0.22;
          slashMesh.scale.set(sScale, sScale, 1);
          slashMat.opacity = 0.44 * Math.sin(Math.min(1, sProg * 1.15) * Math.PI) * (1 - sProg * 0.45);
        }
      }

      // Update naval broadside warning telegraph rings.
      for (var tri = telegraphRings.length - 1; tri >= 0; tri--) {
        var tr = telegraphRings[tri];
        tr.life -= dt;
        if (tr.life <= 0) {
          scene.remove(tr.mesh);
          tr.mat.dispose();
          telegraphRings.splice(tri, 1);
          continue;
        }
        var prog = 1 - tr.life / Math.max(0.05, tr.maxLife);
        var rad = tr.radius * (1.15 - prog * 0.55);
        tr.mesh.scale.set(rad, rad, 1);
        tr.mat.opacity = (0.35 + 0.45 * Math.abs(Math.sin(prog * Math.PI * 5))) * (1 - prog * 0.25);
      }

      var pools = [softPool, glowPool];
      for (var pi = 0; pi < pools.length; pi++) {
        var pool = pools[pi];
        for (var k = 0; k < pool.length; k++) {
          var p = pool[k];
          if (!p.active) continue;
          p.life -= dt;
          if (p.life <= 0) {
            p.active = false;
            p.sprite.visible = false;
            continue;
          }
          var d = Math.exp(-p.drag * dt);
          p.vel.x *= d;
          p.vel.z *= d;
          p.vel.y = p.vel.y * d - p.gravity * dt;
          p.sprite.position.x += p.vel.x * dt;
          p.sprite.position.y += p.vel.y * dt;
          p.sprite.position.z += p.vel.z * dt;
          var s = p.sprite.scale.x + p.grow * dt;
          p.sprite.scale.set(s, s, 1);
          p.rotation += p.spin * dt;
          p.material.rotation = p.rotation;
          var t = p.life / p.maxLife;
          p.material.opacity = p.baseOpacity * (t < 0.35 ? t / 0.35 : 1);
        }
      }
    }

    // --- Muzzle smoke + flash (Dense historical black powder clouds) ---
    function muzzleFlash(point, dir, opts) {
      if (!point) return;
      var big = opts && opts.big;
      var dx = dir ? dir.x : 0;
      var dy = dir ? dir.y : 0;
      var dz = dir ? dir.z : -1;

      // Incandescent muzzle / touch-hole flash
      glow({
        x: point.x + dx * 0.1,
        y: point.y + dy * 0.1,
        z: point.z + dz * 0.1,
        life: big ? 0.15 : 0.08,
        scale: big ? 1.6 : 0.55,
        grow: big ? 4.5 : 2.0,
        color: big ? 0xffaa50 : 0xffdf90,
        opacity: 0.98,
      });

      // Secondary sparks from powder burn
      var sparkCount = big ? 12 : 5;
      for (var s = 0; s < sparkCount; s++) {
        glow({
          x: point.x + (Math.random() - 0.5) * 0.1,
          y: point.y + (Math.random() - 0.5) * 0.1,
          z: point.z + (Math.random() - 0.5) * 0.1,
          vx: dx * (2.0 + Math.random() * 3.5) + (Math.random() - 0.5) * 1.8,
          vy: dy * 2.0 + (Math.random() - 0.3) * 1.8,
          vz: dz * (2.0 + Math.random() * 3.5) + (Math.random() - 0.5) * 1.8,
          life: 0.15 + Math.random() * 0.22,
          scale: 0.045 + Math.random() * 0.035,
          color: 0xffcc44,
          gravity: 2.5,
          opacity: 0.9,
        });
      }

      // Billowing white-grey black powder smoke cloud
      var puffs = big ? 16 : 8;
      for (var i = 0; i < puffs; i++) {
        var forwardSpeed = (big ? 2.8 : 1.6) * (0.6 + Math.random() * 1.0);
        var lateralSpread = (big ? 1.4 : 0.65) * (Math.random() - 0.5);
        var vertSpread = (big ? 0.9 : 0.45) * (Math.random() - 0.2);

        puff(
          point.x + (Math.random() - 0.5) * 0.2,
          point.y + (Math.random() - 0.5) * 0.18,
          point.z + (Math.random() - 0.5) * 0.2,
          dx * forwardSpeed + lateralSpread,
          dy * forwardSpeed + 0.35 + vertSpread,
          dz * forwardSpeed + lateralSpread,
          {
            life: 2.4 + Math.random() * 1.2, // Lingers 2.4s to 3.6s
            scale: (big ? 0.65 : 0.22) + Math.random() * (big ? 0.45 : 0.15),
            grow: (big ? 1.6 : 0.65) + Math.random() * 0.35,
            gravity: -0.16, // Gentle thermal buoyancy: rises softly
            drag: 1.8,      // Slows down forward velocity into a lingering bank
            spin: (Math.random() - 0.5) * 1.2,
            color: big ? 0xcec8bc : 0xe2ded4,
            opacity: big ? 0.45 : 0.38,
          }
        );
      }
      if (big) addShake(0.18);
      triggerLight(point, big ? 0xffa644 : 0xffd27a, big ? 3.8 : 2.2, big ? 0.11 : 0.07);
    }

    // --- Impacts (Sparks, debris and dust) ---
    function impact(point, normal, kind) {
      if (!point) return;
      var nx = normal ? normal.x : 0;
      var ny = normal ? normal.y : 1;
      var nz = normal ? normal.z : 0;
      var i;
      if (kind === 'flesh') {
        for (i = 0; i < 6; i++) {
          puff(
            point.x, point.y, point.z,
            nx * 0.8 + (Math.random() - 0.5) * 1.5,
            0.4 + Math.random() * 1.2,
            nz * 0.8 + (Math.random() - 0.5) * 1.5,
            {
              life: 0.4 + Math.random() * 0.3,
              scale: 0.11 + Math.random() * 0.12,
              grow: 0.38,
              color: 0x6e1f1a,
              opacity: 0.55,
            }
          );
        }
        return;
      }
      if (kind === 'water') {
        for (i = 0; i < 8; i++) {
          puff(
            point.x, Math.max(0.05, point.y), point.z,
            (Math.random() - 0.5) * 2.2,
            1.5 + Math.random() * 2.5,
            (Math.random() - 0.5) * 2.2,
            {
              life: 0.6 + Math.random() * 0.45,
              scale: 0.14 + Math.random() * 0.16,
              grow: 0.7,
              gravity: 4.0,
              color: 0xd8f0ff,
              opacity: 0.6,
            }
          );
        }
        return;
      }

      // Stone wall or cannon iron: bright incandescent sparks and masonry dust
      if (kind === 'wall') {
        // Bright ricochet sparks
        for (i = 0; i < 8; i++) {
          glow({
            x: point.x, y: point.y, z: point.z,
            vx: nx * 2.5 + (Math.random() - 0.5) * 3.8,
            vy: ny * 2.0 + Math.random() * 2.5 + 0.5,
            vz: nz * 2.5 + (Math.random() - 0.5) * 3.8,
            life: 0.25 + Math.random() * 0.25,
            scale: 0.055,
            gravity: 6.5,
            color: Math.random() > 0.4 ? 0xffcc44 : 0xffea88,
            opacity: 0.95,
          });
        }
        // Masonry dust cloud
        for (i = 0; i < 5; i++) {
          puff(
            point.x, point.y, point.z,
            nx * 1.2 + (Math.random() - 0.5) * 1.5,
            0.5 + Math.random() * 1.0,
            nz * 1.2 + (Math.random() - 0.5) * 1.5,
            {
              life: 0.8 + Math.random() * 0.6,
              scale: 0.14 + Math.random() * 0.15,
              grow: 0.75,
              color: 0xc4af8b,
              opacity: 0.55,
            }
          );
        }
        return;
      }

      // Ground (beach sand or courtyard dirt)
      var color = 0xd4ba8c;
      for (i = 0; i < 6; i++) {
        puff(
          point.x, point.y, point.z,
          nx * 0.8 + (Math.random() - 0.5) * 1.6,
          0.6 + Math.random() * 1.4,
          nz * 0.8 + (Math.random() - 0.5) * 1.6,
          {
            life: 0.7 + Math.random() * 0.6,
            scale: 0.15 + Math.random() * 0.16,
            grow: 0.85,
            gravity: 0.35,
            color: color,
            opacity: 0.55,
          }
        );
      }
    }

    function addShake(amount) {
      shakeAmp = Math.min(1.4, shakeAmp + amount);
    }

    function explosion(point, opts) {
      if (!point) return;
      var big = opts && opts.big ? 1.35 : 1;
      var dist = 10;
      if (camera && camera.position) {
        dist = Math.hypot(
          point.x - camera.position.x,
          point.y - camera.position.y,
          point.z - camera.position.z
        );
      }
      addShake(0.6 * big * Math.max(0, 1 - dist / 45));
      triggerLight(point, 0xff9438, 4.8 * big, 0.2);
      glow({
        x: point.x, y: point.y + 0.35, z: point.z,
        life: 0.16,
        scale: 1.5 * big,
        grow: 7 * big,
        color: 0xffd27a,
        opacity: 1,
      });
      glow({
        x: point.x, y: point.y + 0.2, z: point.z,
        life: 0.28,
        scale: 1.0,
        grow: 4,
        color: 0xff7a2a,
        opacity: 0.85,
      });
      var i;
      for (i = 0; i < 14; i++) {
        var a = Math.random() * Math.PI * 2;
        var speed = 1.5 + Math.random() * 4;
        puff(
          point.x + Math.cos(a) * 0.4,
          point.y + 0.2 + Math.random() * 0.7,
          point.z + Math.sin(a) * 0.4,
          Math.cos(a) * speed,
          1.2 + Math.random() * 3,
          Math.sin(a) * speed,
          {
            life: 1.2 + Math.random() * 1.4,
            scale: 0.5 + Math.random() * 0.7,
            grow: 1.7,
            gravity: -0.2,
            drag: 0.9,
            color: i % 3 === 0 ? 0x5d554a : 0x8b8172,
            opacity: 0.45,
          }
        );
      }
      for (i = 0; i < 12; i++) {
        glow({
          x: point.x, y: point.y + 0.2, z: point.z,
          vx: (Math.random() - 0.5) * 12,
          vy: 2 + Math.random() * 7,
          vz: (Math.random() - 0.5) * 12,
          life: 0.35 + Math.random() * 0.5,
          scale: 0.06,
          gravity: 7,
          color: 0xffc466,
          opacity: 0.9,
        });
      }
      for (i = 0; i < 8; i++) {
        puff(
          point.x + (Math.random() - 0.5) * 1.2,
          point.y + 0.05,
          point.z + (Math.random() - 0.5) * 1.2,
          (Math.random() - 0.5) * 3,
          0.4 + Math.random() * 1.2,
          (Math.random() - 0.5) * 3,
          {
            life: 0.6 + Math.random() * 0.7,
            scale: 0.14 + Math.random() * 0.2,
            grow: 1.0,
            color: 0xa88b5f,
            opacity: 0.5,
          }
        );
      }
    }

    // Slow, faint smoke rising from a damaged-fort scorch or cinematic plume.
    // Optional `opts` lets cinematics tune color (e.g. white lime steam vs black coal soot),
    // scale, opacity and buoyancy while remaining 100% backward compatible.
    function smoke(point, opts) {
      if (!point) return;
      opts = opts || {};
      var n = opts.count != null ? opts.count : (1 + (Math.random() < 0.5 ? 1 : 0));
      var baseScale = opts.scale != null ? opts.scale : 0.4;
      var baseRise = opts.rise != null ? opts.rise : 0.5;
      var baseLife = opts.life != null ? opts.life : 2.2;
      var spread = opts.spread != null ? opts.spread : 0.3;
      for (var i = 0; i < n; i++) {
        puff(
          point.x + (Math.random() - 0.5) * spread,
          point.y + Math.random() * 0.2,
          point.z + (Math.random() - 0.5) * spread,
          (opts.vx || 0) + (Math.random() - 0.5) * 0.28,
          baseRise + Math.random() * 0.35,
          (opts.vz || 0) + (Math.random() - 0.5) * 0.28,
          {
            life: baseLife + Math.random() * 0.8,
            scale: baseScale + Math.random() * 0.25,
            grow: opts.grow != null ? opts.grow : 0.7,
            gravity: opts.gravity != null ? opts.gravity : -0.05,
            drag: opts.drag != null ? opts.drag : 0.4,
            color: opts.color != null ? opts.color : 0x555049,
            opacity: opts.opacity != null ? opts.opacity : 0.22,
          }
        );
      }
    }

    // --- Projectile trails ---
    function trail(from, kind) {
      var positions = new Float32Array(6);
      var geom = new THREE.BufferGeometry();
      geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      var trailColor = kind === 'rocket' ? 0xff6a1a
        : (kind === 'jingal' ? 0xffe070
          : (kind === 'cannon' ? 0xffb865 : 0xfff0c0));
      var mat = new THREE.LineBasicMaterial({
        color: trailColor,
        transparent: true,
        opacity: kind === 'rocket' ? 0.95 : (kind === 'jingal' ? 0.9 : (kind === 'cannon' ? 0.5 : 0.8)),
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      var line = new THREE.Line(geom, mat);
      line.frustumCulled = false;
      line.visible = false;
      scene.add(line);
      var lastSmoke = 0;
      return {
        update: function (a, b) {
          positions[0] = a.x;
          positions[1] = a.y;
          positions[2] = a.z;
          positions[3] = b.x;
          positions[4] = b.y;
          positions[5] = b.z;
          geom.attributes.position.needsUpdate = true;
          line.visible = true;
          if ((kind === 'cannon' || kind === 'rocket') && time - lastSmoke > (kind === 'rocket' ? 0.025 : 0.045)) {
            lastSmoke = time;
            puff(b.x, b.y, b.z, (Math.random() - 0.5) * 0.25, 0.12, (Math.random() - 0.5) * 0.25, {
              life: kind === 'rocket' ? 0.9 : (0.7 + Math.random() * 0.5),
              scale: kind === 'rocket' ? 0.22 : 0.18,
              grow: 1.15,
              color: kind === 'rocket' ? 0x9b9288 : 0xbdb6aa,
              opacity: 0.34,
            });
            if (kind === 'rocket') {
              glow({
                x: b.x, y: b.y, z: b.z,
                vx: (Math.random() - 0.5) * 0.8,
                vy: (Math.random() - 0.5) * 0.8,
                vz: (Math.random() - 0.5) * 0.8,
                life: 0.16,
                scale: 0.24,
                grow: 0.4,
                color: 0xff9a33,
                opacity: 0.9,
              });
            }
          }
        },
        dispose: function () {
          scene.remove(line);
          geom.dispose();
          mat.dispose();
        },
      };
    }

    function fireColumn(point, dt, opts) {
      if (!point) return;
      opts = opts || {};
      if (!opts.force) {
        fireAccum += dt || 0.016;
        var step = quality === 'low' ? 0.24 : (quality === 'medium' ? 0.14 : 0.09);
        if (fireAccum < step) return;
        fireAccum = 0;
      }
      var sc = opts.scale != null ? opts.scale : 1;
      glow({
        x: point.x + (Math.random() - 0.5) * 0.45 * sc,
        y: (point.y || 0.2) + 0.15 * sc,
        z: point.z + (Math.random() - 0.5) * 0.45 * sc,
        vx: (Math.random() - 0.5) * 0.35 * sc,
        vy: (1.2 + Math.random() * 1.1) * sc,
        vz: (Math.random() - 0.5) * 0.35 * sc,
        life: 0.42 + Math.random() * 0.25,
        scale: (0.35 + Math.random() * 0.25) * sc,
        grow: 0.35 * sc,
        color: Math.random() < 0.5 ? 0xff7722 : 0xffbb44,
        opacity: 0.78,
      });
      puff(
        point.x + (Math.random() - 0.5) * 0.4 * sc,
        (point.y || 0.2) + 0.45 * sc,
        point.z + (Math.random() - 0.5) * 0.4 * sc,
        (Math.random() - 0.5) * 0.25 * sc,
        (0.9 + Math.random() * 0.5) * sc,
        (Math.random() - 0.5) * 0.25 * sc,
        {
          life: 1.6 + Math.random() * 0.8,
          scale: 0.38 * sc,
          grow: 0.85 * sc,
          gravity: -0.08,
          color: 0x3b3630,
          opacity: 0.28,
        }
      );
    }

    function weatherTick(dt, camPos, mode) {
      if (!camPos || !mode || mode === 'day' || mode === 'dawn') return;
      if (quality === 'low') return;
      weatherAccum += dt || 0.016;
      var interval = mode === 'storm'
        ? (quality === 'medium' ? 0.08 : 0.04)
        : (quality === 'medium' ? 0.18 : 0.10);
      if (weatherAccum < interval) return;
      weatherAccum = 0;

      if (mode === 'storm') {
        var drops = quality === 'medium' ? 2 : 4;
        for (var i = 0; i < drops; i++) {
          puff(
            camPos.x + (Math.random() - 0.5) * 26,
            camPos.y + 6 + Math.random() * 4,
            camPos.z + (Math.random() - 0.5) * 26,
            -1.4,
            -14 - Math.random() * 4,
            1.6,
            {
              life: 0.55,
              scale: 0.06,
              grow: 0,
              drag: 0,
              color: 0xbcd0e4,
              opacity: 0.32,
            }
          );
        }
      } else if (mode === 'sunset' || mode === 'night') {
        glow({
          x: camPos.x + (Math.random() - 0.5) * 24,
          y: 0.4 + Math.random() * 3.5,
          z: camPos.z + (Math.random() - 0.5) * 24,
          vx: (Math.random() - 0.5) * 0.6,
          vy: 0.45 + Math.random() * 0.55,
          vz: 0.35 + Math.random() * 0.45,
          life: 1.6 + Math.random() * 1.2,
          scale: 0.07 + Math.random() * 0.05,
          grow: -0.02,
          drag: 0.2,
          color: 0xff9438,
          opacity: 0.78,
        });
      }
    }

    function flintSpark(point) {
      if (!point) return;
      var count = quality === 'low' ? 2 : 5;
      for (var i = 0; i < count; i++) {
        glow({
          x: point.x + (Math.random() - 0.5) * 0.03,
          y: point.y + (Math.random() - 0.5) * 0.03,
          z: point.z + (Math.random() - 0.5) * 0.03,
          vx: (Math.random() - 0.5) * 1.4,
          vy: 0.4 + Math.random() * 1.1,
          vz: (Math.random() - 0.5) * 1.4,
          life: 0.08 + Math.random() * 0.08,
          scale: 0.028 + Math.random() * 0.018,
          gravity: 3.2,
          color: Math.random() < 0.5 ? 0xffe478 : 0xffaa33,
          opacity: 0.95,
        });
      }
      if (quality !== 'low') {
        puff(point.x, point.y, point.z, (Math.random() - 0.5) * 0.25, 0.35, (Math.random() - 0.5) * 0.25, {
          life: 0.36,
          scale: 0.07,
          grow: 0.28,
          gravity: -0.1,
          color: 0xeae5dc,
          opacity: 0.32,
        });
      }
    }

    function parrySpark(point, dir, isPerfect) {
      if (!point) return;
      var dx = dir ? dir.x : 0;
      var dy = dir ? dir.y : 0;
      var dz = dir ? dir.z : -1;
      var count = quality === 'low' ? (isPerfect ? 6 : 3) : (isPerfect ? 15 : 7);
      glow({
        x: point.x, y: point.y, z: point.z,
        life: isPerfect ? 0.12 : 0.08,
        scale: isPerfect ? 0.48 : 0.26,
        grow: isPerfect ? 2.6 : 1.4,
        color: isPerfect ? 0xfff0a0 : 0xffd27a,
        opacity: 0.95,
      });
      for (var i = 0; i < count; i++) {
        glow({
          x: point.x + (Math.random() - 0.5) * 0.08,
          y: point.y + (Math.random() - 0.5) * 0.08,
          z: point.z + (Math.random() - 0.5) * 0.08,
          vx: dx * 1.2 + (Math.random() - 0.5) * (isPerfect ? 5.2 : 3.2),
          vy: dy * 0.6 + 0.8 + Math.random() * (isPerfect ? 3.2 : 1.8),
          vz: dz * 1.2 + (Math.random() - 0.5) * (isPerfect ? 5.2 : 3.2),
          life: 0.16 + Math.random() * 0.22,
          scale: isPerfect ? 0.05 : 0.036,
          gravity: 5.8,
          color: isPerfect ? (Math.random() < 0.5 ? 0xfff2a8 : 0xffb840) : 0xffe088,
          opacity: 0.95,
        });
      }
    }

    function saberSlash(origin, forward, right, up, comboStep) {
      if (!origin || !forward || !right || !up) return;
      var step = comboStep === 2 ? 2 : (comboStep === 1 ? 1 : 0);
      slashGroup.position.set(
        origin.x + forward.x * 0.88 - up.x * 0.06,
        origin.y + forward.y * 0.88 - up.y * 0.06,
        origin.z + forward.z * 0.88 - up.z * 0.06
      );
      _slashZ.set(-forward.x, -forward.y, -forward.z).normalize();
      _slashMat4.makeBasis(right, up, _slashZ);
      slashGroup.quaternion.setFromRotationMatrix(_slashMat4);
      if (step === 0) {
        slashMesh.rotation.set(0.35, 0, -0.78);
        slashSpinDir = 1;
        slashMat.color.setHex(0xfff0cc);
      } else if (step === 1) {
        slashMesh.rotation.set(-0.28, 0, 0.72);
        slashSpinDir = -1;
        slashMat.color.setHex(0xffe6b0);
      } else {
        slashMesh.rotation.set(0.75, 0, -0.12);
        slashSpinDir = 1;
        slashMat.color.setHex(0xffffff);
      }
      slashMesh.scale.setScalar(step === 2 ? 1.15 : 0.95);
      slashMaxLife = step === 2 ? 0.17 : 0.14;
      slashLife = slashMaxLife;
      slashMat.opacity = 0.62;
      slashGroup.visible = true;
    }

    function barrelWisp(point) {
      if (!point || quality === 'low') return;
      puff(
        point.x + (Math.random() - 0.5) * 0.04,
        point.y + 0.02,
        point.z + (Math.random() - 0.5) * 0.04,
        (Math.random() - 0.5) * 0.12,
        0.24 + Math.random() * 0.16,
        (Math.random() - 0.5) * 0.12,
        {
          life: 0.75 + Math.random() * 0.35,
          scale: 0.065,
          grow: 0.22,
          gravity: -0.14,
          drag: 0.8,
          color: 0xd8d4cc,
          opacity: 0.24,
        }
      );
    }

    function setQuality(q) {
      if (q === 'low' || q === 'medium' || q === 'high') quality = q;
    }

    var ballGeom = new THREE.SphereGeometry(0.16, 8, 6);
    var ballMat = new THREE.MeshStandardMaterial({ color: 0x2a2a2c, roughness: 0.5, metalness: 0.6 });
    var grenadeGeom = new THREE.SphereGeometry(0.15, 10, 8);
    var grenadeMat = new THREE.MeshStandardMaterial({ color: 0x3b3528, roughness: 0.72, metalness: 0.2 });
    var fuseTipGeom = new THREE.SphereGeometry(0.055, 6, 5);
    var fuseTipMat = new THREE.MeshBasicMaterial({ color: 0xff9a2e });

    function cannonball(point) {
      var mesh = new THREE.Mesh(ballGeom, ballMat);
      mesh.position.set(point.x, point.y, point.z);
      mesh.castShadow = false;
      scene.add(mesh);
      return mesh;
    }

    function grenadeMesh(point) {
      var grp = new THREE.Group();
      var bodyM = new THREE.Mesh(grenadeGeom, grenadeMat);
      var fuseM = new THREE.Mesh(fuseTipGeom, fuseTipMat);
      fuseM.position.set(0, 0.16, 0);
      grp.add(bodyM, fuseM);
      grp.position.set(point.x, point.y, point.z);
      scene.add(grp);
      return grp;
    }

    function addCrater(point, radius) {
      if (!point) return;
      var cm = craters[craterCursor % craters.length];
      craterCursor++;
      var r = radius || 1.5;
      cm.position.set(point.x, Math.max(0.035, (point.y || 0) + 0.035), point.z);
      cm.scale.set(r, r, 1);
      cm.rotation.z = Math.random() * Math.PI * 2;
      cm.visible = true;
    }

    function clearCraters() {
      for (var i = 0; i < craters.length; i++) craters[i].visible = false;
      craterCursor = 0;
      for (var ti = telegraphRings.length - 1; ti >= 0; ti--) {
        scene.remove(telegraphRings[ti].mesh);
        telegraphRings[ti].mat.dispose();
      }
      telegraphRings.length = 0;
    }

    function telegraphRing(point, duration, radius) {
      if (!point) return;
      var mat = new THREE.MeshBasicMaterial({
        color: 0xff5a32,
        transparent: true,
        opacity: 0.75,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      var mesh = new THREE.Mesh(ringGeo, mat);
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.set(point.x, Math.max(0.08, (point.y || 0) + 0.08), point.z);
      var r = radius || 3.8;
      mesh.scale.set(r, r, 1);
      scene.add(mesh);
      telegraphRings.push({
        mesh: mesh,
        mat: mat,
        life: duration || 1.35,
        maxLife: duration || 1.35,
        radius: r,
      });
    }

    function waterSplash(point) {
      if (!point) return;
      for (var i = 0; i < 16; i++) {
        puff(
          point.x + (Math.random() - 0.5) * 1.4,
          0.15,
          point.z + (Math.random() - 0.5) * 1.4,
          (Math.random() - 0.5) * 3.4,
          3.8 + Math.random() * 5.2,
          (Math.random() - 0.5) * 3.4,
          {
            life: 0.85 + Math.random() * 0.55,
            scale: 0.42 + Math.random() * 0.45,
            grow: 1.5,
            gravity: 6.5,
            drag: 0.6,
            color: i % 3 === 0 ? 0xffffff : 0xcce8fa,
            opacity: 0.72,
          }
        );
      }
    }

    function removeCannonball(mesh) {
      if (mesh && mesh.parent) mesh.parent.remove(mesh);
    }

    var debrisGeom = new THREE.BoxGeometry(1, 1, 1);
    var debrisMats = [
      new THREE.MeshStandardMaterial({ color: 0x8a7454, roughness: 1 }),
      new THREE.MeshStandardMaterial({ color: 0x6d6255, roughness: 1 }),
      new THREE.MeshStandardMaterial({ color: 0x9c8058, roughness: 1 }),
    ];

    function debrisMesh(size) {
      var mesh = new THREE.Mesh(debrisGeom, debrisMats[Math.floor(Math.random() * debrisMats.length)]);
      mesh.scale.set(size, size * (0.5 + Math.random() * 0.8), size);
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      return mesh;
    }

    function getShake() {
      var a = shakeAmp;
      return {
        x: Math.sin(shakeTime * 43) * a * 0.35,
        y: Math.cos(shakeTime * 57) * a * 0.25,
        z: Math.sin(shakeTime * 37) * a * 0.18,
        roll: Math.sin(shakeTime * 31) * a * 0.05,
      };
    }

    function particleCount() {
      var n = 0;
      for (var i = 0; i < softPool.length; i++) if (softPool[i].active) n++;
      for (var j = 0; j < glowPool.length; j++) if (glowPool[j].active) n++;
      return n;
    }

    // Pre-warm the texture upload once so the first shot does not hitch.
    texture.needsUpdate = true;

    return {
      muzzleFlash: muzzleFlash,
      flintSpark: flintSpark,
      parrySpark: parrySpark,
      saberSlash: saberSlash,
      barrelWisp: barrelWisp,
      impact: impact,
      explosion: explosion,
      smoke: smoke,
      fireColumn: fireColumn,
      weatherTick: weatherTick,
      setQuality: setQuality,
      trail: trail,
      cannonball: cannonball,
      grenadeMesh: grenadeMesh,
      addCrater: addCrater,
      clearCraters: clearCraters,
      telegraphRing: telegraphRing,
      waterSplash: waterSplash,
      removeCannonball: removeCannonball,
      debrisMesh: debrisMesh,
      update: update,
      addShake: addShake,
      getShake: getShake,
      particleCount: particleCount,
      camera: camera,
    };
  }

  return { create: create };
})();

if (typeof module !== 'undefined') module.exports = Effects;
