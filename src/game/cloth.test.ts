import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { SpringChain, CapsuleCollider } from "./cloth";

test("SpringChain preserves segment lengths and stays finite under wind and impulses", () => {
  const chain = new SpringChain({
    segments: 5,
    segLength: 0.08,
    gravity: 9.8,
    damping: 0.9,
    stiffness: 3.5,
    windScale: 1.0,
    maxStepDisp: 0.09,
  });

  const anchor = new THREE.Vector3(0, 1.0, 0);
  const restDir = new THREE.Vector3(0, -1, 0);
  const wind = new THREE.Vector3(3.2, 0.2, 0.8);

  chain.reset(anchor, restDir);
  chain.addImpulse(new THREE.Vector3(0.18, 0.05, -0.09));

  for (let i = 0; i < 90; i++) {
    anchor.x = Math.sin(i * 0.12) * 0.45;
    chain.step(anchor, restDir, 1 / 60, wind, [], 0.02);
  }

  for (let i = 0; i < chain.pos.length; i++) {
    const p = chain.pos[i];
    assert.ok(Number.isFinite(p.x) && Number.isFinite(p.y) && Number.isFinite(p.z), `node ${i} must be finite`);
    assert.ok(p.y >= 0.019, `node ${i} must stay above floor (y=${p.y})`);
  }

  for (let i = 1; i < chain.pos.length; i++) {
    const d = chain.pos[i].distanceTo(chain.pos[i - 1]);
    assert.ok(Math.abs(d - 0.08) < 0.012, `segment ${i} length drifted: ${d}`);
  }
});

test("SpringChain pushes obi belt nodes cleanly outside thigh capsule collider (anti-clipping)", () => {
  const chain = new SpringChain({
    segments: 4,
    segLength: 0.1,
    gravity: 9.8,
    damping: 0.88,
    stiffness: 2.0,
    windScale: 0.5,
    maxStepDisp: 0.08,
  });

  const anchor = new THREE.Vector3(0, 0.95, 0.02);
  const restDir = new THREE.Vector3(0, -1, 0);
  chain.reset(anchor, restDir);

  const thigh: CapsuleCollider = {
    a: new THREE.Vector3(0, 0.9, 0),
    b: new THREE.Vector3(0, 0.45, 0),
    radius: 0.13,
  };

  for (let i = 0; i < 30; i++) {
    chain.step(anchor, restDir, 1 / 60, new THREE.Vector3(0, 0, 0), [thigh], 0.02);
  }

  for (let i = 1; i < chain.pos.length; i++) {
    const p = chain.pos[i];
    if (p.y <= 0.9 && p.y >= 0.45) {
      const radial = Math.hypot(p.x, p.z);
      assert.ok(radial >= thigh.radius - 0.008, `node ${i} clipped inside thigh capsule (radial=${radial})`);
    }
  }
});

test("SpringChain handles sudden fighter teleport reset without exploding", () => {
  const chain = new SpringChain({
    segments: 4,
    segLength: 0.09,
    gravity: 9.8,
    damping: 0.9,
    stiffness: 3.0,
    windScale: 1.0,
    maxStepDisp: 0.08,
  });

  const anchor = new THREE.Vector3(-1.0, 1.0, 0);
  const restDir = new THREE.Vector3(0, -1, 0);
  chain.reset(anchor, restDir);

  // Simulate round reset teleport across arena
  anchor.set(2.5, 1.0, 0);
  chain.step(anchor, restDir, 1 / 60, new THREE.Vector3(1, 0, 0), [], 0.02);

  assert.ok(chain.pos[0].distanceTo(anchor) < 1e-6);
  assert.ok(chain.pos[4].distanceTo(anchor) <= 0.09 * 4 + 0.01);
});
