import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  KYOKUSHIN_COMBO_STEPS,
  computeAerialSpinKickPacing,
  computeAirborneSpinKnockdown,
  evaluateComboCamera,
} from "./comboCinematic";

describe("Kyokushin Brutal Cinematic Combo Choreography", () => {
  it("includes rapid punches, hooks, committed lateral slip dodge that holds flank through back-of-thigh kick, and aerial 540 head-kick finisher", () => {
    assert.equal(KYOKUSHIN_COMBO_STEPS.length, 8);
    const hasFastPunches = KYOKUSHIN_COMBO_STEPS.filter((s) => s.kind === "fist").length >= 4;
    const hasHooks = KYOKUSHIN_COMBO_STEPS.some((s) => s.anim.includes("HOOK"));
    const dodge = KYOKUSHIN_COMBO_STEPS.find((s) => s.isDodge)!;
    const backThigh = KYOKUSHIN_COMBO_STEPS.find((s) => s.kind === "foot" && s.region === "legs" && s.bone.includes("thigh"))!;
    const hasTorsoKnee = KYOKUSHIN_COMBO_STEPS.some((s) => s.kind === "foot" && s.region === "torso");
    const finale = KYOKUSHIN_COMBO_STEPS[KYOKUSHIN_COMBO_STEPS.length - 1];

    assert.equal(hasFastPunches, true, "Must include rapid punch & hook barrage");
    assert.equal(hasHooks, true, "Must include hooks");
    assert.ok(dodge && (dodge.attZEnd ?? 0) <= -0.50, "Lateral slip must commit clearly off-line in Z");
    assert.ok(
      backThigh && (backThigh.attZStart ?? 0) <= -0.50 && (backThigh.attZEnd ?? 0) <= -0.45,
      "Attacker must HOLD flanked lateral position throughout Beat 6 back-of-thigh kick instead of snapping back",
    );
    assert.equal(hasTorsoKnee, true, "Must include torso strike setting up the face finisher");
    assert.equal(finale.anim, "540_KICK", "Finale must use the aerial 540 spinning kick");
    assert.equal(finale.spin, true);
    assert.equal(finale.launch, true);
    assert.equal(finale.region, "head", "Finale spinning kick must target the opponent's face/head");
    assert.equal(finale.bone, "head");
  });

  it("enforces 3-phase aerial 540 kick pacing: slow on ground -> fast mid-air spin -> slow-motion right before & on head contact -> clean landing", () => {
    const groundLoad = computeAerialSpinKickPacing(0.10, 0.50);
    const airSpin = computeAerialSpinKickPacing(0.32, 0.50);
    const preImpactSlow = computeAerialSpinKickPacing(0.46, 0.50);
    const impactSlow = computeAerialSpinKickPacing(0.51, 0.50);
    const landed = computeAerialSpinKickPacing(0.95, 0.50);

    assert.equal(groundLoad.phase, "ground_load");
    assert.ok(groundLoad.timeScale < 0.55, `Ground wind-up must start slow, got ${groundLoad.timeScale}`);
    assert.equal(groundLoad.airHeight, 0, "Ground wind-up must stay planted on the floor");

    assert.equal(airSpin.phase, "air_spin");
    assert.ok(airSpin.timeScale > 1.35, `Mid-air spin must accelerate fast, got ${airSpin.timeScale}`);
    assert.ok(airSpin.airHeight > 0.04, `Mid-air spin must lift off the ground, got ${airSpin.airHeight}`);

    assert.equal(preImpactSlow.phase, "pre_impact_slow");
    assert.ok(preImpactSlow.timeScale < 0.28, `Pre-impact approach must drop into slow-motion, got ${preImpactSlow.timeScale}`);
    assert.ok(preImpactSlow.airHeight > 0.08, "Kick must remain at head-level airborne height on approach");

    assert.equal(impactSlow.phase, "impact_slow");
    assert.ok(impactSlow.timeScale < 0.24, `Skull contact must stay in dramatic slow-motion, got ${impactSlow.timeScale}`);
    assert.ok(Math.abs(impactSlow.clipTime - 1.26) < 0.08, `540_KICK clip must hit extended contact frame (~1.25s), got ${impactSlow.clipTime}`);

    assert.equal(landed.phase, "land");
    assert.equal(landed.airHeight, 0, "Attacker must return cleanly to floor height after landing");
  });

  it("spins knocked-down opponent cleanly through mid-air and zeroes all spin immediately on floor touchdown", () => {
    const midAir = computeAirborneSpinKnockdown(0.30, 0.65, 1);
    assert.ok(Math.abs(midAir.yawOffset) > 1.2, `Opponent must visibly spin in mid-air, got ${midAir.yawOffset}`);
    assert.ok(Math.abs(midAir.pitch) > 0.35, `Opponent must visibly tumble backward in mid-air, got ${midAir.pitch}`);

    const onFloor = computeAirborneSpinKnockdown(0.70, 0.0, 1);
    assert.equal(onFloor.pitch, 0, "Grounded opponent must have zero pitch spin");
    assert.equal(onFloor.yawOffset, 0, "Grounded opponent must have zero yaw spin on the floor");
    assert.equal(onFloor.roll, 0, "Grounded opponent must have zero roll spin on the floor");
  });

  it("swings camera on lateral slip, drops low for back-of-thigh kick, and frames the aerial 540 kick at head level", () => {
    const dodgeIdx = KYOKUSHIN_COMBO_STEPS.findIndex((s) => s.isDodge);
    const dodgeStart = evaluateComboCamera(dodgeIdx, 0.05, -0.5, 0.45, 1);
    const dodgeEnd = evaluateComboCamera(dodgeIdx, 0.95, -0.5, 0.45, 1);
    assert.ok(dodgeEnd.pos[0] > dodgeStart.pos[0] + 1.2, "Lateral slip must sweep camera around to the flank angle");

    const legIdx = KYOKUSHIN_COMBO_STEPS.findIndex((s) => s.region === "legs");
    const legCam = evaluateComboCamera(legIdx, 0.5, -0.5, 0.55, 1);
    assert.ok(legCam.pos[1] < 0.85, "Back-of-thigh kick camera should dip low to frame leg impact");

    const finIdx = KYOKUSHIN_COMBO_STEPS.length - 1;
    const preContactSlow = evaluateComboCamera(finIdx, 0.46, -1.0, 0.1, 1);
    const midFlight = evaluateComboCamera(finIdx, 0.84, -1.0, 3.8, 1);

    assert.ok(preContactSlow.timeScale < 0.3, "Pre-contact aerial head kick must run in dramatic slow-mo");
    assert.ok(preContactSlow.look[1] > 1.38, `Aerial spinning kick camera must frame head level (>1.38m), got ${preContactSlow.look[1]}`);
    assert.ok(midFlight.fov > preContactSlow.fov, "Camera widens cleanly to track knockback flight after head impact");
  });

  it("maps every Combo C beat to a real animation clip in anims.json and syncs punches/kicks to their contact frame", async () => {
    const { readFileSync } = await import("node:fs");
    const animsJson = JSON.parse(readFileSync(new URL("../assets/anims.json", import.meta.url), "utf8"));
    const reportJson = JSON.parse(readFileSync(new URL("./report.json", import.meta.url), "utf8")) as Array<{
      name: string;
      contactFrame: number;
      frames: number;
    }>;
    const validNames = new Set((animsJson.anims as Array<{ name: string }>).map((a) => a.name));
    const reportMap = new Map(reportJson.map((r) => [r.name, r]));

    for (const step of KYOKUSHIN_COMBO_STEPS) {
      assert.ok(validNames.has(step.anim), `Combo C beat '${step.id}' references missing clip '${step.anim}'`);
      if (!step.isDodge && !step.launch) {
        const clipTimeAtImpact = step.duration * step.impactU * step.rate;
        const rep = reportMap.get(step.anim);
        assert.ok(rep, `Missing report entry for '${step.anim}'`);
        // Right straight knee uses override contactFrame 28 (per moves.ts); other clips use report.contactFrame
        const expectedFrame = step.anim === "AmineSAADI_RIGHT_STRAIGHT_KNEE" ? 28 : rep!.contactFrame;
        const actualFrame = clipTimeAtImpact * 30;
        assert.ok(
          Math.abs(actualFrame - expectedFrame) <= 2.0,
          `Combo C beat '${step.id}' (${step.anim}) hits frame ${actualFrame.toFixed(1)} at impactU, expected ~${expectedFrame}`,
        );
      }
    }
  });
});

