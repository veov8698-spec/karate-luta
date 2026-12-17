import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { clone as skClone } from "three/examples/jsm/utils/SkeletonUtils.js";
import { AnimDBMeta, SrcAnim, buildRig, decodeDB, retarget, Rig } from "./retarget";
import { createBeltMaterial, createGiMaterial, createHairMaterial, createSkinMaterial } from "./materials";
import { FighterClothSystem, FighterVisualProfile } from "./cloth";
import { CharacterModelSpec, loadCharacterModel3D, LoadedCharacterAsset, retargetEmbeddedClip } from "./modelLoader";
import type { StanceStyle } from "./adaptiveStance";

export type { StanceStyle };

export interface CharDef {
  id: string;
  modelKey: string;
  name: string;
  title: string;
  bio: string;
  stats: { power: number; speed: number; reach: number; defense: number };
  skin: [number, number, number];
  belt: [number, number, number];
  hp: number;
  idleAnim: string;
  idleRate: number;
  stanceStyle: StanceStyle;
  preferredCutscenes: string[];
  visual: FighterVisualProfile;
}

export const ROSTER: CharDef[] = [
  {
    id: "sosai",
    modelKey: "sosai",
    name: "SOSAI OYAMA",
    title: "Fundador do Kyokushin · 10º Dan",
    bio: "Base inabalável, golpes devastadores de mão aberta e foco absoluto.",
    stats: { power: 10, speed: 6, reach: 7, defense: 9 },
    skin: [0.80, 0.61, 0.47],
    belt: [0.05, 0.048, 0.045],
    hp: 105,
    idleAnim: "IDLE_KYOKUSHIN",
    idleRate: 0.92,
    stanceStyle: "kyokushin",
    preferredCutscenes: ["kata_bow", "face_reveal", "dual_showdown"],
    visual: {
      giColor: 0xf0eadc,
      giTrimColor: 0x1b2440,
      beltRGB: [0.05, 0.048, 0.045],
      danStripes: 4,
      hairColor: 0x161416,
      hairStyle: "sosai",
      skinRGB: [0.80, 0.61, 0.47],
      facialHair: "none",
      eyeColor: 0x261a12,
      bodyScale: [1.0, 1.0, 1.0],
    },
  },
  {
    id: "francisco_filho",
    modelKey: "francisco_filho",
    name: "FRANCISCO FILHO",
    title: "Ichigeki · 100-Man Kumite",
    bio: "Chutes baixos demolidores, Kakato Otoshi explosivo e guarda impecável.",
    stats: { power: 9, speed: 8, reach: 9, defense: 8 },
    skin: [0.68, 0.48, 0.35],
    belt: [0.04, 0.04, 0.045],
    hp: 102,
    idleAnim: "IDLE_ICHIGEKI",
    idleRate: 1.02,
    stanceStyle: "ichigeki",
    preferredCutscenes: ["fist_clench", "intense_prep", "footstep_march"],
    visual: {
      giColor: 0xf7f5ef,
      giTrimColor: 0x991b1b,
      beltRGB: [0.04, 0.04, 0.045],
      danStripes: 3,
      hairColor: 0x181514,
      hairStyle: "cropped",
      skinRGB: [0.68, 0.48, 0.35],
      facialHair: "goatee",
      eyeColor: 0x2b1d12,
      bodyScale: [1.0, 1.0, 1.0],
    },
  },
  {
    id: "hajime_kazumi",
    modelKey: "hajime_kazumi",
    name: "HAJIME KAZUMI",
    title: "A Muralha de Ferro · 5× All-Japan",
    bio: "Pressão implacável, socos curtos no tronco e chutes baixos cirúrgicos.",
    stats: { power: 9, speed: 7, reach: 7, defense: 10 },
    skin: [0.84, 0.65, 0.52],
    belt: [0.035, 0.035, 0.04],
    hp: 104,
    idleAnim: "IDLE_IRONWALL",
    idleRate: 0.96,
    stanceStyle: "ironwall",
    preferredCutscenes: ["kimono_adjust", "footstep_march", "eye_focus"],
    visual: {
      giColor: 0xf5f5f2,
      giTrimColor: 0x172554,
      beltRGB: [0.035, 0.035, 0.04],
      danStripes: 3,
      hairColor: 0x151418,
      hairStyle: "iron",
      skinRGB: [0.84, 0.65, 0.52],
      facialHair: "none",
      eyeColor: 0x1f1916,
      bodyScale: [1.0, 1.0, 1.0],
    },
  },
  {
    id: "p1",
    modelKey: "p1",
    name: "TAKESHI",
    title: "Shin-Kyokushin · 4º Dan",
    bio: "Estilo agressivo de torneio com combinações velozes e chutes giratórios.",
    stats: { power: 8, speed: 7, reach: 7, defense: 6 },
    skin: [0.78, 0.58, 0.45],
    belt: [0.04, 0.04, 0.04],
    hp: 100,
    idleAnim: "IDLE_AGGRESSIVE",
    idleRate: 1.0,
    stanceStyle: "aggressive",
    preferredCutscenes: ["arena_walkin", "eye_focus", "intense_prep"],
    visual: {
      giColor: 0xf2efe6,
      giTrimColor: 0xb91c1c,
      beltRGB: [0.04, 0.04, 0.04],
      danStripes: 2,
      hairColor: 0x14151c,
      hairStyle: "spiky_band",
      skinRGB: [0.78, 0.58, 0.45],
      facialHair: "none",
      eyeColor: 0x221b18,
      headbandColor: 0xf5f0e4,
      bodyScale: [1.0, 1.0, 1.0],
    },
  },
  {
    id: "p2",
    modelKey: "p2",
    name: "AIKO",
    title: "Kyokushin-kan · 3º Dan",
    bio: "Velocidade relâmpago, esquivas precisas e chutes altos acrobáticos.",
    stats: { power: 6, speed: 10, reach: 7, defense: 7 },
    skin: [0.86, 0.68, 0.56],
    belt: [0.05, 0.06, 0.14],
    hp: 100,
    idleAnim: "IDLE_AGILE",
    idleRate: 1.04,
    stanceStyle: "agile",
    preferredCutscenes: ["lateral_orbit", "dual_showdown", "face_reveal"],
    visual: {
      giColor: 0xf6f6f8,
      giTrimColor: 0x9f1239,
      beltRGB: [0.05, 0.06, 0.14],
      danStripes: 2,
      hairColor: 0x161420,
      hairStyle: "ponytail",
      skinRGB: [0.86, 0.68, 0.56],
      facialHair: "none",
      eyeColor: 0x262030,
      bodyScale: [0.97, 0.98, 0.97],
    },
  },
];

/** Builds a distinct, planted-feet martial arts idle loop tailored to each fighter's personality (ZERO knee lift!) */
function makePlantedStanceClip(name: string, base: THREE.AnimationClip, style: StanceStyle): THREE.AnimationClip {
  const dur =
    style === "kyokushin"
      ? 2.25
      : style === "ironwall"
        ? 2.4
        : style === "ichigeki"
          ? 1.85
          : style === "aggressive"
            ? 1.65
            : 1.55;
  const steps = 24;
  const times = Array.from({ length: steps + 1 }, (_, i) => (i / steps) * dur);
  const tracks: THREE.KeyframeTrack[] = [];
  const q0 = new THREE.Quaternion();
  const qMod = new THREE.Quaternion();
  const qOut = new THREE.Quaternion();
  const eul = new THREE.Euler();

  for (const tr of base.tracks) {
    const dot = tr.name.lastIndexOf(".");
    const bone = tr.name.slice(0, dot).toLowerCase();
    const prop = tr.name.slice(dot + 1);
    if (prop === "quaternion" && tr.values.length >= 4) {
      q0.set(tr.values[0], tr.values[1], tr.values[2], tr.values[3]).normalize();
      const flat: number[] = [];
      for (let i = 0; i <= steps; i++) {
        const ph = (i / steps) * Math.PI * 2;
        const s1 = Math.sin(ph);
        const c1 = Math.cos(ph);
        let rx = 0, ry = 0, rz = 0;
        if (style === "kyokushin") {
          // Sosai Oyama: upright proud straight spine & calm grounded breath (zero slouch!)
          if (bone === "spine_01") { rz = s1 * 0.014; }
          else if (bone === "spine_02") { rz = s1 * 0.018; }
          else if (bone === "spine_03") { rz = s1 * 0.014; }
          else if (bone === "neck_01" || bone === "head") { rz = -s1 * 0.010; }
          else if (bone === "upperarm_l") { rx = s1 * 0.016; }
          else if (bone === "upperarm_r") { rx = s1 * 0.015; }
          else if (bone === "lowerarm_l") { ry = 0.03 + c1 * 0.016; }
          else if (bone === "lowerarm_r") { ry = -0.03 - c1 * 0.016; }
        } else if (style === "ironwall") {
          // Hajime Kazumi: solid upright center, subtle steady breath
          if (bone === "spine_01") { rz = 0.01 + s1 * 0.012; }
          else if (bone === "spine_02") { rz = 0.01 + s1 * 0.014; }
          else if (bone === "neck_01" || bone === "head") { rz = -0.01 - s1 * 0.010; }
          else if (bone === "upperarm_l") { rx = 0.03 + s1 * 0.014; }
          else if (bone === "upperarm_r") { rx = 0.02 - s1 * 0.014; }
          else if (bone === "lowerarm_l") { ry = 0.04 + c1 * 0.014; }
          else if (bone === "lowerarm_r") { ry = -0.04 - c1 * 0.014; }
        } else if (style === "ichigeki") {
          // Francisco Filho: tall upright kick-ready poise (zero hunched neck!)
          if (bone === "spine_01") { rz = s1 * 0.014; }
          else if (bone === "spine_02") { rz = s1 * 0.016; }
          else if (bone === "neck_01" || bone === "head") { rz = -s1 * 0.010; }
          else if (bone === "upperarm_l") { rx = -0.02 + s1 * 0.022; }
          else if (bone === "lowerarm_l") { ry = c1 * 0.020; }
          else if (bone === "upperarm_r") { rx = 0.02 - s1 * 0.018; }
          else if (bone === "lowerarm_r") { ry = -c1 * 0.018; }
        } else if (style === "aggressive") {
          // Takeshi: upright athletic kumite bounce
          if (bone === "spine_01") { rz = 0.01 + s1 * 0.018; }
          else if (bone === "spine_02") { rz = 0.01 + s1 * 0.020; }
          else if (bone === "neck_01" || bone === "head") { rz = -0.01 - s1 * 0.012; }
          else if (bone === "upperarm_l") { rx = -0.04 + s1 * 0.024; }
          else if (bone === "lowerarm_l") { ry = -0.03 + c1 * 0.022; }
          else if (bone === "upperarm_r") { rx = 0.03 - s1 * 0.020; }
          else if (bone === "lowerarm_r") { ry = 0.04 - c1 * 0.020; }
        } else {
          // Aiko: tall clean agile stance
          if (bone === "spine_01") { ry = 0.05; rz = s1 * 0.014; }
          else if (bone === "spine_02") { ry = 0.04 + c1 * 0.016; rz = s1 * 0.016; }
          else if (bone === "spine_03") { ry = 0.03; rz = s1 * 0.014; }
          else if (bone === "neck_01" || bone === "head") { ry = -0.06; rz = -s1 * 0.010; }
          else if (bone === "upperarm_l") { rx = -0.05 + s1 * 0.024; }
          else if (bone === "lowerarm_l") { ry = -0.04 + c1 * 0.022; }
          else if (bone === "upperarm_r") { rx = 0.04 - s1 * 0.020; }
          else if (bone === "lowerarm_r") { ry = 0.04 - c1 * 0.020; }
        }
        if (rx !== 0 || ry !== 0 || rz !== 0) {
          eul.set(rx, ry, rz, "XYZ");
          qMod.setFromEuler(eul);
          qOut.copy(q0).multiply(qMod).normalize();
        } else {
          qOut.copy(q0);
        }
        if (i > 0) {
          const o = (i - 1) * 4;
          if (qOut.x * flat[o] + qOut.y * flat[o + 1] + qOut.z * flat[o + 2] + qOut.w * flat[o + 3] < 0) {
            qOut.set(-qOut.x, -qOut.y, -qOut.z, -qOut.w);
          }
        }
        flat.push(qOut.x, qOut.y, qOut.z, qOut.w);
      }
      tracks.push(new THREE.QuaternionKeyframeTrack(tr.name, times, flat));
    } else if (prop === "position" && tr.values.length >= 3) {
      const px = tr.values[0], py = tr.values[1], pz = tr.values[2];
      const flat: number[] = [];
      for (let i = 0; i <= steps; i++) {
        const ph = (i / steps) * Math.PI * 2;
        const bob =
          style === "ironwall"
            ? Math.sin(ph) * 0.005 - 0.018
            : style === "kyokushin"
              ? Math.sin(ph) * 0.007 - 0.010
              : style === "aggressive"
                ? Math.sin(ph) * 0.009 - 0.006
                : style === "ichigeki"
                  ? Math.sin(ph) * 0.008 + 0.002
                  : Math.sin(ph) * 0.007 + 0.006;
        flat.push(px, py + bob, pz);
      }
      tracks.push(new THREE.VectorKeyframeTrack(tr.name, times, flat));
    }
  }
  return new THREE.AnimationClip(name, dur, tracks);
}

export interface Assets {
  meta: AnimDBMeta;
  db: Map<string, SrcAnim>;
  models: Record<string, LoadedCharacterAsset>;
  referenceTemplate: { scene: THREE.Object3D; builtin: THREE.AnimationClip[]; rig: Rig };
}

/** Real 3D character models exported from the repository (`modelos/personagens/` & `modelos/manequins/`) */
export const REPO_MODEL_SPECS: CharacterModelSpec[] = [
  {
    id: "sosai",
    url: "/modelos/personagens/sosai/model_rigged.glb?v=6",
    targetHeight: 1.80,
    texturedSculpt: true,
    rigidHands: false,
    textures: {
      diffuse: "/modelos/personagens/sosai/diffuse_rigged.jpg?v=6",
      normal: "/modelos/personagens/sosai/normal.jpg?v=5",
      roughness: "/modelos/personagens/sosai/roughness.jpg?v=5",
    },
  },
  {
    id: "francisco_filho",
    url: "/modelos/personagens/francisco_filho/model.glb",
    targetHeight: 1.82,
    texturedSculpt: true,
    textures: {
      diffuse: "/modelos/personagens/francisco_filho/diffuse.jpg",
      normal: "/modelos/personagens/francisco_filho/normal.jpg",
      roughness: "/modelos/personagens/francisco_filho/roughness.jpg",
    },
  },
  {
    id: "hajime_kazumi",
    url: "/modelos/personagens/hajime_kazumi/model.glb",
    targetHeight: 1.78,
    texturedSculpt: true,
    textures: {
      diffuse: "/modelos/personagens/hajime_kazumi/diffuse.jpg",
      normal: "/modelos/personagens/hajime_kazumi/normal.jpg",
      roughness: "/modelos/personagens/hajime_kazumi/roughness.jpg",
    },
  },
  {
    id: "p2",
    url: "/modelos/manequins/Mannequin_Female.glb",
    targetHeight: 1.78,
    texturedSculpt: false,
  },
];

function attachDistinctIdleClips(clips: Map<string, THREE.AnimationClip>) {
  // Anchor ALL 5 distinct Karate idle clips on AmineSAADI_JAB_01 frame 0
  // (100% flat-footed, level-sole grounded base — ZERO knee lift & ZERO crooked ankle tilt!)
  const baseGrounded = clips.get("AmineSAADI_JAB_01") ?? clips.get("BACK_KICK");
  if (baseGrounded) {
    clips.set("IDLE_KYOKUSHIN", makePlantedStanceClip("IDLE_KYOKUSHIN", baseGrounded, "kyokushin"));
    clips.set("IDLE_ICHIGEKI", makePlantedStanceClip("IDLE_ICHIGEKI", baseGrounded, "ichigeki"));
    clips.set("IDLE_IRONWALL", makePlantedStanceClip("IDLE_IRONWALL", baseGrounded, "ironwall"));
    clips.set("IDLE_AGGRESSIVE", makePlantedStanceClip("IDLE_AGGRESSIVE", baseGrounded, "aggressive"));
    clips.set("IDLE_AGILE", makePlantedStanceClip("IDLE_AGILE", baseGrounded, "agile"));
  }
}

export async function buildAssets(
  glbs: Record<string, ArrayBuffer>,
  bin: ArrayBuffer,
  meta: AnimDBMeta,
  onProgress?: (msg: string) => void,
): Promise<Assets> {
  const db = decodeDB(meta, bin);
  const models: Assets["models"] = {};
  let refScene: THREE.Object3D | null = null;
  let refBuiltin: THREE.AnimationClip[] = [];
  let refRig: Rig | null = null;

  for (const [id, buf] of Object.entries(glbs)) {
    const gltf: any = await new Promise((res, rej) => new GLTFLoader().parse(buf, "", res, rej));
    const rig = buildRig(gltf.scene);
    const clips = new Map<string, THREE.AnimationClip>();
    for (const [name, sa] of db) clips.set(name, retarget(meta, sa, rig));
    attachDistinctIdleClips(clips);

    for (const c of gltf.animations as THREE.AnimationClip[]) clips.set(c.name, c);
    models[id] = {
      scene: gltf.scene,
      clips,
      builtin: gltf.animations,
      texturedSculpt: false,
      sourceLabel: `builtin:${id}`,
    };
    if (id === "p1" || (!refScene && gltf.animations.length > 0)) {
      refScene = gltf.scene;
      refBuiltin = gltf.animations;
      refRig = rig;
    }
  }

  // Share built-in clips across base mannequins
  const sharedBuiltin = Object.values(models).find((m) => m.builtin.length > 0)?.builtin ?? [];
  if (sharedBuiltin.length > 0) {
    for (const m of Object.values(models)) {
      if (m.builtin.length === 0) {
        for (const c of sharedBuiltin) {
          if (!m.clips.has(c.name)) m.clips.set(c.name, c);
        }
        m.builtin = sharedBuiltin;
      }
    }
  }

  const referenceTemplate = {
    scene: refScene ?? Object.values(models)[0].scene,
    builtin: refBuiltin.length > 0 ? refBuiltin : sharedBuiltin,
    rig: refRig ?? buildRig(Object.values(models)[0].scene),
  };

  // Load ALL real 3D character models from `/public/modelos/` and bind onto the 65-bone UE4 rig!
  const labelMap: Record<string, string> = {
    sosai: "Sosai Oyama (3D)",
    francisco_filho: "Francisco Filho (3D)",
    hajime_kazumi: "Hajime Kazumi (3D)",
    p2: "Aiko · Modelo Feminino (3D)",
  };
  await Promise.all(
    REPO_MODEL_SPECS.map(async (spec) => {
      try {
        onProgress?.(`Carregando modelo 3D: ${labelMap[spec.id] ?? spec.id}…`);
        const loaded = await loadCharacterModel3D(
          spec,
          referenceTemplate,
          meta,
          db,
          attachDistinctIdleClips,
        );
        models[spec.id] = loaded;
      } catch (err) {
        console.warn(`[ModelLoader] Fallback para ${spec.id}:`, err);
      }
    }),
  );

  // Load 5 new fighting GLB clips from `public/game/anims/` and retarget onto EVERY fighter rig!
  const EXTRA_GLB_ANIMS = [
    "./game/anims/block_right_low.glb",
    "./game/anims/kick_snap.glb",
    "./game/anims/kick_crescent_left.glb",
    "./game/anims/kick_knee_strike.glb",
    "./game/anims/kick_lead_roundhouse_right.glb",
  ];
  const extraRaw: Array<{ clip: THREE.AnimationClip; rig: Rig }> = [];
  await Promise.all(
    EXTRA_GLB_ANIMS.map(async (url) => {
      try {
        const res = await fetch(url);
        if (!res.ok) return;
        const buf = await res.arrayBuffer();
        const gltf: any = await new Promise((ok, err) => new GLTFLoader().parse(buf, "", ok, err));
        if (gltf?.animations?.length) {
          const srcRig = buildRig(gltf.scene);
          for (const clip of gltf.animations as THREE.AnimationClip[]) {
            extraRaw.push({ clip, rig: srcRig });
          }
        }
      } catch (err) {
        console.warn(`[ExtraAnims] Falha ao carregar ${url}:`, err);
      }
    }),
  );
  if (extraRaw.length > 0) {
    for (const m of Object.values(models)) {
      const dstRig = buildRig(m.scene);
      for (const { clip, rig: srcRig } of extraRaw) {
        try {
          const rc = retargetEmbeddedClip(clip, srcRig, dstRig);
          m.clips.set(clip.name, rc);
        } catch {
          m.clips.set(clip.name, clip);
        }
      }
    }
  }

  return { meta, db, models, referenceTemplate };
}

/** Loads a custom user-provided .GLB / .GLTF / .FBX file at runtime and binds it cleanly to the selected fighter slot */
export async function importCustomModel3D(
  assets: Assets,
  file: File,
  targetModelKey: string,
): Promise<LoadedCharacterAsset> {
  const blobUrl = URL.createObjectURL(file);
  const format = /\.fbx$/i.test(file.name) ? "fbx" : "glb";
  try {
    const loaded = await loadCharacterModel3D(
      {
        id: targetModelKey,
        url: blobUrl,
        format,
        targetHeight: 1.80,
        texturedSculpt: true,
      },
      assets.referenceTemplate,
      assets.meta,
      assets.db,
      attachDistinctIdleClips,
    );
    loaded.sourceLabel = file.name;
    assets.models[targetModelKey] = loaded;
    return loaded;
  } finally {
    URL.revokeObjectURL(blobUrl);
  }
}

const SKIN_BONES = /^(head|neck|hand|thumb|index|middle|ring|pinky|lowerarm|ball|foot)/;
const NEEDED = [
  "pelvis", "spine_01", "spine_02", "spine_03", "neck_01", "head",
  "clavicle_l", "clavicle_r",
  "thigh_l", "thigh_r", "calf_l", "calf_r", "foot_l", "foot_r", "ball_l", "ball_r",
  "hand_l", "hand_r", "lowerarm_l", "lowerarm_r", "upperarm_l", "upperarm_r",
];

/**
 * Re-projects clean proportional cylindrical/anatomical UVs per vertex region so textures NEVER stretch or deform,
 * and splits the geometry index buffer into 4 clean PBR material groups:
 * 0: Skin (with soft sweat sheen)
 * 1: Karate Gi heavy cotton weave
 * 2: Stitched Obi belt
 * 3: Hair
 */
function repairUVsAndBuildMaterialGroups(
  geo: THREE.BufferGeometry,
  matClass: Uint8Array,
  reg: string[],
) {
  const pos = geo.attributes.position;
  const n = pos.count;
  const uvs = new Float32Array(n * 2);

  // Proportional meter-space cylindrical UV projection per anatomical region (zero UV stretch!)
  for (let v = 0; v < n; v++) {
    const x = pos.getX(v);
    const y = pos.getY(v);
    const z = pos.getZ(v);
    const r = reg[v];
    if (r === "armL" || r === "armR") {
      // Arms run primarily along X/Y in bind pose: cylindrical wrap around arm axis
      const ang = Math.atan2(z, y - 1.38);
      uvs[v * 2 + 0] = (ang / (Math.PI * 2) + 0.5) * 1.4;
      uvs[v * 2 + 1] = x * 2.4;
    } else if (r === "head") {
      // Spherical/cylindrical projection around head center
      const ang = Math.atan2(x, z);
      uvs[v * 2 + 0] = (ang / (Math.PI * 2) + 0.5) * 1.2;
      uvs[v * 2 + 1] = (y - 1.50) * 3.0;
    } else {
      // Torso & legs: clean vertical cylindrical wrap preserving uniform texel density
      const ang = Math.atan2(x, z);
      uvs[v * 2 + 0] = (ang / (Math.PI * 2) + 0.5) * 2.0;
      uvs[v * 2 + 1] = y * 1.45;
    }
  }
  geo.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));

  // Ensure smooth outward normals (fixes any inverted/creased shading)
  geo.computeVertexNormals();

  // Re-bucket triangles into 4 material groups so each body surface gets its true PBR material
  const srcIndex = geo.index;
  if (!srcIndex) return;
  const arr = srcIndex.array;
  const buckets: number[][] = [[], [], [], []];
  for (let i = 0; i < arr.length; i += 3) {
    const a = arr[i];
    const b = arr[i + 1];
    const c = arr[i + 2];
    const ca = matClass[a];
    const cb = matClass[b];
    const cc = matClass[c];
    // Majority vote (or belt priority on waist seam)
    let cls = ca;
    if (cb === cc) cls = cb;
    else if (ca === 2 || cb === 2 || cc === 2) cls = 2;
    buckets[cls].push(a, b, c);
  }

  const newIdx = new Uint32Array(arr.length);
  geo.clearGroups();
  let offset = 0;
  for (let m = 0; m < 4; m++) {
    const b = buckets[m];
    if (b.length > 0) {
      newIdx.set(b, offset);
      geo.addGroup(offset, b.length, m);
      offset += b.length;
    }
  }
  geo.setIndex(new THREE.BufferAttribute(newIdx, 1));
}

export interface LivingHandOptions {
  state: string;
  moveKind?: string | null;
  movePhase?: number;
  cutsceneId?: string | null;
  cutsceneU?: number;
  isFocus?: boolean;
  applyArmSway?: boolean;
  phaseOffset?: number;
}

export interface BreathCycleSample {
  /** 0..1 ribcage inhalation fullness (peaks at top of deep inhale) */
  chestExpand: number;
  /** -1..1 spine pitch lift (+ on inhale, - on grounded exhale) */
  chestLift: number;
  /** 0..1 gentle clavicle / shoulder rise during deep inhale */
  shoulderRise: number;
  /** 0..1 active mouth-vapor exhalation pulse (peaks during deliberate Ibuki exhale) */
  exhale: number;
}

/**
 * Pure deterministic Kyokushin Ibuki deep breathing cycle (~3.6s period):
 * - 0.00..0.44: deep measured inhale expanding the ribcage & lifting shoulders
 * - 0.44..0.90: grounded deliberate exhale releasing visible breath vapor from the mouth
 * - 0.90..1.00: calm martial pause before the next breath
 */
export function computeBreathCycle(time: number, phaseOffset = 0, period = 3.6): BreathCycleSample {
  const raw = ((time + phaseOffset) % period + period) % period;
  const u = raw / period;
  let chestExpand = 0;
  let exhale = 0;
  if (u < 0.44) {
    const t = u / 0.44;
    // Smooth ease-in-out inhale
    chestExpand = 0.5 - 0.5 * Math.cos(t * Math.PI);
  } else if (u < 0.90) {
    const t = (u - 0.44) / 0.46;
    // Controlled exhale back to grounded stance
    chestExpand = 0.5 + 0.5 * Math.cos(t * Math.PI);
    // Vapor plume peaks cleanly through the middle of the exhale
    exhale = Math.pow(Math.sin(t * Math.PI), 0.78);
  } else {
    chestExpand = 0;
    exhale = 0;
  }
  const chestLift = chestExpand * 2 - 1;
  const shoulderRise = Math.pow(chestExpand, 1.25);
  return { chestExpand, chestLift, shoulderRise, exhale };
}

export class Character {
  root = new THREE.Group();
  model: THREE.Object3D;
  mixer: THREE.AnimationMixer;
  rig: Rig;
  cloth: FighterClothSystem;
  actions = new Map<string, THREE.AnimationAction>();
  cur: THREE.AnimationAction | null = null;
  curName = "";
  meshes: THREE.SkinnedMesh[] = [];
  P: Record<string, THREE.Vector3> = {};

  // Per-vertex damage / wear buffers (multiplied cleanly over PBR maps!)
  private base: Float32Array[] = [];
  private col: Float32Array[] = [];
  private reg: string[][] = [];
  private vy: Float32Array[] = [];
  private isSkin: boolean[][] = [];
  private skinMats: THREE.MeshPhysicalMaterial[] = [];
  private giMats: THREE.MeshPhysicalMaterial[] = [];
  private allMats: THREE.Material[] = [];
  private headBone: THREE.Bone | null = null;
  decapitated = false;
  wear = { dirt: 0, blood: 0, sweat: 0.18 };

  private isSculptModel = false;

  // Articulated living fist, finger & forearm micro-animation state (zero GC scratch objects)
  private fistBones: {
    l: { knuckle?: THREE.Bone; tip?: THREE.Bone; thumb?: THREE.Bone };
    r: { knuckle?: THREE.Bone; tip?: THREE.Bone; thumb?: THREE.Bone };
  } = { l: {}, r: {} };
  private fistRestQ = new Map<THREE.Bone, THREE.Quaternion>();
  private fistRestPos = new Map<THREE.Bone, THREE.Vector3>();
  private boneOverlayState = new Map<THREE.Bone, { lastOut: THREE.Quaternion; lastDelta: THREE.Quaternion }>();
  private ue4FingerBones: { l: THREE.Bone[]; r: THREE.Bone[] } = { l: [], r: [] };
  private fistCurlL = 0.96;
  private fistCurlR = 0.96;
  private readonly _qHandTmp = new THREE.Quaternion();
  private readonly _qInvTmp = new THREE.Quaternion();
  private readonly _eHandTmp = new THREE.Euler();
  private origMatColors = new Map<THREE.Material, THREE.Color>();
  private origEmissiveColors = new Map<THREE.Material, THREE.Color>();
  private origEmissiveIntensity = new Map<THREE.Material, number>();
  private xrayFade = 0;
  private awakenLevel = 0;
  private eyeGlowGroup: THREE.Group | null = null;
  private eyeGlowMat: THREE.MeshBasicMaterial | null = null;
  private eyeHaloMat: THREE.MeshBasicMaterial | null = null;
  private contourFireMeshes: THREE.SkinnedMesh[] = [];
  private contourFireMat: THREE.ShaderMaterial | null = null;

  constructor(public def: CharDef, public assets: Assets) {
    const m = assets.models[def.modelKey] ?? assets.models["p1"];
    this.isSculptModel = Boolean(m.texturedSculpt);
    this.model = skClone(m.scene);
    // Apply subtle character-specific build proportion (without distorting arms/rig retargeting!)
    const [sx, sy, sz] = def.visual.bodyScale;
    this.model.scale.set(sx, sy, sz);
    this.root.add(this.model);

    this.rig = buildRig(this.model);
    this.headBone = this.rig.bones.get("head") ?? null;
    this.initAwakenedEyes();
    this.cacheFistBones();
    this.mixer = new THREE.AnimationMixer(this.model);
    for (const [n, c] of m.clips) this.actions.set(n, this.mixer.clipAction(c));
    for (const k of NEEDED) this.P[k] = new THREE.Vector3();

    this.model.traverse((o: any) => {
      if (o.isSkinnedMesh) {
        // Clone geometry so vertex stain buffers are strictly per fighter instance
        o.geometry = o.geometry.clone();
        o.castShadow = true;
        o.receiveShadow = true;
        o.frustumCulled = false;
        this.meshes.push(o);
      }
    });

    if (this.isSculptModel) {
      this.initSculptStainBuffers();
    } else {
      this.paintAndMaterialInit();
    }

    // Skinned BackSide body-contour flame shell (hugs exact 3D silhouette without EVER covering the fighter's face or torso!)
    this.initContourFlameShell();

    // Attach realistic spring-physics cloth (on sculpted 3D fighters, drives REAL sculpted 3D belt tails — zero fake belt!)
    this.cloth = new FighterClothSystem(this.rig, def.visual, this.isSculptModel);
    this.root.add(this.cloth.clothRoot);
  }

  private cacheFistBones() {
    for (const side of ["l", "r"] as const) {
      const kn = this.rig.bones.get(`fist_knuckle_${side}`);
      const tp = this.rig.bones.get(`fist_tip_${side}`);
      const th = this.rig.bones.get(`fist_thumb_${side}`);
      this.fistBones[side] = { knuckle: kn, tip: tp, thumb: th };
      for (const b of [kn, tp, th]) {
        if (b) {
          this.fistRestQ.set(b, b.quaternion.clone());
          this.fistRestPos.set(b, b.position.clone());
        }
      }
      // Also cache standard UE4 finger chains for non-sculpted mannequins (Takeshi / Aiko)
      const ue4List: THREE.Bone[] = [];
      for (const fName of ["index", "middle", "ring", "pinky", "thumb"]) {
        for (const seg of ["01", "02", "03"]) {
          const fb = this.rig.bones.get(`${fName}_${seg}_${side}`);
          if (fb) {
            ue4List.push(fb);
            this.fistRestQ.set(fb, fb.quaternion.clone());
          }
        }
      }
      this.ue4FingerBones[side] = ue4List;
    }
  }

  /** Preserves original sculpted UVs & PBR textures (Diffuse/Normal/Roughness) while wiring white vertexColors for blood/bruise/dirt stains */
  private initSculptStainBuffers() {
    this.meshes.forEach((mesh, mi) => {
      const geo = mesh.geometry as THREE.BufferGeometry;
      const n = geo.attributes.position.count;
      const si = geo.attributes.skinIndex;
      const sw = geo.attributes.skinWeight;
      const pos = geo.attributes.position;
      const bones = mesh.skeleton.bones;

      const base = new Float32Array(n * 3);
      base.fill(1.0); // Pure white multiplier preserves 100% of original PBR textures!
      const reg: string[] = [];
      const vy = new Float32Array(n);
      const skin: boolean[] = [];

      for (let v = 0; v < n; v++) {
        let bi = si ? si.getX(v) : 0;
        let bw = sw ? sw.getX(v) : 1;
        if (si && sw) {
          for (const k of [1, 2, 3]) {
            const w = [sw.getX, sw.getY, sw.getZ, sw.getW][k].call(sw, v);
            if (w > bw) {
              bw = w;
              bi = [si.getX, si.getY, si.getZ, si.getW][k].call(si, v);
            }
          }
        }
        const bn = bones[bi]?.name.toLowerCase() ?? "pelvis";
        const y = pos.getY(v);
        vy[v] = y;
        let region = "torso";
        if (/head|neck/.test(bn)) region = "head";
        else if (/_l$/.test(bn) && /clavicle|arm|hand|thumb|index|middle|ring|pinky/.test(bn)) region = "armL";
        else if (/_r$/.test(bn) && /clavicle|arm|hand|thumb|index|middle|ring|pinky/.test(bn)) region = "armR";
        else if (/thigh|calf|foot|ball/.test(bn)) region = "legs";
        reg.push(region);
        skin.push(SKIN_BONES.test(bn));
      }

      geo.setAttribute("color", new THREE.BufferAttribute(base.slice(), 3));
      this.base[mi] = base;
      this.col[mi] = geo.attributes.color.array as Float32Array;
      this.reg[mi] = reg;
      this.vy[mi] = vy;
      this.isSkin[mi] = skin;

      // Clone material per instance so X-Ray transparency & subtle sweat sheen don't bleed between P1 and P2
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      const cloned = mats.map((m) => {
        const c = m.clone() as THREE.MeshPhysicalMaterial;
        c.vertexColors = true;
        this.allMats.push(c);
        if (c.isMeshPhysicalMaterial) this.skinMats.push(c);
        return c;
      });
      mesh.material = Array.isArray(mesh.material) ? cloned : cloned[0];
    });
  }

  private paintAndMaterialInit() {
    const skinRGB = this.def.visual.skinRGB;
    const giColor = new THREE.Color(this.def.visual.giColor);
    const beltRGB = this.def.visual.beltRGB;
    const hairColor = new THREE.Color(this.def.visual.hairColor);

    this.meshes.forEach((mesh, mi) => {
      const geo = mesh.geometry as THREE.BufferGeometry;
      const n = geo.attributes.position.count;
      const si = geo.attributes.skinIndex;
      const sw = geo.attributes.skinWeight;
      const pos = geo.attributes.position;

      const base = new Float32Array(n * 3);
      const reg: string[] = [];
      const vy = new Float32Array(n);
      const skin: boolean[] = [];
      const matClass = new Uint8Array(n); // 0=skin, 1=gi, 2=belt, 3=hair
      const bones = mesh.skeleton.bones;

      for (let v = 0; v < n; v++) {
        let bi = si.getX(v), bw = sw.getX(v);
        for (const k of [1, 2, 3]) {
          const w = [sw.getX, sw.getY, sw.getZ, sw.getW][k].call(sw, v);
          if (w > bw) {
            bw = w;
            bi = [si.getX, si.getY, si.getZ, si.getW][k].call(si, v);
          }
        }
        const bn = bones[bi]?.name.toLowerCase() ?? "pelvis";
        const y = pos.getY(v);
        const x = pos.getX(v);
        const z = pos.getZ(v);
        vy[v] = y;

        let region = "torso";
        if (/head|neck/.test(bn)) region = "head";
        else if (/_l$/.test(bn) && /clavicle|arm|hand|thumb|index|middle|ring|pinky/.test(bn)) region = "armL";
        else if (/_r$/.test(bn) && /clavicle|arm|hand|thumb|index|middle|ring|pinky/.test(bn)) region = "armR";
        else if (/thigh|calf|foot|ball/.test(bn)) region = "legs";
        reg.push(region);

        let isSkinV = SKIN_BONES.test(bn);
        if (/calf/.test(bn) && y < 0.34) isSkinV = true;
        if (/calf/.test(bn) && y >= 0.34) isSkinV = false;
        if (/upperarm|clavicle/.test(bn)) isSkinV = false;
        // Open karate gi V-neck chest skin exposure!
        if (/spine_03|spine_02/.test(bn) && z > 0.06 && Math.abs(x) < 0.055 && y > 1.24 && y < 1.46) {
          isSkinV = true;
        }
        skin.push(isSkinV);

        let cls = isSkinV ? 0 : 1;
        let c: THREE.Color;
        if (/head/.test(bn) && y > 1.645) {
          cls = 3; // hair
          c = hairColor.clone();
        } else if (!isSkinV && /pelvis|spine_01/.test(bn) && y > 0.90 && y < 1.04) {
          cls = 2; // obi belt
          c = new THREE.Color().setRGB(beltRGB[0], beltRGB[1], beltRGB[2], THREE.SRGBColorSpace);
        } else if (isSkinV) {
          cls = 0; // natural warm martial-artist skin tone in proper linear vertex space!
          c = new THREE.Color().setRGB(skinRGB[0], skinRGB[1], skinRGB[2], THREE.SRGBColorSpace);
        } else {
          cls = 1; // heavy cotton karate gi (warm unbleached cotton, never blown-out white)
          c = giColor.clone().multiplyScalar(0.86);
        }

        matClass[v] = cls;
        base.set([c.r, c.g, c.b], v * 3);
      }

      // Repair UVs & partition triangles into 4 dedicated PBR material groups
      repairUVsAndBuildMaterialGroups(geo, matClass, reg);
      geo.setAttribute("color", new THREE.BufferAttribute(base.slice(), 3));

      this.base[mi] = base;
      this.col[mi] = geo.attributes.color.array as Float32Array;
      this.reg[mi] = reg;
      this.vy[mi] = vy;
      this.isSkin[mi] = skin;

      // 4 dedicated PBR materials with Anime Ink & Shadow Hatching (vertexColors enabled so blood/wear multiplies over PBR textures!)
      const skinMat = createSkinMaterial(skinRGB, true);
      const giMat = createGiMaterial(this.def.visual.giColor, true);
      const beltMat = createBeltMaterial(beltRGB, true);
      const hairMat = createHairMaterial(this.def.visual.hairColor);
      hairMat.vertexColors = true;

      this.skinMats.push(skinMat);
      this.giMats.push(giMat);
      this.allMats.push(skinMat, giMat, beltMat, hairMat);

      mesh.material = [skinMat, giMat, beltMat, hairMat];
    });
  }

  private initAwakenedEyes() {
    if (!this.headBone) return;
    const grp = new THREE.Group();
    grp.visible = false;
    // Place glowing crimson anime eyes cleanly across the brow/eye sockets of the head bone
    const eyeGeo = new THREE.SphereGeometry(0.013, 8, 8);
    eyeGeo.scale(1.55, 0.58, 0.7);
    const haloGeo = new THREE.SphereGeometry(0.028, 8, 8);
    haloGeo.scale(1.6, 0.75, 0.65);

    this.eyeGlowMat = new THREE.MeshBasicMaterial({
      color: 0xff2824,
      transparent: true,
      opacity: 0,
      depthTest: true,
    });
    this.eyeHaloMat = new THREE.MeshBasicMaterial({
      color: 0xff0812,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

    const eyeY = this.isSculptModel ? 0.082 : 0.068;
    const eyeZ = this.isSculptModel ? 0.106 : 0.098;
    const eyeSpread = 0.033;
    for (const sx of [-1, 1]) {
      const e = new THREE.Mesh(eyeGeo, this.eyeGlowMat);
      e.position.set(sx * eyeSpread, eyeY, eyeZ);
      e.renderOrder = 24;
      const h = new THREE.Mesh(haloGeo, this.eyeHaloMat);
      h.position.set(sx * eyeSpread, eyeY, eyeZ + 0.004);
      h.renderOrder = 25;
      grp.add(e, h);
    }
    this.headBone.add(grp);
    this.eyeGlowGroup = grp;
  }

  /**
   * True Skinned Body-Contour Flame Shell:
   * Binds directly to the live fighter skeleton, extrudes outward & upward with curling fire turbulence,
   * and biases depth slightly away from the camera (-viewDir * 0.065) so hardware depthTest=true
   * mathematically rejects 100% of pixels over the fighter's face, chest, arms, and gi — flames
   * blaze strictly around the outer 3D body contour matching the anime fire-contour references!
   */
  private initContourFlameShell() {
    if (this.meshes.length === 0) return;
    this.contourFireMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uLevel: { value: 0 },
      },
      vertexShader: `
        #include <common>
        #include <skinning_pars_vertex>
        uniform float uTime;
        uniform float uLevel;
        varying vec3 vWorldPos;
        varying float vFlameAmp;
        varying float vHeightNorm;
        varying float vExtrudeNorm;

        float hash31(vec3 p) {
          p = fract(p * 0.1031);
          p += dot(p, p.yzx + 33.33);
          return fract((p.x + p.y) * p.z);
        }
        float vnoise(vec3 x) {
          vec3 i = floor(x);
          vec3 f = fract(x);
          f = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(mix(hash31(i + vec3(0,0,0)), hash31(i + vec3(1,0,0)), f.x),
                mix(hash31(i + vec3(0,1,0)), hash31(i + vec3(1,1,0)), f.x), f.y),
            mix(mix(hash31(i + vec3(0,0,1)), hash31(i + vec3(1,0,1)), f.x),
                mix(hash31(i + vec3(0,1,1)), hash31(i + vec3(1,1,1)), f.x), f.y),
            f.z
          );
        }

        void main() {
          #include <beginnormal_vertex>
          #include <skinbase_vertex>
          #include <skinnormal_vertex>
          #include <begin_vertex>
          #include <skinning_vertex>

          vec3 nObj = normalize(objectNormal + vec3(0.0001));
          vec4 wPos0 = modelMatrix * vec4(transformed, 1.0);
          vec3 wNorm = normalize(mat3(modelMatrix) * nObj);

          // Silky incandescent white-cyan spirit energy hugging hands, forearms & shoulders and sweeping upward/back!
          vec3 sampleP = wPos0.xyz * 3.8 - vec3(0.0, uTime * 3.8, 0.0);
          float n1 = vnoise(sampleP);
          float n2 = vnoise(sampleP * 2.4 + vec3(2.3, -uTime * 2.9, 1.4));
          float flame = n1 * 0.60 + n2 * 0.40;

          float hNorm = clamp(wPos0.y / 1.75, 0.0, 1.0);
          vec3 toCam = normalize(cameraPosition - wPos0.xyz);
          vec3 silDir = wNorm - toCam * dot(wNorm, toCam);
          float silLen = length(silDir);
          vec3 outDir = silLen > 0.08 ? (silDir / silLen) : wNorm;

          // Smooth tapering silhouette flame flowing upward & trailing diagonally like wind-blown Murim Qi!
          float extrude = (0.012 + flame * 0.036) * uLevel;
          float upLick = max(0.0, flame - 0.28) * (0.08 + hNorm * 0.14) * uLevel;

          vec4 wPos = wPos0;
          wPos.xyz += outDir * extrude;
          wPos.y += upLick;
          wPos.xyz -= toCam * 0.095;

          vWorldPos = wPos.xyz;
          vFlameAmp = flame;
          vHeightNorm = hNorm;
          vExtrudeNorm = clamp(flame, 0.0, 1.0);
          gl_Position = projectionMatrix * viewMatrix * wPos;
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform float uLevel;
        varying vec3 vWorldPos;
        varying float vFlameAmp;
        varying float vHeightNorm;
        varying float vExtrudeNorm;

        float h21(vec2 p) {
          p = fract(p * vec2(123.34, 456.21));
          p += dot(p, p + 45.32);
          return fract(p.x * p.y);
        }
        float n2(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(h21(i), h21(i + vec2(1.0, 0.0)), f.x),
            mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), f.x),
            f.y
          );
        }
        float fbm(vec2 p) {
          float v = 0.0;
          float a = 0.55;
          mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
          for (int i = 0; i < 4; i++) {
            v += a * n2(p);
            p = rot * p * 2.08;
            a *= 0.5;
          }
          return v;
        }

        void main() {
          if (uLevel <= 0.01) discard;
          // Sharp organic licking fire tongues rising along the silhouette contour
          vec2 flow = vec2(vWorldPos.x * 5.2 + vWorldPos.z * 3.8, vWorldPos.y * 3.9 - uTime * 4.4);
          float warp = fbm(flow * 1.2 + vec2(0.0, -uTime * 1.8));
          float flames = fbm(flow * 1.85 + vec2((warp - 0.5) * 2.1, -uTime * 2.2));

          float shape = flames * 0.72 + vFlameAmp * 0.42;
          // Crisp luminous white-core + electric cyan outer rim matching Murim/Northern Blade reference!
          float alpha = smoothstep(0.42, 0.56, shape) * uLevel * 0.92;
          if (alpha < 0.05) discard;

          vec3 electricCyan = vec3(0.14, 0.86, 1.00);
          vec3 iceAqua      = vec3(0.55, 0.96, 1.00);
          vec3 pureWhite    = vec3(0.98, 1.00, 1.00);

          float core = smoothstep(0.46, 0.84, shape);
          vec3 col = mix(electricCyan, iceAqua, smoothstep(0.08, 0.50, core));
          col = mix(col, pureWhite, smoothstep(0.48, 0.88, core));

          gl_FragColor = vec4(col, alpha);
        }
      `,
      side: THREE.DoubleSide,
      transparent: true,
      depthTest: true,
      depthWrite: false,
      blending: THREE.NormalBlending,
    });

    for (const mesh of this.meshes) {
      const cm = new THREE.SkinnedMesh(mesh.geometry, this.contourFireMat);
      cm.bind(mesh.skeleton, mesh.bindMatrix);
      cm.visible = false;
      cm.frustumCulled = false;
      cm.castShadow = false;
      cm.receiveShadow = false;
      cm.renderOrder = 14;
      (mesh.parent ?? this.model).add(cm);
      this.contourFireMeshes.push(cm);
    }
  }

  private applyMaterialShading(time = 0) {
    const kXray = this.xrayFade;
    const kAwake = this.awakenLevel;
    const xrayTint = new THREE.Color(0x28384c);
    // Dramatic high-contrast shadowed shading matching the user's fire-contour anime references (solid & crisp, never invisible!)
    const somberTint = new THREE.Color(0x1f0e10);
    const moltenRim = new THREE.Color(0x7c1606);
    const pulse = 0.88 + 0.12 * Math.sin(time * 9.5);

    for (const m of this.allMats) {
      if (!m) continue;
      const mat = m as THREE.MeshStandardMaterial;
      if (mat.color) {
        if (!this.origMatColors.has(m)) {
          this.origMatColors.set(m, mat.color.clone());
        }
        const orig = this.origMatColors.get(m)!;
        mat.color.copy(orig);
        if (kAwake > 0.005) {
          mat.color.lerp(somberTint, kAwake * 0.56);
        }
        if (kXray > 0.005) {
          mat.color.lerp(xrayTint, kXray * 0.72);
        }
      }
      if ("emissive" in mat && mat.emissive) {
        if (!this.origEmissiveColors.has(m)) {
          this.origEmissiveColors.set(m, mat.emissive.clone());
          this.origEmissiveIntensity.set(m, mat.emissiveIntensity ?? 0);
        }
        const origEm = this.origEmissiveColors.get(m)!;
        const origInt = this.origEmissiveIntensity.get(m) ?? 0;
        if (kAwake > 0.005) {
          mat.emissive.copy(origEm).lerp(moltenRim, kAwake);
          mat.emissiveIntensity = origInt + kAwake * 0.22 * pulse;
        } else {
          mat.emissive.copy(origEm);
          mat.emissiveIntensity = origInt;
        }
      }
      // Keep depthWrite ON so limbs NEVER bleed messily over each other while bones & contour fire draw crisply!
      if (mat.transparent) {
        mat.transparent = false;
        mat.opacity = 1;
        mat.depthWrite = true;
        mat.needsUpdate = true;
      }
    }

    if (this.contourFireMat) {
      this.contourFireMat.uniforms.uTime.value = time;
      this.contourFireMat.uniforms.uLevel.value = kAwake;
      const showContour = kAwake > 0.02;
      for (const cm of this.contourFireMeshes) {
        cm.visible = showContour;
      }
    }

    if (this.eyeGlowGroup && this.eyeGlowMat && this.eyeHaloMat) {
      const showEyes = kAwake > 0.06 && !this.decapitated;
      this.eyeGlowGroup.visible = showEyes;
      if (showEyes) {
        this.eyeGlowMat.opacity = THREE.MathUtils.clamp(kAwake * 1.15, 0, 1);
        this.eyeHaloMat.opacity = THREE.MathUtils.clamp(kAwake * 0.72 * pulse, 0, 0.85);
      }
    }
  }

  /** Crisp radiographic dark-slate dimming during 3D X-Ray so internal luminous bones & fractures pop with zero muddy depth-sorting overlap */
  setXRayFade(v: number) {
    this.xrayFade = THREE.MathUtils.clamp(v, 0, 1);
    this.applyMaterialShading(0);
    this.cloth.setXRayFade(this.xrayFade * 0.35);
  }

  /** Dramatic somber anime shading + skinned body-contour fire + glowing red eyes while Awakened */
  setAwakenedShading(level: number, time = 0) {
    const next = THREE.MathUtils.clamp(level, 0, 1);
    if (Math.abs(next - this.awakenLevel) < 0.002 && next <= 0.002) return;
    this.awakenLevel = next;
    this.applyMaterialShading(time);
  }

  /** Hide head bone cleanly during cinematic decapitation finisher (restored on next round) */
  setDecapitated(v: boolean) {
    this.decapitated = v;
    if (this.headBone) {
      const s = v ? 0.0001 : 1;
      this.headBone.scale.set(s, s, s);
    }
  }

  mouthPos(faceSign: number): THREE.Vector3 {
    const h = this.P["head"];
    if (!h) return new THREE.Vector3(this.root.position.x + faceSign * 0.12, 1.58, 0);
    return new THREE.Vector3(h.x + faceSign * 0.115, h.y + 0.042, h.z);
  }

  private hash(v: number, s: number) {
    const x = Math.sin(v * 12.9898 + s * 78.233) * 43758.5453;
    return x - Math.floor(x);
  }

  /** Smooth, localized spatial arterial blood splatters & subtle bruising (zero jagged per-vertex hash streaks!) */
  stain(region: string, amount: number, kind: "blood" | "bruise") {
    const seed = this.wear.blood * 17.3 + region.length * 3.7;
    // Choose 2 compact anatomical splatter centers inside the struck region (smooth 3D radial falloff, never muddy full-mesh smears!)
    const baseCenters: Record<string, [number, number, number]> = {
      head: [0.02, 1.61, 0.085],
      torso: [0.03, 1.18, 0.115],
      armL: [0.46, 1.19, 0.055],
      armR: [-0.46, 1.19, 0.055],
      legs: [0.11, 0.56, 0.055],
    };
    const c0 = baseCenters[region] ?? baseCenters.torso;
    const jx1 = Math.sin(seed * 2.7) * 0.055;
    const jy1 = Math.cos(seed * 3.1) * 0.055;
    const jx2 = Math.cos(seed * 4.3) * 0.075;
    const jy2 = Math.sin(seed * 2.3) * 0.070;
    const cx1 = c0[0] + jx1, cy1 = c0[1] + jy1, cz1 = c0[2];
    const cx2 = c0[0] + jx2, cy2 = c0[1] + jy2 - 0.04, cz2 = c0[2];

    // On sculpted PBR models, build rich progressive arterial kimono splatters without washing out face/skin!
    const rad1 = this.isSculptModel ? (region === "head" ? 0.085 : 0.145) : 0.155;
    const rad2 = rad1 * 0.78;
    const maxAlpha = this.isSculptModel
      ? (kind === "blood" ? 0.78 : 0.36)
      : (kind === "blood" ? 0.86 : 0.56);
    const target = kind === "blood"
      ? (this.isSculptModel ? [0.36, 0.018, 0.024] : [0.22, 0.010, 0.016])
      : (this.isSculptModel ? [0.56, 0.36, 0.42] : [0.34, 0.18, 0.26]);

    this.meshes.forEach((mesh, mi) => {
      const reg = this.reg[mi], c = this.col[mi];
      const posAttr = mesh.geometry.attributes.position as THREE.BufferAttribute | undefined;
      if (!posAttr) return;
      for (let v = 0; v < reg.length; v++) {
        if (reg[v] !== region) continue;
        const px = posAttr.getX(v), py = posAttr.getY(v), pz = posAttr.getZ(v);
        const d1sq = (px - cx1) ** 2 + (py - cy1) ** 2 + (pz - cz1) ** 2;
        const d2sq = (px - cx2) ** 2 + (py - cy2) ** 2 + (pz - cz2) ** 2;
        const g1 = Math.exp(-d1sq / (rad1 * rad1));
        const g2 = Math.exp(-d2sq / (rad2 * rad2)) * 0.75;
        const g = Math.max(g1, g2);
        if (g < 0.06) continue;

        // Smooth continuous spatial texture modulation (adjacent vertices blend seamlessly — ZERO triangular flicker!)
        const wave = 0.68 + 0.32 * Math.sin(px * 26 + py * 19 + seed) * Math.cos(pz * 24 - py * 21);
        const a = Math.min(maxAlpha, amount * (this.isSculptModel ? 0.78 : 1.05) * g * wave);
        if (a < 0.015) continue;
        for (let k = 0; k < 3; k++) c[v * 3 + k] += (target[k] - c[v * 3 + k]) * a;
      }
      (mesh.geometry.attributes.color as THREE.BufferAttribute).needsUpdate = true;
    });
    if (kind === "blood") this.wear.blood += amount;
  }

  /** Progressive dust on gi + soft glistening skin sweat sheen buildup (pele pouco úmida, suor bem suave!) */
  addWear(dirt: number, sweat: number) {
    this.wear.dirt = Math.min(1, this.wear.dirt + dirt);
    this.wear.sweat = Math.min(1, this.wear.sweat + sweat);
    this.meshes.forEach((_, mi) => {
      const c = this.col[mi], b = this.base[mi], vy = this.vy[mi], sk = this.isSkin[mi], reg = this.reg[mi];
      for (let v = 0; v < vy.length; v++) {
        if (sk[v]) continue;
        const low = THREE.MathUtils.clamp(1.2 - vy[v], 0, 1);
        const d = this.wear.dirt * (0.14 + low * 0.48) * (0.6 + this.hash(v, 9) * 0.8);
        const sw = reg[v] === "torso" ? this.wear.sweat * 0.20 * this.hash(v, 5) : 0;
        const dust = [0.62, 0.56, 0.48];
        for (let k = 0; k < 3; k++) {
          const blood = b[v * 3 + k] - c[v * 3 + k] > 0.25;
          if (blood) continue;
          const t = Math.min(0.65, d) * 0.02;
          c[v * 3 + k] += (dust[k] - c[v * 3 + k]) * t;
          c[v * 3 + k] -= sw * 0.008;
        }
      }
      (this.meshes[mi].geometry.attributes.color as THREE.BufferAttribute).needsUpdate = true;
    });
    // Enhance subtle moist skin sweat sheen smoothly while keeping rough heavy cotton kimono matte
    const sw = this.wear.sweat;
    for (const sm of this.skinMats) {
      if (this.isSculptModel) {
        sm.clearcoat = 0.05 + sw * 0.11;
        sm.clearcoatRoughness = 0.50 - sw * 0.08;
        sm.roughness = 0.91 - sw * 0.05;
      } else {
        sm.clearcoat = 0.24 + sw * 0.18;
        sm.clearcoatRoughness = 0.34 - sw * 0.08;
        sm.roughness = 0.60 - sw * 0.10;
      }
    }
    for (const gm of this.giMats) {
      gm.roughness = 0.91 - sw * 0.06;
    }
    this.cloth.setSweat(sw);
  }

  resetPaint() {
    this.wear = { dirt: 0, blood: 0, sweat: 0.18 };
    this.setDecapitated(false);
    this.setXRayFade(0);
    this.meshes.forEach((_, mi) => {
      this.col[mi].set(this.base[mi]);
      (this.meshes[mi].geometry.attributes.color as THREE.BufferAttribute).needsUpdate = true;
    });
    for (const sm of this.skinMats) {
      if (this.isSculptModel) {
        sm.clearcoat = 0.05;
        sm.clearcoatRoughness = 0.50;
        sm.roughness = 0.91;
      } else {
        sm.clearcoat = 0.24;
        sm.clearcoatRoughness = 0.34;
        sm.roughness = 0.60;
      }
    }
    this.cloth.setSweat(0.18);
    this.cloth.reset();
  }

  play(name: string, o: { fade?: number; loop?: boolean; rate?: number; start?: number; restart?: boolean } = {}) {
    const a = this.actions.get(name);
    if (!a) return null;
    const fade = o.fade ?? 0.12;
    if (this.cur === a && !o.restart) {
      a.timeScale = o.rate ?? 1;
      a.enabled = true;
      return a;
    }
    // Instant/scrubbed clips (fade <= 0.001) or restarting the same clip: clear ALL lingering crossfade weights
    // so manually scrubbed moves like 540_KICK or rapid combos NEVER get stuck at weight 0!
    if (fade <= 0.001 || !this.cur || this.cur === a) {
      this.mixer.stopAllAction();
      a.reset();
      a.setLoop(o.loop ? THREE.LoopRepeat : THREE.LoopOnce, Infinity);
      a.clampWhenFinished = true;
      a.timeScale = o.rate ?? 1;
      a.time = o.start ?? 0;
      a.enabled = true;
      a.setEffectiveWeight(1);
      a.play();
      this.cur = a;
      this.curName = name;
      return a;
    }
    // Stop any older 3rd/4th lingering actions so rapid combo punches NEVER lose weight against stale clips!
    const prev = this.cur;
    for (const other of this.actions.values()) {
      if (other !== a && other !== prev && other.isRunning()) {
        other.stop();
      }
    }
    a.reset();
    a.setLoop(o.loop ? THREE.LoopRepeat : THREE.LoopOnce, Infinity);
    a.clampWhenFinished = true;
    a.timeScale = o.rate ?? 1;
    a.time = o.start ?? 0;
    a.enabled = true;
    a.setEffectiveWeight(1);
    a.play();
    prev.crossFadeTo(a, fade, false);
    this.cur = a;
    this.curName = name;
    return a;
  }

  applyStancePose(_time: number, _isIdle: boolean) {
    // Distinct stances are baked into IDLE_KYOKUSHIN / IDLE_ICHIGEKI / IDLE_IRONWALL / IDLE_AGILE
  }

  /**
   * Drives closed, animated Kyokushin Seiken fists, organic living finger micro-flex,
   * punch clenching, deep Ibuki ribcage/shoulder breathing, and smooth forearm/wrist guard motion.
   * Returns active mouth-vapor exhalation strength (0..1) so View can emit synced breath vapor!
   */
  updateLivingHands(dt: number, time: number, opts: LivingHandOptions): number {
    const ph = opts.phaseOffset ?? 0;
    const isPunch = opts.state === "attack" && (opts.moveKind === "punch" || opts.moveKind === "elbow");
    const isAttack = opts.state === "attack";
    const isGuard = opts.state === "guard";
    const isHurt = opts.state === "hitstun" || opts.state === "knockdown" || opts.state === "dead";
    const isCalm = opts.state === "idle" || opts.state === "walk" || opts.state === "guard";

    // Deep martial-arts Ibuki breathing cycle (chest expansion, shoulder lift & exhaled breath vapor)
    const breath = computeBreathCycle(time, ph, 3.6);
    const canBreatheDeep = (isCalm || Boolean(opts.cutsceneId)) && !isHurt && !isAttack;

    // Keep fists firmly sealed in combat/guard/idle (subtle breathing tension only — zero open hollow hands!)
    const flexL = Math.sin(time * 2.35 + ph) * 0.018 + Math.sin(time * 5.1 + ph * 1.4) * 0.008;
    const flexR = Math.sin(time * 2.35 + ph + 1.35) * 0.018 + Math.sin(time * 4.8 + ph * 0.9) * 0.008;

    let targetL = 0.96 + flexL;
    let targetR = 0.97 + flexR;

    if (opts.cutsceneId) {
      // Calm walk-in pre-fight entrance: relaxed natural closed hands transitioning cleanly into combat Seiken fists
      const u = opts.cutsceneU ?? 0;
      const readyK = THREE.MathUtils.smoothstep(u, 0.58, 0.78);
      targetL = THREE.MathUtils.lerp(0.76, 0.96, readyK) + flexL * 0.5;
      targetR = THREE.MathUtils.lerp(0.76, 0.97, readyK) + flexR * 0.5;
    } else if (isPunch) {
      // Lock into a rock-solid, completely sealed Kyokushin Seiken fist on punch impact
      targetL = 1.02;
      targetR = 1.02;
    } else if (isAttack) {
      // Keep fists tightly sealed during kicks, knees & spinning strikes
      targetL = 1.0;
      targetR = 1.0;
    } else if (isGuard) {
      targetL = 0.98 + flexL * 0.4;
      targetR = 0.98 + flexR * 0.4;
    } else if (isHurt) {
      // Keep hands firmly closed even during hitstun recoil (never splayed open!)
      targetL = opts.state === "hitstun" ? 0.92 : 0.86;
      targetR = opts.state === "hitstun" ? 0.92 : 0.86;
    }

    const rate = isPunch ? 18 : 11;
    const stepDt = Math.max(0.001, dt);
    this.fistCurlL = THREE.MathUtils.damp(this.fistCurlL, THREE.MathUtils.clamp(targetL, 0.12, 1.04), rate, stepDt);
    this.fistCurlR = THREE.MathUtils.damp(this.fistCurlR, THREE.MathUtils.clamp(targetR, 0.12, 1.04), rate, stepDt);

    // Helper: 100% idempotent procedural bone overlay!
    // If AnimationMixer did NOT overwrite this bone since last frame (e.g. untracked hand/clavicle/finger bones or hitstop),
    // cleanly strip the previous frame's delta BEFORE applying the new bounded delta -> ZERO cumulative spinning EVER!
    const applyIdempotentOverlay = (b: THREE.Bone | undefined, rx: number, ry: number, rz: number) => {
      if (!b) return;
      let st = this.boneOverlayState.get(b);
      if (st) {
        // Check if mixer left bone untouched at our previous output quaternion
        if (Math.abs(b.quaternion.dot(st.lastOut)) > 0.99995) {
          this._qInvTmp.copy(st.lastDelta).invert();
          b.quaternion.multiply(this._qInvTmp).normalize();
        }
      } else {
        st = { lastOut: new THREE.Quaternion(), lastDelta: new THREE.Quaternion() };
        this.boneOverlayState.set(b, st);
      }
      if (rx === 0 && ry === 0 && rz === 0) {
        st.lastDelta.identity();
        st.lastOut.copy(b.quaternion);
        return;
      }
      this._eHandTmp.set(rx, ry, rz, "XYZ");
      this._qHandTmp.setFromEuler(this._eHandTmp);
      b.quaternion.multiply(this._qHandTmp).normalize();
      st.lastDelta.copy(this._qHandTmp);
      st.lastOut.copy(b.quaternion);
    };

    const addBone = (name: string, rx: number, ry: number, rz: number) => {
      applyIdempotentOverlay(this.rig.bones.get(name), rx, ry, rz);
    };

    // 1. Apply exact sealed Kyokushin Seiken fist curl (local +Z = palmIn, +X = knuckleAxis)
    //    Folds MCP ~92° + PIP ~98°, tucks fingertips snugly flush against the inner palm, compacts finger spread,
    //    and locks thumb tightly across the curled index & middle phalanges -> ZERO open gaps, ZERO distortion!
    const applySculptFist = (side: "l" | "r", curl: number, microPhase: number) => {
      const fb = this.fistBones[side];
      const s = side === "l" ? 1 : -1;
      const c = THREE.MathUtils.clamp(curl, 0, 1.04);
      const ripple = Math.sin(time * 3.1 + microPhase) * 0.014 * Math.max(0, 1 - c);
      if (fb.knuckle) {
        const rest = this.fistRestQ.get(fb.knuckle);
        const rPos = this.fistRestPos.get(fb.knuckle);
        if (rest) {
          this._eHandTmp.set(c * 1.58 + ripple, 0, s * c * 0.03, "XYZ");
          this._qHandTmp.setFromEuler(this._eHandTmp);
          fb.knuckle.quaternion.copy(rest).multiply(this._qHandTmp).normalize();
          // Pull splayed fingers snugly together laterally into a solid Seiken fist block
          fb.knuckle.scale.set(1 - c * 0.22, 1 - c * 0.06, 1 - c * 0.08);
        }
        if (rPos) {
          fb.knuckle.position.set(rPos.x, rPos.y - c * 0.004, rPos.z + c * 0.005);
        }
      }
      if (fb.tip) {
        const rest = this.fistRestQ.get(fb.tip);
        const rPos = this.fistRestPos.get(fb.tip);
        if (rest) {
          this._eHandTmp.set(c * 1.72 + ripple * 0.85, 0, 0, "XYZ");
          this._qHandTmp.setFromEuler(this._eHandTmp);
          fb.tip.quaternion.copy(rest).multiply(this._qHandTmp).normalize();
          fb.tip.scale.set(1 - c * 0.14, 1 - c * 0.10, 1 - c * 0.06);
        }
        if (rPos) {
          // Tuck distal phalanges directly flush into the hollow of the palm -> ZERO open C-tunnel gap!
          fb.tip.position.set(rPos.x, rPos.y - c * 0.008, rPos.z + c * 0.013);
        }
      }
      if (fb.thumb) {
        const rest = this.fistRestQ.get(fb.thumb);
        const rPos = this.fistRestPos.get(fb.thumb);
        if (rest) {
          // Wrap thumb firmly across the folded index & middle fingers (authentic Kyokushin Seiken lock!)
          this._eHandTmp.set(c * 1.26, s * c * 0.24, -s * c * 0.18, "XYZ");
          this._qHandTmp.setFromEuler(this._eHandTmp);
          fb.thumb.quaternion.copy(rest).multiply(this._qHandTmp).normalize();
        }
        if (rPos) {
          fb.thumb.position.set(rPos.x, rPos.y, rPos.z + c * 0.008);
        }
      }
      // Real UE4 66-bone finger rigs (rigged Sosai, Takeshi, Aiko):
      // Measured exact axes on rigged Sosai (index/middle/ring/pinky +Y=finger, +Z=palm -> +X curls CLEANLY INTO PALM!)
      // On UE4 mannequins (Takeshi/Aiko), local Z curls into palm; differentiate cleanly by texturedSculpt!
      const ue4 = this.ue4FingerBones[side];
      if (!fb.knuckle && ue4.length > 0) {
        const useXAxis = this.isSculptModel;
        for (const bone of ue4) {
          if (/leaf/i.test(bone.name)) continue;
          const rest = this.fistRestQ.get(bone);
          if (!rest) continue;
          const bn = bone.name.toLowerCase();
          const isThumb = bn.includes("thumb");
          const is01 = bn.includes("_01_");
          const is02 = bn.includes("_02_");
          if (useXAxis) {
            if (isThumb) {
              // Tuck thumb cleanly across curled index & middle middle-phalanges (Seiken lock!)
              const rx = is01 ? -c * 0.42 : is02 ? c * 0.52 : c * 0.65;
              const ry = is01 ? s * c * 0.48 : 0;
              const rz = is01 ? -s * c * 0.58 : -s * c * 0.25;
              this._eHandTmp.set(rx, ry, rz, "XYZ");
            } else {
              // +X curls +Y straight into +Z (palm) on BOTH L and R hands!
              const curlX = is01 ? c * 1.38 : is02 ? c * 1.48 : c * 0.98;
              this._eHandTmp.set(curlX, 0, 0, "XYZ");
            }
          } else {
            const bend = isThumb ? c * 0.55 : c * 0.95;
            this._eHandTmp.set(0, isThumb ? -s * bend * 0.35 : 0, bend, "XYZ");
          }
          this._qHandTmp.setFromEuler(this._eHandTmp);
          bone.quaternion.copy(rest).multiply(this._qHandTmp).normalize();
        }
      }
    };

    applySculptFist("l", this.fistCurlL, ph);
    applySculptFist("r", this.fistCurlR, ph + 1.6);

    // 1b. Idempotent ribcage volumetric expansion on spine_02 / spine_03 (safe even when paused/hitstopped)
    const sp2 = this.rig.bones.get("spine_02");
    const sp3 = this.rig.bones.get("spine_03");
    if (sp2 && sp3) {
      const exp = canBreatheDeep ? breath.chestExpand : 0;
      const sx = 1 + exp * 0.026;
      const sy = 1 + exp * 0.012;
      const sz = 1 + exp * 0.032;
      sp2.scale.set(sx, sy, sz);
      sp3.scale.set(1 + exp * 0.018, 1 + exp * 0.010, 1 + exp * 0.024);
    }

    // 2. Natural deep breathing chest/shoulder poise + calm bounded forearm & wrist guard rhythm (ZERO spinning!)
    if (!opts.applyArmSway || isHurt) {
      // Cleanly clear any previous idle overlay on untracked hand/clavicle bones when entering hurt/paused states
      addBone("clavicle_l", 0, 0, 0);
      addBone("clavicle_r", 0, 0, 0);
      addBone("hand_l", 0, 0, 0);
      addBone("hand_r", 0, 0, 0);
      return canBreatheDeep ? breath.exhale : 0;
    }

    if (canBreatheDeep) {
      const bAmp = opts.cutsceneId ? 0.65 : isGuard ? 0.55 : 1.0;
      addBone("spine_02", 0, 0, -breath.chestLift * 0.042 * bAmp);
      addBone("spine_03", 0, 0, -breath.chestLift * 0.036 * bAmp);
      addBone("clavicle_l", 0, 0, -breath.shoulderRise * 0.048 * bAmp);
      addBone("clavicle_r", 0, 0, breath.shoulderRise * 0.048 * bAmp);
      addBone("neck_01", 0, 0, breath.chestLift * 0.032 * bAmp);
      addBone("head", 0, 0, breath.chestLift * 0.024 * bAmp);
    } else {
      addBone("clavicle_l", 0, 0, 0);
      addBone("clavicle_r", 0, 0, 0);
    }

    if (isCalm && !opts.cutsceneId) {
      const wL1 = Math.sin(time * 2.05 + ph);
      const wL2 = Math.cos(time * 3.15 + ph * 0.7);
      const wR1 = Math.sin(time * 1.88 + ph + 1.45);
      const wR2 = Math.cos(time * 2.95 + ph * 1.1 + 0.8);
      const amp = isGuard ? 0.12 : 1.0;

      // Subtle shoulder/upperarm poise synced with breath
      addBone("upperarm_l", (wL1 * 0.035 + breath.chestLift * 0.028) * amp, wL2 * 0.020 * amp, -wL1 * 0.025 * amp);
      addBone("upperarm_r", (wR1 * 0.032 + breath.chestLift * 0.026) * amp, -wR2 * 0.020 * amp, wR1 * 0.024 * amp);

      // Smooth forearm forward/back + lift rhythm (karate guard breathing!)
      addBone("lowerarm_l", (wL2 * 0.048 + breath.chestLift * 0.024) * amp, 0.04 + wL1 * 0.075 * amp, wL1 * 0.028 * amp);
      addBone("lowerarm_r", (wR2 * 0.044 + breath.chestLift * 0.022) * amp, -0.04 - wR1 * 0.072 * amp, -wR1 * 0.028 * amp);

      // Gentle, anatomically bounded wrist micro-poise (NEVER twists or spins!)
      addBone("hand_l", wL1 * 0.028 * amp, wL2 * 0.024 * amp, wL2 * 0.020 * amp);
      addBone("hand_r", wR1 * 0.028 * amp, -wR2 * 0.024 * amp, -wR2 * 0.020 * amp);
    } else if (isPunch) {
      addBone("hand_l", 0.03, 0.0, 0.05);
      addBone("hand_r", 0.03, 0.0, -0.05);
    } else {
      addBone("hand_l", 0, 0, 0);
      addBone("hand_r", 0, 0, 0);
    }

    return canBreatheDeep ? breath.exhale : 0;
  }

  /** Dramatic slow-motion head whip-spin override used during Beat 3 of the cinematic KO head-kick finisher */
  applyHeadWhipSpin(yawRad: number, pitchRad: number, rollRad: number) {
    const neck = this.rig.bones.get("neck_01");
    const head = this.rig.bones.get("head");
    if (neck) {
      this._eHandTmp.set(pitchRad * 0.35, yawRad * 0.42, rollRad * 0.35, "YXZ");
      this._qHandTmp.setFromEuler(this._eHandTmp);
      neck.quaternion.multiply(this._qHandTmp).normalize();
    }
    if (head) {
      this._eHandTmp.set(pitchRad * 0.65, yawRad * 0.58, rollRad * 0.65, "YXZ");
      this._qHandTmp.setFromEuler(this._eHandTmp);
      head.quaternion.multiply(this._qHandTmp).normalize();
    }
  }

  updateBones() {
    this.root.updateMatrixWorld(true);
    for (const k of NEEDED) {
      const b = this.rig.bones.get(k);
      if (b) b.getWorldPosition(this.P[k]);
    }
  }

  /** Updates spring-physics obi belt tails, kimono skirt flaps, sleeves & hair/headband */
  updateCloth(dt: number, time: number, windStrength = 1.0, turbulence = 0) {
    this.cloth.update(this.root, this.P, dt, time, windStrength, turbulence);
  }
}
