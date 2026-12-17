// Photorealistic Cinematic Combat VFX Engine (RE Engine / Street Fighter 6 / Tekken 8 style).
// Zero cartoon outlines, zero cel-shading, zero blurry bokeh blobs:
// - Lit granular fBM volumetric dust billows + physical 3D concrete debris
// - Fresnel compressed-air shockwaves with chromatic dispersion + vibrant SF6 friction sparks + real dynamic PointLight flash
// - Translucent turbulent air-shear trails along real limb trajectories
// - Realistic arterial blood mist + wet specular ballistic droplets + organic wet PBR floor decals + severed head physics
import * as THREE from "three";
import { Region } from "./match";

const rnd = (a = 0, b = 1) => a + Math.random() * (b - a);
const UP = new THREE.Vector3(0, 1, 0);
const ZAXIS = new THREE.Vector3(0, 0, 1);
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();
const _v = new THREE.Vector3();
const _c = new THREE.Color();

// ---------------------------------------------------------------- Realistic wet organic blood splatter decal texture
function makeRealisticBloodDecalTex(): THREE.CanvasTexture {
  const s = 512;
  const cv = document.createElement("canvas");
  cv.width = cv.height = s;
  const c = cv.getContext("2d")!;
  c.clearRect(0, 0, s, s);
  const cx = s * 0.5, cy = s * 0.5;

  // Outer translucent arterial stain halo
  const halo = c.createRadialGradient(cx, cy, s * 0.04, cx, cy, s * 0.42);
  halo.addColorStop(0, "rgba(72, 3, 7, 0.72)");
  halo.addColorStop(0.55, "rgba(56, 2, 6, 0.44)");
  halo.addColorStop(0.85, "rgba(38, 1, 4, 0.16)");
  halo.addColorStop(1, "rgba(24, 0, 2, 0)");
  c.fillStyle = halo;
  c.beginPath();
  c.arc(cx, cy, s * 0.42, 0, Math.PI * 2);
  c.fill();

  // Organic irregular coagulated puddle core with wet arterial rim
  const gr = c.createRadialGradient(cx - s * 0.03, cy - s * 0.03, s * 0.015, cx, cy, s * 0.30);
  gr.addColorStop(0, "rgba(22, 1, 3, 0.97)");
  gr.addColorStop(0.42, "rgba(68, 3, 8, 0.94)");
  gr.addColorStop(0.76, "rgba(96, 5, 11, 0.78)");
  gr.addColorStop(0.92, "rgba(44, 2, 5, 0.38)");
  gr.addColorStop(1, "rgba(28, 0, 2, 0)");
  c.fillStyle = gr;
  c.beginPath();
  for (let i = 0; i <= 32; i++) {
    const a = (i / 32) * Math.PI * 2;
    const r = s * (0.20 + 0.075 * Math.sin(a * 3 + 0.4) + 0.055 * Math.cos(a * 7 - 1.1) + 0.03 * Math.sin(a * 11) + rnd(-0.025, 0.035));
    const x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r;
    if (i === 0) c.moveTo(x, y); else c.lineTo(x, y);
  }
  c.closePath();
  c.fill();

  // Directional velocity impact streaks & fine arterial satellite droplets
  for (let i = 0; i < 64; i++) {
    const ang = rnd(0, Math.PI * 2);
    const dist = rnd(s * 0.13, s * 0.47);
    const isStreak = i < 20;
    const rx = isStreak ? rnd(7, 22) : rnd(2.2, 9.5);
    const ry = isStreak ? rnd(1.6, 4.4) : rx * rnd(0.32, 0.78);
    c.save();
    c.translate(cx + Math.cos(ang) * dist, cy + Math.sin(ang) * dist);
    c.rotate(ang);
    c.fillStyle = i % 4 === 0 ? "rgba(108, 6, 12, 0.88)" : i % 2 === 0 ? "rgba(62, 3, 7, 0.92)" : "rgba(32, 1, 4, 0.95)";
    c.beginPath();
    c.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    c.fill();
    c.restore();
  }

  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

// ---------------------------------------------------------------- 1. Photorealistic Lit Granular Dust Billow Shader (ZERO cartoon ink!)
const RealisticDustMatBase = () =>
  new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uProg: { value: 0 },
      uLitCol: { value: new THREE.Color(0xcabca8) },
      uShadCol: { value: new THREE.Color(0x302b26) },
      uAlpha: { value: 0.46 },
      uSeed: { value: 0 },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
    `,
    fragmentShader: `
      varying vec2 vUv;
      uniform float uProg;
      uniform vec3 uLitCol;
      uniform vec3 uShadCol;
      uniform float uAlpha;
      uniform float uSeed;
      float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 p){
        vec2 i = floor(p), f = fract(p);
        vec2 u = f*f*(3.0-2.0*f);
        return mix(mix(hash(i), hash(i+vec2(1.,0.)), u.x),
                   mix(hash(i+vec2(0.,1.)), hash(i+vec2(1.,1.)), u.x), u.y);
      }
      float fbm(vec2 p){
        float v = 0.0, a = 0.52;
        for(int i=0;i<5;i++){ v += a * noise(p); p *= 2.12; a *= 0.48; }
        return v;
      }
      void main(){
        vec2 p = vUv * 2.0 - 1.0;
        float r = length(p * vec2(0.92, 1.08));
        if (r > 1.0) discard;
        vec2 q = vUv * 3.8 + vec2(uSeed * 5.3 - uProg * 0.85, uSeed * 2.9 - uProg * 0.45);
        float n = fbm(q);
        // Directional derivative normal lighting (realistic volumetric cloud shading — zero outline!)
        float nL = fbm(q + vec2(-0.18, 0.24));
        float light = clamp(0.52 + (n - nL) * 2.4 + vUv.y * 0.35, 0.0, 1.0);
        // Fine sparkling dust grains
        float grains = smoothstep(0.76, 0.94, noise(vUv * 26.0 + uSeed * 11.0)) * 0.28;
        float falloff = pow(max(0.0, 1.0 - r), 1.45);
        float density = smoothstep(0.16, 0.78, n * 1.15 * falloff + grains * falloff);
        float lifeFade = sin(min(1.0, uProg * 4.5) * 1.5707) * (1.0 - smoothstep(0.28, 1.0, uProg));
        float a = density * lifeFade * uAlpha;
        if (a < 0.01) discard;
        vec3 col = mix(uShadCol, uLitCol, light) + vec3(grains * 0.22);
        gl_FragColor = vec4(col, a);
      }
    `,
  });

// ---------------------------------------------------------------- 2. Realistic Compressed-Air Fresnel & SF6 Energy Ring (controlled brightness, ZERO blowout!)
const RealisticShockMatBase = () =>
  new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uProg: { value: 0 },
      uColPrimary: { value: new THREE.Color(0xe67220) },
      uColSecondary: { value: new THREE.Color(0xb81626) },
      uIntensity: { value: 0.68 },
      uSeed: { value: 0 },
    },
    vertexShader: `
      varying vec2 vUv;
      void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
    `,
    fragmentShader: `
      varying vec2 vUv;
      uniform float uProg;
      uniform vec3 uColPrimary;
      uniform vec3 uColSecondary;
      uniform float uIntensity;
      uniform float uSeed;
      void main(){
        vec2 p = vUv * 2.0 - 1.0;
        float r = length(p);
        if (r > 1.0 || r < 0.05) discard;
        float ang = atan(p.y, p.x);
        float turb = sin(ang * 12.0 + uSeed * 4.0) * 0.025 + sin(ang * 27.0 - uProg * 8.0) * 0.015;
        float rad = mix(0.18, 0.88, 1.0 - pow(1.0 - uProg, 2.2)) + turb;
        float w = mix(0.14, 0.032, uProg);
        float rRing = exp(-pow((r - (rad + 0.013)) / w, 2.0));
        float gRing = exp(-pow((r - rad) / w, 2.0));
        float bRing = exp(-pow((r - (rad - 0.013)) / w, 2.0));
        float rays = pow(abs(sin(ang * 18.0 + uSeed * 7.0)), 8.0) * exp(-pow((r - rad * 0.92) / (w * 2.0), 2.0));
        float fade = (1.0 - smoothstep(0.22, 1.0, uProg)) * uIntensity;
        vec3 airPrism = vec3(rRing, gRing, bRing) * vec3(0.88, 0.84, 0.82);
        vec3 col = mix(uColSecondary, uColPrimary, clamp(gRing + rays * 0.45, 0.0, 1.0)) * (gRing * 0.65 + rays * 0.45) + airPrism * 0.28;
        float a = clamp(max(gRing, rays * 0.6) * fade, 0.0, 0.85);
        if (a < 0.01) discard;
        gl_FragColor = vec4(col * fade, a);
      }
    `,
  });

// ---------------------------------------------------------------- 3. Fluidly Dissipating Turbulent Air-Wake Trail (organic fBM advection & soft dissolve — zero glare!)
const AirShearMatBase = () =>
  new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.NormalBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uProg: { value: 0 },
      uSeed: { value: 0 },
      uTint: { value: new THREE.Color(0xc2cedc) },
      uHeat: { value: new THREE.Color(0xd96424) },
      uHeatMix: { value: 0.0 },
    },
    vertexShader: `
      varying vec2 vUv;
      void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
    `,
    fragmentShader: `
      varying vec2 vUv;
      uniform float uProg;
      uniform float uSeed;
      uniform vec3 uTint;
      uniform vec3 uHeat;
      uniform float uHeatMix;
      float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 p){
        vec2 i = floor(p), f = fract(p);
        vec2 u = f*f*(3.0-2.0*f);
        return mix(mix(hash(i), hash(i+vec2(1.,0.)), u.x),
                   mix(hash(i+vec2(0.,1.)), hash(i+vec2(1.,1.)), u.x), u.y);
      }
      float fbm(vec2 p){
        float v = 0.0, a = 0.55;
        for(int i=0;i<4;i++){ v += a * noise(p); p *= 2.15; a *= 0.48; }
        return v;
      }
      void main(){
        // Advect turbulent air currents smoothly forward along the strike path as it expands and dissipates
        float flowX = vUv.x * 3.6 - uProg * 2.1 + uSeed * 4.3;
        float flowY = (vUv.y - 0.5) * 4.2 + uSeed * 2.7;
        float curl = (fbm(vec2(flowX, flowY)) - 0.5) * (0.14 + uProg * 0.36);
        float along = smoothstep(0.0, 0.18, vUv.x) * (1.0 - smoothstep(0.32, 1.0, vUv.x));
        float spread = mix(0.11, 0.24, uProg);
        float dy = abs((vUv.y - 0.5) + curl);
        float core = exp(-pow(dy / spread, 2.0));
        float wisp1 = exp(-pow(abs((vUv.y - 0.30) + curl * 1.25) / (spread * 0.65), 2.0)) * 0.55;
        float wisp2 = exp(-pow(abs((vUv.y - 0.70) - curl * 1.25) / (spread * 0.65), 2.0)) * 0.55;
        // Organic turbulent break-up as the wind dissipates into thin wisps
        float turb = fbm(vec2(flowX * 1.45, (vUv.y + curl) * 5.5));
        float dissolve = smoothstep(uProg * 0.88 - 0.12, uProg * 0.88 + 0.42, turb * 1.18);
        float entry = smoothstep(0.0, 0.1, uProg);
        float tailFade = pow(max(0.0, 1.0 - uProg), 1.45);
        float a = (core + wisp1 + wisp2) * along * dissolve * entry * tailFade * (0.28 + uHeatMix * 0.16);
        if (a < 0.008) discard;
        vec3 col = mix(uTint, uHeat, uHeatMix * (1.0 - uProg * 0.7) * smoothstep(0.0, 0.65, 1.0 - vUv.x));
        gl_FragColor = vec4(col, a);
      }
    `,
  });

// ---------------------------------------------------------------- 4. Organic Whipping Fluid Blood Splash Ribbon Shader (ZERO round mist/shiny spheres — matte crimson tendrils & holes!)
const BloodSplashMatBase = () =>
  new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uProg: { value: 0 },
      uSeed: { value: 0 },
      uAlpha: { value: 0.92 },
    },
    vertexShader: `
      varying vec2 vUv;
      void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
    `,
    fragmentShader: `
      varying vec2 vUv;
      uniform float uProg;
      uniform float uSeed;
      uniform float uAlpha;
      float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 p){
        vec2 i = floor(p), f = fract(p);
        vec2 u = f*f*(3.0-2.0*f);
        return mix(mix(hash(i), hash(i+vec2(1.,0.)), u.x),
                   mix(hash(i+vec2(0.,1.)), hash(i+vec2(1.,1.)), u.x), u.y);
      }
      float fbm(vec2 p){
        return noise(p)*0.56 + noise(p*2.07 + 1.3)*0.29 + noise(p*4.13 - 2.1)*0.15;
      }
      void main(){
        // Directional streak coordinate along +X (u grows from origin 0 -> whipping tip 1)
        float u = vUv.x;
        float v = (vUv.y - 0.5) * 2.0;
        // Stretch lengthwise and curve randomly along flow as splash evolves
        float arch = sin(u * 4.4 + uSeed * 6.28) * (0.28 + 0.35 * sin(uSeed * 19.3)) * pow(u, 0.75);
        float stretchU = u * (0.72 + uProg * 0.65);

        float n1 = fbm(vec2(stretchU * 3.8 + uSeed * 4.1, (v + arch) * 2.6 + uSeed * 7.3));
        float n2 = fbm(vec2(stretchU * 8.4 - uSeed * 5.7, (v + arch) * 6.2 - uProg * 1.4));

        // Whipping cone silhouette: thick rupture near strike origin, branching irregular tendrils toward tips!
        float coneWidth = mix(0.24, 0.94, pow(u, 0.62));
        float distFromRibbon = abs(v + arch) / max(0.10, coneWidth);
        float edgeMask = 1.0 - smoothstep(0.18, 1.05, distFromRibbon + (n1 - 0.5) * 0.85);
        float tailTaper = smoothstep(0.0, 0.08, u) * (1.0 - smoothstep(0.68, 1.0, u));

        // Web-like fluid fenestrations / holes inside the splash sheet (Ref 3) + razor thin tendrils (Ref 2)
        float webHoles = smoothstep(0.38, 0.64, n2);
        float tendril = smoothstep(0.46, 0.72, n1 * 0.7 + n2 * 0.55) * (1.0 - distFromRibbon * 0.55);
        float rawShape = edgeMask * tailTaper * (webHoles * 0.65 + tendril * 0.75);

        // Wear/stretch/erode out over lifetime so strands break into drifting droplets (zero circular fade!)
        float erode = rawShape - smoothstep(0.18, 1.0, uProg) * 0.48 - smoothstep(0.55, 1.0, uProg) * u * 0.25;
        float mask = smoothstep(0.18, 0.22, erode);
        if (mask < 0.02) discard;

        // Matte deep crimson & dark venous ink-blood tones (zero white highlights or shine!)
        vec3 darkVenous = vec3(0.18, 0.008, 0.012);
        vec3 richCrimson = vec3(0.58, 0.028, 0.036);
        vec3 col = mix(darkVenous, richCrimson, clamp(n1 * 1.25 - u * 0.22, 0.0, 1.0));
        gl_FragColor = vec4(col, mask * uAlpha * (1.0 - smoothstep(0.72, 1.0, uProg)));
      }
    `,
  });

// ---------------------------------------------------------------- 5. Anime Sumi-e Calligraphy Ink Slash Arc Shader (dry-brush black ink + crimson highlight)
const InkSlashMatBase = () =>
  new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.NormalBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uProg: { value: 0 },
      uSeed: { value: 0 },
      uCrimson: { value: 0.45 },
    },
    vertexShader: `
      varying vec2 vUv;
      void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
    `,
    fragmentShader: `
      varying vec2 vUv;
      uniform float uProg;
      uniform float uSeed;
      uniform float uCrimson;
      float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 p){
        vec2 i = floor(p), f = fract(p);
        vec2 u = f*f*(3.0-2.0*f);
        return mix(mix(hash(i), hash(i+vec2(1.,0.)), u.x),
                   mix(hash(i+vec2(0.,1.)), hash(i+vec2(1.,1.)), u.x), u.y);
      }
      void main(){
        vec2 p = vUv * 2.0 - 1.0;
        float r = length(p);
        float ang = atan(p.y, p.x); // -PI .. PI
        float arcSpan = 1.65;
        float angNorm = (ang + arcSpan) / (2.0 * arcSpan);
        if (angNorm < 0.0 || angNorm > 1.0 || r > 1.0) discard;
        // Dry-brush bristle texture along arc
        float bristles = noise(vec2(angNorm * 14.0 + uSeed, r * 26.0));
        float targetR = 0.66 + sin(angNorm * 3.14159) * 0.14;
        float thick = mix(0.03, 0.16, sin(angNorm * 3.14159)) * (1.0 - uProg * 0.55);
        float distR = abs(r - targetR);
        float brush = smoothstep(thick, thick * 0.18, distR + (bristles - 0.5) * 0.075);
        // Ink splatter flecks near outer edge
        float flecks = smoothstep(0.76, 0.94, noise(vUv * 22.0 + uSeed * 5.0)) * smoothstep(0.32, 0.06, distR);
        float wipe = smoothstep(uProg * 0.92 - 0.08, uProg * 0.92 + 0.18, angNorm) * (1.0 - smoothstep(0.45, 1.0, uProg));
        float a = clamp((brush * 0.92 + flecks * 0.65) * wipe, 0.0, 0.94);
        if (a < 0.03) discard;
        // Deep sumi-e ink core with crisp crimson anime rim edge
        float rim = smoothstep(thick * 0.35, thick * 0.9, distR) * uCrimson;
        vec3 col = mix(vec3(0.035, 0.032, 0.045), vec3(0.84, 0.12, 0.16), clamp(rim * 1.4, 0.0, 1.0));
        gl_FragColor = vec4(col, a);
      }
    `,
  });

// ---------------------------------------------------------------- 6. Fluidly Dissipating Dry-Brush & Motion Hatching Streak Shader
// Curled domain-warped FBM erosion makes every brushstroke evaporate smoothly like ink-smoke in moving air (NEVER rigid/hard!)
// uStyle 0 = Airy translucent ivory wind-brush smear
// uStyle 1 = Sumi-e fluid black ink calligraphy sweep with optional crimson edge (combo / spin only!)
// uStyle 2 = Softly dissipating manga parallel speed hatching lines
const BrushStreakMatBase = () =>
  new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.NormalBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uProg: { value: 0 },
      uSeed: { value: 0 },
      uStyle: { value: 0 },
      uAccent: { value: new THREE.Color(0xc81e24) },
      uAccentMix: { value: 0.0 },
    },
    vertexShader: `
      varying vec2 vUv;
      void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
    `,
    fragmentShader: `
      varying vec2 vUv;
      uniform float uProg;
      uniform float uSeed;
      uniform float uStyle;
      uniform vec3 uAccent;
      uniform float uAccentMix;
      float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 p){
        vec2 i = floor(p), f = fract(p);
        vec2 u = f*f*(3.0-2.0*f);
        return mix(mix(hash(i), hash(i+vec2(1.,0.)), u.x),
                   mix(hash(i+vec2(0.,1.)), hash(i+vec2(1.,1.)), u.x), u.y);
      }
      float fbm(vec2 p){
        float v = 0.0, a = 0.55;
        for(int i=0;i<4;i++){ v += a * noise(p); p *= 2.12; a *= 0.48; }
        return v;
      }
      void main(){
        // Fluid curling advection as stroke ages so ink/wind disperses organically into air wisps!
        float advX = vUv.x * 3.8 - uProg * 2.4 + uSeed * 3.7;
        float advY = (vUv.y - 0.5) * 4.5 + uSeed * 1.9;
        float curl = (fbm(vec2(advX, advY)) - 0.5) * (0.08 + uProg * 0.34);
        float curve = sin(vUv.x * 3.14159) * (uStyle < 1.5 ? 0.13 : 0.03);
        float y = (vUv.y - 0.5) - curve + curl;

        // Soft feathered horizontal & life dissipation envelope
        float taper = pow(max(0.001, sin(vUv.x * 3.14159)), 0.78);
        float along = smoothstep(0.0, 0.22, vUv.x) * (1.0 - smoothstep(0.48, 1.0, vUv.x));
        float turb = fbm(vec2(advX * 1.35, (vUv.y + curl) * 5.2));
        // Progressive fluid dissolve from tail -> tip & outer tendrils
        float tailErode = smoothstep(uProg * 1.05 - 0.28, uProg * 1.05 + 0.38, vUv.x * 0.55 + turb * 0.78);
        float lifeFade = smoothstep(0.0, 0.10, uProg) * pow(max(0.0, 1.0 - uProg), 1.35);

        if (uStyle > 1.5) {
          float lines = sin(y * 84.0 + uSeed * 6.0);
          float sharp = smoothstep(0.52, 0.90, lines);
          float env = smoothstep(0.46 * taper, 0.05, abs(y));
          float a = sharp * env * along * tailErode * lifeFade * 0.66;
          if (a < 0.015) discard;
          gl_FragColor = vec4(vec3(0.04, 0.036, 0.05), a);
          return;
        }

        // Soft feathered dry-brush bristles that widen & dissolve into airy smoke wisps
        float bristles = fbm(vec2(vUv.x * 4.2 - uProg * 1.6 + uSeed, y * 24.0 + uSeed * 2.5));
        float fineFibers = noise(vec2(vUv.x * 10.0 - uProg * 2.8, y * 52.0));
        float halfW = mix(uStyle < 0.5 ? 0.22 : 0.25, 0.38, uProg) * taper;
        float distY = abs(y);
        float core = exp(-pow(distY / max(0.025, halfW * 0.68), 2.0));
        float wisps = smoothstep(0.24, 0.76, bristles * 0.72 + fineFibers * 0.42);
        float flecks = smoothstep(0.78, 0.96, noise(vec2(advX * 4.5, y * 18.0))) * smoothstep(0.42, 0.08, distY) * (1.0 - uProg * 0.65);
        float a = clamp((core * wisps * 0.88 + flecks * 0.45) * along * tailErode * lifeFade, 0.0, 0.86);
        if (a < 0.012) discard;

        if (uStyle < 0.5) {
          vec3 smearCol = mix(vec3(0.92, 0.91, 0.88), uAccent, uAccentMix * 0.25);
          gl_FragColor = vec4(smearCol, a * 0.56);
        } else {
          float edgeRim = smoothstep(halfW * 0.28, halfW * 0.95, distY) * uAccentMix;
          vec3 sumiCol = mix(vec3(0.032, 0.028, 0.042), uAccent, clamp(edgeRim * 1.25, 0.0, 1.0));
          gl_FragColor = vec4(sumiCol, a * 0.78);
        }
      }
    `,
  });

// ---------------------------------------------------------------- 7. Translucent Backlit Exhaled Mouth Breath Vapor Shader
const MouthVaporMatBase = () =>
  new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.NormalBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uProg: { value: 0 },
      uSeed: { value: 0 },
      uAlpha: { value: 0.42 },
    },
    vertexShader: `
      varying vec2 vUv;
      void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
    `,
    fragmentShader: `
      varying vec2 vUv;
      uniform float uProg;
      uniform float uSeed;
      uniform float uAlpha;
      float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 p){
        vec2 i = floor(p), f = fract(p);
        vec2 u = f*f*(3.0-2.0*f);
        return mix(mix(hash(i), hash(i+vec2(1.,0.)), u.x),
                   mix(hash(i+vec2(0.,1.)), hash(i+vec2(1.,1.)), u.x), u.y);
      }
      float fbm(vec2 p){
        float v = 0.0, a = 0.55;
        for(int i=0;i<4;i++){ v += a * noise(p); p *= 2.08; a *= 0.48; }
        return v;
      }
      void main(){
        vec2 p = vUv * 2.0 - 1.0;
        float r = length(p * vec2(0.88, 1.12));
        if (r > 1.0) discard;
        // Soft rising curling wisp (matches cold dojo morning air / Oni breath vapor)
        vec2 q = vUv * 3.4 + vec2(uSeed * 4.7 - uProg * 0.55, -uProg * 1.15 + uSeed * 2.3);
        float wisp = fbm(q + vec2(fbm(q * 1.3) * 0.45, 0.0));
        float softRad = pow(max(0.0, 1.0 - r), 1.55);
        float density = smoothstep(0.24, 0.80, wisp * 1.25 * softRad);
        float life = smoothstep(0.0, 0.16, uProg) * (1.0 - smoothstep(0.32, 1.0, uProg));
        float a = density * life * uAlpha;
        if (a < 0.008) discard;
        // Backlit sunset ivory-warm breath mist
        vec3 col = mix(vec3(0.84, 0.86, 0.90), vec3(1.00, 0.95, 0.86), clamp(vUv.y * 0.6 + wisp * 0.45, 0.0, 1.0));
        gl_FragColor = vec4(col, a);
      }
    `,
  });

// ---------------------------------------------------------------- Pools
interface DustSlot { mesh: THREE.Mesh; mat: THREE.ShaderMaterial; vel: THREE.Vector3; life: number; max: number; s0: THREE.Vector3; grow: number; rotZ: number; }
interface ShockSlot { mesh: THREE.Mesh; mat: THREE.ShaderMaterial; vel: THREE.Vector3; life: number; max: number; s0: number; s1: number; spin: number; }
interface TrailSlot { mesh: THREE.Mesh; mat: THREE.ShaderMaterial; vel: THREE.Vector3; s0: THREE.Vector3; driftRot: number; life: number; max: number; }
interface MistSlot { mesh: THREE.Mesh; mat: THREE.ShaderMaterial; vel: THREE.Vector3; life: number; max: number; s0: number; stretch: number; }
interface InkSlot { mesh: THREE.Mesh; mat: THREE.ShaderMaterial; vel: THREE.Vector3; life: number; max: number; s0: number; s1: number; spin: number; }
interface BrushSlot { mesh: THREE.Mesh; mat: THREE.ShaderMaterial; vel: THREE.Vector3; s0: THREE.Vector3; driftRot: number; life: number; max: number; }
interface VaporSlot { mesh: THREE.Mesh; mat: THREE.ShaderMaterial; vel: THREE.Vector3; s0: THREE.Vector3; rotZ: number; life: number; max: number; }
interface InkDropSlot { pos: THREE.Vector3; vel: THREE.Vector3; life: number; max: number; size: number; crimson: number; }
interface DebrisSlot { pos: THREE.Vector3; vel: THREE.Vector3; rot: THREE.Euler; angV: THREE.Vector3; scale: THREE.Vector3; life: number; max: number; }
interface SparkSlot { pos: THREE.Vector3; vel: THREE.Vector3; life: number; max: number; len: number; thick: number; col: THREE.Color; grav: number; }
interface BloodSlot { pos: THREE.Vector3; vel: THREE.Vector3; spin: number; curlSeed: number; life: number; max: number; size: number; dark: number; }

export class CombatVFX {
  group = new THREE.Group();
  hitLight: THREE.PointLight;
  private hitLightT = 0;
  private hitLightMax = 0.14;
  private hitLightPeak = 12;

  private dustPool: DustSlot[] = [];
  private dustI = 0;
  private shockPool: ShockSlot[] = [];
  private shockI = 0;
  private trailPool: TrailSlot[] = [];
  private trailI = 0;
  private mistPool: MistSlot[] = [];
  private mistI = 0;
  private inkPool: InkSlot[] = [];
  private inkI = 0;
  private brushPool: BrushSlot[] = [];
  private brushI = 0;
  private vaporPool: VaporSlot[] = [];
  private vaporI = 0;

  private inkDropMesh: THREE.InstancedMesh;
  private inkDrops: InkDropSlot[] = [];
  private inkDropI = 0;

  private debrisMesh: THREE.InstancedMesh;
  private debris: DebrisSlot[] = [];
  private debrisI = 0;

  private sparkMesh: THREE.InstancedMesh;
  private sparks: SparkSlot[] = [];
  private sparkI = 0;

  private bloodMesh: THREE.InstancedMesh;
  private blood: BloodSlot[] = [];
  private bloodI = 0;

  private decals: THREE.Mesh[] = [];
  private decalI = 0;

  // Severed head physics object (fatal cinematic decapitation)
  severedHead: THREE.Group;
  private headSkinMat: THREE.MeshStandardMaterial;
  private headActive = false;
  private headVel = new THREE.Vector3();
  private headAng = new THREE.Vector3();
  private headTrailT = 0;
  private headBounces = 0;
  private fountainT = 0;
  private fountainFighterIdx = -1;

  constructor(scene: THREE.Scene) {
    scene.add(this.group);

    // Real dynamic SF6/RE-Engine Impact PointLight (controlled intensity — zero white blowout!)
    this.hitLight = new THREE.PointLight(0xff8a30, 0, 4.2, 2.0);
    this.group.add(this.hitLight);

    // 1. Photorealistic Lit Granular Dust Billows (52 pooled)
    const dustGeo = new THREE.PlaneGeometry(1, 1);
    dustGeo.translate(0, 0.35, 0);
    for (let i = 0; i < 52; i++) {
      const mat = RealisticDustMatBase();
      const mesh = new THREE.Mesh(dustGeo, mat);
      mesh.visible = false;
      mesh.renderOrder = 8;
      this.group.add(mesh);
      this.dustPool.push({ mesh, mat, vel: new THREE.Vector3(), life: 0, max: 1, s0: new THREE.Vector3(1, 1, 1), grow: 1.8, rotZ: 0 });
    }

    // 2. Fresnel Optical Air-Shock Rings (20 pooled)
    const ringGeo = new THREE.PlaneGeometry(1, 1);
    for (let i = 0; i < 20; i++) {
      const mat = RealisticShockMatBase();
      const mesh = new THREE.Mesh(ringGeo, mat);
      mesh.visible = false;
      mesh.renderOrder = 14;
      this.group.add(mesh);
      this.shockPool.push({ mesh, mat, vel: new THREE.Vector3(), life: 0, max: 1, s0: 0.3, s1: 2.2, spin: 0 });
    }

    // 3. Fluidly Dissipating Air-Wake Limb Trails (48 pooled)
    const trGeo = new THREE.PlaneGeometry(1, 1);
    for (let i = 0; i < 48; i++) {
      const mat = AirShearMatBase();
      const mesh = new THREE.Mesh(trGeo, mat);
      mesh.visible = false;
      mesh.renderOrder = 12;
      this.group.add(mesh);
      this.trailPool.push({ mesh, mat, vel: new THREE.Vector3(), s0: new THREE.Vector3(1, 1, 1), driftRot: 0, life: 0, max: 1 });
    }

    // 4. Organic Matte Fluid Blood Splash Sheets (36 pooled — curved tendrils, zero round mist!)
    const mistGeo = new THREE.PlaneGeometry(1, 0.72);
    mistGeo.translate(0.42, 0, 0);
    for (let i = 0; i < 36; i++) {
      const mat = BloodSplashMatBase();
      const mesh = new THREE.Mesh(mistGeo, mat);
      mesh.visible = false;
      mesh.renderOrder = 11;
      this.group.add(mesh);
      this.mistPool.push({ mesh, mat, vel: new THREE.Vector3(), life: 0, max: 1, s0: 0.4, stretch: 1.8 });
    }

    // 4b. Anime Sumi-e Ink Slash Arcs (20 pooled — crisp Japanese brush strokes on strikes & impacts)
    const inkGeo = new THREE.PlaneGeometry(1, 1);
    for (let i = 0; i < 20; i++) {
      const mat = InkSlashMatBase();
      const mesh = new THREE.Mesh(inkGeo, mat);
      mesh.visible = false;
      mesh.renderOrder = 16;
      this.group.add(mesh);
      this.inkPool.push({ mesh, mat, vel: new THREE.Vector3(), life: 0, max: 1, s0: 0.5, s1: 1.4, spin: 0 });
    }

    // 4c. Manga Dry-Brush Motion Smears, Sumi-e Sweeps & Speed Hatching Streaks (36 pooled)
    const brushGeo = new THREE.PlaneGeometry(1, 1);
    for (let i = 0; i < 36; i++) {
      const mat = BrushStreakMatBase();
      const mesh = new THREE.Mesh(brushGeo, mat);
      mesh.visible = false;
      mesh.renderOrder = 15;
      this.group.add(mesh);
      this.brushPool.push({ mesh, mat, vel: new THREE.Vector3(), s0: new THREE.Vector3(1, 1, 1), driftRot: 0, life: 0, max: 1 });
    }

    // 4d. Translucent Backlit Exhaled Mouth Breath Vapor (32 pooled)
    const vaporGeo = new THREE.PlaneGeometry(1, 1);
    for (let i = 0; i < 32; i++) {
      const mat = MouthVaporMatBase();
      const mesh = new THREE.Mesh(vaporGeo, mat);
      mesh.visible = false;
      mesh.renderOrder = 13;
      this.group.add(mesh);
      this.vaporPool.push({ mesh, mat, vel: new THREE.Vector3(), s0: new THREE.Vector3(1, 1, 1), rotZ: 0, life: 0, max: 1 });
    }

    // 4e. Stretched Calligraphy Ink/Blood Splatter Filaments (120 matte tapered blades — NO round spheres!)
    const idGeo = new THREE.ConeGeometry(0.008, 0.045, 4);
    idGeo.rotateX(Math.PI / 2);
    const idMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    this.inkDropMesh = new THREE.InstancedMesh(idGeo, idMat, 120);
    this.inkDropMesh.frustumCulled = false;
    this.inkDropMesh.renderOrder = 15;
    this.group.add(this.inkDropMesh);
    for (let i = 0; i < 120; i++) {
      this.inkDrops.push({ pos: new THREE.Vector3(0, -10, 0), vel: new THREE.Vector3(), life: 0, max: 1, size: 1, crimson: 0 });
      _m.makeScale(0, 0, 0);
      this.inkDropMesh.setMatrixAt(i, _m);
      this.inkDropMesh.setColorAt(i, _c.setHex(0x0a090d));
    }

    // 5. Realistic Concrete Gravel & Chunks (150 solid angular chips)
    const debGeo = new THREE.DodecahedronGeometry(0.032, 0);
    const debMat = new THREE.MeshStandardMaterial({ color: 0x625d56, roughness: 0.94, metalness: 0.04 });
    this.debrisMesh = new THREE.InstancedMesh(debGeo, debMat, 150);
    this.debrisMesh.frustumCulled = false;
    this.debrisMesh.castShadow = true;
    this.group.add(this.debrisMesh);
    for (let i = 0; i < 150; i++) {
      this.debris.push({ pos: new THREE.Vector3(0, -10, 0), vel: new THREE.Vector3(), rot: new THREE.Euler(), angV: new THREE.Vector3(), scale: new THREE.Vector3(1, 1, 1), life: 0, max: 1 });
      _m.makeScale(0, 0, 0);
      this.debrisMesh.setMatrixAt(i, _m);
    }

    // 6. Controlled SF6 Friction Sparks & Kinetic Shards (140 elongated hot sparks — crisp, non-blinding)
    const spkGeo = new THREE.BoxGeometry(0.008, 0.008, 1);
    const spkMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.78, depthWrite: false, blending: THREE.AdditiveBlending });
    this.sparkMesh = new THREE.InstancedMesh(spkGeo, spkMat, 140);
    this.sparkMesh.frustumCulled = false;
    this.sparkMesh.renderOrder = 15;
    this.group.add(this.sparkMesh);
    for (let i = 0; i < 140; i++) {
      this.sparks.push({ pos: new THREE.Vector3(0, -10, 0), vel: new THREE.Vector3(), life: 0, max: 1, len: 0.28, thick: 1, col: new THREE.Color(1, 0.7, 0.3), grav: 6 });
      _m.makeScale(0, 0, 0);
      this.sparkMesh.setMatrixAt(i, _m);
      this.sparkMesh.setColorAt(i, _c.setRGB(1, 0.7, 0.3));
    }

    // 7. Stretched Fluid Blood Filaments & Tendrils (340 matte tapered ribbons — ZERO round shiny balls!)
    const bldGeo = new THREE.ConeGeometry(0.009, 0.075, 4);
    bldGeo.rotateX(Math.PI / 2);
    const bldMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    this.bloodMesh = new THREE.InstancedMesh(bldGeo, bldMat, 340);
    this.bloodMesh.frustumCulled = false;
    this.bloodMesh.renderOrder = 11;
    this.group.add(this.bloodMesh);
    for (let i = 0; i < 340; i++) {
      this.blood.push({ pos: new THREE.Vector3(0, -10, 0), vel: new THREE.Vector3(), spin: 0, curlSeed: 0, life: 0, max: 1, size: 1, dark: 0 });
      _m.makeScale(0, 0, 0);
      this.bloodMesh.setMatrixAt(i, _m);
      this.bloodMesh.setColorAt(i, _c.setHex(0x4a0408));
    }

    // Matte wet arterial decals (roughness 0.72 eliminates bright white glare!)
    const bTex = makeRealisticBloodDecalTex();
    const dMat = new THREE.MeshStandardMaterial({
      map: bTex,
      transparent: true,
      depthWrite: false,
      roughness: 0.72,
      metalness: 0.02,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    const dGeo = new THREE.PlaneGeometry(1, 1);
    for (let i = 0; i < 110; i++) {
      const m = new THREE.Mesh(dGeo, dMat);
      m.rotation.x = -Math.PI / 2;
      m.position.y = 0.006 + i * 0.00006;
      m.visible = false;
      m.receiveShadow = true;
      this.group.add(m);
      this.decals.push(m);
    }

    // 9. Severed Head Physics Object
    this.severedHead = new THREE.Group();
    this.headSkinMat = new THREE.MeshStandardMaterial({ color: 0xc29276, roughness: 0.62, metalness: 0.03 });
    const cranium = new THREE.Mesh(new THREE.SphereGeometry(0.102, 18, 16), this.headSkinMat);
    cranium.scale.set(0.86, 1.14, 0.96);
    cranium.castShadow = true;
    const jaw = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.082, 0.126), this.headSkinMat);
    jaw.position.set(0, -0.074, 0.015);
    jaw.castShadow = true;
    const hair = new THREE.Mesh(new THREE.SphereGeometry(0.106, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.56), new THREE.MeshStandardMaterial({ color: 0x0b0a0b, roughness: 0.85 }));
    hair.scale.set(0.88, 1.12, 0.98);
    hair.position.y = 0.014;
    const neckStump = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.058, 0.045, 12), new THREE.MeshStandardMaterial({ color: 0x3b0206, roughness: 0.14, metalness: 0.1 }));
    neckStump.position.y = -0.115;
    this.severedHead.add(cranium, jaw, hair, neckStump);
    this.severedHead.visible = false;
    this.group.add(this.severedHead);
  }

  resetRound() {
    this.headActive = false;
    this.severedHead.visible = false;
    this.fountainT = 0;
    this.fountainFighterIdx = -1;
    this.hitLight.intensity = 0;
    for (const ik of this.inkPool) {
      ik.life = 0;
      ik.mesh.visible = false;
    }
    for (const br of this.brushPool) {
      br.life = 0;
      br.mesh.visible = false;
    }
    for (const vp of this.vaporPool) {
      vp.life = 0;
      vp.mesh.visible = false;
    }
    for (let i = 0; i < this.inkDrops.length; i++) {
      this.inkDrops[i].life = 0;
      _m.makeScale(0, 0, 0);
      this.inkDropMesh.setMatrixAt(i, _m);
    }
    this.inkDropMesh.instanceMatrix.needsUpdate = true;
    for (const d of this.decals) d.visible = false;
  }

  // ---- Emitters ----
  /** Emits a Manga dry-brush motion smear (0), Sumi-e black calligraphy sweep (1), or dark manga speed-hatching streak (2) */
  emitBrushStreak(
    p0: THREE.Vector3,
    p1: THREE.Vector3,
    vel: THREE.Vector3,
    style: 0 | 1 | 2,
    width: number,
    dur = 0.24,
    accentHex = 0xc81e24,
    accentMix = 0,
  ) {
    const seg = _v.copy(p1).sub(p0);
    const len = seg.length();
    if (len < 0.02) return;
    const slot = this.brushPool[this.brushI++ % this.brushPool.length];
    const mid = p0.clone().lerp(p1, 0.5);
    slot.mesh.position.copy(mid);
    slot.mesh.position.z += style === 1 ? 0.12 : 0.08;
    slot.mesh.rotation.set(rnd(-0.08, 0.08), rnd(-0.12, 0.12), Math.atan2(seg.y, seg.x));
    slot.s0.set(Math.max(0.36, len * 2.55), width, 1);
    slot.mesh.scale.copy(slot.s0);
    slot.mesh.visible = true;
    slot.vel.copy(vel).multiplyScalar(0.14);
    slot.driftRot = (Math.sign(vel.x) || 1) * rnd(0.2, 0.65);
    slot.max = dur;
    slot.life = dur;
    slot.mat.uniforms.uProg.value = 0;
    slot.mat.uniforms.uSeed.value = rnd(0, 100);
    slot.mat.uniforms.uStyle.value = style;
    slot.mat.uniforms.uAccent.value.setHex(accentHex);
    slot.mat.uniforms.uAccentMix.value = accentMix;
  }

  /** Emits flying SF6/Sumi-e black & crimson calligraphy ink splatter droplets */
  emitInkDrops(pos: THREE.Vector3, dir: THREE.Vector3, count: number, speed: number, crimsonChance = 0.22) {
    for (let i = 0; i < count; i++) {
      const slot = this.inkDrops[this.inkDropI++ % this.inkDrops.length];
      slot.pos.copy(pos).add(new THREE.Vector3(rnd(-0.08, 0.08), rnd(-0.08, 0.08), rnd(-0.05, 0.08)));
      slot.vel.copy(dir).multiplyScalar(rnd(0.45, 1.35) * speed).add(new THREE.Vector3(rnd(-2.2, 2.2), rnd(-0.6, 2.1), rnd(-1.4, 1.4)));
      slot.max = rnd(0.22, 0.48);
      slot.life = slot.max;
      slot.size = rnd(0.55, 1.85);
      slot.crimson = Math.random() < crimsonChance ? 1 : 0;
    }
  }

  /** Emits backlit curling translucent breath vapor right from a fighter's mouth during deep breathing exhale */
  emitMouthVapor(pos: THREE.Vector3, faceDir: number, strength = 1.0) {
    const slot = this.vaporPool[this.vaporI++ % this.vaporPool.length];
    slot.mesh.position.set(
      pos.x + faceDir * rnd(0.01, 0.04),
      pos.y + rnd(-0.015, 0.015),
      pos.z + rnd(-0.02, 0.03),
    );
    slot.mesh.rotation.set(0, rnd(-0.18, 0.18), rnd(-0.35, 0.35));
    const baseS = rnd(0.14, 0.22) * (0.75 + strength * 0.45);
    slot.s0.set(baseS * 1.25, baseS * 0.92, 1);
    slot.mesh.scale.copy(slot.s0);
    slot.mesh.visible = true;
    slot.vel.set(faceDir * rnd(0.32, 0.56) * (0.7 + strength * 0.4), rnd(0.16, 0.34), rnd(-0.06, 0.09));
    slot.rotZ = -faceDir * rnd(0.35, 0.85);
    slot.max = rnd(0.95, 1.45);
    slot.life = slot.max;
    slot.mat.uniforms.uProg.value = 0;
    slot.mat.uniforms.uSeed.value = rnd(0, 100);
    slot.mat.uniforms.uAlpha.value = THREE.MathUtils.clamp(0.30 + strength * 0.22, 0.18, 0.52);
  }

  /** Emits a cinematic 3D helical vortex of stretched matte arterial blood ribbons & splash sheets whipping off a spinning head */
  emitBloodSpiral(center: THREE.Vector3, angleOffset: number, spinDir: number, count = 14, radius = 0.11) {
    for (let i = 0; i < count; i++) {
      const ang = angleOffset + (i / count) * Math.PI * 1.45 * spinDir;
      const radial = new THREE.Vector3(Math.cos(ang), rnd(0.08, 0.45), Math.sin(ang));
      const tangent = new THREE.Vector3(-Math.sin(ang) * spinDir, rnd(0.12, 0.55), Math.cos(ang) * spinDir);
      const spawn = center.clone().addScaledVector(radial, radius);
      const vel = tangent.multiplyScalar(rnd(2.6, 5.2)).addScaledVector(radial, rnd(1.4, 2.8));
      const slot = this.blood[this.bloodI++ % this.blood.length];
      slot.pos.copy(spawn);
      slot.vel.copy(vel);
      slot.spin = rnd(-3.2, 3.2);
      slot.curlSeed = rnd(0, 6.28);
      slot.max = rnd(0.75, 1.45);
      slot.life = slot.max;
      slot.size = rnd(0.75, 1.65);
      slot.dark = Math.random();
    }
    const mistAng = angleOffset;
    const mistVel = new THREE.Vector3(-Math.sin(mistAng) * spinDir * 2.4, 0.55, Math.cos(mistAng) * spinDir * 1.6);
    this.emitBloodMist(center.clone().add(new THREE.Vector3(Math.cos(mistAng) * radius, 0.02, Math.sin(mistAng) * radius)), mistVel, rnd(0.38, 0.62), 0.46);
  }

  /** Emits ultra-soft, delicate translucent hot body steam rising naturally off heated shoulders, chest & upper back */
  emitBodySteam(pos: THREE.Vector3, intensity = 0.75) {
    const slot = this.vaporPool[this.vaporI++ % this.vaporPool.length];
    slot.mesh.position.copy(pos).add(new THREE.Vector3(rnd(-0.14, 0.14), rnd(-0.04, 0.08), rnd(-0.08, 0.08)));
    slot.mesh.rotation.set(0, rnd(-0.22, 0.22), rnd(-0.35, 0.35));
    const sx = rnd(0.24, 0.42);
    const sy = rnd(0.32, 0.54);
    slot.s0.set(sx, sy, 1);
    slot.mesh.scale.copy(slot.s0);
    slot.mesh.visible = true;
    // Gentle rising warm convection steam (soft & wispy, never thick smoke!)
    slot.vel.set(rnd(-0.09, 0.09), rnd(0.26, 0.46), rnd(-0.05, 0.05));
    slot.rotZ = rnd(-0.22, 0.22);
    slot.max = rnd(1.05, 1.65);
    slot.life = slot.max;
    slot.mat.uniforms.uProg.value = 0;
    slot.mat.uniforms.uSeed.value = rnd(0, 100);
    // Ultra-soft translucent opacity (0.08..0.14) so fighters' faces & kimonos stay 100% crisp!
    slot.mat.uniforms.uAlpha.value = THREE.MathUtils.clamp(0.075 + intensity * 0.065, 0.06, 0.145);
  }

  emitAirTrail(
    p0: THREE.Vector3,
    p1: THREE.Vector3,
    vel: THREE.Vector3,
    power: number,
    spin: boolean,
    kind: string,
    combo = 0,
  ) {
    const seg = _v.copy(p1).sub(p0);
    const len = seg.length();
    if (len < 0.028) return;
    const slot = this.trailPool[this.trailI++ % this.trailPool.length];
    const mid = p0.clone().lerp(p1, 0.5);
    const width = (kind === "foot" ? 0.18 : 0.12) * (0.85 + power * 0.16);
    const sx = Math.max(0.34, len * 2.45);
    slot.mesh.position.copy(mid);
    slot.mesh.rotation.set(0, rnd(-0.08, 0.08), Math.atan2(seg.y, seg.x));
    slot.s0.set(sx, width, 1);
    slot.mesh.scale.copy(slot.s0);
    slot.mesh.visible = true;
    // Advect fluid wind trail smoothly along real limb velocity with airy dissipation
    slot.vel.copy(vel).multiplyScalar(0.22);
    slot.vel.y += rnd(0.14, 0.34);
    slot.driftRot = (Math.sign(vel.x) || 1) * rnd(0.18, 0.46) * (spin ? 1.5 : 1);
    slot.max = spin ? 0.40 : 0.28 + power * 0.035;
    slot.life = slot.max;
    slot.mat.uniforms.uProg.value = 0;
    slot.mat.uniforms.uSeed.value = rnd(0, 100);

    // Serious Tekken-style translucent kinetic air wake (ZERO cartoon ink smears or black brush blobs!)
    const isHighEnergy = combo >= 3 || power >= 4 || spin;
    slot.mat.uniforms.uHeatMix.value = isHighEnergy ? 0.22 : 0.0;
    slot.mat.uniforms.uHeat.value.setHex(power >= 4 ? 0xd9a86c : 0xc8d4e0);
  }

  emitShock(pos: THREE.Vector3, dir: THREE.Vector3, s0: number, s1: number, dur: number, col1: number, col2: number, intensity = 1.0, spin = 0) {
    const slot = this.shockPool[this.shockI++ % this.shockPool.length];
    slot.mesh.position.copy(pos);
    slot.mesh.lookAt(pos.clone().add(dir.lengthSq() > 1e-4 ? dir : ZAXIS));
    slot.mesh.rotateZ(rnd(0, Math.PI * 2));
    slot.mesh.scale.setScalar(s0);
    slot.mesh.visible = true;
    slot.vel.copy(dir).multiplyScalar(0.55);
    slot.s0 = s0;
    slot.s1 = s1;
    slot.max = dur;
    slot.life = dur;
    slot.spin = spin;
    slot.mat.uniforms.uProg.value = 0;
    slot.mat.uniforms.uSeed.value = rnd(0, 100);
    slot.mat.uniforms.uColPrimary.value.setHex(col1);
    slot.mat.uniforms.uColSecondary.value.setHex(col2);
    slot.mat.uniforms.uIntensity.value = intensity;
  }

  emitInkSlash(pos: THREE.Vector3, dir: THREE.Vector3, s0: number, s1: number, dur = 0.24, crimson = 0.55) {
    // Disabled for serious photorealistic Tekken visual fidelity (replaced by clean optical shockwaves)
    void pos;
    void dir;
    void s0;
    void s1;
    void dur;
    void crimson;
  }

  emitDustBillow(pos: THREE.Vector3, vel: THREE.Vector3, sx: number, sy: number, dur: number, alpha = 0.44) {
    const slot = this.dustPool[this.dustI++ % this.dustPool.length];
    slot.mesh.position.copy(pos);
    slot.mesh.rotation.set(0, rnd(-0.25, 0.25), rnd(-0.35, 0.35));
    slot.s0.set(sx, sy, 1);
    slot.mesh.scale.copy(slot.s0);
    slot.mesh.visible = true;
    slot.vel.copy(vel);
    slot.max = dur;
    slot.life = dur;
    slot.grow = rnd(1.75, 2.8);
    slot.rotZ = (vel.x >= 0 ? -1 : 1) * rnd(0.25, 0.75);
    slot.mat.uniforms.uProg.value = 0;
    slot.mat.uniforms.uSeed.value = rnd(0, 100);
    slot.mat.uniforms.uAlpha.value = alpha;
  }

  emitBloodMist(pos: THREE.Vector3, vel: THREE.Vector3, size: number, dur: number) {
    const slot = this.mistPool[this.mistI++ % this.mistPool.length];
    slot.mesh.position.copy(pos);
    const ang = Math.atan2(vel.y, Math.abs(vel.x) > 0.05 ? vel.x : 0.05);
    slot.mesh.rotation.set(rnd(-0.22, 0.22), vel.x >= 0 ? rnd(-0.18, 0.18) : Math.PI + rnd(-0.18, 0.18), vel.x >= 0 ? ang : -ang);
    slot.s0 = size;
    slot.stretch = rnd(1.35, 2.35);
    slot.mesh.scale.set(size * 0.72, size * 0.52, 1);
    slot.mesh.visible = true;
    slot.vel.copy(vel);
    slot.max = dur;
    slot.life = dur;
    slot.mat.uniforms.uProg.value = 0;
    slot.mat.uniforms.uSeed.value = rnd(0, 100);
    slot.mat.uniforms.uAlpha.value = rnd(0.76, 0.96);
  }

  emitDebris(pos: THREE.Vector3, dir: THREE.Vector3, count: number, speed: number) {
    for (let i = 0; i < count; i++) {
      const slot = this.debris[this.debrisI++ % this.debris.length];
      slot.pos.copy(pos).add(new THREE.Vector3(rnd(-0.14, 0.14), rnd(0, 0.1), rnd(-0.14, 0.14)));
      slot.vel.copy(dir).multiplyScalar(rnd(0.45, 1.25) * speed).add(new THREE.Vector3(rnd(-1.5, 1.5), rnd(1.1, 3.9), rnd(-1.3, 1.3)));
      slot.rot.set(rnd(0, 6), rnd(0, 6), rnd(0, 6));
      slot.angV.set(rnd(-14, 14), rnd(-14, 14), rnd(-14, 14));
      const base = rnd(0.42, 1.45);
      slot.scale.set(base * rnd(0.7, 1.5), base * rnd(0.45, 0.9), base * rnd(0.7, 1.3));
      slot.max = rnd(0.65, 1.4);
      slot.life = slot.max;
    }
  }

  emitSparks(pos: THREE.Vector3, dir: THREE.Vector3, count: number, speed: number, colHex: number, lenScale = 1, grav = 7.5) {
    for (let i = 0; i < count; i++) {
      const slot = this.sparks[this.sparkI++ % this.sparks.length];
      slot.pos.copy(pos).add(new THREE.Vector3(rnd(-0.04, 0.04), rnd(-0.04, 0.04), rnd(-0.04, 0.04)));
      slot.vel.copy(dir).multiplyScalar(rnd(0.55, 1.45) * speed).add(new THREE.Vector3(rnd(-2.4, 2.4), rnd(-1.1, 2.6), rnd(-1.9, 1.9)));
      slot.max = rnd(0.14, 0.34);
      slot.life = slot.max;
      slot.len = rnd(0.18, 0.46) * lenScale;
      slot.thick = rnd(0.75, 1.55);
      slot.col.setHex(colHex);
      slot.grav = grav;
    }
  }

  emitBloodJet(pos: THREE.Vector3, dir: THREE.Vector3, count: number, speed: number, spread = 0.85) {
    for (let i = 0; i < count; i++) {
      const slot = this.blood[this.bloodI++ % this.blood.length];
      slot.pos.copy(pos).add(new THREE.Vector3(rnd(-0.04, 0.04), rnd(-0.04, 0.04), rnd(-0.04, 0.04)));
      slot.vel.copy(dir).multiplyScalar(rnd(0.55, 1.55) * speed).add(new THREE.Vector3(rnd(-spread, spread) * 1.15, rnd(0.15, spread * 1.55), rnd(-spread, spread) * 0.85));
      slot.spin = rnd(-4.2, 4.2);
      slot.curlSeed = rnd(0, 6.28);
      slot.max = rnd(0.55, 1.25);
      slot.life = slot.max;
      slot.size = rnd(0.48, 1.45);
      slot.dark = Math.random();
    }
    const splashN = Math.max(1, Math.min(3, Math.floor(count / 7)));
    for (let s = 0; s < splashN; s++) {
      const sVel = dir.clone().multiplyScalar(rnd(1.8, 3.6) + speed * 0.35).add(new THREE.Vector3(rnd(-0.8, 0.8), rnd(0.15, 0.9), rnd(-0.35, 0.35)));
      this.emitBloodMist(pos, sVel, rnd(0.32, 0.58), rnd(0.34, 0.56));
    }
  }

  placeBloodDecal(x: number, z: number, scaleMult = 1, dirX = 0) {
    const d = this.decals[this.decalI++ % this.decals.length];
    d.visible = true;
    const s = rnd(0.14, 0.38) * scaleMult;
    d.position.set(x, d.position.y, z);
    d.scale.set(s * rnd(1.0, 1.75), s * rnd(0.75, 1.25), 1);
    d.rotation.z = dirX !== 0 ? (dirX > 0 ? rnd(-0.35, 0.35) : Math.PI + rnd(-0.35, 0.35)) : rnd(0, Math.PI * 2);
  }

  /** Serious Tekken-Grade Impact VFX: physical hit light, crisp compressed-air shockwaves, clean sparks, sweat/blood mist & grounded dust */
  onHit(
    point: THREE.Vector3,
    dir: THREE.Vector3,
    power: number,
    region: Region,
    blocked: boolean,
    spin: boolean,
    combo: number,
    bloodLevel: number,
    defX: number,
    mouthPos: THREE.Vector3 | null,
    decap: boolean,
    skinRgb: [number, number, number],
    headPos: THREE.Vector3,
    defIdx: number,
    isHeadKick = false,
  ) {
    const flatDir = new THREE.Vector3(Math.sign(dir.x) || 1, 0, 0);
    const impactDir = dir.clone().normalize();

    // Real dynamic contact lighting illuminating fighters' skin & cotton gi (clean studio specular — zero cartoon glare!)
    this.hitLight.position.copy(point).add(new THREE.Vector3(0, 0, 0.45));
    this.hitLight.color.setHex(blocked ? 0x8eb8e8 : isHeadKick ? 0xff9840 : power >= 3 ? 0xe06024 : 0xe6a85a);
    this.hitLightPeak = blocked ? 2.6 + power * 0.9 : (isHeadKick ? 6.4 : 3.6) + power * 2.2;
    this.hitLightMax = blocked ? 0.08 : isHeadKick ? 0.22 : 0.10 + power * 0.022;
    this.hitLightT = this.hitLightMax;

    if (blocked) {
      // Crisp steel-blue kinetic guard shock + sparks bouncing off forearm guard
      this.emitShock(point, impactDir, 0.16, 0.78 + power * 0.14, 0.20, 0x94c2ee, 0x3b638f, 0.48);
      this.emitSparks(point, impactDir.clone().negate(), 6 + power * 2, 5.4, 0xa8ccf0, 0.62, 9);
      this.emitDustBillow(new THREE.Vector3(defX, 0.04, rnd(-0.12, 0.12)), flatDir.clone().multiplyScalar(1.0), 0.48, 0.30, 0.52, 0.24);
      return;
    }

    // 1. Clean Tekken Compressed-Air Shockwaves & Crisp Impact Sparks (ZERO black sumi-e ink rings!)
    if (isHeadKick) {
      // Signature Head-Kick Slow-Motion Impact: crisp expanding pressure ring, amber-white flash sparks & sweat-mist cone!
      this.emitShock(point, impactDir, 0.20, 1.85, 0.42, 0xf2c278, 0xc8461c, 0.82, spin ? 3.2 : 0);
      this.emitShock(point.clone().addScaledVector(flatDir, 0.36), flatDir, 0.24, 2.25, 0.48, 0xe4edf6, 0x7a90a8, 0.56, spin ? -3.6 : 0);
      this.emitSparks(point, impactDir, 22, 11.2, 0xf2b45a, 1.15, 7.5);
      this.emitSparks(point, impactDir, 12, 13.0, 0xf6ede0, 0.92, 5.5);
      this.emitSparks(point, impactDir.clone().negate(), 8, 6.8, 0xd44020, 0.76, 8.5);
    } else if (power === 1) {
      this.emitShock(point, impactDir, 0.12, 0.54, 0.15, 0xe4d4be, 0x9c8b78, 0.36);
      this.emitSparks(point, impactDir, 5, 5.8, 0xebd09a, 0.56, 8.5);
    } else if (power === 2) {
      this.emitShock(point, impactDir, 0.18, 0.96, 0.22, 0xe8a452, 0xb83a24, 0.50);
      this.emitSparks(point, impactDir, 10, 7.6, 0xeaa64a, 0.78, 8.5);
      this.emitSparks(point, impactDir, 5, 9.0, 0xf0e4d2, 0.64, 6.5);
      this.emitShock(point.clone().addScaledVector(flatDir, 0.28), flatDir, 0.16, 1.05, 0.26, 0xc8d2dc, 0x627488, 0.32);
    } else {
      this.emitShock(point, impactDir, 0.22, 1.38 + power * 0.18, 0.30, 0xeb8434, 0xbe2424, 0.66, spin ? 3.5 : 0);
      this.emitShock(point.clone().addScaledVector(flatDir, 0.36), flatDir, 0.22, 1.65, 0.36, 0xe2d8cc, 0x8a3a2a, 0.44, spin ? -4.0 : 0);
      this.emitSparks(point, impactDir, 15 + power * 3, 9.8, 0xeb8c36, 1.02, 8.5);
      this.emitSparks(point, impactDir, 8, 11.2, 0xf2e6d6, 0.84, 6);
    }

    // 2. Subtle Grounded Foot-Slide Dust (NO goofy floating concrete rocks flying out of chests!)
    const groundOrigin = new THREE.Vector3(defX, 0.03, 0);
    const waveCount = power >= 3 || isHeadKick ? 3 : power === 2 ? 2 : 1;
    for (let i = 0; i < waveCount; i++) {
      this.emitDustBillow(
        groundOrigin.clone().add(new THREE.Vector3(flatDir.x * rnd(-0.18, 0.44), 0, rnd(-0.20, 0.20))),
        new THREE.Vector3(flatDir.x * rnd(0.9, 2.2 + power * 0.55), rnd(0.14, 0.44), rnd(-0.28, 0.28)),
        rnd(0.48, 0.82) * (0.72 + power * 0.18),
        rnd(0.30, 0.54) * (0.72 + power * 0.18),
        rnd(0.58, 1.0),
        power >= 3 || isHeadKick ? 0.36 : 0.26,
      );
    }

    // 3. Realistic Wet Arterial Blood & Headshot Sweat/Blood Spray (stronger on clean head kicks!)
    if (bloodLevel > 0) {
      const mul = (bloodLevel === 1 ? 0.62 : 1.15) * (isHeadKick ? 1.45 : 1.0);
      const hitDrops = Math.round((power === 1 ? (region === "head" || combo >= 2 ? 10 : 5) : 16 + power * 9) * mul);
      if (hitDrops > 0) {
        this.emitBloodJet(point, impactDir, hitDrops, 3.1 + power * 1.25, 0.95 + power * 0.22);
        this.emitBloodMist(point, impactDir.clone().multiplyScalar(1.5 + power * 0.45), 0.26 + power * 0.09, 0.48 + power * 0.1);
      }
      if (region === "head" && mouthPos) {
        const mouthN = Math.round((16 + power * 11) * mul);
        const spitDir = impactDir.clone().add(new THREE.Vector3(0, 0.28, 0)).normalize();
        this.emitBloodJet(mouthPos, spitDir, mouthN, 3.9 + power * 1.35, 0.65);
        this.emitBloodMist(mouthPos, spitDir.clone().multiplyScalar(2.1), 0.32 + power * 0.09, 0.52);
      }
      if (power >= 2 || region === "head") {
        this.placeBloodDecal(defX + flatDir.x * rnd(0.18, 0.88), rnd(-0.26, 0.26), 0.76 + power * 0.26, flatDir.x);
        if (power >= 3) {
          this.placeBloodDecal(defX + flatDir.x * rnd(0.55, 1.35), rnd(-0.34, 0.34), 0.52 + power * 0.18, flatDir.x);
        }
      }
    }

    // 4. Fatal Cinematic Decapitation Physics
    if (decap && bloodLevel >= 2) {
      this.headSkinMat.color.setRGB(skinRgb[0], skinRgb[1], skinRgb[2]);
      this.severedHead.position.copy(headPos);
      this.severedHead.rotation.set(0, flatDir.x > 0 ? -Math.PI / 2 : Math.PI / 2, 0);
      this.severedHead.visible = true;
      this.headActive = true;
      this.headBounces = 0;
      this.headTrailT = 0;
      this.headVel.set(flatDir.x * rnd(4.2, 5.6), rnd(3.3, 4.4), rnd(-0.5, 0.55));
      this.headAng.set(rnd(-11, 11), rnd(-8, 8), -flatDir.x * rnd(10, 14));
      this.fountainT = 1.65;
      this.fountainFighterIdx = defIdx;
      this.emitBloodJet(headPos, new THREE.Vector3(flatDir.x * 0.55, 1.0, 0).normalize(), 40, 5.0, 1.25);
      this.emitBloodMist(headPos, new THREE.Vector3(flatDir.x * 1.5, 1.8, 0), 0.55, 0.7);
    }
  }

  onSlam(pos: THREE.Vector3, dirX: number, heavy: boolean) {
    const count = heavy ? 6 : 4;
    for (let i = 0; i < count; i++) {
      const side = i % 2 === 0 ? 1 : -1;
      this.emitDustBillow(
        new THREE.Vector3(pos.x + side * rnd(0.1, 0.44), 0.03, rnd(-0.2, 0.2)),
        new THREE.Vector3(side * rnd(1.4, 3.0) + dirX * 0.85, rnd(0.24, 0.65), rnd(-0.45, 0.45)),
        rnd(0.65, 1.15) * (heavy ? 1.25 : 1),
        rnd(0.42, 0.78) * (heavy ? 1.25 : 1),
        rnd(0.75, 1.25),
        heavy ? 0.52 : 0.4,
      );
    }
    this.emitShock(new THREE.Vector3(pos.x, 0.05, 0), UP, 0.3, heavy ? 2.1 : 1.35, 0.36, 0xd8cec0, 0x625a50, heavy ? 0.72 : 0.46);
  }

  onDash(pos: THREE.Vector3, dirX: number, burst: boolean) {
    const back = -Math.sign(dirX || 1);
    const n = burst ? 3 : 1;
    for (let i = 0; i < n; i++) {
      this.emitDustBillow(
        new THREE.Vector3(pos.x + back * rnd(0.05, burst ? 0.32 : 0.16), 0.03, rnd(-0.18, 0.18)),
        new THREE.Vector3(back * rnd(burst ? 1.8 : 0.9, burst ? 3.8 : 2.1), rnd(0.12, burst ? 0.42 : 0.26), rnd(-0.28, 0.28)),
        rnd(burst ? 0.44 : 0.28, burst ? 0.75 : 0.48),
        rnd(burst ? 0.26 : 0.18, burst ? 0.48 : 0.32),
        rnd(burst ? 0.50 : 0.38, burst ? 0.85 : 0.62),
        burst ? 0.32 : 0.22,
      );
    }
    if (burst) {
      this.emitShock(new THREE.Vector3(pos.x + back * 0.15, 0.52, 0), new THREE.Vector3(dirX, 0, 0).normalize(), 0.18, 1.0, 0.22, 0xc8d8e8, 0x627488, 0.34);
      this.emitAirTrail(
        new THREE.Vector3(pos.x + back * 0.55, 0.72, 0),
        new THREE.Vector3(pos.x + dirX * 0.28, 0.65, 0),
        new THREE.Vector3(dirX * 8.5, 0.2, 0),
        2,
        false,
        "foot",
      );
    }
  }

  /** Crimson-amber fire embers & chi shock flare for combos, low kicks/sweeps & aerial attacks */
  emitFireEnergyStrike(
    pos: THREE.Vector3,
    dir: THREE.Vector3,
    kind: "combo" | "low" | "air",
    comboCount = 2,
  ) {
    const d = dir.clone().normalize();
    if (kind === "low") {
      // Hugging the ground: searing ember sparks + dark-orange shock ring sweeping across the floor!
      this.emitShock(pos.clone().setY(0.14), new THREE.Vector3(d.x, 0.18, d.z).normalize(), 0.16, 1.25, 0.26, 0xff7b28, 0xa81610, 0.74, 3.4);
      this.emitSparks(pos, new THREE.Vector3(d.x, 0.35, rnd(-0.2, 0.2)).normalize(), 12, 8.2, 0xff6e24, 0.95, 7.0);
      this.emitSparks(pos, new THREE.Vector3(d.x, 0.55, rnd(-0.2, 0.2)).normalize(), 6, 9.6, 0xffc46b, 0.72, 5.5);
    } else if (kind === "air") {
      // Mid-air flaming vortex ring & trailing golden-crimson kinetic fire sparks
      this.emitShock(pos, d, 0.22, 1.55, 0.32, 0xff9238, 0xb81a18, 0.80, 4.5);
      this.emitSparks(pos, d, 16, 10.4, 0xff7c2e, 1.12, 5.0);
      this.emitSparks(pos, d, 8, 12.2, 0xffd17a, 0.88, 3.8);
      this.emitAirTrail(pos.clone().addScaledVector(d, -0.45), pos.clone().addScaledVector(d, 0.35), d.clone().multiplyScalar(11), 2, false, "foot");
    } else {
      // Combo chain escalation: hotter amber-crimson energy burst scaling cleanly with hit count
      const gain = THREE.MathUtils.clamp((comboCount - 1) * 0.25, 0.25, 1.25);
      this.emitShock(pos, d, 0.18, 1.15 + gain * 0.45, 0.28, 0xff8a30, 0x9e1514, 0.62 + gain * 0.18, 3.2);
      this.emitSparks(pos, d, Math.round(8 + gain * 10), 8.8 + gain * 2.2, 0xff6f22, 0.96, 6.2);
      this.emitSparks(pos, d, Math.round(4 + gain * 5), 10.6, 0xffcb6e, 0.78, 4.5);
    }
  }

  onStep(pos: THREE.Vector3, dirX: number, speed: number, inPuddle: boolean) {
    if (inPuddle) {
      this.emitSparks(pos.clone().setY(0.04), new THREE.Vector3(-dirX * 0.3, 1, 0).normalize(), 8, 2.8 * speed, 0xa8c6dc, 0.40, 11);
      this.emitShock(pos.clone().setY(0.025), UP, 0.12, 0.58, 0.28, 0xb8d4e8, 0x526e84, 0.48);
    } else {
      this.emitDustBillow(
        pos.clone().setY(0.025),
        new THREE.Vector3(-dirX * 0.65 * speed, rnd(0.10, 0.24), rnd(-0.16, 0.16)),
        0.26 * speed,
        0.18 * speed,
        0.46,
        0.20,
      );
    }
  }

  update(
    dt: number,
    bloodLevel: number,
    getNeckPos?: (idx: number) => THREE.Vector3 | null,
    onFloorBlood?: (x: number, z: number, size: number, dirX: number) => void,
    onBodySplash?: (pos: THREE.Vector3, size: number) => void,
  ) {
    if (dt <= 0) return;

    // Dynamic impact point light decay
    if (this.hitLightT > 0) {
      this.hitLightT = Math.max(0, this.hitLightT - dt);
      const k = this.hitLightT / this.hitLightMax;
      this.hitLight.intensity = this.hitLightPeak * k * k;
    }

    // 1. Dust billows
    for (const s of this.dustPool) {
      if (s.life <= 0) continue;
      s.life -= dt;
      if (s.life <= 0) { s.mesh.visible = false; continue; }
      const p = 1 - s.life / s.max;
      s.vel.multiplyScalar(Math.exp(-2.6 * dt));
      s.mesh.position.addScaledVector(s.vel, dt);
      s.mesh.position.y = Math.max(0.02, s.mesh.position.y);
      s.mesh.rotation.z += s.rotZ * dt;
      const sc = 1 + (s.grow - 1) * Math.pow(p, 0.72);
      s.mesh.scale.set(s.s0.x * sc, s.s0.y * sc, 1);
      s.mat.uniforms.uProg.value = p;
    }

    // 2. Shock rings
    for (const s of this.shockPool) {
      if (s.life <= 0) continue;
      s.life -= dt;
      if (s.life <= 0) { s.mesh.visible = false; continue; }
      const p = 1 - s.life / s.max;
      s.mesh.position.addScaledVector(s.vel, dt);
      s.mesh.rotateZ(s.spin * dt);
      const sc = THREE.MathUtils.lerp(s.s0, s.s1, 1 - Math.pow(1 - p, 2.3));
      s.mesh.scale.setScalar(sc);
      s.mat.uniforms.uProg.value = p;
    }

    // 3. Fluidly dissipating air-wake trails (drift along strike velocity, expand softly, curl & dissolve)
    for (const s of this.trailPool) {
      if (s.life <= 0) continue;
      s.life -= dt;
      if (s.life <= 0) { s.mesh.visible = false; continue; }
      const p = 1 - s.life / s.max;
      s.vel.multiplyScalar(Math.exp(-4.2 * dt));
      s.mesh.position.addScaledVector(s.vel, dt);
      s.mesh.rotation.z += s.driftRot * dt * (1 - p * 0.5);
      s.mesh.scale.set(s.s0.x * (1 + p * 0.48), s.s0.y * (1 + p * 1.35), 1);
      s.mat.uniforms.uProg.value = p;
    }

    // 4. Organic Whipping Blood Splash Sheets (stretch outward & wear into thin crimson tendrils!)
    for (const m of this.mistPool) {
      if (m.life <= 0) continue;
      m.life -= dt;
      if (m.life <= 0) { m.mesh.visible = false; continue; }
      const p = 1 - m.life / m.max;
      m.vel.multiplyScalar(Math.exp(-4.6 * dt));
      m.vel.y -= 3.2 * dt;
      m.mesh.position.addScaledVector(m.vel, dt);
      if (m.mesh.position.y < 0.08) m.mesh.position.y = 0.08;
      const sx = m.s0 * (0.65 + p * m.stretch * 1.45);
      const sy = m.s0 * (0.48 + Math.sin(Math.min(1, p * 1.35) * Math.PI) * 0.38) * (1.0 - p * 0.28);
      m.mesh.scale.set(sx, Math.max(0.06, sy), 1);
      m.mat.uniforms.uProg.value = p;
    }

    // 4b. Anime Sumi-e Ink Slash Arcs
    for (const ik of this.inkPool) {
      if (ik.life <= 0) continue;
      ik.life -= dt;
      if (ik.life <= 0) { ik.mesh.visible = false; continue; }
      const p = 1 - ik.life / ik.max;
      ik.mesh.position.addScaledVector(ik.vel, dt);
      ik.mesh.rotation.z += ik.spin * dt * (1 - p * 0.65);
      const sc = THREE.MathUtils.lerp(ik.s0, ik.s1, 1 - Math.pow(1 - p, 2.4));
      ik.mesh.scale.setScalar(sc);
      ik.mat.uniforms.uProg.value = p;
    }

    // 4c. Manga Dry-Brush Motion Smears & Speed Hatching Streaks
    for (const br of this.brushPool) {
      if (br.life <= 0) continue;
      br.life -= dt;
      if (br.life <= 0) { br.mesh.visible = false; continue; }
      const p = 1 - br.life / br.max;
      br.vel.multiplyScalar(Math.exp(-4.5 * dt));
      br.mesh.position.addScaledVector(br.vel, dt);
      br.mesh.rotation.z += br.driftRot * dt * (1 - p * 0.6);
      br.mesh.scale.set(br.s0.x * (1 + p * 0.36), br.s0.y * (1 + p * 0.55), 1);
      br.mat.uniforms.uProg.value = p;
    }

    // 4d. Translucent Backlit Exhaled Mouth Breath Vapor (drifts forward & curls gently upward)
    for (const vp of this.vaporPool) {
      if (vp.life <= 0) continue;
      vp.life -= dt;
      if (vp.life <= 0) { vp.mesh.visible = false; continue; }
      const p = 1 - vp.life / vp.max;
      vp.vel.x *= Math.exp(-1.8 * dt);
      vp.vel.y += 0.16 * dt;
      vp.mesh.position.addScaledVector(vp.vel, dt);
      vp.mesh.rotation.z += vp.rotZ * dt * (1 - p * 0.4);
      const grow = 1 + p * 2.15;
      vp.mesh.scale.set(vp.s0.x * grow, vp.s0.y * (1 + p * 2.45), 1);
      vp.mat.uniforms.uProg.value = p;
    }

    // 4e. Flying Sumi-e Ink Splatter Droplets
    let idDirty = false;
    for (let i = 0; i < this.inkDrops.length; i++) {
      const d = this.inkDrops[i];
      if (d.life <= 0) continue;
      idDirty = true;
      d.life -= dt;
      if (d.life <= 0) { _m.makeScale(0, 0, 0); this.inkDropMesh.setMatrixAt(i, _m); continue; }
      d.vel.y -= 7.5 * dt;
      d.vel.multiplyScalar(Math.exp(-2.8 * dt));
      d.pos.addScaledVector(d.vel, dt);
      const spd = d.vel.length();
      if (spd > 1e-4) {
        _v.copy(d.vel).divideScalar(spd);
        _q.setFromUnitVectors(ZAXIS, _v);
      } else {
        _q.identity();
      }
      const k = d.life / d.max;
      const rad = d.size * (0.4 + 0.6 * k);
      _s.set(rad, rad, rad * THREE.MathUtils.clamp(1 + spd * 0.45, 1, 3.6));
      _m.compose(d.pos, _q, _s);
      this.inkDropMesh.setMatrixAt(i, _m);
      if (d.crimson > 0.5) _c.setRGB(0.76, 0.08, 0.11);
      else _c.setRGB(0.035, 0.032, 0.048);
      this.inkDropMesh.setColorAt(i, _c);
    }
    if (idDirty) {
      this.inkDropMesh.instanceMatrix.needsUpdate = true;
      if (this.inkDropMesh.instanceColor) this.inkDropMesh.instanceColor.needsUpdate = true;
    }

    // 5. Concrete debris
    let debDirty = false;
    for (let i = 0; i < this.debris.length; i++) {
      const d = this.debris[i];
      if (d.life <= 0) continue;
      debDirty = true;
      d.life -= dt;
      if (d.life <= 0) { _m.makeScale(0, 0, 0); this.debrisMesh.setMatrixAt(i, _m); continue; }
      d.vel.y -= 12.5 * dt;
      d.pos.addScaledVector(d.vel, dt);
      if (d.pos.y < 0.022) { d.pos.y = 0.022; d.vel.y *= -0.35; d.vel.x *= 0.68; d.vel.z *= 0.68; }
      d.rot.x += d.angV.x * dt; d.rot.y += d.angV.y * dt; d.rot.z += d.angV.z * dt;
      _q.setFromEuler(d.rot);
      _s.copy(d.scale).multiplyScalar(Math.min(1, (d.life / d.max) * 3));
      _m.compose(d.pos, _q, _s);
      this.debrisMesh.setMatrixAt(i, _m);
    }
    if (debDirty) this.debrisMesh.instanceMatrix.needsUpdate = true;

    // 6. SF6 Friction Sparks
    let spkDirty = false;
    for (let i = 0; i < this.sparks.length; i++) {
      const s = this.sparks[i];
      if (s.life <= 0) continue;
      spkDirty = true;
      s.life -= dt;
      if (s.life <= 0) { _m.makeScale(0, 0, 0); this.sparkMesh.setMatrixAt(i, _m); continue; }
      const k = s.life / s.max;
      s.vel.multiplyScalar(Math.exp(-3.6 * dt));
      s.vel.y -= s.grav * dt;
      s.pos.addScaledVector(s.vel, dt);
      if (s.pos.y < 0.015) { s.pos.y = 0.015; s.vel.y *= -0.45; }
      _v.copy(s.vel);
      if (_v.lengthSq() > 1e-5) _q.setFromUnitVectors(ZAXIS, _v.normalize()); else _q.identity();
      _s.set(s.thick * k, s.thick * k, s.len * (0.35 + k * 0.95));
      _m.compose(s.pos, _q, _s);
      this.sparkMesh.setMatrixAt(i, _m);
      this.sparkMesh.setColorAt(i, s.col);
    }
    if (spkDirty) {
      this.sparkMesh.instanceMatrix.needsUpdate = true;
      if (this.sparkMesh.instanceColor) this.sparkMesh.instanceColor.needsUpdate = true;
    }

    // 7. Stretched Fluid Blood Tendrils (follow randomized aerodynamic curl, thin & snap as they travel, splatter floor & kimonos!)
    let bldDirty = false;
    for (let i = 0; i < this.blood.length; i++) {
      const b = this.blood[i];
      if (b.life <= 0) continue;
      bldDirty = true;
      const age = b.max - b.life;
      b.life -= dt;
      if (b.life <= 0) { _m.makeScale(0, 0, 0); this.bloodMesh.setMatrixAt(i, _m); continue; }
      const phase = age * 7.5 + b.curlSeed;
      b.vel.x += Math.sin(phase) * b.spin * dt * 0.55;
      b.vel.z += Math.cos(phase * 1.25) * b.spin * dt * 0.45;
      b.vel.y -= 10.6 * dt;
      b.vel.multiplyScalar(Math.exp(-0.95 * dt));
      b.pos.addScaledVector(b.vel, dt);
      if (onBodySplash && age > 0.04 && age < 0.28 && Math.random() < dt * 7.5) {
        onBodySplash(b.pos, b.size);
      }
      if (b.pos.y <= 0.015) {
        if (bloodLevel > 0 && Math.random() < 0.72) {
          this.placeBloodDecal(b.pos.x, b.pos.z, 0.48 + b.size * 0.48, Math.sign(b.vel.x));
          onFloorBlood?.(b.pos.x, b.pos.z, b.size, Math.sign(b.vel.x));
        }
        b.life = 0;
        _m.makeScale(0, 0, 0);
        this.bloodMesh.setMatrixAt(i, _m);
        continue;
      }
      const spd = b.vel.length();
      _v.copy(b.vel).divideScalar(Math.max(spd, 1e-4));
      _q.setFromUnitVectors(ZAXIS, _v);
      const frac = b.life / b.max;
      const stretch = THREE.MathUtils.clamp(1.6 + spd * 0.85 + (1 - frac) * 2.2, 1.4, 6.8);
      const rad = b.size * (0.28 + 0.65 * frac);
      _s.set(rad, rad * 0.82, rad * stretch);
      _m.compose(b.pos, _q, _s);
      this.bloodMesh.setMatrixAt(i, _m);
      _c.setRGB(0.28 + b.dark * 0.34, 0.012 + b.dark * 0.014, 0.016 + b.dark * 0.020);
      this.bloodMesh.setColorAt(i, _c);
    }
    if (bldDirty) {
      this.bloodMesh.instanceMatrix.needsUpdate = true;
      if (this.bloodMesh.instanceColor) this.bloodMesh.instanceColor.needsUpdate = true;
    }

    // 8. Decapitation neck blood fountain & severed head physics
    if (this.fountainT > 0 && this.fountainFighterIdx >= 0 && getNeckPos) {
      this.fountainT -= dt;
      const np = getNeckPos(this.fountainFighterIdx);
      if (np && Math.random() < 0.72) {
        const pulse = 0.55 + 0.45 * Math.sin(this.fountainT * 22);
        this.emitBloodJet(np, new THREE.Vector3(rnd(-0.35, 0.35), 1, rnd(-0.25, 0.25)).normalize(), 3, 2.2 + pulse * 2.2, 0.45);
      }
    }
    if (this.headActive) {
      this.headVel.y -= 11.2 * dt;
      this.severedHead.position.addScaledVector(this.headVel, dt);
      this.severedHead.rotation.x += this.headAng.x * dt;
      this.severedHead.rotation.y += this.headAng.y * dt;
      this.severedHead.rotation.z += this.headAng.z * dt;
      this.headTrailT -= dt;
      if (this.headTrailT <= 0 && this.headVel.lengthSq() > 0.6) {
        this.headTrailT = 0.032;
        this.emitBloodJet(this.severedHead.position, this.headVel.clone().negate().normalize(), 2, 1.5, 0.5);
      }
      if (this.severedHead.position.y < 0.1) {
        this.severedHead.position.y = 0.1;
        if (Math.abs(this.headVel.y) > 0.65 && this.headBounces < 4) {
          this.headVel.y *= -0.42; this.headVel.x *= 0.65; this.headVel.z *= 0.65;
          this.headAng.multiplyScalar(0.65);
          this.headBounces++;
          this.placeBloodDecal(this.severedHead.position.x, this.severedHead.position.z, 0.9, Math.sign(this.headVel.x));
          this.emitBloodJet(this.severedHead.position, UP, 7, 2.2, 0.9);
        } else {
          this.headVel.multiplyScalar(Math.exp(-8 * dt));
          this.headAng.multiplyScalar(Math.exp(-8 * dt));
          this.headVel.y = 0;
        }
      }
    }
  }
}
