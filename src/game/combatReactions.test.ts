import { describe, it } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import {
  applyAnatomicalDeltas,
  classifyDefenseMode,
  clearAnatomicalOverlays,
  computeComboAdvanceForces,
  computeDefensePose,
  computeHitReactionPose,
  createDefenseState,
  createHitReactionState,
  isLowKickAttack,
  pickParrySideForLimb,
} from "./combatReactions";

describe("Context-Sensitive Defense Biomechanics", () => {
  it("raises the knee (low_check) ONLY against low kicks, NEVER against punches or high kicks", () => {
    const emptyTimers = { lowCheckT: 0, punchParryT: 0, heavyBraceT: 0 };

    // Neutral standing guard -> NO knee lift
    assert.equal(classifyDefenseMode(true, null, 1.1, emptyTimers), "standing");

    // Low kicks -> knee check!
    assert.equal(isLowKickAttack({ kind: "kick", leg: true, band: "low" }), true);
    assert.equal(
      classifyDefenseMode(true, { kind: "kick", leg: true, band: "low" }, 1.2, emptyTimers),
      "low_check",
    );

    // Punches & elbows -> shoulder roll / outward parry (NEVER low_check!)
    assert.equal(
      classifyDefenseMode(true, { kind: "punch", band: "high" }, 1.1, emptyTimers),
      "punch_parry",
    );
    assert.equal(
      classifyDefenseMode(true, { kind: "elbow", band: "mid" }, 1.0, emptyTimers),
      "punch_parry",
    );

    // Mid/high kicks -> grounded heavy brace (NEVER low_check!)
    assert.equal(
      classifyDefenseMode(true, { kind: "kick", leg: false, band: "high" }, 1.3, emptyTimers),
      "heavy_brace",
    );
  });

  it("defends punches with shoulder lift/roll & outward forearm deflection while keeping feet grounded", () => {
    const def = createDefenseState();
    def.mode = "punch_parry";
    def.guardBlend = 1.0;
    def.punchParryT = 0.30;
    def.punchParrySide = 1; // Left shoulder rolls forward & deflects outward left

    const pose = computeDefensePose(def);
    assert.equal(pose.raisesKnee, false, "Punch defense must never lift knee");

    const clavL = pose.deltas.find((d) => d.bone === "clavicle_l");
    const spine2 = pose.deltas.find((d) => d.bone === "spine_02");
    const forearmL = pose.deltas.find((d) => d.bone === "lowerarm_l");
    assert.ok(clavL && clavL.roll > 0.25, "Active left clavicle lifts up to shield jaw");
    assert.ok(spine2 && spine2.yaw > 0.2, "Torso rolls shoulder forward into punch");
    assert.ok(forearmL && forearmL.yaw < -0.25, "Active forearm sweeps punch outward laterally");

    // Mirror side check (right punch parry)
    assert.equal(pickParrySideForLimb("hand_l"), -1);
    assert.equal(pickParrySideForLimb("hand_r"), 1);
  });

  it("flags raisesKnee ONLY in low_check without double-folding thigh/calf over AmineSAADI_KICK_BLOCK", () => {
    const def = createDefenseState();
    def.mode = "low_check";
    def.guardBlend = 1.0;
    def.lowCheckT = 0.35;

    const pose = computeDefensePose(def);
    assert.equal(pose.raisesKnee, true);
    assert.equal(pose.deltas.find((d) => d.bone === "thigh_l"), undefined, "Clip drives leg lift cleanly without extra thigh over-fold");
    assert.equal(pose.deltas.find((d) => d.bone === "calf_l"), undefined, "Clip drives knee bend cleanly without extra calf over-fold");
  });
});

describe("Visceral Hit Reactions & Leg Buckling", () => {
  it("buckles and folds the struck leg realistically with grounded pelvis drop on low kicks", () => {
    const rx = createHitReactionState();
    rx.region = "legs";
    rx.kind = "kick";
    rx.amp = 0.75;
    rx.legBuckle = 1.0;
    rx.side = 1; // Left leg struck

    const pose = computeHitReactionPose(rx);
    const thighL = pose.deltas.find((d) => d.bone === "thigh_l");
    const calfL = pose.deltas.find((d) => d.bone === "calf_l");
    assert.ok(thighL && thighL.pitch > 0.2 && thighL.pitch < 0.4, "Struck thigh flexes naturally without kicking into mid-air");
    assert.ok(thighL && thighL.roll < -0.2, "Struck left knee collapses inward");
    assert.ok(calfL && calfL.pitch < -0.45 && calfL.pitch > -0.75, "Struck knee folds clearly while staying grounded");
    assert.ok(pose.pelvisDrop < -0.05 && pose.pelvisDrop > -0.1, "Pelvis visibly drops weight when leg buckles");
  });

  it("folds torso forward on heavy body kicks and snaps alternating twist on punches", () => {
    const kickRx = createHitReactionState();
    kickRx.region = "torso";
    kickRx.kind = "kick";
    kickRx.amp = 0.85;
    const kickPose = computeHitReactionPose(kickRx);
    const sp2Kick = kickPose.deltas.find((d) => d.bone === "spine_02");
    assert.ok(sp2Kick && sp2Kick.pitch < -0.18, "Body kick folds upper torso inward");

    const punchL = createHitReactionState();
    punchL.region = "torso";
    punchL.kind = "punch";
    punchL.amp = 0.7;
    punchL.side = 1;
    const punchR = { ...punchL, side: -1 as const };
    const spL = computeHitReactionPose(punchL).deltas.find((d) => d.bone === "spine_02")!;
    const spR = computeHitReactionPose(punchR).deltas.find((d) => d.bone === "spine_02")!;
    assert.ok(spL.yaw * spR.yaw < 0, "Left and right punches snap torso twist in opposite directions");
  });

  it("applies world-space anatomical deltas accurately for both facing directions (+1 and -1)", () => {
    for (const face of [1, -1] as const) {
      const root = new THREE.Group();
      const parent = new THREE.Bone();
      const calf = new THREE.Bone();
      parent.add(calf);
      root.add(parent);
      const map = new Map<string, THREE.Bone>([["calf_l", calf]]);

      // Negative pitch bends downward calf (-Y) BACKWARD (-face * X)
      applyAnatomicalDeltas(map, face, [{ bone: "calf_l", pitch: -0.65, yaw: 0, roll: 0 }]);
      const down = new THREE.Vector3(0, -1, 0).applyQuaternion(calf.quaternion);
      assert.ok(down.x * face < -0.45, `Knee flexion must fold shin backward for face=${face}`);
    }
  });

  it("is 100% idempotent across repeated calls without mixer reset (never double-stacks during hitstop or pause)", () => {
    const root = new THREE.Group();
    const spine1 = new THREE.Bone();
    const spine2 = new THREE.Bone();
    const thigh = new THREE.Bone();
    const calf = new THREE.Bone();
    spine1.add(spine2);
    thigh.add(calf);
    root.add(spine1, thigh);
    const bones = new Map<string, THREE.Bone>([
      ["spine_01", spine1],
      ["spine_02", spine2],
      ["thigh_l", thigh],
      ["calf_l", calf],
    ]);

    const deltas = [
      { bone: "spine_01", pitch: -0.14, yaw: 0.22, roll: 0.08 },
      { bone: "spine_02", pitch: -0.18, yaw: 0.25, roll: 0.10 },
      { bone: "thigh_l", pitch: 0.26, yaw: 0.16, roll: -0.28 },
      { bone: "calf_l", pitch: -0.58, yaw: 0, roll: 0.10 },
    ];

    applyAnatomicalDeltas(bones, -1, deltas);
    const firstSnap = new Map(Array.from(bones.entries()).map(([k, b]) => [k, b.quaternion.clone()]));

    // Call 5 more times with NO AnimationMixer update in between!
    for (let i = 0; i < 5; i++) {
      applyAnatomicalDeltas(bones, -1, deltas);
    }

    for (const [name, expected] of firstSnap) {
      const actual = bones.get(name)!.quaternion;
      assert.ok(Math.abs(actual.dot(expected)) > 0.99999, `Bone ${name} must not double-stack on repeated calls`);
    }

    // Clearing overlays restores exact identity base quaternions
    clearAnatomicalOverlays(bones);
    for (const [name, b] of bones) {
      assert.ok(Math.abs(b.quaternion.dot(new THREE.Quaternion())) > 0.99999, `Bone ${name} restores clean base pose on clear`);
    }
  });

  it("computes brutal forward advance & backward defender push forces for combos", () => {
    const punchF = computeComboAdvanceForces("punch", "torso", 2, 2);
    const kickF = computeComboAdvanceForces("kick", "torso", 3, 4);
    assert.ok(punchF.defenderBackVel > 2.5, "Punches drive defender decisively backward");
    assert.ok(punchF.attackerAdvanceVel > 2.5, "Attacker advances aggressively forward on combos");
    assert.ok(kickF.defenderBackVel > punchF.defenderBackVel, "Heavy kicks push defender even further back");
  });
});
