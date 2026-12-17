import test from "node:test";
import assert from "node:assert/strict";
import { testPropImpact } from "./destructibles";

test("testPropImpact breaks a prop when a fighter walks or dashes through it", () => {
  const prop = { x: 2.35, z: -0.32, radius: 0.24, height: 0.56 };
  const far = testPropImpact(prop, { x: 0.5, y: 0, vx: 0, face: 1, isAttacking: false });
  assert.equal(far.hit, false);

  const walkThrough = testPropImpact(prop, { x: 2.1, y: 0, vx: 2.5, face: 1, isAttacking: false });
  assert.equal(walkThrough.hit, true);
  assert.equal(walkThrough.dirX, 1);
  assert.ok(walkThrough.intensity >= 0.8);
});

test("testPropImpact shatters a prop with high intensity when kicked or punched", () => {
  const prop = { x: -2.35, z: 0.32, radius: 0.26, height: 0.42 };
  const kickHit = testPropImpact(prop, {
    x: -1.65,
    y: 0,
    vx: 0,
    face: -1,
    isAttacking: true,
    limbPts: [{ x: -2.18, y: 0.35, z: 0.15 }],
  });
  assert.equal(kickHit.hit, true);
  assert.equal(kickHit.dirX, -1);
  assert.ok(kickHit.intensity > 1.3);
});
