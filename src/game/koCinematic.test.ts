import test from "node:test";
import assert from "node:assert/strict";
import { evaluateKoBeat, KO_CINEMATIC_DURATION } from "./koCinematic";
import { computeBreathCycle } from "./character";

test("evaluateKoBeat progresses cleanly through all 5 cinematic KO beats", () => {
  const b1 = evaluateKoBeat(0.5);
  assert.equal(b1.beat, "approach");
  assert.ok(b1.timeScale <= 0.25, "Beat 1 must be ultra slow-motion push-in");

  const b2 = evaluateKoBeat(1.7);
  assert.equal(b2.beat, "pullback_kick");
  assert.ok(b2.timeScale > b1.timeScale, "Beat 2 accelerates into spinning head kick");

  const b3 = evaluateKoBeat(2.8);
  assert.equal(b3.beat, "impact_spin");
  assert.ok(b3.headSpinYaw > Math.PI, "Beat 3 spins the victim's 3D head dramatically");

  const b4 = evaluateKoBeat(4.4);
  assert.equal(b4.beat, "focus_fallen");
  assert.ok(b4.dofStrength > 0.9, "Beat 4 engages strong optical Depth-of-Field");
  assert.equal(b4.rackFocusBlend, 0, "Beat 4 focuses sharply on the fallen foreground fighter");

  const b5Mid = evaluateKoBeat(5.75);
  assert.equal(b5Mid.beat, "focus_winner");
  assert.ok(b5Mid.rackFocusBlend > 0.1 && b5Mid.rackFocusBlend < 0.99, "Beat 5 smoothly pulls rack focus");

  const b5End = evaluateKoBeat(KO_CINEMATIC_DURATION - 0.05);
  assert.equal(b5End.beat, "focus_winner");
  assert.equal(b5End.rackFocusBlend, 1, "Beat 5 locks sharp focus onto the standing victor");
  assert.equal(b5End.dofStrength, 1);
  assert.equal(b5End.done, false);

  const finished = evaluateKoBeat(KO_CINEMATIC_DURATION + 0.01);
  assert.equal(finished.done, true);
});

test("computeBreathCycle alternates deep chest inhale and mouth-vapor exhale smoothly", () => {
  const start = computeBreathCycle(0, 0, 3.6);
  const peakInhale = computeBreathCycle(3.6 * 0.43, 0, 3.6);
  const midExhale = computeBreathCycle(3.6 * 0.67, 0, 3.6);
  const pause = computeBreathCycle(3.6 * 0.95, 0, 3.6);

  assert.ok(peakInhale.chestExpand > 0.95, "Inhale should expand ribcage near peak");
  assert.equal(peakInhale.exhale, 0, "No vapor exhale while still inhaling");
  assert.ok(midExhale.exhale > 0.9, "Mid-exhale must emit peak mouth breath vapor");
  assert.ok(midExhale.chestExpand < peakInhale.chestExpand, "Chest settles during exhale");
  assert.equal(pause.exhale, 0, "Calm pause between breaths stops vapor cleanly");
  assert.ok(start.chestExpand < 0.05);
});
