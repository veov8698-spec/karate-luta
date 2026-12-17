import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  adaptMoveToStance,
  applyPostMoveStance,
  computeChainStartOffset,
  computeFighterRootYaw,
  computeKarateStancePose,
  createAdaptiveStanceState,
  getStanceSpec,
  StanceStyle,
  stepAdaptiveStance,
  stepSmoothYaw,
  toggleStance,
} from "./adaptiveStance";

describe("Adaptive Stance, Real Back-to-Spectators Base Switch & Grounded Floor Postures", () => {
  it("switches to right-foot-forward (Southpaw) after a rear right kick and preserves it while walking", () => {
    const st = createAdaptiveStanceState("left");
    assert.equal(st.leadFoot, "left");

    applyPostMoveStance(st, "lowR", "ball_r", { power: 2 });
    assert.equal(st.leadFoot, "right", "Right rear kick must land right leg forward (Southpaw)");
    assert.ok(st.hipYaw > 0.15, "Residual hip follow-through must carry after right kick");

    for (let i = 0; i < 30; i++) {
      stepAdaptiveStance(st, 1 / 60, { isWalking: true, walkDir: 1 });
    }
    assert.equal(st.leadFoot, "right", "Walking must preserve Southpaw base");
    assert.ok(st.stanceBlend > 0.75, `stanceBlend should converge toward +1 (Southpaw), got ${st.stanceBlend}`);
  });

  it("supports manual [Q] stance toggle with step-switch timer and turns fighter's back to spectators while looking forward", () => {
    const st = createAdaptiveStanceState("left");
    const orthoYaw = computeFighterRootYaw(1, st.stanceBlend, "idle");
    assert.ok(orthoYaw.backTurnYaw < 0, "Orthodox should angle chest slightly open toward spectators");

    const next = toggleStance(st);
    assert.equal(next, "right");
    assert.ok(st.switchT > 0.25, "Manual stance toggle must trigger smooth foot-swap step timer");

    // Step through the smooth switch transition
    for (let i = 0; i < 36; i++) {
      stepAdaptiveStance(st, 1 / 60, {});
    }
    assert.ok(st.stanceBlend > 0.85, "Stance blend should reach Southpaw smoothly");

    const southYawP1 = computeFighterRootYaw(1, st.stanceBlend, "idle");
    const southYawP2 = computeFighterRootYaw(-1, st.stanceBlend, "idle");
    assert.ok(southYawP1.backTurnYaw > 0.85, `P1 Southpaw must turn back cleanly toward spectators (+0.85 rad), got ${southYawP1.backTurnYaw}`);
    assert.ok(southYawP2.backTurnYaw > 0.85, `P2 Southpaw must turn back cleanly toward spectators (+0.85 rad), got ${southYawP2.backTurnYaw}`);

    // Verify head & neck counter-rotate in the OPPOSITE world yaw direction so eyes stay locked straight ahead!
    const poseP1 = computeKarateStancePose("kyokushin", st, 0, { state: "idle", face: 1 });
    const headP1 = poseP1.deltas.find((d) => d.bone === "head")!;
    const neckP1 = poseP1.deltas.find((d) => d.bone === "neck_01")!;
    assert.ok(headP1.yaw < -0.25 && neckP1.yaw < -0.20, "Head and neck must counter-rotate smoothly to look straight ahead over shoulder");
  });

  it("adapts follow-up moves naturally when fighting from Southpaw (right leg forward) or chaining", () => {
    const st = createAdaptiveStanceState("right");
    st.lastStrikeSide = "right";

    assert.equal(adaptMoveToStance("lowL", st, { isChaining: true }), "wheel");
    assert.equal(adaptMoveToStance("lowL", st, { isChaining: false }), "lowR");
    assert.equal(adaptMoveToStance("elbowSide", st, { isChaining: false }), "elbowSideL");
    assert.equal(adaptMoveToStance("round", st, { isChaining: true }), "wheel");

    const skipSec = computeChainStartOffset(16, 30, { isChaining: true, isSpin: false });
    assert.ok(skipSec > 0.1 && skipSec < 0.35, `Expected smooth windup skip in (0.1..0.35s), got ${skipSec}`);
    assert.equal(computeChainStartOffset(16, 30, { isChaining: false }), 0);
  });

  it("defines 5 distinct grounded Karate stances with ZERO crooked ankle/thigh twisting and exact flat-sole conservation", () => {
    const styles: StanceStyle[] = ["kyokushin", "ichigeki", "ironwall", "aggressive", "agile"];
    const signatures = new Set<string>();

    for (const style of styles) {
      const spec = getStanceSpec(style);
      for (const lead of ["left", "right"] as const) {
        const st = createAdaptiveStanceState(lead);
        const pose = computeKarateStancePose(style, st, 0.25, { state: "idle", face: 1 });

        assert.ok(pose.deltas.length >= 10, `${style} must specify full-body karate kamae bones`);
        assert.ok(pose.pelvisDrop <= 0, `${style} must stay grounded (pelvisDrop <= 0)`);

        const thighL = pose.deltas.find((d) => d.bone === "thigh_l")!;
        const calfL = pose.deltas.find((d) => d.bone === "calf_l")!;
        const footL = pose.deltas.find((d) => d.bone === "foot_l")!;
        const thighR = pose.deltas.find((d) => d.bone === "thigh_r")!;
        const calfR = pose.deltas.find((d) => d.bone === "calf_r")!;
        const footR = pose.deltas.find((d) => d.bone === "foot_r")!;

        // ZERO crooked thigh yaw/roll twisting!
        assert.equal(thighL.yaw, 0, `${style} left thigh must have zero crooked yaw`);
        assert.equal(thighL.roll, 0, `${style} left thigh must have zero crooked roll`);
        assert.equal(thighR.yaw, 0, `${style} right thigh must have zero crooked yaw`);
        assert.equal(thighR.roll, 0, `${style} right thigh must have zero crooked roll`);

        // Exact flat-sole pitch conservation: thigh + calf + foot === 0 -> sole stays 100% level on dojo floor!
        assert.ok(Math.abs(thighL.pitch + calfL.pitch + footL.pitch) < 1e-6, `${style} left sole must stay 100% parallel to floor`);
        assert.ok(Math.abs(thighR.pitch + calfR.pitch + footR.pitch) < 1e-6, `${style} right sole must stay 100% parallel to floor`);
      }

      const sig = `${spec.torsoYaw.toFixed(2)}:${spec.torsoPitch.toFixed(2)}:${spec.kneeBend.toFixed(2)}:${spec.leadArm[0].toFixed(2)}`;
      signatures.add(sig);
    }

    assert.equal(signatures.size, 5, "All 5 Karate styles must have distinct biomechanical stance profiles");
  });

  it("smoothly damps root yaw along the shortest angular arc with zero 1-frame snap spins", () => {
    const start = Math.PI / 2;
    const target = Math.PI / 2 + 1.52;
    const afterOneFrame = stepSmoothYaw(start, target, 10.5, 1 / 60);
    assert.ok(afterOneFrame > start && afterOneFrame < start + 0.35, `Must advance smoothly in 1 frame, got ${afterOneFrame - start}`);

    let cur = start;
    for (let i = 0; i < 45; i++) cur = stepSmoothYaw(cur, target, 10.5, 1 / 60);
    assert.ok(Math.abs(cur - target) < 0.01, `Should converge smoothly to target yaw, got delta=${Math.abs(cur - target)}`);

    // Verify shortest-arc wrap across ±PI boundary (never takes the long ~300° spin!)
    const wrapStep = stepSmoothYaw(Math.PI - 0.1, -Math.PI + 0.1, 10.5, 1 / 60);
    assert.ok(wrapStep > Math.PI - 0.1 && wrapStep < Math.PI + 0.1, `Must cross ±PI via shortest arc, got ${wrapStep}`);
  });
});
