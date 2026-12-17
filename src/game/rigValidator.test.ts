import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import {
  auditSkinWeights,
  computeLimbMotionBlurParams,
  computePhysicalContactDeltaX,
  computeSurfaceOnlyContactDeltaX,
  computeTwistFreeBoneRotation,
  detectSculptArmJoints,
  detectSculptLegJoints,
  smoothSkinWeightsByTopology,
} from "./rigValidator";

test("smoothSkinWeightsByTopology removes abrupt edge weight cliffs and welds UV seams", () => {
  // 2x4 quad strip where left half is bound 100% to bone 1 and right half 100% to bone 2 (a harsh tear cliff!)
  // Plus a duplicate UV-seam vertex at index 8 sharing exact position with vertex 2
  const positions = new Float32Array([
    0.0, 0.0, 0.0, // 0
    0.0, 0.1, 0.0, // 1
    0.1, 0.0, 0.0, // 2
    0.1, 0.1, 0.0, // 3
    0.2, 0.0, 0.0, // 4
    0.2, 0.1, 0.0, // 5
    0.3, 0.0, 0.0, // 6
    0.3, 0.1, 0.0, // 7
    0.1, 0.0, 0.0, // 8 (UV seam duplicate of vertex 2!)
  ]);
  const indices = [
    0, 2, 1, 1, 2, 3,
    2, 4, 3, 3, 4, 5,
    4, 6, 5, 5, 6, 7,
  ];
  const skinIndices = new Uint16Array(9 * 4);
  const skinWeights = new Float32Array(9 * 4);
  for (let v = 0; v < 9; v++) {
    const bone = v < 4 ? 1 : 2;
    skinIndices[v * 4] = bone;
    skinWeights[v * 4] = 1.0;
  }

  const before = auditSkinWeights(9, indices, skinIndices, skinWeights, 0.65);
  assert.equal(before.maxEdgeWeightJump, 1.0);
  assert.equal(before.passed, false);

  smoothSkinWeightsByTopology(positions, indices, skinIndices, skinWeights, 5, 0.6);

  const after = auditSkinWeights(9, indices, skinIndices, skinWeights, 0.65);
  assert.equal(after.unnormalizedCount, 0);
  assert.equal(after.zeroWeightCount, 0);
  assert.ok(after.maxEdgeWeightJump < 0.55, `Expected smooth edge weights, got jump=${after.maxEdgeWeightJump}`);
  assert.equal(after.passed, true);

  // UV-seam duplicate vertex 8 must carry IDENTICAL weights to vertex 2 (zero seam tears!)
  for (let k = 0; k < 4; k++) {
    assert.equal(skinIndices[8 * 4 + k], skinIndices[2 * 4 + k]);
    assert.ok(Math.abs(skinWeights[8 * 4 + k] - skinWeights[2 * 4 + k]) < 1e-5);
  }
});

test("computeTwistFreeBoneRotation aligns direction AND eliminates axial roll error", () => {
  const curDir = new THREE.Vector3(1, 0, 0);
  const targetDir = new THREE.Vector3(0.75, -0.45, 0.48).normalize();
  const curUp = new THREE.Vector3(0, 1, 0);
  const targetUp = new THREE.Vector3(0, 1, 0);

  const q = computeTwistFreeBoneRotation(curDir, targetDir, curUp, targetUp);
  const rotatedDir = curDir.clone().applyQuaternion(q);
  assert.ok(rotatedDir.distanceTo(targetDir) < 1e-4, "Bone direction must align exactly");

  // Projected rotatedUp onto plane perpendicular to targetDir must align with projected targetUp (zero roll twist!)
  const rotUp = curUp.clone().applyQuaternion(q);
  rotUp.addScaledVector(targetDir, -rotUp.dot(targetDir)).normalize();
  const desUp = targetUp.clone().addScaledVector(targetDir, -targetUp.dot(targetDir)).normalize();
  assert.ok(rotUp.dot(desUp) > 0.999, `Expected zero axial roll twist, got dot=${rotUp.dot(desUp)}`);
});

test("detectSculptArmJoints recovers anatomical shoulder, elbow, wrist & hand length from arm profile", () => {
  // Synthesize realistic sculpted A-pose arm vertices matching measured Sosai/Francisco proportions
  const pts: number[] = [];
  for (const side of [1, -1]) {
    for (let t = 0; t <= 20; t++) {
      const frac = t / 20;
      const x = side * (0.24 + frac * 0.46); // 0.24 -> 0.70
      const y = 1.40 - frac * 0.34;          // 1.40 -> 1.06
      const z = frac < 0.5 ? -0.02 + frac * 0.04 : 0.0 + (frac - 0.5) * 0.26;
      for (let a = 0; a < 8; a++) {
        const ang = (a / 8) * Math.PI * 2;
        const r = frac > 0.75 ? 0.04 : 0.07;
        pts.push(x, y + Math.cos(ang) * r, z + Math.sin(ang) * r);
      }
    }
  }
  const joints = detectSculptArmJoints(new Float32Array(pts), 1.80);
  assert.equal(joints.valid, true);
  assert.ok(joints.shoulderL.x > 0.19 && joints.shoulderL.x < 0.24);
  assert.ok(joints.elbowL.x > 0.36 && joints.elbowL.x < 0.46);
  assert.ok(joints.wristL.x > 0.52 && joints.wristL.x < 0.60);
  assert.ok(joints.handLenL >= 0.125 && joints.handLenL <= 0.205);
  assert.ok(joints.wristL.z > joints.elbowL.z, "Forearm should project forward (+Z) from elbow to wrist");
});

test("computePhysicalContactDeltaX closes air gaps so strikes land flush on 3D target surface", () => {
  // Attacker facing +1, fist at x=0.30, defender torso at x=0.80 with surfaceRadius=0.14 -> target surface at 0.66
  const dx = computePhysicalContactDeltaX(0.30, 0.80, 0.14, 1, 0.40);
  assert.ok(Math.abs((0.30 + dx) - 0.66) < 1e-5, "Fist must reach defender surface cleanly");

  // Attacker facing -1, foot at x=-0.10, defender at x=-0.55 with surfaceRadius=0.14 -> target surface at -0.41
  const dxNeg = computePhysicalContactDeltaX(-0.10, -0.55, 0.14, -1, 0.40);
  assert.ok(Math.abs((-0.10 + dxNeg) - (-0.41)) < 1e-5, "Foot must reach defender surface cleanly when facing -1");
});

test("detectSculptLegJoints recovers hip, knee, ankle & outward-angled toes from sculpted leg geometry", () => {
  const pts: number[] = [];
  for (const side of [1, -1]) {
    // Hip -> knee -> ankle -> outward toes matching Sosai/Francisco proportions
    const addCluster = (cx: number, cy: number, cz: number, r = 0.03) => {
      for (let k = 0; k < 12; k++) {
        const a = (k / 12) * Math.PI * 2;
        pts.push(cx + Math.cos(a) * r, cy + Math.sin(a) * 0.015, cz + Math.sin(a) * r);
      }
    };
    addCluster(side * 0.15, 0.83, 0.0, 0.05);
    addCluster(side * 0.22, 0.47, -0.03, 0.04);
    addCluster(side * 0.33, 0.10, -0.06, 0.035);
    addCluster(side * 0.36, 0.025, 0.01, 0.03);
    addCluster(side * 0.43, 0.025, 0.14, 0.025);
  }
  const legs = detectSculptLegJoints(new Float32Array(pts), 1.80);
  assert.equal(legs.valid, true);
  assert.ok(legs.ankleL.x > 0.25 && legs.ankleL.x < 0.38);
  assert.ok(legs.toeTipL.z > legs.ankleL.z + 0.12, "Toes must project forward (+Z) from ankle");
  assert.ok(legs.toeTipL.x > legs.ankleL.x, "Left sculpted foot should preserve outward splay (+X)");
});

test("computeSurfaceOnlyContactDeltaX pushes penetrating limbs back cleanly onto outer 3D surface", () => {
  // Fist wrist at x=0.68 with knuckle protrusion +0.088 -> tip at 0.768; defender chest at x=0.80 with outerR=0.215 -> surface at 0.585
  // Tip penetrated 0.183m inside! Must push back by -0.183m so tip rests flush at 0.585 (ZERO penetration!)
  const dx = computeSurfaceOnlyContactDeltaX(0.68, 0.088, 0.80, 0.215, 1, 0.30);
  assert.ok(dx < -0.15, `Expected full push-back against penetration, got dx=${dx}`);
  const finalTipX = 0.68 + dx + 0.088;
  assert.ok(Math.abs(finalTipX - 0.585) < 1e-4, `Tip must rest strictly on outer surface 0.585, got ${finalTipX}`);
});

test("computeLimbMotionBlurParams stays zero when idle and produces bounded directional streak on fast strikes", () => {
  const idle = computeLimbMotionBlurParams(0.4, 0.5, 0.402, 0.5, 1.2, 1, false);
  assert.equal(idle.strength, 0);
  assert.equal(idle.velX, 0);

  const fastKick = computeLimbMotionBlurParams(0.42, 0.45, 0.56, 0.51, 13.5, 4, true);
  assert.ok(fastKick.strength > 0.75);
  assert.ok(fastKick.velX > 0 && fastKick.velY > 0);
  assert.ok(Math.hypot(fastKick.velX, fastKick.velY) <= 0.05, "Blur vector stays bounded for crisp cinema quality");
});

