// Dynamic Cinematic Combat Camera Director
// - Smoothly orbits and reframes live combat during combos, lateral slip dodges, low thigh kicks,
//   heavy impacts, and face-level spinning kick finishers!
// - Supports behind-the-fighter / over-the-shoulder perspectives showing attacker's back, shoulders & striking line
// - Supports lateral flank-slip camera swings when slipping around the opponent's side
// - Supports dramatic elevated face-level close-ups on spinning head-kick finishers
// - Never teleports, never flips left/right spatial orientation, and glides seamlessly back to neutral martial framing
// - Pure state machine + evaluator decoupled for deterministic unit testing (combatCamera.test.ts)
import * as THREE from "three";

export type CombatCameraMode =
  | "neutral"
  | "over_shoulder"
  | "low_leg"
  | "impact_close"
  | "spin_arc"
  | "flank_slip"
  | "spin_face"
  | "head_kick";

export interface CombatCameraInput {
  /** Fighter X positions */
  p1X: number;
  p2X: number;
  /** Fighter Y positions (for jumps/aerials) */
  p1Y: number;
  p2Y: number;
  /** Active attacker index (0 or 1), or -1 if neutral */
  attackerIdx: -1 | 0 | 1;
  /** Facing direction of the active attacker (+1 right, -1 left) */
  attackerFace: 1 | -1;
  /** Current live combo count of the active attacker */
  comboCount: number;
  /** Active move category if attacking */
  moveKind: "punch" | "kick" | "elbow" | "knee" | null;
  movePower: number;
  isLowLeg: boolean;
  isSpin: boolean;
  isJump: boolean;
  /** True when the strike targets head/face level (e.g. spinning wheel kick / roundhouse head finisher) */
  isHead?: boolean;
  /** True while a head-kick slow-motion impact is active */
  isHeadKickSlow?: boolean;
  /** True when attacker is executing a lateral slip / sidestep evade */
  isSlipping?: boolean;
  /** Lateral slip direction (-1 into background / +1 toward camera, 0 none) */
  slipDir?: -1 | 0 | 1;
  /** Normalized progress of current attack 0..1 */
  moveProgress: number;
  /** Remaining timer on recent hit zoom impulse */
  hitZoom: number;
}

export interface CombatCameraShot {
  mode: CombatCameraMode;
  pos: [number, number, number];
  look: [number, number, number];
  fov: number;
  /** Current orbital yaw in radians (strictly bounded within [-0.88, +0.88] to preserve spatial orientation!) */
  yaw: number;
}

export interface CombatCameraState {
  mode: CombatCameraMode;
  yaw: number;
  dist: number;
  height: number;
  lookX: number;
  lookY: number;
  lookZ: number;
  fov: number;
  holdT: number;
  lastAttacker: -1 | 0 | 1;
  lastAttackerFace: 1 | -1;
  lastSlipDir: -1 | 0 | 1;
  angleVariant: number;
}

/** Baseline Tekken 7/8 subtle 3/4 side perspective (slightly angled behind left fighter, steady pulled-back framing) */
export const TEKKEN_BASE_YAW = -0.22;

export function createCombatCameraState(): CombatCameraState {
  return {
    mode: "neutral",
    yaw: TEKKEN_BASE_YAW,
    dist: 5.50,
    height: 1.12,
    lookX: 0,
    lookY: 1.00,
    lookZ: 0,
    fov: 32.5,
    holdT: 0,
    lastAttacker: -1,
    lastAttackerFace: 1,
    lastSlipDir: 0,
    angleVariant: 0,
  };
}

/**
 * Classifies the most expressive yet calm Tekken-style camera mode for the current combat beat.
 * Regular single punches & kicks stay in steady pulled-back neutral framing; only decisive head kicks,
 * lateral flank slips, low-leg sweeps, and heavy multi-hit combos gently reframe without excessive zoom.
 */
export function selectCombatCameraMode(input: CombatCameraInput): CombatCameraMode {
  // 0. Active head-kick slow-motion impact -> tasteful Tekken slow-mo framing!
  if (input.isHeadKickSlow) {
    return "head_kick";
  }
  // 1. Lateral slip / sidestep evade -> smooth flank perspective exposing the back of the opponent's thigh
  if (input.isSlipping && input.attackerIdx !== -1) {
    return "flank_slip";
  }
  if (input.attackerIdx === -1 || !input.moveKind) {
    return "neutral";
  }
  // 2. Face-level spinning kick finisher -> controlled slow-mo head-level arc
  if (input.isSpin && (input.isHead || input.comboCount >= 3 || input.movePower >= 4)) {
    return "spin_face";
  }
  // 3. Clean head-kick strike -> dedicated head-kick framing
  if (input.moveKind === "kick" && input.isHead) {
    return "head_kick";
  }
  // 4. General spinning strikes -> calm curved orbital sweep
  if (input.isSpin) {
    return "spin_arc";
  }
  // 5. Low thigh kicks -> gentle low perspective without aggressive zoom
  if (input.isLowLeg) {
    return "low_leg";
  }
  // 6. Active multi-hit combos (2+ hits) -> subtle behind-shoulder Tekken tracking
  if (input.comboCount >= 2) {
    if (input.comboCount >= 4 && input.movePower >= 3) {
      return "impact_close";
    }
    return "over_shoulder";
  }
  // 7. Heavy elbow / knee impacts -> mild diagonal focus
  if (input.movePower >= 3 && (input.moveKind === "elbow" || input.moveKind === "knee")) {
    return "impact_close";
  }
  // Routine single strikes stay calm & steady at Tekken pulled-back neutral framing!
  return "neutral";
}

/**
 * Steps the steady, pulled-back Tekken Combat Camera Director.
 * - Matches Tekken 7 reference: pulled further back (5.2..8.2m), lower chest/hip eye height (~1.18m), subtle -0.17 rad 3/4 side angle
 * - Avoids aggressive zoom-ins during regular fighting
 * - Smoothly accentuates head-kick slow-mo impacts while preserving full-body readability
 */
export function stepCombatCamera(
  st: CombatCameraState,
  input: CombatCameraInput,
  dt: number,
): CombatCameraShot {
  const safeDt = Math.min(0.05, Math.max(0.001, dt));
  const midX = (input.p1X + input.p2X) * 0.5;
  const sep = Math.abs(input.p2X - input.p1X);
  const maxY = Math.max(input.p1Y, input.p2Y);

  const desiredMode = selectCombatCameraMode(input);

  if (desiredMode !== "neutral" && (input.attackerIdx !== -1 || desiredMode === "head_kick")) {
    if (st.mode !== desiredMode || st.lastAttacker !== input.attackerIdx) {
      st.angleVariant = (st.angleVariant + 1) % 3;
    }
    st.mode = desiredMode;
    if (input.attackerIdx !== -1) {
      st.lastAttacker = input.attackerIdx;
      st.lastAttackerFace = input.attackerFace;
    }
    if (input.slipDir) st.lastSlipDir = input.slipDir;
    st.holdT = Math.max(
      st.holdT,
      desiredMode === "head_kick"
        ? 0.72
        : desiredMode === "spin_face"
          ? 0.78
          : desiredMode === "flank_slip"
            ? 0.55
            : desiredMode === "spin_arc"
              ? 0.60
              : input.comboCount >= 2
                ? 0.65
                : 0.35,
    );
  } else if (st.holdT > 0) {
    st.holdT = Math.max(0, st.holdT - safeDt);
    if (st.holdT <= 0) {
      st.mode = "neutral";
    }
  } else {
    st.mode = "neutral";
  }

  const activeAtt = input.attackerIdx !== -1 ? input.attackerIdx : st.lastAttacker;
  const attFace = input.attackerIdx !== -1 ? input.attackerFace : st.lastAttackerFace;
  const attX = activeAtt === 0 ? input.p1X : activeAtt === 1 ? input.p2X : midX;
  const defX = activeAtt === 0 ? input.p2X : activeAtt === 1 ? input.p1X : midX;

  // Steady pulled-back Tekken 7/8 framing (minimal hit-zoom so camera never lurches in!)
  const neutralDist = THREE.MathUtils.clamp(5.05 + sep * 0.62 - input.hitZoom * 0.24, 5.20, 8.20);
  let targetYaw = TEKKEN_BASE_YAW;
  let targetDist = neutralDist;
  let targetHeight = 1.12 + maxY * 0.20;
  let targetLookX = midX;
  let targetLookY = 1.00 + maxY * 0.18;
  let targetLookZ = 0;
  let targetFov = 32.5 - input.hitZoom * 0.55;

  switch (st.mode) {
    case "over_shoulder": {
      const comboDepth = Math.min(0.14, Math.max(0, input.comboCount - 1) * 0.04);
      const subtleVar = st.angleVariant === 1 ? -0.05 : st.angleVariant === 2 ? 0.05 : 0;
      targetYaw = THREE.MathUtils.clamp(-attFace * (0.36 + comboDepth + subtleVar), -0.68, 0.68);
      targetDist = THREE.MathUtils.clamp(4.78 + sep * 0.54 - input.hitZoom * 0.22, 4.85, 7.10);
      targetHeight = 1.24 + maxY * 0.18;
      targetLookX = THREE.MathUtils.lerp(midX, defX, 0.18);
      targetLookY = 1.06 + maxY * 0.16;
      targetFov = 31.4 - Math.min(1.2, input.comboCount * 0.22);
      break;
    }

    case "flank_slip": {
      const slipSign = (input.slipDir || st.lastSlipDir || 1) as 1 | -1;
      targetYaw = THREE.MathUtils.clamp(attFace * slipSign * 0.58, -0.78, 0.78);
      targetDist = THREE.MathUtils.clamp(4.62 + sep * 0.48, 4.65, 6.60);
      targetHeight = 1.14;
      targetLookX = THREE.MathUtils.lerp(attX, defX, 0.55);
      targetLookY = 1.00;
      targetFov = 31.0;
      break;
    }

    case "low_leg": {
      targetYaw = THREE.MathUtils.clamp(-attFace * 0.34, -0.62, 0.62);
      targetDist = THREE.MathUtils.clamp(4.72 + sep * 0.52 - input.hitZoom * 0.20, 4.75, 6.80);
      targetHeight = 0.88;
      targetLookX = THREE.MathUtils.lerp(midX, defX, 0.16);
      targetLookY = 0.78;
      targetFov = 31.2;
      break;
    }

    case "impact_close": {
      const sideSign = st.angleVariant % 2 === 0 ? -1 : 1;
      targetYaw = THREE.MathUtils.clamp(attFace * sideSign * 0.34, -0.62, 0.62);
      targetDist = THREE.MathUtils.clamp(4.52 + sep * 0.48 - input.hitZoom * 0.24, 4.55, 6.60);
      targetHeight = 1.18 + maxY * 0.18;
      targetLookX = THREE.MathUtils.lerp(midX, defX, 0.20);
      targetLookY = 1.08 + maxY * 0.18;
      targetFov = 30.2;
      break;
    }

    case "head_kick": {
      // Dramatic yet readable Tekken slow-mo accent on head kicks (never overly tight!)
      targetYaw = THREE.MathUtils.clamp(-attFace * 0.28 + TEKKEN_BASE_YAW * 0.35, -0.58, 0.58);
      targetDist = THREE.MathUtils.clamp(4.28 + sep * 0.46 - input.hitZoom * 0.22, 4.20, 6.20);
      targetHeight = 1.18 + maxY * 0.16;
      targetLookX = THREE.MathUtils.lerp(midX, defX, 0.26);
      targetLookY = 1.24 + maxY * 0.16;
      targetFov = 28.8;
      break;
    }

    case "spin_face": {
      const p = THREE.MathUtils.clamp(input.moveProgress, 0, 1);
      const sweep = THREE.MathUtils.lerp(-0.28, 0.26, p * p * (3 - 2 * p));
      targetYaw = THREE.MathUtils.clamp(attFace * sweep, -0.64, 0.64);
      targetDist = THREE.MathUtils.clamp(4.15 + sep * 0.44 - input.hitZoom * 0.20, 4.10, 6.10);
      targetHeight = 1.24 + maxY * 0.16;
      targetLookX = THREE.MathUtils.lerp(midX, defX, 0.28);
      targetLookY = 1.28 + maxY * 0.16;
      targetFov = 28.5;
      break;
    }

    case "spin_arc": {
      const p = THREE.MathUtils.clamp(input.moveProgress, 0, 1);
      const sweep = THREE.MathUtils.lerp(-0.44, 0.20, p * p * (3 - 2 * p));
      targetYaw = THREE.MathUtils.clamp(attFace * sweep, -0.72, 0.72);
      targetDist = THREE.MathUtils.clamp(4.78 + sep * 0.52 - input.hitZoom * 0.20, 4.80, 6.95);
      targetHeight = 1.20 + Math.sin(p * Math.PI) * 0.10 + maxY * 0.20;
      targetLookX = midX;
      targetLookY = 1.06 + maxY * 0.18;
      targetFov = 31.2;
      break;
    }

    case "neutral":
    default:
      break;
  }

  // Calm, steady Tekken-style camera damping (no dizzy whip-pans or abrupt snaps!)
  const isReturning = st.mode === "neutral";
  const yawLambda = isReturning ? 2.2 : st.mode === "head_kick" || st.mode === "spin_face" ? 3.2 : 2.6;
  const distLambda = isReturning ? 2.6 : 3.2;
  const lookLambda = isReturning ? 3.8 : 4.2;
  const fovLambda = isReturning ? 2.8 : 3.6;

  const nextYaw = THREE.MathUtils.damp(st.yaw, targetYaw, yawLambda, safeDt);
  const maxYawStep = 1.8 * safeDt;
  st.yaw = st.yaw + THREE.MathUtils.clamp(nextYaw - st.yaw, -maxYawStep, maxYawStep);
  st.dist = THREE.MathUtils.damp(st.dist, targetDist, distLambda, safeDt);
  st.height = THREE.MathUtils.damp(st.height, targetHeight, distLambda, safeDt);
  st.lookX = THREE.MathUtils.damp(st.lookX, targetLookX, lookLambda, safeDt);
  st.lookY = THREE.MathUtils.damp(st.lookY, targetLookY, lookLambda, safeDt);
  st.lookZ = THREE.MathUtils.damp(st.lookZ, targetLookZ, lookLambda, safeDt);
  st.fov = THREE.MathUtils.damp(st.fov, targetFov, fovLambda, safeDt);

  st.yaw = THREE.MathUtils.clamp(st.yaw, -0.88, 0.88);

  const camX = st.lookX + Math.sin(st.yaw) * st.dist;
  const camZ = st.lookZ + Math.cos(st.yaw) * st.dist;
  const camY = Math.max(0.55, st.height);

  return {
    mode: st.mode,
    pos: [camX, camY, camZ],
    look: [st.lookX, st.lookY, st.lookZ],
    fov: st.fov,
    yaw: st.yaw,
  };
}
