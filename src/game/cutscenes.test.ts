import test from "node:test";
import assert from "node:assert/strict";
import { CUTSCENES, CutscenePicker, INTRO_ALLOWED_MOTION_CLIPS, evaluateCutsceneCamera } from "./cutscenes";

test("Exactly 10 distinct entrance cutscenes exist with valid durations and titles", () => {
  assert.equal(CUTSCENES.length, 10);
  const ids = new Set(CUTSCENES.map((c) => c.id));
  assert.equal(ids.size, 10, "All 10 cutscene IDs must be unique");
  for (const cs of CUTSCENES) {
    assert.ok(cs.duration >= 3.5 && cs.duration <= 6.5, `Cutscene ${cs.id} duration out of range: ${cs.duration}`);
    assert.ok(cs.title.length > 4 && cs.subtitle.length > 8, `Cutscene ${cs.id} must have title & subtitle`);
  }
});

test("Pre-match intro only allows calm walking and grounded Karate idle clips (zero arm-raising or knee-lift)", () => {
  const forbidden = ["Idle_FoldArms_Loop", "Yes", "AmineSAADI_KICK_BLOCK_START", "AmineSAADI_CROSS_01"];
  for (const clip of forbidden) {
    assert.ok(
      !(INTRO_ALLOWED_MOTION_CLIPS as readonly string[]).includes(clip),
      `Forbidden pre-match gesture clip ${clip} must not be allowed`,
    );
  }
  assert.ok(INTRO_ALLOWED_MOTION_CLIPS.includes("MOVE_FORWARD"));
  assert.ok(INTRO_ALLOWED_MOTION_CLIPS.includes("IDLE_AGGRESSIVE"));
});

test("evaluateCutsceneCamera smoothly approaches inward and settles into combat framing at u=1", () => {
  const p1X = -0.85;
  const p2X = 0.85;
  for (const cs of CUTSCENES) {
    const startShot = evaluateCutsceneCamera(cs.id, 0, p1X - 1.55, p2X + 1.55);
    const endShot = evaluateCutsceneCamera(cs.id, 1.0, p1X, p2X);

    const startDist = Math.hypot(startShot.pos[0], startShot.pos[2]);
    const endDist = Math.hypot(endShot.pos[0], endShot.pos[2]);
    assert.ok(
      startDist > endDist + 0.5,
      `${cs.id} must smoothly approach inward (startDist=${startDist.toFixed(2)} > endDist=${endDist.toFixed(2)})`,
    );

    for (const u of [0, 0.25, 0.5, 0.75, 1.0]) {
      const shot = evaluateCutsceneCamera(cs.id, u, p1X, p2X);
      for (const n of [...shot.pos, ...shot.look, shot.fov, shot.speedLines]) {
        assert.ok(Number.isFinite(n), `Non-finite value in ${cs.id} at u=${u}`);
      }
      assert.ok(shot.fov >= 18 && shot.fov <= 48, `FOV out of sane range in ${cs.id} at u=${u}: ${shot.fov}`);
      assert.ok(shot.pos[1] >= 0.15, `Camera clipped below floor in ${cs.id} at u=${u}: y=${shot.pos[1]}`);
    }
    assert.ok(Math.abs(endShot.fov - 30) < 1.5, `${cs.id} should settle near fight FOV=30, got ${endShot.fov}`);
    assert.ok(endShot.pos[2] > 4.2, `${cs.id} should end at safe combat distance Z, got ${endShot.pos[2]}`);
  }
});

test("CutscenePicker respects forced choice and avoids back-to-back repetition in auto mode", () => {
  const picker = new CutscenePicker();
  const forced = picker.pick(["kata_bow"], "dual_showdown");
  assert.equal(forced.id, "dual_showdown");

  let prev: string = forced.id;
  const seen = new Set<string>([prev]);
  for (let i = 0; i < 12; i++) {
    const next = picker.pick(["kata_bow", "face_reveal", "fist_clench"], "auto");
    assert.notEqual(next.id, prev, "Auto cutscene picker must not repeat back-to-back");
    prev = next.id;
    seen.add(next.id);
  }
  assert.ok(seen.size >= 4, `Picker should rotate across multiple cutscenes, saw ${seen.size}`);
});
