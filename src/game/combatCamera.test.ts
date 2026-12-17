import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  CombatCameraInput,
  createCombatCameraState,
  selectCombatCameraMode,
  stepCombatCamera,
  TEKKEN_BASE_YAW,
} from "./combatCamera";

function baseInput(overrides: Partial<CombatCameraInput> = {}): CombatCameraInput {
  return {
    p1X: -0.65,
    p2X: 0.65,
    p1Y: 0,
    p2Y: 0,
    attackerIdx: -1,
    attackerFace: 1,
    comboCount: 0,
    moveKind: null,
    movePower: 0,
    isLowLeg: false,
    isSpin: false,
    isJump: false,
    isHead: false,
    isHeadKickSlow: false,
    isSlipping: false,
    slipDir: 0,
    moveProgress: 0,
    hitZoom: 0,
    ...overrides,
  };
}

describe("Tekken Steady Combat Camera", () => {
  it("keeps routine exchanges neutral while selecting contextual modes for combos, slips, low legs, head kicks, and spinning finishers", () => {
    assert.equal(selectCombatCameraMode(baseInput()), "neutral");
    assert.equal(
      selectCombatCameraMode(baseInput({ attackerIdx: 0, moveKind: "punch", comboCount: 1, movePower: 2 })),
      "neutral",
    );
    assert.equal(
      selectCombatCameraMode(baseInput({ attackerIdx: 0, moveKind: "punch", comboCount: 2, movePower: 2 })),
      "over_shoulder",
    );
    assert.equal(
      selectCombatCameraMode(baseInput({ attackerIdx: 0, isSlipping: true, slipDir: 1 })),
      "flank_slip",
    );
    assert.equal(
      selectCombatCameraMode(baseInput({ attackerIdx: 0, moveKind: "kick", isLowLeg: true, movePower: 2 })),
      "low_leg",
    );
    assert.equal(
      selectCombatCameraMode(baseInput({ attackerIdx: 0, moveKind: "kick", isHead: true, movePower: 3 })),
      "head_kick",
    );
    assert.equal(
      selectCombatCameraMode(baseInput({ isHeadKickSlow: true })),
      "head_kick",
    );
    assert.equal(
      selectCombatCameraMode(baseInput({ attackerIdx: 0, moveKind: "kick", isSpin: true, movePower: 3, isHead: false, comboCount: 1 })),
      "spin_arc",
    );
    assert.equal(
      selectCombatCameraMode(baseInput({ attackerIdx: 0, moveKind: "kick", isSpin: true, isHead: true, movePower: 4, comboCount: 4 })),
      "spin_face",
    );
    assert.equal(
      selectCombatCameraMode(baseInput({ attackerIdx: 0, moveKind: "elbow", movePower: 3 })),
      "impact_close",
    );
  });

  it("maintains pulled-back steady Tekken neutral distance and subtle 3/4 side perspective", () => {
    const cam = createCombatCameraState();
    let shot = stepCombatCamera(cam, baseInput(), 1 / 60);
    for (let i = 0; i < 60; i++) shot = stepCombatCamera(cam, baseInput(), 1 / 60);
    const dist = Math.hypot(shot.pos[0] - shot.look[0], shot.pos[2] - shot.look[2]);
    assert.ok(dist >= 5.1, `Tekken neutral camera must stay pulled back (>= 5.1m), got ${dist.toFixed(2)}m`);
    assert.ok(Math.abs(shot.yaw - TEKKEN_BASE_YAW) < 0.03, `Neutral yaw should hold subtle Tekken 3/4 side angle (${TEKKEN_BASE_YAW}), got ${shot.yaw}`);
    assert.ok(shot.fov >= 31.5, `Neutral FOV should stay open and un-zoomed (>= 31.5), got ${shot.fov}`);
  });

  it("glides smoothly without excessive zoom or teleports during combos", () => {
    const cam = createCombatCameraState();
    let prevPos = stepCombatCamera(cam, baseInput(), 1 / 60).pos;

    const comboIn = baseInput({ attackerIdx: 0, attackerFace: 1, moveKind: "punch", comboCount: 3, movePower: 2 });
    let lastShot = stepCombatCamera(cam, comboIn, 1 / 60);
    for (let i = 0; i < 60; i++) {
      lastShot = stepCombatCamera(cam, comboIn, 1 / 60);
      const jump = Math.hypot(
        lastShot.pos[0] - prevPos[0],
        lastShot.pos[1] - prevPos[1],
        lastShot.pos[2] - prevPos[2],
      );
      assert.ok(jump < 0.30, `Camera must interpolate smoothly with zero teleports, jumped ${jump.toFixed(3)}m`);
      assert.ok(lastShot.pos[2] > 3.2, `Camera must stay well pulled back on front hemisphere (Z=${lastShot.pos[2]})`);
      prevPos = lastShot.pos;
    }

    assert.equal(lastShot.mode, "over_shoulder");
    assert.ok(lastShot.yaw < -0.32, `Camera should subtly angle behind P1 during combos (yaw < -0.32), got ${lastShot.yaw}`);
  });

  it("frames head-kick slow-motion cleanly at readable distance with elevated head target", () => {
    const cam = createCombatCameraState();
    const hkIn = baseInput({
      attackerIdx: 0,
      attackerFace: 1,
      moveKind: "kick",
      isHead: true,
      isHeadKickSlow: true,
      movePower: 3,
    });
    let shot = stepCombatCamera(cam, hkIn, 1 / 60);
    for (let i = 0; i < 60; i++) shot = stepCombatCamera(cam, hkIn, 1 / 60);
    const dist = Math.hypot(shot.pos[0] - shot.look[0], shot.pos[2] - shot.look[2]);
    assert.equal(shot.mode, "head_kick");
    assert.ok(dist >= 4.1 && dist <= 5.5, `Head-kick slow-mo should stay readable (4.1..5.5m), got ${dist.toFixed(2)}m`);
    assert.ok(shot.look[1] > 1.18, `Head-kick slow-mo should frame upper torso/head (>1.18m), got ${shot.look[1]}`);
    assert.ok(shot.fov < 30.5, `Head-kick slow-mo should subtly focus FOV (<30.5), got ${shot.fov}`);
  });
});
