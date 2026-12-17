// Karate Luta — Realism Overhaul + Anime Cinematic Renderer
// - Multi-Arena Manager: Houshi Onsen (real 3D GLB), Santuário da Montanha (outdoor sunlit dojo), Concreto Remasterizado
// - Bright balanced 4-light cinematic rig + RoomEnvironment IBL (fixes dark scene & darkened fighter faces)
// - Anime Cinematic Post-Processing: radial speed lines, sumi-e ink impact frames, screen-space shockwave & air-wake refraction
// - 10 Cinematic Fighter Entrance Cutscenes + per-frame kimono/obi cloth physics + dynamic combat camera
import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { ShaderPass } from "three/examples/jsm/postprocessing/ShaderPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { Match, MEvent, Region } from "./match";
import { audio, InputManager } from "./sys";
import { CombatVFX } from "./vfx";
import { AnatomicalXRay3D } from "./xray3d";
import { ArenaId, ArenaManager } from "./arenas";
import { CutsceneDef, CutsceneId, IntroCutsceneDirector } from "./cutscenes";
import { KoCinematicDirector } from "./koCinematic";
import { DestructiblePropSystem } from "./destructibles";
import { ComboCinematicDirector } from "./comboCinematic";
import { computeLimbMotionBlurParams } from "./rigValidator";
import { CombatCameraState, createCombatCameraState, stepCombatCamera } from "./combatCamera";
import { computeKarateStancePose } from "./adaptiveStance";
import { applyAnatomicalDeltas } from "./combatReactions";
import { getAwakeningVisuals } from "./awakening";
import { AwakeningVFXSystem } from "./awakeningVfx";

const rnd = (a = 0, b = 1) => a + Math.random() * (b - a);

/** High-contrast realistic ground ambient occlusion texture (tight contact core + soft penumbra) */
function makeContactShadowTex(innerAlpha: number, midAlpha: number): THREE.CanvasTexture {
  const s = 128;
  const cv = document.createElement("canvas");
  cv.width = cv.height = s;
  const ctx = cv.getContext("2d")!;
  const g = ctx.createRadialGradient(s * 0.5, s * 0.5, s * 0.04, s * 0.5, s * 0.5, s * 0.49);
  g.addColorStop(0, `rgba(12, 8, 5, ${innerAlpha})`);
  g.addColorStop(0.36, `rgba(14, 9, 6, ${midAlpha})`);
  g.addColorStop(0.72, `rgba(18, 12, 8, ${midAlpha * 0.32})`);
  g.addColorStop(1, "rgba(18, 12, 8, 0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, s, s);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Anime Cinematic + Photorealistic Post-Processing:
 *  - Screen-space compressed-air shockwave & limb-wake refraction
 *  - Bright balanced tonal contrast (never crushes faces or shadows to black!)
 *  - Radial Anime Speed Lines near viewport edges on heavy impacts, dashes & cutscenes
 *  - Illustrated Sumi-e Ink & Crimson Anime Impact Frames on critical hits / finishers / KOs */
const PostShader = {
  uniforms: {
    tDiffuse: { value: null },
    uDir: { value: new THREE.Vector2() },
    uRad: { value: 0 },
    uC: { value: new THREE.Vector2(0.5, 0.5) },
    uAb: { value: 0 },
    uVig: { value: 0.22 },
    uGrain: { value: 0.018 },
    uTime: { value: 0 },
    uDesat: { value: 0 },
    uFlash: { value: 0 },
    uImpact: { value: 0 },
    uImpactMode: { value: 0 },
    uSpeedLines: { value: 0 },
    uRes: { value: new THREE.Vector2(1280, 720) },
    // Screen-space air refraction shockwave
    uWaveT: { value: 2.0 },
    uWaveC: { value: new THREE.Vector2(0.5, 0.5) },
    uWaveStr: { value: 0.0 },
    uWaveSize: { value: 0.16 },
    // Professional shutter-angle directional limb motion blur + face-sharpness protection
    uLimbBlurC: { value: new THREE.Vector2(0.5, 0.5) },
    uLimbBlurV: { value: new THREE.Vector2(0.0, 0.0) },
    uLimbBlurR: { value: 0.20 },
    uLimbBlurStr: { value: 0.0 },
    uFace0: { value: new THREE.Vector4(0.35, 0.65, 0.055, 0.095) },
    uFace1: { value: new THREE.Vector4(0.65, 0.65, 0.055, 0.095) },
    // Optical Rack-Focus Depth-of-Field (reads true WebGL2 DepthTexture!)
    tDepth: { value: null },
    uDofStr: { value: 0.0 },
    uDofFocusDist: { value: 3.5 },
    uDofFocusRange: { value: 1.0 },
    uCamNear: { value: 0.1 },
    uCamFar: { value: 140.0 },
    // Serious Tekken PBR finish (zero cartoon silhouette outline!)
    uOutlineStr: { value: 0.0 },
    // Continuous localized anime energy air-distortion shimmer around Awakened fighter
    uAuraDistortC: { value: new THREE.Vector2(0.5, 0.5) },
    uAuraDistortStr: { value: 0.0 },
    uAuraDistortR: { value: 0.24 },
  },
  vertexShader: "varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }",
  fragmentShader: `
    uniform sampler2D tDiffuse;
    uniform sampler2D tDepth;
    uniform vec2 uDir;
    uniform float uRad;
    uniform vec2 uC;
    uniform float uAb;
    uniform float uVig;
    uniform float uGrain;
    uniform float uTime;
    uniform float uDesat;
    uniform float uFlash;
    uniform float uImpact;
    uniform float uImpactMode;
    uniform float uSpeedLines;
    uniform vec2 uRes;
    uniform float uWaveT;
    uniform vec2 uWaveC;
    uniform float uWaveStr;
    uniform float uWaveSize;
    uniform vec2 uLimbBlurC;
    uniform vec2 uLimbBlurV;
    uniform float uLimbBlurR;
    uniform float uLimbBlurStr;
    uniform vec4 uFace0;
    uniform vec4 uFace1;
    uniform float uDofStr;
    uniform float uDofFocusDist;
    uniform float uDofFocusRange;
    uniform float uCamNear;
    uniform float uCamFar;
    uniform float uOutlineStr;
    uniform vec2 uAuraDistortC;
    uniform float uAuraDistortStr;
    uniform float uAuraDistortR;
    varying vec2 vUv;

    float rand(vec2 co){ return fract(sin(dot(co, vec2(12.9898, 78.233))) * 43758.5453); }

    float linearDepth(vec2 coord) {
      float z = texture2D(tDepth, clamp(coord, 0.001, 0.999)).x;
      float zn = 2.0 * z - 1.0;
      return (2.0 * uCamNear * uCamFar) / max(0.0001, (uCamFar + uCamNear - zn * (uCamFar - uCamNear)));
    }

    void main(){
      vec2 uv = vUv;
      float aspect = uRes.x / max(1.0, uRes.y);
      vec2 asp = vec2(aspect, 1.0);
      float extraAb = 0.0;

      // 1. Subtle heavy-impact pressure pulse (zero constant distorted air around normal characters!)
      if (uWaveT < 1.0 && uWaveStr > 0.0005) {
        vec2 diffV = (uv - uWaveC) * asp;
        float dist = length(diffV);
        float ringR = uWaveT * 0.92;
        float band = abs(dist - ringR);
        if (band < uWaveSize && dist > 0.001) {
          float phase = (dist - ringR) / uWaveSize;
          float env = (1.0 - phase * phase);
          float ripple = sin(phase * 3.14159265) * env * (1.0 - uWaveT);
          vec2 dirW = normalize(uv - uWaveC);
          uv += dirW * ripple * uWaveStr * 0.45;
          extraAb += abs(ripple) * uWaveStr * 0.30;
        }
      }

      // 1b. Continuous localized heat-shimmer & rising air refraction strictly around an Awakened fighter's outer perimeter!
      if (uAuraDistortStr > 0.005) {
        vec2 dA = (uv - uAuraDistortC) * asp;
        float rA = length(dA);
        if (rA < uAuraDistortR * 1.45 && rA > 0.045) {
          float fall = exp(-(rA * rA) / max(0.004, uAuraDistortR * uAuraDistortR * 0.52));
          // Strictly perimeter ring so the character's face & torso stay razor sharp while air shimmers around them!
          float perimeter = smoothstep(0.065, 0.16, rA) * fall;
          float wave1 = sin(uv.y * 46.0 - uTime * 15.0 + dA.x * 16.0);
          float wave2 = cos(uv.x * 38.0 + uTime * 11.5 - dA.y * 18.0);
          vec2 dirA = dA / max(0.002, rA);
          uv += (dirA * wave1 * 0.65 + vec2(wave2, wave1 * 0.45) * 0.35) * perimeter * uAuraDistortStr * 0.0095;
          extraAb += perimeter * uAuraDistortStr * 0.0022;
        }
      }

      // 2. Professional 12-Tap Gaussian-Weighted Cinema Motion Blur (directional limb velocity + camera/dash blur)
      //    Automatically preserves fighter faces razor-sharp while fast punches, kicks & dashes streak cleanly!
      vec2 toC = uv - uC;
      vec2 localVel = uDir + toC * uRad;
      if (uLimbBlurStr > 0.01) {
        vec2 dLimb = (uv - uLimbBlurC) * asp;
        float limbFall = exp(-dot(dLimb, dLimb) / max(0.004, uLimbBlurR * uLimbBlurR));
        // Protect both fighters' faces so facial expressions remain 100% crisp during fast strikes
        float f0 = length((uv - uFace0.xy) / max(vec2(0.02), uFace0.zw));
        float f1 = length((uv - uFace1.xy) / max(vec2(0.02), uFace1.zw));
        float faceKeep = smoothstep(0.65, 1.25, min(f0, f1));
        localVel += uLimbBlurV * (limbFall * uLimbBlurStr * (0.28 + 0.72 * faceKeep));
      }

      float velMag = length(localVel);
      float ab = (uAb + extraAb) * (0.35 + length(toC));
      vec3 col = vec3(0.0);
      if (velMag > 0.00045 || ab > 0.00025) {
        float wSum = 0.0;
        for (int i = 0; i < 12; i++) {
          float t = (float(i) / 11.0) - 0.5;
          // Smooth bell-curve shutter kernel eliminates stepped ghost artifacts
          float w = exp(-t * t * 5.2);
          vec2 sUv = clamp(uv + localVel * t, 0.001, 0.999);
          if (ab > 0.00025) {
            col.r += texture2D(tDiffuse, clamp(sUv + toC * ab, 0.001, 0.999)).r * w;
            col.g += texture2D(tDiffuse, sUv).g * w;
            col.b += texture2D(tDiffuse, clamp(sUv - toC * ab, 0.001, 0.999)).b * w;
          } else {
            col += texture2D(tDiffuse, sUv).rgb * w;
          }
          wSum += w;
        }
        col /= max(0.001, wSum);
      } else {
        col = texture2D(tDiffuse, uv).rgb;
      }

      // 2c. Crisp Black Anime Contour Outline on foreground 3D characters (Depth-discontinuity Sobel — hole-free!)
      if (uOutlineStr > 0.01) {
        vec2 px = 1.25 / max(vec2(320.0), uRes);
        float dC = linearDepth(uv);
        float dL = linearDepth(uv + vec2(-px.x, 0.0));
        float dR = linearDepth(uv + vec2(px.x, 0.0));
        float dU = linearDepth(uv + vec2(0.0, px.y));
        float dD = linearDepth(uv + vec2(0.0, -px.y));
        float minD = min(dC, min(min(dL, dR), min(dU, dD)));
        if (minD < 8.6) {
          float maxDiff = max(max(abs(dC - dL), abs(dC - dR)), max(abs(dC - dU), abs(dC - dD)));
          float relEdge = maxDiff / max(0.35, minD);
          float fgFade = 1.0 - smoothstep(6.2, 8.6, minD);
          float edgeMask = smoothstep(0.026, 0.072, relEdge) * fgFade * uOutlineStr;
          col = mix(col, vec3(0.02, 0.018, 0.024), clamp(edgeMask * 0.86, 0.0, 0.86));
        }
      }

      // 3. True Optical Cinema Rack-Focus Depth-of-Field Bokeh (separates foreground fallen fighter vs standing victor!)
      if (uDofStr > 0.01) {
        float cDepth = linearDepth(uv);
        float cDiff = abs(cDepth - uDofFocusDist);
        float cCoc = smoothstep(uDofFocusRange * 0.22, uDofFocusRange * 1.45, cDiff) * uDofStr;
        if (cCoc > 0.015) {
          vec3 acc = col * 0.85;
          float wSum = 0.85;
          // 14-tap golden-angle Vogel cinema bokeh disk (crisp foreground blur & dreamy background bokeh!)
          float maxR = 0.0145 * cCoc;
          vec2 texelAsp = vec2(1.0 / aspect, 1.0);
          for (int k = 1; k <= 14; k++) {
            float fk = float(k);
            float rad = sqrt(fk / 14.0) * maxR;
            float ang = fk * 2.3999632;
            vec2 off = vec2(cos(ang), sin(ang)) * rad * texelAsp;
            vec2 sUv = clamp(uv + off, 0.002, 0.998);
            float sDepth = linearDepth(sUv);
            float sCoc = smoothstep(uDofFocusRange * 0.22, uDofFocusRange * 1.45, abs(sDepth - uDofFocusDist)) * uDofStr;
            // Prevent sharp foreground edges from leaking into blurred background while letting out-of-focus foreground bloom naturally!
            float bgGate = sDepth < cDepth ? max(sCoc, 0.18) : 1.0;
            float w = clamp(max(cCoc, sCoc) * bgGate, 0.12, 1.0);
            acc += texture2D(tDiffuse, sUv).rgb * w;
            wSum += w;
          }
          col = mix(col, acc / wSum, clamp(cCoc * 1.15, 0.0, 1.0));
        }
      }

      // Serious Photorealistic Tekken Film Grading (crisp natural midtones, subtle cinematic tension during slow-mo)
      float l = dot(col, vec3(0.299, 0.587, 0.114));
      col = mix(vec3(l), col, 1.04 - uDesat * 0.36);
      col = clamp(col, 0.0, 1.0);
      col = mix(col, vec3(l) * vec3(0.88, 0.93, 1.02), uDesat * 0.38);

      // Subtle Tekken Kinetic Edge Focus during heavy strikes / head kicks (ZERO cartoon manga speed lines!)
      if (uSpeedLines > 0.01) {
        vec2 cOff = (vUv - uC) * asp;
        float rDist = length(cOff);
        float focusEdge = smoothstep(0.36, 0.96, rDist) * uSpeedLines;
        col *= mix(1.0, 0.78, clamp(focusEdge * 0.55, 0.0, 0.45));
      }

      // Serious Tekken 7/8 Slow-Motion & Heavy Impact Film Grade (photographic contrast punch + warm impact glow, ZERO comic posterization!)
      if (uImpact > 0.01) {
        float dist = length(toC * asp);
        vec3 crisp = clamp((col - 0.44) * 1.24 + 0.44, 0.0, 1.0);
        vec3 grade = crisp;
        if (uImpactMode < 1.5) {
          // Mode 1: Crisp Heavy Counter Focus
          grade = mix(crisp, crisp * vec3(1.04, 1.01, 0.96), 0.55);
          grade += vec3(0.14, 0.10, 0.06) * exp(-dist * 4.2);
        } else if (uImpactMode < 2.5) {
          // Mode 2: Head-Kick Slow-Motion Heavy Impact Grade (dramatic steel vignette + warm contact core)
          float edgeDark = smoothstep(0.24, 0.95, dist);
          grade = mix(crisp * vec3(1.08, 1.00, 0.92), crisp * vec3(0.72, 0.78, 0.88), edgeDark * 0.62);
          grade += vec3(0.24, 0.13, 0.05) * exp(-dist * 4.0);
        } else if (uImpactMode < 3.5) {
          // Mode 3: Decisive KO Dramatic Film Grade
          float edgeDark = smoothstep(0.20, 0.92, dist);
          grade = mix(crisp * vec3(1.08, 0.94, 0.90), crisp * vec3(0.62, 0.64, 0.70), edgeDark * 0.72);
          grade += vec3(0.26, 0.09, 0.06) * exp(-dist * 3.6);
        } else {
          // Mode 4: Serious High-Contrast Awakening Eruption Grade (dramatic dark-crimson pressure punch, fighter 100% sharp!)
          float lum = dot(col, vec3(0.299, 0.587, 0.114));
          vec2 dc = (vUv - uC) * asp;
          float rC = length(dc);
          float edgeDark = smoothstep(0.22, 0.92, rC);
          vec3 hiCon = clamp((col - 0.38) * 1.42 + 0.38, 0.0, 1.0);
          vec3 moody = mix(hiCon * vec3(1.10, 0.92, 0.84), vec3(lum * 0.48, lum * 0.12, lum * 0.14), edgeDark * 0.72);
          // Warm molten pressure core glow strictly behind/around perimeter without washing out the character
          float ringGlow = exp(-pow((rC - 0.18) / 0.14, 2.0));
          moody += vec3(0.42, 0.11, 0.03) * ringGlow * 0.55;
          grade = clamp(moody, 0.0, 1.0);
        }
        col = mix(col, grade, uImpactMode >= 3.5 ? uImpact * 0.62 : uImpact * 0.52);
      }

      // Clean studio lens vignette
      float v = smoothstep(1.12, 0.36, length((vUv - 0.5) * vec2(1.10, 1.0)));
      col *= mix(1.0, v, uVig);
      col += (rand(vUv + fract(uTime)) - 0.5) * uGrain;
      col += vec3(uFlash, uFlash * 0.94, uFlash * 0.88);
      gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
    }
  `,
};

export interface CinInfo {
  x: number;
  y: number;
  region: Region;
  bone: string;
  power: number;
  ko: boolean;
  decap: boolean;
  label: string;
  xray: boolean;
  dur: number;
}

export interface CutsceneStateInfo {
  active: boolean;
  def: CutsceneDef | null;
  fighterName: string;
  progress: number;
}

type CamStyle = "faceClose" | "limbClose" | "lowAngle" | "sideDrama" | "orbit";

export class View {
  renderer: THREE.WebGLRenderer;
  isSoftwareGl: boolean;
  scene = new THREE.Scene();
  cam = new THREE.PerspectiveCamera(30, 16 / 9, 0.1, 3600);
  composer: EffectComposer | null = null;
  post: ShaderPass;
  bloom: UnrealBloomPass | null = null;
  match: Match | null = null;
  vfx: CombatVFX;
  awakeningVfx: AwakeningVFXSystem;
  xray3d: AnatomicalXRay3D;
  arenas: ArenaManager;
  destructibles: DestructiblePropSystem;
  cutscene = new IntroCutsceneDirector();
  koCinematic = new KoCinematicDirector();
  comboCinematic = new ComboCinematicDirector();
  combatCam: CombatCameraState = createCombatCameraState();
  private sceneTarget: THREE.WebGLRenderTarget | null = null;
  private depthTex: THREE.DepthTexture | null = null;
  private breathEmitT: [number, number] = [0, 0];
  private steamEmitT: [number, number] = [0.08, 0.22];
  private dofStr = 0;
  private dofFocusDist = 3.5;
  private dofFocusRange = 1.0;

  // Bright 4-light rig driven per-arena
  hemiLight: THREE.HemisphereLight;
  keyLight: THREE.DirectionalLight;
  fillLight: THREE.DirectionalLight;
  rimLight: THREE.DirectionalLight;
  lamp: THREE.PointLight;
  private baseLampIntensity = 14;
  private baseHemiIntensity = 0.50;
  private baseFillIntensity = 1.02;
  private baseEnvIntensity = 0.36;

  // Realistic 3-part ground Ambient Occlusion rig per fighter (left foot, right foot, body core)
  private groundAO: Array<{
    core: THREE.Mesh;
    footL: THREE.Mesh;
    footR: THREE.Mesh;
    coreMat: THREE.MeshBasicMaterial;
    footLMat: THREE.MeshBasicMaterial;
    footRMat: THREE.MeshBasicMaterial;
  }>;
  private keyBasePos = new THREE.Vector3(-2.6, 5.4, -7.4);

  private running = false;
  private raf = 0;
  private loopTimer = 0;
  private last = 0;
  private _lastCutsceneNotified = false;
  private _lastCutsceneId: CutsceneId | null = null;
  onKoCaption: (caption: string | null) => void = () => {};
  onComboCaption: (caption: string | null) => void = () => {};

  // Camera & post state
  shake = 0;
  shakeT = 0;
  shakeDir = new THREE.Vector2(1, 0);
  shakeRoll = 0;
  hitZoom = 0;
  speedLines = 0;
  blurDir = new THREE.Vector2();
  blurAmt = 0;
  radial = 0;
  ab = 0;
  flash = 0;
  impactT = 0;
  impactDur = 0.07;
  impactMode = 1;
  waveT = 2.0;
  waveSpeed = 2.8;
  waveStr = 0;
  limbBlurC = new THREE.Vector2(0.5, 0.5);
  limbBlurV = new THREE.Vector2(0, 0);
  limbBlurR = 0.20;
  limbBlurStr = 0;
  private prevCamPos = new THREE.Vector3(0, 1.48, 6.2);

  cinK = 0;
  cinT = 0;
  cinStyle: CamStyle = "sideDrama";
  cinPoint = new THREE.Vector3(0, 1.2, 0);
  cinSide = 1;
  cinDefIdx = -1;
  cinBone = "spine_03";
  cinTrackHead = false;
  camPos = new THREE.Vector3(0, 1.48, 6.2);
  camLook = new THREE.Vector3(0, 1.08, 0);

  fps = 0;
  fpsN = 0;
  fpsT = 0;
  onCin: (c: CinInfo) => void = () => {};
  onLensBlood: (intensity: number) => void = () => {};
  onEvent: (e: MEvent) => void = () => {};
  onArenaStatus: (msg: string | null) => void = () => {};
  onCutsceneChange: (info: CutsceneStateInfo) => void = () => {};
  showcase: { focus: number; mode?: "title" | "select" } | null = null;
  private showcaseWalk: [
    { active: boolean; t: number; dur: number; fromX: number; toX: number; stepT: number },
    { active: boolean; t: number; dur: number; fromX: number; toX: number; stepT: number },
  ] = [
    { active: false, t: 0, dur: 0.9, fromX: -2.9, toX: -1.16, stepT: 0 },
    { active: false, t: 0, dur: 0.9, fromX: 2.9, toX: 1.16, stepT: 0 },
  ];
  input: InputManager | null = null;
  paused = false;
  tickHook: (() => void) | null = null;

  constructor(public canvas: HTMLCanvasElement, initialArena: ArenaId = "testgrid") {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });

    // Detect software WebGL (SwiftShader / llvmpipe) to keep rendering fluid & crisp without headless stalls
    const gl = this.renderer.getContext();
    const dbg = gl.getExtension("WEBGL_debug_renderer_info");
    const rendererStr = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL)) : "";
    this.isSoftwareGl = /SwiftShader|llvmpipe|Software|Microsoft Basic Render/i.test(rendererStr);

    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    // Enable real directional cast shadows on BOTH hardware GPU (2048px) and software WebGL (1024px) for realistic grounding!
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.96;

    // Subtle RoomEnvironment IBL (gentle realistic skin sheen without white haze)
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const roomEnv = new RoomEnvironment();
    this.scene.environment = pmrem.fromScene(roomEnv, 0.04).texture;
    this.scene.environmentIntensity = 0.36;
    roomEnv.dispose();
    pmrem.dispose();

    // Balanced 4-Point Cinematic Martial Arts Lighting Rig (warm sunset key casting real shadows + natural interior fill!)
    this.hemiLight = new THREE.HemisphereLight(0xffd9b0, 0x463222, 0.50);
    this.scene.add(this.hemiLight);

    this.keyLight = new THREE.DirectionalLight(0xffc882, 1.55);
    this.keyLight.position.set(-2.6, 5.4, -7.4);
    this.keyLight.castShadow = true;
    const shRes = this.isSoftwareGl ? 1024 : 2048;
    this.keyLight.shadow.mapSize.set(shRes, shRes);
    this.keyLight.shadow.camera.near = 0.8;
    this.keyLight.shadow.camera.far = 28;
    this.keyLight.shadow.camera.left = -6.2;
    this.keyLight.shadow.camera.right = 6.2;
    this.keyLight.shadow.camera.top = 4.6;
    this.keyLight.shadow.camera.bottom = -2.0;
    this.keyLight.shadow.bias = -0.00028;
    this.keyLight.shadow.normalBias = 0.018;
    this.keyLight.shadow.radius = 2.2;
    this.scene.add(this.keyLight);
    this.scene.add(this.keyLight.target);

    // Warm interior bounce front fill so faces, rough kimonos & fists stay sculpted and clear
    this.fillLight = new THREE.DirectionalLight(0xfff0dc, 1.02);
    this.fillLight.position.set(3.2, 4.4, 6.4);
    this.scene.add(this.fillLight);

    // Cool-neutral opposite bounce light for natural 3-point shadow separation
    this.rimLight = new THREE.DirectionalLight(0xb9cee8, 0.42);
    this.rimLight.position.set(-5.2, 3.6, 4.2);
    this.scene.add(this.rimLight);

    // Warm atmospheric lantern accent light
    this.lamp = new THREE.PointLight(0xff9b3c, 6.2, 15, 1.6);
    this.lamp.position.set(0, 3.85, -2.1);
    this.scene.add(this.lamp);

    // Multi-Arena Environment Manager + Destructible Arena Props
    this.arenas = new ArenaManager(this.scene, this.isSoftwareGl, (msg) => this.onArenaStatus(msg), this.renderer);
    this.destructibles = new DestructiblePropSystem(this.scene);
    this.awakeningVfx = new AwakeningVFXSystem(this.scene);
    this.setArena(initialArena);

    // Realistic 3-Part Per-Fighter Ground Contact Ambient Occlusion (crisper & more grounded under feet & torso)
    const coreTex = makeContactShadowTex(0.70, 0.36);
    const footTex = makeContactShadowTex(0.88, 0.46);
    const coreGeo = new THREE.PlaneGeometry(1.16, 0.82);
    const footGeo = new THREE.PlaneGeometry(0.42, 0.36);
    const makeAoPlane = (geo: THREE.BufferGeometry, tex: THREE.CanvasTexture, y: number, order: number) => {
      const mat = new THREE.MeshBasicMaterial({
        map: tex,
        transparent: true,
        opacity: 1,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.set(0, y, 0);
      mesh.renderOrder = order;
      this.scene.add(mesh);
      return { mesh, mat };
    };
    this.groundAO = [0, 1].map(() => {
      const c = makeAoPlane(coreGeo, coreTex, 0.010, 2);
      const fl = makeAoPlane(footGeo, footTex, 0.013, 3);
      const fr = makeAoPlane(footGeo, footTex, 0.013, 3);
      return { core: c.mesh, footL: fl.mesh, footR: fr.mesh, coreMat: c.mat, footLMat: fl.mat, footRMat: fr.mat };
    });

    // Pooled VFX + 3D bone-anchored X-Ray systems
    this.vfx = new CombatVFX(this.scene);
    this.xray3d = new AnatomicalXRay3D(this.scene);

    // Post-processing pipeline with WebGL2 DepthTexture for optical Rack-Focus Depth-of-Field (works on GPU & Software WebGL!)
    this.post = new ShaderPass(PostShader);
    const initW = Math.max(2, this.canvas.clientWidth || window.innerWidth);
    const initH = Math.max(2, this.canvas.clientHeight || window.innerHeight);
    this.depthTex = new THREE.DepthTexture(initW, initH);
    this.depthTex.type = THREE.UnsignedIntType;
    this.sceneTarget = new THREE.WebGLRenderTarget(initW, initH, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthTexture: this.depthTex,
      depthBuffer: true,
    });
    this.post.uniforms.tDepth.value = this.depthTex;
    this.composer = new EffectComposer(this.renderer, this.sceneTarget);
    // Attach a dedicated DepthTexture to renderTarget2 as well so EffectComposer ping-pong swaps always preserve real depth!
    const depthTex2 = new THREE.DepthTexture(initW, initH);
    depthTex2.type = THREE.UnsignedIntType;
    this.composer.renderTarget2.depthTexture = depthTex2;
    this.composer.renderTarget2.depthBuffer = true;
    this.composer.addPass(new RenderPass(this.scene, this.cam));
    this.bloom = null;
    this.composer.addPass(this.post);
    this.composer.addPass(new OutputPass());

    this.resize();
    window.addEventListener("resize", this.resize);
  }

  /** Switches active 3D arena and updates all 4 lights, exposure, sky & fog */
  setArena(id: ArenaId) {
    const p = this.arenas.setArena(id);
    audio.setArenaAcoustics(id);
    if (this.destructibles) this.destructibles.loadArena(id);
    this.renderer.toneMappingExposure = p.exposure;
    this.scene.environmentIntensity = p.envIntensity;

    this.hemiLight.color.setHex(p.hemiSky);
    this.hemiLight.groundColor.setHex(p.hemiGround);
    this.hemiLight.intensity = p.hemiIntensity;

    this.keyLight.color.setHex(p.keyColor);
    this.keyLight.intensity = p.keyIntensity;
    this.keyBasePos.set(p.keyPos[0], p.keyPos[1], p.keyPos[2]);
    this.keyLight.position.copy(this.keyBasePos);
    this.keyLight.target.position.set(0, 0.8, 0);
    this.keyLight.target.updateMatrixWorld();

    this.fillLight.color.setHex(p.fillColor);
    this.fillLight.intensity = p.fillIntensity;
    this.fillLight.position.set(p.fillPos[0], p.fillPos[1], p.fillPos[2]);

    this.rimLight.color.setHex(p.rimColor);
    this.rimLight.intensity = p.rimIntensity;
    this.rimLight.position.set(p.rimPos[0], p.rimPos[1], p.rimPos[2]);

    this.lamp.color.setHex(p.lampColor);
    this.lamp.intensity = p.lampIntensity;
    this.lamp.position.set(p.lampPos[0], p.lampPos[1], p.lampPos[2]);
    this.baseLampIntensity = p.lampIntensity;
    this.baseHemiIntensity = p.hemiIntensity;
    this.baseFillIntensity = p.fillIntensity;
    this.baseEnvIntensity = p.envIntensity;
  }

  getArena(): ArenaId {
    return this.arenas.activeId;
  }

  /** Launches one of the 10 cinematic entrance cutscenes before a fight (or in live preview) */
  startIntroCutscene(forcedId: CutsceneId | "auto" = "auto"): CutsceneDef | null {
    const m = this.match;
    if (!m) return null;
    m.cutsceneHold = true;
    const def = this.cutscene.start(m.f, forcedId);
    this._lastCutsceneNotified = true;
    this._lastCutsceneId = def.id;
    this.onCutsceneChange({
      active: true,
      def,
      fighterName: def.focusFighter === "both" ? `${m.f[0].def.name} vs ${m.f[1].def.name}` : m.f[0].def.name,
      progress: 0,
    });
    return def;
  }

  /** Smoothly skips active intro cutscene and transitions right into combat */
  skipIntroCutscene() {
    const m = this.match;
    if (!m || !this.cutscene.active) return;
    this.cutscene.skip(m.f);
    m.cutsceneHold = false;
    this._lastCutsceneNotified = false;
    this._lastCutsceneId = null;
    this.onCutsceneChange({ active: false, def: null, fighterName: "", progress: 1 });
  }

  isCutsceneActive(): boolean {
    return this.cutscene.active;
  }

  /** Triggers an MK11-style walk-in entrance from the outer side toward the large side showcase spot, stopping cleanly into idle pose */
  triggerShowcaseWalkIn(who: 0 | 1 | "both") {
    const m = this.match;
    if (!m) return;
    const slots: Array<0 | 1> = who === "both" ? [0, 1] : [who];
    for (const idx of slots) {
      const f = m.f[idx];
      const w = this.showcaseWalk[idx];
      w.active = true;
      w.t = 0;
      w.dur = 0.88;
      w.fromX = idx === 0 ? -2.95 : 2.95;
      const isSelectMode = this.showcase?.mode === "select";
      w.toX = isSelectMode ? (idx === 0 ? -0.64 : 0.64) : (idx === 0 ? -1.12 : 1.12);
      w.stepT = 0.12;
      f.x = w.fromX;
      f.y = 0;
      f.face = idx === 0 ? 1 : -1;
      f.ch.root.position.set(w.fromX, 0, 0);
      f.ch.root.rotation.set(0, idx === 0 ? Math.PI / 2 : -Math.PI / 2, 0);
      f.ch.play("MOVE_FORWARD", { loop: true, fade: 0.06, rate: 1.72, restart: true });
      f.ch.cloth.setExpression("focus");
      f.ch.cloth.pulse(idx === 0 ? 0.14 : -0.14, 0.04, 0.06);
    }
  }

  /** Renders a crisp real 3D headshot portrait dataURL of the fighter's actual 3D model for MK11 roster tiles */
  capturePortraitFromRoot(modelRoot: THREE.Object3D): string | null {
    try {
      const pw = 168;
      const ph = 204;
      const rt = new THREE.WebGLRenderTarget(pw, ph, {
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
      });
      const pScene = new THREE.Scene();
      pScene.background = new THREE.Color(0x16110e);
      pScene.environment = this.scene.environment;
      pScene.environmentIntensity = 0.42;

      const hemi = new THREE.HemisphereLight(0xffe6cc, 0x3b2a1e, 0.88);
      const key = new THREE.DirectionalLight(0xffdfb0, 1.95);
      key.position.set(-1.1, 2.0, 2.8);
      const fill = new THREE.DirectionalLight(0xeef4ff, 0.95);
      fill.position.set(1.5, 1.7, 2.4);
      const rim = new THREE.DirectionalLight(0x5b8cff, 0.78);
      rim.position.set(1.8, 1.9, -1.4);
      pScene.add(hemi, key, fill, rim);

      const prevParent = modelRoot.parent;
      const prevPos = modelRoot.position.clone();
      const prevRot = modelRoot.rotation.clone();
      const prevScale = modelRoot.scale.clone();

      modelRoot.position.set(0, 0, 0);
      modelRoot.rotation.set(0, 0.08, 0);
      pScene.add(modelRoot);
      modelRoot.updateMatrixWorld(true);

      // Lock camera dead-center onto the actual 3D head bone world position so EVERY fighter's face is perfectly framed!
      const headPos = new THREE.Vector3(0, 1.56, 0);
      let headBone: THREE.Object3D | null = null;
      modelRoot.traverse((o) => {
        if (!headBone && (o.name === "head" || o.name.toLowerCase().includes("head"))) headBone = o;
      });
      if (headBone) {
        (headBone as THREE.Object3D).getWorldPosition(headPos);
      } else {
        const box = new THREE.Box3().setFromObject(modelRoot);
        if (!box.isEmpty()) {
          headPos.set((box.min.x + box.max.x) * 0.5, box.max.y - 0.16, (box.min.z + box.max.z) * 0.5);
        }
      }

      const pCam = new THREE.PerspectiveCamera(23, pw / ph, 0.05, 20);
      pCam.position.set(headPos.x + 0.04, headPos.y + 0.05, headPos.z + 0.90);
      pCam.lookAt(headPos.x, headPos.y + 0.03, headPos.z);

      const prevTarget = this.renderer.getRenderTarget();
      this.renderer.setRenderTarget(rt);
      this.renderer.render(pScene, pCam);
      const buf = new Uint8Array(pw * ph * 4);
      this.renderer.readRenderTargetPixels(rt, 0, 0, pw, ph, buf);
      this.renderer.setRenderTarget(prevTarget);
      rt.dispose();

      // Restore model cleanly back to its original parent/transform
      modelRoot.position.copy(prevPos);
      modelRoot.rotation.copy(prevRot);
      modelRoot.scale.copy(prevScale);
      if (prevParent) prevParent.add(modelRoot);
      modelRoot.updateMatrixWorld(true);

      // Flip Y vertically & apply linear -> sRGB gamma onto a 2D canvas so 3D portrait tiles look vivid and studio-lit
      const cv = document.createElement("canvas");
      cv.width = pw;
      cv.height = ph;
      const ctx = cv.getContext("2d")!;
      const img = ctx.createImageData(pw, ph);
      const srgbLut = new Uint8Array(256);
      for (let i = 0; i < 256; i++) {
        const lin = i / 255;
        const s = lin <= 0.0031308 ? lin * 12.92 : 1.055 * Math.pow(lin, 1 / 2.4) - 0.055;
        srgbLut[i] = Math.min(255, Math.max(0, Math.round(s * 255)));
      }
      for (let y = 0; y < ph; y++) {
        const srcRow = (ph - 1 - y) * pw * 4;
        const dstRow = y * pw * 4;
        for (let x = 0; x < pw * 4; x += 4) {
          img.data[dstRow + x] = srgbLut[buf[srcRow + x]];
          img.data[dstRow + x + 1] = srgbLut[buf[srcRow + x + 1]];
          img.data[dstRow + x + 2] = srgbLut[buf[srcRow + x + 2]];
          img.data[dstRow + x + 3] = 255;
        }
      }
      ctx.putImageData(img, 0, 0);
      return cv.toDataURL("image/jpeg", 0.9);
    } catch {
      return null;
    }
  }

  /** Launches the 5-beat Spinning Head-Kick KO Finisher + Rack-Focus sequence on demand (preview or live KO) */
  startKoFinisher(winnerIdx = 0, loserIdx = 1, stagedDemo = false) {
    const m = this.match;
    if (!m) return;
    this.cutscene.active = false;
    this.comboCinematic.stop();
    m.cutsceneHold = false;
    m.comboCinematicHold = false;
    m.koCinematicHold = true;
    this.onComboCaption(null);
    this.koCinematic.start(m.f, winnerIdx, loserIdx, { stagedDemo });
  }

  /** Stops active KO cinematic cleanly (e.g., on restart/menu/skip) */
  stopKoFinisher() {
    if (this.koCinematic.active) {
      this.koCinematic.stop();
      if (this.match) this.match.koCinematicHold = false;
      this.onKoCaption(null);
      this.dofStr = 0;
    }
  }

  /** Launches the 6-hit Kyokushin Cinematic Combo (punches & kicks to torso/leg + explosive spinning launch kick!) */
  startComboCinematic(attIdx = 0) {
    const m = this.match;
    if (!m || this.koCinematic.active) return;
    this.cutscene.active = false;
    m.cutsceneHold = false;
    m.comboCinematicHold = true;
    this.comboCinematic.start(m.f, attIdx);
  }

  stopComboCinematic() {
    if (this.comboCinematic.active) {
      this.comboCinematic.stop();
      if (this.match) {
        this.match.comboCinematicHold = false;
        for (const f of this.match.f) {
          if (f.state !== "dead") {
            f.state = "idle";
            f.move = null;
            f.tm = null;
            f.vx = 0;
            f.vy = 0;
            f.y = 0;
            f.ch.play(f.def.idleAnim, { loop: true, fade: 0.16, rate: f.def.idleRate });
          }
        }
      }
      this.onComboCaption(null);
    }
  }

  setMatch(m: Match) {
    if (this.match) this.match.f.forEach((f) => this.scene.remove(f.ch.root));
    this.match = m;
    this.cutscene.active = false;
    this.koCinematic.stop();
    this.comboCinematic.stop();
    this.combatCam = createCombatCameraState();
    m.cutsceneHold = false;
    m.koCinematicHold = false;
    m.comboCinematicHold = false;
    this.dofStr = 0;
    this.onKoCaption(null);
    this.onComboCaption(null);
    this.onCutsceneChange({ active: false, def: null, fighterName: "", progress: 1 });
    this.vfx.resetRound();
    this.destructibles.resetRound();
    this.arenas.resetDynamicSnow();
    this.xray3d.clear();
    m.f.forEach((f) => this.scene.add(f.ch.root));
    m.onEvent = (e) => this.handle(e);
  }

  resize = () => {
    const w = Math.max(2, this.canvas.clientWidth || window.innerWidth);
    const h = Math.max(2, this.canvas.clientHeight || window.innerHeight);
    this.renderer.setSize(w, h, false);
    if (this.composer) {
      this.composer.setSize(w, h);
    }
    this.cam.aspect = w / h;
    this.cam.updateProjectionMatrix();
    this.post.uniforms.uRes.value.set(w, h);
  };

  private screenOf(p: THREE.Vector3) {
    const v = p.clone().project(this.cam);
    return { x: (v.x * 0.5 + 0.5) * 100, y: (-v.y * 0.5 + 0.5) * 100 };
  }

  private triggerImpactFrame(mode: 1 | 2 | 3 | 4, dur: number) {
    this.impactMode = mode;
    this.impactDur = dur;
    this.impactT = dur;
  }

  private handle(e: MEvent) {
    const m = this.match!;
    const s = m.settings;
    this.onEvent(e);
    switch (e.t) {
      case "swing":
        audio.whoosh(e.move.power, e.move.kind, !!e.move.spin);
        if (Math.random() < 0.65) audio.cloth();
        if (e.move.power >= 3 && Math.random() < 0.55) audio.kiai();
        break;

      case "trail": {
        this.vfx.emitAirTrail(e.prev, e.pos, e.vel, e.power, e.spin, e.kind, e.combo);
        if (s.blur && e.speed > 3.4) {
          const sA = this.screenOf(e.prev);
          const sB = this.screenOf(e.pos);
          const mb = computeLimbMotionBlurParams(
            sA.x / 100,
            1 - sA.y / 100,
            sB.x / 100,
            1 - sB.y / 100,
            e.speed,
            e.power,
            e.spin,
          );
          if (mb.strength > this.limbBlurStr * 0.7) {
            this.limbBlurC.set(mb.centerX, mb.centerY);
            this.limbBlurV.set(mb.velX, mb.velY);
            this.limbBlurR = mb.radius;
            this.limbBlurStr = Math.max(this.limbBlurStr, mb.strength);
          }
          if (e.speed > 6.5) {
            this.blurDir.set(THREE.MathUtils.clamp(e.vel.x * 0.0011, -0.018, 0.018), THREE.MathUtils.clamp(e.vel.y * 0.0008, -0.010, 0.010));
            this.blurAmt = Math.max(this.blurAmt, Math.min(0.85, (e.speed - 4.0) / 11));
          }
        }
        if (e.kind === "foot" && e.speed > 4.2) {
          const low = e.pos.y < 0.72;
          if (Math.random() < (low ? 0.65 : 0.25)) {
            this.vfx.emitDustBillow(
              new THREE.Vector3(e.pos.x, 0.025, rnd(-0.15, 0.15)),
              new THREE.Vector3(Math.sign(e.vel.x) * rnd(0.9, 2.2), rnd(0.12, 0.38), rnd(-0.22, 0.22)),
              low ? rnd(0.38, 0.65) : rnd(0.28, 0.48),
              low ? rnd(0.26, 0.44) : rnd(0.18, 0.34),
              rnd(0.45, 0.78),
              0.30,
            );
          }
        }
        break;
      }

      case "hit": {
        const df = m.f[e.def];
        const isHeadKick =
          !e.blocked &&
          e.move.kind === "kick" &&
          (e.region === "head" || e.move.id === "round" || e.move.id === "wheel" || e.move.id === "k540" || e.move.id === "axe" || e.move.id === "diveKick");
        audio.hit(e.move.kind, e.power, e.region, e.blocked, e.decap);
        if (!e.blocked && (isHeadKick || e.ribBreak || e.ko || (e.counter && e.power >= 3))) {
          audio.bone(true);
        } else if (!e.blocked && e.power >= 3) {
          audio.bone(false);
        }
        const isKneeSpin = e.move.id === "spinLowKnee";
        const isAxe = e.move.id === "axe";
        const isLateralHead = e.move.id === "round" || e.move.id === "wheel" || e.move.id === "k540";
        const shakeAmt = (e.blocked
          ? 0.24 + e.power * 0.08
          : 0.42 + e.power * 0.44 + (isHeadKick ? 0.56 : 0) + (isAxe ? 0.28 : 0) + (isKneeSpin || e.move.spin ? 0.30 : 0) + (e.counter ? 0.28 : 0) + (e.ko ? 0.72 : 0)) * s.shake;
        this.shake = Math.max(this.shake, shakeAmt);
        if (isAxe && !e.blocked) {
          // Uchi Kakato Otoshi: crushing vertical downward slam camera jolt + vertical motion streak!
          this.shakeDir.set((e.dir.x || 1) * 0.18, -1.0).normalize();
          this.blurDir.set((e.dir.x || 1) * 0.004, -0.024);
          this.blurAmt = Math.max(this.blurAmt, 0.94);
        } else if (isLateralHead && !e.blocked) {
          // Jodan Mawashi-geri: sharp horizontal whip-pan camera kick + directional lateral streak!
          this.shakeDir.set(e.dir.x || 1, 0.16).normalize();
          this.blurDir.set((e.dir.x || 1) * 0.022, 0.004);
          this.blurAmt = Math.max(this.blurAmt, 0.86);
        } else if (isKneeSpin && !e.blocked) {
          this.shakeDir.set(e.dir.x || 1, -0.46).normalize();
          this.blurDir.set((e.dir.x || 1) * 0.017, -0.008);
          this.blurAmt = Math.max(this.blurAmt, 0.74);
        } else {
          this.shakeDir.set(e.dir.x || 1, e.dir.y * 0.65 || 0.15).normalize();
        }
        this.shakeRoll = (e.dir.x >= 0 ? -1 : 1) * Math.min(0.036, shakeAmt * (isAxe ? 0.014 : 0.011));
        this.shakeT = 0;
        // Directional punch-in zoom: crisp accent on head kicks & axe crown-drop
        this.hitZoom = Math.max(this.hitZoom, e.blocked ? 0.02 : isAxe ? 0.20 : isHeadKick ? 0.16 : 0.04 + e.power * 0.025);
        this.radial = Math.max(this.radial, e.blocked ? 0.004 : isHeadKick ? 0.026 : 0.008 + e.power * 0.006);
        this.ab = Math.max(this.ab, e.blocked ? 0 : isHeadKick ? 0.0058 : 0.0012 + e.power * 0.0010);
        this.flash = Math.max(this.flash, e.blocked ? 0 : isHeadKick ? 0.028 : e.power >= 3 ? 0.010 : 0.003);
        if (!e.blocked && (isHeadKick || e.power >= 3 || e.counter)) {
          this.speedLines = Math.max(this.speedLines, isHeadKick || e.ko ? 0.85 : 0.42);
        }
        const sc = this.screenOf(e.point);
        this.post.uniforms.uC.value.set(sc.x / 100, 1 - sc.y / 100);

        // Screen-space air refraction shockwave (strong, crisp pulse on head kicks!)
        this.post.uniforms.uWaveC.value.set(sc.x / 100, 1 - sc.y / 100);
        this.waveT = 0.0;
        this.waveSpeed = isHeadKick ? 1.55 : e.power >= 3 ? 2.1 : 3.0;
        this.waveStr = e.blocked ? 0.012 : (isHeadKick ? 0.056 : 0.012 + e.power * 0.009) + (e.ko ? 0.014 : 0);
        this.post.uniforms.uWaveSize.value = isHeadKick ? 0.24 : e.power >= 3 ? 0.18 : 0.12;

        // Serious Tekken Film Impact Grade on head kicks, heavy counters & KOs
        if (!e.blocked) {
          if (e.decap || e.ko) this.triggerImpactFrame(3, 0.22);
          else if (isHeadKick) this.triggerImpactFrame(2, 0.34);
          else if (e.power >= 4 || (e.power >= 3 && e.combo >= 3)) this.triggerImpactFrame(2, 0.14);
          else if (e.counter || e.power >= 3) this.triggerImpactFrame(1, 0.09);
        }

        const mouthPos = e.region === "head" || isHeadKick ? df.ch.mouthPos(df.face) : null;
        const headPos = (df.ch.P["head"] ?? e.point).clone();
        this.vfx.onHit(
          e.point,
          e.dir,
          e.power,
          e.region,
          e.blocked,
          !!e.move.spin,
          e.combo,
          s.blood,
          df.x,
          mouthPos,
          e.decap,
          df.def.skin,
          headPos,
          e.def,
          isHeadKick,
        );

        // Fire & energy combo / low-strike / aerial attack kinetic flares + permanent crimson blood staining Montanhas Nevadas snow!
        if (!e.blocked) {
          const attF = m.f[e.att];
          if (e.move.jump || (attF && attF.y > 0.14)) {
            this.vfx.emitFireEnergyStrike(e.point, e.dir, "air", e.combo);
          } else if (e.region === "legs" || e.move.leg || e.move.id === "lowL" || e.move.id === "lowR") {
            this.vfx.emitFireEnergyStrike(e.point, e.dir, "low", e.combo);
          } else if (e.combo >= 2 || e.power >= 3) {
            this.vfx.emitFireEnergyStrike(e.point, e.dir, "combo", e.combo);
          }
          if (s.blood > 0 && (e.power >= 2 || e.region === "head" || e.combo >= 2)) {
            this.arenas.stampSnowBlood(df.x + e.dir.x * 0.25, rnd(-0.22, 0.22), e.power + (e.ko ? 2 : 0), e.dir.x, e.dir.z);
          }
        }

        // Realistic crimson blood splatters staining the camera lens edges on headshots, heavy strikes & KOs!
        if (!e.blocked && s.blood > 0) {
          const bloodMul = s.blood === 1 ? 0.55 : 1.0;
          if (e.decap || e.ko) {
            this.onLensBlood(1.0 * bloodMul);
          } else if (e.region === "head" && e.power >= 2) {
            this.onLensBlood((0.48 + e.power * 0.14) * bloodMul);
          } else if (e.power >= 3 || e.counter) {
            this.onLensBlood((0.36 + e.power * 0.10) * bloodMul);
          }
        }

        // Launch the 5-beat Slow-Mo Spinning Head-Kick KO + Rack-Focus sequence on any KO!
        if (e.ko && !this.koCinematic.active) {
          this.startKoFinisher(e.att, e.def, false);
        }
        break;
      }

      case "slam": {
        audio.slam(e.heavy);
        this.shake = Math.max(this.shake, (e.heavy ? 0.58 : 0.36) * s.shake);
        this.vfx.onSlam(e.pos, e.dirX, e.heavy);
        this.arenas.stampSnowFoot(e.pos.x, e.pos.z, e.heavy ? 0.55 : 0.40, e.heavy ? 0.048 : 0.035);
        if (s.blood > 0) this.arenas.stampSnowBlood(e.pos.x, e.pos.z, e.heavy ? 3 : 2, e.dirX, 0);
        break;
      }

      case "dash": {
        if (e.burst) {
          audio.dash();
          this.speedLines = Math.max(this.speedLines, 0.36);
          if (s.blur) {
            this.blurDir.set(e.dirX * 0.022, 0);
            this.blurAmt = Math.max(this.blurAmt, 0.85);
          }
        }
        this.vfx.onDash(e.pos, e.dirX, e.burst);
        break;
      }

      case "step": {
        const px = this.arenas.puddles.find((p) => Math.abs(e.pos.x - p.x) < p.rx * 0.9);
        audio.step(!!px);
        this.vfx.onStep(e.pos, e.dirX, e.speed, !!px);
        this.arenas.stampSnowFoot(e.pos.x, e.pos.z, 0.24, Math.min(0.04, 0.022 + e.speed * 0.008));
        break;
      }

      case "cinematic": {
        audio.boom(e.power >= 3 || e.ko);
        if (e.ko || e.power >= 3) audio.bone();
        this.cinPoint.copy(e.point);
        this.cinSide = m.f[e.att].face > 0 ? 1 : -1;
        this.cinDefIdx = e.def;
        this.cinBone = e.bone;
        this.cinT = 0;
        this.cinTrackHead = e.decap;
        this.speedLines = Math.max(this.speedLines, 0.92);

        if (e.decap || e.ko || e.power >= 4) this.cinStyle = "orbit";
        else if (e.region === "head") this.cinStyle = "faceClose";
        else if (e.region === "legs") this.cinStyle = "lowAngle";
        else if (e.move.kind === "elbow" || e.move.kind === "knee") this.cinStyle = "limbClose";
        else this.cinStyle = "sideDrama";

        if (e.xray && !e.decap) {
          this.xray3d.trigger(m.f[e.def].ch, e.region, e.bone, e.point, e.dir, m.slowDur, e.power);
        }
        const sc = this.screenOf(e.point);
        this.shake = Math.max(this.shake, (e.ko ? 1.25 : 0.90) * s.shake);
        this.onCin({
          x: sc.x,
          y: sc.y,
          region: e.region,
          bone: e.bone,
          power: e.power,
          ko: e.ko,
          decap: e.decap,
          label: e.label,
          xray: e.xray,
          dur: m.slowDur,
        });
        break;
      }

      case "awaken": {
        audio.awaken();
        this.awakeningVfx.triggerBurst(e.f, e.pos);
        const scAw = this.screenOf(new THREE.Vector3(e.pos.x, 1.05, e.pos.z));
        this.post.uniforms.uC.value.set(scAw.x / 100, 1 - scAw.y / 100);
        this.post.uniforms.uWaveC.value.set(scAw.x / 100, 1 - scAw.y / 100);
        this.waveT = 0.0;
        this.waveSpeed = 1.45;
        this.waveStr = 0.072;
        this.post.uniforms.uWaveSize.value = 0.28;
        this.triggerImpactFrame(4, 0.28);
        this.shake = Math.max(this.shake, 1.15 * s.shake);
        this.speedLines = Math.max(this.speedLines, 1.0);
        this.ab = Math.max(this.ab, 0.0085);
        this.flash = Math.max(this.flash, 0.09);
        // Immediate dense 3D ground dust blast radiating outward from shattered floor
        for (let k = 0; k < 10; k++) {
          const ang = (k / 10) * Math.PI * 2;
          this.vfx.emitDustBillow(
            new THREE.Vector3(e.pos.x + Math.cos(ang) * 0.45, 0.12, e.pos.z + Math.sin(ang) * 0.45),
            new THREE.Vector3(Math.cos(ang) * rnd(3.2, 5.2), rnd(0.45, 1.1), Math.sin(ang) * rnd(3.2, 5.2)),
            rnd(0.65, 1.05),
            rnd(0.45, 0.8),
            rnd(0.75, 1.25),
            0.52,
          );
        }
        break;
      }

      case "round":
        this.vfx.resetRound();
        this.awakeningVfx.reset();
        this.destructibles.resetRound();
        this.xray3d.clear();
        this.combatCam = createCombatCameraState();
        if (e.text === "FIGHT!") audio.gong();
        break;

      case "roundEnd":
        if (e.ko) audio.ko();
        break;

      case "state":
        if (e.state === "getup") audio.breath();
        break;
    }
  }

  /** Paces software WebGL frames using WebGL2 fenceSync so headless Chromium never queues backlogged frames */
  private afterDraw(fn: () => void) {
    if (!this.running) return;
    if (!this.isSoftwareGl) {
      this.raf = requestAnimationFrame(fn);
      return;
    }
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const sync = gl.fenceSync?.(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    if (!sync) {
      this.loopTimer = window.setTimeout(fn, 80);
      return;
    }
    gl.flush();
    const poll = () => {
      if (!this.running) {
        gl.deleteSync(sync);
        return;
      }
      if (gl.clientWaitSync(sync, 0, 0) === gl.TIMEOUT_EXPIRED) {
        this.loopTimer = window.setTimeout(poll, 12);
        return;
      }
      gl.deleteSync(sync);
      this.loopTimer = window.setTimeout(fn, 80);
    };
    this.loopTimer = window.setTimeout(poll, 12);
  }

  start() {
    if (this.running) return;
    this.running = true;
    this.last = performance.now();
    const tick = () => {
      if (!this.running) return;
      const t = performance.now();
      const dt = Math.min(0.05, Math.max(0.001, (t - this.last) / 1000));
      this.last = t;
      this.fpsN++;
      this.fpsT += dt;
      if (this.fpsT > 1) {
        this.fps = this.fpsN / this.fpsT;
        this.fpsN = 0;
        this.fpsT = 0;
        try { localStorage.setItem("kyokushin.fps", String(Math.round(this.fps))); } catch { /* ignore */ }
      }
      this.frame(dt, t / 1000);
      this.afterDraw(tick);
    };
    this.raf = requestAnimationFrame(tick);
  }

  stop() {
    this.running = false;
    cancelAnimationFrame(this.raf);
    clearTimeout(this.loopTimer);
  }

  dispose() {
    this.stop();
    window.removeEventListener("resize", this.resize);
    this.renderer.dispose();
  }

  private frame(dt: number, time: number) {
    const m = this.match;
    if (!m) return;
    if (this.tickHook) this.tickHook();

    const real = this.paused ? 0 : dt;

    if (!this.paused) {
      if (this.input && m.control[0] === "human" && !this.showcase && !this.cutscene.active) {
        m.intents[0] = this.input.poll();
      }
      m.update(dt);
    }

    const mixerAdvanced = !this.paused && (m.cutsceneHold || m.hitstop <= 0);
    if (this.showcase && !this.cutscene.active && !this.koCinematic.active) {
      const isSelect = this.showcase.mode === "select";
      const sideX = isSelect ? 0.64 : 1.12;
      const targetYawL = isSelect ? 0.34 : 0.44;
      const targetYawR = isSelect ? -0.34 : -0.44;
      m.f.forEach((f, i) => {
        const w = this.showcaseWalk[i];
        const endYaw = i === 0 ? targetYawL : targetYawR;
        if (w.active && real > 0) {
          w.t += real;
          const u = Math.min(1, w.t / w.dur);
          // Smooth martial walk deceleration into the commanding showcase spot
          const ease = 1 - Math.pow(1 - u, 2.3);
          const curX = THREE.MathUtils.lerp(w.fromX, w.toX, ease);
          const walkYaw = i === 0 ? Math.PI / 2 : -Math.PI / 2;
          // Pivot cleanly toward camera in the last 28% of the walk-in!
          const turnU = THREE.MathUtils.smoothstep(u, 0.70, 1.0);
          f.x = curX;
          f.ch.root.position.set(curX, 0, 0);
          const curYaw = THREE.MathUtils.lerp(walkYaw, endYaw, turnU);
          f.ch.root.rotation.set(0, curYaw, 0);

          // Footstep dust & sound while walking in
          w.stepT -= real;
          if (w.stepT <= 0 && u < 0.82) {
            w.stepT = 0.28;
            audio.step(false);
            this.vfx.onStep(new THREE.Vector3(curX, 0, 0), i === 0 ? 1 : -1, 1.15, false);
          }

          if (u >= 1) {
            w.active = false;
            f.x = w.toX;
            f.ch.root.position.set(w.toX, 0, 0);
            f.ch.root.rotation.set(0, endYaw, 0);
            // Settle cleanly into commanding distinct grounded Karate stance!
            f.ch.play(f.def.idleAnim, { loop: true, fade: 0.24, rate: f.def.idleRate, restart: true });
            f.ch.cloth.setExpression("fierce");
            f.ch.cloth.pulse(i === 0 ? 0.10 : -0.10, 0.04, 0.06);
          } else {
            applyAnatomicalDeltas(f.ch.rig.bones, f.face, [], curYaw);
          }
        } else {
          const sx = i === 0 ? -sideX : sideX;
          f.x = sx;
          f.ch.root.rotation.set(0, endYaw, 0);
          if (isSelect) {
            // Upright heroic SFV face-off posture: straight spine, squared chest, serious locked stare!
            const breath = Math.sin(time * 2.1 + i * 1.4);
            const lookCamYaw = i === 0 ? -0.22 : 0.22;
            const selectDeltas = [
              { bone: "spine_01", pitch: -0.02 + breath * 0.008, yaw: 0, roll: 0 },
              { bone: "spine_02", pitch: -0.02 + breath * 0.012, yaw: 0, roll: 0 },
              { bone: "spine_03", pitch: -0.02 + breath * 0.015, yaw: 0, roll: 0 },
              { bone: "neck_01", pitch: -0.03, yaw: lookCamYaw * 0.45, roll: 0 },
              { bone: "head", pitch: -0.04 + breath * 0.006, yaw: lookCamYaw * 0.55, roll: 0 },
            ];
            applyAnatomicalDeltas(f.ch.rig.bones, f.face, selectDeltas, endYaw);
            f.ch.cloth.setExpression("fierce");
            f.pelvisDrop = -0.02;
            f.ch.root.position.set(sx, f.pelvisDrop, 0);
          } else {
            const pose = computeKarateStancePose(f.def.stanceStyle, f.stance, time, { state: "idle", weight: 1, face: f.face });
            applyAnatomicalDeltas(f.ch.rig.bones, f.face, pose.deltas, endYaw);
            f.pelvisDrop = THREE.MathUtils.clamp(pose.pelvisDrop, -0.09, 0);
            f.ch.root.position.set(sx, f.pelvisDrop, 0);
          }
        }
      });
    }

    // Advance active intro cutscene choreography (overrides bones & camera cleanly!)
    let cutShot = null;
    const cutIdBefore = this.cutscene.active ? this.cutscene.current?.id ?? null : null;
    const cutUBefore = this.cutscene.active && this.cutscene.current
      ? Math.min(1, this.cutscene.elapsed / this.cutscene.current.duration)
      : 0;
    if (this.cutscene.active) {
      cutShot = this.cutscene.update(m.f, real);
      if (this.cutscene.active && this.cutscene.current) {
        for (const f of m.f) {
          f.ch.root.position.set(f.x, Math.max(0, f.y) + f.pelvisDrop, 0);
          f.ch.root.rotation.order = "YXZ";
          f.ch.root.rotation.set(f.divePitch, f.face > 0 ? Math.PI / 2 : -Math.PI / 2, 0);
        }
        if (cutShot && cutShot.speedLines > 0) {
          this.speedLines = Math.max(this.speedLines, cutShot.speedLines);
        }
      } else {
        m.cutsceneHold = false;
        if (this._lastCutsceneNotified) {
          this._lastCutsceneNotified = false;
          this._lastCutsceneId = null;
          this.onCutsceneChange({ active: false, def: null, fighterName: "", progress: 1 });
        }
      }
    } else if (this._lastCutsceneNotified) {
      this._lastCutsceneNotified = false;
      this._lastCutsceneId = null;
      this.onCutsceneChange({ active: false, def: null, fighterName: "", progress: 1 });
    }

    // Advance 6-Hit Kyokushin Cinematic Combo Director when active!
    let comboShot = null;
    if (this.comboCinematic.active) {
      comboShot = this.comboCinematic.update(
        m.f,
        real,
        this.vfx,
        m.settings.blood,
        (i) => this.onLensBlood(i),
        (defF, hitPt, hitDir) => {
          if (m.settings.xray !== "off") {
            this.xray3d.trigger(defF.ch, "head", "head", hitPt, hitDir, 1.15, 4);
          }
        },
      );
      if (comboShot) {
        if (comboShot.impactTrigger) {
          this.triggerImpactFrame(2, 0.14);
          this.flash = Math.max(this.flash, 0.035);
          this.ab = Math.max(this.ab, 0.007);
        }
        if (comboShot.shakeBurst > 0) {
          this.shake = Math.max(this.shake, comboShot.shakeBurst * m.settings.shake);
        }
        if (comboShot.speedLines > 0) {
          this.speedLines = Math.max(this.speedLines, comboShot.speedLines);
        }
        if (m.settings.blur && comboShot.limbPrev && comboShot.limbCur && (comboShot.limbSpeed ?? 0) > 3.2) {
          const sA = this.screenOf(comboShot.limbPrev);
          const sB = this.screenOf(comboShot.limbCur);
          const mb = computeLimbMotionBlurParams(
            sA.x / 100,
            1 - sA.y / 100,
            sB.x / 100,
            1 - sB.y / 100,
            comboShot.limbSpeed ?? 6,
            comboShot.power ?? 2,
            Boolean(comboShot.spin),
          );
          this.limbBlurC.set(mb.centerX, mb.centerY);
          this.limbBlurV.set(mb.velX, mb.velY);
          this.limbBlurR = mb.radius;
          this.limbBlurStr = Math.max(this.limbBlurStr, mb.strength);
        }
        this.onComboCaption(comboShot.label);
      }
      if (!this.comboCinematic.active) {
        m.comboCinematicHold = false;
        this.onComboCaption(null);
      }
    }

    // Advance 5-beat Spinning Head-Kick KO Finisher & Rack-Focus Director when active!
    let koShot = null;
    if (this.koCinematic.active) {
      koShot = this.koCinematic.update(m.f, real, this.vfx, m.settings.blood, (i) => this.onLensBlood(i));
      if (koShot) {
        if (koShot.impactTrigger) {
          this.triggerImpactFrame(3, 0.16);
          this.flash = Math.max(this.flash, 0.04);
          this.ab = Math.max(this.ab, 0.0085);
        }
        if (koShot.shakeBurst > 0) {
          this.shake = Math.max(this.shake, koShot.shakeBurst * m.settings.shake);
        }
        if (koShot.speedLines > 0) {
          this.speedLines = Math.max(this.speedLines, koShot.speedLines);
        }
        this.dofStr = koShot.dofStrength;
        this.dofFocusDist = koShot.dofFocusDist;
        this.dofFocusRange = koShot.dofFocusRange;
        this.onKoCaption(koShot.label);
      }
      if (!this.koCinematic.active) {
        m.koCinematicHold = false;
        this.dofStr = 0;
        this.onKoCaption(null);
      }
    } else {
      this.dofStr *= Math.exp(-dt * 8);
    }

    // Drive closed animated fists, living finger flex, deep Ibuki breathing & synced exhaled mouth breath vapor!
    const handMixerActive = mixerAdvanced || this.koCinematic.active;
    for (let i = 0; i < 2; i++) {
      const f = m.f[i];
      const isCutFocus = this.cutscene.active && this.cutscene.current
        ? this.cutscene.current.focusFighter === "both" || this.cutscene.current.focusFighter === i
        : false;
      const effState =
        this.koCinematic.active && i === this.koCinematic.winnerIdx && (koShot?.beat === "focus_fallen" || koShot?.beat === "focus_winner")
          ? "idle"
          : f.state;
      const exhaleAmt = f.ch.updateLivingHands(real > 0 ? real : dt, time, {
        state: effState,
        moveKind: f.move?.kind ?? null,
        cutsceneId: this.cutscene.active ? this.cutscene.current?.id ?? cutIdBefore : null,
        cutsceneU: this.cutscene.active && this.cutscene.current
          ? Math.min(1, this.cutscene.elapsed / this.cutscene.current.duration)
          : cutUBefore,
        isFocus: isCutFocus,
        applyArmSway: handMixerActive && !(this.koCinematic.active && i === this.koCinematic.loserIdx),
        phaseOffset: i * 1.85,
      });
      f.ch.updateBones();

      // Emit backlit curling mouth breath vapor right in sync with the fighter's deep breathing exhale!
      if (real > 0 && exhaleAmt > 0.14 && !f.ch.decapitated) {
        this.breathEmitT[i] -= real;
        if (this.breathEmitT[i] <= 0) {
          this.breathEmitT[i] = 0.085;
          const mPos = f.ch.mouthPos(f.face);
          this.vfx.emitMouthVapor(mPos, f.face, exhaleAmt);
        }
      } else {
        this.breathEmitT[i] = Math.min(this.breathEmitT[i], 0.02);
      }

      // Emit ultra-soft, translucent hot body steam gently rising from shoulders & upper back!
      if (real > 0 && !f.ch.decapitated) {
        this.steamEmitT[i] -= real;
        if (this.steamEmitT[i] <= 0) {
          this.steamEmitT[i] = 0.28 + Math.random() * 0.14;
          const sp = (f.ch.P["spine_03"] ?? f.ch.P["spine_02"] ?? new THREE.Vector3(f.x, 1.32, 0)).clone();
          sp.y += 0.12;
          this.vfx.emitBodySteam(sp, f.state === "attack" ? 0.92 : 0.68);
        }
      }
    }

    // Update REAL 3D sculpted obi belt spring physics, Awakened somber shading & ground Ambient Occlusion!
    const wind = this.arenas.getMeta().windStrength;
    const clothDt = real > 0 ? real * (m.hitstop > 0 ? 0.15 : m.timeScale) : 0;
    const awkVis = [getAwakeningVisuals(m.f[0].awakening), getAwakeningVisuals(m.f[1].awakening)];
    for (let i = 0; i < 2; i++) {
      const f = m.f[i];
      const av = awkVis[i];
      f.ch.setAwakenedShading(av.somberShading, time);
      if (clothDt > 0) {
        f.ch.updateCloth(clothDt, time, wind + av.clothTurbulence * 2.1, av.clothTurbulence);
      }

      // Live 3-part Ground AO: torso core shadow + left foot contact AO + right foot contact AO with height fade!
      const ao = this.groundAO[i];
      const pelvis = f.ch.P["pelvis"];
      const footL = f.ch.P["foot_l"];
      const footR = f.ch.P["foot_r"];
      const fallbackX = this.showcase && !this.cutscene.active ? (i === 0 ? -1.18 : 1.18) : f.x;

      const coreX = pelvis ? pelvis.x : fallbackX;
      const coreZ = pelvis ? pelvis.z : 0;
      const bodyH = Math.max(0, f.y);
      const coreScale = THREE.MathUtils.clamp(1.0 + bodyH * 0.25, 0.9, 1.4);
      ao.core.position.set(coreX, 0.009, coreZ);
      ao.core.scale.set(coreScale, coreScale, 1);
      ao.coreMat.opacity = THREE.MathUtils.clamp(Math.exp(-bodyH * 1.15) * 0.82, 0.18, 0.85);

      if (footL) {
        const hL = Math.max(0, footL.y - 0.08);
        const attL = Math.exp(-hL * 3.8);
        ao.footL.position.set(footL.x, 0.012, footL.z);
        const scL = 1.0 + hL * 0.45;
        ao.footL.scale.set(scL, scL, 1);
        ao.footLMat.opacity = THREE.MathUtils.clamp(attL * 0.92, 0.0, 0.92);
        if (footL.y < 0.13 && real > 0 && (!this.showcase || this.cutscene.active)) {
          this.arenas.stampSnowFoot(footL.x, footL.z, 0.21, 0.026);
        }
      }
      if (footR) {
        const hR = Math.max(0, footR.y - 0.08);
        const attR = Math.exp(-hR * 3.8);
        ao.footR.position.set(footR.x, 0.012, footR.z);
        const scR = 1.0 + hR * 0.45;
        ao.footR.scale.set(scR, scR, 1);
        ao.footRMat.opacity = THREE.MathUtils.clamp(attR * 0.92, 0.0, 0.92);
        if (footR.y < 0.13 && real > 0 && (!this.showcase || this.cutscene.active)) {
          this.arenas.stampSnowFoot(footR.x, footR.z, 0.21, 0.026);
        }
      }
    }

    // Stamp additional snow footprints ONLY if real delta time & not menu showcase
    if (false) {
      this.arenas.stampSnowFoot(0, 0, 0, 0);
    }

    // Update ambient arena elements (volumetric sunbeams, dust motes, drifting petals, thermal steam, snow & neon Tokyo)
    this.arenas.update(real, time);

    const sdt = this.koCinematic.active
      ? real * Math.max(0.28, koShot?.timeScale ?? 0.45)
      : this.comboCinematic.active
        ? real * Math.max(0.24, comboShot?.timeScale ?? 1.0)
        : real * (m.hitstop > 0 ? 0 : m.timeScale);

    // Check destructible arena props against fighters walking/dashing/flying through them OR kicking/punching them!
    // Never shatter side props during the calm pre-match intro walk-in.
    if (real > 0 && !this.cutscene.active && (!this.showcase || this.comboCinematic.active || this.koCinematic.active)) {
      const brokenProps = this.destructibles.checkFighters(
        m.f.map((f) => ({
          x: f.x,
          y: f.y,
          vx: f.vx,
          face: f.face,
          isAttacking: f.state === "attack" || this.comboCinematic.active,
          limbPts: [f.ch.P["foot_l"], f.ch.P["foot_r"], f.ch.P["hand_l"], f.ch.P["hand_r"]].filter(Boolean),
        })),
      );
      for (const bp of brokenProps) {
        audio.hit("kick", 2, "torso", false, false);
        this.shake = Math.max(this.shake, 0.28 * bp.intensity * m.settings.shake);
        this.vfx.emitDustBillow(
          new THREE.Vector3(bp.pos.x, 0.14, bp.pos.z),
          new THREE.Vector3(bp.impactDirX * 1.4, 0.85, 0),
          0.55,
          0.32,
          0.75,
          0.36,
        );
      }
    }
    this.destructibles.update(sdt);

    this.vfx.update(
      sdt,
      m.settings.blood,
      (idx) => m.f[idx]?.ch.P["neck_01"] ?? null,
      (bx, bz, bSize, dirX) => {
        this.arenas.stampSnowBlood(bx, bz, Math.max(1, Math.round(bSize * 1.4)), dirX, 0);
      },
      (bPos, bSize) => {
        if (m.settings.blood <= 0) return;
        for (const f of m.f) {
          if (Math.abs(bPos.x - f.x) < 0.34 && Math.abs(bPos.z) < 0.34) {
            const reg = bPos.y < f.y + 0.82 ? "legs" : bPos.y > f.y + 1.42 ? "head" : "torso";
            f.ch.stain(reg, 0.08 * bSize * (m.settings.blood === 1 ? 0.55 : 1), "blood");
          }
        }
      },
    );
    this.xray3d.update(real, this.cam);

    // Update organic 3D Body-Contour Fire Wisps, Fist Embers, Shattered Floor Cracks, Gravel Specks & Radial Dust!
    this.awakeningVfx.update(
      real,
      time,
      [0, 1].map((idx) => {
        const f = m.f[idx];
        return {
          pos: new THREE.Vector3(f.x, Math.max(0, f.y), f.z),
          handL: f.ch.P["hand_l"],
          handR: f.ch.P["hand_r"],
          bones: f.ch.P,
          visuals: awkVis[idx],
        };
      }),
      this.cam.position,
      (dustPos, dustDir, burst) => {
        const spd = burst ? rnd(3.2, 5.2) : rnd(1.9, 3.3);
        this.vfx.emitDustBillow(
          dustPos.clone(),
          dustDir.clone().multiplyScalar(spd),
          burst ? rnd(0.55, 0.92) : rnd(0.36, 0.62),
          burst ? rnd(0.38, 0.65) : rnd(0.24, 0.44),
          burst ? rnd(0.7, 1.1) : rnd(0.48, 0.82),
          burst ? 0.46 : 0.30,
        );
      },
    );

    // Moody somber atmospheric lighting shift when either fighter is Awakened so crimson flames & dark silhouette pop!
    const maxAwk = Math.max(awkVis[0].somberShading, awkVis[1].somberShading);
    this.hemiLight.intensity = THREE.MathUtils.lerp(this.baseHemiIntensity, this.baseHemiIntensity * 0.42, maxAwk);
    this.fillLight.intensity = THREE.MathUtils.lerp(this.baseFillIntensity, this.baseFillIntensity * 0.48, maxAwk);
    this.scene.environmentIntensity = THREE.MathUtils.lerp(this.baseEnvIntensity, this.baseEnvIntensity * 0.52, maxAwk);

    // Subtle warm lantern/lamp pulse
    this.lamp.intensity = this.baseLampIntensity + Math.sin(time * 8.5) * 0.65 + Math.sin(time * 23) * 0.28;

    // ---- Dynamic Combat & Cutscene Camera System (Closer 3D Fighter Framing!) ----
    const [a, b] = m.f;
    const cx = this.showcase && !this.cutscene.active ? 0 : (a.x + b.x) / 2;
    const dx = Math.abs(a.x - b.x);
    this.hitZoom *= Math.exp(-dt * 5.8);

    // Track tight shadow frustum cleanly around the fighters so cast shadows stay razor sharp across the whole stage
    this.keyLight.position.set(cx + this.keyBasePos.x, this.keyBasePos.y, this.keyBasePos.z);
    this.keyLight.target.position.set(cx, 0.75, 0);
    this.keyLight.target.updateMatrixWorld();

    const dist = THREE.MathUtils.clamp(5.05 + dx * 0.62 - this.hitZoom * 0.25, 5.20, 8.20);
    // Only engage full cinematic X-ray lerp on X-ray/KO cinematics (NOT routine head-kick slow-mo, which combatCamera handles steadily!)
    const wantsCinLerp = m.slowT > 0 && m.settings.slowmo > 0 && m.headSlowT <= 0.01;
    this.cinK += ((wantsCinLerp ? 1 : 0) - this.cinK) * Math.min(1, dt * (wantsCinLerp ? 6.5 : 3.2));
    if (m.slowT > 0) this.cinT += real;

    let normalPos = new THREE.Vector3(cx - 0.92, 1.18, dist);
    let normalLook = new THREE.Vector3(cx, 1.02, 0);
    let targetFov = 32.5 - this.cinK * 2.2 - this.hitZoom * 0.6;

    // Steady Tekken-Style Combat Camera (pulled-back subtle 3/4 side perspective + tasteful head-kick slow-mo framing!)
    if (!this.showcase && !cutShot && !koShot && !comboShot) {
      const aSlip = a.slipT > 0.02;
      const bSlip = b.slipT > 0.02;
      const aAtk = a.state === "attack" && a.move;
      const bAtk = b.state === "attack" && b.move;
      const attIdx: -1 | 0 | 1 =
        aSlip
          ? 0
          : bSlip
            ? 1
            : aAtk && bAtk
              ? (a.combo >= b.combo ? 0 : 1)
              : aAtk
                ? 0
                : bAtk
                  ? 1
                  : a.combo >= 2
                    ? 0
                    : b.combo >= 2
                      ? 1
                      : -1;
      const attF = attIdx === 0 ? a : attIdx === 1 ? b : null;
      const attMove = attF?.state === "attack" ? attF.move : null;
      const moveProgress =
        attF && attF.ch.cur && attF.tm
          ? THREE.MathUtils.clamp((attF.ch.cur.time * attF.tm.fps) / Math.max(1, attF.tm.frames), 0, 1)
          : 0;
      const isHeadStrike = Boolean(
        attMove &&
          (attMove.decapCapable ||
            attMove.id === "wheel" ||
            attMove.id === "round" ||
            attMove.id === "k540" ||
            attMove.id === "axe" ||
            attMove.id === "diveKick" ||
            attMove.id === "finisher"),
      );
      const dynShot = stepCombatCamera(
        this.combatCam,
        {
          p1X: a.x,
          p2X: b.x,
          p1Y: a.y,
          p2Y: b.y,
          attackerIdx: attIdx,
          attackerFace: attF ? attF.face : 1,
          comboCount: attF ? attF.combo : 0,
          moveKind: attMove ? attMove.kind : null,
          movePower: attMove ? attMove.power : 0,
          isLowLeg: Boolean(attMove?.leg),
          isSpin: Boolean(attMove?.spin),
          isJump: Boolean(attMove?.jump),
          isHead: isHeadStrike,
          isHeadKickSlow: m.headSlowT > 0.01,
          isSlipping: Boolean(attF && attF.slipT > 0.02),
          slipDir: attF ? attF.slipDir : 0,
          moveProgress,
          hitZoom: this.hitZoom,
        },
        dt,
      );
      normalPos = new THREE.Vector3(dynShot.pos[0], dynShot.pos[1], dynShot.pos[2]);
      normalLook = new THREE.Vector3(dynShot.look[0], dynShot.look[1], dynShot.look[2]);
      targetFov = dynShot.fov - this.cinK * 2.2;
    }

    let pos = normalPos;
    let look = normalLook;

    if (koShot) {
      pos = koShot.pos.clone();
      look = koShot.look.clone();
      targetFov = koShot.fov;
    } else if (comboShot) {
      pos = new THREE.Vector3(comboShot.pos[0], comboShot.pos[1], comboShot.pos[2]);
      look = new THREE.Vector3(comboShot.look[0], comboShot.look[1], comboShot.look[2]);
      targetFov = comboShot.fov;
    } else if (cutShot) {
      pos = new THREE.Vector3(cutShot.pos[0], cutShot.pos[1], cutShot.pos[2]);
      look = new THREE.Vector3(cutShot.look[0], cutShot.look[1], cutShot.look[2]);
      targetFov = cutShot.fov;
    } else if (this.showcase) {
      if (this.showcase.mode === "select") {
        // SFV-Style Character Select Framing: closer, heroic face-off with upright serious stares
        pos = new THREE.Vector3(0, 1.45, 2.34);
        look = new THREE.Vector3(0, 1.36, 0);
        targetFov = 34;
      } else {
        // Closer Title screen framing so faces, closed fists, rough kimono weave & belts read crisply!
        const isTitle = this.showcase.focus < 0;
        const fx = isTitle ? 0 : this.showcase.focus === 0 ? -1.18 : 1.18;
        const k = isTitle ? 0 : 1;
        pos = new THREE.Vector3(isTitle ? -0.78 : fx * 0.68, 1.36 - k * 0.06, isTitle ? 5.15 : 3.35);
        look = new THREE.Vector3(isTitle ? -0.35 : fx * 0.88, 1.10, 0);
      }
    } else if (this.cinK > 0.001) {
      const defF = this.cinDefIdx >= 0 ? m.f[this.cinDefIdx] : null;
      const attF = this.cinDefIdx >= 0 ? m.f[1 - this.cinDefIdx] : null;
      const defBody = defF ? new THREE.Vector3(defF.x, 1.04, 0) : this.cinPoint.clone();
      const liveBone = defF?.ch.P[this.cinBone] ?? this.cinPoint;
      const pairMidX = defF && attF ? THREE.MathUtils.lerp(defF.x, (defF.x + attF.x) * 0.5, 0.25) : defBody.x;
      const targetPt = defBody.clone().lerp(liveBone, 0.58);
      targetPt.x = THREE.MathUtils.lerp(targetPt.x, pairMidX, 0.3);
      targetPt.y = THREE.MathUtils.clamp(targetPt.y, 0.82, 1.42);
      if (this.cinTrackHead && this.vfx.severedHead.visible) {
        targetPt.lerp(this.vfx.severedHead.position, Math.min(0.65, this.cinT * 0.7));
        targetPt.y = THREE.MathUtils.clamp(targetPt.y, 0.65, 1.55);
      }

      const sepBonus = defF && attF ? THREE.MathUtils.clamp((Math.abs(defF.x - attF.x) - 1.1) * 0.55, 0, 1.2) : 0;
      let cPos: THREE.Vector3;
      if (this.cinStyle === "orbit") {
        const ang = this.cinSide * 0.18 + this.cinSide * Math.min(0.32, this.cinT * 0.25);
        const rad = 4.55 + sepBonus;
        cPos = new THREE.Vector3(targetPt.x + Math.sin(ang) * rad, Math.max(0.95, targetPt.y + 0.14), Math.cos(ang) * rad);
      } else if (this.cinStyle === "faceClose") {
        cPos = new THREE.Vector3(targetPt.x - this.cinSide * 0.52, Math.min(1.42, targetPt.y + 0.08), 4.25 + sepBonus);
      } else if (this.cinStyle === "lowAngle") {
        cPos = new THREE.Vector3(targetPt.x - this.cinSide * 0.62, 0.86, 4.45 + sepBonus);
      } else if (this.cinStyle === "limbClose") {
        cPos = new THREE.Vector3(targetPt.x + this.cinSide * 0.44, targetPt.y + 0.08, 4.35 + sepBonus);
      } else {
        cPos = new THREE.Vector3(targetPt.x - this.cinSide * 0.48, targetPt.y + 0.10, 4.45 + sepBonus);
      }
      pos = normalPos.clone().lerp(cPos, this.cinK);
      look = normalLook.clone().lerp(targetPt, this.cinK);
    }

    const camRate = koShot
      ? 1 - Math.exp(-dt * (koShot.beat === "impact_spin" || koShot.beat === "focus_fallen" ? 18 : 11))
      : comboShot
        ? 1 - Math.exp(-dt * 14)
        : cutShot
          ? 1 - Math.exp(-dt * 12)
          : 1 - Math.exp(-dt * (this.showcase ? 3.5 : this.cinK > 0.02 ? 10.5 : 9.5));
    this.camPos.lerp(pos, camRate);
    this.camLook.lerp(look, camRate);
    this.shake *= Math.exp(-dt * 8.2);
    this.shakeRoll *= Math.exp(-dt * 11.0);
    this.shakeT += real * 46;
    // Directional impact kick-back + damped harmonic tremor + crisp camera Z-roll (Tekken / SF6 punch!)
    const sWave = Math.sin(this.shakeT) * 0.7 + rnd(-0.35, 0.35);
    const sWaveY = Math.cos(this.shakeT * 1.37) * 0.6 + rnd(-0.3, 0.3);
    const shOff = new THREE.Vector3(
      this.shakeDir.x * this.shake * 0.052 + sWave * this.shake * 0.034,
      this.shakeDir.y * this.shake * 0.028 + sWaveY * this.shake * 0.026,
      sWave * this.shake * 0.016,
    );
    this.cam.position.copy(this.camPos).add(shOff);
    this.cam.lookAt(this.camLook);
    this.cam.rotation.z += this.shakeRoll * Math.cos(this.shakeT * 0.55);
    this.cam.fov += (targetFov - this.cam.fov) * Math.min(1, dt * 8);
    this.cam.updateProjectionMatrix();

    // ---- Post-Processing, Professional Cinema Motion Blur & Optical Rack-Focus DoF Update ----
    const U = this.post.uniforms;
    // Camera 2D shutter motion blur on dashes, vertical slams, jump arcs, whip-pans & knockbacks
    if (m.settings.blur && dt > 0.0005 && !this.showcase) {
      const camVx = (this.camPos.x - this.prevCamPos.x) / dt;
      const camVy = (this.camPos.y - this.prevCamPos.y) / dt;
      const camSpd = Math.hypot(camVx, camVy);
      if (camSpd > 1.35) {
        const panBlurX = THREE.MathUtils.clamp(-camVx * 0.0022, -0.020, 0.020);
        const panBlurY = THREE.MathUtils.clamp(-camVy * 0.0024, -0.018, 0.018);
        this.blurDir.x = THREE.MathUtils.lerp(this.blurDir.x, panBlurX, 0.58);
        this.blurDir.y = THREE.MathUtils.lerp(this.blurDir.y, panBlurY, 0.58);
        this.blurAmt = Math.max(this.blurAmt, Math.min(0.76, (camSpd - 1.1) / 6.5));
      }
    }
    this.prevCamPos.copy(this.camPos);

    this.blurAmt *= Math.exp(-dt * 10);
    this.limbBlurStr *= Math.exp(-dt * 12);
    this.radial *= Math.exp(-dt * 7.5);
    this.ab *= Math.exp(-dt * 6.5);
    this.flash *= Math.exp(-dt * 14);
    this.speedLines *= Math.exp(-dt * 6.2);
    if (this.impactT > 0) this.impactT = Math.max(0, this.impactT - real);
    if (this.waveT < 1.2) this.waveT += real * this.waveSpeed;
    const impVal = this.impactT > 0 ? Math.min(1, (this.impactT / this.impactDur) * 1.45) : 0;

    U.uDir.value.set(
      m.settings.blur ? this.blurDir.x * this.blurAmt : 0,
      m.settings.blur ? this.blurDir.y * this.blurAmt : 0,
    );
    U.uRad.value = m.settings.blur ? this.radial : 0;
    U.uLimbBlurC.value.copy(this.limbBlurC);
    U.uLimbBlurV.value.copy(this.limbBlurV);
    U.uLimbBlurR.value = this.limbBlurR;
    U.uLimbBlurStr.value = m.settings.blur ? this.limbBlurStr : 0;
    const slowVis = Math.max(this.cinK, m.headSlowT > 0.01 ? Math.min(1, m.headSlowT * 1.8) : 0);
    U.uAb.value = this.ab + slowVis * 0.0022 + impVal * 0.0042;
    U.uTime.value = time;
    U.uDesat.value = slowVis * 0.34;
    U.uVig.value = 0.18 + slowVis * 0.20 + this.dofStr * 0.14;
    U.uFlash.value = this.flash;
    U.uImpact.value = impVal;
    U.uImpactMode.value = this.impactMode;
    U.uSpeedLines.value = this.speedLines;
    U.uWaveT.value = this.waveT;
    U.uWaveStr.value = this.waveStr;
    U.uDofStr.value = this.dofStr;
    U.uDofFocusDist.value = this.dofFocusDist;
    U.uDofFocusRange.value = this.dofFocusRange;
    U.uCamNear.value = this.cam.near;
    U.uCamFar.value = this.cam.far;
    U.uOutlineStr.value = 0.0;
    // Drive continuous localized screen-space air distortion shimmer around whichever fighter is Awakened
    const distIdx = awkVis[0].airDistortion >= awkVis[1].airDistortion ? 0 : 1;
    const distStr = awkVis[distIdx].airDistortion;
    if (distStr > 0.01) {
      const df = m.f[distIdx];
      const bodyCenter = new THREE.Vector3(df.x, Math.max(0, df.y) + 1.05, df.z);
      const sA = this.screenOf(bodyCenter);
      U.uAuraDistortC.value.set(sA.x / 100, 1 - sA.y / 100);
      U.uAuraDistortStr.value = distStr * 0.78;
      U.uAuraDistortR.value = 0.23 + awkVis[distIdx].burstIntensity * 0.12;
    } else {
      U.uAuraDistortStr.value = 0.0;
    }
    // Project live fighter head positions to protect faces from motion blur smearing
    for (let i = 0; i < 2; i++) {
      const f = m.f[i];
      const head = (f.ch.P["head"] ?? new THREE.Vector3(f.x, 1.62, 0)).clone();
      head.y += 0.05;
      const sPt = this.screenOf(head);
      const uFace = i === 0 ? U.uFace0.value : U.uFace1.value;
      uFace.set(sPt.x / 100, 1 - sPt.y / 100, 0.058, 0.105);
    }

    if (this.bloom) this.bloom.strength = 0;
    this.renderer.shadowMap.enabled = m.settings.quality !== "low";

    // Run full composer with DepthTexture for crisp anime outlines, shutter motion blur & optical DoF!
    if (this.composer) {
      if (this.composer.readBuffer.depthTexture) {
        this.post.uniforms.tDepth.value = this.composer.readBuffer.depthTexture;
      }
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.cam);
    }
  }
}
