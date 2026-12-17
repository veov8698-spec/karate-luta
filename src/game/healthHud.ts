// Dynamic Fighting-Game Health, Combo Damage Trail, Recoverable Grey HP & Guard Integrity Engine
// - Pure decoupled state machine for smooth Tekken/Street-Fighter style vitality presentation
// - Tracks:
//     1. Instant actual HP (0..100)
//     2. Delayed red combo trail HP (holds during active combo, then drains smoothly)
//     3. Recoverable grey/silver HP (portion of heavy combo/chip damage that heals slowly when safe or attacking)
//     4. Guard/Posture integrity (0..100, depletes on blocked hits, recovers smoothly)
//     5. Impact flash & horizontal bar micro-shake impulse on every landed strike
// - Deterministic & unit-tested in healthHud.test.ts

export type HealthZone = "high" | "mid" | "danger";

export interface DynamicHealthState {
  /** Current actual HP (0..100) */
  hp: number;
  /** Trailing red damage bar (always >= hp), frozen while taking combo hits then smoothly drains */
  trailHp: number;
  /** Recoverable grey health ceiling (always >= hp and <= trailHp) */
  recoverableHp: number;
  /** Remaining hold timer before trailHp begins draining after last impact */
  trailHoldT: number;
  /** Time elapsed since fighter last took damage (used to unlock gentle recoverable HP regen) */
  sinceDamageT: number;
  /** Guard / Posture integrity (0..100) */
  guard: number;
  /** 0..1 white impact flash intensity across health bar */
  flash: number;
  /** 0..1 horizontal hit-shake intensity on health bar */
  shake: number;
  /** Total damage chunk currently accumulated in the active incoming combo */
  pendingComboDmg: number;
}

export function createDynamicHealthState(initialHp = 100): DynamicHealthState {
  const hp = Math.max(0, Math.min(100, initialHp));
  return {
    hp,
    trailHp: hp,
    recoverableHp: hp,
    trailHoldT: 0,
    sinceDamageT: 10,
    guard: 100,
    flash: 0,
    shake: 0,
    pendingComboDmg: 0,
  };
}

export function getHealthZone(hp: number): HealthZone {
  if (hp <= 28) return "danger";
  if (hp <= 56) return "mid";
  return "high";
}

/**
 * Registers a hit against this fighter's health/guard bar.
 * - On clean hit: drops actual HP, freezes red trail bar so the whole combo chunk reads vividly,
 *   leaves ~26% recoverable grey health (unless KO), and triggers crisp bar flash + micro-shake!
 * - On blocked hit: trims guard integrity + small chip damage with 75% recoverable grey health.
 */
export function registerHealthHit(
  st: DynamicHealthState,
  newActualHp: number,
  opts: { blocked?: boolean; power?: number; comboCount?: number } = {},
): void {
  const oldHp = st.hp;
  const clampedHp = Math.max(0, Math.min(100, newActualHp));
  const delta = Math.max(0, oldHp - clampedHp);
  const power = opts.power ?? 1;

  if (opts.blocked) {
    // Blocked strike: drains guard posture & leaves minor recoverable chip (78% recoverable)
    const guardDrain = 8 + power * 7.5;
    st.guard = Math.max(0, st.guard - guardDrain);
    if (delta > 0) {
      if (st.trailHoldT <= 0) st.trailHp = Math.max(st.trailHp, oldHp);
      st.hp = clampedHp;
      const baseRec = Math.max(st.recoverableHp, oldHp);
      st.recoverableHp = Math.max(clampedHp, Math.min(100, baseRec - delta * 0.22));
      st.trailHoldT = Math.max(st.trailHoldT, 0.42);
      st.sinceDamageT = 0;
    }
    st.flash = Math.max(st.flash, 0.35);
    st.shake = Math.max(st.shake, 0.28 + power * 0.08);
    return;
  }

  // Clean hit!
  if (delta > 0) {
    if (st.trailHoldT <= 0) {
      st.trailHp = Math.max(st.trailHp, oldHp);
      st.pendingComboDmg = delta;
    } else {
      st.pendingComboDmg += delta;
    }
    st.hp = clampedHp;

    // On KO, clear recoverable grey HP so lethal drop looks decisive!
    if (clampedHp <= 0) {
      st.recoverableHp = 0;
    } else {
      const recShare = 0.28;
      const baseRec = Math.max(st.recoverableHp, oldHp);
      st.recoverableHp = Math.max(clampedHp, Math.min(st.trailHp, baseRec - delta * (1 - recShare)));
    }

    // Hold red combo trail longer during multi-hit combos so player sees the full brutal bar chunk!
    const comboBonus = Math.min(0.45, Math.max(0, (opts.comboCount ?? 1) - 1) * 0.08);
    st.trailHoldT = 0.56 + comboBonus;
    st.sinceDamageT = 0;
    st.flash = Math.min(1.0, 0.55 + power * 0.16);
    st.shake = Math.min(1.0, 0.42 + power * 0.18);
  }
}

/**
 * Steps the dynamic health bar smoothly every frame:
 * - Decays flash & shake rapidly
 * - Drains red damage trail smoothly once combo hold window expires
 * - Regenerates guard integrity & recoverable grey HP when safe
 * - Syncs any external HP changes (e.g. training heal or round reset) cleanly
 */
export function stepDynamicHealth(
  st: DynamicHealthState,
  liveHp: number,
  dt: number,
  opts: { isGuarding?: boolean; isAttacking?: boolean; allowRecoverableRegen?: boolean } = {},
): number {
  const safeDt = Math.max(0, Math.min(0.05, dt));
  const clampedLive = Math.max(0, Math.min(100, liveHp));

  // If external code healed or reset the round (HP jumped up significantly), sync cleanly
  if (clampedLive > st.hp + 1.5) {
    st.hp = clampedLive;
    st.trailHp = Math.max(st.trailHp, clampedLive);
    if (clampedLive >= 99.5) {
      st.trailHp = 100;
      st.recoverableHp = 100;
      st.guard = 100;
      st.trailHoldT = 0;
      st.pendingComboDmg = 0;
      st.flash = 0;
      st.shake = 0;
    } else {
      st.recoverableHp = Math.max(st.recoverableHp, clampedLive);
    }
  } else if (clampedLive < st.hp - 0.01) {
    // Catch any direct HP reduction (e.g., comboCinematic) that bypassed registerHealthHit
    registerHealthHit(st, clampedLive, { blocked: false, power: 2 });
  }

  st.sinceDamageT += safeDt;

  // Decay flash & horizontal hit-shake briskly
  st.flash = Math.max(0, st.flash - safeDt * 4.8);
  st.shake = Math.max(0, st.shake - safeDt * 6.2);

  // Red combo damage trail: freezes during trailHoldT, then drains decisively!
  if (st.trailHoldT > 0) {
    st.trailHoldT = Math.max(0, st.trailHoldT - safeDt);
    if (st.trailHoldT === 0) {
      st.pendingComboDmg = 0;
    }
  } else if (st.trailHp > st.hp) {
    const drainSpeed = 24 + (st.trailHp - st.hp) * 1.45;
    st.trailHp = Math.max(st.hp, st.trailHp - drainSpeed * safeDt);
  } else {
    st.trailHp = st.hp;
  }

  // Guard integrity regenerates smoothly when not actively blocking
  if (!opts.isGuarding && st.guard < 100) {
    st.guard = Math.min(100, st.guard + (st.sinceDamageT > 1.2 ? 14 : 6) * safeDt);
  }

  // Recoverable grey health slowly heals back into real HP when untouched for > 2.2s (or landing offense)
  let regenDelta = 0;
  if (
    opts.allowRecoverableRegen !== false &&
    st.hp > 0 &&
    st.recoverableHp > st.hp + 0.05 &&
    (st.sinceDamageT >= 2.2 || opts.isAttacking)
  ) {
    const rate = opts.isAttacking ? 3.2 : 2.1;
    regenDelta = Math.min(st.recoverableHp - st.hp, rate * safeDt);
    st.hp = Math.min(100, st.hp + regenDelta);
  }
  // Keep recoverable ceiling cleanly bounded
  if (st.recoverableHp < st.hp) st.recoverableHp = st.hp;
  if (st.sinceDamageT > 5.5 && st.recoverableHp > st.hp) {
    st.recoverableHp = Math.max(st.hp, st.recoverableHp - 2.4 * safeDt);
  }

  return regenDelta;
}
