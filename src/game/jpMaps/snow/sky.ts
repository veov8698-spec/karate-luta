import * as THREE from 'three';
import { makeCanvas, canvasTex, rng } from '../util';

export const SUN_DIR = new THREE.Vector3(-0.3, 0.085, -0.95).normalize();

const vert = /* glsl */ `
varying vec3 vDir;
void main(){
  vDir = position;
  vec4 p = projectionMatrix * mat4(mat3(modelViewMatrix)) * vec4(position, 1.0);
  gl_Position = p.xyww;
}`;

const frag = /* glsl */ `
precision highp float;
varying vec3 vDir;
uniform vec3 sunDir;
uniform float time;

float hash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p){
  vec2 i = floor(p), f = fract(p);
  f = f*f*(3.0-2.0*f);
  return mix(mix(hash(i), hash(i+vec2(1,0)), f.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), f.x), f.y);
}
float fbm(vec2 p){
  float a = 0.5, s = 0.0;
  mat2 m = mat2(1.6, 1.2, -1.2, 1.6);
  for(int i=0;i<6;i++){ s += a*noise(p); p = m*p; a *= 0.5; }
  return s;
}
float cloudField(vec2 uv){
  // streaky, brush-like clouds: warp + stretch
  vec2 w = vec2(fbm(uv*0.7 + 3.1), fbm(uv*0.7 + 7.7));
  uv += (w - 0.5) * 1.6;
  float f = fbm(uv * vec2(0.9, 2.4));
  float g = fbm(uv * vec2(2.2, 5.0) + 11.0);
  return f * 0.8 + g * 0.35;
}

void main(){
  vec3 d = normalize(vDir);
  float h = max(d.y, 0.0);
  float sd = max(dot(d, sunDir), 0.0);

  vec3 zenith  = vec3(0.045, 0.085, 0.30);
  vec3 upper   = vec3(0.17, 0.22, 0.58);
  vec3 lilac   = vec3(0.62, 0.42, 0.78);
  vec3 pink    = vec3(1.00, 0.48, 0.50);
  vec3 orange  = vec3(1.00, 0.55, 0.16);

  vec3 col = mix(orange, pink, smoothstep(0.0, 0.07, h));
  col = mix(col, lilac, smoothstep(0.05, 0.22, h));
  col = mix(col, upper, smoothstep(0.18, 0.55, h));
  col = mix(col, zenith, smoothstep(0.5, 1.0, h));
  // below horizon: warm haze
  col = mix(col, vec3(0.95, 0.55, 0.45), smoothstep(0.0, -0.1, d.y) * 0.9);

  float glow = pow(sd, 9.0);
  col += vec3(1.0, 0.5, 0.2) * glow * 0.55;
  col += vec3(1.0, 0.72, 0.4) * pow(sd, 60.0) * 1.2;
  col += vec3(1.0, 0.9, 0.7) * pow(sd, 400.0) * 4.0;

  // clouds
  if (d.y > 0.0) {
    vec2 uv = d.xz / (d.y + 0.16);
    uv *= 0.62;
    uv.x += time * 0.004;
    float c = cloudField(uv);
    float cover = smoothstep(0.50, 0.80, c);
    float band = smoothstep(0.012, 0.09, h) * (1.0 - smoothstep(0.55, 0.95, h) * 0.5);
    // light: sample towards the sun for edge lighting
    vec2 toSun = normalize(sunDir.xz) * -1.0;
    float c2 = cloudField(uv + vec2(toSun.x, toSun.y) * 0.07);
    float lit = clamp((c - c2) * 7.0 + 0.5, 0.0, 1.0);
    float rim = smoothstep(0.50, 0.66, c) * (1.0 - smoothstep(0.66, 0.9, c));
    float near = pow(sd, 1.5);
    vec3 shadowC = mix(vec3(0.20, 0.14, 0.42), vec3(0.34, 0.20, 0.50), smoothstep(0.0, 0.5, h));
    vec3 litC = mix(vec3(1.0, 0.45, 0.28), vec3(1.0, 0.72, 0.38), near);
    vec3 under = mix(vec3(0.95, 0.38, 0.40), vec3(1.0, 0.62, 0.30), near);
    vec3 cc = mix(shadowC, litC, lit);
    cc = mix(cc, under, (1.0 - lit) * 0.35 * smoothstep(0.0, 0.5, c));
    cc += vec3(1.0, 0.7, 0.4) * rim * 0.5 * (0.4 + near);
    cc = mix(cc, mix(vec3(0.75, 0.5, 0.8), vec3(1.0, 0.6, 0.45), near), (1.0 - smoothstep(0.0, 0.15, h)) * 0.55);
    col = mix(col, cc, cover * band * 0.94);
    // thin cirrus
    float ci = fbm(uv * vec2(0.5, 3.2) + 20.0);
    float cirrus = smoothstep(0.55, 0.85, ci) * smoothstep(0.1, 0.5, h) * 0.25;
    col += mix(vec3(0.5,0.3,0.6), vec3(1.0,0.5,0.4), near) * cirrus;
  }
  gl_FragColor = vec4(col, 1.0);
}`;

export function createSky() {
  const mat = new THREE.ShaderMaterial({
    vertexShader: vert, fragmentShader: frag,
    uniforms: { sunDir: { value: SUN_DIR.clone() }, time: { value: 0 } },
    side: THREE.BackSide, depthWrite: false, depthTest: true, fog: false,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 64, 32), mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = -1000;
  return { mesh, mat };
}

/** god-ray fan + sun flare (additive, occluded by the mountains) */
export function createSunRays() {
  const { c, ctx } = makeCanvas(1024, 1024);
  const r = rng(5);
  ctx.translate(512, 512);
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 70; i++) {
    const a = r() * Math.PI * 2;
    const w = 0.006 + r() * 0.025;
    const len = 300 + r() * 212;
    const g = ctx.createLinearGradient(0, 0, Math.cos(a) * len, Math.sin(a) * len);
    g.addColorStop(0, `rgba(255,200,130,${0.10 + r() * 0.14})`);
    g.addColorStop(1, 'rgba(255,140,90,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(Math.cos(a - w) * len, Math.sin(a - w) * len);
    ctx.lineTo(Math.cos(a + w) * len, Math.sin(a + w) * len);
    ctx.fill();
  }
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 512);
  g.addColorStop(0, 'rgba(255,230,180,0.9)');
  g.addColorStop(0.08, 'rgba(255,190,110,0.35)');
  g.addColorStop(0.4, 'rgba(255,120,80,0.08)');
  g.addColorStop(1, 'rgba(255,100,80,0)');
  ctx.fillStyle = g; ctx.fillRect(-512, -512, 1024, 1024);
  const tex = canvasTex(c);
  const m = new THREE.Mesh(
    new THREE.PlaneGeometry(1, 1),
    new THREE.MeshBasicMaterial({ map: tex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, opacity: 0.45 })
  );
  m.scale.setScalar(3600);
  m.position.copy(SUN_DIR).multiplyScalar(5200);
  m.lookAt(0, 0, 0);
  m.renderOrder = 5;
  return m;
}
