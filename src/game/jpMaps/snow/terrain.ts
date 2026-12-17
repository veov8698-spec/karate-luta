import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Noise, clamp, rng, smooth, makeCanvas, canvasTex } from '../util';
import { SUN_DIR } from './sky';

export interface RangeSpec {
  zNear: number; zFar: number; xHalf: number;
  baseY: number; amp: number; freq: number; seed: number;
  snowLine: number; treeLine: number;
  segX: number; segZ: number;
  trees: number; treeScale: number;
  forest: [number, number, number];
  rockCol?: [number, number, number];
  sunGap?: number; // reduce height around sun azimuth
  crestPush?: number;
}

const BAKE_SUN = new THREE.Vector3(-0.78, 0.34, -0.32).normalize();

export function buildRange(s: RangeSpec) {
  const N = new Noise(s.seed);
  const nx = s.segX, nz = s.segZ;
  const W = nx + 1;
  const hs = new Float32Array(W * (nz + 1));
  const dx = (s.xHalf * 2) / nx, dz = (s.zNear - s.zFar) / nz;
  const xAt = (i: number) => -s.xHalf + i * dx;
  const zAt = (j: number) => s.zNear - j * dz; // j=0 near

  for (let j = 0; j <= nz; j++) {
    const t = j / nz;
    const env = smooth(0.0, 0.5, t) * (1 - 0.5 * smooth(0.82, 1, t));
    for (let i = 0; i <= nx; i++) {
      const x = xAt(i), z = zAt(j);
      const fx = x * s.freq, fz = z * s.freq;
      // massif distribution
      let massif = 0.55 + 0.6 * N.fbm2(fx * 0.35 + 9, fz * 0.35 - 4, 3);
      if (s.sunGap) {
        const az = Math.atan2(x, -z) - Math.atan2(SUN_DIR.x, -SUN_DIR.z);
        massif *= 1 - s.sunGap * Math.exp(-(az * az) / 0.006);
      }
      const ridge = N.ridged2(fx, fz, 6);
      const broad = 0.5 + 0.5 * N.fbm2(fx * 0.6 + 40, fz * 0.6, 3);
      const hgt = s.baseY + s.amp * env * clamp(massif) * (0.18 + 0.82 * ridge * (0.55 + 0.6 * broad));
      hs[j * W + i] = hgt;
    }
  }
  const H = (i: number, j: number) => hs[clamp(j, 0, nz) * W + clamp(i, 0, nx)];
  const sample = (x: number, z: number) => {
    const fi = (x + s.xHalf) / dx, fj = (s.zNear - z) / dz;
    const i = Math.floor(fi), j = Math.floor(fj);
    if (i < 0 || j < 0 || i >= nx || j >= nz) return -1e9;
    const u = fi - i, v = fj - j;
    return (H(i, j) * (1 - u) + H(i + 1, j) * u) * (1 - v) + (H(i, j + 1) * (1 - u) + H(i + 1, j + 1) * u) * v;
  };

  {
    let best = -9, avg = 0, cnt = 0;
    for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i += 4) {
      const a = Math.atan2(hs[j * W + i] - 1.3, -zAt(j) + 7.4) * 57.3; best = Math.max(best, a);
      if (Math.abs(xAt(i)) < s.xHalf * 0.3) { avg += a; cnt++; }
    }
    console.log('range', s.seed, 'maxElev', best.toFixed(1), 'avgElev', (avg / cnt).toFixed(1));
  }
  const pos = new Float32Array((nx + 1) * (nz + 1) * 3);
  const col = new Float32Array((nx + 1) * (nz + 1) * 3);
  const treeSpots: number[] = [];
  const rr = rng(s.seed + 1);
  const ambient = new THREE.Color(0.13, 0.17, 0.44);
  const rock = s.rockCol ?? [0.16, 0.11, 0.17];
  const tmp = new THREE.Vector3();
  const sunAz = Math.atan2(SUN_DIR.x, -SUN_DIR.z);

  for (let j = 0; j <= nz; j++) {
    for (let i = 0; i <= nx; i++) {
      const k = j * W + i;
      const x = xAt(i), z = zAt(j), y = hs[k];
      pos[k * 3] = x; pos[k * 3 + 1] = y; pos[k * 3 + 2] = z;
      // normal
      const nxv = (H(i - 1, j) - H(i + 1, j)) / (2 * dx);
      tmp.set(nxv, 1, (H(i, j - 1) - H(i, j + 1)) / (2 * dz) * -1).normalize();
      const slope = 1 - tmp.y;
      const nn = N.fbm2(x * s.freq * 4, z * s.freq * 4, 3);
      const fine = N.n2(x * s.freq * 22, z * s.freq * 22);
      // classification
      const snowAmt = smooth(s.snowLine - 40, s.snowLine + 60, y + nn * 60) * (1 - smooth(0.32, 0.62, slope + nn * 0.2));
      const forestAmt = (1 - smooth(s.treeLine - 60, s.treeLine + 40, y + nn * 40)) * (1 - smooth(0.4, 0.7, slope));
      const snowPatch = smooth(0.2, 0.5, N.fbm2(x * s.freq * 7 + 3, z * s.freq * 7, 3)) * 0.55 * (1 - smooth(0.25, 0.5, slope));
      // albedo
      const forestShade = 0.7 + 0.5 * fine;
      const forest = [s.forest[0] * forestShade, s.forest[1] * forestShade, s.forest[2] * forestShade];
      let a: number[] = [rock[0] * (0.8 + 0.4 * fine), rock[1] * (0.8 + 0.4 * fine), rock[2] * (0.8 + 0.4 * fine)];
      a = a.map((v, c) => v + (forest[c] - v) * forestAmt);
      const sn = [0.86 + 0.04 * fine, 0.89 + 0.04 * fine, 0.97];
      const snowMix = Math.max(snowAmt, snowPatch * (1 - forestAmt * 0.5));
      a = a.map((v, c) => v + (sn[c] - v) * snowMix);
      // lighting (baked)
      let lit = Math.max(tmp.dot(BAKE_SUN), 0);
      // cast shadow by marching the heightfield toward the sun
      if (lit > 0) {
        let sh = 1;
        for (let q = 1; q <= 22; q++) {
          const d = q * q * 2.2 * (s.zNear - s.zFar) / 1600 + q * 6;
          const hh = sample(x + BAKE_SUN.x * d, z + BAKE_SUN.z * d);
          if (hh > y + BAKE_SUN.y * d + 1) { sh = 0.0; break; }
        }
        lit *= sh;
      }
      const az = Math.atan2(x, -z) - sunAz;
      const near = Math.exp(-az * az * 3.2);
      const warm = new THREE.Color(1.0, 0.33 + 0.28 * near, 0.28 + 0.0 * near).multiplyScalar(1.9 + near * 0.9);
      const hazeUp = Math.max(tmp.y, 0) * 0.35;
      const c0 = a[0] * (ambient.r * (0.8 + hazeUp) + warm.r * lit);
      const c1 = a[1] * (ambient.g * (0.8 + hazeUp) + warm.g * lit);
      const c2 = a[2] * (ambient.b * (0.8 + hazeUp) + warm.b * lit * 0.85);
      col[k * 3] = c0; col[k * 3 + 1] = c1; col[k * 3 + 2] = c2;

      if (s.trees && forestAmt > 0.55 && snowMix < 0.6 && rr() < 0.12 * forestAmt) treeSpots.push(x + (rr() - 0.5) * dx, y, z + (rr() - 0.5) * dz);
    }
  }

  const idx: number[] = [];
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const a = j * W + i, b = a + 1, c = a + W, d = c + 1;
    idx.push(a, b, c, b, d, c);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  const mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ vertexColors: true }));
  mesh.frustumCulled = false;

  const group = new THREE.Group();
  group.add(mesh);

  // instanced distant pines
  if (s.trees) {
    const geo = miniPine();
    const count = Math.min(treeSpots.length / 3, s.trees);
    const mat = new THREE.MeshBasicMaterial({ vertexColors: true });
    const im = new THREE.InstancedMesh(geo, mat, count);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), p = new THREE.Vector3();
    const c = new THREE.Color();
    const pick = Array.from({ length: treeSpots.length / 3 }, (_, i) => i);
    for (let i = pick.length - 1; i > 0; i--) { const j = Math.floor(rr() * (i + 1)); [pick[i], pick[j]] = [pick[j], pick[i]]; }
    for (let n = 0; n < count; n++) {
      const t = pick[n];
      const x = treeSpots[t * 3], y = treeSpots[t * 3 + 1], z = treeSpots[t * 3 + 2];
      const h = s.treeScale * (0.65 + rr() * 0.8);
      sc.set(h * 0.38, h, h * 0.38);
      p.set(x, y - 0.2, z);
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rr() * 6.28);
      m4.compose(p, q, sc);
      im.setMatrixAt(n, m4);
      // tint — same baked lighting as terrain: darker, bluer; sun-facing a bit warmer
      const warmT = Math.exp(-Math.pow(Math.atan2(x, -z) - sunAz, 2) * 3);
      const v = 0.45 + rr() * 0.55;
      c.setRGB((0.6 + warmT * 0.4) * v, (0.75 + warmT * 0.1) * v, 1.0 * v);
      im.setColorAt(n, c);
    }
    im.instanceMatrix.needsUpdate = true;
    im.frustumCulled = false;
    group.add(im);
  }
  return { group, sample };
}

/** 5-tier jagged conifer foliage for distant mountain forests (with irregular silhouettes & frosted caps). Pivot at base. */
export function buildForestNeedleTexture() {
  const { c, ctx } = makeCanvas(128, 128);
  ctx.clearRect(0, 0, 128, 128);
  // Woody central stem
  ctx.strokeStyle = '#18241d';
  ctx.lineWidth = 4;
  ctx.beginPath(); ctx.moveTo(64, 126); ctx.lineTo(64, 12); ctx.stroke();
  const r = rng(404);
  for (let i = 0; i < 190; i++) {
    const t = i / 190;
    const y = 122 - t * 108;
    const spread = (1 - t * 0.72) * 54;
    const side = i % 2 === 0 ? 1 : -1;
    const len = spread * (0.45 + r() * 0.55);
    const tipY = y - 10 - r() * 14;
    const tipX = 64 + side * len;
    const shade = 18 + Math.floor(t * 28 + r() * 20);
    ctx.strokeStyle = `rgba(${shade}, ${shade + 26 + Math.floor(r() * 18)}, ${shade + 14}, ${0.86 + r() * 0.14})`;
    ctx.lineWidth = 2.0 + (1 - t) * 1.4;
    ctx.beginPath(); ctx.moveTo(64, y); ctx.lineTo(tipX, tipY); ctx.stroke();
    // Fine frost/snow tip crystals
    if (r() > 0.62) {
      ctx.strokeStyle = `rgba(225, 234, 250, ${0.42 + r() * 0.35})`;
      ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.moveTo(tipX - side * len * 0.32, (y + tipY) * 0.52); ctx.lineTo(tipX, tipY); ctx.stroke();
    }
  }
  const tex = canvasTex(c, true, false);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

function miniPine() {
  const parts: THREE.BufferGeometry[] = [];
  const N = new Noise(99);
  const tiers = 5;
  for (let i = 0; i < tiers; i++) {
    const t = i / tiers;
    const r = 1.08 * (1 - t * 0.72);
    const hh = 0.36;
    const y0 = 0.10 + t * 0.78;
    const body = new THREE.ConeGeometry(r, hh, 11, 2, true).toNonIndexed();
    const bp = body.attributes.position;
    for (let v = 0; v < bp.count; v++) {
      const vx = bp.getX(v), vy = bp.getY(v), vz = bp.getZ(v);
      const a = Math.atan2(vz, vx);
      const jag = 1 + 0.24 * Math.sin(a * 7 + i * 1.7) + 0.18 * N.n3(vx * 5, vy * 5, vz * 5);
      bp.setXYZ(v, vx * jag, vy - 0.03 * (1 - t) * Math.abs(Math.sin(a * 5)), vz * jag);
    }
    body.translate(0, y0 + hh / 2, 0);
    body.computeVertexNormals();
    paint(body, [0.022, 0.062, 0.052], [0.042, 0.105, 0.088]);
    parts.push(body);
    // Frosted branch tips
    const snow = new THREE.ConeGeometry(r * 0.56, hh * 0.36, 9, 1, true).toNonIndexed();
    snow.translate(0, y0 + hh * 0.80, 0);
    paint(snow, [0.42, 0.48, 0.70], [0.85, 0.90, 0.99]);
    parts.push(snow);
  }
  const g = mergeGeometries(parts)!;
  g.deleteAttribute('uv');
  return g;
}
function paint(g: THREE.BufferGeometry, bottom: number[], top: number[]) {
  const p = g.attributes.position;
  g.computeBoundingBox();
  const b = g.boundingBox!;
  const arr = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const t = (p.getY(i) - b.min.y) / (b.max.y - b.min.y);
    for (let c = 0; c < 3; c++) arr[i * 3 + c] = bottom[c] + (top[c] - bottom[c]) * t;
  }
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
}

/* ------------------------------------------------------------------ */
/* Near, highly detailed snowy pines                                   */
/* ------------------------------------------------------------------ */
export function buildPineGeometries(seed: number) {
  const N = new Noise(seed);
  const r = rng(seed);
  const fol: THREE.BufferGeometry[] = [];
  const snow: THREE.BufferGeometry[] = [];
  const tiers = 22;
  const jag = (g: THREE.BufferGeometry, amt: number, sd: number) => {
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      const n = N.n3(x * 5 + sd, y * 5, z * 5);
      p.setXYZ(i, x * (1 + n * amt), y + n * amt * 0.25, z * (1 + n * amt));
    }
  };
  for (let i = 0; i < tiers; i++) {
    const t = i / (tiers - 1);
    const rad = 0.64 * Math.pow(1 - t * 0.88, 0.92) + 0.045;
    const hh = 0.17 - t * 0.045;
    const y0 = 0.09 + t * 0.86;
    const seg = 22;
    const scallop = (g: THREE.BufferGeometry, lowY: number, amt: number) => {
      const p = g.attributes.position;
      for (let v = 0; v < p.count; v++) {
        if (p.getY(v) < lowY) {
          const a = Math.atan2(p.getZ(v), p.getX(v));
          const k = 1 + amt * Math.sin(a * 11 + i * 1.6) + amt * 0.5 * Math.sin(a * 5 + i * 0.9);
          p.setX(v, p.getX(v) * k); p.setZ(v, p.getZ(v) * k);
          p.setY(v, p.getY(v) - 0.032 * (1 - t * 0.6) * (0.5 + 0.5 * Math.sin(a * 11 + i * 1.6)));
        }
      }
    };
    const cone = new THREE.ConeGeometry(rad, hh, seg, 2, true);
    scallop(cone, 0, 0.26);
    jag(cone, 0.08, i * 7);
    const f = cone.toNonIndexed();
    f.rotateY(r() * 6);
    f.translate(0, y0 + hh / 2, 0);
    paintPine(f, [0.015, 0.052, 0.044], [0.038, 0.115, 0.088]);
    fol.push(f);

    // Organic drooping 3D bough fingers (true volumetric evergreen twigs — ZERO giant flat plane triangles!)
    const nBoughs = 4 + Math.floor((1 - t) * 4);
    for (let b = 0; b < nBoughs; b++) {
      const ang = (b / nBoughs) * Math.PI * 2 + i * 0.85 + r() * 0.35;
      const bLen = rad * (0.42 + r() * 0.22);
      const bough = new THREE.ConeGeometry(bLen * 0.34, bLen, 6, 1, false).toNonIndexed();
      bough.rotateZ(Math.PI * 0.62);
      bough.rotateY(ang);
      bough.translate(Math.cos(ang) * rad * 0.66, y0 + hh * 0.28, -Math.sin(ang) * rad * 0.66);
      paintPine(bough, [0.018, 0.062, 0.050], [0.048, 0.132, 0.095]);
      fol.push(bough);
    }

    // Thick natural alpine snow resting cleanly across upper evergreen boughs
    const q = 0.68;
    const sc = new THREE.ConeGeometry(rad * q * 1.06, hh * q, seg, 1, true);
    scallop(sc, 0, 0.18);
    jag(sc, 0.09, i * 13 + 3);
    const sf = sc.toNonIndexed();
    sf.rotateY(r() * 6);
    sf.translate(0, y0 + hh - (hh * q) / 2 + 0.005, 0);
    paintPine(sf, [0.72, 0.78, 0.94], [0.98, 0.99, 1.0]);
    snow.push(sf);

    const nClump = 2 + Math.floor((1 - t) * 4);
    for (let c = 0; c < nClump; c++) {
      const a = r() * Math.PI * 2, rd = rad * (0.55 + r() * 0.35);
      const cl = new THREE.IcosahedronGeometry(0.008 + r() * 0.01, 1);
      cl.scale(1.5, 0.6, 1.5);
      cl.translate(Math.cos(a) * rd, y0 + hh * (0.55 - rd / rad * 0.5) , Math.sin(a) * rd);
      paintPine(cl, [0.85, 0.88, 1.0], [1, 1, 1]);
      snow.push(cl);
    }
  }
  // crown
  const crown = new THREE.ConeGeometry(0.05, 0.2, 8).toNonIndexed();
  crown.translate(0, 1.0, 0);
  paintPine(crown, [0.02, 0.07, 0.07], [0.05, 0.12, 0.1]);
  fol.push(crown);
  const cs = new THREE.ConeGeometry(0.03, 0.1, 8).toNonIndexed();
  cs.translate(0, 1.07, 0);
  paintPine(cs, [0.8, 0.85, 1], [1, 1, 1]);
  snow.push(cs);

  const trunk = new THREE.CylinderGeometry(0.018, 0.045, 1.0, 10, 4);
  trunk.translate(0, 0.5, 0);
  const tp = trunk.attributes.position;
  for (let v = 0; v < tp.count; v++) {
    const n = N.n3(tp.getX(v) * 30, tp.getY(v) * 6, tp.getZ(v) * 30);
    const sc = 1 + n * 0.12;
    tp.setX(v, tp.getX(v) * sc); tp.setZ(v, tp.getZ(v) * sc);
  }
  trunk.computeVertexNormals();
  return {
    foliage: mergeGeometries(fol.map(norm))!,
    snow: mergeGeometries(snow.map(norm))!,
    trunk,
  };
}
function norm(g: THREE.BufferGeometry) {
  const x = g.index ? g.toNonIndexed() : g;
  x.computeVertexNormals();
  if (!x.attributes.uv) {
    const p = x.attributes.position;
    const uv = new Float32Array(p.count * 2);
    for (let i = 0; i < p.count; i++) { uv[i * 2] = p.getX(i) * 3 + p.getZ(i) * 3; uv[i * 2 + 1] = p.getY(i) * 3; }
    x.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  }
  return x;
}
function paintPine(g: THREE.BufferGeometry, bottom: number[], top: number[]) {
  g.computeBoundingBox();
  const b = g.boundingBox!;
  const p = g.attributes.position;
  const arr = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const t = (p.getY(i) - b.min.y) / Math.max(1e-4, b.max.y - b.min.y);
    for (let c = 0; c < 3; c++) arr[i * 3 + c] = bottom[c] + (top[c] - bottom[c]) * t;
  }
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
}

/** valley mist: soft horizontal bands */
export function mistTexture() {
  const { c, ctx } = makeCanvas(1024, 256);
  const N = new Noise(21);
  const img = ctx.createImageData(1024, 256);
  for (let y = 0; y < 256; y++) for (let x = 0; x < 1024; x++) {
    const n = 0.5 + 0.5 * N.fbm2(x / 160, y / 70, 5);
    const vy = Math.pow(Math.sin((y / 256) * Math.PI), 1.5);
    const vx = Math.pow(Math.sin((x / 1024) * Math.PI), 0.7);
    const a = clamp((n - 0.35) * 2.2) * vy * vx;
    const k = (y * 1024 + x) * 4;
    img.data[k] = 255; img.data[k + 1] = 235 - (1 - n) * 40; img.data[k + 2] = 245;
    img.data[k + 3] = a * 255;
  }
  ctx.putImageData(img, 0, 0);
  return canvasTex(c);
}
