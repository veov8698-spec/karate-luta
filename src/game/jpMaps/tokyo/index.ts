import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import type { SceneModule } from '../types';
import { JP_FONT, canvasTex, makeCanvas, pbr, rng, softSprite } from '../util';
import {
  DECAL, TILE_H, TILE_W, createScreen, createSignAtlas, makeFacade, roadDecal, shelfTexture, vendingTexture, wetMask,
  type SignCell,
} from './textures';

/* ------------------------------------------------------------------ */
/* Static-geometry batcher: everything repeated is merged per material  */
/* ------------------------------------------------------------------ */
class Batch {
  mats = new Map<string, THREE.Material>();
  geos = new Map<string, THREE.BufferGeometry[]>();
  reg(k: string, m: THREE.Material) { this.mats.set(k, m); this.geos.set(k, []); return m; }
  add(k: string, g: THREE.BufferGeometry, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
    const geo = g.clone();
    geo.applyMatrix4(new THREE.Matrix4().compose(
      new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz)));
    for (const n of Object.keys(geo.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(n)) geo.deleteAttribute(n);
    this.geos.get(k)!.push(geo);
  }
  flush(scene: THREE.Scene, cast: string[] = []) {
    for (const [k, list] of this.geos) {
      if (!list.length) continue;
      const m = new THREE.Mesh(mergeGeometries(list)!, this.mats.get(k)!);
      m.castShadow = cast.includes(k); m.receiveShadow = true; m.frustumCulled = false;
      scene.add(m);
      list.forEach((g) => g.dispose());
    }
  }
}

const plane = (w: number, h: number) => new THREE.PlaneGeometry(w, h);
const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
const cyl = (r1: number, r2: number, h: number, s = 10) => new THREE.CylinderGeometry(r1, r2, h, s);
function cellPlane(w: number, h: number, c: SignCell, glow?: THREE.Color) {
  const g = new THREE.PlaneGeometry(w, h);
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, c.u0 + (c.u1 - c.u0) * uv.getX(i), c.v0 + (c.v1 - c.v0) * uv.getY(i));
  if (glow) {
    const a = new Float32Array(g.attributes.position.count * 3);
    for (let i = 0; i < a.length; i += 3) { a[i] = glow.r; a[i + 1] = glow.g; a[i + 2] = glow.b; }
    g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  }
  return g;
}
function glowQuad(w: number, h: number, col: THREE.Color, k = 1) {
  const g = new THREE.PlaneGeometry(w, h);
  const a = new Float32Array(g.attributes.position.count * 3);
  for (let i = 0; i < a.length; i += 3) { a[i] = col.r * k; a[i + 1] = col.g * k; a[i + 2] = col.b * k; }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return g;
}

interface KindCfg { shelf: 'konbini' | 'drug' | 'warm' | 'electro'; wall: number; awn: number; band: string; pool: number; tube: number }
const KINDS: Record<string, KindCfg> = {
  konbini: { shelf: 'konbini', wall: 0xdfe8ff, awn: 0x138a45, band: 'konbini', pool: 0x66ffcc, tube: 0xeaf4ff },
  drug: { shelf: 'drug', wall: 0xffefa0, awn: 0xffd000, band: 'drug', pool: 0xffe040, tube: 0xfffbe0 },
  izakaya: { shelf: 'warm', wall: 0x8a4a24, awn: 0x7a1010, band: 'izakaya', pool: 0xff9a40, tube: 0xffd9a0 },
  electro: { shelf: 'electro', wall: 0xdce6ff, awn: 0x2a62ff, band: 'electro', pool: 0x4a8cff, tube: 0xf0f6ff },
  ramen: { shelf: 'warm', wall: 0x9a5a2c, awn: 0xd01818, band: 'ramen', pool: 0xff6a30, tube: 0xffe2b0 },
  karaoke: { shelf: 'electro', wall: 0x4a2a7a, awn: 0x1747ff, band: 'karaoke', pool: 0x6a7aff, tube: 0xc8b0ff },
  hotel: { shelf: 'warm', wall: 0xb89a6a, awn: 0x1b1f2b, band: 'hotel', pool: 0xffc890, tube: 0xffe8c0 },
  game: { shelf: 'electro', wall: 0x5a3a9a, awn: 0xd6101c, band: 'game', pool: 0xff3a8a, tube: 0xffd0f0 },
};
const LEFT_KINDS = ['konbini', 'game', 'ramen', 'izakaya', 'karaoke', 'electro', 'konbini', 'hotel', 'ramen', 'izakaya', 'drug', 'karaoke', 'electro', 'game', 'izakaya', 'hotel', 'konbini', 'ramen'];
const RIGHT_KINDS = ['drug', 'electro', 'izakaya', 'konbini', 'ramen', 'karaoke', 'drug', 'game', 'hotel', 'izakaya', 'konbini', 'electro', 'ramen', 'game', 'karaoke', 'drug', 'izakaya', 'hotel'];

export function buildTokyoScene(renderer: THREE.WebGLRenderer): SceneModule {
  const scene = new THREE.Scene();
  const R = rng(2025);
  scene.fog = new THREE.FogExp2(0x14102e, 0.0034);

  /* night sky backdrop */
  {
    const { c, ctx } = makeCanvas(32, 512);
    const g = ctx.createLinearGradient(0, 0, 0, 512);
    g.addColorStop(0, '#02030a'); g.addColorStop(0.45, '#070a1e'); g.addColorStop(0.75, '#160f31'); g.addColorStop(1, '#2d1538');
    ctx.fillStyle = g; ctx.fillRect(0, 0, 32, 512);
    scene.background = canvasTex(c);
  }

  const camera = new THREE.PerspectiveCamera(56, 16 / 9, 0.1, 800);
  const camBase = new THREE.Vector3(0, 1.7, 8.6);
  const camTarget = new THREE.Vector3(0, 4.6, -60);
  camera.position.copy(camBase);
  camera.lookAt(camTarget);

  /* environment (coloured neon reflections for glass/metal) */
  {
    const env = new THREE.Scene();
    const sph = new THREE.Mesh(new THREE.SphereGeometry(20, 16, 8), new THREE.MeshBasicMaterial({ color: 0x0a0c20, side: THREE.BackSide }));
    env.add(sph);
    const panel = (col: number, x: number, y: number, z: number, w: number, h: number) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(col).multiplyScalar(2.2), side: THREE.DoubleSide }));
      m.position.set(x, y, z); m.lookAt(0, 0, 0); env.add(m);
    };
    panel(0xff2d95, -14, 4, -4, 8, 12); panel(0x2fb8ff, 14, 5, -8, 8, 12); panel(0xffa040, 0, 2, 14, 12, 5);
    panel(0x4040ff, 0, 8, -16, 14, 8); panel(0xff3030, -8, 3, 12, 4, 6);
    const pm = new THREE.PMREMGenerator(renderer);
    scene.environment = pm.fromScene(env, 0.02).texture;
    scene.environmentIntensity = 0.55;
    pm.dispose();
  }

  /* ----------------- base lights (preserved neon street wash; fighters use view.ts shadow keyLight) ----------------- */
  scene.add(new THREE.HemisphereLight(0x2c3f8a, 0x120a1c, 0.42));
  const moon = new THREE.DirectionalLight(0x7f95ff, 0.48);
  moon.position.set(-9, 28, 22);
  moon.target.position.set(0, 0, 0);
  moon.castShadow = false;
  scene.add(moon, moon.target);

  const lights: { l: THREE.PointLight; base: number; ph: number }[] = [];
  const pl = (col: number, I: number, x: number, y: number, z: number, dist: number) => {
    const l = new THREE.PointLight(col, I, dist, 2); l.position.set(x, y, z); scene.add(l);
    lights.push({ l, base: I, ph: R() * 6 }); return l;
  };
  // character key / rim lights
  pl(0xffb27a, 26, -2.2, 3.3, 7.0, 14);
  pl(0x39c8ff, 40, 4.5, 3.2, -4.5, 16);
  pl(0xff3ca0, 40, -5.2, 3.2, -4.0, 16);
  // street colour wash
  pl(0x2f6bff, 220, -9, 7, 0, 26); pl(0xff2d8a, 260, -9, 11, -9, 28); pl(0xffa238, 150, 9, 5, 2, 22);
  pl(0xff6a2a, 230, 9, 8, -10, 26); pl(0x38d8ff, 260, -9, 6, -24, 30); pl(0xff3050, 220, 9, 9, -30, 30);
  pl(0x6a4aff, 260, 0, 12, -48, 40); pl(0xffb050, 220, -9, 5, -62, 34); pl(0x2fa8ff, 260, 9, 8, -78, 36);
  pl(0xff4aa0, 300, 0, 10, -110, 50);

  /* ----------------- Nano Banana rough weathered asphalt + realistic reflective puddles ----------------- */
  const ROAD_W = 20.4, LEN = 280, Z_MID = 14 - LEN / 2;
  const asph = pbr('asphalt', 7, LEN / 2.8);
  const road = new THREE.Mesh(
    new THREE.PlaneGeometry(ROAD_W, LEN),
    new THREE.MeshStandardMaterial({
      ...asph,
      color: 0x747884,
      roughness: 0.94,
      metalness: 0.04,
      normalScale: new THREE.Vector2(1.95, 1.95),
      envMapIntensity: 0.72,
    })
  );
  road.rotation.x = -Math.PI / 2; road.position.set(0, 0, Z_MID); road.receiveShadow = true; scene.add(road);

  const decal = new THREE.Mesh(
    new THREE.PlaneGeometry(DECAL.x1 - DECAL.x0, DECAL.z0 - DECAL.z1),
    new THREE.MeshStandardMaterial({ map: roadDecal(), transparent: true, roughness: 0.65, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 })
  );
  decal.rotation.x = -Math.PI / 2; decal.position.set(0, 0.004, (DECAL.z0 + DECAL.z1) / 2); decal.receiveShadow = true; scene.add(decal);

  // Realistic organic rainwater puddles reflecting the ENTIRE neon Tokyo street, sky & fighters behind!
  let puddleMat: THREE.ShaderMaterial | null = null;
  {
    const shader = {
      name: 'WetRoadPuddles',
      uniforms: {
        color: { value: null },
        tDiffuse: { value: null },
        textureMatrix: { value: null },
        tMask: { value: null },
        tNorm: { value: null },
        uTime: { value: 0 },
      },
      vertexShader: /* glsl */ `
        uniform mat4 textureMatrix; varying vec4 vUv; varying vec3 vW;
        void main(){ vUv = textureMatrix * vec4(position,1.0); vW = (modelMatrix*vec4(position,1.0)).xyz; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D tDiffuse; uniform sampler2D tMask; uniform sampler2D tNorm; uniform float uTime;
        varying vec4 vUv; varying vec3 vW;
        float puddleShape(vec2 p, vec2 c, vec2 r){ vec2 d = (p - c) / r; return 1.0 - smoothstep(0.55, 1.05, length(d)); }
        float rainRing(vec2 w, vec2 c, float t, float ph) {
          float cycle = fract(t * 0.85 + ph);
          float d = length(w - c);
          float r = cycle * 0.72;
          return sin((d - r) * 34.0) * exp(-abs(d - r) * 14.0) * (1.0 - cycle) * smoothstep(0.0, 0.08, cycle);
        }
        void main(){
          vec2 w = vW.xz;
          vec3 n = texture2D(tNorm, w * 0.42).rgb * 2.0 - 1.0;
          float nMask = texture2D(tMask, w * 0.06 + vec2(0.27, 0.14)).r;
          // Hero organic rainwater puddles placed cleanly across the Shinjuku combat lane & midground!
          float p1 = puddleShape(w, vec2(-2.2, -1.6), vec2(2.6, 1.45));
          float p2 = puddleShape(w, vec2(2.1, -2.8), vec2(3.1, 1.75));
          float p3 = puddleShape(w, vec2(0.1, 0.85), vec2(2.9, 1.15));
          float p4 = puddleShape(w, vec2(-0.6, -9.5), vec2(5.2, 3.6));
          float p5 = puddleShape(w, vec2(3.4, -18.0), vec2(4.4, 3.2));
          float heroPool = clamp(max(max(max(p1, p2), p3), max(p4, p5)) * (0.65 + nMask * 0.65), 0.0, 1.0);
          float puddleEdge = smoothstep(0.26, 0.50, heroPool);
          float wetAsph = smoothstep(0.32, 0.68, nMask) * 0.34;
          float wet = clamp(max(wetAsph, puddleEdge), 0.0, 1.0);
          // Dynamic multi-drop rain ripple rings popping live across the reflective puddles!
          float r1 = rainRing(w, vec2(-1.6, -1.4), uTime, 0.0) + rainRing(w, vec2(-2.4, -1.9), uTime, 0.43);
          float r2 = rainRing(w, vec2(1.9, -2.5), uTime, 0.21) + rainRing(w, vec2(0.2, 0.7), uTime, 0.68);
          float r3 = rainRing(w, vec2(0.8, -1.1), uTime, 0.82) + rainRing(w, vec2(-0.8, 0.9), uTime, 0.34);
          vec2 ripple = vec2(r1 + r2 + r3, r1 - r2 + r3 * 0.7) * 0.0052 * puddleEdge;
          vec2 uv = vUv.xy / vUv.w + n.xy * mix(0.024, 0.0032, puddleEdge) + ripple;
          vec3 acc = vec3(0.0); float tot = 0.0;
          float blur = mix(0.0085, 0.0014, puddleEdge);
          for(int i=-4;i<=4;i++){
            float k = 1.0 - abs(float(i))/5.0;
            vec2 o = vec2(float(i) * blur * 0.25, float(i) * blur);
            acc += texture2D(tDiffuse, uv + o).rgb * k; tot += k;
          }
          acc /= tot;
          float dist = length(cameraPosition - vW);
          vec3 V = normalize(cameraPosition - vW);
          float fres = mix(0.18, 0.96, pow(1.0 - clamp(V.y, 0.0, 1.0), 2.1));
          float fade = 1.0 - smoothstep(65.0, 240.0, dist) * 0.55;
          // Crisp mirror intensity inside puddles so Shinjuku neon signs & silhouettes reflect vividly!
          float refGain = mix(0.55, 1.38, puddleEdge);
          vec3 col = acc * fres * wet * refGain * fade;
          gl_FragColor = vec4(col, clamp(wet * 0.92, 0.0, 1.0));
        }`,
    };
    const refl = new Reflector(new THREE.PlaneGeometry(ROAD_W, LEN), { shader, textureWidth: 1024, textureHeight: 768, clipBias: 0.003, multisample: 0 } as never);
    refl.rotation.x = -Math.PI / 2; refl.position.set(0, 0.011, Z_MID);
    puddleMat = refl.material as THREE.ShaderMaterial;
    puddleMat.uniforms.tMask.value = wetMask();
    puddleMat.uniforms.tNorm.value = asph.normalMap;
    puddleMat.transparent = true; puddleMat.blending = THREE.AdditiveBlending; puddleMat.depthWrite = false;
    refl.renderOrder = 3;
    scene.add(refl);
  }

  // sidewalks + curb
  const pv = pbr('pave', 2.2, LEN / 2);
  const swMat = new THREE.MeshStandardMaterial({ ...pv, color: 0x6a6c76, roughness: 0.9, normalScale: new THREE.Vector2(1, 1) });
  for (const s of [-1, 1]) {
    const sw = new THREE.Mesh(box(4.4, 0.16, LEN), swMat);
    sw.position.set(s * 12.4, 0.08, Z_MID); sw.receiveShadow = true; scene.add(sw);
    const curb = new THREE.Mesh(box(0.28, 0.2, LEN), new THREE.MeshStandardMaterial({ color: 0x8e9098, roughness: 0.8 }));
    curb.position.set(s * 10.36, 0.1, Z_MID); scene.add(curb);
  }

  /* ----------------- batch materials ----------------- */
  const B = new Batch();
  const atlas = createSignAtlas();
  const Hc = Object.fromEntries(atlas.h.map((c) => [c.name, c])) as Record<string, SignCell>;
  B.reg('signs', new THREE.MeshBasicMaterial({ map: atlas.tex, side: THREE.DoubleSide, color: 0xd9d9d9 }));
  B.reg('glow', new THREE.MeshBasicMaterial({ map: softSprite('255,255,255', 128), vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false }));
  B.reg('dark', new THREE.MeshStandardMaterial({ color: 0x15161b, roughness: 0.55, metalness: 0.6 }));
  B.reg('metal', new THREE.MeshStandardMaterial({ color: 0x3a3d44, roughness: 0.45, metalness: 0.85 }));
  B.reg('chrome', new THREE.MeshStandardMaterial({ color: 0xb9bdc6, roughness: 0.32, metalness: 0.95 }));
  B.reg('glass', new THREE.MeshStandardMaterial({ color: 0x5a7aa8, roughness: 0.05, metalness: 0.3, transparent: true, opacity: 0.12, depthWrite: false, envMapIntensity: 2 }));
  B.reg('lantern', new THREE.MeshBasicMaterial({ color: 0xffb457 }));
  B.reg('tube', new THREE.MeshBasicMaterial({ color: 0xfff1da }));
  B.reg('floor', new THREE.MeshBasicMaterial({ color: 0x8a8480 }));
  B.reg('ceil', new THREE.MeshBasicMaterial({ color: 0x3a3836 }));
  B.reg('leaf', new THREE.MeshStandardMaterial({ color: 0x2f6a38, roughness: 0.9, flatShading: true, emissive: 0x0d2414 }));
  B.reg('bark', new THREE.MeshStandardMaterial({ color: 0x2a211b, roughness: 1 }));
  B.reg('rubber', new THREE.MeshStandardMaterial({ color: 0x0f0f11, roughness: 0.9 }));
  B.reg('coneO', new THREE.MeshStandardMaterial({ color: 0xff5a14, roughness: 0.5, emissive: 0x401400 }));
  B.reg('coneW', new THREE.MeshStandardMaterial({ color: 0xf1f1f1, roughness: 0.5, emissive: 0x303030 }));
  B.reg('concrete', new THREE.MeshStandardMaterial({ ...pbr('wall', 1, 1), color: 0x777a82, roughness: 0.95 }));
  B.reg('tactile', new THREE.MeshStandardMaterial({ color: 0xc9a31a, roughness: 0.6, emissive: 0x1c1500 }));
  B.reg('rLight', new THREE.MeshBasicMaterial({ color: 0xff2a2a }));
  B.reg('gLight', new THREE.MeshBasicMaterial({ color: 0x3affb0 }));
  B.reg('yLight', new THREE.MeshBasicMaterial({ color: 0x4a3a10 }));
  B.reg('carBody', new THREE.MeshStandardMaterial({ color: 0x0b0c10, roughness: 0.2, metalness: 0.8, envMapIntensity: 2 }));
  B.reg('carSil', new THREE.MeshStandardMaterial({ color: 0x9aa0ac, roughness: 0.25, metalness: 0.85, envMapIntensity: 2 }));
  B.reg('tail', new THREE.MeshBasicMaterial({ color: 0xff1a1a }));
  B.reg('head', new THREE.MeshBasicMaterial({ color: 0xfff0c8 }));
  const vend = [vendingTexture(1), vendingTexture(2), vendingTexture(3)];
  vend.forEach((t, i) => B.reg('vend' + i, new THREE.MeshBasicMaterial({ map: t, color: 0xdddddd })));
  B.reg('vendBody', new THREE.MeshStandardMaterial({ color: 0xe8ecf4, roughness: 0.4, metalness: 0.3 }));
  const shelfTex = { konbini: shelfTexture('konbini', 1), drug: shelfTexture('drug', 2), warm: shelfTexture('warm', 3), electro: shelfTexture('electro', 4) };
  (Object.keys(shelfTex) as (keyof typeof shelfTex)[]).forEach((k) => {
    B.reg('back_' + k, new THREE.MeshBasicMaterial({ map: shelfTex[k], color: 0xe0e0e0 }));
    B.reg('shelf_' + k, new THREE.MeshBasicMaterial({ map: shelfTex[k], color: 0xcfcfcf }));
  });
  for (const [k, cfg] of Object.entries(KINDS)) {
    B.reg('wall_' + k, new THREE.MeshBasicMaterial({ color: new THREE.Color(cfg.wall).multiplyScalar(0.8) }));
    B.reg('awn_' + k, new THREE.MeshStandardMaterial({ color: cfg.awn, roughness: 0.7, emissive: new THREE.Color(cfg.awn).multiplyScalar(0.12) }));
  }
  // facade materials (8 architectural styles)
  const wallN = pbr('wall', 6, 6);
  const facadeMats: THREE.MeshStandardMaterial[] = [];
  for (let t = 0; t < 8; t++) {
    const f = makeFacade(t, t + 3);
    facadeMats.push(B.reg('fac' + t, new THREE.MeshStandardMaterial({
      map: f.map, emissiveMap: f.emi, emissive: 0xffffff, emissiveIntensity: 1.25,
      roughnessMap: f.rm, metalnessMap: f.rm, roughness: 1, metalness: 1,
      normalMap: wallN.normalMap, normalScale: new THREE.Vector2(0.5, 0.5), envMapIntensity: 1.2,
    })) as THREE.MeshStandardMaterial);
  }
  const glowCol = (n: number) => new THREE.Color(n);

  /* ----------------- buildings, stores, signs ----------------- */
  const Y0 = 4.6;
  const facadePlane = (w: number, h: number) => {
    const g = new THREE.PlaneGeometry(w, h);
    const uv = g.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * (w / TILE_W), uv.getY(i) * (h / TILE_H));
    return g;
  };
  const addGlowBehind = (x: number, y: number, z: number, w: number, h: number, c: THREE.Color) =>
    B.add('glow', glowQuad(w * 2.6, h * 1.5, c, 0.55), x, y, z - 0.25);

  function addStore(side: number, zNear: number, wz: number, kind: string, deep: boolean) {
    const cfg = KINDS[kind];
    const X = side * 14.5, d = side, zc = zNear - wz / 2, rotFace = -d * Math.PI / 2;
    if (deep) {
      B.add('back_' + cfg.shelf, plane(wz - 0.1, 3.7), X + d * 6, 2.0, zc, 0, rotFace, 0);
      B.add('wall_' + kind, plane(6, 3.7), X + d * 3, 2.0, zNear - wz + 0.04, 0, 0, 0);
      B.add('floor', plane(6, wz), X + d * 3, 0.17, zc, -Math.PI / 2, 0, 0);
      B.add('ceil', plane(6, wz), X + d * 3, 4.15, zc, Math.PI / 2, 0, 0);
      for (let k = 1; k <= 2; k++) B.add('tube', box(5.6, 0.06, 0.2), X + d * 3, 4.08, zNear - (wz * k) / 3);
      const n = Math.max(1, Math.floor(wz / 3));
      for (let i = 0; i < n; i++) B.add('shelf_' + cfg.shelf, box(3.4, 1.85, 0.5), X + d * 3.3, 1.1, zNear - (wz * (i + 0.5)) / n);
      // checkout counter
      B.add('dark', box(1.6, 1.0, 0.6), X + d * 1.3, 0.65, zNear - wz * 0.8);
    }
    B.add('glass', plane(wz, 3.5), X, 1.95, zc, 0, rotFace, 0);
    const posts = Math.max(2, Math.round(wz / 2.4));
    for (let i = 0; i <= posts; i++) B.add('metal', box(0.12, 3.7, 0.12), X - d * 0.03, 2.0, zNear - (wz * i) / posts);
    B.add('metal', box(0.12, 0.12, wz), X - d * 0.03, 3.75, zc);
    B.add('metal', box(0.12, 0.22, wz), X - d * 0.03, 0.26, zc);
    // fascia + sign band + awning
    B.add('awn_' + kind, box(0.3, 0.9, wz), X - d * 0.1, 4.15, zc);
    const bandCell = Hc[cfg.band] ?? Hc['game'];
    const bh = 1.25, bw = Math.min(wz - 0.5, bh * bandCell.ar);
    B.add('signs', cellPlane(bw, bh, bandCell), X - d * 0.28, 4.05, zc, 0, rotFace, 0);
    B.add('dark', box(0.12, bh + 0.1, bw + 0.1), X - d * 0.2, 4.05, zc);
    B.add('awn_' + kind, box(0.9, 0.1, wz - 0.3), X - d * 0.65, 3.62, zc, 0, 0, d * 0.22);
    // light pool on sidewalk / road
    const pc = glowCol(cfg.pool);
    B.add('glow', glowQuad(wz * 1.3, 7.5, pc, 0.55), side * 11.4, 0.2, zc, -Math.PI / 2, 0, 0);
    B.add('glow', glowQuad(wz * 1.1, 6, pc, 0.2), side * 8.2, 0.03, zc, -Math.PI / 2, 0, 0);
  }

  function addBuilding(side: number, zNear: number, wz: number, h: number, type: number, nearDetail: boolean) {
    const mk = 'fac' + type;
    const zc = zNear - wz / 2, H = h - Y0;
    B.add(mk, facadePlane(wz, H), side * 14.5, Y0 + H / 2, zc, 0, -side * Math.PI / 2, 0);
    B.add(mk, facadePlane(14, H), side * 21.5, Y0 + H / 2, zNear, 0, 0, 0);
    // rooftop equipment silhouettes
    B.add('dark', box(3, 1.6, 3), side * 18, h + 0.8, zc);
    // ----- signs
    const nb = nearDetail ? 2 + Math.floor(R() * 2) : 1 + Math.floor(R() * 2);
    for (let i = 0; i < nb; i++) {
      const c = atlas.v[Math.floor(R() * atlas.v.length)];
      const hs = (nearDetail ? 4.6 : 6.5) + R() * 3.4, ws = hs * c.ar;
      const y = Math.min(h - hs / 2 - 0.4, Y0 + 1 + hs / 2 + R() * Math.max(1, h - hs - 8));
      const z = zNear - 1 - R() * Math.max(0.5, wz - 2);
      const x = side * (14.5 - ws / 2 - 0.02);
      B.add('signs', cellPlane(ws, hs, c), x, y, z + 0.16, 0, 0, 0);
      B.add('dark', box(ws + 0.1, hs + 0.1, 0.3), x, y, z, 0, 0, 0);
      B.add('glow', glowQuad(ws * 3, hs * 1.25, glowCol(parseInt(c.color.startsWith('#') ? c.color.slice(1) : '2060ff', 16)), 0.5), x, y, z - 0.2);
    }
    if (R() < 0.6) {
      const c = atlas.h[Math.floor(R() * atlas.h.length)];
      const hh = 1.5 + R() * 0.8, w = Math.min(wz - 1, hh * c.ar), y = Y0 + 2 + R() * Math.max(1, h - 10);
      B.add('signs', cellPlane(w, hh, c), side * (14.5 - 0.14), y, zc, 0, -side * Math.PI / 2, 0);
      B.add('dark', box(0.2, hh + 0.12, w + 0.12), side * (14.5 - 0.06), y, zc);
      addGlowBehind(side * 14.2, y, zc, w * 0.6, hh, glowCol(parseInt(c.color.slice(1), 16)));
    }
  }

  const buildRow = (side: number) => {
    const kinds = side < 0 ? LEFT_KINDS : RIGHT_KINDS;
    let z = 11, i = 0;
    while (z > -250) {
      const wz = i < 4 ? [13, 15, 12, 14][i] : 9 + R() * 10;
      const near = z > -110;
      const h = z > -55 ? 32 + R() * 18 : 26 + R() * 40 + (z < -150 ? 20 : 0);
      addBuilding(side, z, wz, h, Math.floor(R() * 8), near);
      const kind = kinds[i % kinds.length];
      if (near) addStore(side, z, wz, kind, true);
      else {
        // far storefronts: emissive strips only
        B.add('glow', glowQuad(wz * 0.9, 3.2, glowCol([0xff9a40, 0x6ab0ff, 0xffd060][i % 3]), 0.6), side * 14.3, 2.2, z - wz / 2);
        B.add('dark', box(0.3, 4.6, wz), side * 14.4, 2.3, z - wz / 2);
      }
      z -= wz; i++;
    }
  };
  buildRow(-1); buildRow(1);

  // giant animated screens on the facades
  const screens: ReturnType<typeof createScreen>[] = [];
  const addScreen = (kind: 'wave' | 'fuji' | 'neon' | 'ticker', side: number, z: number, y: number, w: number, h: number, px: number, py: number) => {
    const sc = createScreen(kind, px, py); screens.push(sc);
    const m = new THREE.Mesh(plane(w, h), new THREE.MeshBasicMaterial({ map: sc.tex, color: 0xc8c8c8 }));
    m.position.set(side * 14.34, y, z); m.rotation.y = -side * Math.PI / 2; scene.add(m);
    B.add('dark', box(0.4, h + 0.5, w + 0.5), side * 14.2, y, z);
    B.add('glow', glowQuad(w * 1.9, h * 1.5, glowCol(kind === 'fuji' ? 0x9a6aff : kind === 'wave' ? 0xff3aa8 : 0x3ac8ff), 0.55), side * 13.9, y, z);
  };
  addScreen('wave', -1, -7.5, 18, 10, 14, 360, 504);
  addScreen('fuji', 1, -10.5, 22, 13, 8.2, 640, 404);
  addScreen('neon', -1, -33, 20, 5, 9, 200, 360);
  addScreen('ticker', 1, -36, 17, 3.4, 10, 136, 400);
  addScreen('wave', 1, -62, 26, 9, 12, 270, 360);

  // distant skyline + landmark tower at the end of the avenue
  {
    const f = makeFacade(0, 9);
    const mat = B.reg('far', new THREE.MeshStandardMaterial({ map: f.map, emissiveMap: f.emi, emissive: 0xffffff, emissiveIntensity: 1.3, roughnessMap: f.rm, metalnessMap: f.rm, roughness: 1, metalness: 1 }));
    void mat;
    for (let i = 0; i < 26; i++) {
      const side = i % 2 ? 1 : -1, z = -120 - R() * 170, x = side * (17 + R() * 60), h = 60 + R() * 130, w = 14 + R() * 20;
      B.add('far', facadePlane(w, h), x, h / 2, z);
    }
    const lines = makeCanvas(256, 1024);
    lines.ctx.fillStyle = '#04070f'; lines.ctx.fillRect(0, 0, 256, 1024);
    const lm = makeCanvas(256, 1024);
    lm.ctx.fillStyle = '#000'; lm.ctx.fillRect(0, 0, 256, 1024);
    for (let y = 8; y < 1024; y += 22) {
      lm.ctx.fillStyle = 'rgba(60,170,255,0.95)'; lm.ctx.fillRect(0, y, 256, 5);
      lm.ctx.fillStyle = 'rgba(40,110,255,0.28)'; lm.ctx.fillRect(0, y - 4, 256, 13);
    }
    const tower = new THREE.Mesh(box(26, 200, 26), new THREE.MeshStandardMaterial({
      map: canvasTex(lines.c), emissiveMap: canvasTex(lm.c), emissive: 0xffffff, emissiveIntensity: 1.1, roughness: 0.3, metalness: 0.7,
    }));
    (tower.material as THREE.MeshStandardMaterial).map!.wrapS = THREE.RepeatWrapping;
    tower.position.set(0, 100, -255); scene.add(tower);
    // base block with HOTEL sign
    const base = new THREE.Mesh(box(34, 46, 30), facadeMats[3]);
    base.position.set(0, 23, -246); scene.add(base);
    const hc = Hc['hotel'];
    B.add('signs', cellPlane(24, 24 / hc.ar, hc), 0, 36, -230.9);
    B.add('glow', glowQuad(46, 18, glowCol(0x4a8cff), 0.6), 0, 36, -231);
    const hc2 = Hc['hotel2'];
    B.add('signs', cellPlane(18, 18 / hc2.ar, hc2), 0, 24, -230.8);
    // distant cinema billboard (LED)
    const sc = createScreen('wave', 256, 384); screens.push(sc);
    const bb = new THREE.Mesh(plane(12, 18), new THREE.MeshBasicMaterial({ map: sc.tex, color: 0xb0b0b0 }));
    bb.position.set(-14, 22, -228); scene.add(bb);
  }

  /* ----------------- street furniture ----------------- */
  // lamp posts
  for (const s of [-1, 1]) for (let z = 4; z > -130; z -= 17) {
    const x = s * 10.85, zz = z - (s > 0 ? 8 : 0);
    B.add('dark', cyl(0.07, 0.11, 5.4), x, 2.7, zz);
    B.add('dark', box(0.1, 0.1, 1.5), x, 5.1, zz);
    for (const k of [-0.72, 0.72]) {
      B.add('lantern', box(0.34, 0.5, 0.34), x, 4.78, zz + k);
      B.add('dark', cyl(0.02, 0.26, 0.22, 4), x, 5.14, zz + k, 0, Math.PI / 4, 0);
      B.add('glow', glowQuad(2.6, 2.6, glowCol(0xffa845), 0.7), x, 4.78, zz + k);
    }
    B.add('glow', glowQuad(9, 9, glowCol(0xffa040), 0.28), x - s * 2, 0.05, zz, -Math.PI / 2, 0, 0);
  }
  // street trees
  for (const [s, zs] of [[-1, [-26, -47, -70, -95]], [1, [-17, -36, -58, -82]]] as [number, number[]][]) {
    for (const z of zs) {
      const x = s * 11.7;
      B.add('bark', cyl(0.12, 0.18, 3.2, 7), x, 1.6, z);
      B.add('dark', box(1.2, 0.35, 1.2), x, 0.2, z);
      for (let k = 0; k < 4; k++) B.add('leaf', new THREE.IcosahedronGeometry(0.7 + R() * 0.35, 1), x + (R() - 0.5) * 1.0, 3.7 + R() * 1.0, z + (R() - 0.5) * 1.0, R(), R(), R(), 1, 0.9, 1);
      B.add('glow', glowQuad(5, 5, glowCol(0xffd080), 0.25), x, 3.8, z + 0.5);
    }
  }
  // vending machines + bicycles + bins
  const vm = (s: number, z: number, v: number) => {
    const x = s * 13.7;
    B.add('vendBody', box(0.78, 1.95, 1.0), x, 1.15, z);
    B.add('vend' + v, plane(0.95, 1.8), x - s * 0.4, 1.15, z, 0, -s * Math.PI / 2, 0);
    B.add('glow', glowQuad(2.6, 2.6, glowCol(v % 2 ? 0x4a7aff : 0xff4a4a), 0.4), x - s * 0.7, 1.2, z);
  };
  vm(-1, 3.5, 0); vm(-1, 2.3, 1); vm(1, -2, 2); vm(1, -3.2, 0); vm(-1, -18, 1); vm(1, -21, 2); vm(-1, -40, 0); vm(1, -44, 1);
  const bike = (s: number, z: number) => {
    const x = s * 13.0;
    for (const dz of [-0.55, 0.55]) B.add('rubber', new THREE.TorusGeometry(0.33, 0.025, 6, 18), x, 0.52, z + dz, 0, Math.PI / 2, 0);
    B.add('metal', box(0.03, 0.03, 1.1), x, 0.7, z); B.add('metal', box(0.03, 0.5, 0.03), x, 0.85, z - 0.3);
    B.add('metal', box(0.4, 0.03, 0.03), x, 1.08, z + 0.5); B.add('metal', box(0.2, 0.05, 0.3), x, 1.02, z - 0.35);
  };
  [[-1, 5.6], [-1, 4.6], [-1, 6.4], [-1, -20], [1, -6], [1, -7], [-1, -45]].forEach(([s, z]) => bike(s, z));
  // crowd barriers lining the sidewalk edges (low, far from the fight)
  const crowd = (x: number, z: number, len: number, rotY = 0) => {
    const c = Math.cos(rotY), sn = Math.sin(rotY);
    const P = (a: number, y: number) => [x + a * c, y, z - a * sn] as const;
    for (const y of [1.02, 0.42]) { const [px, py, pz] = P(0, y); B.add('chrome', cyl(0.018, 0.018, len, 6), px, py, pz, Math.PI / 2, rotY, 0); }
    const n = Math.floor(len / 0.16);
    for (let i = 0; i <= n; i++) { const [px, py, pz] = P(-len / 2 + (i * len) / n, 0.52); B.add('chrome', cyl(0.012, 0.012, 1.0, 5), px, py, pz); }
    for (const e of [-len / 2, len / 2]) { const [px, py, pz] = P(e, 0.5); B.add('chrome', cyl(0.02, 0.02, 1.02, 6), px, py, pz); B.add('chrome', box(0.08, 0.04, 0.5), px, 0.03, pz); }
  };
  // ---- barricade closing the avenue (z = -22) ----
  const BZ = -22;
  [[-9.2, 2.1], [-7.1, 2.1], [7.1, 2.1], [9.2, 2.1]].forEach(([x, l]) => crowd(x, BZ, l, Math.PI / 2));
  // striped plastic barriers
  const stripe = makeCanvas(256, 64);
  for (let i = -2; i < 12; i++) {
    stripe.ctx.fillStyle = i % 2 ? '#f5f5f5' : '#d9141a';
    stripe.ctx.beginPath(); stripe.ctx.moveTo(i * 28, 64); stripe.ctx.lineTo(i * 28 + 28, 64); stripe.ctx.lineTo(i * 28 + 60, 0); stripe.ctx.lineTo(i * 28 + 32, 0); stripe.ctx.fill();
  }
  const stripeMat = new THREE.MeshStandardMaterial({ map: canvasTex(stripe.c), roughness: 0.45, emissive: 0x2a0a0a, emissiveMap: canvasTex(stripe.c) });
  B.reg('stripeBar', stripeMat);
  for (const x of [-5.4, -3.4, 3.4, 5.4]) {
    B.add('stripeBar', box(1.9, 0.5, 0.1), x, 0.8, BZ);
    B.add('stripeBar', box(1.9, 0.5, 0.1), x, 0.4, BZ + 0.0);
    for (const dx of [-0.8, 0.8]) B.add('rubber', box(0.08, 0.8, 0.5), x + dx, 0.4, BZ);
  }
  // central closure board
  const board = makeCanvas(512, 256);
  board.ctx.fillStyle = '#f4f2ea'; board.ctx.fillRect(0, 0, 512, 256);
  board.ctx.strokeStyle = '#d02020'; board.ctx.lineWidth = 12; board.ctx.strokeRect(10, 10, 492, 236);
  board.ctx.fillStyle = '#c01818'; board.ctx.textAlign = 'center'; board.ctx.font = `900 112px ${JP_FONT}`; board.ctx.fillText('通行止め', 256, 150);
  board.ctx.fillStyle = '#222'; board.ctx.font = `700 34px ${JP_FONT}`; board.ctx.fillText('ROAD CLOSED / 迂回してください', 256, 214);
  B.reg('board', new THREE.MeshStandardMaterial({ map: canvasTex(board.c), roughness: 0.6, emissive: 0x202020, emissiveMap: canvasTex(board.c) }));
  B.add('board', box(3.0, 1.5, 0.08), 0, 1.35, BZ);
  B.add('metal', box(0.1, 1.2, 0.1), -1.3, 0.6, BZ); B.add('metal', box(0.1, 1.2, 0.1), 1.3, 0.6, BZ);
  B.add('rubber', box(3.2, 0.1, 0.6), 0, 0.05, BZ);
  // hazard-striped panels
  const haz = makeCanvas(128, 64);
  for (let i = -3; i < 8; i++) { haz.ctx.fillStyle = i % 2 ? '#f2c200' : '#161616'; haz.ctx.beginPath(); haz.ctx.moveTo(i * 24, 64); haz.ctx.lineTo(i * 24 + 24, 64); haz.ctx.lineTo(i * 24 + 56, 0); haz.ctx.lineTo(i * 24 + 32, 0); haz.ctx.fill(); }
  B.reg('haz', new THREE.MeshStandardMaterial({ map: canvasTex(haz.c), roughness: 0.5, emissive: 0x201800, emissiveMap: canvasTex(haz.c) }));
  for (const x of [-2.2, 2.2]) { B.add('haz', box(1.6, 0.55, 0.1), x, 0.85, BZ - 0.15); }
  // concrete blocks
  for (const x of [-9.6, 9.6]) B.add('concrete', box(0.8, 0.8, 2.4), x, 0.4, BZ - 1.8);
  // traffic cones
  [-7.9, -6.4, -4.4, -2.6, -1.5, 1.5, 2.6, 4.4, 6.4, 7.9, -3.5, 3.5, -0.4, 0.4].forEach((x, i) => {
    const z = BZ + 0.9 + (i % 3) * 0.55 + (i > 9 ? -2.2 : 0);
    B.add('coneO', new THREE.ConeGeometry(0.17, 0.7, 14), x, 0.38, z);
    B.add('coneW', cyl(0.115, 0.135, 0.1, 14), x, 0.42, z);
    B.add('rubber', box(0.4, 0.05, 0.4), x, 0.025, z);
    B.add('glow', glowQuad(1.4, 1.4, glowCol(0xff5a20), 0.12), x, 0.04, z, -Math.PI / 2, 0, 0);
  });
  // caution tape
  B.add('coneO', box(8.2, 0.05, 0.01), -4.6, 0.8, BZ + 0.9); B.add('coneO', box(8.2, 0.05, 0.01), 4.6, 0.8, BZ + 0.9);
  // no-entry sign
  const ne = makeCanvas(128, 128);
  ne.ctx.fillStyle = '#d6151c'; ne.ctx.beginPath(); ne.ctx.arc(64, 64, 62, 0, 7); ne.ctx.fill(); ne.ctx.fillStyle = '#fff'; ne.ctx.fillRect(22, 52, 84, 24);
  B.reg('noEntry', new THREE.MeshStandardMaterial({ map: canvasTex(ne.c), emissive: 0x330000, emissiveMap: canvasTex(ne.c), roughness: 0.4 }));
  B.add('noEntry', new THREE.CircleGeometry(0.4, 24), -1.9, 2.3, BZ + 0.1);
  B.add('metal', cyl(0.03, 0.03, 2.3, 6), -1.9, 1.15, BZ + 0.05);
  // traffic lights (horizontal Japanese style)
  for (const s of [-1, 1]) {
    const x = s * 10.5, z = -13;
    B.add('dark', cyl(0.08, 0.1, 6.2), x, 3.1, z);
    B.add('dark', box(0.1, 0.1, 0.1), x, 6, z);
    B.add('dark', box(2.6, 0.08, 0.08), x - s * 1.3, 6.1, z);
    for (const hx of [-1.3, -2.5]) {
      const px = x + s * hx;
      B.add('dark', box(1.2, 0.36, 0.3), px, 5.85, z);
      B.add('gLight', cyl(0.12, 0.12, 0.05, 12), px - 0.4, 5.85, z + 0.17, Math.PI / 2, 0, 0);
      B.add('yLight', cyl(0.12, 0.12, 0.05, 12), px, 5.85, z + 0.17, Math.PI / 2, 0, 0);
      B.add('rLight', cyl(0.12, 0.12, 0.05, 12), px + 0.4, 5.85, z + 0.17, Math.PI / 2, 0, 0);
    }
    B.add('glow', glowQuad(3, 3, glowCol(0xff2a2a), 0.35), x - s * 1.9, 5.85, z + 0.4);
    B.add('dark', box(0.4, 0.5, 0.25), x, 2.6, z + 0.2); B.add('glow', glowQuad(1.2, 1.2, glowCol(0xff3a3a), 0.3), x, 2.7, z + 0.5);
    // street name blade
    B.add('metal', box(0.04, 0.7, 0.9), x, 4.2, z + 0.05);
  }
  // cars beyond the barricade (taillights toward camera)
  const car = (x: number, z: number, sil = false) => {
    const bm = sil ? 'carSil' : 'carBody';
    B.add(bm, box(1.85, 0.62, 4.5), x, 0.65, z); B.add(bm, box(1.6, 0.55, 2.4), x, 1.2, z - 0.1);
    B.add('glass', box(1.62, 0.5, 2.42), x, 1.2, z - 0.1);
    for (const dx of [-0.65, 0.65]) { B.add('tail', box(0.5, 0.14, 0.05), x + dx, 0.85, z + 2.26); B.add('glow', glowQuad(1.8, 1.0, glowCol(0xff1a1a), 0.45), x + dx, 0.85, z + 2.4); }
    B.add('yLight', box(0.3, 0.08, 0.3), x, 1.55, z - 0.1);
    for (const dx of [-0.85, 0.85]) for (const dz of [-1.4, 1.4]) B.add('rubber', cyl(0.33, 0.33, 0.24, 14), x + dx, 0.33, z + dz, 0, 0, Math.PI / 2);
  };
  car(5.2, -28); car(-5.6, -32, true); car(1.4, -37); car(-3.2, -46); car(6.0, -52, true);
  // overhead cables
  {
    const pts: number[] = [];
    for (let i = 0; i < 22; i++) {
      const z = 3 - i * 11 - R() * 6, y0 = 8 + R() * 7, y1 = y0 + (R() - 0.5) * 3, sag = 1 + R() * 0.8;
      const N = 14;
      for (let k = 0; k < N; k++) {
        const t0 = k / N, t1 = (k + 1) / N;
        const f = (t: number) => [-14 + t * 28, y0 + (y1 - y0) * t - Math.sin(t * Math.PI) * sag, z + (R() - 0.5) * 0.0] as const;
        pts.push(...f(t0), ...f(t1));
      }
    }
    const lg = new THREE.BufferGeometry();
    lg.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    scene.add(new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ color: 0x07070b })));
  }
  // tactile paving strips along the curb
  for (const s of [-1, 1]) {
    const tg = makeCanvas(32, 256);
    tg.ctx.fillStyle = '#c9a31a'; tg.ctx.fillRect(0, 0, 32, 256);
    tg.ctx.fillStyle = '#8f7410';
    for (let y = 6; y < 256; y += 16) for (const x of [8, 24]) { tg.ctx.beginPath(); tg.ctx.arc(x, y, 3.2, 0, 7); tg.ctx.fill(); }
    const tt = canvasTex(tg.c, true, true); tt.repeat.set(1, LEN / 4);
    const m = new THREE.Mesh(plane(0.6, LEN), new THREE.MeshStandardMaterial({ map: tt, roughness: 0.65 }));
    m.rotation.x = -Math.PI / 2; m.position.set(s * 10.85, 0.165, Z_MID); scene.add(m);
  }
  // manhole steam + soft crosswalk stripes in the distance
  for (const z of [-56, -57.1, -58.2, -59.3, -60.4, -61.5]) B.add('coneW', box(19, 0.01, 0.5), 0, 0.01, z);

  B.flush(scene, ['dark']);

  /* ----------------- steam ----------------- */
  const STEAM = 90;
  const sp = new Float32Array(STEAM * 3), sph = new Float32Array(STEAM);
  const steamSrc: [number, number][] = [[3.0, -2.2], [5.8, -13], [-5.2, -9]];
  for (let i = 0; i < STEAM; i++) sph[i] = R();
  const steamGeo = new THREE.BufferGeometry();
  steamGeo.setAttribute('position', new THREE.BufferAttribute(sp, 3));
  const steam = new THREE.Points(steamGeo, new THREE.PointsMaterial({
    map: softSprite('210,225,255', 64), size: 1.6, transparent: true, opacity: 0.1, depthWrite: false, color: 0xaab8ff,
  }));
  steam.frustumCulled = false; scene.add(steam);

  /* ----------------- cinematic f/1.4 defocused light bokeh orbs down the Shinjuku canyon ----------------- */
  const bokehTex = (() => {
    const { c, ctx } = makeCanvas(128, 128);
    const g = ctx.createRadialGradient(64, 64, 2, 64, 64, 62);
    g.addColorStop(0.0, 'rgba(255,255,255,0.68)');
    g.addColorStop(0.55, 'rgba(255,255,255,0.34)');
    g.addColorStop(0.82, 'rgba(255,255,255,0.44)');
    g.addColorStop(0.95, 'rgba(255,255,255,0.12)');
    g.addColorStop(1.0, 'rgba(255,255,255,0.0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, 128, 128);
    return canvasTex(c, false, true);
  })();
  const BOKEH = 72;
  const bp = new Float32Array(BOKEH * 3);
  const bc = new Float32Array(BOKEH * 3);
  const bPh = new Float32Array(BOKEH);
  const bokehColors = [0xff3a98, 0x38d8ff, 0xffaa44, 0xff3050, 0x7a6aff, 0xffe4b8];
  const tmpC = new THREE.Color();
  for (let i = 0; i < BOKEH; i++) {
    const side = R() > 0.5 ? 1 : -1;
    const z = -16 - R() * 98;
    bp[i * 3] = side * (4.2 + R() * 7.8) * (R() > 0.25 ? 1 : 0.45);
    bp[i * 3 + 1] = 1.6 + R() * 14.0;
    bp[i * 3 + 2] = z;
    tmpC.setHex(bokehColors[i % bokehColors.length]);
    bc[i * 3] = tmpC.r; bc[i * 3 + 1] = tmpC.g; bc[i * 3 + 2] = tmpC.b;
    bPh[i] = R() * 6.28;
  }
  const bokehGeo = new THREE.BufferGeometry();
  bokehGeo.setAttribute('position', new THREE.BufferAttribute(bp, 3));
  bokehGeo.setAttribute('color', new THREE.BufferAttribute(bc, 3));
  const bokehPts = new THREE.Points(
    bokehGeo,
    new THREE.PointsMaterial({
      map: bokehTex,
      size: 2.35,
      vertexColors: true,
      transparent: true,
      opacity: 0.22,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
    }),
  );
  bokehPts.frustumCulled = false;
  scene.add(bokehPts);

  /* ----------------- Dynamic 3D Shinjuku Night Rainfall + Ground Splash Ripples ----------------- */
  const RAIN_N = 950;
  const rainPos = new Float32Array(RAIN_N * 6);
  const rainVel = new Float32Array(RAIN_N);
  const rainData = new Float32Array(RAIN_N * 3); // x, y, z
  for (let i = 0; i < RAIN_N; i++) {
    rainData[i * 3] = (R() - 0.5) * 18;
    rainData[i * 3 + 1] = R() * 14;
    rainData[i * 3 + 2] = 5.5 - R() * 28;
    rainVel[i] = 15.5 + R() * 6.5;
  }
  const rainGeo = new THREE.BufferGeometry();
  rainGeo.setAttribute('position', new THREE.BufferAttribute(rainPos, 3));
  const rainLines = new THREE.LineSegments(
    rainGeo,
    new THREE.LineBasicMaterial({
      color: 0xaad4ff,
      transparent: true,
      opacity: 0.32,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  rainLines.frustumCulled = false;
  scene.add(rainLines);

  // Expanding translucent ground splash rings where raindrops strike the wet asphalt!
  const SPLASH_N = 85;
  const splashRingGeo = new THREE.RingGeometry(0.03, 0.052, 14);
  splashRingGeo.rotateX(-Math.PI / 2);
  const splashMat = new THREE.MeshBasicMaterial({
    color: 0xbce6ff,
    transparent: true,
    opacity: 0.36,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const splashMesh = new THREE.InstancedMesh(splashRingGeo, splashMat, SPLASH_N);
  splashMesh.frustumCulled = false;
  scene.add(splashMesh);
  const splashState = Array.from({ length: SPLASH_N }, () => ({
    x: (R() - 0.5) * 14,
    z: 3.5 - R() * 16,
    age: R(),
    maxAge: 0.28 + R() * 0.24,
  }));
  const splM4 = new THREE.Matrix4();
  const splPos = new THREE.Vector3();
  const splQuat = new THREE.Quaternion();
  const splSc = new THREE.Vector3();

  /* ----------------- shadow receiver over wet asphalt combat lane ----------------- */
  const shadowFloor = new THREE.Mesh(
    new THREE.PlaneGeometry(18, 12),
    new THREE.ShadowMaterial({ opacity: 0.48, color: 0x05030b }),
  );
  shadowFloor.rotation.x = -Math.PI / 2;
  shadowFloor.position.set(0, 0.013, 0);
  shadowFloor.receiveShadow = true;
  scene.add(shadowFloor);

  let acc = 0;
  return {
    scene, camera,
    grade: { exposure: 1.0, bloom: [0.32, 0.65, 0.88], vignette: 0.38, saturation: 1.14, contrast: 1.12, tint: [0.96, 1.0, 1.06], grain: 0.03 },
    update(t, dt) {
      const safeDt = Math.min(0.05, Math.max(0.001, dt));
      if (puddleMat) puddleMat.uniforms.uTime.value = t;
      (bokehPts.material as THREE.PointsMaterial).opacity = 0.22 + Math.sin(t * 0.9) * 0.04;

      // Update dynamic diagonal rain streaks
      const rp = rainGeo.attributes.position as THREE.BufferAttribute;
      const windX = -1.6 + Math.sin(t * 0.4) * 0.5;
      for (let i = 0; i < RAIN_N; i++) {
        let rx = rainData[i * 3] + windX * safeDt;
        let ry = rainData[i * 3 + 1] - rainVel[i] * safeDt;
        let rz = rainData[i * 3 + 2];
        if (ry < 0.02) {
          ry = 11.5 + (i % 7) * 0.45;
          rx = ((i * 73.1 + t * 19.3) % 18) - 9;
        }
        rainData[i * 3] = rx;
        rainData[i * 3 + 1] = ry;
        const k = i * 6;
        const streak = 0.28 + (rainVel[i] - 15.5) * 0.022;
        rainPos[k] = rx; rainPos[k + 1] = ry; rainPos[k + 2] = rz;
        rainPos[k + 3] = rx - windX * 0.025; rainPos[k + 4] = ry + streak; rainPos[k + 5] = rz;
      }
      rp.needsUpdate = true;

      // Update expanding ground splash rings
      for (let i = 0; i < SPLASH_N; i++) {
        const spObj = splashState[i];
        spObj.age += safeDt;
        if (spObj.age >= spObj.maxAge) {
          spObj.age = 0;
          spObj.x = (Math.random() - 0.5) * 14;
          spObj.z = 3.5 - Math.random() * 16;
        }
        const u = spObj.age / spObj.maxAge;
        const sc = (0.35 + u * 2.4) * (1 - u * 0.25);
        splPos.set(spObj.x, 0.015, spObj.z);
        splSc.set(sc, 1, sc);
        splM4.compose(splPos, splQuat, splSc);
        splashMesh.setMatrixAt(i, splM4);
      }
      splashMesh.instanceMatrix.needsUpdate = true;

      acc += dt;
      if (acc > 0.1) { acc = 0; screens.forEach((s) => s.update(t)); }
      lights.forEach((o, i) => { if (i > 2) o.l.intensity = o.base * (0.94 + 0.06 * Math.sin(t * 1.3 + o.ph) + (Math.sin(t * 11 + o.ph * 3) > 0.985 ? -0.1 : 0)); });
      const a = steamGeo.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < STEAM; i++) {
        const src = steamSrc[i % steamSrc.length];
        const p = (sph[i] + t * 0.12) % 1;
        a.setXYZ(i, src[0] + Math.sin(p * 6 + i) * 0.35 * p, 0.1 + p * 3.2, src[1] + Math.cos(p * 5 + i) * 0.3 * p);
      }
      a.needsUpdate = true;
    },
  };
}

void DECAL;
