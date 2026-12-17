export interface AwakeningState {
  energy: number;
  active: boolean;
  elapsed: number;
  burstDuration: number;
  impactFrameDuration: number;
  drainRate: number;
}

export interface AwakeningVisuals {
  auraIntensity: number;
  burstIntensity: number;
  impactFrame: number;
  somberShading: number;
  fistSpiralIntensity: number;
  airDistortion: number;
  clothTurbulence: number;
  groundWindIntensity: number;
}

export interface JumpSpinHeadSnapInput {
  moveId: string;
  frame: number;
  isGuarding: boolean;
  horizontalDist: number;
  footToHeadDist: number;
  rawHitRegion: "head" | "torso" | "leg" | null;
}

export interface JumpSpinHeadSnapResult {
  shouldConnect: boolean;
  region: "head" | "torso" | "leg" | null;
  bone: string | null;
  blocked: boolean;
  snappedToHead: boolean;
}

export const AWAKENING_BURST_DURATION = 0.95;
export const AWAKENING_IMPACT_DURATION = 0.26;
export const AWAKENING_DRAIN_RATE = 9.0; // ~11.1 seconds of awakened state

export function createAwakeningState(): AwakeningState {
  return {
    energy: 0,
    active: false,
    elapsed: 0,
    burstDuration: AWAKENING_BURST_DURATION,
    impactFrameDuration: AWAKENING_IMPACT_DURATION,
    drainRate: AWAKENING_DRAIN_RATE,
  };
}

export function addAwakeningEnergy(
  state: AwakeningState,
  delta: number,
  allowTrigger = true,
): { state: AwakeningState; triggered: boolean } {
  if (delta <= 0) return { state, triggered: false };
  if (state.active) {
    // Already awakened: do not re-trigger or stall drain
    return { state, triggered: false };
  }
  const nextEnergy = Math.min(100, Math.max(0, state.energy + delta));
  if (nextEnergy >= 100 && allowTrigger) {
    return {
      state: {
        ...state,
        energy: 100,
        active: true,
        elapsed: 0,
      },
      triggered: true,
    };
  }
  return {
    state: {
      ...state,
      energy: nextEnergy,
    },
    triggered: false,
  };
}

export function triggerAwakeningNow(state: AwakeningState): AwakeningState {
  return {
    ...state,
    energy: 100,
    active: true,
    elapsed: 0,
  };
}

export function stepAwakening(state: AwakeningState, dt: number): AwakeningState {
  if (!state.active || dt <= 0) return state;
  const nextElapsed = state.elapsed + dt;
  const nextEnergy = Math.max(0, state.energy - state.drainRate * dt);
  if (nextEnergy <= 0) {
    return {
      ...state,
      energy: 0,
      active: false,
      elapsed: nextElapsed,
    };
  }
  return {
    ...state,
    energy: nextEnergy,
    elapsed: nextElapsed,
  };
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

export function getAwakeningVisuals(state: AwakeningState): AwakeningVisuals {
  if (!state.active) {
    // Slight subtle pre-charge glow when energy > 80%
    const pre = smoothstep(82, 100, state.energy) * 0.14;
    return {
      auraIntensity: pre,
      burstIntensity: 0,
      impactFrame: 0,
      somberShading: 0,
      fistSpiralIntensity: pre * 1.4,
      airDistortion: 0,
      clothTurbulence: pre * 0.5,
      groundWindIntensity: 0,
    };
  }

  const tailFade = smoothstep(0, 14, state.energy);
  const burstRaw = 1 - clamp01(state.elapsed / state.burstDuration);
  const burstIntensity = burstRaw * burstRaw;
  const impactFrame = 1 - clamp01(state.elapsed / state.impactFrameDuration);
  const rampIn = smoothstep(0, 0.14, state.elapsed);
  const sustained = rampIn * tailFade;

  return {
    auraIntensity: clamp01(sustained * 0.92 + burstIntensity * 0.35),
    burstIntensity,
    impactFrame,
    somberShading: clamp01(sustained * 0.96 + burstIntensity * 0.25),
    fistSpiralIntensity: clamp01(sustained * 1.0 + burstIntensity * 0.2),
    airDistortion: clamp01(sustained * 0.58 + burstIntensity * 0.65),
    clothTurbulence: clamp01(sustained * 0.9 + burstIntensity * 0.5),
    groundWindIntensity: clamp01(sustained * 0.85 + burstIntensity * 0.6),
  };
}

export function getAwakeningDamageMult(state: AwakeningState): number {
  return state.active ? 1.38 : 1.0;
}

export function getAwakeningPushMult(state: AwakeningState): number {
  return state.active ? 1.26 : 1.0;
}

export interface EnergyGainInput {
  blocked: boolean;
  region: "head" | "torso" | "armL" | "armR" | "legs";
  combo: number;
  power: number;
  kind: "punch" | "kick" | "elbow" | "knee";
  counter: boolean;
  spin?: boolean;
}

export interface EnergyGainResult {
  attackerGain: number;
  defenderGain: number;
}

/**
 * Skill-based Energy gain:
 * - Isolated pokes & blocks build very little meter (prevents both fighters from filling too fast)
 * - Rewards chaining real combos (combo >= 2), landing clean flush head hits, counters, and spinning strikes
 * - Defender receives almost zero passive meter (only minor grit on heavy combos/headshots)
 */
export function computeEnergyGain(input: EnergyGainInput): EnergyGainResult {
  const { blocked, region, combo, power, kind, counter, spin } = input;
  if (blocked) {
    return {
      attackerGain: 0,
      defenderGain: power >= 3 ? 1.5 : 0.5,
    };
  }

  let att = 2.0; // Minimal baseline for a single isolated non-head body/leg poke
  if (combo === 2) att += 5.0;
  else if (combo === 3) att += 9.0;
  else if (combo >= 4) att += 13.0;

  // Flush precision head strike ("acerta certeiro na cabeça")
  if (region === "head") {
    att += kind === "kick" ? 16.0 : 11.0;
    if (spin) att += 5.0;
  } else if (spin && power >= 3) {
    att += 4.5;
  }

  // Counter-hit precision reward
  if (counter) {
    att += 7.5;
  }

  // Cap single-hit spike so one blow never fills more than ~32% alone
  att = Math.min(32, att);

  // Defender does NOT get fast free energy just from getting hit
  const def = region === "head" || combo >= 3 ? 2.5 : 0;

  return {
    attackerGain: Number(att.toFixed(2)),
    defenderGain: Number(def.toFixed(2)),
  };
}

export function isJumpSpinHeadKick(moveId: string): boolean {
  return moveId === "k540" || moveId === "finisher";
}

/**
 * Computes controlled horizontal closing motion during the takeoff & mid-air
 * approach of a jumping spinning kick so the kicking foot physically sweeps
 * straight through the defender's head pocket (~0.94m) instead of falling short.
 */
export function computeJumpSpinApproach(
  moveId: string,
  frame: number,
  horizontalDist: number,
  dt: number,
): number {
  if (!isJumpSpinHeadKick(moveId) || dt <= 0) return 0;
  // Close distance during windup and takeoff before impact frame (~38)
  if (frame < 10 || frame > 37) return 0;
  const idealDist = 0.94;
  if (horizontalDist <= idealDist || horizontalDist > 2.55) return 0;
  const gap = horizontalDist - idealDist;
  const maxSpeed = frame < 24 ? 2.4 : 3.2;
  return Math.min(gap, maxSpeed * dt);
}

/**
 * Resolves head-priority targeting for jumping spinning kicks (540 / Finisher).
 * When undefended, any connection or close head-envelope sweep snaps flush onto
 * the opponent's head. When guarding, it respects the block cleanly.
 */
export function computeJumpSpinHeadSnap(
  input: JumpSpinHeadSnapInput,
): JumpSpinHeadSnapResult {
  const { moveId, frame, isGuarding, horizontalDist, footToHeadDist, rawHitRegion } = input;
  if (!isJumpSpinHeadKick(moveId)) {
    return {
      shouldConnect: rawHitRegion !== null,
      region: rawHitRegion,
      bone: null,
      blocked: rawHitRegion !== null && isGuarding,
      snappedToHead: false,
    };
  }

  const inPeakWindow = frame >= 33 && frame <= 46;
  const inUndefendedEnvelope =
    inPeakWindow && horizontalDist <= 1.68 && footToHeadDist <= 0.66;
  const inGuardEnvelope =
    inPeakWindow && horizontalDist <= 1.56 && footToHeadDist <= 0.54;

  if (isGuarding) {
    const connects = rawHitRegion !== null || inGuardEnvelope;
    return {
      shouldConnect: connects,
      region: connects ? "head" : null,
      bone: connects ? "head" : null,
      blocked: connects,
      snappedToHead: connects,
    };
  }

  // Undefended: flush head impact guaranteed when raw capsule connects OR foot sweeps head envelope
  if (rawHitRegion !== null || inUndefendedEnvelope) {
    return {
      shouldConnect: true,
      region: "head",
      bone: "head",
      blocked: false,
      snappedToHead: true,
    };
  }

  return {
    shouldConnect: false,
    region: null,
    bone: null,
    blocked: false,
    snappedToHead: false,
  };
}
