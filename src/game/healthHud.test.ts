import test from "node:test";
import assert from "node:assert/strict";
import {
  createDynamicHealthState,
  getHealthZone,
  registerHealthHit,
  stepDynamicHealth,
} from "./healthHud";

test("Dynamic Health System: freezes red combo trail during combos and drains smoothly afterward", () => {
  const st = createDynamicHealthState(100);
  registerHealthHit(st, 88, { power: 1, comboCount: 1 });
  assert.equal(st.hp, 88);
  assert.equal(st.trailHp, 100, "Red damage trail must stay at pre-combo HP while combo is active");
  assert.ok(st.recoverableHp > 88 && st.recoverableHp < 100, "Clean hit must leave partial recoverable grey health");
  assert.ok(st.flash > 0.5 && st.shake > 0.4, "Hit must trigger bar flash and horizontal shake impulse");

  // Second hit in combo extends trail hold and accumulates combo chunk
  registerHealthHit(st, 72, { power: 3, comboCount: 2 });
  assert.equal(st.hp, 72);
  assert.equal(st.trailHp, 100, "Trail stays anchored at start of combo across chained hits");

  // Step 0.25s -> still holding red trail
  for (let i = 0; i < 15; i++) stepDynamicHealth(st, st.hp, 1 / 60);
  assert.equal(st.trailHp, 100, "Red trail must still hold briefly after last hit");

  // Step another 1.5s -> red trail drains smoothly down toward actual HP
  for (let i = 0; i < 90; i++) stepDynamicHealth(st, st.hp, 1 / 60);
  assert.ok(st.trailHp < 85, `Expected red trail to drain significantly, got ${st.trailHp}`);
  assert.ok(st.trailHp >= st.hp, "Red trail must never drop below actual HP");
});

test("Dynamic Health System: recoverable grey HP regenerates when safe, and blocked hits drain guard integrity", () => {
  const st = createDynamicHealthState(100);
  registerHealthHit(st, 98, { blocked: true, power: 2 });
  assert.ok(st.guard < 85, `Blocked hit should drain guard integrity, got ${st.guard}`);

  registerHealthHit(st, 70, { blocked: false, power: 3, comboCount: 1 });
  const hpAfterHit = st.hp;
  const recAfterHit = st.recoverableHp;
  assert.ok(recAfterHit > hpAfterHit + 4);

  // Stay safe for 3.2 seconds -> recoverable grey health starts healing real HP
  let totalRegen = 0;
  for (let i = 0; i < 192; i++) {
    totalRegen += stepDynamicHealth(st, st.hp, 1 / 60, { allowRecoverableRegen: true });
  }
  assert.ok(totalRegen > 1.0, `Expected recoverable grey health to regenerate when safe, got +${totalRegen.toFixed(2)}`);
  assert.ok(st.guard > 90, "Guard integrity should recover when not blocking");
});

test("Dynamic Health System: classifies vitality zones and resets cleanly on KO or new round", () => {
  assert.equal(getHealthZone(80), "high");
  assert.equal(getHealthZone(45), "mid");
  assert.equal(getHealthZone(20), "danger");

  const st = createDynamicHealthState(25);
  registerHealthHit(st, 0, { power: 4 });
  assert.equal(st.hp, 0);
  assert.equal(st.recoverableHp, 0, "KO hit must clear recoverable grey health");

  // Round reset to 100 HP restores everything cleanly
  stepDynamicHealth(st, 100, 1 / 60);
  assert.equal(st.hp, 100);
  assert.equal(st.trailHp, 100);
  assert.equal(st.guard, 100);
});
