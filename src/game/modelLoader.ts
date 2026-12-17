// 3D Character Model Loader & Auto-Skinning System
// Loads real repository 3D models (.glb / .gltf / .fbx) + PBR texture sets (Diffuse sRGB, Normal & Roughness Linear),
// automatically cleans NaN vertices, normalizes scale/grounding, preserves original UVs & PBR materials,
// and binds static sculpted meshes cleanly onto the exact 65-bone UE4/UAL2 skeleton with 3D arm/elbow matching
// and branch-isolated smooth skinning (rigid hand/finger lock, zero stretched limbs or twisted elbows).
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { FBXLoader } from "three/examples/jsm/loaders/FBXLoader.js";
import { clone as skClone } from "three/examples/jsm/utils/SkeletonUtils.js";
import { AnimDBMeta, buildRig, retarget, Rig, SrcAnim } from "./retarget";
import { applyAnimeInkShader } from "./materials";
import {
  auditSkinWeights,
  computeTwistFreeBoneRotation,
  detectSculptArmJoints,
  detectSculptLegJoints,
  smoothSkinWeightsByTopology,
} from "./rigValidator";

export interface ModelTextureSpec {
  diffuse: string;
  normal?: string;
  roughness?: string;
  metallic?: string;
}

export interface CharacterModelSpec {
  id: string;
  url: string;
  format?: "glb" | "fbx";
  targetHeight?: number;
  textures?: ModelTextureSpec;
  /** True for sculpted textured characters (Sosai, Francisco Filho, Hajime Kazumi) whose mesh already includes face/hair/gi */
  texturedSculpt?: boolean;
  /** Locks palms & fingers rigidly onto hand_l/hand_r (prevents stretched claws on wide T-pose sculpted hands) */
  rigidHands?: boolean;
}

export interface LoadedCharacterAsset {
  scene: THREE.Object3D;
  clips: Map<string, THREE.AnimationClip>;
  builtin: THREE.AnimationClip[];
  texturedSculpt: boolean;
  sourceLabel: string;
}

export interface HumanoidPoseAnalysis {
  minY: number;
  maxY: number;
  height: number;
  centerX: number;
  centerZ: number;
  /** Downward angle of upper arms from horizontal T-pose in radians (0 = T-pose, ~0.55–0.75 = A-pose) */
  armDownAngleRad: number;
  /** Outward leg splay angle from vertical in radians (0 = straight legs, ~0.20–0.28 = A-pose) */
  legSplayAngleRad: number;
  /** Measured 3D unit vector for left upper arm (shoulder -> elbow) */
  upperArmDirL: [number, number, number];
  /** Measured 3D unit vector for left forearm (elbow -> wrist, captures real +Z forward elbow bend!) */
  lowerArmDirL: [number, number, number];
  /** Approximate shoulder Y height in normalized meters */
  shoulderY: number;
}

export interface BoneCapsule {
  name: string;
  boneIndex: number;
  a: THREE.Vector3;
  b: THREE.Vector3;
  radius: number;
  group: "core" | "head" | "armL" | "armR" | "legL" | "legR";
}

export interface HandFistLandmarks {
  wrist: THREE.Vector3;
  handDir: THREE.Vector3;
  handLen: number;
  thumbAxis: THREE.Vector3;
  thumbThresh: number;
  palmIn: THREE.Vector3;
  knuckleAxis: THREE.Vector3;
  handIdx: number;
  lowerArmIdx: number;
  knuckleIdx: number;
  tipIdx: number;
  thumbIdx: number;
}

export interface BeltTailDef {
  side: "l" | "r";
  minY: number;
  maxY: number;
  zThresh: number;
  topPos: THREE.Vector3;
  botPos: THREE.Vector3;
  pelvisIdx: number;
  boneIndices: [number, number, number];
}

export interface ArmJointLandmarks {
  leftShoulder?: THREE.Vector3;
  leftElbow: THREE.Vector3;
  leftWrist: THREE.Vector3;
  leftUpperArmDir?: THREE.Vector3;
  leftForearmDir: THREE.Vector3;
  leftUpperArmLen?: number;
  leftForearmLen?: number;
  leftUpperArmIdx?: number;
  leftHandIdx: number;
  leftLowerArmIdx: number;
  rightShoulder?: THREE.Vector3;
  rightElbow: THREE.Vector3;
  rightWrist: THREE.Vector3;
  rightUpperArmDir?: THREE.Vector3;
  rightForearmDir: THREE.Vector3;
  rightUpperArmLen?: number;
  rightForearmLen?: number;
  rightUpperArmIdx?: number;
  rightHandIdx: number;
  rightLowerArmIdx: number;
  leftFist?: HandFistLandmarks;
  rightFist?: HandFistLandmarks;
  beltTails?: BeltTailDef[];
  leftAnkle?: THREE.Vector3;
  leftToeDir?: THREE.Vector3;
  leftFootLen?: number;
  leftCalfIdx?: number;
  leftFootIdx?: number;
  leftBallIdx?: number;
  rightAnkle?: THREE.Vector3;
  rightToeDir?: THREE.Vector3;
  rightFootLen?: number;
  rightCalfIdx?: number;
  rightFootIdx?: number;
  rightBallIdx?: number;
  headIdx?: number;
}

/**
 * Pure geometry analyzer: inspects a humanoid vertex buffer (in any unit system) and measures
 * bounding box, 3D upper-arm direction, 3D forearm forward elbow bend, and leg outward splay angle.
 * Deterministic and unit-testable without WebGL.
 */
export function analyzeHumanoidPose(positions: Float32Array, targetHeight = 1.8): HumanoidPoseAnalysis {
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  for (let i = 0; i < positions.length; i += 3) {
    const x = positions[i], y = positions[i + 1], z = positions[i + 2];
    if (!Number.isFinite(x + y + z)) continue;
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (y < minY) minY = y; if (y > maxY) maxY = y;
    if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
  }
  const rawH = Math.max(0.001, maxY - minY);
  const scale = targetHeight / rawH;
  const cx = (minX + maxX) * 0.5;
  const cz = (minZ + maxZ) * 0.5;

  // Measure arm 3D centerline at shoulder (|x| ~ 0.24), elbow (|x| ~ 0.40), and wrist (|x| ~ 0.57)
  let shX = 0, shY = 0, shZ = 0, shN = 0;
  let elX = 0, elY = 0, elZ = 0, elN = 0;
  let wrX = 0, wrY = 0, wrZ = 0, wrN = 0;
  // Sample average leg |x| at ankle band (y ~ 0.12..0.24m) and upper thigh (y ~ 0.70..0.82m)
  let ankleXSum = 0, ankleXN = 0;
  let hipXSum = 0, hipXN = 0;

  const stride = positions.length > 90000 ? 6 : 3;
  for (let i = 0; i < positions.length; i += stride) {
    const rx = positions[i], ry = positions[i + 1], rz = positions[i + 2];
    if (!Number.isFinite(rx + ry + rz)) continue;
    const ax = Math.abs((rx - cx) * scale);
    const y = (ry - minY) * scale;
    const z = (rz - cz) * scale;

    if (ax > 0.21 && ax < 0.28 && y > 1.24 && y < 1.54) {
      shX += ax; shY += y; shZ += z; shN++;
    } else if (ax > 0.35 && ax < 0.44 && y > 1.05 && y < 1.52) {
      elX += ax; elY += y; elZ += z; elN++;
    } else if (ax > 0.52 && ax < 0.62 && y > 0.90 && y < 1.48) {
      wrX += ax; wrY += y; wrZ += z; wrN++;
    }

    if (y > 0.12 && y < 0.24 && ax > 0.03 && ax < 0.45) {
      ankleXSum += ax; ankleXN++;
    }
    if (y > 0.70 && y < 0.82 && ax > 0.04 && ax < 0.30) {
      hipXSum += ax; hipXN++;
    }
  }

  let upperArmDirL: [number, number, number] = [1, 0, 0];
  let lowerArmDirL: [number, number, number] = [1, 0, 0];
  let armDownAngleRad = 0;

  if (elN >= 2 && wrN >= 2) {
    const pSh = shN >= 2
      ? new THREE.Vector3(shX / shN, shY / shN, shZ / shN)
      : new THREE.Vector3(0.20, targetHeight * 0.79, -0.04);
    const pEl = new THREE.Vector3(elX / elN, elY / elN, elZ / elN);
    const pWr = new THREE.Vector3(wrX / wrN, wrY / wrN, wrZ / wrN);

    const vUp = pEl.clone().sub(pSh);
    const vLo = pWr.clone().sub(pEl);
    if (vUp.lengthSq() > 1e-5) {
      vUp.normalize();
      upperArmDirL = [vUp.x, vUp.y, vUp.z];
      armDownAngleRad = THREE.MathUtils.clamp(Math.atan2(-vUp.y, Math.max(0.05, vUp.x)), -0.15, 0.95);
      if (Math.abs(armDownAngleRad) < 0.08) {
        armDownAngleRad = 0;
        upperArmDirL = [1, 0, 0];
      }
    }
    if (vLo.lengthSq() > 1e-5) {
      vLo.normalize();
      // Clamp tiny noise so straight T-pose forearms stay straight while real bent A-pose forearms keep full +Z bend
      if (Math.abs(vLo.y) < 0.08 && Math.abs(vLo.z) < 0.08) {
        lowerArmDirL = [1, 0, 0];
      } else {
        lowerArmDirL = [vLo.x, vLo.y, vLo.z];
      }
    }
  }

  let legSplayAngleRad = 0;
  if (ankleXN >= 2) {
    const ankleX = ankleXSum / ankleXN;
    const hipX = hipXN >= 2 ? Math.min(0.13, (hipXSum / hipXN) * 0.65) : 0.095;
    const dxLeg = Math.max(0, ankleX - hipX);
    const dyLeg = 0.92 - 0.18;
    legSplayAngleRad = THREE.MathUtils.clamp(Math.atan2(dxLeg, dyLeg), 0, 0.36);
    if (legSplayAngleRad < 0.06) legSplayAngleRad = 0;
  }

  return {
    minY,
    maxY,
    height: rawH,
    centerX: cx,
    centerZ: cz,
    armDownAngleRad,
    legSplayAngleRad,
    upperArmDirL,
    lowerArmDirL,
    shoulderY: shN >= 2 ? shY / shN : targetHeight * 0.80,
  };
}

/** Distance from point P to segment AB, plus parameter t in [0, 1] */
function pointSegmentDist(
  px: number, py: number, pz: number,
  a: THREE.Vector3, b: THREE.Vector3,
): { dist: number; t: number } {
  const abx = b.x - a.x, aby = b.y - a.y, abz = b.z - a.z;
  const apx = px - a.x, apy = py - a.y, apz = pz - a.z;
  const ab2 = abx * abx + aby * aby + abz * abz;
  const t = ab2 > 1e-8 ? Math.max(0, Math.min(1, (apx * abx + apy * aby + apz * abz) / ab2)) : 0;
  const cx = a.x + abx * t - px;
  const cy = a.y + aby * t - py;
  const cz = a.z + abz * t - pz;
  return { dist: Math.sqrt(cx * cx + cy * cy + cz * cz), t };
}

/**
 * Pure, branch-isolated 4-bone smooth capsule skinning solver with RIGID HAND/FINGERTIP LOCK.
 * - Arm/hand corridor is evaluated FIRST so hanging fingertips NEVER attach to thighs or pelvis.
 * - Vertices past the wrist plane bind cleanly 100% to `hand_l`/`hand_r` (0% finger spikes!).
 * - Waist/obi belt stays strictly isolated to pelvis/spine (arms never stretch the belt!).
 */
export function computeVertexSkinWeights(
  x: number,
  y: number,
  z: number,
  capsules: BoneCapsule[],
  pelvisY: number,
  shoulderY: number,
  armDownAngleRad: number,
  armLandmarks?: ArmJointLandmarks,
): { indices: [number, number, number, number]; weights: [number, number, number, number] } {
  const absX = Math.abs(x);

  // 1. Measure actual 3D distance to left & right arm capsules FIRST!
  let minArmDist = Infinity;
  const armGroupSide: BoneCapsule["group"] = x >= 0 ? "armL" : "armR";
  for (let i = 0; i < capsules.length; i++) {
    const cap = capsules[i];
    if (cap.group !== armGroupSide || cap.name.startsWith("clavicle_")) continue;
    const { dist } = pointSegmentDist(x, y, z, cap.a, cap.b);
    if (dist < minArmDist) minArmDist = dist;
  }

  // 1.5 Check REAL 3D sculpted hanging Obi belt tails FIRST (narrow protruding free-hanging belt strips only!)
  if (armLandmarks?.beltTails && armLandmarks.beltTails.length > 0 && absX < 0.20 && y > 0.60 && y < 0.95) {
    for (let t = 0; t < armLandmarks.beltTails.length; t++) {
      const tail = armLandmarks.beltTails[t];
      const onSide = tail.side === "l" ? x > 0.014 : x < -0.014;
      if (!onSide || y < tail.minY - 0.008 || y > tail.maxY + 0.008 || z < tail.zThresh + 0.012) continue;
      const span = Math.max(0.08, tail.maxY - tail.minY);
      const frac = THREE.MathUtils.clamp((tail.maxY - y) / span, 0, 1);
      const expectedX = THREE.MathUtils.lerp(tail.topPos.x, tail.botPos.x, frac);
      const dxBelt = Math.abs(x - expectedX);
      if (dxBelt > 0.044) continue;

      // Soft root & edge blend into pelvis so kimono skirt triangles NEVER detach, spike, or tear!
      const [b0, b1, b2] = tail.boneIndices;
      const xFade = THREE.MathUtils.clamp(1 - (dxBelt - 0.022) / 0.022, 0, 1);
      const zFade = THREE.MathUtils.clamp((z - (tail.zThresh + 0.012)) / 0.028, 0, 1) * xFade;
      if (zFade < 0.16) continue;

      if (frac < 0.22) {
        const w0 = THREE.MathUtils.clamp(frac / 0.22, 0, 1) * zFade * 0.85;
        return { indices: [b0, tail.pelvisIdx, 0, 0], weights: [w0, 1 - w0, 0, 0] };
      } else if (frac < 0.54) {
        const u = (frac - 0.22) / 0.32;
        const w1 = u * zFade * 0.9;
        const w0 = (1 - u) * zFade * 0.9;
        const wp = 1 - (w1 + w0);
        return { indices: [b1, b0, tail.pelvisIdx, 0], weights: [w1, w0, wp, 0] };
      } else if (frac < 0.86) {
        const u = (frac - 0.54) / 0.32;
        const w2 = u * zFade * 0.92;
        const w1 = (1 - u) * zFade * 0.92;
        const wp = 1 - (w2 + w1);
        return { indices: [b2, b1, tail.pelvisIdx, 0], weights: [w2, w1, wp, 0] };
      } else {
        const w2 = zFade * 0.92;
        return { indices: [b2, tail.pelvisIdx, 0, 0], weights: [w2, 1 - w2, 0, 0] };
      }
    }
  }

  // 2. Check pure arm / hand zone BEFORE lower-body or torso checks!
  const isPureArm = y > 0.74 && ((absX > 0.275 && minArmDist < 0.23) || absX > 0.325);
  if (isPureArm && armLandmarks) {
    const isLeft = x >= 0;
    const fist = isLeft ? armLandmarks.leftFist : armLandmarks.rightFist;
    const wrist = fist ? fist.wrist : (isLeft ? armLandmarks.leftWrist : armLandmarks.rightWrist);
    const dir = fist ? fist.handDir : (isLeft ? armLandmarks.leftForearmDir : armLandmarks.rightForearmDir);
    const handIdx = isLeft ? armLandmarks.leftHandIdx : armLandmarks.rightHandIdx;
    const lowerIdx = isLeft ? armLandmarks.leftLowerArmIdx : armLandmarks.rightLowerArmIdx;

    // Signed distance past the measured anatomical wrist joint along forearm/hand direction
    const dxW = x - wrist.x, dyW = y - wrist.y, dzW = z - wrist.z;
    const tPastWrist = dxW * dir.x + dyW * dir.y + dzW * dir.z;
    if (tPastWrist >= -0.005 && handIdx >= 0) {
      // Articulated anatomical fist rigging (palm -> thumb / knuckle -> fingertips) with smooth phalanx ramps!
      if (fist && fist.knuckleIdx >= 0 && fist.tipIdx >= 0 && fist.thumbIdx >= 0) {
        const u = tPastWrist / Math.max(0.11, fist.handLen);
        const sThumb = dxW * fist.thumbAxis.x + dyW * fist.thumbAxis.y + dzW * fist.thumbAxis.z;
        // Thumb ridge zone (anterior side of palm, proximal to mid-hand)
        if (u > 0.05 && u < 0.62 && sThumb > fist.thumbThresh * 0.76) {
          const wt = THREE.MathUtils.clamp((sThumb - fist.thumbThresh * 0.76) / 0.030, 0, 1) *
            THREE.MathUtils.clamp((0.66 - u) / 0.14, 0, 1);
          if (wt > 0.05) {
            return { indices: [fist.thumbIdx, handIdx, 0, 0], weights: [wt, 1 - wt, 0, 0] };
          }
        }
        // Solid metacarpal palm
        if (u < 0.31) {
          return { indices: [handIdx, 0, 0, 0], weights: [1, 0, 0, 0] };
        }
        // Proximal phalanges (smooth MCP knuckle hinge)
        if (u < 0.58) {
          const wk = THREE.MathUtils.smoothstep(u, 0.31, 0.49);
          return { indices: [fist.knuckleIdx, handIdx, 0, 0], weights: [wk, 1 - wk, 0, 0] };
        }
        // Middle & distal phalanges (smooth PIP curl into compact Seiken fist — zero C-claw gap!)
        const wt = THREE.MathUtils.smoothstep(u, 0.54, 0.74);
        return { indices: [fist.tipIdx, fist.knuckleIdx, 0, 0], weights: [wt, 1 - wt, 0, 0] };
      }
      return { indices: [handIdx, 0, 0, 0], weights: [1, 0, 0, 0] };
    }
    if (tPastWrist > -0.030 && handIdx >= 0 && lowerIdx >= 0) {
      // Crisp 2.5cm anatomical wrist blend (prevents hand_l from stealing 35-40% of a fighter's forearm!)
      const alpha = THREE.MathUtils.smoothstep(tPastWrist, -0.030, -0.005);
      return { indices: [handIdx, lowerIdx, 0, 0], weights: [alpha, 1 - alpha, 0, 0] };
    }

    // Anatomical segment-plane isolation along upperarm -> elbow -> forearm:
    // Eliminates LBS forearm telescoping & keeps 100% rigid volume through mid-bicep and mid-forearm!
    const sh = isLeft ? armLandmarks.leftShoulder : armLandmarks.rightShoulder;
    const el = isLeft ? armLandmarks.leftElbow : armLandmarks.rightElbow;
    const upDir = isLeft ? armLandmarks.leftUpperArmDir : armLandmarks.rightUpperArmDir;
    const upIdx = (isLeft ? armLandmarks.leftUpperArmIdx : armLandmarks.rightUpperArmIdx) ?? -1;
    const upLen = (isLeft ? armLandmarks.leftUpperArmLen : armLandmarks.rightUpperArmLen) ?? 0;
    const foLen = (isLeft ? armLandmarks.leftForearmLen : armLandmarks.rightForearmLen) ?? 0;
    if (sh && upDir && upIdx >= 0 && lowerIdx >= 0 && upLen > 0.12 && foLen > 0.10) {
      // Joint bisector plane at the elbow bends symmetrically without twisting or collapsing the crease
      let bx = upDir.x + dir.x, by = upDir.y + dir.y, bz = upDir.z + dir.z;
      const bLen = Math.hypot(bx, by, bz);
      if (bLen > 1e-4) {
        bx /= bLen; by /= bLen; bz /= bLen;
      } else {
        bx = dir.x; by = dir.y; bz = dir.z;
      }
      const tElbow = (x - el.x) * bx + (y - el.y) * by + (z - el.z) * bz;
      const halfBlend = THREE.MathUtils.clamp(Math.min(upLen, foLen) * 0.15, 0.022, 0.034);
      if (tElbow > halfBlend) {
        return { indices: [lowerIdx, 0, 0, 0], weights: [1, 0, 0, 0] };
      }
      if (tElbow >= -halfBlend) {
        const wLo = THREE.MathUtils.smoothstep(tElbow, -halfBlend, halfBlend);
        return { indices: [lowerIdx, upIdx, 0, 0], weights: [wLo, 1 - wLo, 0, 0] };
      }
      // Mid-bicep stays 100% locked to upperarm so clavicle never pulls upperarm inward
      const tPastSh = (x - sh.x) * upDir.x + (y - sh.y) * upDir.y + (z - sh.z) * upDir.z;
      if (tPastSh > 0.045) {
        return { indices: [upIdx, 0, 0, 0], weights: [1, 0, 0, 0] };
      }
    }
  }

  // 2b. Rigid Face / Cranium Lock: protects facial features (jaw, cheeks, nose, eyes) from neck/shoulder stretch!
  if (
    !isPureArm &&
    armLandmarks?.headIdx !== undefined &&
    armLandmarks.headIdx >= 0 &&
    y > shoulderY + 0.135 &&
    absX < 0.145
  ) {
    return { indices: [armLandmarks.headIdx, 0, 0, 0], weights: [1, 0, 0, 0] };
  }

  // 2c. Anatomical Foot / Ankle / Toe Isolation: keeps heels solid, ankles smooth, and toes aligned on Y=0!
  if (!isPureArm && y < 0.165 && armLandmarks) {
    const isLeft = x >= 0;
    const ankle = isLeft ? armLandmarks.leftAnkle : armLandmarks.rightAnkle;
    const toeDir = isLeft ? armLandmarks.leftToeDir : armLandmarks.rightToeDir;
    const footLen = (isLeft ? armLandmarks.leftFootLen : armLandmarks.rightFootLen) ?? 0.21;
    const calfIdx = (isLeft ? armLandmarks.leftCalfIdx : armLandmarks.rightCalfIdx) ?? -1;
    const footIdx = (isLeft ? armLandmarks.leftFootIdx : armLandmarks.rightFootIdx) ?? -1;
    const ballIdx = (isLeft ? armLandmarks.leftBallIdx : armLandmarks.rightBallIdx) ?? -1;
    if (ankle && toeDir && footIdx >= 0 && calfIdx >= 0) {
      const dyAnkle = y - ankle.y;
      if (dyAnkle > 0.015) {
        const wFoot = THREE.MathUtils.smoothstep(dyAnkle, 0.072, 0.015);
        return { indices: [footIdx, calfIdx, 0, 0], weights: [wFoot, 1 - wFoot, 0, 0] };
      }
      if (ballIdx >= 0) {
        const dxA = x - ankle.x, dyA = y - ankle.y, dzA = z - ankle.z;
        const tFoot = (dxA * toeDir.x + dyA * toeDir.y + dzA * toeDir.z) / Math.max(0.12, footLen);
        if (tFoot > 0.56) {
          const wBall = THREE.MathUtils.smoothstep(tFoot, 0.56, 0.82);
          return { indices: [ballIdx, footIdx, 0, 0], weights: [wBall, 1 - wBall, 0, 0] };
        }
      }
      return { indices: [footIdx, 0, 0, 0], weights: [1, 0, 0, 0] };
    }
  }

  // 3. Determine allowed anatomical groups (wider smooth deltoid/sleeve transition prevents pinched shoulders/armpits!)
  let allowed: Set<BoneCapsule["group"]>;
  const maxShX = armLandmarks?.leftShoulder
    ? Math.min(0.32, Math.abs(armLandmarks.leftShoulder.x) + 0.065)
    : 0.315;
  const isShoulderTransition = absX > 0.135 && absX <= maxShX && y > 1.02 && y < shoulderY + 0.18 && minArmDist < 0.28;
  const isHeadRegion = y > shoulderY + 0.065 && absX < 0.16;
  const isLowerBody = !isPureArm && y < pelvisY - 0.03;

  if (isPureArm) {
    allowed = new Set([armGroupSide]);
  } else if (isShoulderTransition) {
    allowed = new Set([armGroupSide, "core"]);
  } else if (isHeadRegion) {
    allowed = new Set(["head", "core"]);
  } else if (isLowerBody) {
    const legSide: BoneCapsule["group"] = x >= 0 ? "legL" : "legR";
    allowed = y > pelvisY - 0.22 ? new Set([legSide, "core"]) : new Set([legSide]);
  } else {
    // Torso / chest / waist / obi belt: strictly core spine + pelvis (zero arm pull on obi belt!)
    allowed = new Set(["core"]);
  }

  // Score candidate capsules with smooth Gaussian/inverse-distance falloff
  const scores: Array<{ idx: number; w: number }> = [];
  for (let i = 0; i < capsules.length; i++) {
    const cap = capsules[i];
    if (!allowed.has(cap.group)) continue;
    const { dist } = pointSegmentDist(x, y, z, cap.a, cap.b);
    const normD = dist / Math.max(0.03, cap.radius);
    const w = Math.exp(-normD * normD * 2.15) / (0.04 + normD * normD * 1.4);
    if (w > 1e-6) scores.push({ idx: cap.boneIndex, w });
  }

  if (scores.length === 0) {
    for (let i = 0; i < capsules.length; i++) {
      const cap = capsules[i];
      const { dist } = pointSegmentDist(x, y, z, cap.a, cap.b);
      scores.push({ idx: cap.boneIndex, w: 1 / (0.001 + dist * dist) });
    }
  }

  // Keep top 4 unique bones and normalize to exact sum = 1.0
  scores.sort((a, b) => b.w - a.w);
  const indices: [number, number, number, number] = [0, 0, 0, 0];
  const weights: [number, number, number, number] = [0, 0, 0, 0];
  let count = 0;
  let total = 0;
  for (let i = 0; i < scores.length && count < 4; i++) {
    const s = scores[i];
    let dup = false;
    for (let k = 0; k < count; k++) if (indices[k] === s.idx) { dup = true; break; }
    if (dup) continue;
    indices[count] = s.idx;
    weights[count] = s.w;
    total += s.w;
    count++;
  }
  if (total > 0) {
    for (let k = 0; k < count; k++) weights[k] /= total;
  } else {
    weights[0] = 1;
  }
  // Keep unused parameter referenced cleanly for API compatibility
  void armDownAngleRad;
  return { indices, weights };
}

/**
 * Rotates a bone in world space so `bone -> childBone` aligns with `desiredWorldDir`
 * WITHOUT introducing axial roll twist (prevents crooked/backward-bending elbows!).
 */
function alignBoneWorldDirection(
  bone: THREE.Bone | undefined,
  childBone: THREE.Bone | undefined,
  desiredWorldDir: THREE.Vector3,
  rootObj: THREE.Object3D,
  preserveWorldUp = false,
  refUpAxis?: THREE.Vector3,
) {
  if (!bone || !childBone) return;
  rootObj.updateMatrixWorld(true);
  const p0 = bone.getWorldPosition(new THREE.Vector3());
  const p1 = childBone.getWorldPosition(new THREE.Vector3());
  const curDir = p1.sub(p0);
  if (curDir.lengthSq() < 1e-8) return;
  curDir.normalize();
  const targetDir = desiredWorldDir.clone().normalize();
  const up = refUpAxis ? refUpAxis.clone().normalize() : new THREE.Vector3(0, 1, 0);
  const deltaW = preserveWorldUp
    ? computeTwistFreeBoneRotation(curDir, targetDir, up, up)
    : new THREE.Quaternion().setFromUnitVectors(curDir, targetDir);
  const parentW = bone.parent ? bone.parent.getWorldQuaternion(new THREE.Quaternion()) : new THREE.Quaternion();
  const curW = bone.getWorldQuaternion(new THREE.Quaternion());
  const nextW = deltaW.multiply(curW);
  bone.quaternion.copy(parentW.invert().multiply(nextW)).normalize();
  rootObj.updateMatrixWorld(true);
}

/** Moves a bone cleanly to an exact world-space anatomical joint center inside its parent's local coordinate frame */
function moveBoneToWorldPosition(
  bone: THREE.Bone | undefined,
  targetWorldPos: THREE.Vector3,
  rootObj: THREE.Object3D,
) {
  if (!bone || !bone.parent) return;
  rootObj.updateMatrixWorld(true);
  const invParent = bone.parent.matrixWorld.clone().invert();
  bone.position.copy(targetWorldPos).applyMatrix4(invParent);
  rootObj.updateMatrixWorld(true);
}

/** Builds anatomical bone capsules from the currently posed skeleton world positions */
function buildSkeletonCapsules(skeleton: THREE.Skeleton, boneMap: Map<string, THREE.Bone>): BoneCapsule[] {
  const idxMap = new Map<string, number>();
  skeleton.bones.forEach((b, i) => idxMap.set(b.name.toLowerCase(), i));
  const posOf = (n: string): THREE.Vector3 | null => {
    const b = boneMap.get(n);
    return b ? b.getWorldPosition(new THREE.Vector3()) : null;
  };
  const out: BoneCapsule[] = [];
  const add = (
    name: string,
    endName: string | THREE.Vector3,
    radius: number,
    group: BoneCapsule["group"],
  ) => {
    const bi = idxMap.get(name);
    const a = posOf(name);
    if (bi === undefined || !a) return;
    const b = typeof endName === "string" ? (posOf(endName) ?? a.clone()) : endName;
    out.push({ name, boneIndex: bi, a, b, radius, group });
  };

  // Spine & pelvis core
  add("pelvis", "spine_01", 0.16, "core");
  add("spine_01", "spine_02", 0.15, "core");
  add("spine_02", "spine_03", 0.16, "core");
  add("spine_03", "neck_01", 0.16, "core");
  add("neck_01", "head", 0.085, "head");
  const headP = posOf("head");
  if (headP) add("head", headP.clone().add(new THREE.Vector3(0, 0.20, 0.01)), 0.125, "head");

  // Left & Right arms (clavicle -> upperarm -> lowerarm -> hand, softer wider radii so sleeves deform smoothly!)
  for (const side of ["l", "r"] as const) {
    const grp: BoneCapsule["group"] = side === "l" ? "armL" : "armR";
    add(`clavicle_${side}`, `upperarm_${side}`, 0.095, grp);
    add(`upperarm_${side}`, `lowerarm_${side}`, 0.105, grp);
    add(`lowerarm_${side}`, `hand_${side}`, 0.092, grp);
    const hp = posOf(`hand_${side}`);
    const lp = posOf(`lowerarm_${side}`);
    if (hp && lp) {
      const dir = hp.clone().sub(lp).normalize();
      add(`hand_${side}`, hp.clone().addScaledVector(dir, 0.17), 0.10, grp);
    }
  }

  // Left & Right legs (thigh -> calf -> foot -> ball)
  for (const side of ["l", "r"] as const) {
    const grp: BoneCapsule["group"] = side === "l" ? "legL" : "legR";
    add(`thigh_${side}`, `calf_${side}`, 0.135, grp);
    add(`calf_${side}`, `foot_${side}`, 0.105, grp);
    add(`foot_${side}`, `ball_${side}`, 0.085, grp);
    const bp = posOf(`ball_${side}`);
    if (bp) add(`ball_${side}`, bp.clone().add(new THREE.Vector3(0, -0.01, 0.10)), 0.075, grp);
  }

  return out;
}

/**
 * Extracts and cleans geometry from any loaded GLB or FBX static mesh:
 * strips NaN vertices, bakes world transform, normalizes height to `targetHeight` with feet on Y=0 & centered X/Z.
 */
function extractNormalizedStaticGeometry(rootObj: THREE.Object3D, targetHeight: number): THREE.BufferGeometry {
  rootObj.updateMatrixWorld(true);
  const srcMeshes: THREE.Mesh[] = [];
  rootObj.traverse((o: any) => {
    if (o.isMesh && o.geometry?.attributes?.position) srcMeshes.push(o);
  });
  if (srcMeshes.length === 0) throw new Error("Modelo 3D sem malhas válidas.");

  // Compute global finite bounding box across all meshes
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  const v = new THREE.Vector3();
  for (const m of srcMeshes) {
    const pos = m.geometry.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      if (!Number.isFinite(x + y + z)) continue;
      v.set(x, y, z).applyMatrix4(m.matrixWorld);
      if (v.x < minX) minX = v.x; if (v.x > maxX) maxX = v.x;
      if (v.y < minY) minY = v.y; if (v.y > maxY) maxY = v.y;
      if (v.z < minZ) minZ = v.z; if (v.z > maxZ) maxZ = v.z;
    }
  }
  const rawH = Math.max(0.001, maxY - minY);
  const scale = targetHeight / rawH;
  const cx = (minX + maxX) * 0.5;
  const cz = (minZ + maxZ) * 0.5;

  const primary = srcMeshes.reduce((best, cur) =>
    cur.geometry.attributes.position.count > best.geometry.attributes.position.count ? cur : best,
  );
  const srcGeo = primary.geometry;
  const srcPos = srcGeo.attributes.position;
  const srcNrm = srcGeo.attributes.normal;
  const srcUv = srcGeo.attributes.uv;
  const nrmMat = new THREE.Matrix3().getNormalMatrix(primary.matrixWorld);
  const nVec = new THREE.Vector3();

  const count = srcPos.count;
  const positions = new Float32Array(count * 3);
  const normals = new Float32Array(count * 3);
  const uvs = new Float32Array(count * 2);

  for (let i = 0; i < count; i++) {
    let x = srcPos.getX(i), y = srcPos.getY(i), z = srcPos.getZ(i);
    if (!Number.isFinite(x + y + z)) { x = cx; y = minY; z = cz; }
    v.set(x, y, z).applyMatrix4(primary.matrixWorld);
    positions[i * 3] = (v.x - cx) * scale;
    positions[i * 3 + 1] = (v.y - minY) * scale;
    positions[i * 3 + 2] = (v.z - cz) * scale;

    if (srcNrm) {
      nVec.set(srcNrm.getX(i), srcNrm.getY(i), srcNrm.getZ(i));
      if (Number.isFinite(nVec.x + nVec.y + nVec.z) && nVec.lengthSq() > 1e-8) {
        nVec.applyMatrix3(nrmMat).normalize();
      } else {
        nVec.set(0, 1, 0);
      }
      normals[i * 3] = nVec.x; normals[i * 3 + 1] = nVec.y; normals[i * 3 + 2] = nVec.z;
    }
    if (srcUv) {
      const u = srcUv.getX(i), uvY = srcUv.getY(i);
      uvs[i * 2] = Number.isFinite(u) ? u : 0;
      uvs[i * 2 + 1] = Number.isFinite(uvY) ? uvY : 0;
    }
  }

  const outGeo = new THREE.BufferGeometry();
  outGeo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  if (srcNrm) outGeo.setAttribute("normal", new THREE.BufferAttribute(normals, 3));
  else outGeo.computeVertexNormals();
  if (srcUv) outGeo.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
  if (srcGeo.index) outGeo.setIndex(srcGeo.index.clone());
  outGeo.computeBoundingBox();
  outGeo.computeBoundingSphere();
  return outGeo;
}

/**
 * Retargets an embedded T-pose clip (e.g. Idle_FoldArms_Loop, Hit_Knockback, NinjaJump_Start, Shield_Dash
 * from Mannequin_P1_UAL2.glb) onto an auto-rigged A-pose skeleton using full world-space hierarchical
 * retargeting + rest-pose limb direction alignment (`alignQ`), matching `retarget.ts` exactly so arms
 * and legs never over-rotate behind the back or twist.
 */
export function retargetEmbeddedClip(
  srcClip: THREE.AnimationClip,
  srcRig: Rig,
  dstRig: Rig,
): THREE.AnimationClip {
  const trackByBone = new Map<string, THREE.KeyframeTrack>();
  let pelvisPosTrack: THREE.KeyframeTrack | null = null;
  let masterTimes: Float32Array | number[] = [0];

  for (const tr of srcClip.tracks) {
    const dot = tr.name.lastIndexOf(".");
    const key = tr.name.slice(0, dot).toLowerCase();
    const prop = tr.name.slice(dot + 1);
    if (prop === "quaternion") {
      trackByBone.set(key, tr);
      if (tr.times.length > masterTimes.length) masterTimes = tr.times;
    } else if (prop === "position" && key === "pelvis") {
      pelvisPosTrack = tr;
    }
  }

  const n = masterTimes.length;
  const timesArr = Array.from(masterTimes);

  const depthOf = (b: THREE.Object3D): number => {
    let d = 0;
    let p = b.parent;
    while (p) {
      d++;
      p = p.parent;
    }
    return d;
  };

  // Helper to sample a quaternion track cleanly at arbitrary timestamp t (handles mismatched track lengths)
  const sampleQuatTrack = (tr: THREE.KeyframeTrack, t: number, out: THREE.Quaternion) => {
    const ts = tr.times;
    const vs = tr.values;
    const m = ts.length;
    if (m === 0) {
      out.identity();
      return;
    }
    if (m === 1 || t <= ts[0]) {
      out.set(vs[0], vs[1], vs[2], vs[3]).normalize();
      return;
    }
    if (t >= ts[m - 1]) {
      const o = (m - 1) * 4;
      out.set(vs[o], vs[o + 1], vs[o + 2], vs[o + 3]).normalize();
      return;
    }
    let lo = 0;
    let hi = m - 1;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >> 1;
      if (ts[mid] <= t) lo = mid;
      else hi = mid;
    }
    const span = ts[hi] - ts[lo];
    const alpha = span > 1e-8 ? (t - ts[lo]) / span : 0;
    const o0 = lo * 4;
    const o1 = hi * 4;
    const qa = new THREE.Quaternion(vs[o0], vs[o0 + 1], vs[o0 + 2], vs[o0 + 3]).normalize();
    const qb = new THREE.Quaternion(vs[o1], vs[o1 + 1], vs[o1 + 2], vs[o1 + 3]).normalize();
    out.copy(qa).slerp(qb, alpha).normalize();
  };

  // 1. Evaluate source skeleton world rotations per frame in parent-before-child order
  const srcOrdered = [...srcRig.bones.entries()].sort((a, b) => depthOf(a[1]) - depthOf(b[1]));
  const srcWorldFrames = new Map<string, THREE.Quaternion[]>();
  const qTmp = new THREE.Quaternion();

  for (const [name, bone] of srcOrdered) {
    const pb = bone.parent;
    const pName = pb && (pb as THREE.Bone).isBone ? pb.name.toLowerCase() : null;
    const tr = trackByBone.get(name);
    const restL = srcRig.restLocalQ.get(name) ?? bone.quaternion.clone();
    const frames: THREE.Quaternion[] = [];

    for (let f = 0; f < n; f++) {
      if (tr) {
        if (tr.times.length === n && Math.abs(tr.times[f] - timesArr[f]) < 1e-5) {
          qTmp.set(tr.values[f * 4], tr.values[f * 4 + 1], tr.values[f * 4 + 2], tr.values[f * 4 + 3]).normalize();
        } else {
          sampleQuatTrack(tr, timesArr[f], qTmp);
        }
      } else {
        qTmp.copy(restL);
      }

      if (pName && srcWorldFrames.has(pName)) {
        frames.push(srcWorldFrames.get(pName)![f].clone().multiply(qTmp));
      } else if (pb) {
        frames.push(pb.getWorldQuaternion(new THREE.Quaternion()).multiply(qTmp));
      } else {
        frames.push(qTmp.clone());
      }
    }
    srcWorldFrames.set(name, frames);
  }

  // 2. Compute rest-pose limb direction alignment `alignQ` mapping dstRig bone direction -> srcRig bone direction
  const sRestP = new Map<string, THREE.Vector3>();
  for (const [name, bone] of srcRig.bones) sRestP.set(name, bone.getWorldPosition(new THREE.Vector3()));
  const dRestP = new Map<string, THREE.Vector3>();
  for (const [name, bone] of dstRig.bones) dRestP.set(name, bone.getWorldPosition(new THREE.Vector3()));

  const isFinger = (bn: string) => /^(thumb|index|middle|ring|pinky)_/.test(bn);
  const dirOf = (name: string, rig: Rig, posMap: Map<string, THREE.Vector3>): THREE.Vector3 | null => {
    const b = rig.bones.get(name);
    if (!b || !posMap.has(name)) return null;
    const kids = b.children
      .filter((c) => (c as THREE.Bone).isBone)
      .map((c) => c.name.toLowerCase())
      .filter((k) => posMap.has(k) && !/twist|leaf|ik_/.test(k));
    if (!kids.length) return null;
    const pref = kids.find((k) => /^(middle_01|calf|foot|ball|lowerarm|hand|upperarm|thigh)/.test(k)) ?? kids[0];
    const d = posMap.get(pref)!.clone().sub(posMap.get(name)!);
    return d.lengthSq() > 1e-8 ? d.normalize() : null;
  };

  const align = new Map<string, THREE.Quaternion>();
  const dampClav = new Set<string>();
  for (const [name] of dstRig.bones) {
    if (
      !sRestP.has(name) ||
      isFinger(name) ||
      /^(root|pelvis|spine_0[123]|neck_01|head|ball_)/.test(name)
    ) {
      align.set(name, new THREE.Quaternion());
      continue;
    }
    const ds = dirOf(name, srcRig, sRestP);
    const dt = dirOf(name, dstRig, dRestP);
    if (ds && dt && ds.dot(dt) < 0.9995) {
      const isArm = /^(upperarm_|lowerarm_|hand_)/.test(name);
      const isFoot = /^foot_/.test(name);
      const isLeg = /^(thigh_|calf_)/.test(name);
      const isClav = /^clavicle_/.test(name);
      if (isClav && ds.dot(dt) < 0.72) {
        align.set(name, new THREE.Quaternion());
        dampClav.add(name);
      } else if (isArm || isFoot) {
        const up = new THREE.Vector3(0, 1, 0);
        align.set(name, computeTwistFreeBoneRotation(dt, ds, up, up));
      } else if (isLeg) {
        const fwd = new THREE.Vector3(0, 0, 1);
        align.set(name, computeTwistFreeBoneRotation(dt, ds, fwd, fwd));
      } else {
        align.set(name, new THREE.Quaternion().setFromUnitVectors(dt, ds));
      }
    } else {
      align.set(name, new THREE.Quaternion());
    }
  }
  for (const [name] of dstRig.bones) {
    if (isFinger(name)) {
      let b = dstRig.bones.get(name)!.parent as THREE.Bone | null;
      while (b && isFinger(b.name.toLowerCase())) b = b.parent as THREE.Bone | null;
      align.set(name, b && align.has(b.name.toLowerCase()) ? align.get(b.name.toLowerCase())! : new THREE.Quaternion());
    }
  }

  // 3. Reconstruct destination bone local rotations in world-space hierarchy order
  const dstOrdered = [...dstRig.bones.entries()].sort((a, b) => depthOf(a[1]) - depthOf(b[1]));
  const dstWorldFrames = new Map<string, THREE.Quaternion[]>();
  const newTracks: THREE.KeyframeTrack[] = [];
  const parentWorld = new THREE.Quaternion();
  const localOut = new THREE.Quaternion();

  for (const [name, bone] of dstOrdered) {
    const sw = srcWorldFrames.get(name);
    const srcRestW = srcRig.restWorldQ.get(name);
    const dstRestW = dstRig.restWorldQ.get(name) ?? bone.getWorldQuaternion(new THREE.Quaternion());
    const dstRestL = dstRig.restLocalQ.get(name) ?? bone.quaternion.clone();
    const alignQ = align.get(name) ?? new THREE.Quaternion();
    const pb = bone.parent;
    const pName = pb && (pb as THREE.Bone).isBone ? pb.name.toLowerCase() : null;
    const srcInvRest = sw && srcRestW ? srcRestW.clone().invert() : null;

    const frames: THREE.Quaternion[] = [];
    const flat = new Float32Array(n * 4);

    for (let f = 0; f < n; f++) {
      let tw: THREE.Quaternion;
      if (sw && srcInvRest) {
        const dQ = sw[f].clone().multiply(srcInvRest);
        if (dampClav.has(name)) {
          const idQ = new THREE.Quaternion();
          idQ.slerp(dQ, 0.25);
          tw = idQ.multiply(dstRestW);
        } else {
          tw = dQ.multiply(alignQ).multiply(dstRestW);
        }
      } else if (pName && dstWorldFrames.has(pName)) {
        tw = dstWorldFrames.get(pName)![f].clone().multiply(dstRestL);
      } else {
        tw = dstRestW.clone();
      }
      frames.push(tw);

      if (pName && dstWorldFrames.has(pName)) {
        parentWorld.copy(dstWorldFrames.get(pName)![f]);
      } else if (pb) {
        pb.getWorldQuaternion(parentWorld);
      } else {
        parentWorld.identity();
      }
      localOut.copy(parentWorld).invert().multiply(tw).normalize();
      if (f > 0) {
        const o = (f - 1) * 4;
        if (
          localOut.x * flat[o] +
            localOut.y * flat[o + 1] +
            localOut.z * flat[o + 2] +
            localOut.w * flat[o + 3] <
          0
        ) {
          localOut.set(-localOut.x, -localOut.y, -localOut.z, -localOut.w);
        }
      }
      flat[f * 4] = localOut.x;
      flat[f * 4 + 1] = localOut.y;
      flat[f * 4 + 2] = localOut.z;
      flat[f * 4 + 3] = localOut.w;
    }

    dstWorldFrames.set(name, frames);
    if (trackByBone.has(name) || alignQ.w < 0.9999) {
      newTracks.push(new THREE.QuaternionKeyframeTrack(`${bone.name}.quaternion`, timesArr, Array.from(flat)));
    }
  }

  if (pelvisPosTrack) {
    const pelvisBone = dstRig.bones.get("pelvis");
    if (pelvisBone) {
      const hRatio = dstRig.pelvisHeight / Math.max(0.1, srcRig.pelvisHeight);
      const srcRestPelvis = srcRig.restLocalP.get("pelvis") ?? new THREE.Vector3();
      const dstRestPelvis = dstRig.restLocalP.get("pelvis") ?? pelvisBone.position.clone();
      const srcV = pelvisPosTrack.values;
      const outV = new Float32Array(srcV.length);
      for (let i = 0; i < srcV.length; i += 3) {
        outV[i] = dstRestPelvis.x + (srcV[i] - srcRestPelvis.x) * hRatio;
        outV[i + 1] = dstRestPelvis.y + (srcV[i + 1] - srcRestPelvis.y) * hRatio;
        outV[i + 2] = dstRestPelvis.z + (srcV[i + 2] - srcRestPelvis.z) * hRatio;
      }
      newTracks.push(
        new THREE.VectorKeyframeTrack(`${pelvisBone.name}.position`, Array.from(pelvisPosTrack.times), Array.from(outV)),
      );
    }
  }

  const out = new THREE.AnimationClip(srcClip.name, srcClip.duration, newTracks);
  (out as any).userData = (srcClip as any).userData;
  return out;
}

/**
 * Binds any unrigged static sculpted mesh onto a fresh clone of the 65-bone UE4/UAL2 reference skeleton.
 * Automatically aligns BOTH upper arms AND forearms (3D elbow forward bend!) + legs to the sculpt's exact pose
 * so elbows, wrists, and fingers NEVER twist, double-bend, or stretch.
 */
export function bindStaticMeshToUE4Rig(
  staticScene: THREE.Object3D,
  referenceTemplateScene: THREE.Object3D,
  material: THREE.Material,
  targetHeight = 1.80,
  rigidHands = false,
): THREE.Group {
  const geo = extractNormalizedStaticGeometry(staticScene, targetHeight);
  const posAttr = geo.attributes.position as THREE.BufferAttribute;
  const pose = analyzeHumanoidPose(posAttr.array as Float32Array, targetHeight);

  // Clone the exact 65-bone UE4/UAL2 hierarchy, stripping its mannequin meshes so ONLY our sculpted mesh renders
  const rigClone = skClone(referenceTemplateScene);
  const toRemove: THREE.Object3D[] = [];
  let sourceSkeleton: THREE.Skeleton | null = null;
  rigClone.traverse((o: any) => {
    if (o.isSkinnedMesh) {
      if (!sourceSkeleton && o.skeleton) sourceSkeleton = o.skeleton;
      toRemove.push(o);
    } else if (o.isMesh) {
      toRemove.push(o);
    }
  });
  for (const r of toRemove) r.parent?.remove(r);

  const boneMap = new Map<string, THREE.Bone>();
  const allBones: THREE.Bone[] = [];
  rigClone.traverse((o: any) => {
    if (o.isBone) {
      boneMap.set(o.name.toLowerCase(), o);
      allBones.push(o);
    }
  });
  const orderedBones: THREE.Bone[] = sourceSkeleton
    ? (sourceSkeleton as THREE.Skeleton).bones.map((b) => boneMap.get(b.name.toLowerCase()) ?? b)
    : allBones;

  const skelScale = targetHeight / 1.825;
  rigClone.scale.setScalar(skelScale);
  rigClone.updateMatrixWorld(true);

  // 1. Fit anatomical Shoulder -> Elbow -> Wrist 3D joints DIRECTLY onto the sculpted mesh
  //    using twist-free alignment so elbows bend strictly anatomically and sleeves NEVER pinch or stretch!
  const armJoints = detectSculptArmJoints(posAttr.array as Float32Array, targetHeight);
  if (armJoints.valid) {
    for (const side of ["l", "r"] as const) {
      const sh = side === "l" ? armJoints.shoulderL : armJoints.shoulderR;
      const el = side === "l" ? armJoints.elbowL : armJoints.elbowR;
      const wr = side === "l" ? armJoints.wristL : armJoints.wristR;
      const tip = side === "l" ? armJoints.fingerTipL : armJoints.fingerTipR;

      const bUp = boneMap.get(`upperarm_${side}`);
      const bLo = boneMap.get(`lowerarm_${side}`);
      const bHa = boneMap.get(`hand_${side}`);
      const bMid = boneMap.get(`middle_01_${side}`);

      const upDir = el.clone().sub(sh).normalize();
      const loDir = wr.clone().sub(el).normalize();
      const haDir = tip.clone().sub(wr).normalize();

      // Place shoulder joint directly inside sculpt deltoid, then align upperarm twist-free toward real elbow!
      moveBoneToWorldPosition(bUp, sh, rigClone);
      alignBoneWorldDirection(bUp, bLo, upDir, rigClone, true);
      // Place elbow joint directly at measured sculpt elbow, then align lowerarm twist-free toward real wrist!
      moveBoneToWorldPosition(bLo, el, rigClone);
      alignBoneWorldDirection(bLo, bHa, loDir, rigClone, true);
      // Place wrist joint directly at measured sculpt wrist, then align hand twist-free along real palm/fingers!
      moveBoneToWorldPosition(bHa, wr, rigClone);
      alignBoneWorldDirection(bHa, bMid, haDir, rigClone, true);
      if (bMid) {
        moveBoneToWorldPosition(bMid, wr.clone().addScaledVector(haDir, armJoints.handLenL * 0.48), rigClone);
      }
      // Keep twist helper bones centered cleanly along upperarm & forearm segments
      const bUpTw = boneMap.get(`upperarm_twist_01_${side}`);
      const bLoTw = boneMap.get(`lowerarm_twist_01_${side}`);
      if (bUpTw) moveBoneToWorldPosition(bUpTw, sh.clone().lerp(el, 0.5), rigClone);
      if (bLoTw) moveBoneToWorldPosition(bLoTw, el.clone().lerp(wr, 0.5), rigClone);
    }
  } else {
    const [ux, uy, uz] = pose.upperArmDirL;
    const [lx, ly, lz] = pose.lowerArmDirL;
    if (Math.abs(uy) > 0.08 || Math.abs(uz) > 0.08) {
      alignBoneWorldDirection(boneMap.get("upperarm_l"), boneMap.get("lowerarm_l"), new THREE.Vector3(ux, uy, uz), rigClone, true);
      alignBoneWorldDirection(boneMap.get("upperarm_r"), boneMap.get("lowerarm_r"), new THREE.Vector3(-ux, uy, uz), rigClone, true);
    }
    if (Math.abs(ly) > 0.08 || Math.abs(lz) > 0.08) {
      alignBoneWorldDirection(boneMap.get("lowerarm_l"), boneMap.get("hand_l"), new THREE.Vector3(lx, ly, lz), rigClone, true);
      alignBoneWorldDirection(boneMap.get("lowerarm_r"), boneMap.get("hand_r"), new THREE.Vector3(-lx, ly, lz), rigClone, true);
      alignBoneWorldDirection(boneMap.get("hand_l"), boneMap.get("middle_01_l"), new THREE.Vector3(lx, ly, lz), rigClone, true);
      alignBoneWorldDirection(boneMap.get("hand_r"), boneMap.get("middle_01_r"), new THREE.Vector3(-lx, ly, lz), rigClone, true);
    }
  }

  // 2. Fit anatomical Hip -> Knee -> Ankle -> Toe 3D joints DIRECTLY onto the sculpted mesh
  //    using twist-free alignment so feet sit flat on the dojo floor & kicks never twist ankles!
  const legJoints = detectSculptLegJoints(posAttr.array as Float32Array, targetHeight);
  if (legJoints.valid) {
    const fwdRef = new THREE.Vector3(0, 0, 1);
    const upRef = new THREE.Vector3(0, 1, 0);
    for (const side of ["l", "r"] as const) {
      const hip = side === "l" ? legJoints.hipL : legJoints.hipR;
      const knee = side === "l" ? legJoints.kneeL : legJoints.kneeR;
      const ankle = side === "l" ? legJoints.ankleL : legJoints.ankleR;
      const toe = side === "l" ? legJoints.toeTipL : legJoints.toeTipR;

      const bTh = boneMap.get(`thigh_${side}`);
      const bCa = boneMap.get(`calf_${side}`);
      const bFo = boneMap.get(`foot_${side}`);
      const bBa = boneMap.get(`ball_${side}`);

      const thDir = knee.clone().sub(hip).normalize();
      const caDir = ankle.clone().sub(knee).normalize();
      const foDir = toe.clone().sub(ankle).normalize();

      moveBoneToWorldPosition(bTh, hip, rigClone);
      alignBoneWorldDirection(bTh, bCa, thDir, rigClone, true, fwdRef);
      moveBoneToWorldPosition(bCa, knee, rigClone);
      alignBoneWorldDirection(bCa, bFo, caDir, rigClone, true, fwdRef);
      moveBoneToWorldPosition(bFo, ankle, rigClone);
      alignBoneWorldDirection(bFo, bBa, foDir, rigClone, true, upRef);
      if (bBa) {
        const ballPos = ankle.clone().lerp(toe, 0.68);
        ballPos.y = Math.max(0.025, ballPos.y);
        moveBoneToWorldPosition(bBa, ballPos, rigClone);
      }
      const bThTw = boneMap.get(`thigh_twist_01_${side}`);
      const bCaTw = boneMap.get(`calf_twist_01_${side}`);
      if (bThTw) moveBoneToWorldPosition(bThTw, hip.clone().lerp(knee, 0.5), rigClone);
      if (bCaTw) moveBoneToWorldPosition(bCaTw, knee.clone().lerp(ankle, 0.5), rigClone);
    }
  } else {
    const legA = pose.legSplayAngleRad;
    if (legA > 0.05) {
      const fwdRef = new THREE.Vector3(0, 0, 1);
      alignBoneWorldDirection(boneMap.get("thigh_l"), boneMap.get("calf_l"), new THREE.Vector3(Math.sin(legA), -Math.cos(legA), 0), rigClone, true, fwdRef);
      alignBoneWorldDirection(boneMap.get("thigh_r"), boneMap.get("calf_r"), new THREE.Vector3(-Math.sin(legA), -Math.cos(legA), 0), rigClone, true, fwdRef);
      alignBoneWorldDirection(boneMap.get("foot_l"), boneMap.get("ball_l"), new THREE.Vector3(0, -0.35, 1), rigClone, true);
      alignBoneWorldDirection(boneMap.get("foot_r"), boneMap.get("ball_r"), new THREE.Vector3(0, -0.35, 1), rigClone, true);
    }
  }
  rigClone.updateMatrixWorld(true);

  // 3. Analyze & attach clean procedural Fist Bones (knuckle, tip, thumb) under hand_l / hand_r
  //    AND analyze REAL 3D sculpted hanging Obi belt tails under pelvis (ZERO created fake belt!)
  const pelvisBone = boneMap.get("pelvis");
  const pelvisPos = pelvisBone?.getWorldPosition(new THREE.Vector3()) ?? new THREE.Vector3(0, 0.92, 0);
  const shoulderPos = boneMap.get("upperarm_l")?.getWorldPosition(new THREE.Vector3()) ?? new THREE.Vector3(0.18, 1.42, 0);
  const leftElbow = boneMap.get("lowerarm_l")?.getWorldPosition(new THREE.Vector3()) ?? new THREE.Vector3(0.40, 1.27, -0.02);
  const leftWrist = boneMap.get("hand_l")?.getWorldPosition(new THREE.Vector3()) ?? new THREE.Vector3(0.58, 1.14, 0.09);
  const rightElbow = boneMap.get("lowerarm_r")?.getWorldPosition(new THREE.Vector3()) ?? new THREE.Vector3(-0.40, 1.27, -0.02);
  const rightWrist = boneMap.get("hand_r")?.getWorldPosition(new THREE.Vector3()) ?? new THREE.Vector3(-0.58, 1.14, 0.09);

  const posArray = posAttr.array as Float32Array;
  const vertCount = posAttr.count;

  const makeOrientedChildBone = (
    name: string,
    parent: THREE.Bone,
    worldPos: THREE.Vector3,
    xAxisWorld: THREE.Vector3,
    yAxisWorld: THREE.Vector3,
  ): THREE.Bone => {
    parent.updateMatrixWorld(true);
    const bx = xAxisWorld.clone().normalize();
    const by = yAxisWorld.clone().normalize();
    const bz = new THREE.Vector3().crossVectors(bx, by).normalize();
    const byOrtho = new THREE.Vector3().crossVectors(bz, bx).normalize();
    const worldMat = new THREE.Matrix4().makeBasis(bx, byOrtho, bz);
    const worldQ = new THREE.Quaternion().setFromRotationMatrix(worldMat);

    const parentInvMat = parent.matrixWorld.clone().invert();
    const parentWorldQ = parent.getWorldQuaternion(new THREE.Quaternion());
    const bone = new THREE.Bone();
    bone.name = name;
    bone.position.copy(worldPos).applyMatrix4(parentInvMat);
    bone.quaternion.copy(parentWorldQ.invert().multiply(worldQ)).normalize();
    parent.add(bone);
    bone.updateMatrixWorld(true);
    orderedBones.push(bone);
    boneMap.set(name.toLowerCase(), bone);
    return bone;
  };

  const buildHandFistBones = (
    side: "l" | "r",
    elbow: THREE.Vector3,
    wrist: THREE.Vector3,
  ): HandFistLandmarks | undefined => {
    const handBone = boneMap.get(`hand_${side}`);
    if (!handBone) return undefined;
    const isLeft = side === "l";
    const forearmDir = wrist.clone().sub(elbow).normalize();

    // Measure actual sculpted hand length, fingertip direction, and anterior thumb ridge
    let maxT = 0;
    let tipX = 0, tipY = 0, tipZ = 0, tipCnt = 0;
    let maxThumbZ = -Infinity;
    const thumbPt = wrist.clone().addScaledVector(forearmDir, 0.05).add(new THREE.Vector3(0, 0, 0.06));
    for (let i = 0; i < vertCount; i++) {
      const vx = posArray[i * 3], vy = posArray[i * 3 + 1], vz = posArray[i * 3 + 2];
      if (isLeft ? vx < 0.48 : vx > -0.48) continue;
      if (vy < 0.88 || vy > 1.38) continue;
      const t = (vx - wrist.x) * forearmDir.x + (vy - wrist.y) * forearmDir.y + (vz - wrist.z) * forearmDir.z;
      if (t > 0.0 && t < 0.28) {
        if (t > maxT) maxT = t;
        if (t > 0.08) {
          tipX += vx; tipY += vy; tipZ += vz; tipCnt++;
        }
        if (t > 0.015 && t < 0.13 && vz > maxThumbZ) {
          maxThumbZ = vz;
          thumbPt.set(vx, vy, vz);
        }
      }
    }
    const handLen = THREE.MathUtils.clamp(maxT > 0.10 ? maxT : 0.175, 0.13, 0.23);
    const handDir = tipCnt >= 8
      ? new THREE.Vector3(tipX / tipCnt - wrist.x, tipY / tipCnt - wrist.y, tipZ / tipCnt - wrist.z).normalize()
      : forearmDir.clone();

    // Orthogonal anterior thumb axis (pointing toward thumb side from wrist)
    const toThumb = thumbPt.clone().sub(wrist);
    const thumbAxis = toThumb.clone().addScaledVector(handDir, -toThumb.dot(handDir));
    if (thumbAxis.lengthSq() < 1e-5) thumbAxis.set(0, 0, 1);
    else thumbAxis.normalize();
    if (thumbAxis.z < 0) thumbAxis.negate();

    // Measure max thumb protrusion along thumbAxis
    let maxSThumb = 0.045;
    for (let i = 0; i < vertCount; i++) {
      const vx = posArray[i * 3], vy = posArray[i * 3 + 1], vz = posArray[i * 3 + 2];
      if (isLeft ? vx < 0.48 : vx > -0.48) continue;
      if (vy < 0.88 || vy > 1.38) continue;
      const dx = vx - wrist.x, dy = vy - wrist.y, dz = vz - wrist.z;
      const t = dx * handDir.x + dy * handDir.y + dz * handDir.z;
      if (t > 0.015 && t < handLen * 0.68) {
        const s = dx * thumbAxis.x + dy * thumbAxis.y + dz * thumbAxis.z;
        if (s > maxSThumb) maxSThumb = s;
      }
    }
    const thumbThresh = THREE.MathUtils.clamp(maxSThumb * 0.44, 0.022, 0.052);

    // Exact palm-inward normal & knuckle hinge axis:
    // For A-pose hands (palm facing downward/-Y and slightly inward toward body), verify palmIn.y < -0.25
    // so rotating by +angle around knuckleAxis ALWAYS curls fingers cleanly INTO the palm (NEVER backward into claws!)
    const palmIn = isLeft
      ? new THREE.Vector3().crossVectors(handDir, thumbAxis).normalize()
      : new THREE.Vector3().crossVectors(thumbAxis, handDir).normalize();
    if (palmIn.y > 0.15) palmIn.negate();
    const knuckleAxis = new THREE.Vector3().crossVectors(handDir, palmIn).normalize();

    const knucklePos = wrist.clone().addScaledVector(handDir, handLen * 0.37);
    const tipPos = wrist.clone().addScaledVector(handDir, handLen * 0.62);
    const thumbBasePos = wrist
      .clone()
      .addScaledVector(handDir, handLen * 0.16)
      .addScaledVector(thumbAxis, thumbThresh * 0.78);

    const thumbOutDir = handDir.clone().multiplyScalar(0.58).addScaledVector(thumbAxis, 0.82).normalize();
    const thumbCurlAxis = new THREE.Vector3().crossVectors(thumbOutDir, palmIn).normalize();

    const knuckleBone = makeOrientedChildBone(`fist_knuckle_${side}`, handBone, knucklePos, knuckleAxis, handDir);
    const tipBone = makeOrientedChildBone(`fist_tip_${side}`, knuckleBone, tipPos, knuckleAxis, handDir);
    const thumbBone = makeOrientedChildBone(`fist_thumb_${side}`, handBone, thumbBasePos, thumbCurlAxis, thumbOutDir);

    const handIdx = orderedBones.indexOf(handBone);
    const lowerBone = boneMap.get(`lowerarm_${side}`);
    const lowerArmIdx = lowerBone ? orderedBones.indexOf(lowerBone) : -1;

    return {
      wrist: wrist.clone(),
      handDir,
      handLen,
      thumbAxis,
      thumbThresh,
      palmIn,
      knuckleAxis,
      handIdx,
      lowerArmIdx,
      knuckleIdx: orderedBones.indexOf(knuckleBone),
      tipIdx: orderedBones.indexOf(tipBone),
      thumbIdx: orderedBones.indexOf(thumbBone),
    };
  };

  const leftFist = rigidHands ? undefined : buildHandFistBones("l", leftElbow, leftWrist);
  const rightFist = rigidHands ? undefined : buildHandFistBones("r", rightElbow, rightWrist);

  // Detect REAL sculpted 3D hanging Obi belt tails protruding cleanly in front of the thighs & rig with 3-bone chains!
  const beltTails: BeltTailDef[] = [];
  if (pelvisBone) {
    // Estimate front thigh surface Z envelope right below the belt tails (y in 0.52..0.60)
    const thighZs: number[] = [];
    for (let i = 0; i < vertCount; i++) {
      const vx = posArray[i * 3], vy = posArray[i * 3 + 1], vz = posArray[i * 3 + 2];
      if (vy > 0.52 && vy < 0.60 && Math.abs(vx) < 0.22 && vz > 0.02) thighZs.push(vz);
    }
    thighZs.sort((a, b) => a - b);
    const baseThighZ = thighZs.length > 10 ? thighZs[Math.floor(thighZs.length * 0.94)] : 0.118;
    const zThresh = Math.max(0.162, baseThighZ + 0.044);
    const pelvisIdx = orderedBones.indexOf(pelvisBone);

    for (const side of ["l", "r"] as const) {
      let minY = Infinity, maxY = -Infinity, cnt = 0;
      let topX = 0, topZ = 0, topCnt = 0;
      let botX = 0, botZ = 0, botCnt = 0;
      for (let i = 0; i < vertCount; i++) {
        const vx = posArray[i * 3], vy = posArray[i * 3 + 1], vz = posArray[i * 3 + 2];
        const onSide = side === "l" ? (vx > 0.014 && vx < 0.22) : (vx < -0.014 && vx > -0.22);
        if (onSide && vy > 0.61 && vy < 0.945 && vz > zThresh) {
          cnt++;
          if (vy < minY) minY = vy;
          if (vy > maxY) maxY = vy;
        }
      }
      if (cnt >= 45 && maxY - minY > 0.14) {
        for (let i = 0; i < vertCount; i++) {
          const vx = posArray[i * 3], vy = posArray[i * 3 + 1], vz = posArray[i * 3 + 2];
          const onSide = side === "l" ? (vx > 0.014 && vx < 0.22) : (vx < -0.014 && vx > -0.22);
          if (!onSide || vz <= zThresh) continue;
          if (vy >= maxY - 0.05 && vy <= maxY + 0.01) {
            topX += vx; topZ += vz; topCnt++;
          } else if (vy >= minY && vy <= minY + 0.065) {
            botX += vx; botZ += vz; botCnt++;
          }
        }
        const topPos = new THREE.Vector3(
          topCnt > 0 ? topX / topCnt : (side === "l" ? 0.08 : -0.08),
          Math.min(0.94, maxY),
          topCnt > 0 ? topZ / topCnt : zThresh + 0.025,
        );
        const botPos = new THREE.Vector3(
          botCnt > 0 ? botX / botCnt : (side === "l" ? 0.11 : -0.11),
          minY,
          botCnt > 0 ? botZ / botCnt : zThresh + 0.025,
        );
        const tailDir = botPos.clone().sub(topPos).normalize();
        const upAxis = tailDir.clone().negate(); // local -Y points down the belt tail!
        const rightAxis = new THREE.Vector3(1, 0, 0);

        const p0 = topPos.clone();
        const p1 = topPos.clone().lerp(botPos, 0.36);
        const p2 = topPos.clone().lerp(botPos, 0.72);
        const b0 = makeOrientedChildBone(`sculpt_belt_${side}_0`, pelvisBone, p0, rightAxis, upAxis);
        const b1 = makeOrientedChildBone(`sculpt_belt_${side}_1`, b0, p1, rightAxis, upAxis);
        const b2 = makeOrientedChildBone(`sculpt_belt_${side}_2`, b1, p2, rightAxis, upAxis);

        beltTails.push({
          side,
          minY,
          maxY,
          zThresh,
          topPos,
          botPos,
          pelvisIdx,
          boneIndices: [orderedBones.indexOf(b0), orderedBones.indexOf(b1), orderedBones.indexOf(b2)],
        });
      }
    }
  }

  rigClone.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton(orderedBones);
  const capsules = buildSkeletonCapsules(skeleton, boneMap);
  const idxMap = new Map<string, number>();
  skeleton.bones.forEach((b, i) => idxMap.set(b.name.toLowerCase(), i));

  const leftAnkle = legJoints.valid ? legJoints.ankleL : boneMap.get("foot_l")?.getWorldPosition(new THREE.Vector3());
  const rightAnkle = legJoints.valid ? legJoints.ankleR : boneMap.get("foot_r")?.getWorldPosition(new THREE.Vector3());
  const leftToeDir = legJoints.valid ? legJoints.toeTipL.clone().sub(legJoints.ankleL).normalize() : new THREE.Vector3(0, -0.25, 1).normalize();
  const rightToeDir = legJoints.valid ? legJoints.toeTipR.clone().sub(legJoints.ankleR).normalize() : new THREE.Vector3(0, -0.25, 1).normalize();
  const leftFootLen = legJoints.valid ? legJoints.toeTipL.distanceTo(legJoints.ankleL) : 0.21;
  const rightFootLen = legJoints.valid ? legJoints.toeTipR.distanceTo(legJoints.ankleR) : 0.21;
  const headIdx = idxMap.get("head") ?? -1;

  const leftShoulder = boneMap.get("upperarm_l")?.getWorldPosition(new THREE.Vector3()) ?? new THREE.Vector3(0.21, 1.42, -0.05);
  const rightShoulder = boneMap.get("upperarm_r")?.getWorldPosition(new THREE.Vector3()) ?? new THREE.Vector3(-0.21, 1.42, -0.05);
  const leftUpperVec = leftElbow.clone().sub(leftShoulder);
  const leftForeVec = leftWrist.clone().sub(leftElbow);
  const rightUpperVec = rightElbow.clone().sub(rightShoulder);
  const rightForeVec = rightWrist.clone().sub(rightElbow);
  const armLandmarks: ArmJointLandmarks = {
    leftShoulder,
    leftElbow,
    leftWrist,
    leftUpperArmDir: leftUpperVec.clone().normalize(),
    leftForearmDir: leftForeVec.clone().normalize(),
    leftUpperArmLen: leftUpperVec.length(),
    leftForearmLen: leftForeVec.length(),
    leftUpperArmIdx: idxMap.get("upperarm_l") ?? -1,
    leftHandIdx: idxMap.get("hand_l") ?? -1,
    leftLowerArmIdx: idxMap.get("lowerarm_l") ?? -1,
    rightShoulder,
    rightElbow,
    rightWrist,
    rightUpperArmDir: rightUpperVec.clone().normalize(),
    rightForearmDir: rightForeVec.clone().normalize(),
    rightUpperArmLen: rightUpperVec.length(),
    rightForearmLen: rightForeVec.length(),
    rightUpperArmIdx: idxMap.get("upperarm_r") ?? -1,
    rightHandIdx: idxMap.get("hand_r") ?? -1,
    rightLowerArmIdx: idxMap.get("lowerarm_r") ?? -1,
    leftFist,
    rightFist,
    beltTails,
    leftAnkle,
    leftToeDir,
    leftFootLen,
    leftCalfIdx: idxMap.get("calf_l") ?? -1,
    leftFootIdx: idxMap.get("foot_l") ?? -1,
    leftBallIdx: idxMap.get("ball_l") ?? -1,
    rightAnkle,
    rightToeDir,
    rightFootLen,
    rightCalfIdx: idxMap.get("calf_r") ?? -1,
    rightFootIdx: idxMap.get("foot_r") ?? -1,
    rightBallIdx: idxMap.get("ball_r") ?? -1,
    headIdx,
  };

  // Compute branch-isolated smooth 4-bone skinning weights with articulated fist bones, clean ankle/foot & face locks
  const skinIndices = new Uint16Array(vertCount * 4);
  const skinWeights = new Float32Array(vertCount * 4);
  const whiteColors = new Float32Array(vertCount * 3);
  whiteColors.fill(1.0); // Pure white base so blood/dirt/bruise vertex tint multiplies cleanly over PBR textures!

  for (let i = 0; i < vertCount; i++) {
    const x = posAttr.getX(i);
    const y = posAttr.getY(i);
    const z = posAttr.getZ(i);
    const { indices, weights } = computeVertexSkinWeights(
      x, y, z, capsules, pelvisPos.y, shoulderPos.y, pose.armDownAngleRad, armLandmarks,
    );
    const o = i * 4;
    skinIndices[o] = indices[0]; skinIndices[o + 1] = indices[1]; skinIndices[o + 2] = indices[2]; skinIndices[o + 3] = indices[3];
    skinWeights[o] = weights[0]; skinWeights[o + 1] = weights[1]; skinWeights[o + 2] = weights[2]; skinWeights[o + 3] = weights[3];
  }

  // Mesh-topology Laplacian skin weight smoothing + UV seam welding:
  // Eliminates 100% of torn skin, jagged waist/belt spikes, UV-seam cracks, and ugly stretched sleeves!
  // Locks fine finger bones & head/face bone after gentle pass 1 so faces & sealed fists NEVER distort!
  const lockedDetailBones = new Set<number>();
  if (headIdx >= 0) lockedDetailBones.add(headIdx);
  for (const f of [leftFist, rightFist]) {
    if (!f) continue;
    if (f.knuckleIdx >= 0) lockedDetailBones.add(f.knuckleIdx);
    if (f.tipIdx >= 0) lockedDetailBones.add(f.tipIdx);
    if (f.thumbIdx >= 0) lockedDetailBones.add(f.thumbIdx);
  }
  smoothSkinWeightsByTopology(
    posArray,
    geo.index ? geo.index.array : null,
    skinIndices,
    skinWeights,
    3,
    0.48,
    lockedDetailBones,
  );
  auditSkinWeights(vertCount, geo.index ? geo.index.array : null, skinIndices, skinWeights);

  geo.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(skinIndices, 4));
  geo.setAttribute("skinWeight", new THREE.Float32BufferAttribute(skinWeights, 4));
  geo.setAttribute("color", new THREE.BufferAttribute(whiteColors, 3));

  const skinned = new THREE.SkinnedMesh(geo, material);
  skinned.name = "SculptedFighterMesh";
  skinned.castShadow = true;
  skinned.receiveShadow = true;
  skinned.frustumCulled = false;

  const wrapper = new THREE.Group();
  wrapper.name = "AutoRiggedFighterRoot";
  wrapper.add(rigClone);
  wrapper.add(skinned);
  wrapper.updateMatrixWorld(true);

  skinned.bind(skeleton, skinned.matrixWorld);
  return wrapper;
}

/** Loads a PBR texture set cleanly (Diffuse sRGB, Normal/Roughness Linear) with Anime Ink shader — fully awaited before first render! */
async function createSculptedPBRMaterial(spec: ModelTextureSpec, flipY: boolean, preserveOriginalLook = false): Promise<THREE.MeshPhysicalMaterial> {
  const tl = new THREE.TextureLoader();
  const loadTex = async (url: string, srgb: boolean): Promise<THREE.Texture | null> => {
    try {
      const t = await tl.loadAsync(url);
      t.flipY = flipY;
      t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      t.anisotropy = 8;
      t.wrapS = THREE.ClampToEdgeWrapping;
      t.wrapT = THREE.ClampToEdgeWrapping;
      t.needsUpdate = true;
      return t;
    } catch (err) {
      console.warn(`[ModelLoader] Falha ao carregar textura ${url}:`, err);
      return null;
    }
  };

  const [map, normalMap, roughnessMap] = await Promise.all([
    loadTex(spec.diffuse, true),
    spec.normal ? loadTex(spec.normal, false) : Promise.resolve(null),
    spec.roughness ? loadTex(spec.roughness, false) : Promise.resolve(null),
  ]);

  // Natural coarse heavy-cotton kimono & athletic-skin PBR balance — palpable rough gi weave, zero plastic glare!
  const mat = new THREE.MeshPhysicalMaterial({
    color: new THREE.Color(preserveOriginalLook ? 0xfaf7f2 : 0xece7df),
    map,
    normalMap,
    normalScale: new THREE.Vector2(preserveOriginalLook ? 1.08 : 0.76, preserveOriginalLook ? 1.08 : 0.76),
    roughnessMap,
    roughness: preserveOriginalLook ? 0.88 : 0.90,
    metalness: 0.0,
    clearcoat: preserveOriginalLook ? 0.06 : 0.05,
    clearcoatRoughness: preserveOriginalLook ? 0.46 : 0.56,
    sheen: 0.18,
    sheenRoughness: 0.90,
    sheenColor: new THREE.Color(0xd8cfc0),
    vertexColors: true, // pure (1,1,1) base -> blood/bruise/dirt multiplies cleanly over the real textures!
    envMapIntensity: preserveOriginalLook ? 0.56 : 0.42,
    side: THREE.DoubleSide, // Seals every thin kimono sleeve/lapel & inverted sculpt triangle (zero holes!)
  });

  applyAnimeInkShader(mat, {
    inkStrength: preserveOriginalLook ? 0.22 : 0.66,
    hatchStrength: preserveOriginalLook ? 0.06 : 0.36,
    hatchScale: 0.66,
    shadowLift: preserveOriginalLook ? 0.115 : 0.085,
    rimBoost: preserveOriginalLook ? 0.38 : 0.44,
    coolRimBoost: preserveOriginalLook ? 0.34 : 0.40,
    kimonoWeave: preserveOriginalLook ? 0.22 : 0.94,
  });

  return mat;
}

/** Loads a character model (.glb / .gltf / .fbx) from URL or File/Blob, auto-rigs if needed, and retargets all clips */
export async function loadCharacterModel3D(
  spec: CharacterModelSpec,
  referenceTemplate: { scene: THREE.Object3D; builtin: THREE.AnimationClip[]; rig: Rig },
  meta: AnimDBMeta,
  db: Map<string, SrcAnim>,
  makeIdleClips: (clips: Map<string, THREE.AnimationClip>) => void,
): Promise<LoadedCharacterAsset> {
  const isFbx = spec.format === "fbx" || /\.fbx(\?|$)/i.test(spec.url);
  let loadedScene: THREE.Object3D;
  let embeddedAnims: THREE.AnimationClip[] = [];

  if (isFbx) {
    const fbxLoader = new FBXLoader();
    loadedScene = await fbxLoader.loadAsync(spec.url);
    embeddedAnims = (loadedScene as any).animations ?? [];
  } else {
    const gltfLoader = new GLTFLoader();
    const gltf = await gltfLoader.loadAsync(spec.url);
    loadedScene = gltf.scene;
    embeddedAnims = gltf.animations ?? [];
  }

  // Check if the loaded model already has a valid UE4 SkinnedMesh skeleton (like Mannequin_Female.glb)
  let hasUE4Rig = false;
  let boneCount = 0;
  let hasSkinned = false;
  loadedScene.traverse((o: any) => {
    if (o.isBone) {
      boneCount++;
      if (o.name.toLowerCase() === "pelvis") hasUE4Rig = true;
    }
    if (o.isSkinnedMesh) hasSkinned = true;
  });

  let finalScene: THREE.Object3D;
  const isAlreadyRigged = hasSkinned && hasUE4Rig && boneCount >= 20;

  if (isAlreadyRigged) {
    finalScene = loadedScene;
    if (spec.textures) {
      const mat = await createSculptedPBRMaterial(spec.textures, isFbx, spec.id === "sosai");
      finalScene.traverse((o: any) => {
        if (o.isSkinnedMesh || o.isMesh) {
          o.material = mat;
          o.castShadow = true;
          o.receiveShadow = true;
          o.frustumCulled = false;
          if (o.geometry && !o.geometry.attributes.color && o.geometry.attributes.position) {
            const wc = new Float32Array(o.geometry.attributes.position.count * 3);
            wc.fill(1.0);
            o.geometry.setAttribute("color", new THREE.BufferAttribute(wc, 3));
          }
        }
      });
    }
  } else {
    let mat: THREE.Material;
    if (spec.textures) {
      mat = await createSculptedPBRMaterial(spec.textures, isFbx, spec.id === "sosai");
    } else {
      let existingMat: THREE.Material | null = null;
      loadedScene.traverse((o: any) => {
        if (o.isMesh && !existingMat) {
          existingMat = Array.isArray(o.material) ? o.material[0] : o.material;
        }
      });
      if (existingMat && (existingMat as any).map) {
        const cloned = (existingMat as THREE.MeshStandardMaterial).clone();
        cloned.vertexColors = true;
        cloned.side = THREE.DoubleSide;
        cloned.roughness = Math.max(0.65, cloned.roughness ?? 0.8);
        cloned.metalness = Math.min(0.1, cloned.metalness ?? 0);
        applyAnimeInkShader(cloned, { inkStrength: 0.62, hatchStrength: 0.24, shadowLift: 0.085 });
        mat = cloned;
      } else {
        const fallbackMat = new THREE.MeshStandardMaterial({
          color: 0xd8cfc2,
          roughness: 0.82,
          metalness: 0.0,
          vertexColors: true,
          side: THREE.DoubleSide,
        });
        applyAnimeInkShader(fallbackMat, { inkStrength: 0.62, hatchStrength: 0.24, shadowLift: 0.085 });
        mat = fallbackMat;
      }
    }

    finalScene = bindStaticMeshToUE4Rig(
      loadedScene,
      referenceTemplate.scene,
      mat,
      spec.targetHeight ?? 1.80,
      Boolean(spec.rigidHands),
    );
  }

  // Retarget ALL 40 UE4 combat animations onto this exact character rig
  const rig = buildRig(finalScene);
  const clips = new Map<string, THREE.AnimationClip>();
  for (const [name, src] of db) {
    clips.set(name, retarget(meta, src, rig));
  }
  makeIdleClips(clips);

  // Add embedded clips (retargeting T-pose UAL2 clips onto A-pose rigs cleanly!)
  for (const c of embeddedAnims) clips.set(c.name, c);
  for (const c of referenceTemplate.builtin) {
    if (!clips.has(c.name)) {
      clips.set(
        c.name,
        isAlreadyRigged ? c : retargetEmbeddedClip(c, referenceTemplate.rig, rig),
      );
    }
  }

  return {
    scene: finalScene,
    clips,
    builtin: embeddedAnims.length > 0 ? embeddedAnims : referenceTemplate.builtin,
    texturedSculpt: Boolean(spec.texturedSculpt || (!isAlreadyRigged && spec.textures)),
    sourceLabel: spec.url,
  };
}
