// Progressive Localized Leg Damage System (Per-Leg Left/Right Tracking)
// - Tracks repeated low-kick impacts on left and right legs with 3 progressive tiers:
//     Tier 0 (0..24): Fresh / initial contraction & subtle weight shift
//     Tier 1 (25..59): Bruised / compromised -> favoring limp, tactical switch to tuck injured leg behind, -14% speed
//     Tier 2 (60..100): Severe damage -> pronounced limp, protective low posture, -28% movement, weakened/slowed injured-leg kicks
// - Produces grounded biomechanical limp bone deltas & gameplay modifiers (zero floating or knee snapping!)
import * as THREE from "three";
import type { AnatomicalBoneDelta } from "./combatReactions";
import type { LeadFoot } from "./adaptiveStance";

export type LegDamageTier = 0 | 1 | 2;

export interface LegDamageState {
  /** 0..100 cumulative localized damage on left leg (thigh/knee/shin) */
  left: number;
  /** 0..100 cumulative localized damage on right leg (thigh/knee/shin) */
  right: number;
  leftHits: number;
  rightHits: number;
  lastStruckLeg: LeadFoot;
  /** Recent impact wince timer (decays over ~2.2s while permanent localized wear lingers much slower!) */
  recentWinceT: number;
}

export interface LegDamageModifiers {
  /** Worst damage tier across both legs (0, 1, or 2) */
  maxTier: LegDamageTier;
  leftTier: LegDamageTier;
  rightTier: LegDamageTier;
  /** Which leg is more injured (null if both Tier 0) */
  worstLeg: LeadFoot | null;
  /** Multiplier on walking speed (1.0 -> 0.86 -> 0.72) */
  walkSpeedMult: number;
  /** Multiplier on dash impulse (1.0 -> 0.88 -> 0.74) */
  dashSpeedMult: number;
  /** Multiplier on kick animation speed for left/right leg */
  kickRateMult: { left: number; right: number };
  /** Multiplier on kick damage/power for left/right leg */
  kickPowerMult: { left: number; right: number };
  /** Multiplier on incoming leg-buckle intensity when struck again on an injured leg */
  vulnerabilityMult: number;
  /** Whether the fighter should tactically switch stance to protect an injured lead leg */
  recommendSwitchTo: LeadFoot | null;
}

export function createLegDamageState(): LegDamageState {
  return {
    left: 0,
    right: 0,
    leftHits: 0,
    rightHits: 0,
    lastStruckLeg: "left",
    recentWinceT: 0,
  };
}

export function getLegTier(dmg: number): LegDamageTier {
  if (dmg >= 60) return 2;
  if (dmg >= 25) return 1;
  return 0;
}

/**
 * Determines which of the defender's legs receives a low-kick impact based on their current stance & hit bone.
 * In Kyokushin, low kicks primarily punish the exposed lead thigh/shin!
 */
export function resolveStruckLeg(bone: string, defenderLeadFoot: LeadFoot): LeadFoot {
  if (bone.endsWith("_l")) return "left";
  if (bone.endsWith("_r")) return "right";
  return defenderLeadFoot;
}

/**
 * Registers a localized leg impact and returns whether it crossed into a knockdown buckle threshold.
 * Unlike a reset-to-zero counter, persistent thigh bruising/weakness remains high after a knockdown so
 * the opponent visibly limps and protects that leg for the rest of the round!
 */
export function applyLegImpact(
  st: LegDamageState,
  leg: LeadFoot,
  power: number,
  opts: { bone?: string; combo?: number; isHeavyLow?: boolean } = {},
): {
  newDamage: number;
  tier: LegDamageTier;
  tierIncreased: boolean;
  triggersCollapseKd: boolean;
} {
  const prev = st[leg];
  const prevTier = getLegTier(prev);
  // Thigh hits accumulate bruising steadily; repeated strikes compound faster
  const isThigh = opts.bone?.includes("thigh") ?? true;
  const comboBonus = Math.min(8, Math.max(0, (opts.combo ?? 1) - 1) * 3.5);
  const delta = (10.5 + power * 8.5 + (opts.isHeavyLow ? 5 : 0) + comboBonus) * (isThigh ? 1.05 : 0.92);

  const next = Math.min(100, prev + delta);
  st[leg] = next;
  if (leg === "left") st.leftHits++;
  else st.rightHits++;
  st.lastStruckLeg = leg;
  st.recentWinceT = Math.min(2.6, 1.25 + power * 0.45);

  const nextTier = getLegTier(next);
  // Severe collapse knockdown when reaching critical leg trauma (92+), then keeps fighter heavily compromised at 72!
  const triggersCollapseKd = next >= 92 && prev < 92;
  if (triggersCollapseKd) {
    st[leg] = 74;
  }

  return {
    newDamage: st[leg],
    tier: getLegTier(st[leg]),
    tierIncreased: nextTier > prevTier,
    triggersCollapseKd,
  };
}

/**
 * Slowly recovers acute wince pain while keeping accumulated localized muscle trauma persistent across the round!
 */
export function stepLegDamage(st: LegDamageState, dt: number): void {
  if (dt <= 0) return;
  if (st.recentWinceT > 0) st.recentWinceT = Math.max(0, st.recentWinceT - dt);
  // Very slow natural recovery (only ~0.55 pts/sec, and never heals below floor of current injury tier!)
  for (const side of ["left", "right"] as const) {
    const v = st[side];
    if (v > 0) {
      const floor = v >= 60 ? 52 : v >= 25 ? 20 : 0;
      st[side] = Math.max(floor, v - 0.55 * dt);
    }
  }
}

/**
 * Evaluates gameplay, mobility, kick-capability, and tactical stance-switch modifiers from current leg damage.
 */
export function evaluateLegDamageModifiers(
  st: LegDamageState,
  currentLeadFoot: LeadFoot,
): LegDamageModifiers {
  const leftTier = getLegTier(st.left);
  const rightTier = getLegTier(st.right);
  const maxTier = Math.max(leftTier, rightTier) as LegDamageTier;
  const maxDmg = Math.max(st.left, st.right);

  let worstLeg: LeadFoot | null = null;
  if (maxTier > 0) {
    worstLeg = st.left >= st.right ? "left" : "right";
  }

  // Smooth continuous scaling across Tier 0 -> 1 -> 2
  const walkSpeedMult =
    maxTier === 2 ? THREE.MathUtils.lerp(0.78, 0.68, (maxDmg - 60) / 40)
    : maxTier === 1 ? THREE.MathUtils.lerp(0.92, 0.82, (maxDmg - 25) / 35)
    : 1.0;

  const dashSpeedMult =
    maxTier === 2 ? 0.74
    : maxTier === 1 ? 0.88
    : 1.0;

  const rateFor = (d: number) => (d >= 60 ? 0.76 : d >= 25 ? 0.90 : 1.0);
  const powerFor = (d: number) => (d >= 60 ? 0.72 : d >= 25 ? 0.88 : 1.0);

  // Recommend switching stance to tuck the injured lead leg behind when lead leg is meaningfully hurt and rear leg is healthier!
  const leadDmg = st[currentLeadFoot];
  const rearLeg: LeadFoot = currentLeadFoot === "left" ? "right" : "left";
  const rearDmg = st[rearLeg];
  let recommendSwitchTo: LeadFoot | null = null;
  if (leadDmg >= 28 && leadDmg - rearDmg >= 14) {
    recommendSwitchTo = rearLeg;
  }

  return {
    maxTier,
    leftTier,
    rightTier,
    worstLeg,
    walkSpeedMult,
    dashSpeedMult,
    kickRateMult: { left: rateFor(st.left), right: rateFor(st.right) },
    kickPowerMult: { left: powerFor(st.left), right: powerFor(st.right) },
    vulnerabilityMult: maxTier === 2 ? 1.48 : maxTier === 1 ? 1.22 : 1.0,
    recommendSwitchTo,
  };
}

/**
 * Computes visible grounded biomechanical limp, reduced weight-bearing on the injured leg,
 * and protective posture adjustments directly on the fighter's skeleton!
 */
export function computeLegDamagePose(
  st: LegDamageState,
  time: number,
  opts: { state: string; walkSpeed?: number },
): { deltas: AnatomicalBoneDelta[]; pelvisDrop: number } {
  if (opts.state === "knockdown" || opts.state === "dead" || opts.state === "getup" || opts.state === "jump") {
    return { deltas: [], pelvisDrop: 0 };
  }
  const maxDmg = Math.max(st.left, st.right);
  if (maxDmg < 22) return { deltas: [], pelvisDrop: 0 };

  // Normalized impairment severity 0..1 (begins visibly at Tier 1 = 25, pronounced at Tier 2 = 60..100)
  const sev = THREE.MathUtils.clamp((maxDmg - 22) / 68, 0, 1);
  const winceBoost = st.recentWinceT > 0 ? Math.min(0.28, st.recentWinceT * 0.14) : 0;
  const k = Math.min(1.0, sev + winceBoost) * (opts.state === "attack" ? 0.35 : 1.0);

  const hurt: LeadFoot = st.left >= st.right ? "left" : "right";
  const hurtTag = hurt === "left" ? "l" : "r";
  const goodTag = hurt === "left" ? "r" : "l";
  // Sign: +1 if left leg is hurt (lean/unload right), -1 if right leg is hurt (lean/unload left)
  const s = hurt === "left" ? 1 : -1;

  // Dynamic asymmetric limp hitch when walking on a damaged leg!
  const isWalking = opts.state === "walk" && (opts.walkSpeed ?? 0) > 0.15;
  const limpCycle = isWalking ? Math.max(0, Math.sin(time * 5.8)) : 0;
  const limpAmp = isWalking ? 0.55 + limpCycle * 0.75 : 0.65;

  // Injured knee stays slightly bent/unloaded and rotated slightly inward to shield the thigh,
  // torso tilts subtly away toward the healthy leg, and protective arm lowers slightly toward the hurt flank!
  const inwardRoll = hurt === "left" ? -0.14 * k * limpAmp : 0.14 * k * limpAmp;
  const deltas: AnatomicalBoneDelta[] = [
    { bone: `thigh_${hurtTag}`, pitch: 0.14 * k * limpAmp, yaw: s * 0.08 * k, roll: inwardRoll },
    { bone: `calf_${hurtTag}`, pitch: -0.28 * k * limpAmp, yaw: 0, roll: -inwardRoll * 0.3 },
    { bone: `foot_${hurtTag}`, pitch: 0.12 * k * limpAmp, yaw: 0, roll: 0 },
    // Healthy supporting leg takes the extra load cleanly
    { bone: `thigh_${goodTag}`, pitch: 0.06 * k, yaw: 0, roll: 0 },
    { bone: `calf_${goodTag}`, pitch: -0.12 * k, yaw: 0, roll: 0 },
    // Pelvis & lower spine dip slightly toward healthy side to unload the bruised leg
    { bone: "pelvis", pitch: -0.04 * k, yaw: -s * 0.08 * k, roll: -s * 0.08 * k * limpAmp },
    { bone: "spine_01", pitch: -0.08 * k, yaw: s * 0.06 * k, roll: s * 0.09 * k * limpAmp },
    { bone: "spine_02", pitch: -0.06 * k, yaw: 0, roll: s * 0.05 * k },
    // Protective lowering of the flank elbow when heavily compromised (Tier 2)
    ...(maxDmg >= 58
      ? [
          { bone: `upperarm_${hurtTag}`, pitch: -0.10 * k, yaw: s * 0.08 * k, roll: -s * 0.10 * k },
        ]
      : []),
  ];

  const pelvisDrop = -0.022 * k * (1 + limpCycle * 0.65);
  return { deltas, pelvisDrop };
}
