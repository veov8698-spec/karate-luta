import * as THREE from 'three';

import snowDiff from '../../assets/tex/snow_diff.jpg';
import snowNor from '../../assets/tex/snow_nor.jpg';
import snowRough from '../../assets/tex/snow_rough.jpg';
import rockDiff from '../../assets/tex/rock_diff.jpg';
import rockNor from '../../assets/tex/rock_nor.jpg';
import rockRough from '../../assets/tex/rock_rough.jpg';
import asphaltDiff from '../../assets/tex/asphalt_diff.jpg';
import asphaltNor from '../../assets/tex/asphalt_nor.jpg';
import asphaltRough from '../../assets/tex/asphalt_rough.jpg';
import paveDiff from '../../assets/tex/pave_diff.jpg';
import paveNor from '../../assets/tex/pave_nor.jpg';
import paveRough from '../../assets/tex/pave_rough.jpg';
import wallDiff from '../../assets/tex/wall_diff.jpg';
import wallNor from '../../assets/tex/wall_nor.jpg';
import wallRough from '../../assets/tex/wall_rough.jpg';
import barkDiff from '../../assets/tex/bark_diff.jpg';

/* ------------------------------------------------------------------ */
/* Random + noise                                                      */
/* ------------------------------------------------------------------ */
export function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class Noise {
  private p = new Uint8Array(512);
  constructor(seed = 1) {
    const r = rng(seed);
    const a = Array.from({ length: 256 }, (_, i) => i);
    for (let i = 255; i > 0; i--) {
      const j = Math.floor(r() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    for (let i = 0; i < 512; i++) this.p[i] = a[i & 255];
  }
  private fade(t: number) {
    return t * t * t * (t * (t * 6 - 15) + 10);
  }
  private grad2(h: number, x: number, y: number) {
    switch (h & 7) {
      case 0: return x + y;
      case 1: return -x + y;
      case 2: return x - y;
      case 3: return -x - y;
      case 4: return x;
      case 5: return -x;
      case 6: return y;
      default: return -y;
    }
  }
  n2(x: number, y: number) {
    const p = this.p;
    const X = Math.floor(x) & 255, Y = Math.floor(y) & 255;
    x -= Math.floor(x); y -= Math.floor(y);
    const u = this.fade(x), v = this.fade(y);
    const A = p[X] + Y, B = p[X + 1] + Y;
    const l = (a: number, b: number, t: number) => a + t * (b - a);
    return l(
      l(this.grad2(p[A], x, y), this.grad2(p[B], x - 1, y), u),
      l(this.grad2(p[A + 1], x, y - 1), this.grad2(p[B + 1], x - 1, y - 1), u),
      v
    ) * 0.9;
  }
  private grad3(h: number, x: number, y: number, z: number) {
    h &= 15;
    const u = h < 8 ? x : y;
    const v = h < 4 ? y : h === 12 || h === 14 ? x : z;
    return ((h & 1) === 0 ? u : -u) + ((h & 2) === 0 ? v : -v);
  }
  n3(x: number, y: number, z: number) {
    const p = this.p;
    const X = Math.floor(x) & 255, Y = Math.floor(y) & 255, Z = Math.floor(z) & 255;
    x -= Math.floor(x); y -= Math.floor(y); z -= Math.floor(z);
    const u = this.fade(x), v = this.fade(y), w = this.fade(z);
    const A = p[X] + Y, AA = p[A] + Z, AB = p[A + 1] + Z;
    const B = p[X + 1] + Y, BA = p[B] + Z, BB = p[B + 1] + Z;
    const l = (a: number, b: number, t: number) => a + t * (b - a);
    return l(
      l(
        l(this.grad3(p[AA], x, y, z), this.grad3(p[BA], x - 1, y, z), u),
        l(this.grad3(p[AB], x, y - 1, z), this.grad3(p[BB], x - 1, y - 1, z), u), v),
      l(
        l(this.grad3(p[AA + 1], x, y, z - 1), this.grad3(p[BA + 1], x - 1, y, z - 1), u),
        l(this.grad3(p[AB + 1], x, y - 1, z - 1), this.grad3(p[BB + 1], x - 1, y - 1, z - 1), u), v),
      w
    );
  }
  fbm2(x: number, y: number, oct = 5, lac = 2, gain = 0.5) {
    let a = 1, f = 1, s = 0, n = 0;
    for (let i = 0; i < oct; i++) { s += a * this.n2(x * f, y * f); n += a; a *= gain; f *= lac; }
    return s / n;
  }
  ridged2(x: number, y: number, oct = 6, lac = 2.05, gain = 0.5) {
    let a = 1, f = 1, s = 0, n = 0, w = 1;
    for (let i = 0; i < oct; i++) {
      let v = 1 - Math.abs(this.n2(x * f, y * f));
      v *= v; v *= w; w = Math.min(1, Math.max(0, v * 1.6));
      s += v * a; n += a; a *= gain; f *= lac;
    }
    return s / n;
  }
  fbm3(x: number, y: number, z: number, oct = 4, lac = 2, gain = 0.5) {
    let a = 1, f = 1, s = 0, n = 0;
    for (let i = 0; i < oct; i++) { s += a * this.n3(x * f, y * f, z * f); n += a; a *= gain; f *= lac; }
    return s / n;
  }
}

export const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
export const smooth = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/* ------------------------------------------------------------------ */
/* PBR textures (Poly Haven, CC0 — mesma classe de materiais Poliigon) */
/* ------------------------------------------------------------------ */
const SOURCES: Record<string, { d: string; n?: string; r?: string }> = {
  snow: { d: snowDiff, n: snowNor, r: snowRough },
  rock: { d: rockDiff, n: rockNor, r: rockRough },
  asphalt: { d: asphaltDiff, n: asphaltNor, r: asphaltRough },
  pave: { d: paveDiff, n: paveNor, r: paveRough },
  wall: { d: wallDiff, n: wallNor, r: wallRough },
  bark: { d: barkDiff },
};

const loader = new THREE.TextureLoader();
const cache = new Map<string, THREE.Texture>();

function loadTex(url: string, srgb: boolean, rx: number, ry: number) {
  const key = `${url.length}:${url.slice(-40)}:${srgb}:${rx}:${ry}`;
  let t = cache.get(key);
  if (!t) {
    t = loader.load(url);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 8;
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.repeat.set(rx, ry);
    cache.set(key, t);
  }
  return t;
}

export interface PBRMaps {
  map: THREE.Texture;
  normalMap?: THREE.Texture;
  roughnessMap?: THREE.Texture;
}
export function pbr(name: keyof typeof SOURCES, rx = 1, ry = rx): PBRMaps {
  const s = SOURCES[name];
  return {
    map: loadTex(s.d, true, rx, ry),
    normalMap: s.n ? loadTex(s.n, false, rx, ry) : undefined,
    roughnessMap: s.r ? loadTex(s.r, false, rx, ry) : undefined,
  };
}
export function rawImageUrl(name: keyof typeof SOURCES) {
  return SOURCES[name].d;
}

/* ------------------------------------------------------------------ */
/* Canvas helpers                                                      */
/* ------------------------------------------------------------------ */
export function makeCanvas(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return { c, ctx: c.getContext('2d')! };
}
export function canvasTex(c: HTMLCanvasElement, srgb = true, repeat = false) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = 8;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}
export function softSprite(color = '255,255,255', size = 128) {
  const { c, ctx } = makeCanvas(size, size);
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, `rgba(${color},1)`);
  g.addColorStop(0.25, `rgba(${color},0.45)`);
  g.addColorStop(0.6, `rgba(${color},0.1)`);
  g.addColorStop(1, `rgba(${color},0)`);
  ctx.fillStyle = g; ctx.fillRect(0, 0, size, size);
  return canvasTex(c);
}

export const JP_FONT = '"Yu Gothic UI","Yu Gothic","Hiragino Kaku Gothic ProN","Hiragino Sans","Meiryo","Noto Sans CJK JP","Noto Sans JP","MS Gothic","Apple SD Gothic Neo",sans-serif';

export function disposeTree(o: THREE.Object3D) {
  o.traverse((m) => {
    const mesh = m as THREE.Mesh;
    if (mesh.geometry) mesh.geometry.dispose();
    const mat = mesh.material as THREE.Material | THREE.Material[] | undefined;
    if (mat) (Array.isArray(mat) ? mat : [mat]).forEach((x) => x.dispose());
  });
}
