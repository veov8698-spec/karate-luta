import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  createAwakeningState,
  addAwakeningEnergy,
  stepAwakening,
  getAwakeningVisuals,
  getAwakeningDamageMult,
  computeJumpSpinHeadSnap,
  computeJumpSpinApproach,
  computeEnergyGain,
  AWAKENING_BURST_DURATION,
  AWAKENING_IMPACT_DURATION,
} from "./awakening.ts";

describe("Awakening energy & burst lifecycle", () => {
  it("accumulates energy and automatically triggers awakening at 100%", () => {
    let st = createAwakeningState();
    assert.equal(st.energy, 0);
    assert.equal(st.active, false);
    assert.equal(getAwakeningDamageMult(st), 1.0);

    let res = addAwakeningEnergy(st, 60);
    st = res.state;
    assert.equal(res.triggered, false);
    assert.equal(st.active, false);
    assert.equal(st.energy, 60);

    res = addAwakeningEnergy(st, 45);
    st = res.state;
    assert.equal(res.triggered, true);
    assert.equal(st.active, true);
    assert.equal(st.energy, 100);
    assert.equal(st.elapsed, 0);
    assert.ok(getAwakeningDamageMult(st) > 1.3);
  });

  it("transitions smoothly from impact frame -> burst -> sustained aura -> full drain", () => {
    let st = addAwakeningEnergy(createAwakeningState(), 100).state;
    const atStart = getAwakeningVisuals(st);
    assert.equal(atStart.impactFrame, 1);
    assert.equal(atStart.burstIntensity, 1);
    assert.ok(atStart.airDistortion > 0.5);

    // After impact frame ends, burst is still settling
    st = stepAwakening(st, AWAKENING_IMPACT_DURATION + 0.05);
    const midBurst = getAwakeningVisuals(st);
    assert.equal(midBurst.impactFrame, 0);
    assert.ok(midBurst.burstIntensity > 0 && midBurst.burstIntensity < 1);
    assert.ok(midBurst.somberShading > 0.8);
    assert.ok(midBurst.fistSpiralIntensity > 0.8);

    // After burst finishes, settles cleanly into sustained aura
    st = stepAwakening(st, AWAKENING_BURST_DURATION);
    const sustained = getAwakeningVisuals(st);
    assert.equal(sustained.burstIntensity, 0);
    assert.ok(sustained.auraIntensity > 0.85);
    assert.ok(sustained.somberShading > 0.9);
    assert.ok(sustained.clothTurbulence > 0.8);
    assert.ok(sustained.groundWindIntensity > 0.8);

    // Drain completely back to normal
    for (let i = 0; i < 150; i++) {
      st = stepAwakening(st, 0.1);
    }
    assert.equal(st.active, false);
    assert.equal(st.energy, 0);
    assert.equal(getAwakeningDamageMult(st), 1.0);
    const afterEnd = getAwakeningVisuals(st);
    assert.equal(afterEnd.auraIntensity, 0);
    assert.equal(afterEnd.somberShading, 0);
  });
});

describe("Jumping spinning kick head targeting", () => {
  it("snaps undefended k540 and finisher flush to head when in strike envelope", () => {
    const res = computeJumpSpinHeadSnap({
      moveId: "k540",
      frame: 39,
      isGuarding: false,
      horizontalDist: 1.15,
      footToHeadDist: 0.42,
      rawHitRegion: null,
    });
    assert.equal(res.shouldConnect, true);
    assert.equal(res.region, "head");
    assert.equal(res.bone, "head");
    assert.equal(res.blocked, false);
    assert.equal(res.snappedToHead, true);

    // Even if raw collision brushed torso/shoulder while undefended, elevates to clean head hit
    const elevated = computeJumpSpinHeadSnap({
      moveId: "finisher",
      frame: 38,
      isGuarding: false,
      horizontalDist: 1.02,
      footToHeadDist: 0.35,
      rawHitRegion: "torso",
    });
    assert.equal(elevated.shouldConnect, true);
    assert.equal(elevated.region, "head");
    assert.equal(elevated.blocked, false);
  });

  it("respects opponent guard when defending", () => {
    const res = computeJumpSpinHeadSnap({
      moveId: "k540",
      frame: 39,
      isGuarding: true,
      horizontalDist: 1.1,
      footToHeadDist: 0.38,
      rawHitRegion: "head",
    });
    assert.equal(res.shouldConnect, true);
    assert.equal(res.blocked, true);
  });

  it("does not connect when opponent is completely out of range", () => {
    const res = computeJumpSpinHeadSnap({
      moveId: "k540",
      frame: 39,
      isGuarding: false,
      horizontalDist: 2.6,
      footToHeadDist: 1.8,
      rawHitRegion: null,
    });
    assert.equal(res.shouldConnect, false);
    assert.equal(res.region, null);
  });

  it("closes horizontal gap smoothly during takeoff for k540", () => {
    const step = computeJumpSpinApproach("k540", 26, 1.85, 0.016);
    assert.ok(step > 0.03 && step < 0.1);
    assert.equal(computeJumpSpinApproach("k540", 26, 0.85, 0.016), 0);
    assert.equal(computeJumpSpinApproach("jab", 26, 1.85, 0.016), 0);
  });
});

describe("Skill-based Energy gain", () => {
  it("gives very little energy for single isolated pokes or blocks and zero passive spam for defender", () => {
    const poke = computeEnergyGain({
      blocked: false,
      region: "torso",
      combo: 1,
      power: 1,
      kind: "punch",
      counter: false,
    });
    assert.ok(poke.attackerGain <= 3);
    assert.equal(poke.defenderGain, 0);

    const blocked = computeEnergyGain({
      blocked: true,
      region: "head",
      combo: 1,
      power: 2,
      kind: "kick",
      counter: false,
    });
    assert.equal(blocked.attackerGain, 0);
    assert.ok(blocked.defenderGain <= 1.5);
  });

  it("rewards combos and clean flush head strikes significantly more than basic hits", () => {
    const poke = computeEnergyGain({
      blocked: false,
      region: "torso",
      combo: 1,
      power: 1,
      kind: "punch",
      counter: false,
    });
    const combo3 = computeEnergyGain({
      blocked: false,
      region: "torso",
      combo: 3,
      power: 2,
      kind: "punch",
      counter: false,
    });
    const headKick = computeEnergyGain({
      blocked: false,
      region: "head",
      combo: 2,
      power: 3,
      kind: "kick",
      counter: false,
      spin: true,
    });

    assert.ok(combo3.attackerGain >= poke.attackerGain * 4);
    assert.ok(headKick.attackerGain > combo3.attackerGain);
    assert.ok(headKick.attackerGain <= 32);
    assert.ok(headKick.defenderGain <= 3);
  });
});

