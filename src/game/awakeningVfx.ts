import * as THREE from "three";
import { AwakeningVisuals } from "./awakening";

const NOISE_GLSL = /* glsl */ `
float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}
float fbm(vec2 p) {
  float v = 0.0;
  float a = 0.55;
  for (int i = 0; i < 4; i++) {
    v += a * vnoise(p);
    p = p * 2.08 + vec2(13.7, 7.9);
    a *= 0.5;
  }
  return v;
}
`;

interface FireWisp {
  active: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  age: number;
  maxAge: number;
  size: number;
  seed: number;
  heat: number; // 0..1 (1 = molten fist/burst core, 0.5 = body contour wisp, 0.2 = rising crimson wisp)
  orbitFighter: number; // -1 = free, 0/1 = orbiting fist
  orbitHand: 0 | 1;
  orbitAngle: number;
  orbitRadius: number;
  orbitSpeed: number;
}

interface EmberSpark {
  active: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  age: number;
  maxAge: number;
  size: number;
  heat: number;
}

interface GravelSpeck {
  active: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  age: number;
  maxAge: number;
  size: number;
}

interface FighterAuraRig {
  craterMesh: THREE.Mesh;
  craterMat: THREE.ShaderMaterial;
  flameGroup: THREE.Group;
  flameMat: THREE.ShaderMaterial;
  vortexMat: THREE.ShaderMaterial;
  craterGlow: number;
  craterAlpha: number;
  light: THREE.PointLight;
  wispAcc: number;
  fistAcc: number;
  emberAcc: number;
  dustAcc: number;
}

/**
 * 100% Organic, Non-Geometric Cinematic Awakening VFX System:
 * - Zero cylinders, zero cones, zero low-poly rocks, zero torus rings!
 * - Organic turbulent fire tongues emitted strictly from live body contour bones (behind/around silhouette)
 * - Fluid swirling molten flame & ember trails orbiting both fists (hand_l / hand_r)
 * - Drifting incandescent ember sparks & fine fractured floor gravel/dust clouds
 * - Realistic branching ground fracture cracks glowing beneath the fighter
 */
export class AwakeningVFXSystem {
  private root = new THREE.Group();
  private rigs: FighterAuraRig[] = [];

  // 1. Organic Camera-Aligned Turbulent Flame Tongues (Points with custom high-detail fBM flame shader)
  private readonly maxWisps = 160;
  private wisps: FireWisp[] = [];
  private wispGeo: THREE.BufferGeometry;
  private wispMat: THREE.ShaderMaterial;
  private wispPosArr: Float32Array;
  private wispSizeArr: Float32Array;
  private wispLifeArr: Float32Array;
  private wispSeedArr: Float32Array;
  private wispHeatArr: Float32Array;

  // 2. Incandescent Floating Embers & Fist Sparks (Points with glowing teardrop/spark shader)
  private readonly maxEmbers = 150;
  private embers: EmberSpark[] = [];
  private emberGeo: THREE.BufferGeometry;
  private emberMat: THREE.ShaderMaterial;
  private emberPosArr: Float32Array;
  private emberSizeArr: Float32Array;
  private emberLifeArr: Float32Array;
  private emberHeatArr: Float32Array;

  // 3. Fine Realistic Fractured Concrete Gravel & Ash Specks (tiny sharp particles, NEVER low-poly boulders!)
  private readonly maxGravel = 90;
  private gravel: GravelSpeck[] = [];
  private gravelGeo: THREE.BufferGeometry;
  private gravelMat: THREE.ShaderMaterial;
  private gravelPosArr: Float32Array;
  private gravelSizeArr: Float32Array;
  private gravelLifeArr: Float32Array;

  private readonly tmpV = new THREE.Vector3();
  private readonly tmpV2 = new THREE.Vector3();
  private readonly tmpBack = new THREE.Vector3();

  constructor(scene: THREE.Scene) {
    this.root.name = "AwakeningVFX";
    scene.add(this.root);

    // ---- 1. Organic Flame Wisps Points System ----
    this.wispPosArr = new Float32Array(this.maxWisps * 3);
    this.wispSizeArr = new Float32Array(this.maxWisps);
    this.wispLifeArr = new Float32Array(this.maxWisps);
    this.wispSeedArr = new Float32Array(this.maxWisps);
    this.wispHeatArr = new Float32Array(this.maxWisps);
    this.wispGeo = new THREE.BufferGeometry();
    this.wispGeo.setAttribute("position", new THREE.BufferAttribute(this.wispPosArr, 3));
    this.wispGeo.setAttribute("aSize", new THREE.BufferAttribute(this.wispSizeArr, 1));
    this.wispGeo.setAttribute("aLife", new THREE.BufferAttribute(this.wispLifeArr, 1));
    this.wispGeo.setAttribute("aSeed", new THREE.BufferAttribute(this.wispSeedArr, 1));
    this.wispGeo.setAttribute("aHeat", new THREE.BufferAttribute(this.wispHeatArr, 1));

    this.wispMat = new THREE.ShaderMaterial({
      transparent: true,
      depthTest: true,
      depthWrite: false,
      blending: THREE.NormalBlending,
      uniforms: {
        uTime: { value: 0 },
        uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) },
      },
      vertexShader: /* glsl */ `
        attribute float aSize;
        attribute float aLife;
        attribute float aSeed;
        attribute float aHeat;
        varying float vLife;
        varying float vSeed;
        varying float vHeat;
        uniform float uPixelRatio;
        void main() {
          vLife = aLife;
          vSeed = aSeed;
          vHeat = aHeat;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mv;
          float dist = max(0.8, -mv.z);
          gl_PointSize = clamp((aSize * 320.0 * uPixelRatio) / dist, 0.0, 230.0);
        }
      `,
      fragmentShader: /* glsl */ `
        varying float vLife;
        varying float vSeed;
        varying float vHeat;
        uniform float uTime;
        ${NOISE_GLSL}
        void main() {
          if (vLife <= 0.005 || vLife >= 0.995) discard;
          // Remap point coord: x in [-1..1], y in [0..1] (0 = base, 1 = whipping jagged tip)
          vec2 uv = gl_PointCoord;
          float cx = (uv.x - 0.5) * 2.0;
          float cy = 1.0 - uv.y;
          float sideSkew = (vSeed - 0.5) * 0.65 * cy;

          // Smooth luminous Murim spirit qi stream rising from hands/silhouette (zero harsh boxy edges!)
          float sway = sin(cy * 5.6 - uTime * 6.8 + vSeed * 27.0) * 0.22 * pow(cy, 0.85) + sideSkew;
          float taper = mix(0.68, 0.08, pow(cy, 0.72));
          float ax = abs(cx + sway) / max(0.06, taper);

          vec2 flow = vec2((cx + vSeed * 9.1) * 2.5, cy * 2.8 - uTime * 4.1 - vLife * 1.9);
          float w1 = fbm(flow);
          float w2 = fbm(vec2((cx + w1 * 0.65) * 4.6 + vSeed * 13.7, cy * 5.2 - uTime * 6.4));
          float cutout = smoothstep(0.28, 0.66, w2) * 0.88;

          float envY = smoothstep(0.0, 0.14, cy) * (1.0 - smoothstep(0.52, 0.98, cy));
          float field = (1.06 - ax - (w1 - 0.5) * 0.82) * envY + cutout * 0.36 * (1.0 - cy * 0.32);
          float erode = field - smoothstep(0.32, 1.0, vLife) * 0.72 - cy * 0.18;

          // Soft silky electric-cyan rim framing a luminous pure-white spirit core (Ref: Northern Blade aura)
          float outerMask = smoothstep(0.18, 0.30, erode);
          if (outerMask < 0.03) discard;

          float midMask = smoothstep(0.30, 0.44, erode + (1.0 - cy) * 0.08);
          float coreMask = smoothstep(0.46, 0.60, erode + vHeat * 0.14 + (1.0 - cy) * 0.16);

          vec3 electricCyan = vec3(0.08, 0.82, 0.98);
          vec3 iceAqua = vec3(0.52, 0.96, 1.0);
          vec3 pureWhiteCore = vec3(0.97, 0.995, 1.0);

          vec3 col = mix(electricCyan, iceAqua, midMask);
          col = mix(col, pureWhiteCore, coreMask);

          gl_FragColor = vec4(col, outerMask * 0.86);
        }
      `,
    });
    const wispPts = new THREE.Points(this.wispGeo, this.wispMat);
    wispPts.frustumCulled = false;
    wispPts.renderOrder = 14;
    this.root.add(wispPts);

    for (let i = 0; i < this.maxWisps; i++) {
      this.wisps.push({
        active: false,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        age: 0,
        maxAge: 0.6,
        size: 0,
        seed: Math.random(),
        heat: 0.6,
        orbitFighter: -1,
        orbitHand: 0,
        orbitAngle: 0,
        orbitRadius: 0.09,
        orbitSpeed: 10,
      });
    }

    // ---- 2. Incandescent Floating Embers & Fist Sparks ----
    this.emberPosArr = new Float32Array(this.maxEmbers * 3);
    this.emberSizeArr = new Float32Array(this.maxEmbers);
    this.emberLifeArr = new Float32Array(this.maxEmbers);
    this.emberHeatArr = new Float32Array(this.maxEmbers);
    this.emberGeo = new THREE.BufferGeometry();
    this.emberGeo.setAttribute("position", new THREE.BufferAttribute(this.emberPosArr, 3));
    this.emberGeo.setAttribute("aSize", new THREE.BufferAttribute(this.emberSizeArr, 1));
    this.emberGeo.setAttribute("aLife", new THREE.BufferAttribute(this.emberLifeArr, 1));
    this.emberGeo.setAttribute("aHeat", new THREE.BufferAttribute(this.emberHeatArr, 1));

    this.emberMat = new THREE.ShaderMaterial({
      transparent: true,
      depthTest: true,
      depthWrite: false,
      blending: THREE.NormalBlending,
      uniforms: {
        uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) },
      },
      vertexShader: /* glsl */ `
        attribute float aSize;
        attribute float aLife;
        attribute float aHeat;
        varying float vLife;
        varying float vHeat;
        uniform float uPixelRatio;
        void main() {
          vLife = aLife;
          vHeat = aHeat;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mv;
          float dist = max(0.8, -mv.z);
          gl_PointSize = clamp((aSize * 200.0 * uPixelRatio) / dist, 0.0, 40.0);
        }
      `,
      fragmentShader: /* glsl */ `
        varying float vLife;
        varying float vHeat;
        void main() {
          if (vLife <= 0.005 || vLife >= 0.995) discard;
          // Fine glowing cyan-white qi shard & dark mist mote (zero orange balls)
          vec2 p = gl_PointCoord - 0.5;
          float shard = abs(p.x * 2.4 + p.y * 0.55) + abs(p.y * 1.15);
          float cut = 0.48 - smoothstep(0.45, 1.0, vLife) * 0.32;
          if (shard > cut) discard;
          vec3 col = mix(vec3(0.12, 0.86, 1.0), vec3(0.96, 0.995, 1.0), clamp(vHeat * 0.72 + (1.0 - shard), 0.0, 1.0));
          gl_FragColor = vec4(col, 0.92 * (1.0 - smoothstep(0.65, 1.0, vLife)));
        }
      `,
    });
    const emberPts = new THREE.Points(this.emberGeo, this.emberMat);
    emberPts.frustumCulled = false;
    emberPts.renderOrder = 22;
    this.root.add(emberPts);

    for (let i = 0; i < this.maxEmbers; i++) {
      this.embers.push({
        active: false,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        age: 0,
        maxAge: 1.0,
        size: 0,
        heat: 0.7,
      });
    }

    // ---- 3. Fine Realistic Fractured Concrete Gravel & Ash Specks ----
    this.gravelPosArr = new Float32Array(this.maxGravel * 3);
    this.gravelSizeArr = new Float32Array(this.maxGravel);
    this.gravelLifeArr = new Float32Array(this.maxGravel);
    this.gravelGeo = new THREE.BufferGeometry();
    this.gravelGeo.setAttribute("position", new THREE.BufferAttribute(this.gravelPosArr, 3));
    this.gravelGeo.setAttribute("aSize", new THREE.BufferAttribute(this.gravelSizeArr, 1));
    this.gravelGeo.setAttribute("aLife", new THREE.BufferAttribute(this.gravelLifeArr, 1));

    this.gravelMat = new THREE.ShaderMaterial({
      transparent: true,
      depthTest: true,
      depthWrite: false,
      uniforms: {
        uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) },
      },
      vertexShader: /* glsl */ `
        attribute float aSize;
        attribute float aLife;
        varying float vLife;
        uniform float uPixelRatio;
        void main() {
          vLife = aLife;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mv;
          float dist = max(0.8, -mv.z);
          gl_PointSize = clamp((aSize * 200.0 * uPixelRatio) / dist, 0.0, 18.0);
        }
      `,
      fragmentShader: /* glsl */ `
        varying float vLife;
        void main() {
          if (vLife <= 0.005 || vLife >= 0.995) discard;
          vec2 p = (gl_PointCoord - 0.5) * 2.0;
          // Sharp irregular tiny concrete chip silhouette (NOT a giant low-poly rock!)
          float r = length(p * vec2(1.0, 1.35));
          if (r > 0.85) discard;
          float shade = mix(0.16, 0.42, smoothstep(0.6, -0.5, p.y));
          float fade = 1.0 - smoothstep(0.75, 1.0, vLife);
          gl_FragColor = vec4(vec3(shade, shade * 0.98, shade * 0.96), fade * 0.92);
        }
      `,
    });
    const gravelPts = new THREE.Points(this.gravelGeo, this.gravelMat);
    gravelPts.frustumCulled = false;
    gravelPts.renderOrder = 16;
    this.root.add(gravelPts);

    for (let i = 0; i < this.maxGravel; i++) {
      this.gravel.push({
        active: false,
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        age: 0,
        maxAge: 2.0,
        size: 0,
      });
    }

    // ---- 4. Per-Fighter Ground Fracture Crater & Warm Crimson Dynamic PointLight ----
    for (let i = 0; i < 2; i++) {
      this.rigs.push(this.createRig());
    }
  }

  private createRig(): FighterAuraRig {
    // Realistic branching floor fracture cracks with molten ember fissures beneath feet
    const craterMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      uniforms: {
        uAlpha: { value: 0 },
        uGlow: { value: 0 },
        uTime: { value: 0 },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec2 vUv;
        uniform float uAlpha;
        uniform float uGlow;
        uniform float uTime;
        ${NOISE_GLSL}
        void main() {
          vec2 p = (vUv - 0.5) * 2.0;
          float r = length(p);
          if (r > 1.0) discard;
          float ang = atan(p.y, p.x);

          // High-detail organic jagged fracture network (realistic shattered concrete fissures!)
          float n1 = fbm(p * 6.5);
          float n2 = fbm(p * 14.0 + vec2(4.1, 2.7));
          float mainCrack = abs(sin(ang * 5.0 + n1 * 3.4));
          float subCrack = abs(sin(ang * 11.0 - n1 * 4.2 + n2 * 1.4));
          float ringCrack = abs(r - (0.38 + (n1 - 0.5) * 0.14));

          float c1 = (1.0 - smoothstep(0.0, 0.085 * (1.0 - r * 0.45), mainCrack)) * (1.0 - smoothstep(0.62, 0.96, r));
          float c2 = (1.0 - smoothstep(0.0, 0.055, subCrack)) * (1.0 - smoothstep(0.36, 0.80, r)) * 0.72;
          float c3 = (1.0 - smoothstep(0.0, 0.022, ringCrack)) * smoothstep(0.18, 0.35, r) * 0.65;
          float cracks = clamp(c1 + c2 + c3, 0.0, 1.0);

          // Subtle sunken dark concrete impact depression around center
          float pit = (1.0 - smoothstep(0.06, 0.52, r + (n1 - 0.5) * 0.16)) * 0.62;
          float mask = clamp(pit + cracks * 0.95, 0.0, 1.0) * (1.0 - smoothstep(0.82, 1.0, r));
          if (mask < 0.02) discard;

          vec3 crackedStone = vec3(0.06, 0.065, 0.075);
          float pulse = 0.76 + 0.24 * sin(uTime * 5.8 - r * 7.0);
          vec3 qiFissure = mix(vec3(0.10, 0.82, 0.98), vec3(0.94, 0.995, 1.0), smoothstep(0.35, 0.9, cracks * (1.0 - r * 0.6))) * cracks * uGlow * pulse * 1.25;

          gl_FragColor = vec4(crackedStone + qiFissure, mask * uAlpha);
        }
      `,
    });
    const craterGeo = new THREE.PlaneGeometry(3.8, 3.8);
    craterGeo.rotateX(-Math.PI / 2);
    const craterMesh = new THREE.Mesh(craterGeo, craterMat);
    craterMesh.position.set(0, 0.014, 0);
    craterMesh.visible = false;
    craterMesh.renderOrder = 4;
    this.root.add(craterMesh);

    const light = new THREE.PointLight(0x52e5ff, 0, 6.8, 1.7);
    light.position.set(0, 1.25, 0.22);
    this.root.add(light);

    // ---- REAL 3D Volumetric Twisted Flame Ribbon Tubes + Helical Vortex (ZERO flat PNG cards, ZERO puffy blob!) ----
    const flameMat = new THREE.ShaderMaterial({
      transparent: true,
      depthTest: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.NormalBlending,
      uniforms: {
        uTime: { value: 0 },
        uLevel: { value: 0 },
      },
      vertexShader: /* glsl */ `
        attribute float aRibbonSeed;
        attribute float aAlong;
        varying vec2 vUv;
        varying float vSeed;
        varying float vAlong;
        varying vec3 vNormalW;
        varying vec3 vViewDir;
        uniform float uTime;
        uniform float uLevel;
        void main() {
          vUv = uv;
          vSeed = aRibbonSeed;
          vAlong = aAlong;
          vec3 p = position;
          // Dynamic 3D whipping curl shooting upward along the true curved ribbon spine
          float s1 = sin(aAlong * 7.5 - uTime * 8.2 + aRibbonSeed * 23.0) * (0.045 + aAlong * 0.14);
          float s2 = cos(aAlong * 6.2 - uTime * 6.6 + aRibbonSeed * 17.0) * (0.04 + aAlong * 0.12);
          p.x += s1 * uLevel;
          p.z += s2 * uLevel;
          p.y *= (0.78 + 0.34 * uLevel);
          // Smooth breathing outward flare while awakening
          vec4 wp = modelMatrix * vec4(p, 1.0);
          vNormalW = normalize(mat3(modelMatrix) * normal);
          vViewDir = normalize(cameraPosition - wp.xyz);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec2 vUv;
        varying float vSeed;
        varying float vAlong;
        varying vec3 vNormalW;
        varying vec3 vViewDir;
        uniform float uTime;
        uniform float uLevel;
        ${NOISE_GLSL}
        void main() {
          if (uLevel <= 0.01) discard;
          // Fast flowing energy ripping up the 3D ribbon length
          float u = vUv.x; // 0 = base, 1 = razor-sharp tip
          float v = vUv.y; // around ribbon circumference
          float flow = u * 4.8 - uTime * 5.6 + vSeed * 9.0;
          float n1 = fbm(vec2(v * 5.5 + sin(flow * 0.7) * 0.65, flow));
          float n2 = fbm(vec2(v * 11.0 - n1 * 0.9, flow * 1.9 - uTime * 3.4));
          // Taper & tear into sharp curved Solo Leveling flame tongues
          float tipFade = 1.0 - smoothstep(0.68, 1.0, u);
          float baseFade = smoothstep(0.0, 0.08, u);
          float energy = (n1 * 0.66 + n2 * 0.44) * tipFade * baseFade + (1.0 - u) * 0.32;
          float thresh = 0.40 + (1.0 - uLevel) * 0.45 + u * 0.14;
          float mask = smoothstep(thresh, thresh + 0.06, energy);
          if (mask < 0.05) discard;

          // Silky upward-sweeping Murim spirit aura ribbons: electric cyan rim + pure luminous white inner flow!
          float rim = pow(1.0 - abs(dot(normalize(vNormalW), normalize(vViewDir))), 1.35);
          vec3 deepAqua   = vec3(0.05, 0.68, 0.88);
          vec3 electricCy = vec3(0.22, 0.92, 1.0);
          vec3 iceWhite   = vec3(0.96, 0.995, 1.0);

          float core = smoothstep(thresh + 0.08, thresh + 0.42, energy);
          vec3 col = mix(deepAqua, electricCy, smoothstep(0.0, 0.45, core));
          col = mix(col, iceWhite, smoothstep(0.38, 0.86, core * (1.0 - u * 0.38)));
          col = mix(col, electricCy, rim * 0.55);

          gl_FragColor = vec4(col, mask * 0.86);
        }
      `,
    });

    // Open-ended 3D helical energy vortex shell (invisible edges, pure vertical roaring flame tongues!)
    const vortexMat = new THREE.ShaderMaterial({
      transparent: true,
      depthTest: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uLevel: { value: 0 },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        varying vec3 vNormW;
        varying vec3 vViewD;
        void main() {
          vUv = uv;
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vNormW = normalize(mat3(modelMatrix) * normal);
          vViewD = normalize(cameraPosition - wp.xyz);
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec2 vUv;
        varying vec3 vNormW;
        varying vec3 vViewD;
        uniform float uTime;
        uniform float uLevel;
        ${NOISE_GLSL}
        void main() {
          if (uLevel <= 0.01) discard;
          float h = vUv.y;
          // Twist cylindrical UVs into upward-spinning fire streams
          float ang = vUv.x * 6.283185 + h * 4.2 - uTime * 3.8;
          vec2 uv1 = vec2(cos(ang) * 1.45 + sin(ang) * 0.35, h * 3.2 - uTime * 4.4);
          vec2 uv2 = vec2(sin(ang) * 2.2, h * 5.8 - uTime * 6.9);
          float f1 = fbm(uv1 + vec2(0.0, fbm(uv2) * 0.85));
          float f2 = fbm(uv2 * 1.5 - vec2(uTime * 1.2, h * 2.0));
          // Vertical roaring flame tongues fading smoothly to nothing before top/bottom edges!
          float env = smoothstep(0.0, 0.14, h) * (1.0 - smoothstep(0.45, 0.98, h));
          // Fresnel keeps energy hugging the sides/back like an anime power-up — never washes out center face!
          float fres = pow(clamp(1.0 - abs(dot(normalize(vNormW), normalize(vViewD))), 0.0, 1.0), 1.65);
          float val = (f1 * 0.65 + f2 * 0.55) * env * (0.35 + fres * 0.95);
          float mask = smoothstep(0.38, 0.52, val) * uLevel;
          if (mask < 0.04) discard;
          vec3 col = mix(vec3(0.10, 0.82, 0.98), vec3(0.94, 0.995, 1.0), smoothstep(0.42, 0.80, val));
          gl_FragColor = vec4(col * mask * 0.56, mask * 0.64);
        }
      `,
    });

    const flameGroup = new THREE.Group();
    flameGroup.visible = false;
    flameGroup.renderOrder = 13;

    // Build 12 true 3D curved tapered helical ribbon tubes spiraling from ground up past shoulders & head!
    const numTendrils = 12;
    for (let t = 0; t < numTendrils; t++) {
      const a0 = (t / numTendrils) * Math.PI * 2;
      const isOuter = t % 2 === 0;
      const rBase = isOuter ? 0.36 + (t % 3) * 0.06 : 0.24 + (t % 3) * 0.04;
      const hMax = isOuter ? 2.25 + (t % 3) * 0.22 : 1.88 + (t % 2) * 0.25;
      const twist = (t % 2 === 0 ? 1 : -1) * (1.55 + (t % 3) * 0.38);
      const pts: THREE.Vector3[] = [];
      const steps = 10;
      for (let s = 0; s <= steps; s++) {
        const u = s / steps;
        const ang = a0 + twist * Math.pow(u, 1.15);
        // Flare dramatically outward past shoulder height like roaring flame wings!
        const flare = isOuter ? Math.pow(u, 1.65) * 0.48 : Math.pow(u, 1.4) * 0.22;
        const rad = rBase * (1.0 - u * 0.18) + flare + Math.sin(u * Math.PI * 2.2 + t) * 0.07;
        // Bias slightly behind fighter (z < 0) so face & chest stay crystal-clear!
        pts.push(new THREE.Vector3(Math.cos(ang) * rad, 0.02 + u * hMax, Math.sin(ang) * rad * 0.72 - 0.12));
      }
      const curve = new THREE.CatmullRomCurve3(pts);
      const tubSegs = 28;
      const radSegs = 5;
      const geo = new THREE.TubeGeometry(curve, tubSegs, isOuter ? 0.072 : 0.052, radSegs, false);
      // Taper tube cross-section smoothly down to a razor-sharp curved tip!
      const posAttr = geo.attributes.position as THREE.BufferAttribute;
      const uvAttr = geo.attributes.uv as THREE.BufferAttribute;
      const cnt = posAttr.count;
      const alongArr = new Float32Array(cnt);
      const seedArr = new Float32Array(cnt).fill((t * 0.413) % 1.0);
      const cPt = new THREE.Vector3();
      const vPt = new THREE.Vector3();
      for (let i = 0; i < cnt; i++) {
        const u = uvAttr.getX(i); // 0 = base, 1 = tip along TubeGeometry
        alongArr[i] = u;
        curve.getPointAt(Math.min(1, Math.max(0, u)), cPt);
        vPt.fromBufferAttribute(posAttr, i);
        // Swell slightly near base-mid then taper cleanly to razor tip (0.04)
        const taper = Math.sin(Math.min(1, u) * Math.PI * 0.85) * 0.85 + 0.22 * (1.0 - u);
        const scale = Math.max(0.03, taper * (1.0 - Math.pow(u, 2.2)));
        vPt.sub(cPt).multiplyScalar(scale).add(cPt);
        posAttr.setXYZ(i, vPt.x, vPt.y, vPt.z);
      }
      geo.computeVertexNormals();
      geo.setAttribute("aAlong", new THREE.BufferAttribute(alongArr, 1));
      geo.setAttribute("aRibbonSeed", new THREE.BufferAttribute(seedArr, 1));
      const mesh = new THREE.Mesh(geo, flameMat);
      mesh.frustumCulled = false;
      mesh.renderOrder = 13;
      flameGroup.add(mesh);
    }

    // Inner dynamic roaring 3D vortex cone (open-ended, strictly Fresnel-rim visible!)
    const vortexGeo = new THREE.CylinderGeometry(0.18, 0.72, 2.28, 36, 16, true);
    vortexGeo.translate(0, 1.14, -0.06);
    const vortexMesh = new THREE.Mesh(vortexGeo, vortexMat);
    vortexMesh.frustumCulled = false;
    vortexMesh.renderOrder = 12;
    flameGroup.add(vortexMesh);

    this.root.add(flameGroup);

    return {
      craterMesh,
      craterMat,
      flameGroup,
      flameMat,
      vortexMat,
      craterGlow: 0,
      craterAlpha: 0,
      light,
      wispAcc: 0,
      fistAcc: 0,
      emberAcc: 0,
      dustAcc: 0,
    };
  }

  private spawnWisp(
    pos: THREE.Vector3,
    vel: THREE.Vector3,
    size: number,
    maxAge: number,
    heat: number,
    orbit?: { fighter: number; hand: 0 | 1; angle: number; radius: number; speed: number },
  ) {
    for (let i = 0; i < this.maxWisps; i++) {
      const w = this.wisps[i];
      if (!w.active) {
        w.active = true;
        w.pos.copy(pos);
        w.vel.copy(vel);
        w.age = 0;
        w.maxAge = maxAge;
        w.size = size;
        w.seed = Math.random();
        w.heat = heat;
        if (orbit) {
          w.orbitFighter = orbit.fighter;
          w.orbitHand = orbit.hand;
          w.orbitAngle = orbit.angle;
          w.orbitRadius = orbit.radius;
          w.orbitSpeed = orbit.speed;
        } else {
          w.orbitFighter = -1;
        }
        return;
      }
    }
  }

  private spawnEmber(pos: THREE.Vector3, vel: THREE.Vector3, size: number, maxAge: number, heat: number) {
    for (let i = 0; i < this.maxEmbers; i++) {
      const e = this.embers[i];
      if (!e.active) {
        e.active = true;
        e.pos.copy(pos);
        e.vel.copy(vel);
        e.age = 0;
        e.maxAge = maxAge;
        e.size = size;
        e.heat = heat;
        return;
      }
    }
  }

  private spawnGravel(pos: THREE.Vector3, vel: THREE.Vector3, size: number, maxAge: number) {
    for (let i = 0; i < this.maxGravel; i++) {
      const g = this.gravel[i];
      if (!g.active) {
        g.active = true;
        g.pos.copy(pos);
        g.vel.copy(vel);
        g.age = 0;
        g.maxAge = maxAge;
        g.size = size;
        return;
      }
    }
  }

  /** Fires realistic ground fracture, fine shattered concrete gravel spray, fiery updraft & ember explosion */
  triggerBurst(fighterIdx: number, worldPos: THREE.Vector3) {
    const rig = this.rigs[fighterIdx];
    if (!rig) return;

    rig.craterMesh.position.set(worldPos.x, 0.014, worldPos.z);
    rig.craterMesh.rotation.y = Math.random() * Math.PI * 2;
    rig.craterMesh.visible = true;
    rig.craterAlpha = 1.0;
    rig.craterGlow = 1.15;

    // Fine realistic fractured concrete chips & gravel blasting outward from the cracks (zero low-poly boulders!)
    for (let k = 0; k < 56; k++) {
      const ang = (k / 56) * Math.PI * 2 + (Math.random() - 0.5) * 0.25;
      const r0 = 0.22 + Math.random() * 0.95;
      const outSpd = 1.8 + Math.random() * 4.2;
      const vzRaw = Math.sin(ang) * outSpd;
      const vz = vzRaw > 0 ? Math.min(vzRaw, 1.55) : vzRaw;
      this.tmpV.set(worldPos.x + Math.cos(ang) * r0, 0.05 + Math.random() * 0.12, worldPos.z + Math.sin(ang) * Math.min(r0, 0.7));
      this.tmpV2.set(Math.cos(ang) * outSpd, 2.4 + Math.random() * 4.6, vz);
      this.spawnGravel(this.tmpV, this.tmpV2, 0.045 + Math.random() * 0.055, 1.6 + Math.random() * 1.4);
    }

    // Explosive swirling ember burst & fiery ground-to-sky updraft around the fighter silhouette
    for (let k = 0; k < 44; k++) {
      const ang = Math.random() * Math.PI * 2;
      const r0 = 0.24 + Math.random() * 0.58;
      this.tmpV.set(worldPos.x + Math.cos(ang) * r0, 0.15 + Math.random() * 1.55, worldPos.z - 0.14 + Math.sin(ang) * 0.25);
      this.tmpV2.set(Math.cos(ang) * (1.2 + Math.random() * 2.4), 1.8 + Math.random() * 3.8, (Math.random() - 0.5) * 1.2);
      this.spawnEmber(this.tmpV, this.tmpV2, 0.055 + Math.random() * 0.07, 0.75 + Math.random() * 0.9, 0.95);
    }

    for (let k = 0; k < 22; k++) {
      const ang = (k / 22) * Math.PI * 2;
      const r0 = 0.26 + Math.random() * 0.34;
      this.tmpV.set(worldPos.x + Math.cos(ang) * r0, 0.1 + Math.random() * 1.3, worldPos.z - 0.16);
      this.tmpV2.set(Math.cos(ang) * 0.9, 2.4 + Math.random() * 2.6, (Math.random() - 0.5) * 0.5);
      this.spawnWisp(this.tmpV, this.tmpV2, 0.42 + Math.random() * 0.38, 0.48 + Math.random() * 0.35, 0.95);
    }
  }

  reset() {
    for (const rig of this.rigs) {
      rig.craterMesh.visible = false;
      rig.craterAlpha = 0;
      rig.craterGlow = 0;
      rig.light.intensity = 0;
    }
    for (const w of this.wisps) w.active = false;
    for (const e of this.embers) e.active = false;
    for (const g of this.gravel) g.active = false;
    this.wispLifeArr.fill(0);
    this.emberLifeArr.fill(0);
    this.gravelLifeArr.fill(0);
    (this.wispGeo.attributes.aLife as THREE.BufferAttribute).needsUpdate = true;
    (this.emberGeo.attributes.aLife as THREE.BufferAttribute).needsUpdate = true;
    (this.gravelGeo.attributes.aLife as THREE.BufferAttribute).needsUpdate = true;
  }

  update(
    dt: number,
    time: number,
    fighters: {
      pos: THREE.Vector3;
      bones?: Record<string, THREE.Vector3>;
      handL?: THREE.Vector3;
      handR?: THREE.Vector3;
      visuals: AwakeningVisuals;
    }[],
    cameraPos?: THREE.Vector3,
    onEmitFloorDust?: (pos: THREE.Vector3, dir: THREE.Vector3, burst: boolean) => void,
  ) {
    const safeDt = Math.min(0.05, Math.max(0, dt));

    // 1. Emit organic bone-contour flame wisps, fluid fist spirals, floating embers & radial floor dust
    const contourBoneKeys = [
      "head",
      "spine_03",
      "spine_02",
      "upperarm_l",
      "upperarm_r",
      "lowerarm_l",
      "lowerarm_r",
      "pelvis",
      "thigh_l",
      "thigh_r",
      "calf_l",
      "calf_r",
    ];

    for (let i = 0; i < this.rigs.length; i++) {
      const rig = this.rigs[i];
      const f = fighters[i];
      if (!f) continue;
      const v = f.visuals;

      // Direction away from camera so contour wisps sit cleanly behind/along the fighter's silhouette (NEVER obscuring body!)
      this.tmpBack.set(0, 0, -1);
      if (cameraPos) {
        this.tmpBack.set(f.pos.x - cameraPos.x, 0, f.pos.z - cameraPos.z);
        if (this.tmpBack.lengthSq() > 0.01) this.tmpBack.normalize();
      }

      if (v.auraIntensity > 0.04 || v.burstIntensity > 0.04) {
        const ribbonLvl = Math.min(1.0, Math.max(v.auraIntensity, v.burstIntensity * 1.15));
        rig.flameGroup.visible = ribbonLvl > 0.04;
        rig.flameGroup.position.set(f.pos.x, Math.max(0, f.pos.y), f.pos.z);
        rig.flameGroup.rotation.y = time * 1.35 + i * 1.7;
        rig.flameMat.uniforms.uTime.value = time;
        rig.flameMat.uniforms.uLevel.value = ribbonLvl;
        rig.vortexMat.uniforms.uTime.value = time;
        rig.vortexMat.uniforms.uLevel.value = ribbonLvl;
        rig.light.position.set(f.pos.x, f.pos.y + 1.25, f.pos.z + 0.22);
        rig.light.intensity =
          v.auraIntensity * (2.8 + Math.sin(time * 12.5) * 0.45) + v.burstIntensity * 5.2;

        // Subtle edge-lick embers only (main flame mass comes from the true 3D twisting ribbon tubes & vortex shell!)
        rig.wispAcc += safeDt * (12 * v.auraIntensity + 20 * v.burstIntensity);
        while (rig.wispAcc >= 1) {
          rig.wispAcc -= 1;
          const bKey = contourBoneKeys[Math.floor(Math.random() * contourBoneKeys.length)];
          const bPos = f.bones?.[bKey];
          const base = bPos ?? this.tmpV.set(f.pos.x, f.pos.y + 0.35 + Math.random() * 1.25, f.pos.z);
          // Push slightly outward laterally and slightly behind silhouette plane so character face/chest stay 100% sharp!
          const sideSign = Math.random() < 0.5 ? -1 : 1;
          const latSpread = bKey === "head" ? 0.14 : bKey.includes("arm") ? 0.12 : 0.20;
          const px = base.x + sideSign * (0.06 + Math.random() * latSpread);
          const py = base.y + (Math.random() - 0.35) * 0.14;
          const pz = base.z + this.tmpBack.z * (0.10 + Math.random() * 0.12);
          this.tmpV.set(px, py, pz);
          this.tmpV2.set(
            sideSign * (0.14 + Math.random() * 0.38),
            1.15 + Math.random() * 1.65 + v.burstIntensity * 1.4,
            (Math.random() - 0.5) * 0.32,
          );
          const wSize = (bKey === "head" || bKey === "spine_03" ? 0.34 : 0.28) + Math.random() * 0.24;
          this.spawnWisp(this.tmpV, this.tmpV2, wSize, 0.34 + Math.random() * 0.30, 0.55 + v.burstIntensity * 0.35);
        }

        // B. Smooth luminous cyan-white spirit aura wrapping BOTH fists & forearms, rising upward around the shoulders
        const handPower = Math.max(v.fistSpiralIntensity, v.auraIntensity * 0.95);
        if (handPower > 0.05) {
          rig.fistAcc += safeDt * 64 * handPower;
          const hands = [f.handL, f.handR];
          const forearms = [f.bones?.["lowerarm_l"], f.bones?.["lowerarm_r"]];
          while (rig.fistAcc >= 1) {
            rig.fistAcc -= 1;
            const hIdx = (Math.random() < 0.5 ? 0 : 1) as 0 | 1;
            const hp = hands[hIdx];
            if (!hp) continue;
            const fa = forearms[hIdx];
            const tArm = Math.random();
            const ang = Math.random() * Math.PI * 2;
            const rad = 0.045 + Math.random() * 0.055;
            if (fa && tArm > 0.52) {
              // Silky forearm contour wisps streaming smoothly upward & back past the shoulders!
              const mixT = (tArm - 0.52) / 0.48;
              this.tmpV.set(
                THREE.MathUtils.lerp(hp.x, fa.x, mixT) + Math.cos(ang) * rad,
                THREE.MathUtils.lerp(hp.y, fa.y, mixT) + (Math.random() - 0.4) * 0.06,
                THREE.MathUtils.lerp(hp.z, fa.z, mixT) + Math.sin(ang) * rad - 0.03,
              );
              this.tmpV2.set(
                (Math.random() - 0.5) * 0.25,
                1.05 + Math.random() * 1.15,
                this.tmpBack.z * (0.28 + Math.random() * 0.35),
              );
              this.spawnWisp(this.tmpV, this.tmpV2, 0.20 + Math.random() * 0.14, 0.34 + Math.random() * 0.22, 0.88);
            } else {
              // Smooth luminous aura hugging the fist & curling gently upward
              this.tmpV.set(hp.x + Math.cos(ang) * rad, hp.y + (Math.random() - 0.5) * 0.06, hp.z + Math.sin(ang) * rad);
              this.tmpV2.set(0, 0.55 + Math.random() * 0.65, 0);
              this.spawnWisp(this.tmpV, this.tmpV2, 0.15 + Math.random() * 0.09, 0.26 + Math.random() * 0.16, 0.96, {
                fighter: i,
                hand: hIdx,
                angle: ang,
                radius: rad,
                speed: (hIdx === 0 ? 1 : -1) * (8.5 + Math.random() * 4.0),
              });
            }
            // Crisp glowing cyan-white mote rising off the knuckles
            this.tmpV2.set(-Math.sin(ang) * 0.75, 0.95 + Math.random() * 0.9, Math.cos(ang) * 0.75);
            this.spawnEmber(this.tmpV, this.tmpV2, 0.036 + Math.random() * 0.032, 0.36 + Math.random() * 0.26, 0.95);
          }
        }

        // B2. Levitating dark ground rock shards & stone chips lifting around the boots (Ref: Murim qi pressure!)
        if (Math.random() < safeDt * (16 * v.auraIntensity + 20 * v.burstIntensity)) {
          const ang = Math.random() * Math.PI * 2;
          const r0 = 0.28 + Math.random() * 0.82;
          this.tmpV.set(f.pos.x + Math.cos(ang) * r0, 0.03 + Math.random() * 0.08, f.pos.z + Math.sin(ang) * Math.min(r0, 0.55));
          this.tmpV2.set(
            Math.cos(ang) * (0.06 + Math.random() * 0.14),
            0.55 + Math.random() * 0.95,
            (Math.random() - 0.5) * 0.14,
          );
          // maxAge < 1.50 flags anti-gravity levitating stone chips in stepGravel!
          this.spawnGravel(this.tmpV, this.tmpV2, 0.028 + Math.random() * 0.044, 0.95 + Math.random() * 0.50);
        }

        // C. Floating incandescent ember sparks drifting upward around the fighter (matching both reference images!)
        rig.emberAcc += safeDt * (34 * v.auraIntensity + 28 * v.burstIntensity);
        while (rig.emberAcc >= 1) {
          rig.emberAcc -= 1;
          const ang = Math.random() * Math.PI * 2;
          const rad = 0.24 + Math.random() * 0.62;
          this.tmpV.set(
            f.pos.x + Math.cos(ang) * rad,
            f.pos.y + 0.08 + Math.random() * 1.68,
            f.pos.z + Math.sin(ang) * 0.36 - 0.05,
          );
          this.tmpV2.set(
            Math.cos(ang) * (0.28 + Math.random() * 0.65),
            0.95 + Math.random() * 1.85,
            (Math.random() - 0.5) * 0.5,
          );
          this.spawnEmber(this.tmpV, this.tmpV2, 0.042 + Math.random() * 0.052, 0.65 + Math.random() * 0.85, 0.78);
        }

        // D. Continuous 3D floor wind & dust sweeping radially outward across the ground (zero cylinder rings!)
        if (onEmitFloorDust && v.groundWindIntensity > 0.08) {
          rig.dustAcc += safeDt * (15 * v.groundWindIntensity + 22 * v.burstIntensity);
          while (rig.dustAcc >= 1) {
            rig.dustAcc -= 1;
            const ang = Math.random() * Math.PI * 2;
            const r0 = 0.34 + Math.random() * 0.42;
            this.tmpV.set(f.pos.x + Math.cos(ang) * r0, 0.06, f.pos.z + Math.sin(ang) * r0);
            this.tmpV2.set(Math.cos(ang), 0.14, Math.sin(ang));
            onEmitFloorDust(this.tmpV, this.tmpV2, v.burstIntensity > 0.25);
          }
        }
      } else {
        rig.flameGroup.visible = false;
        rig.flameMat.uniforms.uLevel.value = 0;
        rig.vortexMat.uniforms.uLevel.value = 0;
        rig.light.intensity = 0;
      }

      // Update ground fracture crater glow
      if (rig.craterMesh.visible) {
        const targetGlow = Math.max(v.auraIntensity * 0.82, v.burstIntensity * 1.35);
        rig.craterGlow = THREE.MathUtils.lerp(rig.craterGlow, targetGlow, Math.min(1, safeDt * 4.5));
        if (v.auraIntensity < 0.02 && v.burstIntensity < 0.02) {
          rig.craterAlpha = Math.max(0, rig.craterAlpha - safeDt * 0.14);
          if (rig.craterAlpha <= 0.01) rig.craterMesh.visible = false;
        }
        rig.craterMat.uniforms.uAlpha.value = rig.craterAlpha;
        rig.craterMat.uniforms.uGlow.value = rig.craterGlow;
        rig.craterMat.uniforms.uTime.value = time;
      }
    }

    // 2. Step organic flame wisps
    this.wispMat.uniforms.uTime.value = time;
    for (let i = 0; i < this.maxWisps; i++) {
      const w = this.wisps[i];
      if (!w.active) {
        this.wispLifeArr[i] = 0;
        continue;
      }
      w.age += safeDt;
      if (w.age >= w.maxAge) {
        w.active = false;
        this.wispLifeArr[i] = 0;
        continue;
      }
      const u = w.age / w.maxAge;
      if (w.orbitFighter >= 0) {
        const ff = fighters[w.orbitFighter];
        const hp = w.orbitHand === 0 ? ff?.handL : ff?.handR;
        if (hp) {
          w.orbitAngle += w.orbitSpeed * safeDt;
          const r = w.orbitRadius * (1.0 - u * 0.35);
          w.pos.set(
            hp.x + Math.cos(w.orbitAngle) * r,
            hp.y + Math.sin(w.orbitAngle * 0.5) * 0.05 + u * 0.18,
            hp.z + Math.sin(w.orbitAngle) * r,
          );
        } else {
          w.pos.addScaledVector(w.vel, safeDt);
        }
      } else {
        // Turbulent curl drift upward
        w.vel.x += Math.sin(time * 8.5 + w.seed * 31.0) * 1.4 * safeDt;
        w.vel.y += 1.2 * safeDt;
        w.pos.addScaledVector(w.vel, safeDt);
      }

      const i3 = i * 3;
      this.wispPosArr[i3] = w.pos.x;
      this.wispPosArr[i3 + 1] = w.pos.y;
      this.wispPosArr[i3 + 2] = w.pos.z;
      this.wispSizeArr[i] = w.size * (0.78 + u * 0.45);
      this.wispLifeArr[i] = u;
      this.wispSeedArr[i] = w.seed;
      this.wispHeatArr[i] = w.heat;
    }
    (this.wispGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (this.wispGeo.attributes.aSize as THREE.BufferAttribute).needsUpdate = true;
    (this.wispGeo.attributes.aLife as THREE.BufferAttribute).needsUpdate = true;
    (this.wispGeo.attributes.aSeed as THREE.BufferAttribute).needsUpdate = true;
    (this.wispGeo.attributes.aHeat as THREE.BufferAttribute).needsUpdate = true;

    // 3. Step incandescent floating embers
    for (let i = 0; i < this.maxEmbers; i++) {
      const e = this.embers[i];
      if (!e.active) {
        this.emberLifeArr[i] = 0;
        continue;
      }
      e.age += safeDt;
      if (e.age >= e.maxAge) {
        e.active = false;
        this.emberLifeArr[i] = 0;
        continue;
      }
      e.vel.x += Math.sin(time * 9.0 + i * 2.1) * 1.6 * safeDt;
      e.vel.z += Math.cos(time * 7.5 + i * 1.7) * 1.2 * safeDt;
      e.pos.addScaledVector(e.vel, safeDt);
      const i3 = i * 3;
      this.emberPosArr[i3] = e.pos.x;
      this.emberPosArr[i3 + 1] = e.pos.y;
      this.emberPosArr[i3 + 2] = e.pos.z;
      this.emberSizeArr[i] = e.size;
      this.emberLifeArr[i] = e.age / e.maxAge;
      this.emberHeatArr[i] = e.heat;
    }
    (this.emberGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (this.emberGeo.attributes.aSize as THREE.BufferAttribute).needsUpdate = true;
    (this.emberGeo.attributes.aLife as THREE.BufferAttribute).needsUpdate = true;
    (this.emberGeo.attributes.aHeat as THREE.BufferAttribute).needsUpdate = true;

    // 4. Step realistic fine fractured concrete gravel specks
    for (let i = 0; i < this.maxGravel; i++) {
      const g = this.gravel[i];
      if (!g.active) {
        this.gravelLifeArr[i] = 0;
        continue;
      }
      g.age += safeDt;
      if (g.age >= g.maxAge) {
        g.active = false;
        this.gravelLifeArr[i] = 0;
        continue;
      }
      // Levitating Murim qi pebbles (maxAge < 1.50) rise smoothly with subtle air drift; burst rocks fall with gravity
      if (g.maxAge < 1.50) {
        g.vel.y += 0.22 * safeDt;
        g.vel.x += Math.sin(time * 4.8 + i * 1.9) * 0.35 * safeDt;
        g.pos.addScaledVector(g.vel, safeDt);
      } else {
        g.vel.y -= 13.5 * safeDt;
        g.pos.addScaledVector(g.vel, safeDt);
        if (g.pos.y < 0.025) {
          g.pos.y = 0.025;
          if (g.vel.y < -0.4) {
            g.vel.y = -g.vel.y * 0.25;
            g.vel.x *= 0.55;
            g.vel.z *= 0.55;
          } else {
            g.vel.set(0, 0, 0);
          }
        }
      }
      const i3 = i * 3;
      this.gravelPosArr[i3] = g.pos.x;
      this.gravelPosArr[i3 + 1] = g.pos.y;
      this.gravelPosArr[i3 + 2] = g.pos.z;
      this.gravelSizeArr[i] = g.size;
      this.gravelLifeArr[i] = g.age / g.maxAge;
    }
    (this.gravelGeo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (this.gravelGeo.attributes.aSize as THREE.BufferAttribute).needsUpdate = true;
    (this.gravelGeo.attributes.aLife as THREE.BufferAttribute).needsUpdate = true;
  }
}
