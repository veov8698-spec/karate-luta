// Multi-Arena 3D Environment System:
// 1. Houshi Onsen · Chojukan (Real 3D GLB from repo /cenarios/houshi_onsen.glb with calibrated floor deck at y=0, daylight shafts & thermal mist)
// 2. Santuário da Montanha (Lush sunlit realistic outdoor Japanese mountain dojo with instanced maples/pines, mossy rocks, torii gate, koi pond & drifting petals)
// 3. Concreto Abandonado (Remastered Poly Haven PBR brutalist arena with golden afternoon sunlight & clear visibility — zero dark muddiness)
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import floorDiffUrl from "../assets/pbr/floor_diff.jpg";
import floorNorUrl from "../assets/pbr/floor_nor.jpg";
import floorRoughUrl from "../assets/pbr/floor_rough.jpg";
import wallDiffUrl from "../assets/pbr/wall_diff.jpg";
import wallNorUrl from "../assets/pbr/wall_nor.jpg";
import wallRoughUrl from "../assets/pbr/wall_rough.jpg";
import { buildSnowScene, type SnowSceneModule } from "./jpMaps/snow";
import { buildTokyoScene } from "./jpMaps/tokyo";
import type { SceneModule } from "./jpMaps/types";

export type ArenaId = "testgrid" | "sanctuary" | "houshi" | "concrete" | "snow" | "tokyo";

export interface ArenaMeta {
  id: ArenaId;
  name: string;
  subtitle: string;
  description: string;
  windStrength: number;
}

export const ARENAS: ArenaMeta[] = [
  {
    id: "testgrid",
    name: "CÂMARA DE TESTE · XADREZ CINZA",
    subtitle: "Área Fechada de Estúdio · Grid PBR",
    description: "Sala fechada cinza xadrez estilo estúdio de combate com iluminação realista de 3 pontos e piso técnico.",
    windStrength: 0.18,
  },
  {
    id: "houshi",
    name: "HOUSHI ONSEN · CHOJUKAN",
    subtitle: "Ryokan Histórico Japonês (3D GLB)",
    description: "Arquitetura tradicional de cedro hinoki, lanternas chochin iluminadas, vapor termal e piso calibrado.",
    windStrength: 0.72,
  },
  {
    id: "sanctuary",
    name: "SANTUÁRIO DA MONTANHA",
    subtitle: "Dojo ao Ar Livre · Luz Natural",
    description: "Pátio de cedro e pedra cercado por bordos japoneses, rochas com musgo, portal Torii e pétalas ao vento.",
    windStrength: 1.35,
  },
  {
    id: "concrete",
    name: "CONCRETO ABANDONADO",
    subtitle: "Arena Brutalista Remasterizada",
    description: "Ruína industrial com texturas Poly Haven PBR, poças reflexivas e luz dourada de fim de tarde.",
    windStrength: 1.05,
  },
  {
    id: "snow",
    name: "MONTANHAS NEVADAS",
    subtitle: "雪山 · 夕暮れ · Cenário Japonês Original",
    description: "Pico nevado ao pôr do sol com cordilheiras, pinheiros, nevoeiro no vale, neve caindo e raios solares.",
    windStrength: 1.55,
  },
  {
    id: "tokyo",
    name: "SHINJUKU NOTURNO",
    subtitle: "新宿 · 歌舞伎町 · Cenário Japonês Original",
    description: "Rua de Tóquio sob néon com fachadas, telões animados, vapor e asfalto molhado com reflexo real.",
    windStrength: 0.85,
  },
];

export interface ArenaLightingPreset {
  exposure: number;
  fogColor: number;
  fogDensity: number;
  hemiSky: number;
  hemiGround: number;
  hemiIntensity: number;
  keyColor: number;
  keyIntensity: number;
  keyPos: [number, number, number];
  fillColor: number;
  fillIntensity: number;
  fillPos: [number, number, number];
  rimColor: number;
  rimIntensity: number;
  rimPos: [number, number, number];
  lampColor: number;
  lampIntensity: number;
  lampPos: [number, number, number];
  envIntensity: number;
  skyTop: THREE.Color;
  skyMid: THREE.Color;
  skyHorizon: THREE.Color;
  sunDir: THREE.Vector3;
  sunColor: THREE.Color;
  sunGlow: number;
}

const LIGHTING_PRESETS: Record<ArenaId, ArenaLightingPreset> = {
  testgrid: {
    exposure: 1.02,
    fogColor: 0x22262c,
    fogDensity: 0.011,
    hemiSky: 0xd0dce8,
    hemiGround: 0x21252b,
    hemiIntensity: 0.34,
    // Serious Tekken-style directional studio key sculpting muscles, face planes & crisp cast floor shadows
    keyColor: 0xfff5e8,
    keyIntensity: 2.85,
    keyPos: [-4.2, 6.4, 4.6],
    // Controlled cool studio fill preserving realistic shadow depth without crushing faces
    fillColor: 0xb8cfe8,
    fillIntensity: 0.42,
    fillPos: [4.8, 2.8, 4.6],
    // Crisp studio rim/backlight separating fighters sharply against the grey checkered walls
    rimColor: 0xdceaff,
    rimIntensity: 1.62,
    rimPos: [0.8, 4.8, -5.2],
    lampColor: 0xeef4ff,
    lampIntensity: 3.4,
    lampPos: [0, 5.4, 0.2],
    envIntensity: 0.38,
    skyTop: new THREE.Color(0x1f2328),
    skyMid: new THREE.Color(0x282d34),
    skyHorizon: new THREE.Color(0x31363f),
    sunDir: new THREE.Vector3(-0.35, 0.85, 0.4).normalize(),
    sunColor: new THREE.Color(0xeef4ff),
    sunGlow: 0.0,
  },
  houshi: {
    exposure: 0.96,
    fogColor: 0x3a2b22,
    fogDensity: 0.010,
    hemiSky: 0xffe4c4,
    hemiGround: 0x453022,
    hemiIntensity: 0.48,
    // Primary shadow-casting golden sunset light streaming through the open dojo windows onto the floor!
    keyColor: 0xffcf8e,
    keyIntensity: 2.25,
    keyPos: [-3.4, 5.2, -6.8],
    // Natural warm interior front fill balanced so shadows remain clearly visible & photographic!
    fillColor: 0xfff4e6,
    fillIntensity: 0.98,
    fillPos: [2.2, 2.8, 6.4],
    // Soft cool-neutral opposite bounce light for natural 3-point shadow separation on faces & muscles
    rimColor: 0xc2d6f0,
    rimIntensity: 0.60,
    rimPos: [-4.6, 3.0, 4.8],
    lampColor: 0xffa44a,
    lampIntensity: 5.8,
    lampPos: [0, 3.85, -2.1],
    envIntensity: 0.38,
    skyTop: new THREE.Color(0x243456),
    skyMid: new THREE.Color(0x9d5e4a),
    skyHorizon: new THREE.Color(0xf0a058),
    sunDir: new THREE.Vector3(-0.08, 0.068, -0.994).normalize(),
    sunColor: new THREE.Color(0xffd28a),
    sunGlow: 1.0,
  },
  sanctuary: {
    exposure: 0.96,
    fogColor: 0xc8b49b,
    fogDensity: 0.009,
    hemiSky: 0xcce2ff,
    hemiGround: 0x524434,
    hemiIntensity: 0.44,
    keyColor: 0xffe4ba,
    keyIntensity: 2.38,
    keyPos: [-5.2, 8.8, 5.2],
    fillColor: 0xe6effc,
    fillIntensity: 0.62,
    fillPos: [2.6, 2.8, 6.5],
    rimColor: 0xffd090,
    rimIntensity: 0.90,
    rimPos: [4.0, 5.2, -6.8],
    lampColor: 0xffae5c,
    lampIntensity: 4.4,
    lampPos: [-4.5, 2.5, -3.2],
    envIntensity: 0.40,
    skyTop: new THREE.Color(0x315c90),
    skyMid: new THREE.Color(0x88b0d0),
    skyHorizon: new THREE.Color(0xe6be90),
    sunDir: new THREE.Vector3(-0.34, 0.22, -0.91).normalize(),
    sunColor: new THREE.Color(0xffe6b2),
    sunGlow: 0.72,
  },
  concrete: {
    exposure: 0.95,
    fogColor: 0x524943,
    fogDensity: 0.013,
    hemiSky: 0xc4d4ec,
    hemiGround: 0x453930,
    hemiIntensity: 0.42,
    keyColor: 0xffddae,
    keyIntensity: 2.32,
    keyPos: [-4.8, 7.8, 4.8],
    fillColor: 0xe2ecfa,
    fillIntensity: 0.64,
    fillPos: [2.4, 2.8, 6.2],
    rimColor: 0x8eb4e6,
    rimIntensity: 0.84,
    rimPos: [3.4, 4.4, -6.4],
    lampColor: 0xff9448,
    lampIntensity: 6.2,
    lampPos: [2.4, 3.9, -2.5],
    envIntensity: 0.39,
    skyTop: new THREE.Color(0x23354f),
    skyMid: new THREE.Color(0x6c656c),
    skyHorizon: new THREE.Color(0xd18f5c),
    sunDir: new THREE.Vector3(-0.24, 0.14, -0.96).normalize(),
    sunColor: new THREE.Color(0xffbd78),
    sunGlow: 0.85,
  },
  snow: {
    // Original snow map graphics & sunset lights remain intact inside scene group;
    // view.ts keyLight casts crisp blue-tinted alpine shadows onto the snow!
    exposure: 0.88,
    fogColor: 0xc9b4cf,
    fogDensity: 0.0005,
    hemiSky: 0x93a6ff,
    hemiGround: 0xbcb0d4,
    hemiIntensity: 0.18,
    keyColor: 0xffbe86,
    keyIntensity: 1.55,
    keyPos: [-4.8, 6.2, -5.8],
    fillColor: 0x9cb4ff,
    fillIntensity: 0.30,
    fillPos: [4.5, 3.2, 6.8],
    rimColor: 0xff8d68,
    rimIntensity: 0.42,
    rimPos: [-5.2, 2.8, -4.5],
    lampColor: 0xffc89e,
    lampIntensity: 0.0,
    lampPos: [0, 3.5, 0],
    envIntensity: 0.38,
    skyTop: new THREE.Color(0x302956),
    skyMid: new THREE.Color(0x9a6b9e),
    skyHorizon: new THREE.Color(0xf4b384),
    sunDir: new THREE.Vector3(-0.25, 0.22, -0.94).normalize(),
    sunColor: new THREE.Color(0xffbe82),
    sunGlow: 0.0,
  },
  tokyo: {
    // Original Shinjuku neon graphics, Reflector wet asphalt & point lights remain 100% intact;
    // view.ts keyLight casts dramatic night shadow + crisp silhouette separation!
    exposure: 1.0,
    fogColor: 0x14102e,
    fogDensity: 0.0034,
    hemiSky: 0x2c3f8a,
    hemiGround: 0x120a1c,
    hemiIntensity: 0.24,
    keyColor: 0xffb886,
    keyIntensity: 1.75,
    keyPos: [-4.2, 7.6, 5.2],
    fillColor: 0x6ea8ff,
    fillIntensity: 0.42,
    fillPos: [4.8, 3.0, 5.4],
    rimColor: 0xff4aa8,
    rimIntensity: 0.72,
    rimPos: [-4.2, 3.4, -4.6],
    lampColor: 0x39c8ff,
    lampIntensity: 0.0,
    lampPos: [0, 4.0, -2.0],
    envIntensity: 0.45,
    skyTop: new THREE.Color(0x0c0b22),
    skyMid: new THREE.Color(0x1b153c),
    skyHorizon: new THREE.Color(0x3c1f50),
    sunDir: new THREE.Vector3(-0.2, 0.4, -0.9).normalize(),
    sunColor: new THREE.Color(0x9bb2ff),
    sunGlow: 0.0,
  },
};

const rnd = (a = 0, b = 1) => a + Math.random() * (b - a);
const _mat4 = new THREE.Matrix4();
const _vec3 = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _scale = new THREE.Vector3();
const _euler = new THREE.Euler();
const _col = new THREE.Color();

function loadPBR(url: string, rep: [number, number], srgb = false) {
  const t = new THREE.TextureLoader().load(url);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(rep[0], rep[1]);
  t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Procedural hinoki cedar wood deck texture (zero 404s, crisp wood planks + bump map) */
function makeCedarDeckTextures() {
  const w = 512, h = 512;
  const dCv = document.createElement("canvas");
  dCv.width = w; dCv.height = h;
  const dCtx = dCv.getContext("2d")!;

  const bCv = document.createElement("canvas");
  bCv.width = w; bCv.height = h;
  const bCtx = bCv.getContext("2d")!;

  dCtx.fillStyle = "#b88a5a";
  dCtx.fillRect(0, 0, w, h);
  bCtx.fillStyle = "#888888";
  bCtx.fillRect(0, 0, w, h);

  const planks = 8;
  const ph = h / planks;
  let seed = 4201;
  const r = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };

  for (let p = 0; p < planks; p++) {
    const y0 = p * ph;
    const tone = 165 + Math.round((r() - 0.5) * 28);
    dCtx.fillStyle = `rgb(${tone + 18}, ${tone - 18}, ${tone - 56})`;
    dCtx.fillRect(0, y0, w, ph - 2);

    // Fine wood grain fibers
    for (let g = 0; g < 46; g++) {
      const gy = y0 + r() * (ph - 4);
      const alpha = 0.06 + r() * 0.12;
      dCtx.fillStyle = r() > 0.5 ? `rgba(74, 46, 22, ${alpha})` : `rgba(232, 194, 148, ${alpha * 0.7})`;
      dCtx.fillRect(0, gy, w, 1 + r() * 1.5);
      bCtx.fillStyle = r() > 0.5 ? "rgba(165,165,165,0.22)" : "rgba(95,95,95,0.22)";
      bCtx.fillRect(0, gy, w, 1.5);
    }

    // Plank seam bevel
    dCtx.fillStyle = "rgba(48, 30, 14, 0.72)";
    dCtx.fillRect(0, y0 + ph - 2, w, 2);
    bCtx.fillStyle = "#222222";
    bCtx.fillRect(0, y0 + ph - 2, w, 2);

    // Cross joint
    const jx = Math.round(((p * 173 + 90) % w));
    dCtx.fillStyle = "rgba(48, 30, 14, 0.65)";
    dCtx.fillRect(jx, y0, 2, ph);
    bCtx.fillStyle = "#282828";
    bCtx.fillRect(jx, y0, 2, ph);
  }

  const diff = new THREE.CanvasTexture(dCv);
  diff.wrapS = diff.wrapT = THREE.RepeatWrapping;
  diff.repeat.set(5, 2.5);
  diff.colorSpace = THREE.SRGBColorSpace;
  diff.anisotropy = 8;

  const bump = new THREE.CanvasTexture(bCv);
  bump.wrapS = bump.wrapT = THREE.RepeatWrapping;
  bump.repeat.set(5, 2.5);
  bump.anisotropy = 8;

  return { diff, bump };
}

/** Procedural Japanese stone flagstone & moss courtyard ground texture */
function makeStoneGroundTextures() {
  const size = 512;
  const dCv = document.createElement("canvas");
  dCv.width = dCv.height = size;
  const dCtx = dCv.getContext("2d")!;
  const bCv = document.createElement("canvas");
  bCv.width = bCv.height = size;
  const bCtx = bCv.getContext("2d")!;

  // Earthy moss mortar base
  dCtx.fillStyle = "#566348";
  dCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = "#363636";
  bCtx.fillRect(0, 0, size, size);

  let seed = 8821;
  const r = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };

  const cols = 6, rows = 6;
  const cw = size / cols, ch = size / rows;
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const ox = (row % 2) * (cw * 0.5);
      const x = ((col * cw + ox) % size);
      const y = row * ch;
      const shade = 148 + Math.round((r() - 0.5) * 34);
      dCtx.fillStyle = `rgb(${shade}, ${shade - 4}, ${shade - 10})`;
      dCtx.fillRect(x + 4, y + 4, cw - 8, ch - 8);
      bCtx.fillStyle = `rgb(${155 + Math.round(r() * 40)},${155 + Math.round(r() * 40)},${155 + Math.round(r() * 40)})`;
      bCtx.fillRect(x + 4, y + 4, cw - 8, ch - 8);
    }
  }
  // Stone speckle
  for (let i = 0; i < 2800; i++) {
    const x = r() * size, y = r() * size;
    const v = r() > 0.5 ? "rgba(220,216,208,0.12)" : "rgba(58,54,48,0.14)";
    dCtx.fillStyle = v;
    dCtx.fillRect(x, y, 2, 2);
  }

  const diff = new THREE.CanvasTexture(dCv);
  diff.wrapS = diff.wrapT = THREE.RepeatWrapping;
  diff.repeat.set(9, 9);
  diff.colorSpace = THREE.SRGBColorSpace;
  diff.anisotropy = 8;

  const bump = new THREE.CanvasTexture(bCv);
  bump.wrapS = bump.wrapT = THREE.RepeatWrapping;
  bump.repeat.set(9, 9);
  bump.anisotropy = 8;

  return { diff, bump };
}

/** Procedural soft steam puff sprite texture for Houshi Onsen thermal mist */
function makeSteamTex() {
  const s = 128;
  const cv = document.createElement("canvas");
  cv.width = cv.height = s;
  const ctx = cv.getContext("2d")!;
  const g = ctx.createRadialGradient(s / 2, s / 2, 4, s / 2, s / 2, s / 2);
  g.addColorStop(0, "rgba(255, 248, 236, 0.32)");
  g.addColorStop(0.55, "rgba(240, 234, 224, 0.14)");
  g.addColorStop(1, "rgba(240, 234, 224, 0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, s, s);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Procedural PBR grey checkerboard textures (albedo sRGB + linear roughness + tile bevel bump) for the enclosed studio test chamber */
function makeGreyCheckerTextures(repeatX: number, repeatY: number, opts: { dark: string; light: string; line: string; subLine: string; roughDark: number; roughLight: number }) {
  const s = 512;
  const diffCv = document.createElement("canvas");
  const roughCv = document.createElement("canvas");
  const bumpCv = document.createElement("canvas");
  diffCv.width = diffCv.height = roughCv.width = roughCv.height = bumpCv.width = bumpCv.height = s;

  const dc = diffCv.getContext("2d")!;
  const rc = roughCv.getContext("2d")!;
  const bc = bumpCv.getContext("2d")!;
  const half = s / 2;

  // 2x2 primary meter-scale grey checkerboard tiles with subtle architectural concrete/epoxy grain
  for (let row = 0; row < 2; row++) {
    for (let col = 0; col < 2; col++) {
      const isLight = (row + col) % 2 === 0;
      const x0 = col * half;
      const y0 = row * half;
      dc.fillStyle = isLight ? opts.light : opts.dark;
      dc.fillRect(x0, y0, half, half);

      const rv = Math.round((isLight ? opts.roughLight : opts.roughDark) * 255);
      rc.fillStyle = `rgb(${rv},${rv},${rv})`;
      rc.fillRect(x0, y0, half, half);

      bc.fillStyle = "rgb(142,142,142)";
      bc.fillRect(x0, y0, half, half);
    }
  }

  // Fine mineral/concrete micro-texture so surfaces look serious & physical (never flat plastic!)
  for (let i = 0; i < 4200; i++) {
    const gx = Math.floor(Math.random() * s);
    const gy = Math.floor(Math.random() * s);
    const gw = 1 + Math.floor(Math.random() * 3);
    const gh = 1 + Math.floor(Math.random() * 3);
    const v = Math.random() > 0.5 ? 255 : 0;
    dc.fillStyle = `rgba(${v},${v},${v},0.024)`;
    dc.fillRect(gx, gy, gw, gh);
    const rN = Math.floor(110 + Math.random() * 65);
    rc.fillStyle = `rgba(${rN},${rN},${rN},0.06)`;
    rc.fillRect(gx, gy, gw, gh);
    bc.fillStyle = `rgba(${v},${v},${v},0.05)`;
    bc.fillRect(gx, gy, gw, gh);
  }

  // Crisp 0.25m sub-grid calibration lines inside each checker square
  dc.strokeStyle = opts.subLine;
  dc.lineWidth = 1;
  const subStep = half / 4;
  for (let i = 1; i < 8; i++) {
    if (i === 4) continue;
    const p = i * subStep + 0.5;
    dc.beginPath();
    dc.moveTo(p, 0);
    dc.lineTo(p, s);
    dc.moveTo(0, p);
    dc.lineTo(s, p);
    dc.stroke();
  }

  // Crisp primary tile bevel seam
  dc.strokeStyle = opts.line;
  dc.lineWidth = 2.5;
  bc.strokeStyle = "rgb(72,72,72)";
  bc.lineWidth = 3.5;
  rc.strokeStyle = "rgb(235,235,235)";
  rc.lineWidth = 3.0;
  for (const pos of [0, half, s]) {
    dc.beginPath();
    dc.moveTo(pos, 0);
    dc.lineTo(pos, s);
    dc.moveTo(0, pos);
    dc.lineTo(s, pos);
    dc.stroke();

    bc.beginPath();
    bc.moveTo(pos, 0);
    bc.lineTo(pos, s);
    bc.moveTo(0, pos);
    bc.lineTo(s, pos);
    bc.stroke();

    rc.beginPath();
    rc.moveTo(pos, 0);
    rc.lineTo(pos, s);
    rc.moveTo(0, pos);
    rc.lineTo(s, pos);
    rc.stroke();
  }

  const setup = (cv: HTMLCanvasElement, isColor: boolean) => {
    const tex = new THREE.CanvasTexture(cv);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatX, repeatY);
    tex.anisotropy = 8;
    if (isColor) tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  };

  return {
    map: setup(diffCv, true),
    roughnessMap: setup(roughCv, false),
    bumpMap: setup(bumpCv, false),
  };
}

export class ArenaManager {
  activeId: ArenaId = "testgrid";
  puddles: { x: number; z: number; rx: number; rz: number }[] = [];

  private readonly groups: Partial<Record<ArenaId, THREE.Group>> = {};
  private readonly skyMat: THREE.ShaderMaterial;
  private readonly skyMesh: THREE.Mesh;
  private readonly jpModules: Partial<Record<"snow" | "tokyo", SceneModule>> = {};
  private readonly jpFog: Partial<Record<"snow" | "tokyo", THREE.Fog | THREE.FogExp2 | null>> = {};
  private readonly jpEnv: Partial<Record<"snow" | "tokyo", THREE.Texture | null>> = {};
  private defaultEnv: THREE.Texture | null = null;
  private houshiLoaded = false;
  private houshiLoading = false;
  private houshiModel: THREE.Group | null = null;
  private onStatus?: (msg: string | null) => void;
  private renderer?: THREE.WebGLRenderer;

  // Ambient environmental particles (drifting maple petals in Sanctuary / thermal steam, sunbeams & dust motes in Houshi)
  private petalMesh: THREE.InstancedMesh | null = null;
  private petalData: { x: number; y: number; z: number; vx: number; vy: number; ph: number; sc: number }[] = [];
  private steamPlanes: { mesh: THREE.Mesh; baseX: number; baseZ: number; phase: number; speed: number }[] = [];
  private sunbeamMats: THREE.ShaderMaterial[] = [];
  private moteMesh: THREE.InstancedMesh | null = null;
  private moteData: { x: number; y: number; z: number; vx: number; vy: number; ph: number; sc: number }[] = [];

  constructor(
    private readonly scene: THREE.Scene,
    private readonly isSoftwareGl: boolean,
    onStatus?: (msg: string | null) => void,
    renderer?: THREE.WebGLRenderer,
  ) {
    this.onStatus = onStatus;
    this.renderer = renderer;
    this.defaultEnv = scene.environment;

    // Cinematic sunset sky dome with warm horizon band, Mie scattering halo & glowing low sun disc!
    this.skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: {
        uTop: { value: LIGHTING_PRESETS.houshi.skyTop.clone() },
        uMid: { value: LIGHTING_PRESETS.houshi.skyMid.clone() },
        uHorizon: { value: LIGHTING_PRESETS.houshi.skyHorizon.clone() },
        uSunDir: { value: LIGHTING_PRESETS.houshi.sunDir.clone() },
        uSunColor: { value: LIGHTING_PRESETS.houshi.sunColor.clone() },
        uSunGlow: { value: LIGHTING_PRESETS.houshi.sunGlow },
      },
      vertexShader: "varying vec3 vPos; void main(){ vPos = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
      fragmentShader: `
        varying vec3 vPos;
        uniform vec3 uTop;
        uniform vec3 uMid;
        uniform vec3 uHorizon;
        uniform vec3 uSunDir;
        uniform vec3 uSunColor;
        uniform float uSunGlow;
        void main(){
          vec3 dir = normalize(vPos);
          float h = dir.y;
          vec3 c = mix(uHorizon, uMid, smoothstep(-0.02, 0.22, h));
          c = mix(c, uTop, smoothstep(0.18, 0.68, h));

          // Golden sunset Mie scattering horizon glow & crisp low solar disc (zero white overexposure!)
          float sunDot = max(dot(dir, normalize(uSunDir)), 0.0);
          float wideHalo = pow(sunDot, 5.0) * 0.42 * uSunGlow;
          float tightHalo = pow(sunDot, 36.0) * 0.68 * uSunGlow;
          float sunDisc = smoothstep(0.9968, 0.9988, sunDot) * 1.15 * uSunGlow;
          float horizBand = exp(-abs(h - 0.03) * 10.5) * pow(sunDot, 2.0) * 0.34 * uSunGlow;
          c += uSunColor * (wideHalo + horizBand);
          c += mix(uSunColor, vec3(1.0, 0.94, 0.78), 0.55) * tightHalo;
          c = mix(c, vec3(1.0, 0.96, 0.84), clamp(sunDisc, 0.0, 0.95));

          // Subtle soft backlit sunset cloud bands above horizon
          float cloudBand = smoothstep(0.06, 0.22, h) * (1.0 - smoothstep(0.24, 0.46, h));
          float wisp = sin(dir.x * 11.0 + dir.z * 4.0) * 0.5 + 0.5;
          float wisp2 = sin(dir.x * 23.0 - h * 30.0) * 0.5 + 0.5;
          float clouds = smoothstep(0.45, 0.88, wisp * 0.62 + wisp2 * 0.38) * cloudBand;
          vec3 cloudCol = mix(uMid * 0.82, uSunColor * 1.05, pow(sunDot, 3.0));
          c = mix(c, cloudCol, clouds * 0.36 * uSunGlow);

          gl_FragColor = vec4(c, 1.0);
        }
      `,
    });
    const sky = new THREE.Mesh(new THREE.SphereGeometry(75, 28, 18), this.skyMat);
    this.skyMesh = sky;
    this.scene.add(sky);

    // Pre-build enclosed grey checkered studio chamber as primary default arena + optional legacy stages
    this.groups.testgrid = this.buildGreyCheckerRoom();
    this.groups.testgrid.visible = false;
    this.scene.add(this.groups.testgrid);

    this.groups.sanctuary = this.buildMountainSanctuary();
    this.groups.sanctuary.visible = false;
    this.scene.add(this.groups.sanctuary);

    this.groups.concrete = this.buildConcreteRemastered();
    this.groups.concrete.visible = false;
    this.scene.add(this.groups.concrete);

    this.groups.houshi = this.buildHoushiStageBase();
    this.groups.houshi.visible = false;
    this.scene.add(this.groups.houshi);
  }

  getPreset(id: ArenaId = this.activeId): ArenaLightingPreset {
    return LIGHTING_PRESETS[id];
  }

  getMeta(id: ArenaId = this.activeId): ArenaMeta {
    return ARENAS.find((a) => a.id === id) ?? ARENAS[0];
  }

  private ensureJpMapLoaded(id: "snow" | "tokyo") {
    if (this.groups[id] || !this.renderer) return;
    this.onStatus?.(id === "snow" ? "Carregando Montanhas Nevadas…" : "Carregando Shinjuku Noturno…");
    try {
      const mod = id === "snow" ? buildSnowScene(this.renderer) : buildTokyoScene(this.renderer);
      const g = new THREE.Group();
      g.name = id === "snow" ? "Arena_SnowMountains" : "Arena_ShinjukuNight";
      // Transfer ALL original meshes, sky, sun rays, Reflector, lights, particles & spectators 100% untouched!
      const kids = [...mod.scene.children];
      for (const child of kids) {
        g.add(child);
      }
      this.jpModules[id] = mod;
      this.jpFog[id] = mod.scene.fog;
      this.jpEnv[id] = mod.scene.environment;
      this.groups[id] = g;
      g.visible = this.activeId === id;
      this.scene.add(g);
      this.onStatus?.(null);
    } catch (err) {
      console.error(`[ArenaManager] Erro ao montar mapa ${id}:`, err);
      this.onStatus?.(`Falha ao carregar ${id}`);
    }
  }

  /** Switches active arena cleanly, aligns sky & fog, and streams Houshi / Japanese maps on demand */
  setArena(id: ArenaId): ArenaLightingPreset {
    this.activeId = id;
    if (id === "snow" || id === "tokyo") {
      this.ensureJpMapLoaded(id);
    }
    for (const k of ["testgrid", "sanctuary", "houshi", "concrete", "snow", "tokyo"] as ArenaId[]) {
      const g = this.groups[k];
      if (g) g.visible = k === id;
    }

    const isJp = id === "snow" || id === "tokyo";
    // Hide generic sky dome so the original snow & tokyo sky/sunrays/night backdrop render 100% faithfully!
    this.skyMesh.visible = !isJp;

    const preset = LIGHTING_PRESETS[id];
    this.skyMat.uniforms.uTop.value.copy(preset.skyTop);
    this.skyMat.uniforms.uMid.value.copy(preset.skyMid);
    this.skyMat.uniforms.uHorizon.value.copy(preset.skyHorizon);
    this.skyMat.uniforms.uSunDir.value.copy(preset.sunDir);
    this.skyMat.uniforms.uSunColor.value.copy(preset.sunColor);
    this.skyMat.uniforms.uSunGlow.value = preset.sunGlow;

    if (isJp) {
      this.scene.fog = this.jpFog[id] ?? new THREE.FogExp2(preset.fogColor, preset.fogDensity);
      if (this.jpEnv[id]) this.scene.environment = this.jpEnv[id]!;
    } else {
      this.scene.fog = new THREE.FogExp2(preset.fogColor, preset.fogDensity);
      if (this.defaultEnv) this.scene.environment = this.defaultEnv;
    }

    if (id === "testgrid" || id === "snow") {
      this.puddles = [];
    } else if (id === "tokyo") {
      // Shinjuku has a full wet asphalt Reflector built straight into the map!
      this.puddles = [];
    } else if (id === "concrete") {
      this.puddles = [
        { x: -2.3, z: 0.85, rx: 1.05, rz: 0.52 },
        { x: 1.9, z: -0.58, rx: 0.92, rz: 0.48 },
        { x: 3.7, z: 1.05, rx: 0.72, rz: 0.38 },
        { x: -4.4, z: -0.42, rx: 0.82, rz: 0.46 },
      ];
    } else if (id === "houshi") {
      this.puddles = [
        { x: -3.2, z: -2.1, rx: 1.8, rz: 1.1 },
        { x: 3.2, z: -2.1, rx: 1.8, rz: 1.1 },
      ];
      this.ensureHoushiLoaded();
    } else {
      this.puddles = [{ x: -3.4, z: -2.6, rx: 1.6, rz: 1.0 }];
    }

    return preset;
  }

  /** Builds a serious, fully-enclosed Tekken/Unreal-style grey checkered studio test chamber (floor, 4 walls, columns, ceiling softboxes) */
  private buildGreyCheckerRoom(): THREE.Group {
    const g = new THREE.Group();
    g.name = "Arena_GreyCheckerRoom";

    const roomW = 18.0; // X: -9 .. +9
    const roomD = 15.0; // Z: -5.4 (back) .. +9.6 (front behind camera)
    const roomH = 6.2;
    const zCenter = 2.1; // back wall at -5.4, front wall at +9.6

    // 1. Floor (satin-matte grey checkerboard tiles with crisp contact shadow reception)
    const floorTex = makeGreyCheckerTextures(roomW / 2, roomD / 2, {
      dark: "#474c54",
      light: "#646a74",
      line: "rgba(24, 27, 32, 0.72)",
      subLine: "rgba(30, 34, 40, 0.24)",
      roughDark: 0.68,
      roughLight: 0.56,
    });
    const floorMat = new THREE.MeshStandardMaterial({
      map: floorTex.map,
      roughnessMap: floorTex.roughnessMap,
      bumpMap: floorTex.bumpMap,
      bumpScale: 0.008,
      roughness: 1.0,
      metalness: 0.06,
      envMapIntensity: 0.62,
    });
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(roomW, roomD), floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(0, 0, zCenter);
    floor.receiveShadow = true;
    g.add(floor);

    // Subtle matte graphite center combat lane line + 1m spacing ticks on floor (polygonOffset prevents z-fighting)
    const lineMat = new THREE.MeshStandardMaterial({
      color: 0x262a31,
      roughness: 0.75,
      metalness: 0.12,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    const centerLine = new THREE.Mesh(new THREE.PlaneGeometry(14.0, 0.045), lineMat);
    centerLine.rotation.x = -Math.PI / 2;
    centerLine.position.set(0, 0.002, 0);
    g.add(centerLine);

    const originMark = new THREE.Mesh(new THREE.RingGeometry(0.32, 0.36, 36), lineMat);
    originMark.rotation.x = -Math.PI / 2;
    originMark.position.set(0, 0.002, 0);
    g.add(originMark);

    // 2. Enclosed 4 Walls (darker architectural grey checkerboard panels so white gi fighters pop sharply!)
    const backWallTex = makeGreyCheckerTextures(roomW / 2, roomH / 2, {
      dark: "#34383f",
      light: "#464b54",
      line: "rgba(18, 20, 24, 0.76)",
      subLine: "rgba(24, 27, 32, 0.22)",
      roughDark: 0.86,
      roughLight: 0.76,
    });
    const backWallMat = new THREE.MeshStandardMaterial({
      map: backWallTex.map,
      roughnessMap: backWallTex.roughnessMap,
      bumpMap: backWallTex.bumpMap,
      bumpScale: 0.006,
      roughness: 1.0,
      metalness: 0.04,
      envMapIntensity: 0.45,
    });
    const sideWallTex = makeGreyCheckerTextures(roomD / 2, roomH / 2, {
      dark: "#34383f",
      light: "#464b54",
      line: "rgba(18, 20, 24, 0.76)",
      subLine: "rgba(24, 27, 32, 0.22)",
      roughDark: 0.86,
      roughLight: 0.76,
    });
    const sideWallMat = new THREE.MeshStandardMaterial({
      map: sideWallTex.map,
      roughnessMap: sideWallTex.roughnessMap,
      bumpMap: sideWallTex.bumpMap,
      bumpScale: 0.006,
      roughness: 1.0,
      metalness: 0.04,
      envMapIntensity: 0.45,
    });

    // Back wall (Z = -5.4)
    const backWall = new THREE.Mesh(new THREE.PlaneGeometry(roomW, roomH), backWallMat);
    backWall.position.set(0, roomH / 2, -5.4);
    backWall.receiveShadow = true;
    g.add(backWall);

    // Front wall behind camera (Z = +9.6) so reflections & wide angles stay 100% enclosed
    const frontWall = new THREE.Mesh(new THREE.PlaneGeometry(roomW, roomH), backWallMat);
    frontWall.rotation.y = Math.PI;
    frontWall.position.set(0, roomH / 2, 9.6);
    g.add(frontWall);

    // Left wall (X = -9.0)
    const leftWall = new THREE.Mesh(new THREE.PlaneGeometry(roomD, roomH), sideWallMat);
    leftWall.rotation.y = Math.PI / 2;
    leftWall.position.set(-roomW / 2, roomH / 2, zCenter);
    leftWall.receiveShadow = true;
    g.add(leftWall);

    // Right wall (X = +9.0)
    const rightWall = new THREE.Mesh(new THREE.PlaneGeometry(roomD, roomH), sideWallMat);
    rightWall.rotation.y = -Math.PI / 2;
    rightWall.position.set(roomW / 2, roomH / 2, zCenter);
    rightWall.receiveShadow = true;
    g.add(rightWall);

    // 3. Architectural Dark-Steel Baseboards, Datum Rail & Structural Wall Pilasters (gives real Tekken training-room scale!)
    const steelTrimMat = new THREE.MeshStandardMaterial({
      color: 0x22262c,
      roughness: 0.46,
      metalness: 0.48,
      envMapIntensity: 0.85,
    });
    const accentRailMat = new THREE.MeshStandardMaterial({
      color: 0x5c6470,
      roughness: 0.34,
      metalness: 0.65,
      envMapIntensity: 0.95,
    });

    // Baseboard along back & side walls
    const backBase = new THREE.Mesh(new THREE.BoxGeometry(roomW, 0.22, 0.12), steelTrimMat);
    backBase.position.set(0, 0.11, -5.34);
    g.add(backBase);
    for (const sx of [-1, 1]) {
      const sideBase = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.22, roomD), steelTrimMat);
      sideBase.position.set(sx * (roomW / 2 - 0.06), 0.11, zCenter);
      g.add(sideBase);
    }

    // Horizontal height-reference datum rail along back & side walls (y = 1.65m)
    const backRail = new THREE.Mesh(new THREE.BoxGeometry(roomW, 0.075, 0.08), accentRailMat);
    backRail.position.set(0, 1.65, -5.36);
    g.add(backRail);
    for (const sx of [-1, 1]) {
      const sideRail = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.075, roomD), accentRailMat);
      sideRail.position.set(sx * (roomW / 2 - 0.04), 1.65, zCenter);
      g.add(sideRail);
    }

    // Vertical structural pilasters along back wall & corners (adds architectural shadow depth)
    for (const px of [-8.85, -5.0, -1.65, 1.65, 5.0, 8.85]) {
      const col = new THREE.Mesh(new THREE.BoxGeometry(0.28, roomH, 0.22), steelTrimMat);
      col.position.set(px, roomH / 2, -5.29);
      col.castShadow = true;
      col.receiveShadow = true;
      g.add(col);
    }

    // 4. Enclosed Ceiling & Overhead Linear Studio Softbox Light Panels
    const ceilMat = new THREE.MeshStandardMaterial({
      color: 0x202329,
      roughness: 0.90,
      metalness: 0.08,
    });
    const ceiling = new THREE.Mesh(new THREE.PlaneGeometry(roomW, roomD), ceilMat);
    ceiling.rotation.x = Math.PI / 2;
    ceiling.position.set(0, roomH, zCenter);
    g.add(ceiling);

    // Ceiling structural girders + recessed LED softbox fixtures over the fighting lane
    const softboxMat = new THREE.MeshStandardMaterial({
      color: 0xf4f7fc,
      emissive: 0xdbe7fa,
      emissiveIntensity: 1.25,
      roughness: 0.22,
      metalness: 0.0,
    });
    for (const lx of [-4.2, 0, 4.2]) {
      const housing = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.12, 0.92), steelTrimMat);
      housing.position.set(lx, roomH - 0.06, -0.4);
      g.add(housing);
      const panel = new THREE.Mesh(new THREE.PlaneGeometry(2.36, 0.72), softboxMat);
      panel.rotation.x = Math.PI / 2;
      panel.position.set(lx, roomH - 0.125, -0.4);
      g.add(panel);
    }

    return g;
  }

  /** Loads the real 3D Houshi Onsen GLB from /cenarios/houshi_onsen.glb and aligns it flush with the y=0 fighting deck */
  private ensureHoushiLoaded() {
    if (this.houshiLoaded || this.houshiLoading) return;
    this.houshiLoading = true;
    this.onStatus?.("Carregando cenário 3D Houshi Onsen…");
    const loader = new GLTFLoader();
    loader.load(
      "/cenarios/houshi_onsen.glb",
      (gltf) => {
        const root = gltf.scene;
        // Orient & calibrate Houshi Onsen Chojukan bathhouse so the central wooden hall surrounds our y=0 cedar fighting stage
        // Inspected bounds: X[-19..19], Y[-2.67..15.43], Z[-18.9..14.08], central wooden walkway sits at Y ~ 0.58
        root.position.set(0, -0.58, -0.8);
        root.rotation.y = Math.PI * 0.5;
        root.updateMatrixWorld(true);
        const vA = new THREE.Vector3();
        const vB = new THREE.Vector3();
        const vC = new THREE.Vector3();
        const triCenter = new THREE.Vector3();
        root.traverse((obj: any) => {
          if (obj.isMesh && obj.geometry) {
            // Carve out ONLY triangles of the GLB's solid back shoji wall that sit across our open panoramic sunset windows!
            const geo = obj.geometry as THREE.BufferGeometry;
            const posAttr = geo.attributes.position;
            if (posAttr && geo.index) {
              const idxArr = geo.index.array;
              const kept: number[] = [];
              const mw = obj.matrixWorld;
              for (let i = 0; i < idxArr.length; i += 3) {
                const i0 = idxArr[i], i1 = idxArr[i + 1], i2 = idxArr[i + 2];
                vA.fromBufferAttribute(posAttr, i0).applyMatrix4(mw);
                vB.fromBufferAttribute(posAttr, i1).applyMatrix4(mw);
                vC.fromBufferAttribute(posAttr, i2).applyMatrix4(mw);
                triCenter.copy(vA).add(vB).add(vC).multiplyScalar(1 / 3);
                const minZ = Math.min(vA.z, vB.z, vC.z);
                const maxY = Math.max(vA.y, vB.y, vC.y);
                const minY = Math.min(vA.y, vB.y, vC.y);
                const minX = Math.min(vA.x, vB.x, vC.x);
                const maxX = Math.max(vA.x, vB.x, vC.x);
                const blocksWindow =
                  minZ < -2.1 &&
                  triCenter.z < -1.8 &&
                  maxY > 0.92 &&
                  minY < 4.55 &&
                  maxX > -6.6 &&
                  minX < 6.6;
                if (!blocksWindow) {
                  kept.push(i0, i1, i2);
                }
              }
              if (kept.length !== idxArr.length) {
                geo.setIndex(kept);
              }
            }
            obj.receiveShadow = true;
            obj.castShadow = false; // Keep shadow map razor sharp for fighters & dojo window framing
            const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
            for (const mat of mats) {
              if (!mat) continue;
              // Ensure warm, natural Japanese cedar readability with deeper shadow richness
              if (mat.roughness !== undefined) mat.roughness = Math.max(0.54, mat.roughness);
              if (mat.metalness !== undefined) mat.metalness = Math.min(0.18, mat.metalness);
              if (mat.envMapIntensity !== undefined) mat.envMapIntensity = 0.65;
              if (mat.map) {
                mat.map.colorSpace = THREE.SRGBColorSpace;
                mat.map.anisotropy = 4;
              }
            }
          }
        });
        this.houshiModel = root;
        this.groups.houshi?.add(root);
        this.houshiLoaded = true;
        this.houshiLoading = false;
        this.onStatus?.(null);
      },
      undefined,
      (err) => {
        console.warn("Houshi Onsen GLB fallback active:", err);
        this.houshiLoading = false;
        this.onStatus?.(null);
      },
    );
  }

  /**
   * 1. HOUSHI ONSEN · CHOJUKAN dojo deck + traditional cedar walls with tall panoramic open windows,
   *    layered Japanese mountain sunset vista, diagonal volumetric golden sunbeams (raios solares),
   *    sunlit dust motes, chochin lanterns, and rising thermal steam.
   */
  private buildHoushiStageBase(): THREE.Group {
    const g = new THREE.Group();
    const { diff: cedarDiff, bump: cedarBump } = makeCedarDeckTextures();

    // Solid Hinoki Cedar Dojo Deck flush at y = 0 (thickness extends downward so top surface is EXACTLY y = 0.000!)
    const deckMat = new THREE.MeshStandardMaterial({
      color: 0xf4e8d8,
      map: cedarDiff,
      bumpMap: cedarBump,
      bumpScale: 0.038,
      roughness: 0.68,
      metalness: 0.03,
      envMapIntensity: 0.62,
    });
    const deck = new THREE.Mesh(new THREE.BoxGeometry(13.6, 0.36, 4.4), deckMat);
    deck.position.set(0, -0.18, 0.2);
    deck.receiveShadow = true;
    g.add(deck);

    // Dark lacquered timber border trim framing the combat stage
    const beamMat = new THREE.MeshStandardMaterial({ color: 0x3b2618, roughness: 0.76, metalness: 0.05 });
    const darkCedarMat = new THREE.MeshStandardMaterial({ color: 0x2c1c12, roughness: 0.82, metalness: 0.04 });
    const plasterMat = new THREE.MeshStandardMaterial({ color: 0x8e7c68, roughness: 0.92, metalness: 0.02 });
    const frontBeam = new THREE.Mesh(new THREE.BoxGeometry(14.0, 0.42, 0.24), beamMat);
    frontBeam.position.set(0, -0.19, 2.48);
    frontBeam.receiveShadow = true;
    const backBeam = new THREE.Mesh(new THREE.BoxGeometry(14.0, 0.42, 0.24), beamMat);
    backBeam.position.set(0, -0.19, -2.08);
    backBeam.receiveShadow = true;
    g.add(frontBeam, backBeam);

    // Subtle architectural contact AO strip along back edge of deck where shadow pools
    const aoStripMat = new THREE.MeshBasicMaterial({
      color: 0x160e08,
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    const backAoStrip = new THREE.Mesh(new THREE.PlaneGeometry(13.6, 0.52), aoStripMat);
    backAoStrip.rotation.x = -Math.PI / 2;
    backAoStrip.position.set(0, 0.005, -1.74);
    g.add(backAoStrip);

    // Traditional tatami/dojo center boundary line inlaid cleanly at y = 0.006
    const borderMat = new THREE.MeshStandardMaterial({
      color: 0x362013,
      roughness: 0.86,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    const ringBorder = new THREE.Mesh(new THREE.RingGeometry(4.9, 5.05, 4), borderMat);
    ringBorder.rotation.x = -Math.PI / 2;
    ringBorder.rotation.z = Math.PI / 4;
    ringBorder.scale.set(1.45, 0.48, 1);
    ringBorder.position.set(0, 0.006, 0.1);
    ringBorder.receiveShadow = true;
    g.add(ringBorder);

    // Steaming emerald-amber mineral onsen water surrounding the Hinoki combat platform (sits below deck at y = -0.32)
    const waterMat = new THREE.MeshStandardMaterial({
      color: 0x264446,
      roughness: 0.11,
      metalness: 0.50,
      envMapIntensity: 1.25,
    });
    const water = new THREE.Mesh(new THREE.PlaneGeometry(36, 28), waterMat);
    water.rotation.x = -Math.PI / 2;
    water.position.set(0, -0.32, -2.0);
    g.add(water);

    // Glowing paper Chochin lanterns framing the fighting stage (warm Japanese interior ambiance!)
    const lanternPaper = new THREE.MeshStandardMaterial({
      color: 0xffe4b0,
      emissive: 0xff8c2b,
      emissiveIntensity: 0.78,
      roughness: 0.68,
    });
    const lanternCap = new THREE.MeshStandardMaterial({ color: 0x20130c, roughness: 0.74 });
    const lanternXs = [-5.4, -2.05, 2.05, 5.4];
    for (const lx of lanternXs) {
      const lg = new THREE.Group();
      lg.position.set(lx, 3.62, -2.35);
      const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 1.4, 6), lanternCap);
      cord.position.y = 0.9;
      const body = new THREE.Mesh(new THREE.SphereGeometry(0.23, 14, 12), lanternPaper);
      body.scale.set(0.88, 1.25, 0.88);
      const topCap = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 0.06, 10), lanternCap);
      topCap.position.y = 0.28;
      const botCap = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.09, 0.06, 10), lanternCap);
      botCap.position.y = -0.28;
      lg.add(cord, body, topCap, botCap);
      g.add(lg);
    }

    // ---- TRADITIONAL DOJO BACK WALL WITH 3 TALL PANORAMIC OPEN WINDOWS (z = -5.45) ----
    // Replaces solid flat shoji wall so players see cinematic sunset mountains & golden sunbeams pouring inside!
    const wallZ = -5.45;
    const shojiPaperMat = new THREE.MeshStandardMaterial({
      color: 0xfff0d4,
      emissive: 0xffb866,
      emissiveIntensity: 0.24,
      roughness: 0.88,
      transparent: true,
      opacity: 0.84,
    });

    // Lower solid wooden wainscoting wall below the window sills (y = -0.35..0.92)
    const lowerWall = new THREE.Mesh(new THREE.BoxGeometry(22.0, 1.28, 0.26), beamMat);
    lowerWall.position.set(0, 0.28, wallZ);
    lowerWall.receiveShadow = true;
    g.add(lowerWall);

    // Continuous dark cedar window sill ledge & upper lintel header beam + overhanging roof eaves
    const sill = new THREE.Mesh(new THREE.BoxGeometry(22.2, 0.14, 0.42), darkCedarMat);
    sill.position.set(0, 0.94, wallZ + 0.04);
    const lintel = new THREE.Mesh(new THREE.BoxGeometry(22.2, 0.24, 0.38), darkCedarMat);
    lintel.position.set(0, 3.68, wallZ + 0.02);
    const upperHeader = new THREE.Mesh(new THREE.BoxGeometry(22.2, 1.55, 0.30), plasterMat);
    upperHeader.position.set(0, 5.15, wallZ);
    const eaveBeam = new THREE.Mesh(new THREE.BoxGeometry(22.6, 0.28, 1.45), darkCedarMat);
    eaveBeam.position.set(0, 4.38, wallZ - 0.55);
    g.add(sill, lintel, upperHeader, eaveBeam);

    // Outer solid plaster + cedar framing walls left & right of the 3 panoramic window bays
    for (const side of [-1, 1]) {
      const outerWall = new THREE.Mesh(new THREE.BoxGeometry(5.6, 3.4, 0.24), plasterMat);
      outerWall.position.set(side * 8.2, 2.65, wallZ);
      g.add(outerWall);
    }

    // Structural dojo timber columns separating the 3 tall open windows:
    // Window 1: [-5.25 .. -2.05], Window 2 (Center Hero): [-1.65 .. +1.65], Window 3: [+2.05 .. +5.25]
    const pillarXs = [-5.4, -1.85, 1.85, 5.4, -8.8, 8.8];
    for (const px of pillarXs) {
      const col = new THREE.Mesh(new THREE.BoxGeometry(0.32, 6.2, 0.36), darkCedarMat);
      col.position.set(px, 2.75, wallZ + 0.04);
      col.castShadow = true;
      col.receiveShadow = true;
      g.add(col);
    }

    // Kumiko wooden transom latticework above each open window (y = 3.78..4.35) + slid-open shoji side leaves
    const windowBays: [number, number][] = [
      [-5.24, -2.02],
      [-1.68, 1.68],
      [2.02, 5.24],
    ];
    for (const [x0, x1] of windowBays) {
      const bw = x1 - x0;
      const cx = (x0 + x1) * 0.5;
      const tRail = new THREE.Mesh(new THREE.BoxGeometry(bw, 0.07, 0.14), darkCedarMat);
      tRail.position.set(cx, 4.34, wallZ);
      g.add(tRail);
      const slats = Math.max(6, Math.round(bw * 3.2));
      for (let s = 0; s <= slats; s++) {
        const sx = x0 + (bw * s) / slats;
        const slat = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.58, 0.08), beamMat);
        slat.position.set(sx, 4.05, wallZ);
        g.add(slat);
      }
      const railTop = new THREE.Mesh(new THREE.BoxGeometry(bw, 0.06, 0.10), darkCedarMat);
      railTop.position.set(cx, 1.24, wallZ - 0.16);
      g.add(railTop);
      for (const edge of [-1, 1]) {
        const leafW = 0.34;
        const leafX = edge < 0 ? x0 + leafW * 0.5 + 0.02 : x1 - leafW * 0.5 - 0.02;
        const frame = new THREE.Mesh(new THREE.BoxGeometry(leafW, 2.66, 0.05), darkCedarMat);
        frame.position.set(leafX, 2.30, wallZ + 0.05);
        const paper = new THREE.Mesh(new THREE.PlaneGeometry(leafW - 0.07, 2.52), shojiPaperMat);
        paper.position.set(leafX, 2.30, wallZ + 0.082);
        g.add(frame, paper);
        for (let r = 0; r < 5; r++) {
          const bar = new THREE.Mesh(new THREE.BoxGeometry(leafW - 0.04, 0.025, 0.06), darkCedarMat);
          bar.position.set(leafX, 1.32 + r * 0.48, wallZ + 0.06);
          g.add(bar);
        }
      }
    }

    // ---- LAYERED PANORAMIC JAPANESE MOUNTAIN SUNSET VISTA OUTSIDE THE WINDOWS (z = -16 .. -56) ----
    const makeSunsetMountainMat = (baseHex: number, hazeHex: number, rimStrength: number) =>
      new THREE.ShaderMaterial({
        fog: false,
        uniforms: {
          uBase: { value: new THREE.Color(baseHex) },
          uHaze: { value: new THREE.Color(hazeHex) },
          uSunCol: { value: new THREE.Color(0xffb868) },
          uRim: { value: rimStrength },
        },
        vertexShader: `
          varying vec3 vWorldPos;
          varying vec3 vWorldNormal;
          void main() {
            vec4 wp = modelMatrix * vec4(position, 1.0);
            vWorldPos = wp.xyz;
            vWorldNormal = normalize(mat3(modelMatrix) * normal);
            gl_Position = projectionMatrix * viewMatrix * wp;
          }
        `,
        fragmentShader: `
          varying vec3 vWorldPos;
          varying vec3 vWorldNormal;
          uniform vec3 uBase;
          uniform vec3 uHaze;
          uniform vec3 uSunCol;
          uniform float uRim;
          void main() {
            float valleyMist = 1.0 - smoothstep(0.0, 6.2, vWorldPos.y);
            float crest = smoothstep(0.25, 0.85, vWorldNormal.y);
            float sunGrazing = pow(max(0.0, dot(vWorldNormal, normalize(vec3(-0.3, 0.65, 0.65)))), 2.0);
            vec3 col = mix(uBase, uHaze, valleyMist * 0.62);
            col += uSunCol * (crest * 0.24 + sunGrazing * 0.18) * uRim;
            gl_FragColor = vec4(col, 1.0);
          }
        `,
      });

    const farMtnMat = makeSunsetMountainMat(0x523f52, 0xd88856, 1.15);
    const midMtnMat = makeSunsetMountainMat(0x372d3e, 0xb56d49, 0.85);
    const nearMtnMat = makeSunsetMountainMat(0x23212b, 0x7e503c, 0.55);

    const addMountainPeak = (
      x: number,
      z: number,
      radius: number,
      height: number,
      flatTop: number,
      mat: THREE.Material,
      scaleX = 1.45,
    ) => {
      const geo = new THREE.CylinderGeometry(flatTop, radius, height, 11, 3);
      const pos = geo.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const vx = pos.getX(i), vy = pos.getY(i), vz = pos.getZ(i);
        const hNorm = (vy + height * 0.5) / height;
        const n = Math.sin(vx * 0.45 + x) * Math.cos(vz * 0.45 + z) * (1 - hNorm * 0.65);
        pos.setXYZ(i, vx + n * 1.15, vy + Math.sin(vx * 0.32 + z) * 0.45 * (1 - hNorm), vz + n * 0.8);
      }
      geo.computeVertexNormals();
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(x, height * 0.44 - 1.2, z);
      mesh.scale.set(scaleX, 1, 0.75);
      g.add(mesh);
    };

    // Far sacred Fuji-inspired horizon range (visible right through the center & side windows!)
    addMountainPeak(3.8, -50, 18.5, 13.8, 2.4, farMtnMat, 1.55);
    addMountainPeak(-14.5, -48, 17.0, 11.2, 1.8, farMtnMat, 1.5);
    addMountainPeak(21.0, -47, 16.5, 10.6, 1.5, farMtnMat, 1.4);

    // Mid-distance layered alpine peaks framing the golden sun dip at x ~ -2.5
    addMountainPeak(-8.4, -34, 11.5, 8.8, 0.9, midMtnMat, 1.45);
    addMountainPeak(10.8, -33, 12.2, 9.2, 1.1, midMtnMat, 1.4);
    addMountainPeak(-21.5, -31, 12.0, 8.4, 1.0, midMtnMat, 1.35);

    // Near cedar forested foothills right beyond the onsen garden
    addMountainPeak(-12.5, -20, 9.2, 5.4, 0.8, nearMtnMat, 1.5);
    addMountainPeak(13.2, -21, 9.6, 5.8, 0.9, nearMtnMat, 1.5);
    addMountainPeak(0.8, -24, 10.5, 4.1, 1.8, nearMtnMat, 1.9);

    // Dark silhouetted Japanese cedar trees along the near outside ridge
    const pineCount = 26;
    const pineGeo = new THREE.ConeGeometry(0.95, 3.8, 6);
    const pineMat = new THREE.MeshBasicMaterial({ color: 0x1d1a20, fog: false });
    const pineInst = new THREE.InstancedMesh(pineGeo, pineMat, pineCount);
    for (let i = 0; i < pineCount; i++) {
      const px = -14.5 + (i / (pineCount - 1)) * 29.0 + Math.sin(i * 3.7) * 0.45;
      const pz = -13.5 - Math.abs(Math.cos(i * 2.1)) * 5.2;
      const sc = 0.72 + (Math.sin(i * 5.3) * 0.5 + 0.5) * 0.85;
      const dip = Math.abs(px + 1.8) < 2.4 ? 0.58 : 1.0;
      _vec3.set(px, 1.15 * sc * dip, pz);
      _euler.set(0, i * 1.3, 0);
      _quat.setFromEuler(_euler);
      _scale.set(sc * 0.85, sc * dip, sc * 0.85);
      _mat4.compose(_vec3, _quat, _scale);
      pineInst.setMatrixAt(i, _mat4);
    }
    pineInst.computeBoundingSphere();
    g.add(pineInst);

    // ---- VOLUMETRIC DIAGONAL GOLDEN SUNBEAMS (RAIOS SOLARES) STREAMING THROUGH OPEN WINDOWS ----
    const makeSunbeamMat = (phase: number, strength: number) =>
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        fog: false,
        uniforms: {
          uTime: { value: 0 },
          uPhase: { value: phase },
          uStrength: { value: strength },
          uColorTop: { value: new THREE.Color(0xffd280) },
          uColorBot: { value: new THREE.Color(0xff9c44) },
        },
        vertexShader: `
          varying vec2 vUv;
          varying vec3 vWorldNormal;
          varying vec3 vWorldPos;
          void main() {
            vUv = uv;
            vec4 wp = modelMatrix * vec4(position, 1.0);
            vWorldPos = wp.xyz;
            vWorldNormal = normalize(mat3(modelMatrix) * normal);
            gl_Position = projectionMatrix * viewMatrix * wp;
          }
        `,
        fragmentShader: `
          varying vec2 vUv;
          varying vec3 vWorldNormal;
          varying vec3 vWorldPos;
          uniform float uTime;
          uniform float uPhase;
          uniform float uStrength;
          uniform vec3 uColorTop;
          uniform vec3 uColorBot;
          void main() {
            float edgeX = pow(sin(clamp(vUv.x, 0.0, 1.0) * 3.14159265), 1.65);
            float fadeY = smoothstep(0.0, 0.30, vUv.y) * (1.0 - smoothstep(0.84, 1.0, vUv.y));
            float rays = 0.66
              + 0.22 * sin(vUv.x * 16.0 + uPhase + uTime * 0.24)
              + 0.12 * sin(vUv.x * 31.0 - uPhase * 1.4 - uTime * 0.38);
            vec3 viewDir = normalize(cameraPosition - vWorldPos);
            float facing = pow(abs(dot(normalize(vWorldNormal), viewDir)), 0.55);
            float alpha = edgeX * fadeY * rays * (0.45 + 0.55 * facing) * uStrength;
            vec3 col = mix(uColorBot, uColorTop, vUv.y);
            gl_FragColor = vec4(col, alpha);
          }
        `,
      });

    const beamSpecs: { x: number; w: number; str: number; ph: number }[] = [
      { x: -3.25, w: 2.35, str: 0.145, ph: 0.4 },
      { x: 0.05, w: 2.85, str: 0.165, ph: 1.9 },
      { x: 3.35, w: 2.35, str: 0.135, ph: 3.5 },
    ];
    for (const bs of beamSpecs) {
      const bMat = makeSunbeamMat(bs.ph, bs.str);
      this.sunbeamMats.push(bMat);
      for (const layer of [0, 1]) {
        const shaft = new THREE.Mesh(new THREE.PlaneGeometry(bs.w * (layer === 0 ? 1.0 : 0.82), 7.4), bMat);
        shaft.position.set(bs.x + 0.48 + layer * 0.14, 1.92, -2.55 + layer * 0.22);
        shaft.rotation.order = "YXZ";
        shaft.rotation.x = 0.86;
        shaft.rotation.y = layer === 0 ? 0.14 : -0.10;
        shaft.rotation.z = -0.12;
        shaft.renderOrder = 3;
        g.add(shaft);
      }
    }

    // Warm golden floor sun-patch decals where the window sunbeams land on the hinoki cedar deck
    const patchTex = (() => {
      const s = 128;
      const cv = document.createElement("canvas");
      cv.width = cv.height = s;
      const ctx = cv.getContext("2d")!;
      const gr = ctx.createRadialGradient(s * 0.5, s * 0.5, 4, s * 0.5, s * 0.5, s * 0.48);
      gr.addColorStop(0, "rgba(255, 206, 128, 0.20)");
      gr.addColorStop(0.6, "rgba(255, 174, 88, 0.09)");
      gr.addColorStop(1, "rgba(255, 150, 60, 0)");
      ctx.fillStyle = gr;
      ctx.fillRect(0, 0, s, s);
      const t = new THREE.CanvasTexture(cv);
      t.colorSpace = THREE.SRGBColorSpace;
      return t;
    })();
    const patchMat = new THREE.MeshBasicMaterial({
      map: patchTex,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    for (const px of [-2.8, 0.45, 3.65]) {
      const patch = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 2.8), patchMat);
      patch.rotation.x = -Math.PI / 2;
      patch.position.set(px, 0.008, 0.15);
      g.add(patch);
    }

    // Floating sunlit golden dust motes drifting softly inside the window sunbeams
    const moteCount = 42;
    const moteGeo = new THREE.PlaneGeometry(0.026, 0.026);
    const moteMat = new THREE.MeshBasicMaterial({
      color: 0xffdfa0,
      transparent: true,
      opacity: 0.52,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    this.moteMesh = new THREE.InstancedMesh(moteGeo, moteMat, moteCount);
    this.moteMesh.frustumCulled = false;
    for (let i = 0; i < moteCount; i++) {
      this.moteData.push({
        x: rnd(-4.6, 4.6),
        y: rnd(0.25, 3.4),
        z: rnd(-4.2, 0.8),
        vx: rnd(-0.08, 0.12),
        vy: rnd(0.03, 0.10),
        ph: rnd(0, 6.28),
        sc: rnd(0.6, 1.45),
      });
    }
    g.add(this.moteMesh);

    // Rising thermal steam billows over the mineral water (subtle, never obscuring fighters or sunset!)
    const steamTex = makeSteamTex();
    const steamMat = new THREE.MeshBasicMaterial({
      map: steamTex,
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    for (let i = 0; i < 10; i++) {
      const sp = new THREE.Mesh(new THREE.PlaneGeometry(rnd(1.3, 2.2), rnd(1.0, 1.7)), steamMat);
      const bx = rnd(-6.2, 6.2);
      const bz = rnd(-4.2, -2.5);
      sp.position.set(bx, 0.2 + rnd(0, 1.1), bz);
      g.add(sp);
      this.steamPlanes.push({ mesh: sp, baseX: bx, baseZ: bz, phase: rnd(0, 6.28), speed: rnd(0.20, 0.36) });
    }

    return g;
  }

  /**
   * 2. SANTUÁRIO DA MONTANHA — Lush sunlit outdoor Japanese martial-arts courtyard arena.
   * Built with composite 3-12 part architectural & botanical landmarks, instanced foliage/rocks with tint variation,
   * natural mountain perimeter (NO boxed-in walls!), sunlit koi pond, vermilion Torii gate, and drifting maple petals.
   */
  private buildMountainSanctuary(): THREE.Group {
    const g = new THREE.Group();
    const { diff: cedarDiff, bump: cedarBump } = makeCedarDeckTextures();
    const { diff: stoneDiff, bump: stoneBump } = makeStoneGroundTextures();

    // Extended natural stone & moss mountain terrain (extends far into horizon fog — zero floating void!)
    const terrainMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: stoneDiff,
      bumpMap: stoneBump,
      bumpScale: 0.05,
      roughness: 0.90,
      metalness: 0.02,
    });
    const terrain = new THREE.Mesh(new THREE.PlaneGeometry(96, 96), terrainMat);
    terrain.rotation.x = -Math.PI / 2;
    terrain.position.set(0, -0.04, -12);
    terrain.receiveShadow = true;
    g.add(terrain);

    // Elevated Hinoki Cedar Combat Dojo Floor sitting flush at y = 0.000
    const dojoFloorMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: cedarDiff,
      bumpMap: cedarBump,
      bumpScale: 0.025,
      roughness: 0.64,
      metalness: 0.04,
    });
    const stage = new THREE.Mesh(new THREE.BoxGeometry(13.2, 0.08, 4.8), dojoFloorMat);
    stage.position.set(0, -0.04, 0);
    stage.receiveShadow = true;
    g.add(stage);

    // Hand-cut stone foundation curbing around the cedar platform
    const curbMat = new THREE.MeshStandardMaterial({ color: 0x87837a, roughness: 0.92, metalness: 0.02 });
    const curbFront = new THREE.Mesh(new THREE.BoxGeometry(13.8, 0.14, 0.34), curbMat);
    curbFront.position.set(0, -0.05, 2.52);
    curbFront.receiveShadow = true;
    const curbBack = new THREE.Mesh(new THREE.BoxGeometry(13.8, 0.14, 0.34), curbMat);
    curbBack.position.set(0, -0.05, -2.52);
    curbBack.receiveShadow = true;
    g.add(curbFront, curbBack);

    // Sunlit reflective koi / mirror basin behind the dojo deck
    const pondMat = new THREE.MeshStandardMaterial({
      color: 0x2c5c63,
      roughness: 0.08,
      metalness: 0.52,
      envMapIntensity: 1.5,
    });
    const pond = new THREE.Mesh(new THREE.CircleGeometry(4.2, 32), pondMat);
    pond.rotation.x = -Math.PI / 2;
    pond.scale.set(1.65, 0.62, 1);
    pond.position.set(0, -0.018, -5.8);
    g.add(pond);

    // Tall Silhouette Landmark #1: Authentic Vermilion Japanese Torii Gate centered on ridge vista
    const torii = new THREE.Group();
    torii.position.set(0, 0, -9.8);
    const vermilion = new THREE.MeshStandardMaterial({ color: 0xb82e24, roughness: 0.48, metalness: 0.08 });
    const darkRoof = new THREE.MeshStandardMaterial({ color: 0x262426, roughness: 0.62, metalness: 0.18 });
    const stonePlinth = new THREE.MeshStandardMaterial({ color: 0x625f5a, roughness: 0.94 });
    for (const sx of [-2.4, 2.4]) {
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.38, 0.55, 12), stonePlinth);
      base.position.set(sx, 0.275, 0);
      const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.26, 5.4, 14), vermilion);
      pillar.position.set(sx, 2.95, 0);
      pillar.castShadow = true;
      torii.add(base, pillar);
    }
    const nuki = new THREE.Mesh(new THREE.BoxGeometry(6.4, 0.28, 0.24), vermilion);
    nuki.position.set(0, 4.45, 0);
    const kasagi = new THREE.Mesh(new THREE.BoxGeometry(7.6, 0.34, 0.54), vermilion);
    kasagi.position.set(0, 5.55, 0);
    const kasagiCap = new THREE.Mesh(new THREE.BoxGeometry(8.0, 0.18, 0.66), darkRoof);
    kasagiCap.position.set(0, 5.80, 0);
    const plaque = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.92, 0.14), darkRoof);
    plaque.position.set(0, 5.02, 0.08);
    torii.add(nuki, kasagi, kasagiCap, plaque);
    g.add(torii);

    // Composite Stone Toro Lanterns flanking the dojo stage (5-part composite meshes!)
    const lanternGlow = new THREE.MeshStandardMaterial({
      color: 0xffe4a8,
      emissive: 0xffa63d,
      emissiveIntensity: 0.9,
      roughness: 0.5,
    });
    for (const lx of [-5.8, 5.8]) {
      const toro = new THREE.Group();
      toro.position.set(lx, 0, -2.9);
      const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.42, 0.28, 6), stonePlinth);
      foot.position.y = 0.14;
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.18, 0.95, 8), curbMat);
      shaft.position.y = 0.72;
      const fireBox = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.34, 0.32), lanternGlow);
      fireBox.position.y = 1.34;
      const roof = new THREE.Mesh(new THREE.ConeGeometry(0.54, 0.34, 6), stonePlinth);
      roof.position.y = 1.66;
      const finial = new THREE.Mesh(new THREE.SphereGeometry(0.08, 8, 6), stonePlinth);
      finial.position.y = 1.88;
      toro.add(foot, shaft, fireBox, roof, finial);
      g.add(toro);
    }

    // Layered Distant Mountain Silhouettes (natural outdoor perimeter)
    const mtnMat1 = new THREE.MeshStandardMaterial({ color: 0x5c7163, roughness: 0.96 });
    const mtnMat2 = new THREE.MeshStandardMaterial({ color: 0x7a8a96, roughness: 0.98 });
    const ridges: [number, number, number, number, number, THREE.Material][] = [
      [-18, -28, 16, 12, 12, mtnMat1],
      [0, -36, 24, 16, 14, mtnMat2],
      [20, -27, 17, 13, 12, mtnMat1],
      [-32, -20, 15, 10, 14, mtnMat1],
      [34, -22, 16, 11, 14, mtnMat1],
    ];
    for (const [rx, rz, rw, rh, rd, mat] of ridges) {
      const peak = new THREE.Mesh(new THREE.ConeGeometry(rw, rh, 7), mat);
      peak.position.set(rx, rh * 0.45 - 0.5, rz);
      peak.scale.set(1.2, 1, rd / rw);
      peak.rotation.y = rx * 0.17;
      g.add(peak);
    }

    // Composite Japanese Red Maple & Pine Trees (trunk + curved branches + multi-lobe instanced foliage!)
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x4d3a2c, roughness: 0.92 });
    const treePositions: [number, number, number, boolean][] = [
      [-7.4, -4.6, 1.15, true],
      [7.6, -4.4, 1.12, true],
      [-10.5, -8.2, 1.35, false],
      [10.2, -8.6, 1.28, false],
      [-5.2, -11.5, 1.18, true],
      [5.8, -11.8, 1.25, true],
      [-13.0, -3.2, 1.05, false],
      [13.2, -3.5, 1.08, false],
    ];

    const mapleCanopyPositions: { pos: THREE.Vector3; sc: number; isMaple: boolean }[] = [];
    for (const [tx, tz, sc, isMaple] of treePositions) {
      const tg = new THREE.Group();
      tg.position.set(tx, -0.04, tz);
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.14 * sc, 0.24 * sc, 3.2 * sc, 8), trunkMat);
      trunk.position.y = 1.6 * sc;
      trunk.rotation.z = tx < 0 ? -0.09 : 0.09;
      trunk.castShadow = true;
      tg.add(trunk);

      for (let b = 0; b < 3; b++) {
        const ang = (b / 3) * Math.PI * 2 + tx;
        const br = new THREE.Mesh(new THREE.CylinderGeometry(0.06 * sc, 0.11 * sc, 1.6 * sc, 6), trunkMat);
        br.position.set(Math.cos(ang) * 0.45 * sc, 2.75 * sc, Math.sin(ang) * 0.45 * sc);
        br.rotation.set(Math.sin(ang) * 0.6, 0, -Math.cos(ang) * 0.6);
        tg.add(br);
        mapleCanopyPositions.push({
          pos: new THREE.Vector3(tx + Math.cos(ang) * 0.85 * sc, 3.35 * sc + rnd(-0.2, 0.35), tz + Math.sin(ang) * 0.85 * sc),
          sc: sc * rnd(0.85, 1.25),
          isMaple,
        });
      }
      mapleCanopyPositions.push({
        pos: new THREE.Vector3(tx, 3.85 * sc, tz),
        sc: sc * 1.15,
        isMaple,
      });
      g.add(tg);
    }

    // Instanced foliage clusters with deep autumn crimson & dark cedar pine tones (proper linear lightness!)
    const foliageGeo = new THREE.IcosahedronGeometry(1.08, 0); // flat-faceted crisp artistic leaf silhouettes
    const foliageMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.88, metalness: 0.0, flatShading: true });
    const foliageInst = new THREE.InstancedMesh(foliageGeo, foliageMat, mapleCanopyPositions.length);
    mapleCanopyPositions.forEach((c, idx) => {
      _scale.set(c.sc * 1.28, c.sc * 0.64, c.sc * 1.12);
      _euler.set(rnd(-0.25, 0.25), rnd(0, 6.28), rnd(-0.25, 0.25));
      _quat.setFromEuler(_euler);
      _mat4.compose(c.pos, _quat, _scale);
      foliageInst.setMatrixAt(idx, _mat4);
      if (c.isMaple) {
        _col.setHSL(0.015 + rnd(-0.015, 0.03), 0.78, 0.22 + rnd(-0.04, 0.08), THREE.SRGBColorSpace);
      } else {
        _col.setHSL(0.34 + rnd(-0.04, 0.04), 0.44, 0.18 + rnd(-0.03, 0.05), THREE.SRGBColorSpace);
      }
      foliageInst.setColorAt(idx, _col);
    });
    foliageInst.computeBoundingSphere();
    g.add(foliageInst);

    // Instanced Bamboo Perimeter Stalks flanking the far sides
    const bambooCount = 44;
    const bambooGeo = new THREE.CylinderGeometry(0.045, 0.058, 5.6, 6);
    const bambooMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.62 });
    const bambooInst = new THREE.InstancedMesh(bambooGeo, bambooMat, bambooCount);
    for (let i = 0; i < bambooCount; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const bx = side * (8.6 + rnd(0, 4.8));
      const bz = -1.5 - rnd(0, 10.5);
      const scY = rnd(0.82, 1.32);
      _vec3.set(bx, 2.75 * scY - 0.04, bz);
      _euler.set(rnd(-0.06, 0.06), rnd(0, 6.28), rnd(-0.08, 0.08));
      _quat.setFromEuler(_euler);
      _scale.set(rnd(0.85, 1.15), scY, rnd(0.85, 1.15));
      _mat4.compose(_vec3, _quat, _scale);
      bambooInst.setMatrixAt(i, _mat4);
      _col.setHSL(0.24 + rnd(-0.03, 0.03), 0.44, 0.26 + rnd(-0.04, 0.06), THREE.SRGBColorSpace);
      bambooInst.setColorAt(i, _col);
    }
    bambooInst.computeBoundingSphere();
    g.add(bambooInst);

    // Instanced Faceted Dark Mossy Granite Boulders framing the koi pond (NO pale smooth blobs!)
    const rockCount = 26;
    const rockGeo = new THREE.DodecahedronGeometry(0.62, 0);
    const rockMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.94, metalness: 0.04, flatShading: true });
    const rockInst = new THREE.InstancedMesh(rockGeo, rockMat, rockCount);
    for (let i = 0; i < rockCount; i++) {
      const ang = (i / rockCount) * Math.PI * 1.15 - Math.PI * 0.08;
      const rad = rnd(7.6, 13.0);
      const rx = Math.cos(ang) * rad;
      const rz = -Math.sin(ang) * rad * 0.72 - 2.9;
      const sc = rnd(0.55, 1.45);
      _vec3.set(rx, sc * 0.22 - 0.04, rz);
      _euler.set(rnd(0, 3), rnd(0, 3), rnd(0, 3));
      _quat.setFromEuler(_euler);
      _scale.set(sc * 1.35, sc * 0.65, sc * 1.05);
      _mat4.compose(_vec3, _quat, _scale);
      rockInst.setMatrixAt(i, _mat4);
      _col.setHSL(0.22, 0.14 + rnd(0, 0.12), 0.28 + rnd(-0.05, 0.07), THREE.SRGBColorSpace);
      rockInst.setColorAt(i, _col);
    }
    rockInst.computeBoundingSphere();
    g.add(rockInst);

    // Drifting Crimson Maple Leaves / Sakura Petals (InstancedMesh, zero-GC animation)
    const petalCount = 48;
    const petalGeo = new THREE.PlaneGeometry(0.10, 0.08);
    const petalMat = new THREE.MeshBasicMaterial({ color: 0xe64a38, side: THREE.DoubleSide });
    this.petalMesh = new THREE.InstancedMesh(petalGeo, petalMat, petalCount);
    this.petalMesh.frustumCulled = false;
    for (let i = 0; i < petalCount; i++) {
      this.petalData.push({
        x: rnd(-7.5, 7.5),
        y: rnd(0.4, 5.5),
        z: rnd(-5.5, 2.2),
        vx: rnd(0.35, 0.85),
        vy: -rnd(0.22, 0.52),
        ph: rnd(0, 6.28),
        sc: rnd(0.75, 1.35),
      });
    }
    g.add(this.petalMesh);

    return g;
  }

  /**
   * 3. CONCRETO ABANDONADO (REMASTERED) — Original Poly Haven PBR concrete arena upgraded for crisp visibility & warm sunlight.
   */
  private buildConcreteRemastered(): THREE.Group {
    const g = new THREE.Group();
    const fDiff = loadPBR(floorDiffUrl, [7, 2.8], true);
    const fNor = loadPBR(floorNorUrl, [7, 2.8], false);
    const fRough = loadPBR(floorRoughUrl, [7, 2.8], false);
    const floorMat = new THREE.MeshStandardMaterial({
      map: fDiff,
      normalMap: fNor,
      normalScale: new THREE.Vector2(1.2, 1.2),
      roughnessMap: fRough,
      roughness: 0.88,
      metalness: 0.04,
      color: 0xd8d2ca, // Lifted from dark 0x8b8782 so floor & fighters read cleanly!
    });
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(42, 22), floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    g.add(floor);

    const wDiff = loadPBR(wallDiffUrl, [4, 2], true);
    const wNor = loadPBR(wallNorUrl, [4, 2], false);
    const wRough = loadPBR(wallRoughUrl, [4, 2], false);
    const wallMat = new THREE.MeshStandardMaterial({
      map: wDiff,
      normalMap: wNor,
      normalScale: new THREE.Vector2(1.4, 1.4),
      roughnessMap: wRough,
      roughness: 0.90,
      metalness: 0.04,
      color: 0xb0aaa2,
    });
    const darkConcrete = new THREE.MeshStandardMaterial({
      map: wDiff,
      normalMap: wNor,
      roughness: 0.94,
      color: 0x7d7974,
    });
    const rust = new THREE.MeshStandardMaterial({ color: 0x6b3a24, roughness: 0.68, metalness: 0.65 });
    const steel = new THREE.MeshStandardMaterial({ color: 0x434852, roughness: 0.42, metalness: 0.78 });

    const box = (w: number, h: number, d: number, x: number, y: number, z: number, m: THREE.Material = wallMat, ry = 0, rz = 0) => {
      const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
      b.position.set(x, y, z);
      b.rotation.set(0, ry, rz);
      b.castShadow = true;
      b.receiveShadow = true;
      g.add(b);
      return b;
    };

    box(36, 0.55, 10, 0, 3.6, -6.8, darkConcrete);
    box(36, 0.55, 10, 0, 7.2, -6.8, darkConcrete);

    for (let i = -5; i <= 5; i++) {
      const col = box(0.75, 7.2, 0.75, i * 3 + 0.5, 3.6, -3.3, wallMat);
      if (i % 3 === 0) {
        col.scale.y = 0.78;
        col.rotation.z = rnd(-0.016, 0.016);
      }
      box(1.02, 0.24, 1.02, i * 3 + 0.5, 0.12, -3.3, darkConcrete);
    }

    box(13, 3.4, 0.65, -8.2, 1.7, -4.8, wallMat);
    box(9.5, 2.7, 0.65, 9.4, 1.35, -4.8, wallMat);
    box(16, 0.22, 0.26, 0, 3.2, -3.3, steel);

    for (let i = 0; i < 4; i++) {
      const b = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.38, 0.94, 16), rust);
      b.position.set(-6.4 + i * 0.88, 0.47, -2.25 - (i % 2) * 0.48);
      b.castShadow = true;
      b.receiveShadow = true;
      g.add(b);
    }

    // Instanced gravel
    const stones = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(0.055, 0), new THREE.MeshStandardMaterial({ color: 0x8d8881, roughness: 0.94 }), 180);
    for (let i = 0; i < 180; i++) {
      const sc = rnd(0.38, 1.45);
      _vec3.set(rnd(-10.5, 10.5), 0.024, rnd(-3.8, 3.2));
      _euler.set(rnd(0, 3), rnd(0, 3), rnd(0, 3));
      _quat.setFromEuler(_euler);
      _scale.set(sc, sc * 0.52, sc);
      _mat4.compose(_vec3, _quat, _scale);
      stones.setMatrixAt(i, _mat4);
    }
    stones.computeBoundingSphere();
    g.add(stones);

    // Rain puddles
    const pudMat = new THREE.MeshStandardMaterial({
      color: 0x1a222b,
      roughness: 0.06,
      metalness: 0.78,
      envMapIntensity: 1.5,
      transparent: true,
      opacity: 0.84,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    [
      [-2.3, 0.85, 1.05, 0.52],
      [1.9, -0.58, 0.92, 0.48],
      [3.7, 1.05, 0.72, 0.38],
      [-4.4, -0.42, 0.82, 0.46],
    ].forEach(([x, z, rx, rz]) => {
      const p = new THREE.Mesh(new THREE.CircleGeometry(1, 28), pudMat);
      p.rotation.x = -Math.PI / 2;
      p.position.set(x, 0.012, z);
      p.scale.set(rx, rz, 1);
      g.add(p);
    });

    return g;
  }

  stampSnowFoot(x: number, z: number, radius = 0.22, depth = 0.028) {
    if (this.activeId === "snow" && this.jpModules.snow) {
      (this.jpModules.snow as SnowSceneModule).stampFoot(x, z, radius, depth);
    }
  }

  stampSnowBlood(x: number, z: number, power: number, dirX: number, dirZ: number) {
    if (this.activeId === "snow" && this.jpModules.snow) {
      (this.jpModules.snow as SnowSceneModule).stampBlood(x, z, power, dirX, dirZ);
    }
  }

  resetDynamicSnow() {
    if (this.jpModules.snow) {
      (this.jpModules.snow as SnowSceneModule).resetDynamicSnow();
    }
  }

  /** Animates ambient maple petals, Houshi thermal steam, falling snow & Shinjuku neon screens/steam */
  update(dt: number, time: number) {
    if ((this.activeId === "snow" || this.activeId === "tokyo") && this.jpModules[this.activeId]) {
      this.jpModules[this.activeId]!.update(time, dt, { x: 0, y: 0 });
      return;
    }
    if (this.activeId === "sanctuary" && this.petalMesh) {
      for (let i = 0; i < this.petalData.length; i++) {
        const p = this.petalData[i];
        p.x += (p.vx + Math.sin(time * 1.4 + p.ph) * 0.35) * dt;
        p.y += p.vy * dt;
        p.z += Math.cos(time * 1.1 + p.ph) * 0.22 * dt;
        if (p.y < 0.06 || p.x > 8.5) {
          p.x = -7.8 + rnd(0, 6);
          p.y = rnd(3.8, 5.8);
          p.z = rnd(-5.5, 2.0);
        }
        _vec3.set(p.x, p.y, p.z);
        _euler.set(time * 1.6 + p.ph, time * 2.1 + p.ph, Math.sin(time * 2 + p.ph));
        _quat.setFromEuler(_euler);
        _scale.set(p.sc, p.sc, p.sc);
        _mat4.compose(_vec3, _quat, _scale);
        this.petalMesh.setMatrixAt(i, _mat4);
      }
      this.petalMesh.instanceMatrix.needsUpdate = true;
    }

    if (this.activeId === "houshi") {
      for (const sm of this.sunbeamMats) {
        sm.uniforms.uTime.value = time;
      }
      if (this.moteMesh) {
        for (let i = 0; i < this.moteData.length; i++) {
          const m = this.moteData[i];
          m.x += (m.vx + Math.sin(time * 0.65 + m.ph) * 0.06) * dt;
          m.y += m.vy * dt;
          m.z += Math.cos(time * 0.55 + m.ph) * 0.04 * dt;
          if (m.y > 3.6 || m.x < -5.2 || m.x > 5.2) {
            m.x = rnd(-4.6, 4.6);
            m.y = rnd(0.18, 0.75);
            m.z = rnd(-4.2, 0.8);
          }
          _vec3.set(m.x, m.y, m.z);
          _euler.set(0, time * 0.8 + m.ph, time * 0.5);
          _quat.setFromEuler(_euler);
          const pulse = m.sc * (0.75 + 0.35 * Math.sin(time * 2.2 + m.ph));
          _scale.set(pulse, pulse, pulse);
          _mat4.compose(_vec3, _quat, _scale);
          this.moteMesh.setMatrixAt(i, _mat4);
        }
        this.moteMesh.instanceMatrix.needsUpdate = true;
      }
      if (this.steamPlanes.length) {
        for (const s of this.steamPlanes) {
          const cyc = (time * s.speed + s.phase) % 1;
          s.mesh.position.x = s.baseX + Math.sin(time * 0.7 + s.phase) * 0.35;
          s.mesh.position.y = 0.05 + cyc * 1.9;
          const sc = 0.7 + cyc * 0.85;
          s.mesh.scale.set(sc, sc, 1);
        }
      }
    }
  }
}
