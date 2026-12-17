// Choreographed Brutal Kyokushin Cinematic Combo System (8-Beat Martial Arts Sequence)
// Triggered via hotkey [C] or HUD button "COMBO KYOKUSHIN":
//   1. Seiken Jab (Rápido) -> Head/Torso (over-the-shoulder angle)
//   2. Gyaku-Zuki Cross (Rápido) -> Torso (tighter behind-shoulder angle)
//   3. Mawashi Tsuki (Gancho Esquerdo) -> Jaw (diagonal whip angle)
//   4. Gancho Pesado (Direito) -> Ribs (close crunch)
//   5. ESQUIVA LATERAL (Slip & Angulação!) -> Attacker slips laterally around opponent's whiffed counter as camera swings to flank!
//   6. GEDAN MAWASHI (Atrás da Coxa!) -> Brutal low kick straight into the back of the thigh from flanked angle (low camera!)
//   7. HIZA-GERI (Joelhada no Tronco!) -> Pops defender upright into face-kick height
//   8. USHIRO MAWASHI-GERI (Giratório na Cara!) -> Face-level slow-mo close-up right in front of the opponent's face + explosive launch!
import * as THREE from "three";
import { Fighter, Region } from "./match";
import { CombatVFX } from "./vfx";
import { audio } from "./sys";
import { computeSurfaceOnlyContactDeltaX } from "./rigValidator";
import { applyLegImpact } from "./legDamage";
import { registerHealthHit } from "./healthHud";
import {
  applyAnatomicalDeltas,
  computeComboAdvanceForces,
  computeHitReactionPose,
  createHitReactionState,
  StrikeCategory,
} from "./combatReactions";

export interface ComboStepSpec {
  id: string;
  label: string;
  anim: string;
  rate: number;
  duration: number;
  impactU: number;
  region: Region;
  bone: string;
  limb: string;
  kind: "fist" | "foot" | "elbow" | "dodge";
  power: 1 | 2 | 3 | 4;
  dmg: number;
  spin: boolean;
  launch: boolean;
  /** True for lateral slip / flank-angle dodge beat (defender whiffs counter while attacker flanks laterally in Z!) */
  isDodge?: boolean;
  /** Target lateral Z offset for attacker during this beat (e.g. -0.44m flank slip behind thigh!) */
  attZStart?: number;
  attZEnd?: number;
  camAngle: number;
  camY: number;
  camDist: number;
  camFov: number;
}

export const KYOKUSHIN_COMBO_STEPS: ComboStepSpec[] = [
  {
    id: "combo_jab_fast",
    label: "1/8 · SEIKEN JAB (RÁPIDO)",
    anim: "AmineSAADI_JAB_01",
    // contactFrame 16 (0.533s): 0.38 * 0.54 * 2.60 = 0.533s -> full fist extension right at impactU!
    rate: 2.60,
    duration: 0.38,
    impactU: 0.54,
    region: "head",
    bone: "head",
    limb: "hand_l",
    kind: "fist",
    power: 1,
    dmg: 4,
    spin: false,
    launch: false,
    camAngle: -0.64,
    camY: 1.42,
    camDist: 3.12,
    camFov: 27,
  },
  {
    id: "combo_cross_fast",
    label: "2/8 · GYAKU-ZUKI (DIRETO RÁPIDO)",
    anim: "AmineSAADI_CROSS_01",
    // contactFrame 16 (0.533s): 0.40 * 0.54 * 2.47 = 0.533s -> full cross extension right at impactU!
    rate: 2.47,
    duration: 0.40,
    impactU: 0.54,
    region: "torso",
    bone: "spine_03",
    limb: "hand_r",
    kind: "fist",
    power: 2,
    dmg: 5,
    spin: false,
    launch: false,
    camAngle: -0.78,
    camY: 1.38,
    camDist: 2.92,
    camFov: 26,
  },
  {
    id: "combo_lead_hook",
    label: "3/8 · GANCHO DE ESQUERDA (QUEIXO!)",
    anim: "AmineSAADI_LEAD_HOOK",
    // contactFrame 18 (0.600s): 0.44 * 0.56 * 2.44 = 0.601s -> full hook whip right at impactU!
    rate: 2.44,
    duration: 0.44,
    impactU: 0.56,
    region: "head",
    bone: "head",
    limb: "hand_l",
    kind: "fist",
    power: 2,
    dmg: 6,
    spin: false,
    launch: false,
    camAngle: -0.52,
    camY: 1.40,
    camDist: 2.82,
    camFov: 25.5,
  },
  {
    id: "combo_back_hook",
    label: "4/8 · GANCHO PESADO (COSTELAS!)",
    anim: "AmineSAADI_BACK_HOOK",
    // contactFrame 11 (0.367s): 0.42 * 0.54 * 1.62 = 0.367s -> full right hook contact right at impactU!
    rate: 1.62,
    duration: 0.42,
    impactU: 0.54,
    region: "torso",
    bone: "spine_03",
    limb: "hand_r",
    kind: "fist",
    power: 3,
    dmg: 7,
    spin: false,
    launch: false,
    camAngle: -0.74,
    camY: 1.32,
    camDist: 2.76,
    camFov: 25.5,
  },
  {
    id: "combo_lateral_slip",
    label: "5/8 · ESQUIVA LATERAL (ANGULAÇÃO!)",
    anim: "MOVE_FORWARD",
    rate: 1.85,
    duration: 0.56,
    impactU: 0.52,
    region: "torso",
    bone: "spine_02",
    limb: "hand_l",
    kind: "dodge",
    power: 2,
    dmg: 0,
    spin: false,
    launch: false,
    isDodge: true,
    attZStart: 0.0,
    attZEnd: -0.60,
    // Sweeps camera dramatically around to the attacker's committed flank angle!
    camAngle: 0.88,
    camY: 1.14,
    camDist: 2.84,
    camFov: 26,
  },
  {
    id: "combo_back_thigh",
    label: "6/8 · GEDAN MAWASHI (ATRÁS DA COXA!)",
    anim: "AmineSAADI_LOW_KICK_RIGHT",
    // contactFrame 27 (0.900s): 0.62 * 0.60 * 2.42 = 0.900s -> shin smashes back of thigh right at impactU!
    rate: 2.42,
    duration: 0.62,
    impactU: 0.60,
    region: "legs",
    bone: "thigh_l",
    limb: "ball_r",
    kind: "foot",
    power: 3,
    dmg: 8,
    spin: false,
    launch: false,
    // HOLD the flanked lateral position throughout the entire back-of-thigh kick (ZERO snap-back!)
    attZStart: -0.60,
    attZEnd: -0.54,
    // Low dramatic flank angle framing the kick smashing into the back of the thigh!
    camAngle: 0.68,
    camY: 0.64,
    camDist: 2.66,
    camFov: 25.8,
  },
  {
    id: "combo_knee_torso",
    label: "7/8 · HIZA-GERI (JOELHADA NO TRONCO!)",
    anim: "AmineSAADI_RIGHT_STRAIGHT_KNEE",
    // Real clip name in anims.json! contactFrame 28 (0.933s): 0.54 * 0.60 * 2.88 = 0.933s!
    rate: 2.88,
    duration: 0.54,
    impactU: 0.60,
    region: "torso",
    bone: "spine_02",
    limb: "calf_r",
    kind: "foot",
    power: 3,
    dmg: 8,
    spin: false,
    launch: false,
    // Smoothly step back inward from the lateral flank toward the combat axis
    attZStart: -0.54,
    attZEnd: -0.16,
    camAngle: -0.44,
    camY: 1.08,
    camDist: 2.74,
    camFov: 25.5,
  },
  {
    id: "combo_spin_face",
    label: "8/8 · TOBI 540 GIRATÓRIO (NA CABEÇA!)",
    anim: "540_KICK",
    rate: 1.0,
    duration: 2.25,
    impactU: 0.50,
    region: "head",
    bone: "head",
    limb: "ball_r",
    kind: "foot",
    power: 4,
    dmg: 16,
    spin: true,
    launch: true,
    attZStart: -0.16,
    attZEnd: 0.0,
    // Head-level cinematic framing capturing ground coil -> fast aerial spin -> slow-mo skull contact!
    camAngle: -0.30,
    camY: 1.44,
    camDist: 2.72,
    camFov: 25.5,
  },
];

export type AerialSpinPhase = "ground_load" | "air_spin" | "pre_impact_slow" | "impact_slow" | "land";

export interface AerialSpinPacing {
  /** World/animation timeScale: slow on ground -> fast in mid-air -> slow-motion before & on head contact -> smooth landing */
  timeScale: number;
  /** Extra vertical airborne jump height (meters) so the spinning foot rises cleanly to opponent head height */
  airHeight: number;
  /** Exact 540_KICK clip playback time (seconds), hitting contactFrame 39 (1.30s) right at u = impactU */
  clipTime: number;
  phase: AerialSpinPhase;
}

/**
 * Pure 3-phase speed & arc curve for the aerial 540 spinning head kick:
 * 1. Ground wind-up (0.00..0.22): SLOW coiled preparation planted on the floor (airHeight = 0)
 * 2. Mid-air spin (0.22..impactU-0.09): FAST explosive airborne launch & spin
 * 3. Pre-impact & skull contact (impactU-0.09..impactU+0.16): DRAMATIC SLOW-MOTION right as the foot meets the head!
 * 4. Landing (impactU+0.16..1.00): smooth descent back onto the floor while the opponent spins through the air and crashes down!
 */
export function computeAerialSpinKickPacing(uRaw: number, impactU = 0.50): AerialSpinPacing {
  const u = THREE.MathUtils.clamp(uRaw, 0, 1);
  const groundEnd = 0.22;
  const preSlowStart = Math.max(groundEnd + 0.08, impactU - 0.09);
  const impactSlowEnd = Math.min(0.82, impactU + 0.16);
  const landTouchU = Math.min(0.92, impactSlowEnd + 0.18);

  // Smooth airborne parabolic lift on top of 540_KICK's built-in +0.42m jump arc:
  // strictly 0 on ground windup, peaks +0.12m at skull contact (keeps full fighter cleanly in viewport!), returns to 0 on landing!
  let airHeight = 0;
  if (u > groundEnd && u < landTouchU) {
    const airU = (u - groundEnd) / Math.max(0.05, landTouchU - groundEnd);
    airHeight = Math.sin(airU * Math.PI) * 0.12;
  }

  // Exact monotonic 540_KICK clip time (full extended leg whip hits frame 37.5 = 1.25s right at u = impactU)
  if (u < groundEnd) {
    const k = u / groundEnd;
    return {
      timeScale: THREE.MathUtils.lerp(0.36, 0.48, k),
      airHeight: 0,
      clipTime: THREE.MathUtils.lerp(0.0, 0.44, k * k * (3 - 2 * k)),
      phase: "ground_load",
    };
  }
  if (u < preSlowStart) {
    const k = (u - groundEnd) / Math.max(0.01, preSlowStart - groundEnd);
    return {
      timeScale: THREE.MathUtils.lerp(1.48, 1.72, Math.sin(k * Math.PI * 0.85)),
      airHeight,
      clipTime: THREE.MathUtils.lerp(0.44, 1.15, k),
      phase: "air_spin",
    };
  }
  if (u < impactU) {
    const k = (u - preSlowStart) / Math.max(0.01, impactU - preSlowStart);
    return {
      timeScale: THREE.MathUtils.lerp(0.24, 0.16, k),
      airHeight,
      clipTime: THREE.MathUtils.lerp(1.15, 1.25, k),
      phase: "pre_impact_slow",
    };
  }
  if (u < impactSlowEnd) {
    const k = (u - impactU) / Math.max(0.01, impactSlowEnd - impactU);
    return {
      timeScale: THREE.MathUtils.lerp(0.14, 0.22, k),
      airHeight,
      clipTime: THREE.MathUtils.lerp(1.25, 1.38, k),
      phase: "impact_slow",
    };
  }
  const k = (u - impactSlowEnd) / Math.max(0.01, 1 - impactSlowEnd);
  return {
    timeScale: THREE.MathUtils.lerp(0.62, 0.96, k),
    airHeight,
    clipTime: THREE.MathUtils.lerp(1.38, 2.20, k),
    phase: "land",
  };
}

export interface AirborneSpinPose {
  /** World-space root pitch (radians) during mid-air tumble; strictly 0 once grounded */
  pitch: number;
  /** World-space root yaw offset (radians) during mid-air spin; strictly 0 once grounded */
  yawOffset: number;
  /** World-space root roll (radians) during mid-air tumble; strictly 0 once grounded */
  roll: number;
}

/**
 * Computes a clean parabolic mid-air spin-tumble for an opponent blasted by a spinning head kick.
 * Strictly returns zero rotation once the opponent lands (`y <= 0.04`) so they NEVER spin or jitter on the floor!
 */
export function computeAirborneSpinKnockdown(flightT: number, y: number, face: 1 | -1): AirborneSpinPose {
  if (y <= 0.04 || flightT <= 0) {
    return { pitch: 0, yawOffset: 0, roll: 0 };
  }
  const airFade = THREE.MathUtils.smoothstep(y, 0.04, 0.20);
  const arcU = THREE.MathUtils.clamp(flightT / 0.62, 0, 1);
  const tumble = Math.sin(arcU * Math.PI);
  // Complete one crisp dramatic 360° mid-air spin (~2*PI) that aligns back to 0 upon landing!
  const spinAngle = face * THREE.MathUtils.lerp(0, Math.PI * 2, arcU * arcU * (3 - 2 * arcU));
  return {
    pitch: -0.64 * tumble * airFade,
    yawOffset: spinAngle * airFade,
    roll: face * 0.26 * tumble * airFade,
  };
}

export interface ComboCameraShot {
  pos: [number, number, number];
  look: [number, number, number];
  fov: number;
  timeScale: number;
  speedLines: number;
  impactTrigger: boolean;
  shakeBurst: number;
  label: string;
  stepIndex: number;
  comboCount: number;
  limbPrev?: THREE.Vector3;
  limbCur?: THREE.Vector3;
  limbSpeed?: number;
  power?: number;
  spin?: boolean;
}

/** Pure deterministic camera choreographer for unit testing & silky-smooth cinema playback */
export function evaluateComboCamera(
  stepIndex: number,
  stepU: number,
  attX: number,
  defX: number,
  face: 1 | -1,
): { pos: [number, number, number]; look: [number, number, number]; fov: number; timeScale: number } {
  const step = KYOKUSHIN_COMBO_STEPS[Math.min(Math.max(0, stepIndex), KYOKUSHIN_COMBO_STEPS.length - 1)];
  const u = Math.min(1, Math.max(0, stepU));
  const midX = (attX + defX) * 0.5;
  const sep = Math.abs(defX - attX);

  // Beat 5 (Lateral Slip Dodge): smooth flank-angle camera swing without claustrophobic zoom
  if (step.isDodge) {
    const smooth = u * u * (3 - 2 * u);
    const ang = face * THREE.MathUtils.lerp(-0.42, step.camAngle * 0.72, smooth);
    const dist = THREE.MathUtils.lerp(4.45, step.camDist + 1.45, smooth);
    return {
      pos: [midX + Math.sin(ang) * dist, step.camY + 0.06, Math.cos(ang) * dist],
      look: [midX + face * 0.08, 1.02, -0.22 * smooth],
      fov: Math.max(29.5, step.camFov + 3.8),
      timeScale: 0.76,
    };
  }

  // Beat 8 (Aerial 540 Spinning Head Finisher):
  // Follows exact 3-phase speed curve (slow ground -> fast mid-air spin -> dramatic slow-mo right before/on skull contact -> clean floor landing!)
  if (step.launch) {
    const pacing = computeAerialSpinKickPacing(u, step.impactU);
    const preImpact = u < step.impactU;
    if (preImpact) {
      const k = u / Math.max(0.01, step.impactU);
      const ang = face * THREE.MathUtils.lerp(-0.30, 0.14, k * k * (3 - 2 * k));
      const dist = THREE.MathUtils.lerp(4.85, 4.35, k);
      const lookX = THREE.MathUtils.lerp(midX, defX - face * 0.16, 0.26 + k * 0.22);
      return {
        pos: [lookX + Math.sin(ang) * dist, 1.46 + pacing.airHeight * 0.35, Math.cos(ang) * dist],
        look: [lookX, 1.42 + pacing.airHeight * 0.20, 0],
        fov: 31.8 - k * 1.6,
        timeScale: pacing.timeScale,
      };
    }
    const postU = (u - step.impactU) / Math.max(0.01, 1 - step.impactU);
    const sweepAng = face * (0.14 + postU * 0.20);
    const dist = 4.45 + Math.min(2.35, sep * 0.54) + postU * 0.65;
    const lookX = attX + (defX - attX) * (0.52 + postU * 0.18);
    const lookY = THREE.MathUtils.lerp(1.42, 0.96, Math.min(1, postU * 1.25));
    return {
      pos: [lookX + Math.sin(sweepAng) * dist, THREE.MathUtils.lerp(1.46, 1.22, postU), Math.cos(sweepAng) * dist],
      look: [lookX, lookY, 0],
      fov: 30.2 + postU * 4.2,
      timeScale: pacing.timeScale,
    };
  }

  // Calm Tekken-distanced angles per strike (keeps full bodies crisp and grounded!)
  const drift = (u - 0.5) * 0.16 * face;
  const ang = step.camAngle * 0.65 * face + drift;
  const dist = step.camDist + 1.45 + Math.min(0.55, Math.max(0, sep - 1.05) * 0.35);
  const lookY = step.region === "legs" ? 0.74 : step.region === "head" ? 1.24 : 1.04;
  return {
    pos: [midX + Math.sin(ang) * dist, Math.max(0.72, step.camY), Math.cos(ang) * dist],
    look: [midX + face * 0.10, lookY, step.attZStart ? step.attZStart * 0.35 : 0],
    fov: Math.max(29.5, step.camFov + 3.8),
    timeScale: 1.0,
  };
}

export class ComboCinematicDirector {
  active = false;
  attIdx = 0;
  defIdx = 1;
  stepIndex = 0;
  stepT = 0;
  private stepHitDone = false;
  private defLaunchFlightT = 0;
  private prevLimbPos = new THREE.Vector3();
  private hasPrevLimb = false;

  start(fighters: [Fighter, Fighter], attIdx = 0) {
    this.active = true;
    this.attIdx = attIdx;
    this.defIdx = 1 - attIdx;
    this.stepIndex = 0;
    this.stepT = 0;
    this.stepHitDone = false;
    this.defLaunchFlightT = 0;
    this.hasPrevLimb = false;

    const att = fighters[this.attIdx];
    const def = fighters[this.defIdx];

    const face: 1 | -1 = def.x >= att.x ? 1 : -1;
    att.face = face;
    def.face = (-face) as 1 | -1;

    // Generous forward runway for the 8-beat advancing barrage + aerial 540 spinning launch!
    const startAtt = THREE.MathUtils.clamp(-face * 2.55, -3.7, 3.7);
    att.x = startAtt;
    def.x = THREE.MathUtils.clamp(startAtt + face * 0.72, -4.4, 4.4);
    att.y = 0;
    def.y = 0;
    att.z = 0;
    def.z = 0;
    att.vx = 0;
    att.vy = 0;
    def.vx = 0;
    def.vy = 0;
    att.pelvisDrop = 0;
    def.pelvisDrop = 0;
    def.reaction = createHitReactionState();
    def.defense.guardBlend = 0;
    att.state = "attack";
    def.state = "hitstun";
    att.combo = 0;
    att.comboDmg = 0;
    att.comboMult = 1;

    // Clear all residual actions from live combat so every combo punch & spinning kick executes at 100% weight!
    att.ch.mixer.stopAllAction();
    att.ch.cur = null;
    def.ch.mixer.stopAllAction();
    def.ch.cur = null;
    def.ch.play(def.def.idleAnim, { loop: true, fade: 0, rate: def.def.idleRate, restart: true });

    this.beginStep(fighters, 0);
  }

  stop() {
    this.active = false;
    this.hasPrevLimb = false;
  }

  /** Jumps deterministically to a specific combo step & normalized progress for verification */
  seekStep(fighters: [Fighter, Fighter], idx: number, u?: number) {
    if (!this.active) this.start(fighters, 0);
    const clamped = Math.min(Math.max(0, idx), KYOKUSHIN_COMBO_STEPS.length - 1);
    const att = fighters[this.attIdx];
    const def = fighters[this.defIdx];
    const step = KYOKUSHIN_COMBO_STEPS[clamped];
    const targetU = u ?? step.impactU;

    const startAtt = THREE.MathUtils.clamp(-att.face * 2.55, -3.7, 3.7);
    const cumulativeAdvance = clamped * 0.30;
    const baseGap = step.launch ? 0.92 : step.kind === "foot" ? 0.84 : 0.68;
    att.x = THREE.MathUtils.clamp(startAtt + att.face * cumulativeAdvance, -4.2, 2.8);
    def.x = THREE.MathUtils.clamp(att.x + att.face * baseGap, -4.4, 4.4);
    const zEase = targetU * targetU * (3 - 2 * targetU);
    att.z = THREE.MathUtils.lerp(step.attZStart ?? 0, step.attZEnd ?? 0, zEase);
    def.z = 0;
    att.y = 0;
    def.y = 0;
    this.defLaunchFlightT = 0;

    this.beginStep(fighters, clamped);
    this.stepT = Math.min(step.duration * 0.96, Math.max(0, targetU * step.duration));
    // Count landed hits up to this step (excluding dodge beat)
    let landedCount = 0;
    for (let k = 0; k <= clamped; k++) {
      if (!KYOKUSHIN_COMBO_STEPS[k].isDodge) landedCount++;
    }
    att.combo = landedCount;

    let defSpin = { pitch: 0, yawOffset: 0, roll: 0 };

    if (step.launch) {
      const pacing = computeAerialSpinKickPacing(targetU, step.impactU);
      att.y = pacing.airHeight;
      if (att.ch.cur) {
        att.ch.cur.time = pacing.clipTime;
        att.ch.mixer.update(0);
      }
      if (targetU > step.impactU + 0.01) {
        // Simulate exact post-impact airborne parabolic spin flight & clean floor landing!
        const postRealT = (targetU - step.impactU) * step.duration;
        const flightT = postRealT * 0.68;
        this.defLaunchFlightT = flightT;
        const g = 16.5;
        const vy0 = 5.4;
        const yCalc = 0.12 + vy0 * flightT - 0.5 * g * flightT * flightT;
        def.y = Math.max(0, yCalc);
        def.x = THREE.MathUtils.clamp(def.x + att.face * Math.min(2.9, flightT * 4.4), -4.9, 4.9);
        def.state = "knockdown";
        def.ch.play("Hit_Knockback", { fade: 0.02, rate: 1.15, restart: true });
        def.ch.mixer.update(Math.min(1.15, flightT * 1.15));
        defSpin = computeAirborneSpinKnockdown(flightT, def.y, att.face);
      } else {
        def.state = "hitstun";
        def.ch.play(def.def.idleAnim, { loop: true, fade: 0.02, rate: def.def.idleRate });
        def.ch.mixer.update(0.08);
      }
      applyAnatomicalDeltas(def.ch.rig.bones, def.face, []);
      applyAnatomicalDeltas(att.ch.rig.bones, att.face, []);
      att.pelvisDrop = 0;
      def.pelvisDrop = 0;
    } else {
      att.ch.mixer.update(this.stepT);
      if (step.isDodge) {
        // Attacker dips & slips laterally while defender whiffs desperate counter straight past them!
        def.ch.play("AmineSAADI_CROSS_01", { fade: 0.02, rate: 1.5, restart: true });
        def.ch.mixer.update(Math.max(0.14, targetU * 0.34));
        applyAnatomicalDeltas(att.ch.rig.bones, att.face, [
          { bone: "spine_01", pitch: -0.18, yaw: att.face * 0.32, roll: -0.22 },
          { bone: "spine_02", pitch: -0.16, yaw: att.face * 0.24, roll: -0.18 },
          { bone: "head", pitch: 0.14, yaw: -att.face * 0.34, roll: 0.14 },
        ]);
        applyAnatomicalDeltas(def.ch.rig.bones, def.face, []);
        att.pelvisDrop = -0.05;
        def.pelvisDrop = 0;
      } else if (targetU >= step.impactU) {
        const strikeCat: StrikeCategory = step.kind === "foot" ? "kick" : step.kind === "elbow" ? "elbow" : "punch";
        const isLeg = step.region === "legs";
        const postFrac = Math.min(1, (targetU - step.impactU) / Math.max(0.05, 1 - step.impactU));
        def.x = THREE.MathUtils.clamp(def.x + att.face * (0.10 + postFrac * 0.20), -4.8, 4.8);
        def.reaction = {
          dir: new THREE.Vector3(att.face, 0, 0),
          amp: (0.78 + step.power * 0.14) * Math.exp(-postFrac * 1.3),
          region: step.region,
          kind: strikeCat,
          side: step.limb.endsWith("_l") ? 1 : -1,
          legBuckle: isLeg ? 1.15 * Math.exp(-postFrac * 0.8) : 0,
          staggerBack: 0.72 * Math.exp(-postFrac * 1.1),
        };
        if (!isLeg) {
          def.ch.play("MOVE_BACK", { loop: true, fade: 0.02, rate: 1.6, restart: true });
        } else {
          def.ch.play(def.def.idleAnim, { loop: true, fade: 0.02, rate: def.def.idleRate });
        }
        def.ch.mixer.update(Math.max(0.06, postFrac * 0.22));
        const hitPose = computeHitReactionPose(def.reaction);
        applyAnatomicalDeltas(def.ch.rig.bones, def.face, hitPose.deltas);
        applyAnatomicalDeltas(att.ch.rig.bones, att.face, []);
        def.pelvisDrop = THREE.MathUtils.clamp(hitPose.pelvisDrop, -0.09, 0);
        att.pelvisDrop = 0;
      } else {
        def.reaction = createHitReactionState();
        def.pelvisDrop = 0;
        att.pelvisDrop = 0;
        def.ch.mixer.update(this.stepT);
        applyAnatomicalDeltas(def.ch.rig.bones, def.face, []);
        applyAnatomicalDeltas(att.ch.rig.bones, att.face, []);
      }
    }

    const attFlankYaw = att.z !== 0 ? Math.atan2(-att.z, Math.max(0.45, Math.abs(def.x - att.x))) * att.face : 0;
    att.ch.root.rotation.order = "YXZ";
    def.ch.root.rotation.order = "YXZ";
    att.ch.root.position.set(att.x, Math.max(0, att.y) + (att.y <= 0.02 ? att.pelvisDrop : 0), att.z);
    att.ch.root.rotation.set(0, (att.face > 0 ? Math.PI / 2 : -Math.PI / 2) + attFlankYaw, 0);
    def.ch.root.position.set(def.x, Math.max(0, def.y) + (def.y <= 0.02 ? def.pelvisDrop : 0), def.z);
    def.ch.root.rotation.set(defSpin.pitch, (def.face > 0 ? Math.PI / 2 : -Math.PI / 2) + defSpin.yawOffset, defSpin.roll);
    att.ch.updateBones();
    def.ch.updateBones();
    if (!step.isDodge && (!step.launch || targetU <= step.impactU + 0.05)) {
      this.alignLivePhysicalContact(att, def, step, 1.0, false, step.launch);
    }
  }

  private alignLivePhysicalContact(
    att: Fighter,
    def: Fighter,
    step: ComboStepSpec,
    blend: number,
    pushOutOnly = false,
    alignHeadY = false,
  ) {
    const limbP = att.ch.P[step.limb] ?? att.ch.P["hand_r"];
    const targetP = def.ch.P[step.bone] ?? def.ch.P["spine_02"];
    if (!limbP || !targetP) return;
    const tipProtrusion = step.kind === "fist" ? 0.072 : 0.048;
    const outerSurfaceR = step.region === "legs" ? 0.105 : step.region === "head" ? 0.112 : 0.155;
    let dx = computeSurfaceOnlyContactDeltaX(limbP.x, tipProtrusion, targetP.x, outerSurfaceR, att.face, 0.42) * blend;
    if (pushOutOnly && dx * att.face > 0) dx = 0;
    const nextAttX = THREE.MathUtils.clamp(att.x + dx, -4.8, 4.8);
    const minGap = step.launch ? 0.72 : step.kind === "foot" ? 0.76 : 0.58;
    const nextGap = (def.x - nextAttX) * att.face;
    if (nextGap >= minGap) {
      att.x = nextAttX;
    } else {
      att.x = THREE.MathUtils.clamp(def.x - att.face * minGap, -4.8, 4.8);
    }
    // On aerial spinning head-kick contact, fine-tune vertical foot height onto the opponent's head/jaw without over-lifting out of frame!
    if (alignHeadY && def.state !== "knockdown" && def.state !== "dead") {
      const targetHeadY = targetP.y + 0.01;
      const dy = THREE.MathUtils.clamp(targetHeadY - limbP.y, -0.10, 0.10) * blend;
      att.y = THREE.MathUtils.clamp(att.y + dy, 0.02, 0.20);
    }
    att.ch.root.position.set(att.x, Math.max(0, att.y) + (att.y <= 0.02 ? att.pelvisDrop : 0), att.z);
    att.ch.updateBones();
  }

  private beginStep(fighters: [Fighter, Fighter], idx: number) {
    const step = KYOKUSHIN_COMBO_STEPS[idx];
    const att = fighters[this.attIdx];
    const def = fighters[this.defIdx];
    this.stepIndex = idx;
    this.stepT = 0;
    this.stepHitDone = false;
    this.hasPrevLimb = false;

    if (step.isDodge) {
      // Attacker cuts a committed lateral slip angle while defender swings a wild counter punch & whiffs!
      att.vx = att.face * 1.25;
      def.vx *= 0.22;
      att.ch.play(step.anim, { fade: 0.03, rate: step.rate, restart: true });
      def.ch.play("AmineSAADI_CROSS_01", { fade: 0.03, rate: 1.55, restart: true });
      audio.dash();
      audio.whoosh(2, "punch", false);
      return;
    }

    if (step.launch) {
      this.defLaunchFlightT = 0;
      att.vx = att.face * 0.85;
      def.vx *= 0.28;
      // CRITICAL: fade: 0 forces immediate 100% effectiveWeight on 540_KICK because clipTime is driven
      // manually via mixer.update(0) (a non-zero crossFadeTo would freeze 540_KICK at weight 0 forever!).
      const act = att.ch.play(step.anim, { fade: 0, rate: 0, start: 0, restart: true });
      if (act) {
        act.enabled = true;
        act.setEffectiveWeight(1);
        act.time = 0;
        att.ch.mixer.update(0);
      }
      att.ch.cloth.setExpression("fierce");
      att.ch.cloth.pulse(att.face * 0.32, 0.14, 0.32);
      audio.kiai();
      return;
    }

    const strikeCat: StrikeCategory = step.kind === "foot" ? "kick" : step.kind === "elbow" ? "elbow" : "punch";
    const adv = computeComboAdvanceForces(strikeCat, step.region, step.power, idx + 1);
    att.vx = att.face * adv.attackerAdvanceVel;
    def.vx *= 0.52;

    // Instant crisp attack switch (fade: 0 on step 0, ultra-tight 0.02s crossfade on chains) so every punch executes cleanly!
    const act = att.ch.play(step.anim, { fade: idx === 0 ? 0 : 0.02, rate: step.rate, start: 0, restart: true });
    if (act && idx === 0) {
      act.setEffectiveWeight(1);
      att.ch.mixer.update(0);
    }
    att.ch.cloth.setExpression("fierce");
    att.ch.cloth.pulse(att.face * (0.20 + step.power * 0.06), 0.06, step.spin ? 0.28 : 0.08);
    audio.whoosh(step.power, step.kind === "foot" ? "kick" : "punch", step.spin);
    if (step.power >= 3) audio.kiai();
  }

  update(
    fighters: [Fighter, Fighter],
    dt: number,
    vfx: CombatVFX,
    bloodSetting: number,
    onLensBlood: (intensity: number) => void,
    onLaunchXRay?: (def: Fighter, point: THREE.Vector3, dir: THREE.Vector3) => void,
  ): ComboCameraShot | null {
    if (!this.active) return null;

    const att = fighters[this.attIdx];
    const def = fighters[this.defIdx];
    const step = KYOKUSHIN_COMBO_STEPS[this.stepIndex];
    const prevStepU = Math.min(1, this.stepT / step.duration);
    this.stepT += dt;
    const stepU = Math.min(1, this.stepT / step.duration);
    const camEval = evaluateComboCamera(this.stepIndex, stepU, att.x, def.x, att.face);
    const scaledDt = dt * camEval.timeScale;

    // Smooth lateral Z flanking position (commits on Beat 5, HOLDS flanked on Beat 6 back-of-thigh kick, glides inward Beat 7-8!)
    const zStart = step.attZStart ?? 0;
    const zEnd = step.attZEnd ?? 0;
    const zEase = stepU * stepU * (3 - 2 * stepU);
    att.z = THREE.MathUtils.lerp(zStart, zEnd, zEase);
    def.z = THREE.MathUtils.damp(def.z, 0, 8, Math.max(0.008, scaledDt));

    const desiredGap = step.launch ? 0.90 : step.kind === "foot" ? 0.84 : 0.68;
    if (!this.stepHitDone) {
      const curGap = (def.x - att.x) * att.face;
      const chaseBoost = curGap > desiredGap ? Math.min(5.2, (curGap - desiredGap) * 8.4) : 0;
      att.x = THREE.MathUtils.clamp(att.x + (att.vx + att.face * chaseBoost) * Math.max(dt * 0.45, scaledDt), -4.9, 4.5);
    } else if (!step.launch) {
      att.x = THREE.MathUtils.clamp(att.x + att.vx * scaledDt, -4.9, 4.5);
    }
    att.vx *= Math.exp(-5.4 * scaledDt);

    def.x = THREE.MathUtils.clamp(def.x + def.vx * scaledDt, -5.2, 5.2);
    def.vx *= Math.exp(-(def.y > 0.05 ? 0.48 : step.launch ? 3.8 : 4.4) * scaledDt);
    const minSep = step.launch ? 0.72 : step.kind === "foot" ? 0.74 : 0.58;
    if ((def.x - att.x) * att.face < minSep) {
      att.x = THREE.MathUtils.clamp(def.x - att.face * minSep, -4.9, 4.5);
    }

    // Drive Beat 8 aerial 540 spinning kick directly through the 3-phase speed curve (slow ground -> fast air -> slow-mo skull contact!)
    if (step.launch) {
      const pacing = computeAerialSpinKickPacing(stepU, step.impactU);
      att.y = pacing.airHeight;
      if (prevStepU < 0.22 && stepU >= 0.22) {
        // Explosive takeoff whoosh as attacker launches from slow ground load into fast mid-air spin!
        audio.whoosh(4, "kick", true);
        vfx.emitDustBillow(new THREE.Vector3(att.x, 0.04, att.z), new THREE.Vector3(-att.face * 1.1, 0.35, 0), 0.5, 0.28, 0.65, 0.3);
      }
      if (att.ch.cur) {
        att.ch.cur.time = pacing.clipTime;
        att.ch.mixer.update(0);
      }
      // Step defender physics using real-ish flight dt post-impact so the opponent completes a full mid-air spin and slams cleanly onto the floor!
      const defDt = this.stepHitDone ? dt * Math.max(0.32, camEval.timeScale * 1.15) : scaledDt;
      if (this.stepHitDone) {
        this.defLaunchFlightT += defDt;
      }
      if (def.y > 0 || def.vy !== 0) {
        def.vy -= 16.5 * defDt;
        def.y += def.vy * defDt;
        if (def.y <= 0) {
          const impactVy = Math.abs(def.vy);
          def.y = 0;
          def.vy = 0;
          def.vx *= 0.25;
          if (!def.slammed && impactVy > 1.5) {
            def.slammed = true;
            audio.slam(true);
            vfx.onSlam(new THREE.Vector3(def.x, 0.03, 0), att.face, true);
          }
        }
      }
      def.ch.mixer.update(defDt);
    } else {
      att.y = 0;
      if (def.y > 0 || def.vy !== 0) {
        def.vy -= 18.5 * scaledDt;
        def.y += def.vy * scaledDt;
        if (def.y <= 0) {
          const impactVy = Math.abs(def.vy);
          def.y = 0;
          def.vy = 0;
          if (!def.slammed && impactVy > 1.8) {
            def.slammed = true;
            audio.slam(true);
            vfx.onSlam(new THREE.Vector3(def.x, 0.03, 0), att.face, true);
          }
        }
      }
      att.ch.mixer.update(scaledDt);
      def.ch.mixer.update(scaledDt);
    }

    // Apply attacker evasive lateral slip-lean during Beat 5!
    if (step.isDodge) {
      const dip = Math.sin(stepU * Math.PI);
      applyAnatomicalDeltas(att.ch.rig.bones, att.face, [
        { bone: "spine_01", pitch: -0.20 * dip, yaw: att.face * 0.34 * dip, roll: -0.24 * dip },
        { bone: "spine_02", pitch: -0.18 * dip, yaw: att.face * 0.26 * dip, roll: -0.20 * dip },
        { bone: "head", pitch: 0.14 * dip, yaw: -att.face * 0.36 * dip, roll: 0.14 * dip },
      ]);
      att.pelvisDrop = -0.055 * dip;
    } else {
      applyAnatomicalDeltas(att.ch.rig.bones, att.face, []);
      att.pelvisDrop = 0;
    }

    // Decay & apply visceral defender hit reactions & leg buckling
    if (def.state !== "knockdown" && def.state !== "dead" && !step.isDodge) {
      def.reaction.amp *= Math.exp(-4.6 * scaledDt);
      def.reaction.legBuckle *= Math.exp(-2.8 * scaledDt);
      def.reaction.staggerBack *= Math.exp(-3.6 * scaledDt);
      if (def.reaction.amp < 0.004) def.reaction.amp = 0;
      if (def.reaction.legBuckle < 0.004) def.reaction.legBuckle = 0;
      if (def.reaction.staggerBack < 0.004) def.reaction.staggerBack = 0;
      const hitPose = computeHitReactionPose(def.reaction);
      applyAnatomicalDeltas(def.ch.rig.bones, def.face, hitPose.deltas);
      def.pelvisDrop = THREE.MathUtils.clamp(hitPose.pelvisDrop, -0.09, 0);
    } else {
      applyAnatomicalDeltas(def.ch.rig.bones, def.face, []);
      def.pelvisDrop = 0;
    }

    // Compute clean mid-air spin-tumble for opponent after Beat 8 head impact (zero rotation once grounded!)
    const defAirSpin =
      step.launch && this.stepHitDone
        ? computeAirborneSpinKnockdown(this.defLaunchFlightT, def.y, att.face)
        : { pitch: 0, yawOffset: 0, roll: 0 };

    // Angle attacker cleanly toward defender whenever flanked off the Z centerline!
    const attFlankYaw = att.z !== 0 ? Math.atan2(-att.z, Math.max(0.45, Math.abs(def.x - att.x))) * att.face : 0;
    att.ch.root.rotation.order = "YXZ";
    def.ch.root.rotation.order = "YXZ";
    att.ch.root.position.set(att.x, Math.max(0, att.y) + (att.y <= 0.02 ? att.pelvisDrop : 0), att.z);
    att.ch.root.rotation.set(0, (att.face > 0 ? Math.PI / 2 : -Math.PI / 2) + attFlankYaw, 0);
    def.ch.root.position.set(def.x, Math.max(0, def.y) + (def.y <= 0.02 ? def.pelvisDrop : 0), def.z);
    def.ch.root.rotation.set(defAirSpin.pitch, (def.face > 0 ? Math.PI / 2 : -Math.PI / 2) + defAirSpin.yawOffset, defAirSpin.roll);
    att.ch.updateBones();
    def.ch.updateBones();

    if (!step.isDodge) {
      if (!this.stepHitDone && stepU >= step.impactU - 0.14 && stepU <= step.impactU + 0.04) {
        const lockBlend = stepU >= step.impactU ? 1.0 : Math.min(1, dt * 18);
        this.alignLivePhysicalContact(att, def, step, lockBlend, false, step.launch);
      } else if (this.stepHitDone && !step.launch && stepU <= step.impactU + 0.24) {
        this.alignLivePhysicalContact(att, def, step, 1.0, true, false);
      }
    }

    const curLimb = (att.ch.P[step.limb] ?? att.ch.P["hand_r"] ?? new THREE.Vector3(att.x, 1.2, att.z)).clone();
    const prevLimbCopy = this.hasPrevLimb ? this.prevLimbPos.clone() : curLimb.clone();
    let limbSpeed = 0;
    if (!step.isDodge && this.hasPrevLimb && scaledDt > 0.0005 && stepU < (step.launch ? 0.64 : 0.86)) {
      const vel = curLimb.clone().sub(this.prevLimbPos).divideScalar(Math.max(0.004, scaledDt));
      limbSpeed = vel.length();
      if (limbSpeed > 1.8) {
        vfx.emitAirTrail(this.prevLimbPos, curLimb, vel, step.power, step.spin, step.kind === "dodge" ? "fist" : step.kind, Math.max(1, att.combo + 1));
      }
    }
    this.prevLimbPos.copy(curLimb);
    this.hasPrevLimb = true;

    let impactTrigger = false;
    let shakeBurst = 0;
    let speedLines = step.launch && stepU > step.impactU - 0.14 && stepU < step.impactU + 0.34
      ? 1.0
      : step.isDodge
        ? 0.45
        : 0.30;

    // Emit crisp floor dust burst during lateral slip dodge!
    if (step.isDodge && !this.stepHitDone && stepU >= step.impactU) {
      this.stepHitDone = true;
      vfx.emitDustBillow(new THREE.Vector3(att.x, 0.06, att.z), new THREE.Vector3(att.face * 0.8, 0.45, -1.2), 0.55, 0.32, 0.72, 0.34);
    }

    // Resolve brutal strike impact!
    if (!step.isDodge && !this.stepHitDone && stepU >= step.impactU) {
      this.stepHitDone = true;
      att.combo = att.combo + 1;
      att.comboDmg += step.dmg;
      att.comboMult = 1 + Math.max(0, att.combo - 1) * 0.16;
      att.comboT = 2.4;
      def.hp = Math.max(1, def.hp - step.dmg);
      registerHealthHit(def.health, def.hp, { blocked: false, power: step.power, comboCount: att.combo });

      if (step.region === "legs") {
        applyLegImpact(def.legs, "left", step.power, { bone: step.bone, combo: att.combo, isHeavyLow: true });
        def.legDmg = Math.max(def.legs.left, def.legs.right);
      }

      const targetBoneP = (def.ch.P[step.bone] ?? new THREE.Vector3(def.x, step.region === "legs" ? 0.56 : step.region === "head" ? 1.56 : 1.18, 0)).clone();
      const outerSurfaceR = step.region === "legs" ? 0.105 : step.region === "head" ? 0.112 : 0.155;
      const hitPt = new THREE.Vector3(
        targetBoneP.x - att.face * outerSurfaceR,
        step.launch ? targetBoneP.y + 0.02 : THREE.MathUtils.lerp(curLimb.y, targetBoneP.y, 0.45),
        targetBoneP.z,
      );
      const hitDir = new THREE.Vector3(att.face, step.launch ? 0.46 : 0.08, 0).normalize();

      audio.hit(step.kind === "foot" ? "kick" : "punch", step.power, step.region, false, false);
      if (step.launch) {
        audio.boom(true);
        audio.bone(true);
      } else if (step.power >= 3) {
        audio.bone(false);
      }

      def.ch.cloth.setExpression("hurt");
      def.ch.cloth.pulse(att.face * (0.24 + step.power * 0.08), step.launch ? 0.18 : 0.06, 0.14);
      def.ch.stain(step.region, step.power * 0.13 * bloodSetting, step.power >= 2 ? "blood" : "bruise");

      vfx.onHit(
        hitPt,
        hitDir,
        step.power,
        step.region,
        false,
        step.spin,
        att.combo,
        bloodSetting,
        def.x,
        step.launch ? def.ch.mouthPos(def.face) : null,
        false,
        def.def.skin,
        (def.ch.P["head"] ?? hitPt).clone(),
        this.defIdx,
        step.launch,
      );

      if (step.launch) {
        // EXPLOSIVE AERIAL 540 HEAD-KICK LAUNCH: opponent spins cleanly through mid-air and crashes flat to the ground!
        def.state = "knockdown";
        def.kdT = 0;
        def.slammed = false;
        this.defLaunchFlightT = 0.001;
        def.vx = att.face * 6.2;
        def.vy = 5.1;
        def.y = 0.12;
        def.ch.play("Hit_Knockback", { fade: 0.04, rate: 1.15, restart: true });
        impactTrigger = true;
        shakeBurst = 1.32;
        speedLines = 1.0;
        if (bloodSetting > 0) onLensBlood(0.85 * (bloodSetting === 1 ? 0.55 : 1));
        onLaunchXRay?.(def, hitPt, hitDir);
      } else {
        const strikeCat: StrikeCategory = step.kind === "foot" ? "kick" : step.kind === "elbow" ? "elbow" : "punch";
        const adv = computeComboAdvanceForces(strikeCat, step.region, step.power, att.combo);
        const isLeg = step.region === "legs";
        def.vx = att.face * adv.defenderBackVel;
        att.vx = att.face * (adv.attackerAdvanceVel * 0.65);
        def.reaction = {
          dir: new THREE.Vector3(att.face, 0, 0),
          amp: Math.min(1.22, 0.76 + step.power * 0.16),
          region: step.region,
          kind: strikeCat,
          side: step.limb.endsWith("_l") ? 1 : -1,
          legBuckle: isLeg ? 1.18 : def.reaction.legBuckle * 0.45,
          staggerBack: 0.78,
        };
        def.flinch = { dir: new THREE.Vector3(att.face, 0, 0), amp: def.reaction.amp, region: step.region };
        if (isLeg) {
          def.ch.play(def.def.idleAnim, { loop: true, fade: 0.05, rate: def.def.idleRate });
        } else {
          def.ch.play("MOVE_BACK", { loop: true, fade: 0.05, rate: 1.65, restart: true });
        }
        const hitPose = computeHitReactionPose(def.reaction);
        applyAnatomicalDeltas(def.ch.rig.bones, def.face, hitPose.deltas);
        def.pelvisDrop = THREE.MathUtils.clamp(hitPose.pelvisDrop, -0.09, 0);
        def.ch.root.position.set(def.x, Math.max(0, def.y) + def.pelvisDrop, def.z);
        def.ch.updateBones();

        shakeBurst = 0.42 + step.power * 0.14;
        if (step.power >= 3 && bloodSetting > 0) onLensBlood(0.35 * (bloodSetting === 1 ? 0.55 : 1));
      }
    }

    if (this.stepT >= step.duration) {
      if (this.stepIndex + 1 < KYOKUSHIN_COMBO_STEPS.length) {
        this.beginStep(fighters, this.stepIndex + 1);
      } else {
        this.active = false;
        att.state = "idle";
        att.move = null;
        att.y = 0;
        att.z = 0;
        att.pelvisDrop = 0;
        att.ch.play(att.def.idleAnim, { loop: true, fade: 0.22, rate: att.def.idleRate });
        if (def.state !== "knockdown" && def.state !== "dead") {
          def.state = "idle";
          def.y = 0;
          def.z = 0;
          def.pelvisDrop = 0;
          def.ch.play(def.def.idleAnim, { loop: true, fade: 0.22, rate: def.def.idleRate });
        } else {
          // Ensure knockdown finishes cleanly settled on floor with zero lingering air tilt
          def.y = 0;
          def.vy = 0;
          def.ch.root.rotation.set(0, def.face > 0 ? Math.PI / 2 : -Math.PI / 2, 0);
        }
        return null;
      }
    }

    return {
      pos: camEval.pos,
      look: camEval.look,
      fov: camEval.fov,
      timeScale: camEval.timeScale,
      speedLines,
      impactTrigger,
      shakeBurst,
      label: step.label,
      stepIndex: this.stepIndex,
      comboCount: Math.max(1, att.combo),
      limbPrev: prevLimbCopy,
      limbCur: curLimb,
      limbSpeed,
      power: step.power,
      spin: step.spin,
    };
  }
}
