// Adaptive Karate Stance, Real Base Switching (Back-to-Spectators + Head Forward), & 5 Grounded Karate Kamae
// - Fighters preserve the natural foot placement & hip orientation resulting from each strike
// - Supports BOTH manual stance switching ([Q]) and automatic post-strike stance transitions:
//     * Orthodox (left-lead): left foot forward, right foot back, chest angled open to spectators
//     * Southpaw (right-lead): rear foot steps forward, front foot drops back, BACK turns cleanly
//       toward the spectators while HEAD & EYES stay locked straight ahead on the opponent!
// - Strictly grounded flat-footed biomechanics: ZERO crooked ankle/thigh twisting on the floor!
// - Pure decoupled logic for deterministic unit testing (adaptiveStance.test.ts)
import * as THREE from "three";
import type { AnatomicalBoneDelta } from "./combatReactions";

export type LeadFoot = "left" | "right";
export type StanceStyle = "kyokushin" | "ichigeki" | "ironwall" | "aggressive" | "agile";

export interface AdaptiveStanceState {
  /** Which foot is currently forward toward the opponent ("left" = Orthodox, "right" = Southpaw) */
  leadFoot: LeadFoot;
  /** Smoothly damped blend: -1.0 = Orthodox (left lead), +1.0 = Southpaw (right lead) */
  stanceBlend: number;
  /** Remaining duration (seconds) of an active manual/tactical foot-swap step transition (0..0.34) */
  switchT: number;
  /** Direction of active switch (+1 switching to Southpaw, -1 switching to Orthodox) */
  switchDir: 1 | -1;
  /** Weight distribution along forward axis: -1 = rear-weighted, 0 = balanced, +1 = front-loaded */
  weightBias: number;
  /** Residual hip/pelvis twist (radians) preserved from last strike or pivot */
  hipYaw: number;
  /** Residual shoulder/upper-torso twist (radians) for organic follow-through continuity */
  shoulderYaw: number;
  /** 0..1 dynamic balance stability (drops briefly on heavy whiffs or taking impacts, recovers smoothly) */
  balance: number;
  /** Which side executed the last strike ("left" | "right" | "none") */
  lastStrikeSide: "left" | "right" | "none";
  /** Short continuation window after an attack where flow/momentum carries into the next strike */
  flowWindowT: number;
  /** Subtle organic fighting rhythm phase offset so the two fighters never move like mirrored robots */
  rhythmSeed: number;
}

export interface MoveStanceProfile {
  /** Which foot naturally finishes forward when this strike completes */
  endLeadFoot: LeadFoot | "toggle" | "keep";
  /** Post-attack weight shift (-1 rear .. +1 forward) */
  endWeightBias: number;
  /** Residual hip twist left after follow-through (+ = right hip forward, - = left hip forward) */
  endHipYaw: number;
  /** Residual shoulder torque for smooth chaining into the opposite side */
  endShoulderYaw: number;
  /** Side of the striking limb */
  strikeSide: "left" | "right";
}

export const STANCE_SWITCH_DURATION = 0.34;

export function createAdaptiveStanceState(
  initialLead: LeadFoot = "left",
  rhythmSeed = 0,
): AdaptiveStanceState {
  return {
    leadFoot: initialLead,
    stanceBlend: initialLead === "right" ? 1 : -1,
    switchT: 0,
    switchDir: initialLead === "right" ? 1 : -1,
    weightBias: 0.06,
    hipYaw: 0,
    shoulderYaw: 0,
    balance: 1,
    lastStrikeSide: "none",
    flowWindowT: 0,
    rhythmSeed,
  };
}

/**
 * Classifies how each move physically leaves the fighter's feet, hips, and weight distribution.
 * Example: a rear right low kick or roundhouse steps/pivots through so the RIGHT leg finishes forward (Southpaw)!
 */
export function getMoveStanceProfile(moveId: string, limb: string, spin?: boolean): MoveStanceProfile {
  const isLeftLimb = limb.endsWith("_l");
  const strikeSide: "left" | "right" = isLeftLimb ? "left" : "right";

  switch (moveId) {
    // Rear right kicks step through -> right leg lands forward (Southpaw!)
    case "lowR":
      return { endLeadFoot: "right", endWeightBias: 0.38, endHipYaw: 0.24, endShoulderYaw: 0.18, strikeSide: "right" };
    case "round":
      return { endLeadFoot: "right", endWeightBias: 0.34, endHipYaw: 0.30, endShoulderYaw: 0.24, strikeSide: "right" };
    case "teepR":
      return { endLeadFoot: "right", endWeightBias: 0.28, endHipYaw: 0.14, endShoulderYaw: 0.10, strikeSide: "right" };
    case "kneeR":
      return { endLeadFoot: "right", endWeightBias: 0.42, endHipYaw: 0.20, endShoulderYaw: 0.16, strikeSide: "right" };
    case "axe":
      return { endLeadFoot: "right", endWeightBias: 0.44, endHipYaw: 0.22, endShoulderYaw: 0.14, strikeSide: "right" };
    case "bicycle":
    case "diveKick":
      return { endLeadFoot: "right", endWeightBias: 0.42, endHipYaw: 0.18, endShoulderYaw: 0.14, strikeSide: "right" };

    // Left kicks land left leg forward (Orthodox!)
    case "lowL":
      return { endLeadFoot: "left", endWeightBias: 0.32, endHipYaw: -0.22, endShoulderYaw: -0.16, strikeSide: "left" };
    case "teep":
      return { endLeadFoot: "left", endWeightBias: 0.24, endHipYaw: -0.12, endShoulderYaw: -0.08, strikeSide: "left" };
    case "kneeL":
      return { endLeadFoot: "left", endWeightBias: 0.38, endHipYaw: -0.18, endShoulderYaw: -0.14, strikeSide: "left" };

    // Switch kick explicitly swaps stance!
    case "switch":
      return { endLeadFoot: "toggle", endWeightBias: 0.32, endHipYaw: -0.24, endShoulderYaw: -0.18, strikeSide: "left" };

    // Spinning strikes carry full rotational follow-through and flip stance cleanly!
    case "wheel":
    case "backKick":
    case "k540":
    case "finisher":
      return { endLeadFoot: "toggle", endWeightBias: 0.22, endHipYaw: 0.32, endShoulderYaw: 0.28, strikeSide: "right" };
    case "spinFist":
    case "spinElbow":
    case "counter":
      return { endLeadFoot: "toggle", endWeightBias: 0.28, endHipYaw: 0.30, endShoulderYaw: 0.32, strikeSide: "right" };

    // Punches & elbows preserve foot base while leaving realistic hip/shoulder follow-through torque!
    case "jab":
      return { endLeadFoot: "keep", endWeightBias: 0.24, endHipYaw: -0.12, endShoulderYaw: -0.18, strikeSide: "left" };
    case "cross":
      return { endLeadFoot: "keep", endWeightBias: 0.34, endHipYaw: 0.24, endShoulderYaw: 0.30, strikeSide: "right" };
    case "leadHook":
    case "leadUpper":
      return { endLeadFoot: "keep", endWeightBias: 0.20, endHipYaw: -0.24, endShoulderYaw: -0.28, strikeSide: "left" };
    case "backHook":
    case "backUpper":
      return { endLeadFoot: "keep", endWeightBias: 0.36, endHipYaw: 0.28, endShoulderYaw: 0.34, strikeSide: "right" };
    case "elbowSideL":
    case "elbowUpL":
    case "elbowDownL":
      return { endLeadFoot: "keep", endWeightBias: 0.32, endHipYaw: -0.24, endShoulderYaw: -0.30, strikeSide: "left" };
    case "elbowSide":
    case "elbowUp":
    case "elbowDown":
      return { endLeadFoot: "keep", endWeightBias: 0.34, endHipYaw: 0.24, endShoulderYaw: 0.30, strikeSide: "right" };

    default:
      return {
        endLeadFoot: spin ? "toggle" : "keep",
        endWeightBias: 0.22,
        endHipYaw: isLeftLimb ? -0.16 : 0.16,
        endShoulderYaw: isLeftLimb ? -0.20 : 0.20,
        strikeSide,
      };
  }
}

/**
 * Updates the fighter's adaptive stance immediately upon completing or chaining out of an attack.
 * Never forces the fighter back to their initial Orthodox stance!
 */
export function applyPostMoveStance(
  st: AdaptiveStanceState,
  moveId: string,
  limb: string,
  opts: { spin?: boolean; whiffed?: boolean; power?: number } = {},
): LeadFoot {
  const prof = getMoveStanceProfile(moveId, limb, opts.spin);
  const prevLead = st.leadFoot;
  if (prof.endLeadFoot === "toggle") {
    st.leadFoot = st.leadFoot === "left" ? "right" : "left";
  } else if (prof.endLeadFoot !== "keep") {
    st.leadFoot = prof.endLeadFoot;
  }
  if (st.leadFoot !== prevLead) {
    st.switchDir = st.leadFoot === "right" ? 1 : -1;
  }
  st.weightBias = THREE.MathUtils.clamp(prof.endWeightBias, -0.8, 0.8);
  st.hipYaw = THREE.MathUtils.clamp(prof.endHipYaw, -0.38, 0.38);
  st.shoulderYaw = THREE.MathUtils.clamp(prof.endShoulderYaw, -0.42, 0.42);
  st.lastStrikeSide = prof.strikeSide;
  st.flowWindowT = 0.58;

  if (opts.whiffed) {
    const penalty = 0.14 + (opts.power ?? 1) * 0.08;
    st.balance = Math.max(0.42, st.balance - penalty);
  } else {
    st.balance = Math.min(1.0, st.balance + 0.06);
  }
  return st.leadFoot;
}

/**
 * Initiates a smooth physical step-switch between Orthodox (left lead) and Southpaw (right lead).
 * Front foot smoothly steps back, rear foot steps forward, and body rotates cleanly back-to-spectators!
 */
export function switchStanceTo(st: AdaptiveStanceState, targetLead: LeadFoot): boolean {
  if (st.leadFoot === targetLead) return false;
  st.leadFoot = targetLead;
  st.switchDir = targetLead === "right" ? 1 : -1;
  st.switchT = STANCE_SWITCH_DURATION;
  st.weightBias = -0.10;
  st.hipYaw = targetLead === "right" ? 0.12 : -0.12;
  return true;
}

/**
 * Toggles the fighter's active stance manually (e.g. player pressing [Q] or clicking the stance badge).
 */
export function toggleStance(st: AdaptiveStanceState): LeadFoot {
  const next: LeadFoot = st.leadFoot === "left" ? "right" : "left";
  switchStanceTo(st, next);
  return next;
}

/**
 * Advances continuous stance interpolation, step-switch timer, weight recovery, and balance restoration.
 */
export function stepAdaptiveStance(
  st: AdaptiveStanceState,
  dt: number,
  opts: { isWalking?: boolean; walkDir?: number; isGuarding?: boolean; isAttacking?: boolean; injuredLead?: boolean } = {},
): void {
  if (dt <= 0) return;
  const targetBlend = st.leadFoot === "right" ? 1 : -1;
  // Smooth organic foot/hip transition into active base (faster during intentional step-switch, never snaps!)
  const blendRate = st.switchT > 0 ? 11.5 : opts.isAttacking ? 5.5 : 8.5;
  st.stanceBlend = THREE.MathUtils.damp(st.stanceBlend, targetBlend, blendRate, dt);

  if (st.switchT > 0) {
    st.switchT = Math.max(0, st.switchT - dt);
  }

  let targetWeight = 0.05;
  if (opts.isWalking) {
    targetWeight = (opts.walkDir ?? 0) > 0 ? 0.24 : -0.22;
  } else if (opts.isGuarding) {
    targetWeight = -0.12;
  } else if (opts.injuredLead) {
    targetWeight = -0.28;
  }
  st.weightBias = THREE.MathUtils.damp(st.weightBias, targetWeight, 4.5, dt);

  st.hipYaw = THREE.MathUtils.damp(st.hipYaw, 0, opts.isAttacking ? 6.0 : 4.4, dt);
  st.shoulderYaw = THREE.MathUtils.damp(st.shoulderYaw, 0, opts.isAttacking ? 7.0 : 5.0, dt);

  if (!opts.isAttacking) {
    st.balance = THREE.MathUtils.damp(st.balance, 1.0, 2.8, dt);
  }
  if (st.flowWindowT > 0) {
    st.flowWindowT = Math.max(0, st.flowWindowT - dt);
  }
}

/**
 * Computes the true world-space root Y rotation for a fighter so switching stance
 * physically rotates the fighter's BACK toward the spectators (+Z) while keeping both feet flat
 * on the dojo floor and their head/eyes locked forward onto the opponent!
 *
 * Geometry check:
 * - Base facing right (face = +1): baseYaw = +PI/2
 *     * Orthodox (stanceBlend = -1): yaw = +PI/2 - 0.14  -> chest open toward spectators (+Z), left leg forward
 *     * Southpaw (stanceBlend = +1): yaw = +PI/2 + 1.06  -> BACK turned cleanly toward spectators (+Z), right leg forward, left leg back!
 * - Base facing left (face = -1): baseYaw = -PI/2
 *     * Orthodox (stanceBlend = -1): yaw = -PI/2 + 0.14  -> chest open toward spectators (+Z)
 *     * Southpaw (stanceBlend = +1): yaw = -PI/2 - 1.06  -> BACK turned cleanly toward spectators (+Z)!
 * - During attacks, blends partially toward square so strikes stay aligned on the X combat axis.
 */
export function computeFighterRootYaw(
  face: 1 | -1,
  stanceBlend: number,
  state: "idle" | "walk" | "guard" | "attack" | "hitstun" | "dash" | "jump" | "knockdown" | "getup" | "dead",
): { rootYaw: number; backTurnYaw: number } {
  const baseYaw = face > 0 ? Math.PI / 2 : -Math.PI / 2;
  if (state === "knockdown" || state === "dead" || state === "getup" || state === "jump") {
    return { rootYaw: baseYaw, backTurnYaw: 0 };
  }
  // 0 = Orthodox (left leg forward), 1 = Southpaw (right leg forward, BACK turned cleanly to spectators for P1!)
  const southpawK = THREE.MathUtils.clamp((stanceBlend + 1) * 0.5, 0, 1);
  // Base clip AmineSAADI_JAB_01 has ~49 deg baked right-side Orthodox twist.
  // Turning +1.52 rad (+87 deg) in character space swaps right hip/leg to FRONT (+X), left hip/leg to BACK (-X),
  // and turns P1's BACK cleanly toward the spectators (+Z) while head & neck counter-rotate -1.52 rad to stare straight ahead!
  const rawTurn = THREE.MathUtils.lerp(-0.12, 1.52, southpawK);
  const stateFactor =
    state === "idle" || state === "walk"
      ? 1.0
      : state === "guard" || state === "dash"
        ? 0.88
        : state === "attack"
          ? 0.35
          : 0.45;
  const backTurnYaw = rawTurn * stateFactor;
  return {
    rootYaw: baseYaw + backTurnYaw,
    backTurnYaw,
  };
}

/** Wraps an angle difference cleanly into [-PI, +PI] so fighters always turn via the shortest natural arc. */
export function wrapAngleDelta(delta: number): number {
  let d = (delta + Math.PI) % (Math.PI * 2);
  if (d < 0) d += Math.PI * 2;
  return d - Math.PI;
}

/** Smoothly damps a fighter's world-space root yaw toward targetYaw with zero 1-frame snap spins. */
export function stepSmoothYaw(currentYaw: number, targetYaw: number, rate: number, dt: number): number {
  if (dt <= 0) return currentYaw;
  const diff = wrapAngleDelta(targetYaw - currentYaw);
  const k = 1 - Math.exp(-Math.max(0.1, rate) * dt);
  return currentYaw + diff * k;
}

/**
 * Adapts a requested move ID to the fighter's CURRENT stance (Orthodox vs Southpaw) & flow state
 * so follow-up attacks always match which leg/arm is naturally forward or loaded!
 */
export function adaptMoveToStance(
  baseMoveId: string,
  st: AdaptiveStanceState,
  opts: { isChaining?: boolean; injuredLeg?: LeadFoot | null; injuredLegSeverity?: 0 | 1 | 2 } = {},
): string {
  const isSouthpaw = st.leadFoot === "right";
  const severeHurt = (opts.injuredLegSeverity ?? 0) >= 2;

  if (severeHurt && opts.injuredLeg === "right") {
    if (baseMoveId === "lowR") return "lowL";
    if (baseMoveId === "kneeR") return "kneeL";
    if (baseMoveId === "teepR") return "teep";
  }
  if (severeHurt && opts.injuredLeg === "left") {
    if (baseMoveId === "lowL") return "lowR";
    if (baseMoveId === "kneeL") return "kneeR";
    if (baseMoveId === "teep") return "teepR";
  }

  if (!isSouthpaw) {
    if (opts.isChaining && st.lastStrikeSide === "right") {
      if (baseMoveId === "elbowSide") return "elbowSideL";
      if (baseMoveId === "elbowUp") return "elbowUpL";
      if (baseMoveId === "elbowDown") return "elbowDownL";
    }
    return baseMoveId;
  }

  // SOUTHPAW (Right leg forward!): adapt strikes organically from right-lead base!
  switch (baseMoveId) {
    case "lowL":
      return opts.isChaining && st.lastStrikeSide === "right" ? "wheel" : "lowR";
    case "lowR":
      return opts.isChaining ? "backKick" : "lowL";
    case "teep":
      return "teepR";
    case "teepR":
      return opts.isChaining ? "wheel" : "teep";
    case "kneeL":
      return "kneeR";
    case "kneeR":
      return "kneeL";
    case "elbowSide":
      return "elbowSideL";
    case "elbowUp":
      return "elbowUpL";
    case "elbowDown":
      return "elbowDownL";
    case "round":
      return opts.isChaining ? "wheel" : "switch";
    default:
      return baseMoveId;
  }
}

/**
 * Computes motion-matched animation start time (in seconds) when chaining directly from a connected hit
 * so the fighter skips static neutral startup frames and flows smoothly from the previous strike!
 */
export function computeChainStartOffset(
  aStartFrame: number,
  fps: number,
  opts: { isChaining: boolean; isSpin?: boolean; sameSide?: boolean },
): number {
  if (!opts.isChaining) return 0;
  const frac = opts.isSpin ? 0.16 : opts.sameSide ? 0.28 : 0.42;
  const skipFrames = Math.max(0, Math.min(aStartFrame - 2, Math.floor(aStartFrame * frac)));
  return skipFrames / Math.max(1, fps);
}

/**
 * Distinct grounded Karate Kamae stance profile per character style.
 * ALL 5 styles keep BOTH feet 100% flat, level, and untwisted on the dojo floor (ZERO crooked knees/ankles!).
 */
interface StyleStanceSpec {
  /** Base torso yaw (+ blades lead shoulder further forward) */
  torsoYaw: number;
  /** Torso forward lean (- leans forward slightly, + upright) */
  torsoPitch: number;
  /** Clean symmetric knee depth (0.04..0.14) — always paired with flat-sole ankle compensation! */
  kneeBend: number;
  /** Lead upperarm pitch/yaw/roll */
  leadArm: [number, number, number];
  /** Lead forearm pitch/yaw/roll */
  leadForearm: [number, number, number];
  /** Rear upperarm pitch/yaw/roll */
  rearArm: [number, number, number];
  /** Rear forearm pitch/yaw/roll */
  rearForearm: [number, number, number];
  /** Head chin tuck */
  chinTuck: number;
  /** Rhythmic breathing/micro-sway amplitude */
  swayAmp: number;
  /** Pelvis drop matched cleanly to kneeBend (<= 0) */
  pelvisDrop: number;
}

const STANCE_SPECS: Record<StanceStyle, StyleStanceSpec> = {
  // 1. SOSAI OYAMA: Proud, straight-backed Kyokushin master stance — zero hunch, clean outside-chest guard!
  kyokushin: {
    torsoYaw: 0.06,
    torsoPitch: 0.03,
    kneeBend: 0.06,
    leadArm: [-0.08, 0.06, 0.08],
    leadForearm: [-0.06, 0.06, 0.02],
    rearArm: [0.02, -0.06, -0.08],
    rearForearm: [-0.08, -0.08, -0.02],
    chinTuck: 0.01,
    swayAmp: 0.010,
    pelvisDrop: -0.010,
  },
  // 2. FRANCISCO FILHO: Tall upright athletic Ichigeki tournament karate stance — proud spine, zero slouch!
  ichigeki: {
    torsoYaw: 0.10,
    torsoPitch: 0.05,
    kneeBend: 0.04,
    leadArm: [-0.10, 0.04, 0.10],
    leadForearm: [-0.08, 0.06, 0.03],
    rearArm: [-0.06, -0.05, -0.10],
    rearForearm: [-0.10, -0.08, -0.03],
    chinTuck: 0.02,
    swayAmp: 0.014,
    pelvisDrop: -0.006,
  },
  // 3. HAJIME KAZUMI: Grounded Iron Wall guard — straight lower back, arms clear of chest!
  ironwall: {
    torsoYaw: 0.05,
    torsoPitch: 0.01,
    kneeBend: 0.09,
    leadArm: [-0.12, 0.08, 0.07],
    leadForearm: [-0.10, 0.10, 0.02],
    rearArm: [-0.08, -0.08, -0.08],
    rearForearm: [-0.10, -0.10, -0.02],
    chinTuck: -0.02,
    swayAmp: 0.009,
    pelvisDrop: -0.016,
  },
  // 4. TAKESHI: Athletic upright Shin-Kyokushin kumite stance
  aggressive: {
    torsoYaw: 0.09,
    torsoPitch: 0.02,
    kneeBend: 0.06,
    leadArm: [-0.12, 0.04, 0.10],
    leadForearm: [-0.04, 0.05, 0.03],
    rearArm: [-0.06, -0.06, -0.10],
    rearForearm: [-0.10, -0.08, -0.03],
    chinTuck: 0.0,
    swayAmp: 0.016,
    pelvisDrop: -0.010,
  },
  // 5. AIKO: Tall bladed technical agile stance
  agile: {
    torsoYaw: 0.14,
    torsoPitch: 0.04,
    kneeBend: 0.04,
    leadArm: [-0.12, 0.02, 0.12],
    leadForearm: [0.02, 0.04, 0.04],
    rearArm: [-0.04, -0.06, -0.10],
    rearForearm: [-0.08, -0.08, -0.03],
    chinTuck: -0.04,
    swayAmp: 0.026,
    pelvisDrop: -0.008,
  },
};

export function getStanceSpec(style: StanceStyle): StyleStanceSpec {
  return STANCE_SPECS[style] ?? STANCE_SPECS.kyokushin;
}

/**
 * Computes idempotent world-space anatomical bone deltas for a fighter's:
 * 1. Distinct Karate Kamae style (5 unique styles!)
 * 2. Active dynamic base (Orthodox left-lead vs Southpaw right-lead back-to-spectators!)
 *    - Counter-rotates upper shoulders & head smoothly so fighter ALWAYS looks straight ahead at opponent
 *      even while their back is turned cleanly toward the spectators!
 * 3. Clean step-switch arc during `[Q]` / tactical base switching (rear leg steps forward, front leg steps back!)
 * 4. Strictly flat-sole grounded leg math (`thigh.pitch + calf.pitch + foot.pitch === 0`, ZERO thigh yaw/roll!)
 *    so fighters NEVER stand crooked or tilted on the floor!
 */
export function computeKarateStancePose(
  style: StanceStyle,
  st: AdaptiveStanceState,
  time: number,
  opts: {
    state: "idle" | "walk" | "guard" | "attack" | "hitstun" | "dash" | "jump" | "knockdown" | "getup" | "dead";
    /** Fighter facing direction (+1 right, -1 left) so head counter-yaw matches root back-turn precisely */
    face?: 1 | -1;
    /** 0..1 blend weight for stance overlay */
    weight?: number;
  },
): { deltas: AnatomicalBoneDelta[]; pelvisDrop: number } {
  if (opts.state === "knockdown" || opts.state === "dead" || opts.state === "getup" || opts.state === "jump") {
    return { deltas: [], pelvisDrop: 0 };
  }

  const stateW =
    opts.state === "idle"
      ? 1.0
      : opts.state === "walk"
        ? 0.72
        : opts.state === "guard"
          ? 0.48
          : opts.state === "attack"
            ? 0.20
            : 0.14;
  const w = THREE.MathUtils.clamp((opts.weight ?? 1) * stateW, 0, 1);
  if (w < 0.01) return { deltas: [], pelvisDrop: 0 };

  const spec = getStanceSpec(style);
  const face: 1 | -1 = opts.face ?? 1;
  const mirror = -THREE.MathUtils.clamp(st.stanceBlend, -1, 1);
  const southpawK = THREE.MathUtils.clamp((st.stanceBlend + 1) * 0.5, 0, 1);

  const { backTurnYaw } = computeFighterRootYaw(face, st.stanceBlend, opts.state);
  // World-space counter-yaw so neck & head rotate cleanly over the lead shoulder and ALWAYS look straight ahead at opponent!
  // Because root rotated by `+backTurnYaw` around world +Y, counter-rotating by `-backTurnYaw` locks gaze dead on opponent!
  const counterYaw = -backTurnYaw;

  const ph = time * (style === "agile" || style === "aggressive" ? 2.45 : style === "ichigeki" ? 2.1 : 1.7) + st.rhythmSeed;
  const sway = Math.sin(ph) * spec.swayAmp;
  const weightLean = st.weightBias * 0.07;
  const offBal = (1 - st.balance) * 0.12;

  const baseYaw = spec.torsoYaw * (1 - southpawK * 0.85) + st.hipYaw * 0.45;
  const upperYaw = spec.torsoYaw * 0.45 * (1 - southpawK * 0.85) + st.shoulderYaw * 0.45;
  const pitch = spec.torsoPitch - weightLean + sway * 0.35 + offBal * 0.25;

  // Pelvis & lower/mid spine KEEP the full back-to-spectators stance orientation (zero undo!),
  // while upper chest (10%), neck (44%) & head (46%) turn smoothly so eyes stay locked straight ahead!
  const deltas: AnatomicalBoneDelta[] = [
    { bone: "pelvis", pitch: -weightLean * 0.25 * w, yaw: baseYaw * 0.35 * w, roll: 0 },
    { bone: "spine_01", pitch: pitch * 0.50 * w, yaw: baseYaw * 0.30 * w, roll: sway * 0.25 * w },
    { bone: "spine_02", pitch: pitch * 0.45 * w, yaw: upperYaw * 0.25 * w, roll: -sway * 0.20 * w },
    { bone: "spine_03", pitch: pitch * 0.30 * w, yaw: (upperYaw * 0.15 + counterYaw * 0.10) * w, roll: 0 },
    { bone: "neck_01", pitch: (spec.chinTuck - pitch * 0.26) * w, yaw: (-(baseYaw * 0.25 + upperYaw * 0.20) + counterYaw * 0.44) * w, roll: 0 },
    { bone: "head", pitch: (spec.chinTuck * 0.65 - pitch * 0.20) * w, yaw: (-(baseYaw * 0.25 + upperYaw * 0.20) + counterYaw * 0.48) * w, roll: 0 },
  ];

  // Guard Arms (ONLY in idle — during walk let the natural walking animation swing arms & spine cleanly!)
  if (opts.state === "idle") {
    const armW = w * 0.72;
    const isRightLead = southpawK > 0.5;
    // In Southpaw, bring right fist forward toward opponent (+X) and tuck left fist neatly at chin/ribs!
    const lArmP = THREE.MathUtils.lerp(spec.leadArm[0], spec.rearArm[0] - 0.12, southpawK);
    const lArmY = THREE.MathUtils.lerp(spec.leadArm[1], -0.42, southpawK);
    const lArmR = THREE.MathUtils.lerp(spec.leadArm[2], -spec.rearArm[2], southpawK);
    const lForeP = THREE.MathUtils.lerp(spec.leadForearm[0], spec.rearForearm[0] + 0.16, southpawK);
    const lForeY = THREE.MathUtils.lerp(spec.leadForearm[1], -0.35, southpawK);
    const lForeR = THREE.MathUtils.lerp(spec.leadForearm[2], -spec.rearForearm[2], southpawK);

    const rArmP = THREE.MathUtils.lerp(spec.rearArm[0], spec.leadArm[0] + 0.32, southpawK);
    const rArmY = THREE.MathUtils.lerp(spec.rearArm[1], -0.48, southpawK);
    const rArmR = THREE.MathUtils.lerp(spec.rearArm[2], -spec.leadArm[2], southpawK);
    const rForeP = THREE.MathUtils.lerp(spec.rearForearm[0], spec.leadForearm[0] + 0.12, southpawK);
    const rForeY = THREE.MathUtils.lerp(spec.rearForearm[1], -0.42, southpawK);
    const rForeR = THREE.MathUtils.lerp(spec.rearForearm[2], -spec.leadForearm[2], southpawK);

    const bobA = Math.cos(ph) * spec.swayAmp * (isRightLead ? -1 : 1);
    deltas.push(
      { bone: "upperarm_l", pitch: (lArmP + bobA) * armW, yaw: lArmY * armW, roll: lArmR * armW },
      { bone: "lowerarm_l", pitch: lForeP * armW, yaw: lForeY * armW, roll: lForeR * armW },
      { bone: "upperarm_r", pitch: (rArmP - bobA) * armW, yaw: rArmY * armW, roll: rArmR * armW },
      { bone: "lowerarm_r", pitch: rForeP * armW, yaw: rForeY * armW, roll: rForeR * armW },
    );
  }

  // Strictly Flat-Sole Grounded Leg Base:
  // - ZERO thigh yaw, ZERO thigh roll (eliminates crooked/pigeon-toed ankles on the floor!)
  // - Exact flat-sole conservation: `thigh.pitch + calf.pitch + foot.pitch === 0` so BOTH soles stay 100% level on the floor!
  // - In Southpaw (`southpawK -> 1`), right leg strides clearly FORWARD toward opponent and left leg plants clearly BACK!
  if (opts.state === "idle" || opts.state === "guard") {
    const legW = opts.state === "idle" ? w : w * 0.72;
    const kb = spec.kneeBend * legW;

    // Step-switch visual foot swap arc (peaks smoothly at mid-switch, settles flat to 0 at end!)
    let stepLiftL = 0;
    let stepLiftR = 0;
    if (st.switchT > 0) {
      const u = 1 - st.switchT / STANCE_SWITCH_DURATION; // 0 -> 1
      const arc = Math.sin(u * Math.PI); // 0 -> 1 -> 0
      if (st.switchDir > 0) {
        // Switching Orthodox -> Southpaw: right leg steps forward, left leg steps back
        stepLiftR = arc * 0.26 * legW;
        stepLiftL = -arc * 0.14 * legW;
      } else {
        // Switching Southpaw -> Orthodox: left leg steps forward, right leg steps back
        stepLiftL = arc * 0.26 * legW;
        stepLiftR = -arc * 0.14 * legW;
      }
    }

    // Sagittal combat-axis stride swap in Southpaw: right thigh advances forward (+), left thigh plants back (-)
    const strideR = 0.20 * southpawK * legW;
    const strideL = -0.18 * southpawK * legW;

    // Exact flat-sole ankle conservation: thigh + calf + foot === 0.000!
    const thighL = kb + strideL + stepLiftL;
    const calfL = -2 * kb - strideL * 0.45 - Math.max(0, stepLiftL) * 1.5;
    const footL = -(thighL + calfL);

    const thighR = kb + strideR + stepLiftR;
    const calfR = -2 * kb - strideR * 0.55 - Math.max(0, stepLiftR) * 1.5;
    const footR = -(thighR + calfR);

    deltas.push(
      { bone: "thigh_l", pitch: thighL, yaw: 0, roll: 0 },
      { bone: "calf_l", pitch: calfL, yaw: 0, roll: 0 },
      { bone: "foot_l", pitch: footL, yaw: 0, roll: 0 },
      { bone: "thigh_r", pitch: thighR, yaw: 0, roll: 0 },
      { bone: "calf_r", pitch: calfR, yaw: 0, roll: 0 },
      { bone: "foot_r", pitch: footR, yaw: 0, roll: 0 },
    );
  }

  return {
    deltas,
    pelvisDrop: spec.pelvisDrop * w,
  };
}
