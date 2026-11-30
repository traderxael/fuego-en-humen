// Procedural skeletal rig for the game's soldiers.
//
// Everything is generated in code: the bone hierarchy, the skinned geometry
// and the skin weights. No external model files, so the game keeps working
// offline and the repo stays asset-free.
//
// Browser global `Rig`; also guarded for Node tooling consistency.
//
// Rig.buildSoldier({ faction: 'british' | 'qing' }) -> {
//   group,      THREE.Group to add to the scene
//   mesh,       THREE.SkinnedMesh
//   skeleton,   THREE.Skeleton
//   bones,      array of THREE.Bone in parent-first order
//   byName,     { boneName: THREE.Bone }
//   rest,       { boneName: { p: Vector3, q: Quaternion } } bind pose
//   hold,       { boneName: { q: Quaternion } }  always-on layer (musket grip)
//   height,
// }

var Rig = (function () {
  var DEG = Math.PI / 180;

  // --- Palette -------------------------------------------------------------
  // british: line infantry of the 26th and 49th regiments.
  // marine:  Royal Marines, who led the assault from the rear.
  // officer:  the officer whose fall demoralises the garrison.
  // qing:     Guangdong garrison (Lübing) with the conical straw hat.
  var PALETTE = {
    british: {
      coat: 0xa82a1f,
      trousers: 0xe4dfd0,
      skin: 0xd7a578,
      hat: 0x1a1a1a,
      leather: 0x4a3222,
      strap: 0xf0ece0,
      metal: 0x9a9aa2,
      accent: 0x2f4a78,
    },
    marine: {
      coat: 0x8e2318,
      trousers: 0xe8e4d8,
      skin: 0xd7a578,
      hat: 0x1c1c1c,
      leather: 0x4a3222,
      strap: 0xf4f0e4,
      metal: 0xb9b9c0,
      accent: 0xd8b34a,
    },
    officer: {
      coat: 0x1f3050,
      trousers: 0xd8cfb8,
      skin: 0xd7a578,
      hat: 0x141414,
      leather: 0x3a2a1c,
      strap: 0xd8b34a,
      metal: 0xc9c9d2,
      accent: 0xd8b34a,
    },
    qing: {
      coat: 0x2f4a78,
      trousers: 0x1f3558,
      skin: 0xd7a578,
      hat: 0xc9b07e,
      leather: 0x4a3222,
      strap: 0x8f2f24,
      metal: 0x9a9aa2,
      accent: 0xd9b45a,
    },
  };

  // --- Bone hierarchy ------------------------------------------------------
  // The character faces -Z. Its right hand is at +X.
  function skeletonSpec() {
    return [
      { name: 'root', parent: null, pos: [0, 0, 0] },
      { name: 'hips', parent: 'root', pos: [0, 0.95, 0] },
      { name: 'spine', parent: 'hips', pos: [0, 0.18, 0] },
      { name: 'chest', parent: 'spine', pos: [0, 0.18, 0] },
      { name: 'neck', parent: 'chest', pos: [0, 0.18, 0] },
      { name: 'head', parent: 'neck', pos: [0, 0.1, 0] },
      { name: 'shoulderR', parent: 'chest', pos: [0.08, 0.12, 0] },
      { name: 'upperArmR', parent: 'shoulderR', pos: [0.13, -0.03, 0] },
      { name: 'forearmR', parent: 'upperArmR', pos: [0, -0.29, 0] },
      { name: 'handR', parent: 'forearmR', pos: [0, -0.27, 0] },
      { name: 'shoulderL', parent: 'chest', pos: [-0.08, 0.12, 0] },
      { name: 'upperArmL', parent: 'shoulderL', pos: [-0.13, -0.03, 0] },
      { name: 'forearmL', parent: 'upperArmL', pos: [0, -0.29, 0] },
      { name: 'handL', parent: 'forearmL', pos: [0, -0.27, 0] },
      { name: 'thighR', parent: 'hips', pos: [0.1, -0.03, 0] },
      { name: 'shinR', parent: 'thighR', pos: [0, -0.45, 0] },
      { name: 'footR', parent: 'shinR', pos: [0, -0.43, 0] },
      { name: 'thighL', parent: 'hips', pos: [-0.1, -0.03, 0] },
      { name: 'shinL', parent: 'thighL', pos: [0, -0.45, 0] },
      { name: 'footL', parent: 'shinL', pos: [0, -0.43, 0] },
      // The musket hangs from the chest so its aim can be authored directly
      // (a child of the hand would inherit the whole arm chain and could not
      // be aimed independently). The arms are posed to meet it.
      { name: 'weapon', parent: 'chest', pos: [0.15, -0.26, 0.02] },
    ];
  }

  function buildSkeleton(spec) {
    var bones = [];
    var byName = {};
    var bindPos = {};
    var bind = {};
    for (var i = 0; i < spec.length; i++) {
      var def = spec[i];
      var bone = new THREE.Bone();
      bone.name = def.name;
      bone.position.set(def.pos[0], def.pos[1], def.pos[2]);
      var parent = def.parent ? byName[def.parent] : null;
      var local = new THREE.Vector3(def.pos[0], def.pos[1], def.pos[2]);
      if (parent) {
        parent.add(bone);
        bindPos[def.name] = bindPos[def.parent].clone().add(local);
      } else {
        bindPos[def.name] = local.clone();
      }
      bones.push(bone);
      byName[def.name] = bone;
      bind[def.name] = local.clone();
    }
    return { bones: bones, byName: byName, bindPos: bindPos, bind: bind };
  }

  // --- Geometry builder ----------------------------------------------------
  // Flat-shaded, non-indexed geometry grouped per material, with skin
  // weights resolved from the distance to the influencing bone segments.
  function Builder(skeleton) {
    this.skeleton = skeleton;
    this.groups = []; // { mat: index, pos: [], nor: [], si: [], sw: [] }
  }

  Builder.prototype.group = function (mat) {
    var g = { mat: mat, pos: [], nor: [], si: [], sw: [] };
    this.groups.push(g);
    return g;
  };

  // Distance from p to the segment a->b.
  function distToSegment(px, py, pz, a, b) {
    var abx = b.x - a.x, aby = b.y - a.y, abz = b.z - a.z;
    var apx = px - a.x, apy = py - a.y, apz = pz - a.z;
    var len2 = abx * abx + aby * aby + abz * abz;
    var t = 0;
    if (len2 > 1e-9) t = (apx * abx + apy * aby + apz * abz) / len2;
    if (t < 0) t = 0;
    else if (t > 1) t = 1;
    var cx = a.x + abx * t - px;
    var cy = a.y + aby * t - py;
    var cz = a.z + abz * t - pz;
    return Math.sqrt(cx * cx + cy * cy + cz * cz);
  }

  // Weights of a vertex over the influencing bones (max 4).
  Builder.prototype.weights = function (px, py, pz, infl) {
    var sk = this.skeleton;
    var list = [];
    var total = 0;
    for (var i = 0; i < infl.length; i++) {
      var name = infl[i];
      var a = sk.bindPos[name];
      if (!a) continue;
      var b = a;
      var child = sk.childOf[name];
      if (child && sk.bindPos[child]) b = sk.bindPos[child];
      var d = distToSegment(px, py, pz, a, b);
      var w = 1 / (d * d + 0.004);
      list.push({ index: sk.indexOf[name], w: w });
      total += w;
    }
    list.sort(function (x, y) { return y.w - x.w; });
    var out = [[0, 0], [0, 0], [0, 0], [0, 0]];
    var sum = 0;
    for (var k = 0; k < list.length && k < 4; k++) {
      var share = list[k].w / (total || 1);
      out[k] = [list[k].index, share];
      sum += share;
    }
    if (sum > 0) {
      for (var m = 0; m < 4; m++) out[m][1] /= sum;
    } else {
      out[0] = [sk.indexOf[infl[0] || 'hips'], 1];
    }
    return out;
  };

  Builder.prototype.vertex = function (g, x, y, z, nx, ny, nz, infl) {
    g.pos.push(x, y, z);
    g.nor.push(nx, ny, nz);
    var w = this.weights(x, y, z, infl);
    g.si.push(w[0][0], w[1][0], w[2][0], w[3][0]);
    g.sw.push(w[0][1], w[1][1], w[2][1], w[3][1]);
  };

  // Quad with a flat normal (two triangles).
  Builder.prototype.quad = function (g, p0, p1, p2, p3, infl) {
    var ux = p1[0] - p0[0], uy = p1[1] - p0[1], uz = p1[2] - p0[2];
    var vx = p3[0] - p0[0], vy = p3[1] - p0[1], vz = p3[2] - p0[2];
    var nx = uy * vz - uz * vy;
    var ny = uz * vx - ux * vz;
    var nz = ux * vy - uy * vx;
    var len = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
    nx /= len; ny /= len; nz /= len;
    this.vertex(g, p0[0], p0[1], p0[2], nx, ny, nz, infl);
    this.vertex(g, p1[0], p1[1], p1[2], nx, ny, nz, infl);
    this.vertex(g, p2[0], p2[1], p2[2], nx, ny, nz, infl);
    this.vertex(g, p0[0], p0[1], p0[2], nx, ny, nz, infl);
    this.vertex(g, p2[0], p2[1], p2[2], nx, ny, nz, infl);
    this.vertex(g, p3[0], p3[1], p3[2], nx, ny, nz, infl);
  };

  // Tapered elliptical prism from a to b.
  Builder.prototype.prism = function (g, a, b, ra, rb, sides, infl) {
    var dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
    var len = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1;
    var dir = [dx / len, dy / len, dz / len];
    var up = Math.abs(dir[1]) > 0.95 ? [0, 0, 1] : [0, 1, 0];
    var rx = dir[1] * up[2] - dir[2] * up[1];
    var ry = dir[2] * up[0] - dir[0] * up[2];
    var rz = dir[0] * up[1] - dir[1] * up[0];
    var rl = Math.sqrt(rx * rx + ry * ry + rz * rz) || 1;
    rx /= rl; ry /= rl; rz /= rl;
    var ux = dir[1] * rz - dir[2] * ry;
    var uy = dir[2] * rx - dir[0] * rz;
    var uz = dir[0] * ry - dir[1] * rx;

    function ring(center, rxr, rzr, i) {
      var ang = (i / sides) * Math.PI * 2;
      var c = Math.cos(ang), s = Math.sin(ang);
      return [
        center[0] + rx * c * rxr + ux * s * rzr,
        center[1] + ry * c * rxr + uy * s * rzr,
        center[2] + rz * c * rxr + uz * s * rzr,
      ];
    }
    for (var i = 0; i < sides; i++) {
      var a0 = ring(a, ra[0], ra[1], i);
      var a1 = ring(a, ra[0], ra[1], i + 1);
      var b0 = ring(b, rb[0], rb[1], i);
      var b1 = ring(b, rb[0], rb[1], i + 1);
      this.quad(g, a0, a1, b1, b0, infl);
    }
  };

  Builder.prototype.box = function (g, center, size, infl) {
    var hx = size[0] / 2, hy = size[1] / 2, hz = size[2] / 2;
    var x0 = center[0] - hx, x1 = center[0] + hx;
    var y0 = center[1] - hy, y1 = center[1] + hy;
    var z0 = center[2] - hz, z1 = center[2] + hz;
    var F = [x0, y0, z1], B = [x1, y0, z1], C = [x1, y1, z1], D = [x0, y1, z1];
    var E = [x0, y0, z0], G = [x1, y0, z0], H = [x1, y1, z0], I = [x0, y1, z0];
    this.quad(g, F, B, C, D, infl); // +Z
    this.quad(g, G, E, I, H, infl); // -Z
    this.quad(g, B, G, H, C, infl); // +X
    this.quad(g, E, F, D, I, infl); // -X
    this.quad(g, D, C, H, I, infl); // +Y
    this.quad(g, E, G, B, F, infl); // -Y
  };

  Builder.prototype.cone = function (g, base, apex, r, sides, infl) {
    var dx = apex[0] - base[0], dy = apex[1] - base[1], dz = apex[2] - base[2];
    var len = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1;
    var dir = [dx / len, dy / len, dz / len];
    var up = Math.abs(dir[1]) > 0.95 ? [0, 0, 1] : [0, 1, 0];
    var rx = dir[1] * up[2] - dir[2] * up[1];
    var ry = dir[2] * up[0] - dir[0] * up[2];
    var rz = dir[0] * up[1] - dir[1] * up[0];
    var rl = Math.sqrt(rx * rx + ry * ry + rz * rz) || 1;
    rx /= rl; ry /= rl; rz /= rl;
    var ux = dir[1] * rz - dir[2] * ry;
    var uy = dir[2] * rx - dir[0] * rz;
    var uz = dir[0] * ry - dir[1] * rx;
    for (var i = 0; i < sides; i++) {
      var a0 = (i / sides) * Math.PI * 2;
      var a1 = ((i + 1) / sides) * Math.PI * 2;
      var p0 = [base[0] + (rx * Math.cos(a0) + ux * Math.sin(a0)) * r,
                base[1] + (ry * Math.cos(a0) + uy * Math.sin(a0)) * r,
                base[2] + (rz * Math.cos(a0) + uz * Math.sin(a0)) * r];
      var p1 = [base[0] + (rx * Math.cos(a1) + ux * Math.sin(a1)) * r,
                base[1] + (ry * Math.cos(a1) + uy * Math.sin(a1)) * r,
                base[2] + (rz * Math.cos(a1) + uz * Math.sin(a1)) * r];
      this.tri(g, p0, p1, apex, infl);
    }
  };

  Builder.prototype.tri = function (g, p0, p1, p2, infl) {
    var ux = p1[0] - p0[0], uy = p1[1] - p0[1], uz = p1[2] - p0[2];
    var vx = p2[0] - p0[0], vy = p2[1] - p0[1], vz = p2[2] - p0[2];
    var nx = uy * vz - uz * vy;
    var ny = uz * vx - ux * vz;
    var nz = ux * vy - uy * vx;
    var len = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
    nx /= len; ny /= len; nz /= len;
    this.vertex(g, p0[0], p0[1], p0[2], nx, ny, nz, infl);
    this.vertex(g, p1[0], p1[1], p1[2], nx, ny, nz, infl);
    this.vertex(g, p2[0], p2[1], p2[2], nx, ny, nz, infl);
  };

  // --- Soldier body --------------------------------------------------------
  function buildBody(b, sk, pal, faction) {
    var bp = sk.bindPos;
    var gCoat = b.group(0);
    var gPants = b.group(1);
    var gSkin = b.group(2);
    var gHat = b.group(3);
    var gLeather = b.group(4);
    var gStrap = b.group(5);
    var gAccent = b.group(6);

    var R = 'R', L = 'L';

    // Torso
    b.prism(gCoat, [0, 0.84, 0], [0, 0.99, 0], [0.145, 0.105], [0.15, 0.107], 8, ['hips', 'spine']);
    b.prism(gCoat, [0, 0.99, 0], [0, 1.21, 0], [0.152, 0.108], [0.163, 0.112], 8, ['hips', 'spine', 'chest']);
    b.prism(gCoat, [0, 1.21, 0], [0, 1.45, 0], [0.163, 0.112], [0.188, 0.118], 8, ['spine', 'chest', 'neck']);

    // Neck + head + facial structure (brow, nose, ears)
    b.prism(gSkin, [0, 1.43, 0], [0, 1.55, 0], [0.055, 0.055], [0.05, 0.05], 6, ['chest', 'neck', 'head']);
    b.prism(gSkin, [0, 1.52, 0], [0, 1.73, 0], [0.094, 0.1], [0.086, 0.093], 8, ['head', 'neck']);
    b.box(gSkin, [0, 1.65, -0.09], [0.11, 0.028, 0.032], ['head']); // brow ridge
    b.prism(gSkin, [0, 1.59, -0.092], [0, 1.64, -0.086], [0.015, 0.02], [0.011, 0.014], 5, ['head']); // nose
    b.box(gSkin, [0.09, 1.62, -0.01], [0.022, 0.055, 0.03], ['head']); // right ear
    b.box(gSkin, [-0.09, 1.62, -0.01], [0.022, 0.055, 0.03], ['head']); // left ear

    // Hat
    if (faction === 'qing') {
      // Classic conical bamboo/straw hat (凉帽) with red silk fringe & brass finial
      b.cone(gHat, [0, 1.66, 0], [0, 1.92, 0], 0.34, 14, ['head']);
      b.cone(gStrap, [0, 1.76, 0], [0, 1.93, 0], 0.21, 12, ['head']);
      b.prism(gAccent, [0, 1.91, 0], [0, 1.98, 0], [0.028, 0.028], [0.014, 0.014], 8, ['head']);
      // Queue (braid) behind the hat
      b.prism(gLeather, [0, 1.66, 0.09], [0, 1.38, 0.11], [0.045, 0.045], [0.025, 0.025], 6, ['head', 'neck']);
    } else {
      // British shako: tall cylinder + brass plate + peak
      b.prism(gHat, [0, 1.68, 0], [0, 1.9, 0], [0.112, 0.112], [0.1, 0.1], 10, ['head']);
      b.prism(gHat, [0, 1.66, 0], [0, 1.69, 0], [0.128, 0.128], [0.128, 0.128], 10, ['head']);
      b.box(gHat, [0, 1.71, -0.12], [0.2, 0.025, 0.1], ['head']);
      b.box(gAccent, [0, 1.78, -0.112], [0.06, 0.08, 0.02], ['head']);
      if (pal.accent === 0xd8b34a) {
        // Officer's plume on the left side of the shako.
        b.prism(gStrap, [0.1, 1.92, 0.02], [0.09, 2.06, -0.02], [0.035, 0.035], [0.02, 0.02], 6, ['head']);
      }
    }

    // Arms + sculpted hands
    var armR = ['upperArm' + R, 'forearm' + R, 'hand' + R];
    var armL = ['upperArm' + L, 'forearm' + L, 'hand' + L];
    b.box(gCoat, [bp.upperArmR.x - 0.03, bp.upperArmR.y + 0.035, bp.upperArmR.z],
      [0.15, 0.15, 0.17], ['shoulder' + R]);
    b.box(gCoat, [bp.upperArmL.x + 0.03, bp.upperArmL.y + 0.035, bp.upperArmL.z],
      [0.15, 0.15, 0.17], ['shoulder' + L]);
    b.prism(gCoat, [bp.upperArmR.x, bp.upperArmR.y, bp.upperArmR.z],
      [bp.forearmR.x, bp.forearmR.y, bp.forearmR.z], [0.072, 0.072], [0.052, 0.052], 7, armR);
    b.prism(gSkin, [bp.forearmR.x, bp.forearmR.y, bp.forearmR.z],
      [bp.handR.x, bp.handR.y, bp.handR.z], [0.05, 0.05], [0.041, 0.041], 7, armR);
    b.box(gSkin, [bp.handR.x, bp.handR.y - 0.03, bp.handR.z], [0.072, 0.065, 0.052], ['forearm' + R, 'hand' + R]);
    b.box(gSkin, [bp.handR.x, bp.handR.y - 0.08, bp.handR.z - 0.01], [0.064, 0.045, 0.042], ['forearm' + R, 'hand' + R]);
    b.prism(gSkin, [bp.handR.x - 0.032, bp.handR.y - 0.02, bp.handR.z - 0.018],
      [bp.handR.x - 0.048, bp.handR.y - 0.058, bp.handR.z - 0.032], [0.016, 0.016], [0.012, 0.012], 5, ['forearm' + R, 'hand' + R]);

    b.prism(gCoat, [bp.upperArmL.x, bp.upperArmL.y, bp.upperArmL.z],
      [bp.forearmL.x, bp.forearmL.y, bp.forearmL.z], [0.072, 0.072], [0.052, 0.052], 7, armL);
    b.prism(gSkin, [bp.forearmL.x, bp.forearmL.y, bp.forearmL.z],
      [bp.handL.x, bp.handL.y, bp.handL.z], [0.05, 0.05], [0.041, 0.041], 7, armL);
    b.box(gSkin, [bp.handL.x, bp.handL.y - 0.03, bp.handL.z], [0.072, 0.065, 0.052], ['forearm' + L, 'hand' + L]);
    b.box(gSkin, [bp.handL.x, bp.handL.y - 0.08, bp.handL.z - 0.01], [0.064, 0.045, 0.042], ['forearm' + L, 'hand' + L]);
    b.prism(gSkin, [bp.handL.x + 0.032, bp.handL.y - 0.02, bp.handL.z - 0.018],
      [bp.handL.x + 0.048, bp.handL.y - 0.058, bp.handL.z - 0.032], [0.016, 0.016], [0.012, 0.012], 5, ['forearm' + L, 'hand' + L]);

    // Legs & wrapped lower gaiters for Qing
    b.prism(gPants, [bp.thighR.x, bp.thighR.y, bp.thighR.z],
      [bp.shinR.x, bp.shinR.y, bp.shinR.z], [0.088, 0.088], [0.066, 0.066], 7, ['hips', 'thigh' + R, 'shin' + R]);
    b.prism(faction === 'qing' ? gStrap : gPants, [bp.shinR.x, bp.shinR.y, bp.shinR.z],
      [bp.footR.x, bp.footR.y, bp.footR.z], [0.066, 0.066], [0.05, 0.05], 7, ['thigh' + R, 'shin' + R, 'foot' + R]);
    b.box(gLeather, [bp.footR.x, bp.footR.y - 0.035, bp.footR.z - 0.055], [0.105, 0.07, 0.235], ['shin' + R, 'foot' + R]);

    b.prism(gPants, [bp.thighL.x, bp.thighL.y, bp.thighL.z],
      [bp.shinL.x, bp.shinL.y, bp.shinL.z], [0.088, 0.088], [0.066, 0.066], 7, ['hips', 'thigh' + L, 'shin' + L]);
    b.prism(faction === 'qing' ? gStrap : gPants, [bp.shinL.x, bp.shinL.y, bp.shinL.z],
      [bp.footL.x, bp.footL.y, bp.footL.z], [0.066, 0.066], [0.05, 0.05], 7, ['thigh' + L, 'shin' + L, 'foot' + L]);
    b.box(gLeather, [bp.footL.x, bp.footL.y - 0.035, bp.footL.z - 0.055], [0.105, 0.07, 0.235], ['shin' + L, 'foot' + L]);

    // Kit: belt, crossbelt and the cartridge box on the hip.
    b.prism(gLeather, [0, 0.9, 0], [0, 0.985, 0], [0.152, 0.112], [0.152, 0.112], 8, ['hips']);
    if (faction === 'british') {
      b.prism(gStrap, [0.1, 1.42, -0.1], [-0.11, 0.92, 0.11], [0.026, 0.012], [0.026, 0.012], 4,
        ['chest', 'spine', 'hips']);
      b.box(gLeather, [-0.15, 0.95, 0.04], [0.07, 0.11, 0.14], ['hips']);
    } else {
      // Qing: red sash, Qing-style jacket skirt, chest badge (补子) and shoulder trim
      b.prism(gStrap, [0, 1.0, 0], [0, 1.06, 0], [0.157, 0.115], [0.157, 0.115], 8, ['hips', 'spine']);
      b.prism(gCoat, [0, 0.78, 0], [0, 0.9, 0], [0.155, 0.115], [0.152, 0.112], 8, ['hips']);
      b.box(gStrap, [0, 1.24, -0.116], [0.14, 0.14, 0.022], ['chest']);
      b.box(gAccent, [0, 1.24, -0.122], [0.10, 0.10, 0.018], ['chest']);
      b.box(gAccent, [bp.upperArmR.x - 0.02, bp.upperArmR.y + 0.095, bp.upperArmR.z], [0.16, 0.035, 0.18], ['shoulder' + R]);
      b.box(gAccent, [bp.upperArmL.x + 0.02, bp.upperArmL.y + 0.095, bp.upperArmL.z], [0.16, 0.035, 0.18], ['shoulder' + L]);
    }

    return [gCoat, gPants, gSkin, gHat, gLeather, gStrap, gAccent];
  }

  function buildGeometry(b) {
    var geo = new THREE.BufferGeometry();
    var positions = [];
    var normals = [];
    var skinIndices = [];
    var skinWeights = [];
    var groups = [];
    var offset = 0;
    for (var i = 0; i < b.groups.length; i++) {
      var g = b.groups[i];
      if (!g.pos.length) continue;
      for (var p = 0; p < g.pos.length; p++) positions.push(g.pos[p]);
      for (var n = 0; n < g.nor.length; n++) normals.push(g.nor[n]);
      for (var s = 0; s < g.si.length; s++) skinIndices.push(g.si[s]);
      for (var w = 0; w < g.sw.length; w++) skinWeights.push(g.sw[w]);
      groups.push({ start: offset, count: g.pos.length / 3, materialIndex: g.mat });
      offset += g.pos.length / 3;
    }
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndices, 4));
    geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeights, 4));
    for (var gi = 0; gi < groups.length; gi++) geo.addGroup(groups[gi].start, groups[gi].count, groups[gi].materialIndex);
    geo.computeBoundingSphere();
    return geo;
  }

  function materialsFor(pal) {
    function m(color, metal) {
      return new THREE.MeshStandardMaterial({
        color: color,
        roughness: metal ? 0.42 : 0.88,
        metalness: metal ? 0.65 : 0.0,
        flatShading: true,
      });
    }
    return [m(pal.coat), m(pal.trousers), m(pal.skin), m(pal.hat), m(pal.leather), m(pal.strap), m(pal.accent, true)];
  }

  // The musket is rigid and hangs from the 'weapon' bone, so it follows the
  // right hand through every animation.
  function buildMusket(pal, scale) {
    var g = new THREE.Group();
    var s = scale || 1;
    function std(color, metal, rough) {
      return new THREE.MeshStandardMaterial({
        color: color, metalness: metal ? 0.68 : 0.0, roughness: rough || 0.6, flatShading: true,
      });
    }
    var wood = std((pal && pal.leather) || 0x5c3a22, false, 0.82);
    var iron = std(0x3b3b42, true, 0.38);
    var brass = std(0xc9a84a, true, 0.35);

    var barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.014 * s, 0.017 * s, 0.94 * s, 8), iron);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0, -0.21 * s);

    // Three brass barrel bands + muzzle front sight + breech rear sight
    var bandZs = [-0.04, -0.30, -0.56];
    for (var bi = 0; bi < bandZs.length; bi++) {
      var band = new THREE.Mesh(new THREE.CylinderGeometry(0.019 * s, 0.019 * s, 0.025 * s, 8), brass);
      band.rotation.x = Math.PI / 2;
      band.position.set(0, -0.004 * s, bandZs[bi] * s);
      g.add(band);
    }
    var frontSight = new THREE.Mesh(new THREE.BoxGeometry(0.005 * s, 0.018 * s, 0.014 * s), brass);
    frontSight.position.set(0, 0.02 * s, -0.64 * s);
    var rearSight = new THREE.Mesh(new THREE.BoxGeometry(0.026 * s, 0.012 * s, 0.012 * s), iron);
    rearSight.position.set(0, 0.019 * s, 0.04 * s);

    var stock = new THREE.Mesh(new THREE.BoxGeometry(0.05 * s, 0.085 * s, 0.44 * s), wood);
    stock.position.set(0, -0.018 * s, 0.19 * s);
    var foreStock = new THREE.Mesh(new THREE.BoxGeometry(0.036 * s, 0.038 * s, 0.56 * s), wood);
    foreStock.position.set(0, -0.022 * s, -0.3 * s);
    var butt = new THREE.Mesh(new THREE.BoxGeometry(0.055 * s, 0.115 * s, 0.06 * s), wood);
    butt.position.set(0, -0.03 * s, 0.42 * s);
    var buttPlate = new THREE.Mesh(new THREE.BoxGeometry(0.056 * s, 0.116 * s, 0.012 * s), brass);
    buttPlate.position.set(0, -0.03 * s, 0.452 * s);

    // Detailed flintlock plate, priming pan, frizzen and articulated cock (hammer)
    var lock = new THREE.Mesh(new THREE.BoxGeometry(0.014 * s, 0.046 * s, 0.12 * s), iron);
    lock.position.set(0.028 * s, 0.002 * s, 0.09 * s);
    var pan = new THREE.Mesh(new THREE.BoxGeometry(0.018 * s, 0.014 * s, 0.03 * s), brass);
    pan.position.set(0.032 * s, 0.014 * s, 0.06 * s);
    var frizzen = new THREE.Mesh(new THREE.BoxGeometry(0.010 * s, 0.032 * s, 0.012 * s), iron);
    frizzen.position.set(0.033 * s, 0.032 * s, 0.048 * s);
    frizzen.rotation.x = 0.22;
    var hammerPivot = new THREE.Group();
    hammerPivot.position.set(0.035 * s, 0.008 * s, 0.105 * s);
    hammerPivot.rotation.x = -0.55; // full-cock ready position
    var hammer = new THREE.Mesh(new THREE.BoxGeometry(0.012 * s, 0.048 * s, 0.022 * s), iron);
    hammer.position.set(0, 0.022 * s, 0);
    var flintJaw = new THREE.Mesh(new THREE.BoxGeometry(0.014 * s, 0.014 * s, 0.020 * s), brass);
    flintJaw.position.set(0, 0.044 * s, -0.008 * s);
    hammerPivot.add(hammer, flintJaw);
    var triggerGuard = new THREE.Mesh(new THREE.BoxGeometry(0.014 * s, 0.032 * s, 0.075 * s), brass);
    triggerGuard.position.set(0, -0.068 * s, 0.16 * s);

    var ramrod = new THREE.Mesh(new THREE.CylinderGeometry(0.007 * s, 0.007 * s, 0.62 * s, 6), iron);
    ramrod.rotation.x = Math.PI / 2;
    ramrod.position.set(0, -0.045 * s, -0.25 * s);
    var bayonet = new THREE.Mesh(new THREE.ConeGeometry(0.022 * s, 0.2 * s, 6), std(0xd8dde2, true, 0.25));
    bayonet.rotation.x = -Math.PI / 2;
    bayonet.position.set(0, 0, -0.76 * s);

    g.add(barrel, frontSight, rearSight, stock, foreStock, butt, buttPlate, lock, pan, frizzen, hammerPivot, triggerGuard, ramrod, bayonet);
    g.userData = {
      type: 'musket',
      ramrod: ramrod,
      ramrodBasePos: ramrod.position.clone(),
      hammer: hammerPivot,
      hammerBaseRotX: -0.55,
      frizzen: frizzen,
      pan: pan,
      muzzleLocal: new THREE.Vector3(0, 0, -0.68 * s),
    };
    return g;
  }

  // 1841 British infantry/naval officer saber with brass knuckle-bow guard.
  function buildOfficerSaber(pal, scale) {
    var g = new THREE.Group();
    var s = scale || 1;
    function std(color, metal, rough) {
      return new THREE.MeshStandardMaterial({
        color: color, metalness: metal ? 0.78 : 0.0, roughness: rough || 0.4, flatShading: true,
      });
    }
    var steel = std(0xe0e5ec, true, 0.22);
    var brass = std(0xd4b04c, true, 0.30);
    var leather = std((pal && pal.leather) || 0x35251a, false, 0.85);
    var knotMat = std(0xd8b34a, false, 0.75);

    var grip = new THREE.Mesh(new THREE.CylinderGeometry(0.017 * s, 0.020 * s, 0.15 * s, 7), leather);
    grip.rotation.x = Math.PI / 2;
    grip.position.set(0, 0, 0.08 * s);

    var pommel = new THREE.Mesh(new THREE.SphereGeometry(0.024 * s, 7, 6), brass);
    pommel.position.set(0, 0, 0.16 * s);

    var guard = new THREE.Mesh(new THREE.CylinderGeometry(0.052 * s, 0.052 * s, 0.014 * s, 10), brass);
    guard.rotation.x = Math.PI / 2;
    guard.position.set(0, 0.005 * s, -0.005 * s);

    var bow = new THREE.Mesh(new THREE.BoxGeometry(0.012 * s, 0.048 * s, 0.16 * s), brass);
    bow.position.set(0, -0.036 * s, 0.075 * s);

    var bladeBase = new THREE.Mesh(new THREE.BoxGeometry(0.016 * s, 0.042 * s, 0.44 * s), steel);
    bladeBase.position.set(0, 0.016 * s, -0.22 * s);
    var bladeMid = new THREE.Mesh(new THREE.BoxGeometry(0.013 * s, 0.036 * s, 0.34 * s), steel);
    bladeMid.position.set(0, 0.048 * s, -0.58 * s);
    bladeMid.rotation.x = 0.14;
    var bladeTip = new THREE.Mesh(new THREE.ConeGeometry(0.022 * s, 0.14 * s, 4), steel);
    bladeTip.position.set(0, 0.082 * s, -0.80 * s);
    bladeTip.rotation.x = -Math.PI / 2 + 0.18;

    var knot = new THREE.Mesh(new THREE.ConeGeometry(0.018 * s, 0.09 * s, 6), knotMat);
    knot.position.set(0, -0.05 * s, 0.17 * s);

    g.add(grip, pommel, guard, bow, bladeBase, bladeMid, bladeTip, knot);
    g.userData = { type: 'officer-saber' };
    return g;
  }

  // The always-on layer: how the musket is carried at the ready. The arms
  // are not authored here — the IK solver drives them from the hand targets,
  // so the hands always end up on the weapon.
  function holdPose(sk) {
    var hold = {};
    function e(name, x, y, z) {
      var q = new THREE.Quaternion();
      var eu = new THREE.Euler(x, y, z, 'XYZ');
      q.setFromEuler(eu);
      hold[name] = { q: q };
    }
    // Muzzle up and across: the port-arms carry.
    e('weapon', 1.05, 0.3, 0);
    return hold;
  }

  // Arm lengths and joint anchors, in the chest's local frame. The IK solver
  // works in this frame so the torso can rotate freely.
  function ikData(sk) {
    var chest = sk.bindPos.chest;
    var upperR = sk.bindPos.upperArmR;
    var foreR = sk.bindPos.forearmR;
    var handR = sk.bindPos.handR;
    var upperL = sk.bindPos.upperArmL;
    var foreL = sk.bindPos.forearmL;
    var handL = sk.bindPos.handL;
    return {
      L1R: upperR.distanceTo(foreR),
      L2R: foreR.distanceTo(handR),
      L1L: upperL.distanceTo(foreL),
      L2L: foreL.distanceTo(handL),
      shoulderR: upperR.clone().sub(chest),
      shoulderL: upperL.clone().sub(chest),
      weaponRest: sk.bindPos.weapon.clone().sub(chest),
      // Grip points on the musket, relative to the weapon bone.
      grip: new THREE.Vector3(0, -0.04, 0.14),
      barrel: new THREE.Vector3(0, 0.03, -0.16),
      pouch: new THREE.Vector3(-0.12, -0.33, 0.07),
    };
  }

  function buildSoldier(options) {
    options = options || {};
    var faction = options.faction === 'qing' ? 'qing' : 'british';
    var variant = options.variant && PALETTE[options.variant] ? options.variant : faction;
    var pal = PALETTE[variant];
    var spec = skeletonSpec();
    var sk = buildSkeleton(spec);

    // Segment endpoints for the skin weights: a bone's influence segment runs
    // to its first child.
    sk.childOf = {};
    sk.indexOf = {};
    for (var i = 0; i < spec.length; i++) {
      sk.indexOf[spec[i].name] = i;
      if (spec[i].parent && !sk.childOf[spec[i].parent]) sk.childOf[spec[i].parent] = spec[i].name;
    }

    var b = new Builder(sk);
    buildBody(b, sk, pal, faction);
    var geo = buildGeometry(b);

    var skeleton = new THREE.Skeleton(sk.bones);
    var mesh = new THREE.SkinnedMesh(geo, materialsFor(pal));
    mesh.frustumCulled = false;
    mesh.castShadow = true;
    mesh.receiveShadow = true;

    // Bind before the mesh joins a parent: the bind matrix must match the
    // mesh's local space, otherwise the skeleton double-applies the offset.
    sk.bones[0].updateMatrixWorld(true);
    mesh.add(sk.bones[0]);
    mesh.bind(skeleton);

    var group = new THREE.Group();
    group.name = 'soldier-' + faction;
    group.add(mesh);

    // Rest pose (bind pose) for every bone.
    var rest = {};
    for (var n = 0; n < spec.length; n++) {
      var name = spec[n].name;
      rest[name] = {
        p: new THREE.Vector3(spec[n].pos[0], spec[n].pos[1], spec[n].pos[2]),
        q: new THREE.Quaternion(),
      };
    }

    var rig = {
      group: group,
      mesh: mesh,
      skeleton: skeleton,
      bones: sk.bones,
      byName: sk.byName,
      boneNames: spec.map(function (s) { return s.name; }),
      rest: rest,
      hold: holdPose(sk),
      ik: ikData(sk),
      height: 1.9,
      faction: faction,
      variant: variant,
    };

    if (options.weapon !== false) {
      var wantSaber = options.weapon === 'saber' || (variant === 'officer' && options.weapon !== 'musket');
      var weaponMesh = wantSaber ? buildOfficerSaber(pal, 1) : buildMusket(pal, 1);
      // The bone sits at the right hand; the weapon is aligned so the grip
      // lands in the fist and the barrel/blade points forward.
      weaponMesh.position.set(0, 0, 0.02);
      weaponMesh.rotation.set(0, 0, 0);
      rig.byName.weapon.add(weaponMesh);
      rig.weapon = weaponMesh;
    }

    return rig;
  }

  // A first-person viewmodel rig: only the arms and hands, so nothing of the
  // body shows up in front of the camera. Same skeleton maths, own bone list.
  function viewmodelSpec() {
    return [
      { name: 'root', parent: null, pos: [0, 0, 0] },
      { name: 'spine', parent: 'root', pos: [0, 1.13, 0] },
      { name: 'chest', parent: 'spine', pos: [0, 1.31, 0] },
      { name: 'shoulderR', parent: 'chest', pos: [0.08, 0.12, 0] },
      { name: 'upperArmR', parent: 'shoulderR', pos: [0.13, -0.03, 0] },
      { name: 'forearmR', parent: 'upperArmR', pos: [0, -0.29, 0] },
      { name: 'handR', parent: 'forearmR', pos: [0, -0.27, 0] },
      { name: 'shoulderL', parent: 'chest', pos: [-0.08, 0.12, 0] },
      { name: 'upperArmL', parent: 'shoulderL', pos: [-0.13, -0.03, 0] },
      { name: 'forearmL', parent: 'upperArmL', pos: [0, -0.29, 0] },
      { name: 'handL', parent: 'forearmL', pos: [0, -0.27, 0] },
      // The musket hangs in front of the chest, not below it: in first person
      // the shoulders have to stay behind and below the weapon.
      { name: 'weapon', parent: 'chest', pos: [0.12, -0.07, -0.26] },
    ];
  }

  // Arms only: layered Qing sleeves, embroidered cuffs, leather bracers and sculpted hands.
  function buildArms(b, sk, pal) {
    var bp = sk.bindPos;
    var gCoat = b.group(0);
    var gSkin = b.group(2);
    var gLeather = b.group(4);
    var gStrap = b.group(5);
    var gAccent = b.group(6);

    function addArm(side) {
      var u = 'upperArm' + side;
      var f = 'forearm' + side;
      var h = 'hand' + side;
      var sign = side === 'R' ? -1 : 1;
      var up = bp[u];
      var fo = bp[f];
      var ha = bp[h];

      // Upper sleeve
      b.prism(gCoat, [up.x, up.y, up.z], [fo.x, fo.y, fo.z], [0.072, 0.072], [0.062, 0.062], 8, [u, f]);
      // Wide Qing horseshoe cuff (马蹄袖) & crimson/gold border
      b.prism(gCoat, [fo.x, fo.y + 0.02, fo.z], [fo.x, fo.y - 0.11, fo.z], [0.066, 0.066], [0.060, 0.060], 8, [u, f]);
      b.prism(gStrap, [fo.x, fo.y - 0.09, fo.z], [fo.x, fo.y - 0.125, fo.z], [0.063, 0.063], [0.063, 0.063], 8, [u, f]);
      b.prism(gAccent, [fo.x, fo.y - 0.122, fo.z], [fo.x, fo.y - 0.135, fo.z], [0.064, 0.064], [0.064, 0.064], 8, [u, f]);

      // Protective leather wrist bracer (护腕)
      b.prism(gLeather, [fo.x, fo.y - 0.135, fo.z], [ha.x, ha.y + 0.04, ha.z], [0.052, 0.052], [0.046, 0.046], 8, [u, f, h]);

      // Skin wrist + sculpted palm + knuckle ridge + fingers + thumb
      b.prism(gSkin, [ha.x, ha.y + 0.05, ha.z], [ha.x, ha.y, ha.z], [0.044, 0.044], [0.041, 0.038], 8, [u, f, h]);
      b.box(gSkin, [ha.x, ha.y - 0.032, ha.z], [0.074, 0.068, 0.052], [f, h]);
      b.box(gSkin, [ha.x, ha.y - 0.068, ha.z - 0.008], [0.070, 0.022, 0.048], [f, h]);
      b.box(gSkin, [ha.x, ha.y - 0.095, ha.z - 0.015], [0.066, 0.044, 0.040], [f, h]);
      b.prism(gSkin, [ha.x + sign * 0.034, ha.y - 0.022, ha.z - 0.02],
        [ha.x + sign * 0.052, ha.y - 0.062, ha.z - 0.036], [0.016, 0.016], [0.012, 0.012], 5, [f, h]);
    }

    addArm('R');
    addArm('L');
  }

  function buildViewmodel(options) {
    options = options || {};
    var pal = PALETTE.qing;
    var spec = viewmodelSpec();
    var sk = buildSkeleton(spec);
    sk.childOf = {};
    sk.indexOf = {};
    for (var i = 0; i < spec.length; i++) {
      sk.indexOf[spec[i].name] = i;
      if (spec[i].parent && !sk.childOf[spec[i].parent]) sk.childOf[spec[i].parent] = spec[i].name;
    }

    var b = new Builder(sk);
    buildArms(b, sk, pal);
    var geo = buildGeometry(b);

    var skeleton = new THREE.Skeleton(sk.bones);
    var mesh = new THREE.SkinnedMesh(geo, materialsFor(pal));
    mesh.frustumCulled = false;
    sk.bones[0].updateMatrixWorld(true);
    mesh.add(sk.bones[0]);
    mesh.bind(skeleton);

    var rest = {};
    for (var n = 0; n < spec.length; n++) {
      var name = spec[n].name;
      rest[name] = {
        p: new THREE.Vector3(spec[n].pos[0], spec[n].pos[1], spec[n].pos[2]),
        q: new THREE.Quaternion(),
      };
    }

    var rig = {
      group: mesh,
      mesh: mesh,
      skeleton: skeleton,
      bones: sk.bones,
      byName: sk.byName,
      boneNames: spec.map(function (s) { return s.name; }),
      rest: rest,
      hold: {},
      ik: ikData(sk),
      height: 1.9,
      faction: 'qing',
    };

    if (options.weapon !== false) {
      var musket = buildMusket(pal, 1);
      musket.position.set(0, 0, 0.02);
      rig.byName.weapon.add(musket);
      rig.weapon = musket;
    }

    return rig;
  }

  return {
    PALETTE: PALETTE,
    skeletonSpec: skeletonSpec,
    viewmodelSpec: viewmodelSpec,
    buildSoldier: buildSoldier,
    buildViewmodel: buildViewmodel,
    buildMusket: buildMusket,
    buildOfficerSaber: buildOfficerSaber,
  };
})();

if (typeof module !== 'undefined') module.exports = Rig;
