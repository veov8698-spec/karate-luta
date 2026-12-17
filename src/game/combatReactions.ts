// Biomechanical Combat Hit-Reaction, Leg-Buckle & Context-Sensitive Defense Engine
// - Idempotent world-axis anatomical bone solver (invariant to local bone rest orientation & safe across hitstop/multi-call frames!)
// - Leg kicks cause authentic grounded knee buckling/folding inward & pelvis weight drop
// - Punches & body kicks drive visceral alternating torso crunch, head whip & backward stagger
// - Context-sensitive defense:
//     * Knee check (Sune-uke) raises ONLY against low kicks
//     * Punches/elbows are defended with grounded feet + shoulder roll & outward forearm deflection
import * as THREE from "three";
import type { Region } from "./match";

export type StrikeCategory = "punch" | "kick" | "elbow" | "knee";
export type DefenseMode = "standing" | "punch_parry" | "low_check" | "heavy_brace";

export interface AnatomicalBoneDelta {
  bone: string;
  /** Rotation around fighter's anatomical RIGHT axis (0,0,face): + leans torso back / lifts thigh forward; - folds torso forward / bends knee back */
  pitch: number;
  /** Rotation around WORLD UP (0,1,0): + twists chest toward fighter's right (drives left shoulder forward); - twists toward left (drives right shoulder forward) */
  yaw: number;
  /** Rotation around fighter's FORWARD axis (face,0,0): + lifts left shoulder UP / tilts torso right; - lifts right shoulder UP / tilts torso left */
  roll: number;
}

export interface HitReactionState {
  dir: THREE.Vector3;
  amp: number;
  region: Region;
  kind: StrikeCategory;
  /** +1 = strike landed from attacker's left / right-ward twist or left leg buckled; -1 = opposite */
  side: 1 | -1;
  /** 0..1 dedicated slower-decaying leg-buckle pain reaction when kicked in the legs */
  legBuckle: number;
  /** 0..1 backward stagger lean as opponent is driven back by combos */
  staggerBack: number;
}

export interface DefenseState {
  mode: DefenseMode;
  /** 0..1 smooth blend into grounded shoulder-guard stance */
  guardBlend: number;
  /** Remaining timer for low-kick shin/knee check (ONLY triggered by low kicks!) */
  lowCheckT: number;
  /** Remaining timer for punch shoulder-roll & outward deflection */
  punchParryT: number;
  /** +1 = roll left shoulder forward & parry punch outward to left; -1 = roll right shoulder forward & parry outward to right */
  punchParrySide: 1 | -1;
  /** Remaining timer for mid/high kick grounded heavy shell brace */
  heavyBraceT: number;
}

export interface IncomingAttackSummary {
  kind: StrikeCategory;
  leg?: boolean;
  band?: "low" | "mid" | "high";
  limb?: string;
  power?: number;
}

export function createHitReactionState(): HitReactionState {
  return {
    dir: new THREE.Vector3(1, 0, 0),
    amp: 0,
    region: "torso",
    kind: "punch",
    side: 1,
    legBuckle: 0,
    staggerBack: 0,
  };
}

export function createDefenseState(): DefenseState {
  return {
    mode: "standing",
    guardBlend: 0,
    lowCheckT: 0,
    punchParryT: 0,
    punchParrySide: 1,
    heavyBraceT: 0,
  };
}

/** Returns true strictly for low kicks aimed at the legs (Gedan Mawashi / low shin strikes). */
export function isLowKickAttack(att: IncomingAttackSummary | null | undefined): boolean {
  if (!att) return false;
  if (att.kind !== "kick") return false;
  return Boolean(att.leg || att.band === "low");
}

/**
 * Classifies the defender's active guard posture:
 * - "low_check": ONLY when blocking or anticipating a low kick (raises lead knee/shin!)
 * - "punch_parry": defending punches/elbows with grounded feet + shoulder roll & outward arm deflection
 * - "heavy_brace": defending mid/high kicks with grounded feet + double-forearm shell brace
 * - "standing": default grounded Kyokushin shoulder guard (both feet planted, NO knee lift!)
 */
export function classifyDefenseMode(
  isGuarding: boolean,
  incoming: IncomingAttackSummary | null,
  distance: number,
  def: Pick<DefenseState, "lowCheckT" | "punchParryT" | "heavyBraceT">,
): DefenseMode {
  if (!isGuarding) return "standing";

  // 1. Low-kick knee check ONLY when low kick is incoming in range OR we just blocked a low kick
  if (def.lowCheckT > 0 || (incoming && isLowKickAttack(incoming) && distance < 2.25)) {
    return "low_check";
  }

  // 2. Punch / elbow defense -> grounded shoulder roll & outward parry ("tirando os socos pra fora")
  if (
    def.punchParryT > 0 ||
    (incoming && (incoming.kind === "punch" || incoming.kind === "elbow") && distance < 2.05)
  ) {
    return "punch_parry";
  }

  // 3. Mid/high kick or knee defense -> grounded double-arm shell brace (NO knee lift!)
  if (
    def.heavyBraceT > 0 ||
    (incoming && (incoming.kind === "kick" || incoming.kind === "knee") && distance < 2.25)
  ) {
    return "heavy_brace";
  }

  return "standing";
}

/**
 * Picks which shoulder rolls & deflects an incoming punch outward based on attacker's striking side.
 * Left fist (hand_l) -> deflect outward with defender's right shoulder/arm (-1);
 * Right fist (hand_r) -> deflect outward with defender's left shoulder/arm (+1).
 */
export function pickParrySideForLimb(limb?: string, fallbackSide: 1 | -1 = 1): 1 | -1 {
  if (!limb) return fallbackSide;
  if (limb.endsWith("_l")) return -1;
  if (limb.endsWith("_r")) return 1;
  return fallbackSide;
}

/**
 * Computes anatomical bone rotations for the active defense mode.
 * Guarantees ZERO knee lift on standing, punch_parry, and heavy_brace modes!
 * On "low_check", the AmineSAADI_KICK_BLOCK animation drives the authentic Sune-uke knee lift cleanly without over-folding.
 */
export function computeDefensePose(def: DefenseState): {
  deltas: AnatomicalBoneDelta[];
  pelvisDrop: number;
  raisesKnee: boolean;
} {
  const g = THREE.MathUtils.clamp(def.guardBlend, 0, 1);
  if (g <= 0.005) {
    return { deltas: [], pelvisDrop: 0, raisesKnee: false };
  }

  // Low-kick knee check: AmineSAADI_KICK_BLOCK already raises the lead knee/shin cleanly!
  // Add only a crisp upper-body guard tuck so we NEVER double-fold the thigh/calf.
  if (def.mode === "low_check") {
    const chk = THREE.MathUtils.clamp(def.lowCheckT > 0 ? Math.min(1, def.lowCheckT * 3.2) : 0.72, 0, 1) * g;
    return {
      raisesKnee: true,
      pelvisDrop: 0,
      deltas: [
        { bone: "spine_02", pitch: -0.05 * chk, yaw: -0.05 * chk, roll: 0.03 * chk },
        { bone: "clavicle_l", pitch: 0, yaw: 0, roll: 0.12 * chk },
        { bone: "clavicle_r", pitch: 0, yaw: 0, roll: -0.12 * chk },
      ],
    };
  }

  // Base grounded shoulder-shell guard (BOTH feet planted firmly, chin tucked, shoulders compact & protective)
  const deltas: AnatomicalBoneDelta[] = [];
  const p = def.mode === "punch_parry" ? THREE.MathUtils.clamp(def.punchParryT > 0 ? Math.min(1, def.punchParryT * 3.4) : 0.45, 0, 1) * g : 0;
  const br = def.mode === "heavy_brace" ? THREE.MathUtils.clamp(def.heavyBraceT > 0 ? Math.min(1, def.heavyBraceT * 3.2) : 0.55, 0, 1) * g : 0;
  const s = def.punchParrySide; // +1 = left shoulder rolls forward & left forearm sweeps outward left; -1 = right mirror

  // Spine & neck: grounded compact guard + crisp shoulder-roll twist away from incoming punches!
  deltas.push(
    {
      bone: "spine_01",
      pitch: (-0.06 - br * 0.10) * g,
      yaw: (s * 0.22 * p) - 0.05 * g,
      roll: s * 0.07 * p,
    },
    {
      bone: "spine_02",
      pitch: (-0.08 - br * 0.12 + p * 0.03) * g,
      yaw: s * 0.30 * p,
      roll: s * 0.10 * p,
    },
    {
      bone: "spine_03",
      pitch: (-0.07 - br * 0.09) * g,
      yaw: s * 0.24 * p,
      roll: s * 0.08 * p,
    },
    {
      bone: "neck_01",
      pitch: -0.10 * g,
      yaw: -s * 0.24 * p,
      roll: -s * 0.05 * p,
    },
    {
      bone: "head",
      pitch: -0.09 * g,
      yaw: -s * 0.22 * p,
      roll: -s * 0.04 * p,
    },
  );

  // Shoulders (clavicles): raise active shoulder HIGH into the jaw on punch roll, hunch both on standing/brace!
  const leftShoulderLift = (0.13 + br * 0.13) * g + (s > 0 ? 0.32 * p : 0.05 * p);
  const rightShoulderLift = (0.13 + br * 0.13) * g + (s < 0 ? 0.32 * p : 0.05 * p);
  deltas.push(
    {
      bone: "clavicle_l",
      pitch: (s > 0 ? -0.13 * p : 0.04 * p),
      yaw: (s > 0 ? 0.22 * p : -0.05 * p),
      roll: leftShoulderLift, // +roll lifts left shoulder UP
    },
    {
      bone: "clavicle_r",
      pitch: (s < 0 ? -0.13 * p : 0.04 * p),
      yaw: (s < 0 ? -0.22 * p : 0.05 * p),
      roll: -rightShoulderLift, // -roll lifts right shoulder UP
    },
  );

  // Upper arms & forearms:
  // - Base guard keeps tight elbows & fists shielding jaw/ribs
  // - On punch_parry: the active side's shoulder/forearm sweeps OUTWARD laterally ("tirando os socos pra fora")!
  const leftArmOut = s > 0 ? p : 0;
  const rightArmOut = s < 0 ? p : 0;
  deltas.push(
    {
      bone: "upperarm_l",
      pitch: (-0.14 - br * 0.16 - leftArmOut * 0.14) * g,
      yaw: (0.12 * g) - leftArmOut * 0.42 + rightArmOut * 0.12,
      roll: (0.15 + br * 0.11 + leftArmOut * 0.22) * g,
    },
    {
      bone: "lowerarm_l",
      pitch: (-0.10 - br * 0.14 - leftArmOut * 0.12) * g,
      yaw: (0.16 * g) - leftArmOut * 0.58,
      roll: leftArmOut * 0.20,
    },
    {
      bone: "upperarm_r",
      pitch: (-0.14 - br * 0.16 - rightArmOut * 0.14) * g,
      yaw: (-0.12 * g) + rightArmOut * 0.42 - leftArmOut * 0.12,
      roll: (-0.15 - br * 0.11 - rightArmOut * 0.22) * g,
    },
    {
      bone: "lowerarm_r",
      pitch: (-0.10 - br * 0.14 - rightArmOut * 0.12) * g,
      yaw: (-0.16 * g) + rightArmOut * 0.58,
      roll: -rightArmOut * 0.20,
    },
  );

  // Subtle grounded knee brace (both feet firmly planted on floor, NEVER lifting knee!)
  const squat = (0.05 + br * 0.08 + p * 0.04) * g;
  deltas.push(
    { bone: "thigh_l", pitch: squat, yaw: 0, roll: 0 },
    { bone: "calf_l", pitch: -squat * 1.8, yaw: 0, roll: 0 },
    { bone: "thigh_r", pitch: squat, yaw: 0, roll: 0 },
    { bone: "calf_r", pitch: -squat * 1.8, yaw: 0, roll: 0 },
  );

  return {
    deltas,
    pelvisDrop: -squat * 0.16,
    raisesKnee: false,
  };
}

/**
 * Computes anatomically calibrated full-body hit reactions:
 * - Low leg kicks: grounded knee buckling/folding inward + subtle pelvis weight drop + pain wince
 * - Body kicks: visceral torso gut-crunch + grounded knee absorption
 * - Punches: crisp alternating left/right shoulder/torso snap + head whip + backward stagger
 * - Head strikes: sharp head/neck whiplash + startled guard flare
 */
export function computeHitReactionPose(rx: HitReactionState): {
  deltas: AnatomicalBoneDelta[];
  pelvisDrop: number;
} {
  const a = THREE.MathUtils.clamp(rx.amp, 0, 1.15);
  const b = THREE.MathUtils.clamp(rx.legBuckle, 0, 1.05);
  const st = THREE.MathUtils.clamp(rx.staggerBack, 0, 1.0);
  if (a <= 0.004 && b <= 0.004 && st <= 0.004) {
    return { deltas: [], pelvisDrop: 0 };
  }

  const deltas: AnatomicalBoneDelta[] = [];
  const s = rx.side;
  let pelvisDrop = 0;

  // 1. Dedicated Grounded Leg-Buckle reaction (kicks to thigh/shin make the knee visibly buckle & cave inward while staying grounded!)
  if (b > 0.005) {
    const lead = s > 0 ? "l" : "r";
    const trail = s > 0 ? "r" : "l";
    // For left leg (-right): -roll moves downward thigh/knee INWARD (+right). For right leg (+right): +roll moves INWARD (-right).
    const inwardRoll = lead === "l" ? -0.28 * b : 0.28 * b;
    deltas.push(
      { bone: `thigh_${lead}`, pitch: 0.26 * b, yaw: s * 0.16 * b, roll: inwardRoll },
      { bone: `calf_${lead}`, pitch: -0.58 * b, yaw: 0, roll: -inwardRoll * 0.35 },
      { bone: `foot_${lead}`, pitch: 0.26 * b, yaw: 0, roll: 0 },
      { bone: `thigh_${trail}`, pitch: 0.13 * b, yaw: 0, roll: 0 },
      { bone: `calf_${trail}`, pitch: -0.25 * b, yaw: 0, roll: 0 },
      { bone: "spine_01", pitch: -0.10 * b, yaw: s * 0.16 * b, roll: s * 0.08 * b },
      { bone: "spine_02", pitch: -0.12 * b, yaw: s * 0.14 * b, roll: s * 0.07 * b },
      { bone: "neck_01", pitch: -0.09 * b, yaw: -s * 0.10 * b, roll: 0 },
      { bone: "upperarm_l", pitch: 0.10 * b, yaw: -0.14 * b, roll: 0.16 * b },
      { bone: "upperarm_r", pitch: 0.10 * b, yaw: 0.14 * b, roll: -0.16 * b },
    );
    pelvisDrop = Math.min(pelvisDrop, -0.072 * Math.min(1, b));
  }

  // 2. Primary strike recoil (head, torso punch/kick, arms)
  if (a > 0.005) {
    if (rx.region === "head") {
      deltas.push(
        { bone: "spine_01", pitch: 0.10 * a, yaw: s * 0.12 * a, roll: s * 0.05 * a },
        { bone: "spine_02", pitch: 0.16 * a, yaw: s * 0.20 * a, roll: s * 0.08 * a },
        { bone: "spine_03", pitch: 0.20 * a, yaw: s * 0.24 * a, roll: s * 0.10 * a },
        { bone: "neck_01", pitch: 0.32 * a, yaw: s * 0.30 * a, roll: s * 0.12 * a },
        { bone: "head", pitch: 0.38 * a, yaw: s * 0.34 * a, roll: s * 0.14 * a },
        { bone: "upperarm_l", pitch: 0.16 * a, yaw: -0.20 * a, roll: 0.16 * a },
        { bone: "upperarm_r", pitch: 0.16 * a, yaw: 0.20 * a, roll: -0.16 * a },
      );
    } else if (rx.region === "torso") {
      const isKick = rx.kind === "kick" || rx.kind === "knee";
      if (isKick) {
        // Heavy front/round kick to ribs/solar plexus: crisp forward gut fold + knees absorbing backward stagger!
        deltas.push(
          { bone: "spine_01", pitch: -0.18 * a, yaw: s * 0.14 * a, roll: s * 0.07 * a },
          { bone: "spine_02", pitch: -0.24 * a, yaw: s * 0.18 * a, roll: s * 0.08 * a },
          { bone: "spine_03", pitch: -0.16 * a, yaw: s * 0.12 * a, roll: 0 },
          { bone: "neck_01", pitch: -0.12 * a, yaw: -s * 0.08 * a, roll: 0 },
          { bone: "head", pitch: -0.12 * a, yaw: -s * 0.06 * a, roll: 0 },
          { bone: "upperarm_l", pitch: -0.16 * a, yaw: 0.16 * a, roll: 0.12 * a },
          { bone: "upperarm_r", pitch: -0.16 * a, yaw: -0.16 * a, roll: -0.12 * a },
          { bone: "thigh_l", pitch: 0.12 * a, yaw: 0, roll: 0 },
          { bone: "calf_l", pitch: -0.24 * a, yaw: 0, roll: 0 },
          { bone: "thigh_r", pitch: 0.10 * a, yaw: 0, roll: 0 },
          { bone: "calf_r", pitch: -0.20 * a, yaw: 0, roll: 0 },
        );
        pelvisDrop = Math.min(pelvisDrop, -0.055 * Math.min(1, a));
      } else {
        // Brutal punch / elbow to ribs/chest: crisp twist + ribs jolt + head whip!
        deltas.push(
          { bone: "spine_01", pitch: 0.07 * a, yaw: s * 0.24 * a, roll: s * 0.07 * a },
          { bone: "spine_02", pitch: -0.14 * a, yaw: s * 0.30 * a, roll: s * 0.10 * a },
          { bone: "spine_03", pitch: 0.10 * a, yaw: s * 0.22 * a, roll: s * 0.08 * a },
          { bone: "neck_01", pitch: 0.18 * a, yaw: s * 0.24 * a, roll: s * 0.07 * a },
          { bone: "head", pitch: 0.22 * a, yaw: s * 0.26 * a, roll: s * 0.08 * a },
          { bone: "upperarm_l", pitch: 0.12 * a, yaw: -0.16 * a, roll: 0.16 * a },
          { bone: "upperarm_r", pitch: 0.12 * a, yaw: 0.16 * a, roll: -0.16 * a },
          { bone: "thigh_l", pitch: 0.09 * a, yaw: 0, roll: 0 },
          { bone: "calf_l", pitch: -0.18 * a, yaw: 0, roll: 0 },
        );
        pelvisDrop = Math.min(pelvisDrop, -0.032 * Math.min(1, a));
      }
    } else if (rx.region === "armL" || rx.region === "armR") {
      const armSide = rx.region === "armL" ? "l" : "r";
      const sign = armSide === "l" ? 1 : -1;
      deltas.push(
        { bone: "spine_03", pitch: 0.12 * a, yaw: sign * 0.20 * a, roll: 0 },
        { bone: `upperarm_${armSide}`, pitch: 0.26 * a, yaw: -sign * 0.24 * a, roll: sign * 0.20 * a },
        { bone: `lowerarm_${armSide}`, pitch: 0.20 * a, yaw: -sign * 0.18 * a, roll: 0 },
      );
    }
  }

  // 3. Subtle backward momentum lean when driven back across the arena
  if (st > 0.01 && b < 0.25) {
    deltas.push(
      { bone: "spine_01", pitch: 0.08 * st, yaw: 0, roll: 0 },
      { bone: "spine_02", pitch: 0.06 * st, yaw: 0, roll: 0 },
    );
  }

  return { deltas, pelvisDrop };
}

interface AppliedBoneOverlay {
  lastOut: THREE.Quaternion;
  lastLocalDeltaInv: THREE.Quaternion;
}

// Per-skeleton overlay state so repeated calls without AnimationMixer.update() NEVER double-stack rotations!
const _skeletonOverlays = new WeakMap<Map<string, THREE.Bone>, Map<THREE.Bone, AppliedBoneOverlay>>();

// Reusable scratch objects (zero GC in per-frame render loop!)
const _fwd = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
const _right = new THREE.Vector3();
const _qPitch = new THREE.Quaternion();
const _qYaw = new THREE.Quaternion();
const _qRoll = new THREE.Quaternion();
const _qWorld = new THREE.Quaternion();
const _qParent = new THREE.Quaternion();
const _qParentInv = new THREE.Quaternion();
const _qLocalDelta = new THREE.Quaternion();

/**
 * Strips any previously applied procedural overlay from bones that were NOT overwritten by AnimationMixer
 * (e.g. during hitstop, paused frames, or back-to-back calls within the same tick).
 */
export function clearAnatomicalOverlays(bones: Map<string, THREE.Bone>): void {
  const prevMap = _skeletonOverlays.get(bones);
  if (!prevMap || prevMap.size === 0) return;
  for (const [bone, st] of prevMap) {
    if (Math.abs(bone.quaternion.dot(st.lastOut)) > 0.9999) {
      bone.quaternion.premultiply(st.lastLocalDeltaInv).normalize();
    }
  }
  prevMap.clear();
}

/**
 * Idempotently applies a list of world-space anatomical deltas onto a fighter's skeleton bones.
 * - Restores clean AnimationMixer base quaternions if called repeatedly without a mixer tick (hitstop/pause/resolve).
 * - Aggregates duplicate bone entries and clamps angles to safe physiological limits.
 * - Because axes are derived from fighter facing (`face`), rotations behave identically on BOTH
 *   UE4 mannequins and sculpted 3D characters regardless of local bone rest orientation.
 */
export function applyAnatomicalDeltas(
  bones: Map<string, THREE.Bone>,
  face: 1 | -1,
  deltas: AnatomicalBoneDelta[],
  rootYawOverride?: number,
): void {
  // 1. Always strip previous overlays first if AnimationMixer didn't reset them
  clearAnatomicalOverlays(bones);
  if (deltas.length === 0) return;

  // 2. Aggregate multiple deltas targeting the same bone & clamp to physiological bounds
  const merged = new Map<string, { pitch: number; yaw: number; roll: number }>();
  for (let i = 0; i < deltas.length; i++) {
    const d = deltas[i];
    const cur = merged.get(d.bone);
    if (cur) {
      cur.pitch += d.pitch;
      cur.yaw += d.yaw;
      cur.roll += d.roll;
    } else {
      merged.set(d.bone, { pitch: d.pitch, yaw: d.yaw, roll: d.roll });
    }
  }

  let prevMap = _skeletonOverlays.get(bones);
  if (!prevMap) {
    prevMap = new Map();
    _skeletonOverlays.set(bones, prevMap);
  }

  // Derive fighter's TRUE forward & right horizontal axes from actual root yaw (eliminates crooked showcase/diagonal spines!)
  if (rootYawOverride !== undefined && Number.isFinite(rootYawOverride)) {
    const sy = Math.sin(rootYawOverride);
    const cy = Math.cos(rootYawOverride);
    _fwd.set(sy, 0, cy);
    _right.set(-cy, 0, sy);
  } else {
    _fwd.set(face, 0, 0);
    _right.set(0, 0, face); // fwd x up = (face,0,0) x (0,1,0) = (0,0,face)
  }

  for (const [boneName, d] of merged) {
    const b = bones.get(boneName);
    if (!b || !b.parent) continue;
    const pitch = THREE.MathUtils.clamp(d.pitch, -0.78, 0.78);
    const yaw = THREE.MathUtils.clamp(d.yaw, -0.78, 0.78);
    const roll = THREE.MathUtils.clamp(d.roll, -0.78, 0.78);
    if (Math.abs(pitch) < 1e-4 && Math.abs(yaw) < 1e-4 && Math.abs(roll) < 1e-4) continue;

    b.parent.updateWorldMatrix(true, false);
    b.parent.getWorldQuaternion(_qParent);
    _qParentInv.copy(_qParent).invert();

    _qWorld.identity();
    if (Math.abs(yaw) >= 1e-4) {
      _qYaw.setFromAxisAngle(_up, yaw);
      _qWorld.premultiply(_qYaw);
    }
    if (Math.abs(pitch) >= 1e-4) {
      _qPitch.setFromAxisAngle(_right, pitch);
      _qWorld.premultiply(_qPitch);
    }
    if (Math.abs(roll) >= 1e-4) {
      _qRoll.setFromAxisAngle(_fwd, roll);
      _qWorld.premultiply(_qRoll);
    }

    // Local delta: qLocalDelta = qParent^-1 * qWorld * qParent; q_local_new = qLocalDelta * q_local_old
    _qLocalDelta.copy(_qParentInv).multiply(_qWorld).multiply(_qParent).normalize();
    b.quaternion.premultiply(_qLocalDelta).normalize();

    prevMap.set(b, {
      lastOut: b.quaternion.clone(),
      lastLocalDeltaInv: _qLocalDelta.clone().invert(),
    });
  }
}

/**
 * Computes brutal advancing combo motion for live & choreographed combos:
 * - Defender gets driven clearly backwards on every strike
 * - Attacker surges decisively forward to stay in lethal range
 */
export function computeComboAdvanceForces(
  kind: StrikeCategory,
  region: Region,
  power: number,
  comboCount: number,
): { defenderBackVel: number; attackerAdvanceVel: number; stepInMax: number } {
  const isLowLeg = region === "legs";
  const isKick = kind === "kick" || kind === "knee";
  const comboBoost = Math.min(0.45, Math.max(0, comboCount - 1) * 0.11);

  const defenderBackVel = isLowLeg
    ? 2.25 + power * 0.45
    : isKick
      ? 3.15 + power * 0.72 + comboBoost
      : 2.35 + power * 0.58 + comboBoost;

  const attackerAdvanceVel = isLowLeg
    ? 2.35 + power * 0.35
    : isKick
      ? 2.75 + power * 0.42 + comboBoost
      : 2.55 + power * 0.45 + comboBoost;

  const stepInMax = isKick ? 0.68 : 0.62;
  return { defenderBackVel, attackerAdvanceVel, stepInMax };
}
