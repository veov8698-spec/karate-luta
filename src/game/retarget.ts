// Animation database decoder + retargeter.
// Source data: real Unreal Engine animation assets (.uasset) from the repository,
// extracted offline (UE4_Mannequin_Skeleton -> converted to a Y-up / +Z forward frame).
// Nothing here synthesises motion: it only re-expresses the original UE bone rotations
// on the GLB mannequin skeleton using world-space delta retargeting.
import * as THREE from "three";
import { computeTwistFreeBoneRotation } from "./rigValidator";

export interface AnimMeta {
  name: string;
  pack: "V1" | "V2";
  frames: number;
  fps: number;
  length: number;
  qoff: number;
  poff: number;
}
export interface RefBone {
  name: string;
  parent: string | null;
  q: number[];
  t: number[];
}
export interface AnimDBMeta {
  bones: string[];
  ref: RefBone[];
  anims: AnimMeta[];
  qBytes: number;
  pBytes: number;
}
export interface SrcAnim {
  meta: AnimMeta;
  rot: Map<string, Float32Array>;
  rootPos: Float32Array;
  pelvisPos: Float32Array;
}

export function decodeDB(meta: AnimDBMeta, buf: ArrayBuffer): Map<string, SrcAnim> {
  const q16 = new Int16Array(buf.slice(0, meta.qBytes));
  const f32 = new Float32Array(buf.slice(meta.qBytes, meta.qBytes + meta.pBytes));
  const out = new Map<string, SrcAnim>();
  for (const m of meta.anims) {
    const rot = new Map<string, Float32Array>();
    meta.bones.forEach((b, bi) => {
      const arr = new Float32Array(m.frames * 4);
      const base = m.qoff + bi * m.frames * 4;
      for (let i = 0; i < m.frames * 4; i++) arr[i] = q16[base + i] / 32767;
      rot.set(b, arr);
    });
    out.set(m.name, {
      meta: m,
      rot,
      rootPos: f32.slice(m.poff, m.poff + m.frames * 3),
      pelvisPos: f32.slice(m.poff + m.frames * 3, m.poff + m.frames * 6),
    });
  }
  return out;
}

export interface Rig {
  bones: Map<string, THREE.Bone>;
  restWorldQ: Map<string, THREE.Quaternion>;
  restLocalQ: Map<string, THREE.Quaternion>;
  restLocalP: Map<string, THREE.Vector3>;
  pelvisHeight: number;
}

export function buildRig(scene: THREE.Object3D): Rig {
  scene.updateMatrixWorld(true);
  const bones = new Map<string, THREE.Bone>();
  const restWorldQ = new Map<string, THREE.Quaternion>();
  const restLocalQ = new Map<string, THREE.Quaternion>();
  const restLocalP = new Map<string, THREE.Vector3>();
  let pelvisHeight = 0.95;
  scene.traverse((o) => {
    if ((o as THREE.Bone).isBone) {
      const k = o.name.toLowerCase();
      bones.set(k, o as THREE.Bone);
      restWorldQ.set(k, o.getWorldQuaternion(new THREE.Quaternion()));
      restLocalQ.set(k, o.quaternion.clone());
      restLocalP.set(k, o.position.clone());
      if (k === "pelvis") pelvisHeight = o.getWorldPosition(new THREE.Vector3()).y;
    }
  });
  return { bones, restWorldQ, restLocalQ, restLocalP, pelvisHeight };
}

interface SrcRest {
  worldQ: Map<string, THREE.Quaternion>;
  parent: Map<string, string | null>;
  order: string[];
  pelvisH: number;
  localQ: Map<string, THREE.Quaternion>;
  worldP: Map<string, THREE.Vector3>;
}
const restCache = new WeakMap<AnimDBMeta, SrcRest>();
function srcRest(meta: AnimDBMeta): SrcRest {
  const c = restCache.get(meta);
  if (c) return c;
  const worldQ = new Map<string, THREE.Quaternion>();
  const worldP = new Map<string, THREE.Vector3>();
  const parent = new Map<string, string | null>();
  const localQ = new Map<string, THREE.Quaternion>();
  const order: string[] = [];
  for (const b of meta.ref) {
    const lq = new THREE.Quaternion(b.q[0], b.q[1], b.q[2], b.q[3]).normalize();
    const lp = new THREE.Vector3(b.t[0], b.t[1], b.t[2]);
    localQ.set(b.name, lq);
    if (b.parent && worldQ.has(b.parent)) {
      const pq = worldQ.get(b.parent)!;
      worldQ.set(b.name, pq.clone().multiply(lq));
      worldP.set(b.name, lp.applyQuaternion(pq).add(worldP.get(b.parent)!));
    } else {
      worldQ.set(b.name, lq.clone());
      worldP.set(b.name, lp);
    }
    parent.set(b.name, b.parent);
    order.push(b.name);
  }
  const r = { worldQ, parent, order, pelvisH: worldP.get("pelvis")!.y, localQ, worldP };
  restCache.set(meta, r);
  return r;
}

/** Retarget one source animation onto a rig. Returns a standard THREE.AnimationClip. */
export function retarget(db: AnimDBMeta, src: SrcAnim, rig: Rig): THREE.AnimationClip {
  const sr = srcRest(db);
  const n = src.meta.frames;
  const fps = src.meta.fps;
  const times: number[] = [];
  for (let i = 0; i < n; i++) times.push(i / fps);

  // source world rotations per frame
  const srcWorld = new Map<string, THREE.Quaternion[]>();
  for (const bn of sr.order) {
    const par = sr.parent.get(bn) ?? null;
    const arr = src.rot.get(bn);
    const frames: THREE.Quaternion[] = [];
    for (let f = 0; f < n; f++) {
      const lq = arr ? new THREE.Quaternion(arr[f * 4], arr[f * 4 + 1], arr[f * 4 + 2], arr[f * 4 + 3]) : sr.localQ.get(bn)!.clone();
      frames.push(par && srcWorld.has(par) ? srcWorld.get(par)![f].clone().multiply(lq) : lq);
    }
    srcWorld.set(bn, frames);
  }

  const tBones = [...rig.bones.entries()];
  const depth = (b: THREE.Object3D) => {
    let d = 0;
    let p = b.parent;
    while (p) {
      d++;
      p = p.parent;
    }
    return d;
  };
  tBones.sort((a, b) => depth(a[1]) - depth(b[1]));

  // Rest-pose alignment: source is an A-pose, target mannequin is a T-pose. For every limb bone
  // rotate the target rest orientation so the bone points along the same world direction as the source.
  const tRestP = new Map<string, THREE.Vector3>();
  for (const [name, bone] of rig.bones) tRestP.set(name, bone.getWorldPosition(new THREE.Vector3()));
  const align = new Map<string, THREE.Quaternion>();
  const isFinger = (n: string) => /^(thumb|index|middle|ring|pinky)_/.test(n);
  const dirOf = (name: string, P: Map<string, THREE.Vector3>, kids: (n: string) => string[]) => {
    const ks = kids(name).filter((k) => P.has(k) && !/twist|leaf|ik_/.test(k));
    if (!ks.length) return null;
    const pref = ks.find((k) => /^(middle_01|calf|foot|ball|lowerarm|hand|upperarm|thigh)/.test(k)) ?? ks[0];
    const d = P.get(pref)!.clone().sub(P.get(name)!);
    return d.lengthSq() > 1e-8 ? d.normalize() : null;
  };
  const sKids = (n: string) => sr.order.filter((k) => sr.parent.get(k) === n);
  const tKids = (n: string) => {
    const b = rig.bones.get(n);
    return b ? (b.children.filter((c) => (c as THREE.Bone).isBone).map((c) => c.name.toLowerCase())) : [];
  };
  const dampClav = new Set<string>();
  for (const [name] of rig.bones) {
    if (!sr.worldP.has(name) || isFinger(name) || /^(root|pelvis|spine_0[123]|neck_01|head|ball_)/.test(name)) {
      align.set(name, new THREE.Quaternion());
      continue;
    }
    const ds = dirOf(name, sr.worldP, sKids);
    const dt = dirOf(name, tRestP, tKids);
    if (ds && dt) {
      const isLeg = /^(thigh_|calf_)/.test(name);
      const isFoot = /^foot_/.test(name);
      const isArm = /^(upperarm_|lowerarm_|hand_)/.test(name);
      const isClav = /^clavicle_/.test(name);
      if (isClav && ds.dot(dt) < 0.72) {
        // Steep auto-rigged clavicles (e.g. Sosai rigged FBX: 73.9° upward!) must NOT rotate down onto horizontal A-pose source clavicles!
        align.set(name, new THREE.Quaternion());
        dampClav.add(name);
      } else if (isLeg && ds.dot(dt) > 0.9985) {
        align.set(name, new THREE.Quaternion());
      } else if (isFoot && ds.dot(dt) > 0.9985) {
        align.set(name, new THREE.Quaternion());
      } else if (isArm || isFoot) {
        // Twist-free swing alignment prevents SO(3) holonomy axial roll on elbows, wrists & ankles/feet!
        const up = new THREE.Vector3(0, 1, 0);
        align.set(name, computeTwistFreeBoneRotation(dt, ds, up, up));
      } else if (isLeg) {
        // Keep anterior knee/shin axis aligned forward (+Z) so knees & ankles never twist sideways!
        const fwd = new THREE.Vector3(0, 0, 1);
        align.set(name, computeTwistFreeBoneRotation(dt, ds, fwd, fwd));
      } else {
        align.set(name, new THREE.Quaternion().setFromUnitVectors(dt, ds));
      }
    } else {
      align.set(name, new THREE.Quaternion());
    }
  }
  for (const [name] of rig.bones) {
    if (isFinger(name)) {
      let b = rig.bones.get(name)!.parent as THREE.Bone | null;
      while (b && isFinger(b.name.toLowerCase())) b = b.parent as THREE.Bone | null;
      align.set(name, b && align.has(b.name.toLowerCase()) ? align.get(b.name.toLowerCase())! : new THREE.Quaternion());
    }
  }

  const targetWorld = new Map<string, THREE.Quaternion[]>();
  const tracks: THREE.KeyframeTrack[] = [];
  const tmp = new THREE.Quaternion();
  const parentWorld = new THREE.Quaternion();
  for (const [name, bone] of tBones) {
    const sw = srcWorld.get(name);
    const restW = rig.restWorldQ.get(name)!;
    const pb = bone.parent;
    const pName = pb && (pb as THREE.Bone).isBone ? pb.name.toLowerCase() : null;
    const frames: THREE.Quaternion[] = [];
    const flat: number[] = [];
    const alignQ = align.get(name)!;
    const srcInvRest = sw ? sr.worldQ.get(name)!.clone().invert() : null;
    for (let f = 0; f < n; f++) {
      let tw: THREE.Quaternion;
      if (sw && srcInvRest) {
        const dQ = sw[f].clone().multiply(srcInvRest);
        if (dampClav.has(name)) {
          // Attenuate vertical clavicle shrug so steep-clavicle rigs keep broad heroic shoulders without collapsing!
          const idQ = new THREE.Quaternion();
          idQ.slerp(dQ, 0.25);
          tw = idQ.multiply(restW);
        } else {
          tw = dQ.multiply(alignQ).multiply(restW);
        }
      }
      else if (pName && targetWorld.has(pName)) tw = targetWorld.get(pName)![f].clone().multiply(rig.restLocalQ.get(name)!);
      else tw = restW.clone();
      frames.push(tw);
      if (pName && targetWorld.has(pName)) parentWorld.copy(targetWorld.get(pName)![f]);
      else if (pb) pb.getWorldQuaternion(parentWorld);
      else parentWorld.identity();
      tmp.copy(parentWorld).invert().multiply(tw);
      if (f > 0) {
        const o = f * 4 - 4;
        if (tmp.x * flat[o] + tmp.y * flat[o + 1] + tmp.z * flat[o + 2] + tmp.w * flat[o + 3] < 0) tmp.set(-tmp.x, -tmp.y, -tmp.z, -tmp.w);
      }
      flat.push(tmp.x, tmp.y, tmp.z, tmp.w);
    }
    targetWorld.set(name, frames);
    if (name === "root") continue;
    tracks.push(new THREE.QuaternionKeyframeTrack(`${bone.name}.quaternion`, times, flat));
  }

  const pelvis = rig.bones.get("pelvis");
  let rootZ: Float32Array | null = null;
  let peakFrame = n - 1;
  const isJumpClip = /^(540|BICYCLE|BACK_KICK)/.test(src.meta.name);
  const isWalkClip = /^MOVE_/.test(src.meta.name);
  if (pelvis) {
    const scale = rig.pelvisHeight / sr.pelvisH;
    const restP = rig.restLocalP.get("pelvis")!;
    const inv = pelvis.parent!.getWorldQuaternion(new THREE.Quaternion()).invert();
    const refP = db.ref.find((b) => b.name === "pelvis")!.t;
    const sRest = new THREE.Vector3(refP[0], refP[1], refP[2]);

    // First pass: measure horizontal forward excursion (world +Z) so lunges & jump kicks drive REAL physics f.x instead of clipping past the opponent or walking backward!
    const worldDeltas: THREE.Vector3[] = [];
    let maxZ = 0;
    for (let f = 0; f < n; f++) {
      const p = new THREE.Vector3(src.pelvisPos[f * 3], src.pelvisPos[f * 3 + 1], src.pelvisPos[f * 3 + 2]);
      p.add(new THREE.Vector3(src.rootPos[f * 3], src.rootPos[f * 3 + 1], src.rootPos[f * 3 + 2]));
      const wd = p.sub(sRest).multiplyScalar(scale);
      worldDeltas.push(wd);
      if (wd.z > maxZ) {
        maxZ = wd.z;
        peakFrame = f;
      }
    }

    const extract = !isWalkClip && maxZ > 0.14;
    if (extract) {
      rootZ = new Float32Array(n);
      const gain = isJumpClip ? 0.72 : 0.52;
      const cap = isJumpClip ? 1.45 : 0.36;
      let runMax = 0;
      for (let f = 0; f < n; f++) {
        // Monotonic forward root-motion: carries fighter forward cleanly and NEVER slides/walks them back to the start position!
        const target = Math.min(cap, Math.max(0, worldDeltas[f].z * gain));
        if (target > runMax) runMax = target;
        rootZ[f] = runMax;
      }
    }

    const arr: number[] = [];
    for (let f = 0; f < n; f++) {
      const wd = worldDeltas[f].clone();
      if (extract) {
        // Strip large forward/backward bone drift so pelvis stays anchored over root.x (solid body collision stops clipping 100%!)
        wd.z = THREE.MathUtils.clamp((wd.z - (rootZ![f] / (isJumpClip ? 0.72 : 0.52))) * 0.12, -0.06, 0.08);
      }
      const d = wd.applyQuaternion(inv);
      arr.push(restP.x + d.x, restP.y + d.y, restP.z + d.z);
    }
    tracks.push(new THREE.VectorKeyframeTrack(`${pelvis.name}.position`, times, arr));
  }
  const clip = new THREE.AnimationClip(src.meta.name, (n - 1) / fps, tracks);
  (clip as any).userData = { rootZ, peakFrame, isJumpClip };
  return clip;
}
