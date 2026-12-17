import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { SceneModule } from '../types';
import { Noise, canvasTex, makeCanvas, pbr, rng, smooth, softSprite } from '../util';
import { buildCharacter } from '../characters';
import { createSky, createSunRays } from './sky';
import { buildForestNeedleTexture, buildPineGeometries, buildRange, mistTexture } from './terrain';

export interface SnowSceneModule extends SceneModule {
  stampFoot(x: number, z: number, radius?: number, depth?: number): void;
  stampBlood(x: number, z: number, power: number, dirX: number, dirZ: number): void;
  resetDynamicSnow(): void;
}

const GN = new Noise(77);

/** ground height: flat central arena, drifts around it, snowfield sloping off to the valley */
export function groundH(x: number, z: number) {
  const d = Math.hypot(x / 10, (z + 1) / 6.5);
  const open = smooth(0.85, 1.7, d);
  let y = (GN.fbm2(x * 0.3, z * 0.3, 3) * 0.32 + GN.fbm2(x * 1.6, z * 1.6, 2) * 0.07) * open;
  y += GN.n2(x * 5, z * 5) * 0.006 + GN.n2(x * 13, z * 13) * 0.003;
  const e = Math.max(0, -13 - z);
  y -= 0.028 * e + 0.0009 * e * e;
  y += smooth(22, 70, Math.abs(x)) * 5.5;
  return y;
}

function rockMaterial(snowBias: number) {
  const p = pbr('rock', 1, 1);
  const mat = new THREE.MeshStandardMaterial({ map: p.map, color: 0xa39ca6, roughness: 0.9 });
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vPosT; varying vec3 vNrmW; varying vec3 vNrmO;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPosT = position; vNrmO = normal; vNrmW = normalize(mat3(modelMatrix) * normal);');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vPosT; varying vec3 vNrmW; varying vec3 vNrmO;
        float h3(vec3 p){ p = fract(p*0.3183099+0.1); p *= 17.0; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
        float vn(vec3 x){ vec3 i=floor(x); vec3 f=fract(x); f=f*f*(3.0-2.0*f);
          return mix(mix(mix(h3(i),h3(i+vec3(1,0,0)),f.x),mix(h3(i+vec3(0,1,0)),h3(i+vec3(1,1,0)),f.x),f.y),
                     mix(mix(h3(i+vec3(0,0,1)),h3(i+vec3(1,0,1)),f.x),mix(h3(i+vec3(0,1,1)),h3(i+vec3(1,1,1)),f.x),f.y),f.z); }`)
      .replace('#include <map_fragment>', `
        vec3 bw = pow(abs(normalize(vNrmO)), vec3(4.0)); bw /= (bw.x+bw.y+bw.z);
        vec3 pp = vPosT * 0.8;
        vec4 tx = texture2D(map, pp.zy)*bw.x + texture2D(map, pp.xz)*bw.y + texture2D(map, pp.xy)*bw.z;
        diffuseColor.rgb *= tx.rgb * 1.5;
        float nz = vn(vPosT*5.0)*0.55 + vn(vPosT*14.0)*0.3;
        float snowM = smoothstep(0.22, 0.5, vNrmW.y + (nz-0.45)*0.9 + ${snowBias.toFixed(2)});
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.88,0.91,1.0), snowM);`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n roughnessFactor = mix(0.85, 0.92, snowM);');
  };
  return mat;
}

function rockGeometry(seed: number, flat: number) {
  const N = new Noise(seed);
  let g: THREE.BufferGeometry = new THREE.IcosahedronGeometry(1, 6);
  g.deleteAttribute('uv'); g.deleteAttribute('normal');
  g = mergeVertices(g, 1e-4);
  const p = g.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const dir = v.clone().normalize();
    let r = 1 + 0.33 * N.fbm3(dir.x * 1.2, dir.y * 1.2, dir.z * 1.2, 3);
    r += 0.1 * (1 - Math.abs(N.n3(dir.x * 3.2, dir.y * 3.2, dir.z * 3.2))) ** 2;
    r += 0.035 * N.fbm3(dir.x * 9, dir.y * 9, dir.z * 9, 3);
    // cleaved planes
    const pl = Math.round(dir.dot(new THREE.Vector3(0.6, 0.5, 0.2).normalize()) * 3) / 3;
    r *= 1 - 0.05 * Math.abs(dir.dot(new THREE.Vector3(0.6, 0.5, 0.2).normalize()) - pl);
    v.copy(dir).multiplyScalar(r);
    v.y *= flat;
    if (v.y < -0.25 * flat) v.y = -0.25 * flat + (v.y + 0.25 * flat) * 0.25;
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(p.count * 2), 2));
  return g;
}

function grassClump(seed: number) {
  const r = rng(seed);
  const parts: THREE.BufferGeometry[] = [];
  for (let b = 0; b < 14; b++) {
    const g = new THREE.PlaneGeometry(0.018 + r() * 0.01, 0.3 + r() * 0.3, 1, 4);
    const lean = (r() - 0.5) * 0.9, bend = 0.1 + r() * 0.25;
    const p = g.attributes.position;
    const col = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) {
      const t = (p.getY(i) + g.parameters.height / 2) / g.parameters.height;
      p.setX(i, p.getX(i) * (1 - t * 0.9) + lean * t * 0.25 + bend * t * t * 0.3);
      p.setZ(i, bend * t * t * 0.3 * (r() > 0.5 ? 1 : -1) * 0.5);
      p.setY(i, p.getY(i) + g.parameters.height / 2);
      const c = [0.16 + t * 0.55, 0.1 + t * 0.42, 0.04 + t * 0.2];
      col.set(c, i * 3);
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.rotateY(r() * Math.PI * 2);
    g.translate((r() - 0.5) * 0.12, 0, (r() - 0.5) * 0.12);
    parts.push(g);
  }
  const m = mergeGeometries(parts)!;
  return m;
}

function decalTexture() {
  const W = 2048, Hh = 1280;
  const { c, ctx } = makeCanvas(W, Hh);
  const r = rng(99);
  const px = (x: number) => ((x + 9) / 18) * W; // world x -9..9
  const pz = (z: number) => ((z + 7) / 11) * Hh; // world z -7..4 (maps down in v)
  ctx.clearRect(0, 0, W, Hh);
  // compacted patches
  for (let i = 0; i < 40; i++) {
    const x = px(-5 + r() * 10), y = pz(-5 + r() * 8), rad = 60 + r() * 140;
    const g = ctx.createRadialGradient(x, y, 0, x, y, rad);
    g.addColorStop(0, 'rgba(110,125,190,0.16)'); g.addColorStop(1, 'rgba(110,125,190,0)');
    ctx.fillStyle = g; ctx.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }
  // footprints trail
  const foot = (x: number, y: number, a: number, s: number, left: boolean) => {
    ctx.save(); ctx.translate(px(x), pz(y)); ctx.rotate(a);
    const sh = (ox: number, oy: number, col: string) => {
      ctx.fillStyle = col;
      ctx.beginPath(); ctx.ellipse(ox, oy, 15 * s, 36 * s, 0, 0, 7); ctx.fill();
      ctx.beginPath(); ctx.ellipse(ox + (left ? -1 : 1) * 4, oy - 44 * s, 11 * s, 11 * s, 0, 0, 7); ctx.fill();
    };
    sh(-2, -2, 'rgba(255,255,255,0.55)');
    sh(1, 1, 'rgba(60,72,135,0.62)');
    sh(2, 3, 'rgba(45,55,110,0.4)');
    ctx.restore();
  };
  for (let i = 0; i < 70; i++) {
    const t = i / 70;
    const x = -6.2 + t * 4.7 + Math.sin(t * 9) * 0.35, y = -3.3 + Math.sin(t * 5 + 1) * 1.0;
    foot(x + (i % 2 ? 0.14 : -0.14), y + (i % 2 ? 0.1 : -0.1) * 2, Math.PI / 2 + Math.cos(t * 5) * 0.4, 0.5, i % 2 === 0);
  }
  for (let i = 0; i < 60; i++) {
    const t = i / 60;
    const x = 6.4 - t * 4.2 + Math.sin(t * 8) * 0.3, y = -2.6 + Math.cos(t * 4) * 1.2;
    foot(x, y + (i % 2 ? 0.12 : -0.12), -Math.PI / 2 + Math.sin(t * 6) * 0.4, 0.5, i % 2 === 0);
  }
  // fighter prints
  const fx = [[-1.9, 0.2], [-1.0, -0.25], [1.0, -0.25], [1.9, 0.2], [-2.3, 0.05], [2.4, 0.15]];
  for (const [x, y] of fx) for (let i = 0; i < 3; i++) foot(x + (r() - 0.5) * 0.3, y + (r() - 0.5) * 0.3, r() * 6, 0.62, r() > 0.5);
  for (let i = 0; i < 30; i++) foot(-1.8 + r() * 3.6, 0.8 + r() * 1.6, r() * 6.28, 0.45, r() > 0.5);
  // skid marks (dragged feet)
  ctx.lineCap = 'round';
  for (let i = 0; i < 9; i++) {
    const x0 = -2.2 + r() * 4.4, y0 = -1 + r() * 2.4, len = 0.7 + r() * 1.3, a = (r() - 0.5) * 0.5;
    ctx.strokeStyle = 'rgba(70,85,150,0.38)'; ctx.lineWidth = 10;
    ctx.beginPath(); ctx.moveTo(px(x0), pz(y0)); ctx.quadraticCurveTo(px(x0 + len / 2), pz(y0 + a), px(x0 + len), pz(y0 + a * 2)); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.45)'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(px(x0), pz(y0) - 5); ctx.quadraticCurveTo(px(x0 + len / 2), pz(y0 + a) - 5, px(x0 + len), pz(y0 + a * 2) - 5); ctx.stroke();
  }
  // ice cracks
  const crack = (x: number, y: number, ang: number, len: number, depth: number) => {
    if (depth > 4 || len < 14) return;
    ctx.beginPath(); ctx.moveTo(x, y);
    let cx = x, cy = y;
    const steps = 6;
    for (let s = 0; s < steps; s++) {
      ang += (r() - 0.5) * 0.7;
      cx += Math.cos(ang) * len / steps; cy += Math.sin(ang) * len / steps;
      ctx.lineTo(cx, cy);
    }
    ctx.strokeStyle = `rgba(35,50,110,${0.7 - depth * 0.1})`; ctx.lineWidth = 3.4 - depth * 0.6; ctx.stroke();
    ctx.strokeStyle = `rgba(230,245,255,${0.5 - depth * 0.08})`; ctx.lineWidth = 1.2; ctx.translate(1.5, 1.5); ctx.stroke(); ctx.translate(-1.5, -1.5);
    if (r() < 0.8) crack(cx, cy, ang + 0.7 + r() * 0.5, len * 0.6, depth + 1);
    if (r() < 0.6) crack(cx, cy, ang - 0.6 - r() * 0.5, len * 0.55, depth + 1);
    crack(cx, cy, ang, len * 0.55, depth + 1);
  };
  for (const [x, y] of [[-0.3, 0.6], [3.8, 1.4], [-4.2, 2.0], [1.2, 2.4], [-3.0, -1.5]]) crack(px(x), pz(y), r() * 6.28, 130 + r() * 90, 0);
  for (const [x, y] of [[-0.3, 0.6], [1.2, 2.4]]) for (let k = 0; k < 4; k++) crack(px(x), pz(y), r() * 6.28, 110, 1);
  // pebbles
  for (let i = 0; i < 80; i++) {
    const x = px(-8 + r() * 16), y = pz(-6 + r() * 9), s = 2 + r() * 4;
    ctx.fillStyle = 'rgba(30,32,50,0.85)'; ctx.beginPath(); ctx.ellipse(x, y, s, s * 0.7, r() * 3, 0, 7); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.5)'; ctx.beginPath(); ctx.ellipse(x - 1, y - 2, s * 0.8, s * 0.4, r() * 3, 0, 7); ctx.fill();
  }
  const t = canvasTex(c);
  return t;
}

export function buildSnowScene(renderer: THREE.WebGLRenderer): SnowSceneModule {
  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0x7c86c4, 0.00046);

  const camera = new THREE.PerspectiveCamera(31, 16 / 9, 0.3, 12000);
  const camBase = new THREE.Vector3(0.0, 1.3, 7.4);
  const camTarget = new THREE.Vector3(0, 1.55, -3);
  camera.position.copy(camBase);
  camera.lookAt(camTarget);

  /* sky + environment lighting */
  const sky = createSky();
  scene.add(sky.mesh);
  sky.mesh.scale.setScalar(9000);
  scene.add(createSunRays());
  {
    const envScene = new THREE.Scene();
    const s2 = createSky();
    s2.mesh.scale.setScalar(50);
    envScene.add(s2.mesh);
    const pm = new THREE.PMREMGenerator(renderer);
    const rt = pm.fromScene(envScene, 0, 0.1, 100);
    scene.environment = rt.texture;
    scene.environmentIntensity = 0.55;
    pm.dispose();
  }

  /* lights (sunset mountain atmosphere preserved; fighters/bull cast crisp shadow via view.ts keyLight) */
  const sun = new THREE.DirectionalLight(0xffa766, 3.2);
  sun.position.set(-9, 10.5, -25).add(new THREE.Vector3(0, 0, 0));
  sun.target.position.set(0, 0.6, 0);
  sun.castShadow = false;
  scene.add(sun, sun.target);
  const fill = new THREE.DirectionalLight(0x93a6ff, 0.72);
  fill.position.set(6, 3.5, 14);
  scene.add(fill);
  const rimL = new THREE.DirectionalLight(0xff7d5a, 0.9);
  rimL.position.set(-16, 3, -8);
  scene.add(rimL);
  scene.add(new THREE.HemisphereLight(0x93a7ff, 0xcfc4e6, 0.42));

  /* ---------------- ground ---------------- */
  {
    const W = 150, D = 170, sx = 300, sz = 340;
    const g = new THREE.PlaneGeometry(W, D, sx, sz);
    g.rotateX(-Math.PI / 2);
    g.translate(0, 0, -D / 2 + 12);
    const p = g.attributes.position;
    const col = new Float32Array(p.count * 3);
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), z = p.getZ(i);
      p.setY(i, groundH(x, z));
      const n = 0.5 + 0.5 * GN.fbm2(x * 0.5 + 5, z * 0.5, 4);
      const blue = smooth(0.2, 0.8, 1 - n) * 0.14;
      col[i * 3] = 0.97 - blue * 1.2; col[i * 3 + 1] = 0.97 - blue * 0.9; col[i * 3 + 2] = 1.0;
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.computeVertexNormals();
    const t = pbr('snow', 64, 72);
    const mat = new THREE.MeshStandardMaterial({
      ...t, color: 0xf4f6ff, vertexColors: true, roughness: 0.72, metalness: 0,
      normalScale: new THREE.Vector2(2.15, 2.15), envMapIntensity: 0.85,
    });
    const ground = new THREE.Mesh(g, mat);
    ground.receiveShadow = true;
    scene.add(ground);

    // Real subtle snow texture close-up overlay (`decalTexture`) + DYNAMIC sinking footprints & blood stains (`snowDynMesh`)!
    const dec = new THREE.Mesh(
      new THREE.PlaneGeometry(18, 11, 1, 1),
      new THREE.MeshStandardMaterial({
        map: decalTexture(), transparent: true, depthWrite: false, roughness: 0.78,
        polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
      })
    );
    dec.rotation.x = -Math.PI / 2;
    dec.position.set(0, 0.011, -1.5);
    dec.receiveShadow = true;
    scene.add(dec);

    // glossy ice patches
    const ice = new THREE.MeshPhysicalMaterial({
      color: 0xb5d6ff, roughness: 0.07, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.05,
      transparent: true, opacity: 0.58, envMapIntensity: 2.2, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6, depthWrite: false,
    });
    const rI = rng(13);
    const patches: [number, number, number][] = [[-4.2, 1.9, 1.1], [3.6, 2.4, 1.4], [0.2, -3.6, 1.8], [-0.9, 2.7, 0.7], [5.4, -0.9, 0.9]];
    for (const [x, z, r] of patches) {
      const shape = new THREE.Shape();
      const n = 28, ph = rI() * 9;
      for (let i = 0; i <= n; i++) {
        const a = (i / n) * Math.PI * 2;
        const rr = r * (0.7 + 0.45 * GN.n2(Math.cos(a) * 1.6 + ph, Math.sin(a) * 1.6 + ph));
        const px = Math.cos(a) * rr * 1.5, py = Math.sin(a) * rr * 0.8;
        if (i === 0) shape.moveTo(px, py); else shape.lineTo(px, py);
      }
      const m = new THREE.Mesh(new THREE.ShapeGeometry(shape, 8), ice);
      m.rotation.x = -Math.PI / 2; m.position.set(x, 0.016, z);
      m.receiveShadow = true;
      scene.add(m);
    }
  }

  /* ---------------- rocks ---------------- */
  const rockGeos = [rockGeometry(3, 0.62), rockGeometry(8, 0.5), rockGeometry(15, 0.75), rockGeometry(21, 0.55), rockGeometry(29, 0.9)];
  const rockMat = rockMaterial(-0.12);
  const rockMatSnowy = rockMaterial(0.08);
  const addRock = (gi: number, x: number, z: number, s: number, ry: number, sy = 1, snowy = false, sink = 0.12) => {
    const m = new THREE.Mesh(rockGeos[gi], snowy ? rockMatSnowy : rockMat);
    m.scale.set(s, s * sy, s * (0.8 + (gi % 3) * 0.15));
    m.position.set(x, groundH(x, z) - sink * s, z);
    m.rotation.y = ry;
    m.castShadow = true; m.receiveShadow = true;
    scene.add(m);
    return m;
  };
  // left cluster (behind the left fighter, as in the key art)
  addRock(0, -4.4, -4.6, 1.15, 0.4, 1.0);
  addRock(2, -3.3, -4.9, 0.8, 1.9, 0.9, true);
  addRock(1, -5.7, -3.2, 0.95, 3.1, 0.9, true);
  addRock(3, -2.1, -5.6, 0.55, 0.2, 1, true);
  addRock(1, -6.3, -5.6, 1.2, 2.2);
  // centre-back
  addRock(4, -0.5, -5.6, 0.7, 1.0, 0.8, true);
  addRock(2, 0.9, -5.2, 0.62, 0.3, 0.9, true);
  addRock(3, 1.9, -6.0, 0.5, 2.5, 1, true);
  // right cluster
  addRock(0, 4.7, -4.4, 1.0, 5.2, 0.95);
  addRock(4, 3.4, -4.9, 0.55, 2.0, 1, true);
  addRock(2, 5.9, -3.1, 0.85, 1.1, 0.9, true);
  addRock(1, 6.2, -5.8, 1.3, 4.0);
  addRock(3, 2.8, -6.6, 0.6, 3.3, 1, true);
  // front small stones along the lateral edges
  addRock(3, -6.8, 0.8, 0.5, 1.0, 0.8, true);
  addRock(2, 6.6, 1.3, 0.55, 2.0, 0.8, true);
  addRock(1, -7.5, 2.8, 0.7, 0.4, 0.8, true);
  addRock(4, 7.5, 3.0, 0.6, 1.4, 0.8, true);
  // scattered pebbles
  {
    const r = rng(5);
    for (let i = 0; i < 26; i++) {
      const side = r() > 0.5 ? 1 : -1;
      const x = side * (3.2 + r() * 5), z = -5 + r() * 8;
      addRock(Math.floor(r() * 5), x, z, 0.06 + r() * 0.14, r() * 6, 0.7, r() > 0.4, 0.05);
    }
  }
  // ice blocks
  {
    const ig = new THREE.IcosahedronGeometry(1, 1);
    const p = ig.attributes.position;
    for (let i = 0; i < p.count; i++) p.setXYZ(i, p.getX(i) * (1 + 0.25 * GN.n3(p.getX(i) * 3, p.getY(i) * 3, p.getZ(i) * 3)), p.getY(i) * 0.8, p.getZ(i));
    const geo = ig.toNonIndexed(); geo.computeVertexNormals();
    const im = new THREE.MeshPhysicalMaterial({
      color: 0xa6cdf5, roughness: 0.12, clearcoat: 1, transparent: true, opacity: 0.78, flatShading: true, envMapIntensity: 2.5,
    });
    const r = rng(41);
    const spots: [number, number, number][] = [[-6.0, -1.4, 0.28], [-6.5, -1.1, 0.18], [-3.2, -3.5, 0.2], [6.3, -0.4, 0.3], [6.8, -0.1, 0.2], [3.2, -3.6, 0.22], [0.6, -4.2, 0.15], [-1.5, -4.1, 0.17], [4.9, 1.8, 0.14], [-5.0, 1.9, 0.16]];
    for (const [x, z, s] of spots) {
      const m = new THREE.Mesh(geo, im);
      m.scale.set(s * (1 + r() * 0.8), s * (0.8 + r() * 0.8), s * (1 + r() * 0.6));
      m.rotation.set(r() * 0.5, r() * 6, r() * 0.5);
      m.position.set(x, groundH(x, z) + s * 0.3, z);
      m.castShadow = true;
      scene.add(m);
    }
  }

  /* ---------------- grass tufts ---------------- */
  {
    const geo = grassClump(4);
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, side: THREE.DoubleSide, envMapIntensity: 0.6 });
    const uTime = { value: 0 };
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = uTime;
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float uTime;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          float ph = instanceMatrix[3].x * 1.7 + instanceMatrix[3].z * 2.3;
          transformed.x += sin(uTime * 1.6 + ph + position.y * 3.0) * position.y * 0.06;
          transformed.z += cos(uTime * 1.3 + ph) * position.y * 0.03;`);
    };
    const r = rng(17);
    const spots: [number, number][] = [];
    const near: [number, number, number][] = [[-4.4, -4.6, 2.2], [-5.7, -3.2, 1.6], [4.7, -4.4, 2], [5.9, -3.1, 1.6], [-0.5, -5.6, 1.6], [1.9, -6.0, 1.5], [-6.8, 0.8, 1.2], [6.6, 1.3, 1.2], [-7.5, 2.8, 1.3], [7.5, 3.0, 1.3]];
    for (const [cx, cz, rad] of near) for (let i = 0; i < 22; i++) {
      const a = r() * 6.28, d = 0.5 + r() * rad;
      spots.push([cx + Math.cos(a) * d, cz + Math.sin(a) * d * 0.8]);
    }
    for (let i = 0; i < 60; i++) spots.push([(r() - 0.5) * 28, -7.5 - r() * 7]);
    const im = new THREE.InstancedMesh(geo, mat, spots.length);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc2 = new THREE.Vector3(), pp = new THREE.Vector3(), c = new THREE.Color();
    spots.forEach(([x, z], i) => {
      const s = 0.35 + r() * 0.45;
      pp.set(x, groundH(x, z) - 0.02, z); sc2.set(s, s * (0.7 + r() * 0.6), s);
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), r() * 6.28);
      m4.compose(pp, q, sc2); im.setMatrixAt(i, m4);
      c.setRGB(0.8 + r() * 0.3, 0.8 + r() * 0.2, 0.75 + r() * 0.25); im.setColorAt(i, c);
    });
    im.castShadow = false; im.receiveShadow = true;
    scene.add(im);
    (scene.userData.update ??= []).push((t: number) => { uTime.value = t; });
  }

  /* ---------------- pines ---------------- */
  {
    const variants = [buildPineGeometries(1), buildPineGeometries(2), buildPineGeometries(3), buildPineGeometries(4)];
    const bark = pbr('bark', 1, 2);
    const needleTex = buildForestNeedleTexture();
    const folMat = new THREE.MeshStandardMaterial({
      bumpMap: needleTex, bumpScale: 0.08, vertexColors: true, roughness: 0.88, side: THREE.DoubleSide, envMapIntensity: 0.58,
    });
    const snowMat = new THREE.MeshStandardMaterial({ vertexColors: true, color: 0xf4f7ff, roughness: 0.72, side: THREE.DoubleSide, envMapIntensity: 0.95 });
    const trunkMat = new THREE.MeshStandardMaterial({ map: bark.map, color: 0x7a6a60, roughness: 0.95 });
    type Spot = { x: number; z: number; h: number; ry: number };
    const buckets: Spot[][] = variants.map(() => []);
    const r = rng(33);
    const add = (x: number, z: number, h: number) => buckets[Math.floor(r() * 4)].push({ x, z, h, ry: r() * 6.28 });
    // Framing pines placed cleanly to frame the arena with deep alpine depth (never colliding with fighters!)
    add(-8.4, -9.2, 13.5); add(-10.8, -6.5, 11.2); add(-7.2, -16.5, 7.2);
    add(8.6, -9.4, 12.8); add(10.8, -6.2, 10.6); add(7.4, -17.0, 6.8);
    // Richer mid-ground treeline for multi-plane forest depth
    for (let i = 0; i < 125; i++) {
      const x = (r() - 0.5) * 92;
      const z = -15 - r() * 48;
      const edge = smooth(4.5, 20, Math.abs(x));
      if (r() > 0.12 + edge * 0.88) continue;
      add(x, z, 2.2 + r() * (2.2 + edge * 5.8));
    }
    variants.forEach((v, vi) => {
      const list = buckets[vi];
      if (!list.length) return;
      const mk = (geo: THREE.BufferGeometry, mat: THREE.Material, cast: boolean) => {
        const im = new THREE.InstancedMesh(geo, mat, list.length);
        const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s3 = new THREE.Vector3(), p = new THREE.Vector3();
        list.forEach((s, i) => {
          p.set(s.x, groundH(s.x, s.z) - 0.1, s.z);
          s3.set(s.h * (0.27 + (i % 3) * 0.03), s.h, s.h * (0.27 + (i % 3) * 0.03));
          q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), s.ry);
          m4.compose(p, q, s3); im.setMatrixAt(i, m4);
        });
        im.castShadow = cast; im.receiveShadow = true; im.frustumCulled = false;
        scene.add(im);
      };
      mk(v.foliage, folMat, true); mk(v.snow, snowMat, true); mk(v.trunk, trunkMat, true);
    });
  }

  /* ---------------- mountain ranges + forests ---------------- */
  const ranges = [
    { zNear: -60, zFar: -420, xHalf: 700, baseY: -40, amp: 125, freq: 0.0075, seed: 5, snowLine: 95, treeLine: 85, segX: 560, segZ: 200, trees: 16000, treeScale: 5.2, forest: [0.02, 0.04, 0.08] as [number, number, number] },
    { zNear: -380, zFar: -1100, xHalf: 1700, baseY: -80, amp: 400, freq: 0.0026, seed: 9, snowLine: 110, treeLine: 90, segX: 760, segZ: 260, trees: 12000, treeScale: 11, forest: [0.02, 0.04, 0.09] as [number, number, number], sunGap: 0.3 },
    { zNear: -1000, zFar: -2500, xHalf: 3800, baseY: -100, amp: 1400, freq: 0.00125, seed: 14, snowLine: 170, treeLine: 60, segX: 900, segZ: 300, trees: 0, treeScale: 0, forest: [0.03, 0.045, 0.1] as [number, number, number], sunGap: 0.55 },
  ];
  ranges.forEach((spec) => scene.add(buildRange(spec).group));

  /* valley mist */
  const mistMat = (op: number, tint: number) => new THREE.MeshBasicMaterial({
    map: mistTexture(), transparent: true, depthWrite: false, fog: false, opacity: op, color: tint,
  });
  const mists: THREE.Mesh[] = [];
  const mistDefs: [number, number, number, number, number, number][] = [
    // z, y, width, height, opacity, tint
    [-150, -14, 700, 60, 0.4, 0xf4d8ee], [-260, -10, 900, 80, 0.4, 0xf0cfe8], [-420, -4, 1300, 100, 0.42, 0xf2c8e0],
    [-640, 4, 1800, 140, 0.4, 0xeebfdc], [-900, 20, 2400, 200, 0.38, 0xe8b6d8], [-1300, 40, 3200, 260, 0.3, 0xe2aed4],
  ];
  mistDefs.forEach(([z, y, w, h, op, tint], i) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mistMat(op, tint));
    m.position.set((i % 2 ? 1 : -1) * 40, y, z);
    m.renderOrder = 2;
    mists.push(m); scene.add(m);
  });

  /* ---------------- side spectators (central combat lane reserved for real fighters & Sosai's bull) ---------------- */
  const eA = buildCharacter({
    skin: 0xc7936f, top: 0x2b3566, pants: 0x1f2548, belt: 0x5b4331, hair: 'hat', robe: true, pose: 'crossed', muscle: 0.85, seed: 8, height: 1.7,
  });
  eA.group.position.set(-4.6, 0, -2.8);
  eA.group.rotation.y = 0.48;
  const eB = buildCharacter({
    skin: 0xc08c68, top: 0x24242e, pants: 0xbca77c, belt: 0x5a4a35, robeInner: 0xded2b8, hair: 'topknot', robe: true, pose: 'crossed', muscle: 0.95, seed: 9, height: 1.82,
  });
  eB.group.position.set(4.6, 0, -2.9);
  eB.group.rotation.y = -0.48;
  const chars = [eA, eB];
  chars.forEach((c) => {
    const g = c.group;
    g.position.y = groundH(g.position.x, g.position.z);
    scene.add(g);
  });

  // Dynamic SINKING SNOW + PERSISTENT BLOOD STAINING canvas & physical displaced snow mesh (14m x 8m combat lane!)
  const DYN_W = 14, DYN_D = 8, DYN_SEG_X = 84, DYN_SEG_Z = 48;
  const dynC = makeCanvas(512, 296);
  dynC.ctx.clearRect(0, 0, 512, 296);
  const dynTex = canvasTex(dynC.c, true, true);
  dynTex.wrapS = THREE.ClampToEdgeWrapping;
  dynTex.wrapT = THREE.ClampToEdgeWrapping;
  const dynGeo = new THREE.PlaneGeometry(DYN_W, DYN_D, DYN_SEG_X, DYN_SEG_Z);
  dynGeo.rotateX(-Math.PI / 2);
  const dynPos = dynGeo.attributes.position as THREE.BufferAttribute;
  const baseSnowY = new Float32Array(dynPos.count);
  for (let i = 0; i < dynPos.count; i++) {
    baseSnowY[i] = 0.015;
    dynPos.setY(i, 0.015);
  }
  const snowMapPbr = pbr('snow', 14, 8);
  const dynSnowMat = new THREE.MeshStandardMaterial({
    map: dynTex,
    normalMap: snowMapPbr.normalMap,
    normalScale: new THREE.Vector2(1.4, 1.4),
    roughness: 0.76,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -5,
    polygonOffsetUnits: -5,
  });
  const dynMesh = new THREE.Mesh(dynGeo, dynSnowMat);
  dynMesh.position.set(0, 0, -0.4);
  dynMesh.receiveShadow = true;
  scene.add(dynMesh);

  let dynTexDirty = false;
  let dynGeoDirty = false;
  let lastStampT = 0;

  const stampFoot = (wx: number, wz: number, radius = 0.22, depth = 0.028) => {
    const lx = wx;
    const lz = wz + 0.4;
    if (Math.abs(lx) > DYN_W * 0.48 || Math.abs(lz) > DYN_D * 0.48) return;
    // Physical vertex depression (sinking snow!) + subtle raised outer snow rim
    const rOuter = radius * 1.45;
    const vxF = ((lx + DYN_W * 0.5) / DYN_W) * DYN_SEG_X;
    const vzF = ((lz + DYN_D * 0.5) / DYN_D) * DYN_SEG_Z;
    const spanX = Math.ceil((rOuter / DYN_W) * DYN_SEG_X) + 1;
    const spanZ = Math.ceil((rOuter / DYN_D) * DYN_SEG_Z) + 1;
    const ix0 = Math.max(0, Math.floor(vxF) - spanX);
    const ix1 = Math.min(DYN_SEG_X, Math.ceil(vxF) + spanX);
    const iz0 = Math.max(0, Math.floor(vzF) - spanZ);
    const iz1 = Math.min(DYN_SEG_Z, Math.ceil(vzF) + spanZ);
    const cols = DYN_SEG_X + 1;
    for (let iz = iz0; iz <= iz1; iz++) {
      for (let ix = ix0; ix <= ix1; ix++) {
        const idx = iz * cols + ix;
        const pxW = -DYN_W * 0.5 + (ix / DYN_SEG_X) * DYN_W;
        const pzW = -DYN_D * 0.5 + (iz / DYN_SEG_Z) * DYN_D;
        const d = Math.hypot(pxW - lx, pzW - lz);
        if (d < radius) {
          const k = 1 - (d / radius) ** 2;
          const curY = dynPos.getY(idx);
          const tgtY = Math.max(baseSnowY[idx] - depth, Math.min(curY, baseSnowY[idx] - depth * k));
          if (tgtY < curY - 0.0005) {
            dynPos.setY(idx, tgtY);
            dynGeoDirty = true;
          }
        } else if (d < rOuter) {
          const rim = Math.sin(((d - radius) / (rOuter - radius)) * Math.PI) * depth * 0.24;
          const curY = dynPos.getY(idx);
          if (curY >= baseSnowY[idx] - 0.002 && baseSnowY[idx] + rim > curY) {
            dynPos.setY(idx, baseSnowY[idx] + rim);
            dynGeoDirty = true;
          }
        }
      }
    }
    // Paint dark shaded footprint depression on snow canvas
    const cx = ((lx + DYN_W * 0.5) / DYN_W) * 512;
    const cy = ((lz + DYN_D * 0.5) / DYN_D) * 296;
    const pr = Math.max(4, (radius / DYN_W) * 512);
    const ctx = dynC.ctx;
    const grad = ctx.createRadialGradient(cx, cy, pr * 0.12, cx, cy, pr * 1.15);
    grad.addColorStop(0.0, 'rgba(68, 84, 148, 0.42)');
    grad.addColorStop(0.62, 'rgba(92, 108, 168, 0.24)');
    grad.addColorStop(0.88, 'rgba(248, 250, 255, 0.34)');
    grad.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');
    ctx.fillStyle = grad;
    ctx.beginPath(); ctx.ellipse(cx, cy, pr * 1.15, pr * 0.9, 0, 0, Math.PI * 2); ctx.fill();
    dynTexDirty = true;
  };

  const stampBlood = (wx: number, wz: number, power: number, dirX: number, dirZ: number) => {
    const lx = wx;
    const lz = wz + 0.4;
    if (Math.abs(lx) > DYN_W * 0.48 || Math.abs(lz) > DYN_D * 0.48) return;
    const ctx = dynC.ctx;
    const cx = ((lx + DYN_W * 0.5) / DYN_W) * 512;
    const cy = ((lz + DYN_D * 0.5) / DYN_D) * 296;
    const count = 8 + Math.min(18, power * 5);
    for (let i = 0; i < count; i++) {
      const along = (Math.random() ** 0.7) * (10 + power * 11);
      const perp = (Math.random() - 0.5) * (8 + power * 5);
      const sx = cx + dirX * along - dirZ * perp;
      const sy = cy + dirZ * along + dirX * perp;
      const rad = (1.6 + Math.random() * (3.2 + power * 1.4)) * (i === 0 ? 1.8 : 1.0);
      const alpha = 0.62 + Math.random() * 0.32;
      ctx.fillStyle = i % 3 === 0 ? `rgba(82, 6, 10, ${alpha})` : `rgba(138, 12, 18, ${alpha})`;
      ctx.beginPath();
      ctx.ellipse(sx, sy, rad * (1 + Math.abs(dirX) * 0.5), rad * (0.72 + Math.random() * 0.4), Math.atan2(dirZ, dirX), 0, Math.PI * 2);
      ctx.fill();
    }
    dynTexDirty = true;
  };

  const resetDynamicSnow = () => {
    dynC.ctx.clearRect(0, 0, 512, 296);
    for (let i = 0; i < dynPos.count; i++) dynPos.setY(i, baseSnowY[i]);
    dynPos.needsUpdate = true;
    dynGeo.computeVertexNormals();
    dynTex.needsUpdate = true;
  };

  // Crisp shadow receiver across the flat central snow combat lane
  const shadowFloor = new THREE.Mesh(
    new THREE.PlaneGeometry(18, 12),
    new THREE.ShadowMaterial({ opacity: 0.44, color: 0x161d3a }),
  );
  shadowFloor.rotation.x = -Math.PI / 2;
  shadowFloor.position.set(0, 0.012, 0);
  shadowFloor.receiveShadow = true;
  scene.add(shadowFloor);

  /* ---------------- falling snow ---------------- */
  const FLAKES = 1400;
  const fp = new Float32Array(FLAKES * 3);
  const fv = new Float32Array(FLAKES * 3);
  const rf = rng(2);
  for (let i = 0; i < FLAKES; i++) {
    fp[i * 3] = (rf() - 0.5) * 18; fp[i * 3 + 1] = rf() * 9; fp[i * 3 + 2] = -12 + rf() * 19;
    fv[i * 3] = (rf() - 0.5) * 0.15; fv[i * 3 + 1] = -(0.12 + rf() * 0.25); fv[i * 3 + 2] = (rf() - 0.5) * 0.1;
  }
  const flakeGeo = new THREE.BufferGeometry();
  flakeGeo.setAttribute('position', new THREE.BufferAttribute(fp, 3));
  const flakes = new THREE.Points(flakeGeo, new THREE.PointsMaterial({
    map: softSprite('255,248,255'), size: 0.055, transparent: true, opacity: 0.55, depthWrite: false, sizeAttenuation: true, color: 0xfff0f6, fog: false,
  }));
  flakes.frustumCulled = false;
  scene.add(flakes);

  return {
    scene, camera,
    grade: { exposure: 0.88, bloom: [0.22, 0.7, 0.9], vignette: 0.35, saturation: 1.15, contrast: 1.14, tint: [1.0, 0.99, 1.02], grain: 0.025 },
    stampFoot,
    stampBlood,
    resetDynamicSnow,
    update(t, dt) {
      if (dynGeoDirty) {
        dynPos.needsUpdate = true;
        dynGeo.computeVertexNormals();
        dynGeoDirty = false;
      }
      if (dynTexDirty && t - lastStampT > 0.03) {
        dynTex.needsUpdate = true;
        dynTexDirty = false;
        lastStampT = t;
      }
      sky.mat.uniforms.time.value = t;
      (scene.userData.update as ((t: number) => void)[]).forEach((f) => f(t));
      chars.forEach((c) => c.update(t));
      const a = flakeGeo.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < FLAKES; i++) {
        let x = a.getX(i) + (fv[i * 3] + Math.sin(t * 0.7 + i) * 0.08) * dt;
        let y = a.getY(i) + fv[i * 3 + 1] * dt * 2.2;
        const z = a.getZ(i) + fv[i * 3 + 2] * dt;
        if (y < 0) { y = 8 + Math.random(); x = (Math.random() - 0.5) * 18; }
        a.setXYZ(i, x, y, z);
      }
      a.needsUpdate = true;
      mists.forEach((m, i) => { m.position.x += Math.sin(t * 0.02 + i) * 0.03; });
    },
  };
}
