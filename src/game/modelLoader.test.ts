import { describe, it } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { analyzeHumanoidPose, ArmJointLandmarks, BoneCapsule, computeVertexSkinWeights, retargetEmbeddedClip } from "./modelLoader";
import { buildRig } from "./retarget";

describe("3D Model Loader — Pose Analysis & Branch-Isolated Skinning", () => {
  it("detects A-pose arm downward angle, forward elbow bend (+Z), and leg outward splay accurately", () => {
    // Synthesize a realistic A-pose humanoid point cloud (height 100 units, feet at Y=0)
    const pts: number[] = [];
    for (let y = 0; y <= 100; y += 4) pts.push(0, y, 0);
    // Upper arm: shoulder (x=12, y=79, z=-2) -> elbow (x=22, y=70, z=-1)
    for (let t = 0; t <= 1; t += 0.05) {
      const x = 12 + t * 10, y = 79 - t * 9, z = -2 + t * 1;
      pts.push(x, y, z, -x, y, z);
    }
    // Forearm bent forward (+Z): elbow (x=22, y=70, z=-1) -> wrist (x=34, y=62, z=+6)
    for (let t = 0; t <= 1; t += 0.05) {
      const x = 22 + t * 12, y = 70 - t * 8, z = -1 + t * 7;
      pts.push(x, y, z, -x, y, z);
    }
    // Legs splayed outward from hip (x=5, y=50) to ankle (x=16, y=8)
    for (let t = 0; t <= 1; t += 0.05) {
      const x = 5 + t * 11, y = 50 - t * 42;
      pts.push(x, y, 0, -x, y, 0);
    }
    const pose = analyzeHumanoidPose(new Float32Array(pts), 1.80);
    assert.ok(pose.armDownAngleRad > 0.40 && pose.armDownAngleRad < 0.90, `Expected A-pose arm angle, got ${pose.armDownAngleRad}`);
    assert.ok(pose.lowerArmDirL[2] > 0.20, `Expected forward (+Z) forearm bend, got z=${pose.lowerArmDirL[2]}`);
    assert.ok(pose.legSplayAngleRad > 0.10 && pose.legSplayAngleRad < 0.35, `Expected A-pose leg splay, got ${pose.legSplayAngleRad}`);
  });

  it("isolates waist/obi belt from arms, locks fingertips rigidly to hand bone, and normalizes weights to 1.0", () => {
    const capsules: BoneCapsule[] = [
      { name: "pelvis", boneIndex: 1, a: new THREE.Vector3(0, 0.92, 0), b: new THREE.Vector3(0, 1.05, 0), radius: 0.16, group: "core" },
      { name: "spine_01", boneIndex: 2, a: new THREE.Vector3(0, 1.05, 0), b: new THREE.Vector3(0, 1.25, 0), radius: 0.15, group: "core" },
      { name: "upperarm_l", boneIndex: 10, a: new THREE.Vector3(0.19, 1.42, -0.04), b: new THREE.Vector3(0.40, 1.27, -0.02), radius: 0.105, group: "armL" },
      { name: "lowerarm_l", boneIndex: 11, a: new THREE.Vector3(0.40, 1.27, -0.02), b: new THREE.Vector3(0.56, 1.15, 0.08), radius: 0.092, group: "armL" },
      { name: "hand_l", boneIndex: 12, a: new THREE.Vector3(0.56, 1.15, 0.08), b: new THREE.Vector3(0.70, 1.06, 0.16), radius: 0.115, group: "armL" },
      { name: "thigh_l", boneIndex: 20, a: new THREE.Vector3(0.09, 0.90, 0), b: new THREE.Vector3(0.18, 0.50, 0), radius: 0.135, group: "legL" },
      { name: "thigh_r", boneIndex: 30, a: new THREE.Vector3(-0.09, 0.90, 0), b: new THREE.Vector3(-0.18, 0.50, 0), radius: 0.135, group: "legR" },
    ];
    const landmarks: ArmJointLandmarks = {
      leftElbow: new THREE.Vector3(0.40, 1.27, -0.02),
      leftWrist: new THREE.Vector3(0.56, 1.15, 0.08),
      leftForearmDir: new THREE.Vector3(0.16, -0.12, 0.10).normalize(),
      leftHandIdx: 12,
      leftLowerArmIdx: 11,
      rightElbow: new THREE.Vector3(-0.40, 1.27, -0.02),
      rightWrist: new THREE.Vector3(-0.56, 1.15, 0.08),
      rightForearmDir: new THREE.Vector3(-0.16, -0.12, 0.10).normalize(),
      rightHandIdx: 15,
      rightLowerArmIdx: 14,
    };

    // 1. Obi belt / waist vertex must ONLY bind to core (pelvis/spine), NEVER arm bones!
    const waist = computeVertexSkinWeights(0.12, 0.98, 0.10, capsules, 0.92, 1.42, 0.65, landmarks);
    assert.ok(Math.abs(waist.weights.reduce((s, w) => s + w, 0) - 1.0) < 1e-5);
    for (let i = 0; i < 4; i++) {
      if (waist.weights[i] > 0) assert.ok(waist.indices[i] === 1 || waist.indices[i] === 2);
    }

    // 2. Fingertip vertex past wrist MUST lock 100% rigidly to hand_l (12) — NEVER stretch to legs or forearm!
    const fingertip = computeVertexSkinWeights(0.68, 1.05, 0.15, capsules, 0.92, 1.42, 0.65, landmarks);
    assert.equal(fingertip.indices[0], 12);
    assert.equal(fingertip.weights[0], 1.0);

    // 3. Right thigh vertex must NEVER bind to left thigh!
    const rightLeg = computeVertexSkinWeights(-0.14, 0.60, 0.02, capsules, 0.92, 1.42, 0.65, landmarks);
    for (let i = 0; i < 4; i++) {
      if (rightLeg.weights[i] > 0) assert.notEqual(rightLeg.indices[i], 20);
    }
  });

  it("retargets embedded T-pose clips onto A-pose arms in world space without over-rotating", () => {
    const makeArmChain = (armDownRad: number) => {
      const root = new THREE.Group();
      const pelvis = new THREE.Bone();
      pelvis.name = "pelvis";
      pelvis.position.set(0, 0.95, 0);
      const upper = new THREE.Bone();
      upper.name = "upperarm_r";
      upper.position.set(-0.2, 0.45, 0);
      upper.quaternion.setFromEuler(new THREE.Euler(0, 0, armDownRad));
      const lower = new THREE.Bone();
      lower.name = "lowerarm_r";
      lower.position.set(-0.28, 0, 0);
      const hand = new THREE.Bone();
      hand.name = "hand_r";
      hand.position.set(-0.25, 0, 0);
      root.add(pelvis);
      pelvis.add(upper);
      upper.add(lower);
      lower.add(hand);
      root.updateMatrixWorld(true);
      return { root, upper, lower, hand };
    };

    // Source is T-pose (0 rad down); destination is A-pose (+45 deg down around +Z for -X right arm)
    const src = makeArmChain(0);
    const dst = makeArmChain(Math.PI / 4);
    const srcRig = buildRig(src.root);
    const dstRig = buildRig(dst.root);

    // Clip rotates T-pose right upperarm down 60 deg & forward 45 deg (like Idle_FoldArms_Loop)
    const qPose = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, -Math.PI / 4, Math.PI / 3));
    const clip = new THREE.AnimationClip("TestFold", 0.5, [
      new THREE.QuaternionKeyframeTrack("upperarm_r.quaternion", [0, 0.5], [qPose.x, qPose.y, qPose.z, qPose.w, qPose.x, qPose.y, qPose.z, qPose.w]),
    ]);

    const retargeted = retargetEmbeddedClip(clip, srcRig, dstRig);

    // Apply original clip to source and retargeted clip to destination, then compare world arm directions
    const srcMixer = new THREE.AnimationMixer(src.root);
    srcMixer.clipAction(clip).play();
    srcMixer.update(0.1);
    src.root.updateMatrixWorld(true);
    const srcDir = src.lower.getWorldPosition(new THREE.Vector3()).sub(src.upper.getWorldPosition(new THREE.Vector3())).normalize();

    const dstMixer = new THREE.AnimationMixer(dst.root);
    dstMixer.clipAction(retargeted).play();
    dstMixer.update(0.1);
    dst.root.updateMatrixWorld(true);
    const dstDir = dst.lower.getWorldPosition(new THREE.Vector3()).sub(dst.upper.getWorldPosition(new THREE.Vector3())).normalize();

    assert.ok(srcDir.dot(dstDir) > 0.995, `Expected matching world arm direction, got dot=${srcDir.dot(dstDir)}`);
  });

  it("skins articulated fist regions (palm, thumb, knuckle, tip) and real sculpted 3D belt tails cleanly", () => {
    const capsules: BoneCapsule[] = [
      { name: "pelvis", boneIndex: 1, a: new THREE.Vector3(0, 0.92, 0), b: new THREE.Vector3(0, 1.05, 0), radius: 0.16, group: "core" },
      { name: "hand_l", boneIndex: 12, a: new THREE.Vector3(0.56, 1.15, 0.08), b: new THREE.Vector3(0.72, 1.05, 0.16), radius: 0.115, group: "armL" },
      { name: "thigh_l", boneIndex: 20, a: new THREE.Vector3(0.09, 0.90, 0), b: new THREE.Vector3(0.18, 0.50, 0), radius: 0.135, group: "legL" },
    ];
    const handDir = new THREE.Vector3(0.8, -0.5, 0.33).normalize();
    const thumbAxis = new THREE.Vector3(0, 0, 1).addScaledVector(handDir, -handDir.z).normalize();
    const palmIn = new THREE.Vector3().crossVectors(handDir, thumbAxis).normalize();
    const knuckleAxis = new THREE.Vector3().crossVectors(handDir, palmIn).normalize();
    const wrist = new THREE.Vector3(0.56, 1.15, 0.08);
    const handLen = 0.18;

    const landmarks: ArmJointLandmarks = {
      leftElbow: new THREE.Vector3(0.40, 1.27, -0.02),
      leftWrist: wrist,
      leftForearmDir: handDir,
      leftHandIdx: 12,
      leftLowerArmIdx: 11,
      rightElbow: new THREE.Vector3(-0.40, 1.27, -0.02),
      rightWrist: new THREE.Vector3(-0.56, 1.15, 0.08),
      rightForearmDir: new THREE.Vector3(-0.8, -0.5, 0.33).normalize(),
      rightHandIdx: 15,
      rightLowerArmIdx: 14,
      leftFist: {
        wrist,
        handDir,
        handLen,
        thumbAxis,
        thumbThresh: 0.032,
        palmIn,
        knuckleAxis,
        handIdx: 12,
        lowerArmIdx: 11,
        knuckleIdx: 50,
        tipIdx: 51,
        thumbIdx: 52,
      },
      beltTails: [
        {
          side: "l",
          minY: 0.63,
          maxY: 0.93,
          zThresh: 0.145,
          topPos: new THREE.Vector3(0.08, 0.93, 0.17),
          botPos: new THREE.Vector3(0.11, 0.63, 0.18),
          pelvisIdx: 1,
          boneIndices: [60, 61, 62],
        },
      ],
    };

    // 1. Fingertip vertex past 78% of hand length must bind predominantly to tipIdx (51)
    const tipPt = wrist.clone().addScaledVector(handDir, handLen * 0.88);
    const tipW = computeVertexSkinWeights(tipPt.x, tipPt.y, tipPt.z, capsules, 0.92, 1.42, 0.65, landmarks);
    assert.equal(tipW.indices[0], 51);
    assert.ok(tipW.weights[0] > 0.75, `Expected tip bone dominance, got ${tipW.weights[0]}`);

    // 2. Anterior thumb ridge vertex must bind predominantly to thumbIdx (52)
    const thumbPt = wrist.clone().addScaledVector(handDir, handLen * 0.34).addScaledVector(thumbAxis, 0.055);
    const thumbW = computeVertexSkinWeights(thumbPt.x, thumbPt.y, thumbPt.z, capsules, 0.92, 1.42, 0.65, landmarks);
    assert.equal(thumbW.indices[0], 52);
    assert.ok(thumbW.weights[0] > 0.65, `Expected thumb bone dominance, got ${thumbW.weights[0]}`);

    // 3. Lower sculpted hanging belt tail vertex protruding at z=0.18 must bind to belt tail bones [61/62], NOT thigh (20)!
    const beltTip = computeVertexSkinWeights(0.10, 0.67, 0.18, capsules, 0.92, 1.42, 0.65, landmarks);
    assert.ok(beltTip.indices[0] === 62 || beltTip.indices[0] === 61, `Expected belt tail bone, got ${beltTip.indices[0]}`);
    for (let i = 0; i < 4; i++) {
      if (beltTip.weights[i] > 0) assert.notEqual(beltTip.indices[i], 20);
    }
  });
});
