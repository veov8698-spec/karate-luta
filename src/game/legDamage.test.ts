import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  applyLegImpact,
  computeLegDamagePose,
  createLegDamageState,
  evaluateLegDamageModifiers,
  getLegTier,
  stepLegDamage,
} from "./legDamage";

describe("Progressive Localized Leg Damage System", () => {
  it("progresses cleanly across Tiers 0 -> 1 -> 2 and keeps persistent wear after severe trauma", () => {
    const st = createLegDamageState();
    assert.equal(getLegTier(st.left), 0);

    // Hit 1: initial contraction (still Tier 0 or early Tier 1 depending on power)
    const r1 = applyLegImpact(st, "left", 1, { bone: "thigh_l" });
    assert.ok(r1.newDamage > 15 && r1.newDamage < 30);

    // Hit 2: crosses into Tier 1 (compromised!)
    const r2 = applyLegImpact(st, "left", 2, { bone: "thigh_l", isHeavyLow: true });
    assert.equal(r2.tier, 1);

    // Hit 3: crosses into Tier 2 (severe localized leg damage!)
    const r3 = applyLegImpact(st, "left", 2, { bone: "thigh_l", isHeavyLow: true });
    assert.equal(r3.tier, 2);

    // Natural decay does NOT erase severe leg damage back to 0 within a round
    for (let i = 0; i < 60; i++) stepLegDamage(st, 0.1);
    assert.ok(st.left >= 50, `Severe leg damage should stay lingering/compromised, got ${st.left}`);
  });

  it("recommends tactical stance switch to protect damaged lead leg and reduces mobility & kick power", () => {
    const st = createLegDamageState();
    applyLegImpact(st, "left", 2, { bone: "thigh_l", isHeavyLow: true });
    applyLegImpact(st, "left", 2, { bone: "thigh_l", isHeavyLow: true });

    const mods = evaluateLegDamageModifiers(st, "left");
    assert.equal(mods.maxTier, 2);
    assert.equal(mods.worstLeg, "left");
    assert.equal(mods.recommendSwitchTo, "right", "Should recommend switching right leg forward to protect hurt left leg");
    assert.ok(mods.walkSpeedMult < 0.80, `Severe damage should visibly reduce walk speed, got ${mods.walkSpeedMult}`);
    assert.ok(mods.kickRateMult.left < 0.85, "Damaged leg kicks must be noticeably slower");
    assert.equal(mods.kickRateMult.right, 1.0, "Healthy leg keeps full kick speed");
    assert.ok(mods.vulnerabilityMult > 1.3, "Further hits to injured leg must trigger stronger buckle reactions");
  });

  it("generates grounded biomechanical limp & weight-unloading bone deltas when damaged", () => {
    const st = createLegDamageState();
    assert.equal(computeLegDamagePose(st, 0, { state: "idle" }).deltas.length, 0);

    applyLegImpact(st, "left", 2, { bone: "thigh_l", isHeavyLow: true });
    applyLegImpact(st, "left", 2, { bone: "thigh_l", isHeavyLow: true });

    const pose = computeLegDamagePose(st, 0.3, { state: "walk", walkSpeed: 0.7 });
    assert.ok(pose.deltas.length >= 6, "Severely damaged leg must drive visible limp & protective posture");
    assert.ok(pose.pelvisDrop < -0.015, "Limping drops pelvis gently toward unloaded step");
    const calfL = pose.deltas.find((d) => d.bone === "calf_l");
    assert.ok(calfL && calfL.pitch < -0.15, "Injured knee stays noticeably bent/unloaded");
  });
});
