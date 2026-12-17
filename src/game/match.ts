import * as THREE from "three";
import { Character, CharDef, Assets } from "./character";
import { Btn, COMBO_MULT, COMBO_SCALE, CHAINS, MOVE_BY_ID, MOVES, Move, Timing, pickAirMove, pickMove, timingOf } from "./moves";
import {
  applyAnatomicalDeltas,
  classifyDefenseMode,
  computeComboAdvanceForces,
  computeDefensePose,
  computeHitReactionPose,
  createDefenseState,
  createHitReactionState,
  DefenseState,
  HitReactionState,
  IncomingAttackSummary,
  isLowKickAttack,
  pickParrySideForLimb,
} from "./combatReactions";
import {
  AdaptiveStanceState,
  adaptMoveToStance,
  applyPostMoveStance,
  computeChainStartOffset,
  computeFighterRootYaw,
  computeKarateStancePose,
  createAdaptiveStanceState,
  stepAdaptiveStance,
  stepSmoothYaw,
  toggleStance,
} from "./adaptiveStance";
import { computeAerialSpinKickPacing, computeAirborneSpinKnockdown } from "./comboCinematic";
import {
  applyLegImpact,
  computeLegDamagePose,
  createLegDamageState,
  evaluateLegDamageModifiers,
  LegDamageState,
  resolveStruckLeg,
  stepLegDamage,
} from "./legDamage";
import {
  createDynamicHealthState,
  DynamicHealthState,
  registerHealthHit,
  stepDynamicHealth,
} from "./healthHud";
import {
  addAwakeningEnergy,
  AwakeningState,
  computeEnergyGain,
  computeJumpSpinApproach,
  computeJumpSpinHeadSnap,
  createAwakeningState,
  getAwakeningDamageMult,
  getAwakeningPushMult,
  isJumpSpinHeadKick,
  stepAwakening,
  triggerAwakeningNow,
} from "./awakening";

export interface Settings {
  blood: number; // 0 off, 1 low, 2 normal
  xray: "off" | "heavy" | "all";
  slowmo: number; // 0..1 intensity
  shake: number; // 0..1
  blur: boolean;
  quality: "low" | "high";
  master: number;
  music: number;
  sfx: number;
  difficulty: number; // 0..1
  roundTime: number;
}
export const DEFAULT_SETTINGS: Settings = { blood: 2, xray: "heavy", slowmo: 1, shake: 1, blur: true, quality: "high", master: 0.8, music: 0.5, sfx: 0.9, difficulty: 0.5, roundTime: 60 };

export interface Intent {
  left: boolean;
  right: boolean;
  up: boolean;
  down: boolean;
  guard: boolean;
  dash: boolean;
  stanceSwitch: boolean;
  counter: boolean;
  ctx: boolean;
  pressed: Btn[];
}
export const emptyIntent = (): Intent => ({ left: false, right: false, up: false, down: false, guard: false, dash: false, stanceSwitch: false, counter: false, ctx: false, pressed: [] });

export type Region = "head" | "torso" | "armL" | "armR" | "legs";
export type MEvent =
  | { t: "swing"; f: number; move: Move }
  | { t: "trail"; f: number; pos: THREE.Vector3; prev: THREE.Vector3; vel: THREE.Vector3; speed: number; kind: string; power: number; spin: boolean; combo: number; ground: THREE.Vector3 }
  | { t: "hit"; att: number; def: number; move: Move; region: Region; bone: string; point: THREE.Vector3; dir: THREE.Vector3; power: number; blocked: boolean; dmg: number; combo: number; comboMult: number; counter: boolean; ko: boolean; decap: boolean; frame: number; ribStreak?: number; ribBreak?: boolean }
  | { t: "cinematic"; att: number; def: number; move: Move; region: Region; bone: string; point: THREE.Vector3; dir: THREE.Vector3; power: number; ko: boolean; decap: boolean; xray: boolean; label: string }
  | { t: "slam"; f: number; pos: THREE.Vector3; dirX: number; heavy: boolean }
  | { t: "dash"; f: number; pos: THREE.Vector3; dirX: number; burst: boolean }
  | { t: "step"; f: number; pos: THREE.Vector3; foot: string; speed: number; dirX: number }
  | { t: "whiff"; f: number }
  | { t: "state"; f: number; state: string }
  | { t: "round"; n: number; text: string }
  | { t: "roundEnd"; winner: number; ko: boolean }
  | { t: "matchEnd"; winner: number }
  | { t: "combo"; f: number; n: number; dmg: number; mult: number }
  | { t: "awaken"; f: number; pos: THREE.Vector3 };

type St = "idle" | "walk" | "jump" | "attack" | "guard" | "hitstun" | "knockdown" | "getup" | "dead" | "dash";

export class Fighter {
  x = 0;
  y = 0;
  z = 0;
  vx = 0;
  vy = 0;
  face: 1 | -1 = 1;
  hp = 100;
  gauge = 0;
  state: St = "idle";
  stateT = 0;
  move: Move | null = null;
  tm: Timing | null = null;
  hitDone = false;
  connected = false;
  blocked = false;
  swung = false;
  stun = 0;
  legDmg = 0;
  buf: { btn: Btn; mods: { down: boolean; fwd: boolean; back: boolean; up: boolean }; t: number } | null = null;
  combo = 0;
  comboDmg = 0;
  comboMult = 1;
  comboT = 0;
  slammed = false;
  stepInLeft = 0;
  lastRootZ = 0;
  airAttacked = false;
  prevUp = false;
  dashDir: 1 | -1 = 1;
  dashDustT = 0;
  slipT = 0;
  slipDir: -1 | 0 | 1 = 0;
  groundY = 0;
  divePitch = 0;
  visualYaw = Math.PI / 2;
  airSpinActive = false;
  airSpinT = 0;
  airSpinDir: 1 | -1 = 1;
  ribStreak = 0;
  flinch = { dir: new THREE.Vector3(1, 0, 0), amp: 0, region: "torso" as Region };
  reaction: HitReactionState = createHitReactionState();
  defense: DefenseState = createDefenseState();
  stance: AdaptiveStanceState;
  legs: LegDamageState = createLegDamageState();
  health: DynamicHealthState = createDynamicHealthState(100);
  awakening: AwakeningState = createAwakeningState();
  lastWalkSpeed = 0;
  pelvisDrop = 0;
  counterWin = 0;
  blockAnim = 0;
  wins = 0;
  prev: THREE.Vector3[] = [];
  isCounter = false;
  lastFootY = [1, 1];
  kdT = 0;
  stats = { hits: 0, blocks: 0, whiffs: 0, dmg: 0, maxCombo: 0 };
  constructor(public idx: number, public ch: Character, public def: CharDef) {
    this.stance = createAdaptiveStanceState("left", idx * 2.17);
  }
}

const UP = new THREE.Vector3(0, 1, 0);
const tmpA = new THREE.Vector3(), tmpB = new THREE.Vector3(), tmpC = new THREE.Vector3(), tmpD = new THREE.Vector3(), tmpE = new THREE.Vector3();
function distSeg(p: THREE.Vector3, a: THREE.Vector3, b: THREE.Vector3, outClosest?: THREE.Vector3) {
  tmpA.copy(b).sub(a);
  const l2 = tmpA.lengthSq() || 1e-6;
  const t = THREE.MathUtils.clamp(tmpB.copy(p).sub(a).dot(tmpA) / l2, 0, 1);
  tmpC.copy(a).addScaledVector(tmpA, t);
  if (outClosest) outClosest.copy(tmpC);
  return tmpC.distanceTo(p);
}
/** Continuous swept segment-to-capsule distance returning exact surface contact point on the hurtbox */
function distSegSeg(p0: THREE.Vector3, p1: THREE.Vector3, a: THREE.Vector3, b: THREE.Vector3, rBone: number, outSurface: THREE.Vector3) {
  let best = Infinity;
  let bestLimb = tmpE;
  for (let i = 0; i <= 6; i++) {
    const t = i / 6;
    tmpD.copy(p0).lerp(p1, t);
    const d = distSeg(tmpD, a, b);
    if (d < best) {
      best = d;
      bestLimb.copy(tmpD);
      // Compute exact outer skin contact point on the capsule surface (not buried inside the torso!)
      const dirOut = tmpD.clone().sub(tmpC);
      if (dirOut.lengthSq() > 1e-6) outSurface.copy(tmpC).addScaledVector(dirOut.normalize(), rBone);
      else outSurface.copy(tmpC);
    }
  }
  return best;
}

export type Control = "human" | "ai" | "dummy" | "dummyGuard";

export class Match {
  f: [Fighter, Fighter];
  intents: [Intent, Intent] = [emptyIntent(), emptyIntent()];
  control: [Control, Control] = ["human", "ai"];
  onEvent: (e: MEvent) => void = () => {};
  settings: Settings;
  phase: "intro" | "fight" | "ko" | "end" = "intro";
  phaseT = 0;
  round = 1;
  timer = 60;
  hitstop = 0;
  slowT = 0;
  slowDur = 1;
  slowMin = 0.2;
  cinCd = 0;
  headSlowCd = 0;
  headSlowT = 0;
  training = false;
  time = 0;
  ai: [AI, AI] = [new AI(), new AI()];
  headless = false;
  cutsceneHold = false;
  koCinematicHold = false;
  comboCinematicHold = false;
  startGap = 1.7;
  recorded: MEvent[] | null = null;

  constructor(public assets: Assets, defs: [CharDef, CharDef], settings: Settings) {
    this.settings = settings;
    this.f = [new Fighter(0, new Character(defs[0], assets), defs[0]), new Fighter(1, new Character(defs[1], assets), defs[1])];
    this.startRound(true);
  }
  get timeScale() {
    if (this.slowT <= 0) return 1;
    const k = 1 - this.slowT / this.slowDur; // 0..1
    const e = k < 0.45 ? 0 : (k - 0.45) / 0.55;
    return THREE.MathUtils.lerp(this.slowMin, 1, e * e * (3 - 2 * e));
  }
  emit(e: MEvent) {
    if (this.recorded) this.recorded.push(e);
    this.onEvent(e);
  }

  startRound(first = false) {
    this.timer = this.settings.roundTime;
    this.phase = "intro";
    this.phaseT = 0;
    this.slowT = 0;
    this.headSlowT = 0;
    this.headSlowCd = 0;
    this.hitstop = 0;
    this.f.forEach((f, i) => {
      f.hp = f.def.hp;
      f.x = i === 0 ? -this.startGap / 2 : this.startGap / 2;
      f.y = 0;
      f.z = 0;
      f.face = i === 0 ? 1 : -1;
      f.vx = 0;
      f.vy = 0;
      f.state = "idle";
      f.move = null;
      f.stun = 0;
      f.combo = 0;
      f.comboDmg = 0;
      f.comboMult = 1;
      f.slammed = false;
      f.stepInLeft = 0;
      f.lastRootZ = 0;
      f.airAttacked = false;
      f.prevUp = false;
      f.dashDir = i === 0 ? 1 : -1;
      f.dashDustT = 0;
      f.slipT = 0;
      f.slipDir = 0;
      f.groundY = 0;
      f.divePitch = 0;
      f.airSpinActive = false;
      f.airSpinT = 0;
      f.airSpinDir = i === 0 ? 1 : -1;
      f.ribStreak = 0;
      f.legDmg = 0;
      f.legs = createLegDamageState();
      f.health = createDynamicHealthState(f.def.hp);
      f.awakening = createAwakeningState();
      f.gauge = 0;
      f.stance = createAdaptiveStanceState("left", i * 2.17);
      f.visualYaw = computeFighterRootYaw(f.face, f.stance.stanceBlend, "idle").rootYaw;
      f.lastWalkSpeed = 0;
      f.buf = null;
      f.flinch.amp = 0;
      f.reaction = createHitReactionState();
      f.defense = createDefenseState();
      f.pelvisDrop = 0;
      f.ch.setDecapitated(false);
      f.ch.setXRayFade(0);
      f.ch.setAwakenedShading(0, 0);
      f.ch.play(f.def.idleAnim, { loop: true, fade: 0.01, rate: f.def.idleRate, restart: true });
      f.ch.mixer.update(0);
      const initPose = computeKarateStancePose(f.def.stanceStyle, f.stance, 0, { state: "idle", face: f.face });
      applyAnatomicalDeltas(f.ch.rig.bones, f.face, initPose.deltas);
      f.pelvisDrop = THREE.MathUtils.clamp(initPose.pelvisDrop, -0.09, 0);
    });
    if (first) this.f.forEach((f) => f.ch.resetPaint());
    this.emit({ t: "round", n: this.round, text: `ROUND ${this.round}` });
    this.applyTransforms(0);
  }

  forceMove(i: number, id: string, opts: { counter?: boolean; adaptToStance?: boolean; isChaining?: boolean } = {}) {
    const f = this.f[i];
    const m = MOVE_BY_ID.get(id)!;
    this.beginMove(f, m, opts.isChaining ? 0.06 : 0.05, {
      isChaining: Boolean(opts.isChaining),
      skipAdapt: !opts.adaptToStance,
    });
    f.isCounter = !!opts.counter;
  }

  /** Activates full Cinematic Energy Awakening (impact frame, shattered crater, flying slabs, boosted damage) */
  triggerAwakening(i: number) {
    const f = this.f[i];
    const o = this.f[1 - i];
    if (!f || f.state === "dead") return;
    f.awakening = triggerAwakeningNow(f.awakening);
    f.gauge = 100;
    // Brief dramatic pressure freeze + slow-mo impact beat on eruption
    if (!this.headless) {
      this.hitstop = Math.max(this.hitstop, 0.14);
      if (this.settings.slowmo > 0.05) {
        this.slowDur = 0.48 * Math.max(0.55, this.settings.slowmo);
        this.slowT = this.slowDur;
        this.slowMin = 0.24;
      }
    }
    // Pressure shockwave pushes a very close opponent back slightly
    if (o && o.state !== "dead") {
      const dx = o.x - f.x;
      if (Math.abs(dx) < 1.65) {
        const pushDir = dx >= 0 ? 1 : -1;
        o.vx += pushDir * 3.8;
        o.ch.cloth.pulse(pushDir * 0.28, 0.12, 0.05);
      }
    }
    f.ch.cloth.setExpression("fierce");
    f.ch.cloth.pulse(0, 0.34, 0.12);
    this.emit({ t: "awaken", f: f.idx, pos: new THREE.Vector3(f.x, 0, f.z) });
  }

  private beginMove(
    f: Fighter,
    mInput: Move,
    fade: number,
    opts: { isChaining?: boolean; skipAdapt?: boolean } = {},
  ) {
    const legMods = evaluateLegDamageModifiers(f.legs, f.stance.leadFoot);
    const isFlow = Boolean(opts.isChaining || f.stance.flowWindowT > 0.10);
    const adaptedId =
      opts.skipAdapt || mInput.id === "finisher" || mInput.id === "counter" || mInput.id === "diveKick"
        ? mInput.id
        : adaptMoveToStance(mInput.id, f.stance, {
            isChaining: isFlow,
            injuredLeg: legMods.worstLeg,
            injuredLegSeverity: legMods.maxTier,
          });
    const m = MOVE_BY_ID.get(adaptedId) ?? mInput;

    f.state = "attack";
    f.stateT = 0;
    f.move = m;
    f.tm = timingOf(m);
    f.hitDone = false;
    f.connected = false;
    f.blocked = false;
    f.swung = false;
    f.prev = [];
    f.buf = null;
    f.lastRootZ = 0;
    f.lastWalkSpeed = 0;
    const opp = this.f[1 - f.idx];
    if (m.id === "diveKick") {
      // Diagonal downward flying kick (Voadora Diagonal) aimed right toward the opponent's head!
      if (f.y < 0.45) f.y = 0.55;
      const dx = Math.max(0.45, (opp.x - f.x) * f.face);
      f.vx = f.face * THREE.MathUtils.clamp(dx * 4.2, 6.2, 8.8);
      f.vy = -THREE.MathUtils.clamp((f.y + 0.35) * 4.2, 3.6, 5.8);
      f.divePitch = -0.32;
      f.stepInLeft = 0;
      f.ch.play(m.anim, { fade: 0.05, rate: m.rate, start: 17 / 30, restart: true });
      this.emit({ t: "swing", f: f.idx, move: m });
      f.swung = true;
      this.emit({ t: "state", f: f.idx, state: "attack:" + m.id });
      return;
    }
    f.divePitch = 0;
    // Tighter Kyokushin pocket step-in so ALL punches, elbows, knees & kicks connect up-close without air gaps!
    const dist = Math.abs(opp.x - f.x);
    const ideal = m.kind === "kick"
      ? Math.max(0.62, f.tm.reach * 0.70)
      : Math.max(0.48, f.tm.reach * 0.64);
    const inComboPressure = f.combo >= 1 || opp.state === "hitstun" || isFlow;
    const adv = computeComboAdvanceForces(m.kind, m.leg ? "legs" : "torso", m.power, Math.max(1, f.combo));
    const maxStep = (inComboPressure ? adv.stepInMax : 0.44) * legMods.walkSpeedMult;
    const maxRange = inComboPressure ? ideal + 1.12 : ideal + 0.64;
    f.stepInLeft = !m.jump && dist > ideal && dist < maxRange ? Math.min(maxStep, dist - ideal + (inComboPressure ? 0.10 : 0.04)) : 0;
    if (inComboPressure && !m.jump && f.y <= 0.02 && dist > 0.54) {
      f.vx = f.face * Math.max(f.vx * f.face, adv.attackerAdvanceVel * 0.80 * legMods.walkSpeedMult);
    }

    // Scale kick/knee speed if launching with an injured leg, and motion-match startup when chaining!
    const limbSide = f.tm.limb.endsWith("_l") ? "left" : "right";
    const kickRateScale = m.kind === "kick" || m.kind === "knee" ? legMods.kickRateMult[limbSide] : 1;
    const sameSide = f.stance.lastStrikeSide === limbSide;
    const startOff = computeChainStartOffset(f.tm.aStart, f.tm.fps, {
      isChaining: Boolean(opts.isChaining),
      isSpin: Boolean(m.spin),
      sameSide,
    });
    const effFade = opts.isChaining ? Math.min(fade, 0.068) : fade;
    f.ch.play(m.anim, { fade: effFade, rate: m.rate * kickRateScale, start: startOff, restart: true });
    if (m.power >= 2 || m.spin) {
      f.ch.cloth.setExpression("fierce");
      f.ch.cloth.pulse(f.face * (0.08 + m.power * 0.045), 0.03, m.spin ? 0.14 : 0.03);
    }
    this.emit({ t: "state", f: f.idx, state: "attack:" + m.id });
  }

  update(dtReal: number) {
    this.time += dtReal;
    const dt = Math.min(dtReal, 1 / 20);
    if (this.cinCd > 0) this.cinCd -= dt;
    if (this.headSlowCd > 0) this.headSlowCd -= dt;
    let sdt = dt * this.timeScale;
    if (this.slowT > 0) this.slowT -= dt;
    if (this.headSlowT > 0) this.headSlowT = Math.max(0, this.headSlowT - dt);
    if (this.hitstop > 0) {
      this.hitstop -= dt;
      sdt = 0;
    }
    this.phaseT += dt;
    if (this.koCinematicHold || this.comboCinematicHold) {
      // Dedicated cinematic director (KO Finisher or Kyokushin Combo) drives fighter mixers & physics cleanly!
      return;
    }
    if (this.phase === "intro" && this.cutsceneHold) {
      // Keep fighter mixers & bone poses running during cinematic entrance cutscenes without triggering combat logic!
      this.phaseT = 0;
      for (const f of this.f) f.ch.mixer.update(dt);
      this.applyTransforms();
      for (const f of this.f) f.ch.updateBones();
      return;
    }
    if (this.phase === "intro" && this.phaseT > (this.headless ? 0 : 1.15)) {
      this.phase = "fight";
      this.phaseT = 0;
      this.emit({ t: "round", n: this.round, text: "FIGHT!" });
    }
    if (sdt > 0) {
      const [a, b] = this.f;
      // Preserve pre-step left/right ordering so NO dash or spinning strike can ever pass through the opponent!
      const sideBefore: 1 | -1 = b.x >= a.x ? 1 : -1;
      if (this.phase === "fight" && !this.training) {
        this.timer -= sdt;
        if (this.timer <= 0) this.endRound(a.hp >= b.hp ? (a.hp === b.hp ? -1 : 0) : 1, false);
      }
      for (const f of this.f) {
        const o = this.f[1 - f.idx];
        const it = this.intentFor(f, o, sdt);
        this.logic(f, o, it, sdt);
      }
      this.separate(sideBefore);
      for (const f of this.f) f.ch.mixer.update(sdt);
      for (const f of this.f) f.ch.applyStancePose(this.time, f.state === "idle");
    }
    if (sdt > 0) for (const f of this.f) this.applyFlinch(f, sdt);
    this.applyTransforms(dt);
    for (const f of this.f) f.ch.updateBones();
    if (sdt > 0) {
      const sideNow: 1 | -1 = this.f[1].x >= this.f[0].x ? 1 : -1;
      // SOLID BODY-TO-BODY COLLISION USING REAL LIVE WORLD TORSO/PELVIS POSITIONS (impossible to walk through or kick behind opponent!)
      if (this.resolveBodyCollision(sideNow)) {
        this.applyTransforms(0);
        for (const f of this.f) f.ch.updateBones();
      }
      for (const f of this.f) this.trailAndSteps(f, sdt);
      this.detect(this.f[0], this.f[1]);
      this.detect(this.f[1], this.f[0]);
      // Real solid-body limb anti-penetration: feet, legs, fists & elbows stop cleanly ON the front of the opponent and NEVER poke through behind them!
      const pushed = this.preventLimbPenetration(this.f[0], this.f[1]) || this.preventLimbPenetration(this.f[1], this.f[0]);
      if (pushed) {
        this.separate(sideNow);
        this.resolveBodyCollision(sideNow);
        this.applyTransforms();
        for (const f of this.f) f.ch.updateBones();
      }
      for (const f of this.f) this.rememberLimb(f);
    }
    // Always step dynamic fighting-game health bars (red combo trail, recoverable grey HP, guard integrity, hit shake!)
    for (const f of this.f) {
      const regen = stepDynamicHealth(f.health, f.hp, dt, {
        isGuarding: f.state === "guard",
        isAttacking: f.state === "attack" && f.connected && !f.blocked,
        allowRecoverableRegen: this.phase === "fight" && !this.comboCinematicHold && !this.koCinematicHold,
      });
      if (regen > 0 && f.hp > 0) {
        f.hp = Math.min(f.def.hp, f.hp + regen);
      }
      // Step Awakening energy drain smoothly during active mode (synced with f.gauge)
      if (f.awakening.active) {
        f.awakening = stepAwakening(f.awakening, dt);
        f.gauge = f.awakening.energy;
      }
    }
    // Keep grounded soles cleanly flush with dojo floor (eliminates floating/sinking crooked feet!)
    this.groundFighterSoles(dt);
    if (this.phase === "ko" && !this.koCinematicHold && this.phaseT > 3.2) this.nextRound();
  }

  private groundFighterSoles(dt: number) {
    for (const f of this.f) {
      const grounded = f.y <= 0.02 && (f.state === "idle" || f.state === "walk" || f.state === "guard" || f.state === "dash");
      if (!grounded) {
        f.groundY = THREE.MathUtils.damp(f.groundY, 0, 12, Math.max(0.016, dt));
        continue;
      }
      const pL = f.ch.P["foot_l"];
      const pR = f.ch.P["foot_r"];
      const bL = f.ch.P["ball_l"];
      const bR = f.ch.P["ball_r"];
      const ys = [pL?.y, pR?.y, bL?.y, bR?.y].filter((v): v is number => typeof v === "number");
      if (ys.length > 0) {
        const minY = Math.min(...ys);
        // Target sole/ball joint rest height (~0.042m above planks) -> corrects subtle float or sink smoothly!
        const err = THREE.MathUtils.clamp(0.042 - minY, -0.05, 0.05);
        const target = THREE.MathUtils.clamp(f.groundY + err, -0.06, 0.06);
        f.groundY = THREE.MathUtils.damp(f.groundY, target, 14, Math.max(0.016, dt));
        f.ch.root.position.y = Math.max(-0.08, Math.max(0, f.y) + f.pelvisDrop + f.groundY);
      }
    }
  }

  private intentFor(f: Fighter, o: Fighter, dt: number): Intent {
    const c = this.control[f.idx];
    if (this.phase !== "fight") return emptyIntent();
    if (c === "human") return this.intents[f.idx];
    if (c === "dummyGuard") return { ...emptyIntent(), guard: true };
    if (c === "dummy") return emptyIntent();
    return this.ai[f.idx].think(f, o, dt, this.settings.difficulty);
  }

  private applyTransforms(dt = 0) {
    for (const f of this.f) {
      const groundDrop = f.y <= 0.02 && f.state !== "knockdown" && f.state !== "dead" ? f.pelvisDrop + f.groundY : 0;
      f.ch.root.position.set(f.x, Math.max(-0.08, Math.max(0, f.y) + groundDrop), f.z);
      f.ch.root.rotation.order = "YXZ";
      // Real stance rotation with smooth shortest-arc yaw damping (ZERO 1-frame snap spins on hitstun/attack/stance changes!)
      const { rootYaw } = computeFighterRootYaw(f.face, f.stance.stanceBlend, f.state);
      const flankYaw = Math.abs(f.z) > 0.01 ? Math.atan2(-f.z, 0.95) * f.face * 0.65 : 0;
      const targetYaw = rootYaw + flankYaw;
      if (dt > 0) {
        const yawRate = f.state === "knockdown" || f.state === "dead" ? 14 : 10.5;
        f.visualYaw = stepSmoothYaw(f.visualYaw, targetYaw, yawRate, dt);
      }
      if (f.airSpinActive && f.y > 0.04 && (f.state === "knockdown" || f.state === "dead")) {
        const spin = computeAirborneSpinKnockdown(f.airSpinT, f.y, f.airSpinDir);
        f.ch.root.rotation.set(spin.pitch, f.visualYaw + spin.yawOffset, spin.roll);
      } else if (f.state === "attack" && f.move?.id === "spinLowKnee" && f.ch.cur) {
        // Real grounded 360° low spinning knee-line kick (A+J): fighter ducks ~14cm & spins full circle whipping LOW_KICK_RIGHT right across the knee!
        const dur = Math.max(0.1, f.ch.cur.getClip().duration);
        const u = THREE.MathUtils.clamp(f.ch.cur.time / dur, 0, 1);
        const spinU = THREE.MathUtils.smoothstep(u, 0.06, 0.68);
        const lowEnv = Math.sin(THREE.MathUtils.smoothstep(u, 0.04, 0.78) * Math.PI);
        f.ch.root.position.y = Math.max(-0.16, f.ch.root.position.y - lowEnv * 0.14);
        f.ch.root.rotation.set(0.14 * lowEnv, f.visualYaw - f.face * spinU * Math.PI * 2, 0);
      } else {
        f.ch.root.rotation.set(f.divePitch, f.visualYaw, 0);
      }
    }
  }

  private nextRound() {
    this.round++;
    this.f.forEach((f) => (f.ch.mixer.stopAllAction(), (f.ch.cur = null)));
    this.startRound();
  }

  endRound(winner: number, ko: boolean) {
    if (this.phase === "ko" || this.phase === "end") return;
    this.phase = "ko";
    this.phaseT = 0;
    if (winner >= 0) {
      const wf = this.f[winner];
      const lf = this.f[1 - winner];
      wf.wins++;
      wf.ch.cloth.setExpression("victory");
      lf.ch.cloth.setExpression("hurt");
      if (wf.state === "idle" || wf.state === "walk" || wf.state === "guard") {
        wf.ch.play(wf.def.stanceStyle === "kyokushin" || wf.def.stanceStyle === "ironwall" ? "Idle_FoldArms_Loop" : "Yes", {
          loop: wf.def.stanceStyle === "kyokushin" || wf.def.stanceStyle === "ironwall",
          fade: 0.22,
          rate: 0.9,
          restart: true,
        });
        wf.ch.cloth.pulse(wf.face * 0.1, 0.06, 0.06);
      }
    }
    this.emit({ t: "roundEnd", winner, ko });
    if (winner >= 0 && this.f[winner].wins >= 2) {
      this.phase = "end";
      this.emit({ t: "matchEnd", winner });
    }
  }

  restartMatch() {
    this.round = 1;
    this.f.forEach((f) => { f.wins = 0; f.ch.resetPaint(); f.ch.mixer.stopAllAction(); f.ch.cur = null; f.stats = { hits: 0, blocks: 0, whiffs: 0, dmg: 0, maxCombo: 0 }; });
    this.startRound(true);
  }

  private separate(sideBefore?: 1 | -1) {
    const [a, b] = this.f;
    // Tight close-quarters Kyokushin pocket so punches, hooks, elbows & kicks connect closely without body pass-through!
    const min = 0.46;
    const d = b.x - a.x;
    const s = sideBefore ?? (d >= 0 ? 1 : -1);
    const signedDist = d * s; // < min means overlapping OR crossed past each other!
    if (signedDist < min) {
      const overlap = min - signedDist;
      const aMoving = a.state === "walk" || a.state === "attack" || a.state === "dash" || a.state === "jump";
      const bMoving = b.state === "walk" || b.state === "attack" || b.state === "dash" || b.state === "jump";
      const wA = aMoving && !bMoving ? 0.8 : !aMoving && bMoving ? 0.2 : 0.5;
      a.x -= s * overlap * wA;
      b.x += s * overlap * (1 - wA);
      if (a.vx * s > 0) a.vx *= 0.1;
      if (b.vx * s < 0) b.vx *= 0.1;
    }
    for (const f of this.f) f.x = THREE.MathUtils.clamp(f.x, -5.2, 5.2);
  }

  /** Solid live-skeleton torso collision so lunging kicks NEVER clip through or end up behind the opponent! */
  private resolveBodyCollision(side: 1 | -1): boolean {
    const [a, b] = this.f;
    if (a.state === "dead" || b.state === "dead" || a.state === "knockdown" || b.state === "knockdown") return false;
    const ay = a.ch.P["pelvis"]?.y ?? (0.9 + a.y);
    const by = b.ch.P["pelvis"]?.y ?? (0.9 + b.y);
    if (Math.abs(ay - by) > 0.92) return false;
    const ax = ((a.ch.P["pelvis"]?.x ?? a.x) + (a.ch.P["spine_02"]?.x ?? a.x)) * 0.5;
    const bx = ((b.ch.P["pelvis"]?.x ?? b.x) + (b.ch.P["spine_02"]?.x ?? b.x)) * 0.5;
    const minTorso = 0.40;
    const signedDist = (bx - ax) * side;
    if (signedDist < minTorso) {
      const overlap = minTorso - signedDist;
      const aAtt = a.state === "attack" || a.state === "walk" || a.state === "dash";
      const bAtt = b.state === "attack" || b.state === "walk" || b.state === "dash";
      const wA = aAtt && !bAtt ? 0.82 : !aAtt && bAtt ? 0.18 : 0.5;
      a.x = THREE.MathUtils.clamp(a.x - side * overlap * wA, -5.2, 5.2);
      b.x = THREE.MathUtils.clamp(b.x + side * overlap * (1 - wA), -5.2, 5.2);
      if (a.vx * side > 0) a.vx = 0;
      if (b.vx * side < 0) b.vx = 0;
      return true;
    }
    return false;
  }

  private logic(f: Fighter, o: Fighter, it: Intent, dt: number) {
    f.stateT += dt;
    f.comboT -= dt;
    if (f.comboT <= 0 && f.combo > 0 && o.state !== "hitstun") { f.combo = 0; f.comboDmg = 0; }
    if (f.counterWin > 0) f.counterWin -= dt;
    if (f.blockAnim > 0) f.blockAnim -= dt;
    if (f.defense.lowCheckT > 0) f.defense.lowCheckT = Math.max(0, f.defense.lowCheckT - dt);
    if (f.defense.punchParryT > 0) f.defense.punchParryT = Math.max(0, f.defense.punchParryT - dt);
    if (f.defense.heavyBraceT > 0) f.defense.heavyBraceT = Math.max(0, f.defense.heavyBraceT - dt);
    f.defense.guardBlend = THREE.MathUtils.damp(f.defense.guardBlend, f.state === "guard" ? 1 : 0, 14, dt);
    // Horizontal momentum & real vertical gravity (prevents ANY fighter from floating in the air!)
    f.x += f.vx * dt;
    const airState = f.y > 0.01 || f.state === "jump";
    const drag = f.state === "dash" ? 4.4 : airState ? (f.move?.id === "diveKick" ? 0.65 : 1.15) : 7.2;
    f.vx *= Math.exp(-drag * dt);
    // Smoothly return diagonal dive tilt back to upright once grounded or outside diveKick
    if (f.move?.id !== "diveKick" || f.y <= 0.02) f.divePitch *= Math.exp(-16 * dt);
    if (f.y > 0 || f.vy !== 0) {
      const grav = f.state === "knockdown" || f.state === "dead" ? (f.airSpinActive ? 16.8 : 24.5) : f.move?.id === "diveKick" ? 10.5 : 19.2;
      f.vy -= grav * dt;
      f.y += f.vy * dt;
      if (f.airSpinActive && f.y > 0.04) {
        f.airSpinT += dt;
      }
      if (f.y <= 0) {
        const impactVy = Math.abs(f.vy);
        f.y = 0;
        f.vy = 0;
        f.airSpinActive = false;
        f.airSpinT = 0;
        if (f.state === "knockdown" || f.state === "dead") {
          f.vx *= 0.35;
          if (!f.slammed) {
            f.slammed = true;
            this.emit({ t: "slam", f: f.idx, pos: new THREE.Vector3(f.x, 0.03, 0), dirX: Math.sign(f.vx) || -f.face, heavy: impactVy > 4.0 || f.state === "dead" });
          }
        } else if (impactVy > 2.2) {
          this.emit({ t: "step", f: f.idx, pos: new THREE.Vector3(f.x, 0, 0), foot: "r", speed: 2.1, dirX: Math.sign(f.vx) || f.face });
        }
      }
    } else if (f.airSpinActive) {
      f.airSpinActive = false;
      f.airSpinT = 0;
    }
    // Smooth lateral slip Z offset (flanks laterally during evasive slip, glides cleanly back to centerline!)
    if (f.slipT > 0) {
      f.slipT = Math.max(0, f.slipT - dt);
      const u = 1 - f.slipT / 0.36;
      const arc = Math.sin(u * Math.PI);
      f.z = THREE.MathUtils.damp(f.z, f.slipDir * 0.42 * arc, 16, dt);
      if (f.slipT <= 0) f.slipDir = 0;
    } else if (Math.abs(f.z) > 0.002) {
      f.z = THREE.MathUtils.damp(f.z, 0, 10, dt);
    } else {
      f.z = 0;
    }
    stepLegDamage(f.legs, dt);
    f.legDmg = Math.max(f.legs.left, f.legs.right);
    const legMods = evaluateLegDamageModifiers(f.legs, f.stance.leadFoot);
    const fwdHeld = f.face > 0 ? it.right : it.left;
    const backHeld = f.face > 0 ? it.left : it.right;
    const upEdge = it.up && !f.prevUp;
    f.prevUp = it.up;
    const mods = { down: it.down, fwd: fwdHeld, back: backHeld, up: it.up };
    // Face opponent cleanly when calm & grounded (NEVER flip mid-hitstun or close-range deadzone -> eliminates ugly spinning!)
    if ((f.state === "idle" || f.state === "walk" || f.state === "guard" || f.state === "dash") && f.y <= 0.02 && Math.abs(o.x - f.x) > 0.24) {
      f.face = o.x >= f.x ? 1 : -1;
    }
    // buffer
    if (it.pressed.length) f.buf = { btn: it.pressed[it.pressed.length - 1], mods, t: 0.30 };
    if (f.buf) {
      f.buf.t -= dt;
      if (f.buf.t <= 0) f.buf = null;
    }
    const free = f.state === "idle" || f.state === "walk" || f.state === "guard" || f.state === "dash";
    const act = this.phase === "fight";
    switch (f.state) {
      case "idle":
      case "walk":
      case "guard":
      case "dash": {
        if (!act) {
          f.lastWalkSpeed = 0;
          f.ch.play(f.def.idleAnim, { loop: true, fade: 0.2, rate: f.def.idleRate });
          break;
        }
        // Manual Stance Switch ([Q] key or HUD toggle): rear foot steps forward, front foot drops back, back turns cleanly to spectators!
        if (it.stanceSwitch && f.y <= 0.02) {
          toggleStance(f.stance);
          f.ch.cloth.pulse(f.face * 0.12, 0.04, f.stance.switchDir * 0.16);
          this.emit({ t: "step", f: f.idx, pos: new THREE.Vector3(f.x, 0, f.z), foot: f.stance.leadFoot === "right" ? "r" : "l", speed: 1.8, dirX: f.face });
        }
        if (it.ctx && (f.awakening.active || f.gauge >= 100) && f.state !== "dash") {
          // Using finisher consumes remaining awakening energy for a brutal jumping 540 finish
          f.awakening = createAwakeningState();
          f.gauge = 0;
          this.beginMove(f, MOVE_BY_ID.get("finisher")!, 0.1, { skipAdapt: true });
          break;
        }
        if (it.counter && f.counterWin > 0) {
          f.counterWin = 0;
          this.beginMove(f, MOVE_BY_ID.get("counter")!, 0.06, { skipAdapt: true });
          f.isCounter = true;
          break;
        }
        if (f.buf && free && (f.state !== "dash" || f.stateT > 0.07)) {
          // Pressing W + Forward + Kick simultaneously launches straight into the Diagonal Dive-Kick (Voadora Diagonal)!
          const isKickBtn = f.buf.btn === "lk" || f.buf.btn === "mk" || f.buf.btn === "hk";
          const m = f.buf.mods.up && f.buf.mods.fwd && isKickBtn
            ? MOVE_BY_ID.get("diveKick")!
            : pickMove(f.buf.btn, f.buf.mods);
          const flowChain = f.stance.flowWindowT > 0.08 && (f.combo >= 1 || o.state === "hitstun");
          this.beginMove(f, m, flowChain ? 0.065 : 0.08, { isChaining: flowChain });
          f.isCounter = false;
          break;
        }
        if (it.guard) {
          f.lastWalkSpeed = 0;
          if (f.state !== "guard") {
            f.state = "guard";
            f.stateT = 0;
          }
          const incoming: IncomingAttackSummary | null =
            o.state === "attack" && o.move
              ? { kind: o.move.kind, leg: o.move.leg, band: o.tm?.band, limb: o.tm?.limb, power: o.move.power }
              : null;
          const dist = Math.abs(o.x - f.x);
          const defMode = classifyDefenseMode(true, incoming, dist, f.defense);
          f.defense.mode = defMode;

          if (defMode === "low_check") {
            // ONLY lift knee / shin check (Sune-uke) when defending a LOW KICK!
            if (f.defense.lowCheckT > 0) {
              f.ch.play("AmineSAADI_KICK_BLOCK", { fade: 0.05, rate: 1.6 });
            } else if (f.ch.curName !== "AmineSAADI_KICK_BLOCK_START" && f.ch.curName !== "AmineSAADI_KICK_BLOCK_LOOP") {
              f.ch.play("AmineSAADI_KICK_BLOCK_START", { fade: 0.06, rate: 1.5 });
            } else if (f.stateT > 0.18) {
              f.ch.play("AmineSAADI_KICK_BLOCK_LOOP", { loop: true, fade: 0.08 });
            }
          } else {
            // Grounded standing guard / punch shoulder-roll deflection / mid-high kick brace -> BOTH FEET PLANTED!
            if (defMode === "punch_parry" && incoming && f.defense.punchParryT <= 0.02) {
              f.defense.punchParrySide = pickParrySideForLimb(incoming.limb, f.defense.punchParrySide);
            }
            f.ch.play(f.def.idleAnim, { loop: true, fade: 0.1, rate: f.def.idleRate });
          }
          break;
        }
        if (f.state === "guard") {
          f.state = "idle";
          f.defense.mode = "standing";
          f.ch.play(f.def.idleAnim, { loop: true, fade: 0.16, rate: f.def.idleRate });
        }
        if (it.dash && f.state !== "dash") {
          f.state = "dash";
          f.stateT = 0;
          f.lastWalkSpeed = 0;
          f.dashDustT = 0.045;
          const dir: 1 | -1 = backHeld ? -f.face as (1 | -1) : f.face;
          f.dashDir = dir;
          const isFwdDash = dir === f.face;
          const distOpp = Math.abs(o.x - f.x);
          // Close-range forward/down dash triggers a lateral flank slip dodge (changes camera angle & exposes back of opponent's thigh!)
          if (isFwdDash && (distOpp < 1.65 || it.down)) {
            f.slipT = 0.36;
            f.slipDir = it.down ? 1 : -1;
            f.vx = dir * 6.8 * legMods.dashSpeedMult;
            f.ch.play("MOVE_FORWARD", { fade: 0.04, rate: 2.2 * legMods.dashSpeedMult, restart: true });
          } else {
            // Explosive forward/backward evasive dash (scaled down naturally if leg is damaged!)
            f.vx = dir * (isFwdDash ? 10.4 : 8.2) * legMods.dashSpeedMult;
            if (isFwdDash) {
              f.ch.play("Shield_Dash", { fade: 0.04, rate: 2.25 * legMods.dashSpeedMult, start: 0.04, restart: true });
            } else {
              f.ch.play("MOVE_BACK", { loop: true, fade: 0.05, rate: 2.8 * legMods.dashSpeedMult });
            }
          }
          f.ch.cloth.pulse(-dir * 0.24, 0.05, f.slipDir * 0.18 || 0.04);
          this.emit({ t: "dash", f: f.idx, pos: new THREE.Vector3(f.x, 0.03, f.z), dirX: dir, burst: true });
          this.emit({ t: "state", f: f.idx, state: f.slipT > 0 ? "dash:slip" : isFwdDash ? "dash:fwd" : "dash:back" });
          break;
        }
        if (f.state === "dash") {
          f.dashDustT -= dt;
          if (f.dashDustT <= 0 && Math.abs(f.vx) > 2.4) {
            f.dashDustT = 0.045;
            this.emit({ t: "dash", f: f.idx, pos: new THREE.Vector3(f.x, 0.03, 0), dirX: f.dashDir, burst: false });
          }
          if (f.stateT > 0.27) {
            f.state = "idle";
            f.ch.play(f.def.idleAnim, { loop: true, fade: 0.14, rate: f.def.idleRate });
          }
          break;
        }
        // W = Real physical jump (neutral, forward W+D, or back W+A)! Can perform aerial strikes mid-jump!
        if (upEdge && f.y <= 0.01) {
          f.state = "jump";
          f.stateT = 0;
          f.lastWalkSpeed = 0;
          f.airAttacked = false;
          f.y = 0.02;
          f.vy = 6.7 * (0.86 + 0.14 * legMods.dashSpeedMult);
          const jumpDir = (it.right ? 1 : 0) - (it.left ? 1 : 0);
          f.vx = jumpDir * 3.1 * legMods.walkSpeedMult;
          f.ch.play("NinjaJump_Start", { fade: 0.06, rate: 2.3, restart: true });
          f.ch.cloth.pulse(-jumpDir * 0.14, -0.18, 0.04);
          this.emit({ t: "step", f: f.idx, pos: new THREE.Vector3(f.x, 0, 0), foot: "l", speed: 1.9, dirX: jumpDir || f.face });
          this.emit({ t: "state", f: f.idx, state: "jump" });
          break;
        }
        const baseSpd = fwdHeld ? 1.24 : backHeld ? 0.96 : 0;
        const spd = baseSpd * legMods.walkSpeedMult * (0.88 + 0.12 * f.stance.balance);
        if (spd > 0) {
          f.state = "walk";
          f.lastWalkSpeed = spd;
          f.x += f.face * (fwdHeld ? 1 : -1) * spd * dt;
          // Natural grounded athletic walk cadence (no frantic choppy shuffle or foot slide!)
          const walkRate = (fwdHeld ? 1.26 : 1.12) * (spd / Math.max(0.1, baseSpd));
          f.ch.play(fwdHeld ? "MOVE_FORWARD" : "MOVE_BACK", { loop: true, fade: 0.18, rate: walkRate });
        } else {
          f.lastWalkSpeed = 0;
          f.state = "idle";
          f.ch.play(f.def.idleAnim, { loop: true, fade: 0.2, rate: f.def.idleRate });
        }
        break;
      }
      case "jump": {
        // Mid-air attack during W jump! Forward jump + Kick -> Diagonal Downward Head Dive-Kick (Voadora Diagonal)!
        if (f.buf && !f.airAttacked) {
          f.airAttacked = true;
          const movingFwd = fwdHeld || f.vx * f.face > 0.55;
          const am = pickAirMove(f.buf.btn, movingFwd, backHeld);
          this.beginMove(f, am, 0.05);
          f.isCounter = false;
          if (am.id !== "diveKick" && f.vx * f.face < 1.2 && !backHeld) f.vx += f.face * 1.65;
          break;
        }
        // Even without pressing kick: pressing forward (D) in mid-air lets you steer slightly into range for a voadora!
        if (fwdHeld && f.vx * f.face < 3.4) f.vx += f.face * 6.5 * dt;
        if (f.stateT > 0.16 && f.y > 0.25 && f.ch.curName === "NinjaJump_Start") {
          f.ch.play("NinjaJump_Idle_Loop", { loop: true, fade: 0.12, rate: 1.25 });
        }
        if (f.y <= 0.001 && f.vy <= 0 && f.stateT > 0.08) {
          f.y = 0;
          f.vy = 0;
          f.vx *= 0.25;
          f.state = "idle";
          f.ch.play(f.def.idleAnim, { loop: true, fade: 0.12, rate: f.def.idleRate });
        }
        break;
      }
      case "attack": {
        const a = f.ch.cur;
        const m = f.move, tm = f.tm;
        if (!a || !m || !tm) {
          f.state = "idle";
          f.move = null;
          f.tm = null;
          f.ch.play(f.def.idleAnim, { loop: true, fade: 0.14, rate: f.def.idleRate });
          break;
        }
        const clip = a.getClip();
        const ud = (clip as any).userData as { rootZ?: Float32Array | null; peakFrame?: number; isJumpClip?: boolean } | undefined;
        const fr = a.time * tm.fps;
        // Special handling for Diagonal Dive-Kick (Voadora Diagonal): hold extended flying kick pose until impact or landing!
        if (m.id === "diveKick") {
          if (f.y > 0.03 && !f.hitDone && fr >= 26) {
            a.time = 26 / 30;
            a.timeScale = 0;
          } else {
            a.timeScale = f.hitDone ? 2.1 : m.rate * 1.45;
          }
          if (f.y <= 0.01 && f.stateT > 0.08) {
            f.y = 0;
            f.vy = 0;
            f.vx *= 0.28;
            f.divePitch = 0;
            f.state = "idle";
            f.move = null;
            f.isCounter = false;
            this.emit({ t: "dash", f: f.idx, pos: new THREE.Vector3(f.x, 0.03, 0), dirX: f.face, burst: false });
            f.ch.play(f.def.idleAnim, { loop: true, fade: 0.12, rate: f.def.idleRate });
          }
          break;
        }
        // 3-phase speed & lift curve for live aerial 540 spinning kick: slow on ground -> fast in air -> slow-mo approaching skull!
        const attSide = tm.limb.endsWith("_l") ? "left" : "right";
        const legSpeedScale = m.kind === "kick" || m.kind === "knee" ? legMods.kickRateMult[attSide] : 1;
        if (m.id === "k540" || m.id === "finisher") {
          const u540 = THREE.MathUtils.clamp(fr / 68, 0, 1);
          const pacing = computeAerialSpinKickPacing(u540, 39 / 68);
          const phaseScale =
            pacing.phase === "ground_load"
              ? 0.42
              : pacing.phase === "air_spin"
                ? 1.68
                : pacing.phase === "pre_impact_slow"
                  ? 0.34
                  : pacing.phase === "impact_slow"
                    ? 0.28
                    : 0.94;
          a.timeScale = m.rate * phaseScale * legSpeedScale;
          f.y = pacing.airHeight;
          // Homing horizontal approach during takeoff/spin so the jumping spinning kick connects squarely on the opponent's head!
          const oppDist = Math.abs(o.x - f.x);
          if (!f.hitDone && (o.x - f.x) * f.face > 0) {
            const approach = computeJumpSpinApproach(m.id, fr, oppDist, dt);
            if (approach > 0) {
              f.x = THREE.MathUtils.clamp(f.x + f.face * approach, -5.2, 5.2);
            }
          }
          // Trigger pre-impact slow-motion right as the spinning foot sweeps toward the opponent's head!
          if (
            pacing.phase === "pre_impact_slow" &&
            !f.hitDone &&
            oppDist < 1.95 &&
            this.slowT <= 0.04 &&
            !this.headless &&
            this.settings.slowmo > 0.05
          ) {
            this.slowDur = 0.46 * Math.max(0.55, this.settings.slowmo);
            this.slowT = this.slowDur;
            this.slowMin = 0.22;
          }
        } else if (m.id === "axe") {
          // Uchi Kakato Otoshi: starts SLOW while lifting leg in a high circular arc, then SNAPS straight down at blazing speed!
          if (fr < 18) {
            a.timeScale = m.rate * 0.58 * legSpeedScale;
          } else if (fr <= 31) {
            a.timeScale = m.rate * 2.48 * legSpeedScale;
          } else {
            a.timeScale = m.rate * 1.10 * legSpeedScale;
          }
        } else if (m.id === "round") {
          // Jodan Mawashi-geri: crisp chamber then whip-fast lateral head kick!
          const inWhip = fr >= 19 && fr <= 34;
          a.timeScale = m.rate * (inWhip ? 1.58 : 0.92) * legSpeedScale;
        } else if (m.kind === "kick" || m.spin) {
          const inWhip = fr >= tm.aStart - 4 && fr <= tm.aEnd + 2;
          const whipBoost = inWhip ? (m.spin ? 1.52 : 1.38) : (fr < tm.aStart - 4 ? 1.06 : 1.04);
          a.timeScale = m.rate * whipBoost * legSpeedScale;
        } else {
          a.timeScale = m.rate * legSpeedScale;
        }
        // Apply extracted monotonic forward root-motion directly to f.x (stays forward at landing — NEVER walks back to start!)
        if (ud?.rootZ && ud.rootZ.length > 1) {
          const fi = THREE.MathUtils.clamp(Math.floor(fr), 0, ud.rootZ.length - 1);
          const fNext = Math.min(ud.rootZ.length - 1, fi + 1);
          const frac = THREE.MathUtils.clamp(fr - fi, 0, 1);
          const curZ = THREE.MathUtils.lerp(ud.rootZ[fi], ud.rootZ[fNext], frac);
          const deltaZ = curZ - f.lastRootZ;
          if (deltaZ > 0) {
            f.x = THREE.MathUtils.clamp(f.x + f.face * deltaZ, -5.2, 5.2);
            f.lastRootZ = curZ;
          }
        }
        if (!f.swung && fr >= tm.aStart - 3) {
          f.swung = true;
          this.emit({ t: "swing", f: f.idx, move: m });
        }
        // Walk-and-strike freedom! Player can step forward/back continuously while punching/elbows/kicking instead of freezing in place!
        const moveInput = (it.right ? 1 : 0) - (it.left ? 1 : 0);
        if (moveInput !== 0 && !m.jump && f.y <= 0.02) {
          const walkAtkSpd = (m.kind === "punch" || m.kind === "elbow" ? 1.04 : 0.62) * legMods.walkSpeedMult;
          const nextX = f.x + moveInput * walkAtkSpd * dt;
          const towardOpp = moveInput * f.face > 0;
          if (!towardOpp || Math.abs(o.x - nextX) >= 0.48) {
            f.x = nextX;
          }
        } else if (f.stepInLeft > 0 && fr < tm.aStart + 4 && !f.hitDone && f.y <= 0.02) {
          const gap = Math.max(0, Math.abs(o.x - f.x) - 0.48);
          const stepRate = (f.combo >= 1 || o.state === "hitstun" ? 4.6 : 3.2) * legMods.walkSpeedMult;
          const step = Math.min(f.stepInLeft, gap, stepRate * dt);
          f.x += f.face * step;
          f.stepInLeft -= step;
        }
        // For jumping attacks, end right after landing peakFrame so the mocap walk-backwards tail NEVER plays!
        const endFrame = m.jump && ud?.peakFrame
          ? Math.min(tm.frames - 1, Math.max(tm.aEnd + 5, ud.peakFrame + 5))
          : (m.jump ? tm.frames * 0.72 : tm.aEnd + (tm.frames - 1 - tm.aEnd) * 0.62);
        // Hit-confirmed dash-chase cancel (Tekken/SF6 combo extender!)
        if (f.connected && !f.blocked && fr >= tm.aEnd && it.dash && m.btn !== "ctx") {
          if (this.control[f.idx] === "human") {
            applyPostMoveStance(f.stance, m.id, tm.limb, { spin: m.spin, whiffed: false, power: m.power });
          }
          f.y = 0;
          f.state = "dash";
          f.stateT = 0;
          f.dashDustT = 0.045;
          f.dashDir = f.face;
          f.move = null;
          f.vx = f.face * 10.4 * legMods.dashSpeedMult;
          f.ch.play("Shield_Dash", { fade: 0.04, rate: 2.25 * legMods.dashSpeedMult, start: 0.04, restart: true });
          this.emit({ t: "dash", f: f.idx, pos: new THREE.Vector3(f.x, 0.03, 0), dirX: f.face, burst: true });
          break;
        }
        // Continuous fluid hit-confirmed combo chaining: connects naturally from current stance & body orientation!
        if (f.connected && !f.blocked && fr >= Math.max(tm.contact, tm.aEnd - 2) && f.buf && m.btn !== "ctx") {
          const hasDirMod = f.buf.mods.up || f.buf.mods.down || f.buf.mods.back || f.buf.mods.fwd;
          const dirMove = hasDirMod ? pickMove(f.buf.btn, f.buf.mods) : null;
          const nx = (dirMove && dirMove.id !== m.id) ? dirMove.id : CHAINS[m.id]?.[f.buf.btn];
          if (nx) {
            const nm = MOVE_BY_ID.get(nx)!;
            // Preserve the physical stance resulting from strike 1 BEFORE launching strike 2 (human players only so AI never spins awkwardly!)
            if (this.control[f.idx] === "human") {
              applyPostMoveStance(f.stance, m.id, tm.limb, { spin: m.spin, whiffed: false, power: m.power });
            }
            f.y = 0;
            this.beginMove(f, nm, 0.065, { isChaining: true });
            f.isCounter = false;
            break;
          }
        }
        if (fr >= endFrame || a.time >= a.getClip().duration - 0.02) {
          if (!f.hitDone) {
            f.stats.whiffs++;
            if (m.id === "backKick") f.ribStreak = 0;
            this.emit({ t: "whiff", f: f.idx });
          }
          // ADAPTIVE POST-ATTACK STANCE for human players; keep AI/dummy cleanly squared up (zero awkward spinning!)
          if (this.control[f.idx] === "human") {
            applyPostMoveStance(f.stance, m.id, tm.limb, {
              spin: m.spin,
              whiffed: !f.connected,
              power: m.power,
            });
          }
          f.y = 0;
          f.state = "idle";
          f.move = null;
          f.isCounter = false;
          f.ch.play(f.def.idleAnim, { loop: true, fade: 0.16, rate: f.def.idleRate });
        }
        break;
      }
      case "hitstun":
        f.stun -= dt;
        if (!act) f.stun = 0;
        // Visually step/stagger backward when driven back by punches or torso kicks (keep planted stance during leg buckle so knee fold reads clearly!)
        if (f.stun > 0 && f.reaction.legBuckle < 0.22 && f.vx * -f.face > 1.35) {
          f.ch.play("MOVE_BACK", { loop: true, fade: 0.06, rate: 1.65 });
        } else if (f.stun > 0 && f.ch.curName === "MOVE_BACK" && f.vx * -f.face <= 1.0) {
          f.ch.play(f.def.idleAnim, { loop: true, fade: 0.1, rate: f.def.idleRate });
        }
        if (f.stun <= 0) {
          f.state = "idle";
          f.ch.cloth.setExpression("focus");
          f.ch.play(f.def.idleAnim, { loop: true, fade: 0.15, rate: f.def.idleRate });
        }
        break;
      case "knockdown":
        f.kdT += dt;
        // Reliable ground slam trigger once body drops onto concrete (never floating!)
        if (!f.slammed && f.y <= 0.03 && ((f.kdT > 0.16 && (f.ch.P["pelvis"]?.y ?? 1) < 0.54) || f.kdT > 0.34)) {
          f.slammed = true;
          this.emit({ t: "slam", f: f.idx, pos: new THREE.Vector3(f.x, 0.03, 0), dirX: Math.sign(f.vx) || -f.face, heavy: false });
        }
        if (f.kdT > 1.25 && f.y <= 0.01) {
          f.state = "getup";
          f.stateT = 0;
          f.ch.play("LayToIdle", { fade: 0.1, rate: 1.2, restart: true });
          this.emit({ t: "state", f: f.idx, state: "getup" });
        }
        break;
      case "getup":
        if (f.stateT > 1.53 / 1.2 - 0.05) {
          f.state = "idle";
          f.ch.play(f.def.idleAnim, { loop: true, fade: 0.2, rate: f.def.idleRate });
        }
        break;
      case "dead":
        f.kdT += dt;
        if (!f.slammed && f.y <= 0.03 && ((f.kdT > 0.16 && (f.ch.P["pelvis"]?.y ?? 1) < 0.54) || f.kdT > 0.34)) {
          f.slammed = true;
          this.emit({ t: "slam", f: f.idx, pos: new THREE.Vector3(f.x, 0.03, 0), dirX: Math.sign(f.vx) || -f.face, heavy: true });
        }
        break;
    }
  }

  private limbPoints(f: Fighter, tm: Timing): THREE.Vector3[] {
    const s = tm.limb.endsWith("_l") ? "l" : "r";
    const P = f.ch.P;
    if (tm.kind === "fist") return [P["hand_" + s], tmpA.copy(P["hand_" + s]).lerp(P["lowerarm_" + s], 0.4).clone()];
    if (tm.kind === "elbow") return [P["lowerarm_" + s], tmpA.copy(P["lowerarm_" + s]).lerp(P["hand_" + s], 0.55).clone(), tmpB.copy(P["lowerarm_" + s]).lerp(P["upperarm_" + s], 0.25).clone()];
    if (tm.kind === "knee") return [P["calf_" + s], tmpA.copy(P["calf_" + s]).lerp(P["thigh_" + s], 0.3).clone()];
    const pts = [P["ball_" + s], P["foot_" + s], tmpA.copy(P["foot_" + s]).lerp(P["calf_" + s], 0.5).clone()];
    if (f.move?.jump) pts.push(P["calf_" + s]);
    return pts;
  }
  private rememberLimb(f: Fighter) {
    if (f.state !== "attack" || !f.tm) return f.prev = [];
    f.prev = this.limbPoints(f, f.tm).map((p) => p.clone());
  }

  private trailAndSteps(f: Fighter, dt: number) {
    if (f.state === "attack" && f.tm && f.move && f.ch.cur && f.prev.length) {
      const fr = f.ch.cur.time * 30;
      if (fr >= f.tm.aStart - 9 && fr <= f.tm.aEnd + 5) {
        const pts = this.limbPoints(f, f.tm);
        const v = pts[0].clone().sub(f.prev[0]).divideScalar(Math.max(dt, 1e-4));
        const speed = v.length();
        if (speed > 2.0) {
          this.emit({
            t: "trail",
            f: f.idx,
            pos: pts[0].clone(),
            prev: f.prev[0].clone(),
            vel: v,
            speed,
            kind: f.tm.kind,
            power: f.move.power,
            spin: !!f.move.spin,
            combo: f.combo,
            ground: new THREE.Vector3(pts[0].x, 0, pts[0].z),
          });
        }
      }
    }
    const P = f.ch.P;
    ["l", "r"].forEach((s, i) => {
      const y = P["foot_" + s].y;
      const moving = f.state === "walk" || f.state === "dash" || f.state === "getup" || f.state === "attack";
      if (this.lastFootY(f, i) > 0.12 && y <= 0.12 && moving) {
        this.emit({ t: "step", f: f.idx, pos: P["foot_" + s].clone().setY(0), foot: s, speed: f.state === "dash" ? 2.4 : f.state === "attack" ? 1.8 : 1, dirX: Math.sign(f.vx) || f.face });
      }
      f.lastFootY[i] = y;
    });
  }
  private lastFootY(f: Fighter, i: number) {
    return f.lastFootY[i];
  }

  /** Tight anatomical bone-linked hurtboxes matched to true 3D body surface (eliminates mid-air ghost hits!) */
  private hurt(def: Fighter): { region: Region; bone: string; a: THREE.Vector3; b: THREE.Vector3; r: number }[] {
    const P = def.ch.P;
    const headTop = tmpB.copy(P["head"]).add(new THREE.Vector3(0, 0.14, 0)).clone();
    return [
      { region: "head",  bone: "head",       a: P["head"],       b: headTop,        r: 0.13 },
      { region: "torso", bone: "spine_03",   a: P["spine_02"],   b: P["neck_01"],   r: 0.155 },
      { region: "torso", bone: "spine_02",   a: P["pelvis"],     b: P["spine_02"],  r: 0.16 },
      { region: "armL",  bone: "upperarm_l", a: P["upperarm_l"], b: P["lowerarm_l"],r: 0.070 },
      { region: "armL",  bone: "lowerarm_l", a: P["lowerarm_l"], b: P["hand_l"],    r: 0.062 },
      { region: "armR",  bone: "upperarm_r", a: P["upperarm_r"], b: P["lowerarm_r"],r: 0.070 },
      { region: "armR",  bone: "lowerarm_r", a: P["lowerarm_r"], b: P["hand_r"],    r: 0.062 },
      { region: "legs",  bone: "thigh_l",    a: P["thigh_l"],    b: P["calf_l"],    r: 0.105 },
      { region: "legs",  bone: "calf_l",     a: P["calf_l"],     b: P["foot_l"],    r: 0.082 },
      { region: "legs",  bone: "thigh_r",    a: P["thigh_r"],    b: P["calf_r"],    r: 0.105 },
      { region: "legs",  bone: "calf_r",     a: P["calf_r"],     b: P["foot_r"],    r: 0.082 },
    ];
  }

  private detect(att: Fighter, def: Fighter) {
    if (att.state !== "attack" || att.hitDone || !att.tm || !att.move || !att.ch.cur) return;
    if (def.state === "knockdown" || def.state === "getup" || def.state === "dead") return;
    const isDive = att.move.id === "diveKick";
    const isJumpSpin = isJumpSpinHeadKick(att.move.id);
    const fr = att.ch.cur.time * 30;
    const minFr = isJumpSpin ? Math.min(att.tm.aStart, 33) : att.tm.aStart;
    const maxFr = isJumpSpin ? Math.max(att.tm.aEnd, 46) : att.tm.aEnd;
    if (!isDive && (fr < minFr || fr > maxFr)) return;
    if (isDive && att.y <= 0.02) return;
    if ((def.x - att.x) * att.face < -0.15) return;
    // Evasive forward dash ducks cleanly under high/head attacks!
    const evadingHigh = def.state === "dash" && def.dashDir === def.face && def.stateT < 0.18;
    const pts = this.limbPoints(att, att.tm);
    const limbR = isDive
      ? 0.145
      : isJumpSpin
        ? 0.155
        : att.tm.kind === "fist"
          ? 0.068
          : att.tm.kind === "elbow" || att.tm.kind === "knee"
            ? 0.090
            : (att.move.jump ? 0.105 : 0.088);
    let best: { region: Region; bone: string; margin: number; pen: number; p: THREE.Vector3 } | null = null;
    const hitP = new THREE.Vector3();
    for (const hb of this.hurt(def)) {
      if (evadingHigh && (hb.region === "head" || att.tm.band === "high")) continue;
      for (let i = 0; i < pts.length; i++) {
        const pCur = pts[i];
        const pPrev = att.prev[i] ?? pCur;
        const d = distSegSeg(pPrev, pCur, hb.a, hb.b, hb.r, hitP);
        // When defender is NOT blocking, prioritize core/head/leg hits over grazing idle guard forearms
        const bias = (hb.region === "armL" || hb.region === "armR") && def.state !== "guard" ? 0.072 : 0;
        const rawPen = hb.r + limbR - d;
        const margin = -rawPen + bias;
        // Clamp head region cleanly above neck height so collarbone/shoulder grazes map to torso
        if (hb.region === "head" && !isDive && !isJumpSpin && hitP.y < 1.24) continue;
        if (margin <= 0 && (!best || margin < best.margin)) {
          best = { region: hb.region, bone: hb.bone, margin, pen: Math.max(0, rawPen), p: hitP.clone() };
        }
      }
    }

    // Jumping spinning kick (Chute Giratório Pulado 540 / Finisher): guarantees flush HEAD impact when undefended!
    if (isJumpSpin && !evadingHigh) {
      const defHead = def.ch.P["head"] ?? new THREE.Vector3(def.x, 1.56, def.z);
      let footToHeadDist = Infinity;
      for (const p of pts) {
        const dH = p.distanceTo(defHead);
        if (dH < footToHeadDist) footToHeadDist = dH;
      }
      const rawRegion = best ? (best.region === "head" ? "head" : best.region === "legs" ? "leg" : "torso") : null;
      const snap = computeJumpSpinHeadSnap({
        moveId: att.move.id,
        frame: fr,
        isGuarding: def.state === "guard",
        horizontalDist: Math.abs(def.x - att.x),
        footToHeadDist,
        rawHitRegion: rawRegion,
      });
      if (snap.shouldConnect) {
        const headHitP = defHead.clone();
        headHitP.x -= att.face * 0.105;
        headHitP.y += 0.04;
        this.resolve(att, def, "head", "head", headHitP, Math.max(best?.pen ?? 0.025, 0.025));
        return;
      }
    }

    if (best) {
      // Diagonal dive-kick (Voadora Diagonal), Uchi Kakato (crown drop), and Jodan Mawashi (lateral head) snap cleanly to the head!
      if (att.move.id === "axe" && def.state !== "guard") {
        // Uchi Kakato Otoshi slams straight down onto the TOP (crown) of the opponent's head!
        const crownP = (def.ch.P["head"] ?? best.p).clone();
        crownP.y += 0.12;
        this.resolve(att, def, "head", "head", crownP, Math.max(best.pen, 0.03));
      } else if (att.move.id === "round" && def.state !== "guard" && best.region !== "legs") {
        // Jodan Mawashi-geri whips cleanly across the side of the opponent's head/temple!
        const sideHeadP = (def.ch.P["head"] ?? best.p).clone();
        sideHeadP.x -= att.face * 0.09;
        sideHeadP.y += 0.03;
        this.resolve(att, def, "head", "head", sideHeadP, Math.max(best.pen, 0.025));
      } else if (isDive && def.state !== "guard" && (best.region === "head" || best.region === "torso" || best.region === "armL" || best.region === "armR")) {
        const headP = def.ch.P["head"]?.clone() ?? best.p;
        this.resolve(att, def, "head", "head", headP, best.pen);
      } else if (att.move.id === "spinLowKnee") {
        // Spinning Knee-Line Kick (A+J): snaps cleanly to the opponent's front knee/leg line!
        const kneeP = (def.ch.P["calf_l"] ?? def.ch.P["calf_r"] ?? best.p).clone();
        kneeP.y = THREE.MathUtils.clamp(kneeP.y + 0.04, 0.36, 0.56);
        this.resolve(att, def, "legs", "calf_l", kneeP, best.pen);
      } else if (att.move.id === "backKick" && def.state !== "guard" && best.region !== "legs") {
        // Jumping spinning back-kick (Tobi Ushiro-geri) drives straight into the opponent's ribs/torso!
        const chestP = def.ch.P["spine_03"]?.clone() ?? best.p;
        if (chestP) chestP.x -= att.face * 0.14;
        this.resolve(att, def, "torso", "spine_03", chestP, best.pen);
      } else {
        this.resolve(att, def, best.region, best.bone, best.p, best.pen);
      }
    }
  }

  /** Strict physical outer-surface barrier so punches & kicks impact the 3D surface and NEVER penetrate inside the opponent! */
  private preventLimbPenetration(att: Fighter, def: Fighter): boolean {
    if (att.state !== "attack" || !att.tm || !att.move || !att.ch.cur) return false;
    if (def.state === "knockdown" || def.state === "dead") return false;
    const fr = att.ch.cur.time * 30;
    if (fr < att.tm.aStart - 3 || fr > att.tm.aEnd + 10) return false;
    if ((def.x - att.x) * att.face < 0) return false;
    const pts = this.limbPoints(att, att.tm);
    const tipExt = att.tm.kind === "fist" ? 0.068 : att.tm.kind === "foot" ? 0.048 : 0.040;
    const limbR = att.tm.kind === "fist" ? 0.060 : att.tm.kind === "elbow" || att.tm.kind === "knee" ? 0.076 : 0.080;
    let maxPen = 0;
    const hbs = this.hurt(def);
    for (const hb of hbs) {
      if (hb.region === "armL" || hb.region === "armR") continue;
      // Tight skin/gi contact thickness (+0.012m) so strikes collide solidly close without invisible air gaps!
      const surfR = hb.r + 0.012;
      for (const p of pts) {
        const d = distSeg(p, hb.a, hb.b);
        const pen = surfR + limbR - d;
        if (pen > maxPen) maxPen = pen;
        // Also test the forward knuckle/toe tip ahead of the joint center
        const tipP = tmpA.set(p.x + att.face * tipExt, p.y, p.z);
        const dTip = distSeg(tipP, hb.a, hb.b);
        const penTip = surfR + 0.014 - dTip;
        if (penTip > maxPen) maxPen = penTip;
      }
    }
    // Never let any striking extremity cross past the opponent's center torso plane (allows tight flush contact without clipping out the back!)
    const defTorsoX = ((def.ch.P["pelvis"]?.x ?? def.x) + (def.ch.P["spine_02"]?.x ?? def.x)) * 0.5;
    const outerTorsoPlaneX = defTorsoX - att.face * 0.11;
    let maxOver = 0;
    for (const p of pts) {
      if (p.y >= 0.12 && p.y <= 1.85 && Math.abs(p.z) < 0.55) {
        const over = (p.x + att.face * tipExt - outerTorsoPlaneX) * att.face;
        if (over > maxOver) maxOver = over;
      }
    }
    const pushAmt = Math.max(maxPen > 0.010 ? Math.min(0.36, maxPen) : 0, maxOver > 0.010 ? Math.min(0.38, maxOver) : 0);
    if (pushAmt > 0.010) {
      const sign = def.x >= att.x ? 1 : -1;
      // Push defender visibly back on surface impact while keeping attacker strictly outside the defender's body!
      const attShare = maxOver > maxPen ? 0.45 : 0.34;
      def.x = THREE.MathUtils.clamp(def.x + sign * pushAmt * (1 - attShare), -5.2, 5.2);
      att.x = THREE.MathUtils.clamp(att.x - sign * pushAmt * attShare, -5.2, 5.2);
      return true;
    }
    return false;
  }

  private resolve(att: Fighter, def: Fighter, region: Region, bone: string, point: THREE.Vector3, pen = 0) {
    const m = att.move!;
    att.hitDone = true;
    att.connected = true;
    // Snap impact point tightly onto the outer 3D body surface facing the attacker
    const targetBoneP = def.ch.P[bone];
    if (targetBoneP) {
      const outerR = region === "head" ? 0.105 : region === "legs" ? 0.105 : 0.155;
      const surfaceX = targetBoneP.x - att.face * outerR;
      if ((point.x - surfaceX) * att.face > 0) {
        point.x = surfaceX;
      }
    }
    const dirH = new THREE.Vector3(def.x - att.x, 0, 0).normalize();
    const limbV = att.prev[0] ? point.clone().sub(att.prev[0]) : dirH.clone();
    const dir = limbV.lengthSq() > 1e-6 ? limbV.normalize().lerp(dirH, 0.5).normalize() : dirH;
    const guarding = def.state === "guard";
    const counterHit = def.state === "attack" && def.tm && def.ch.cur && def.ch.cur.time * 30 < def.tm.aStart;
    const mult = COMBO_MULT[Math.min(att.combo + 1, COMBO_MULT.length - 1)];
    let dmg = m.dmg * COMBO_SCALE[Math.min(att.combo, COMBO_SCALE.length - 1)];
    // Kicks thrown from an injured leg lose striking power progressively
    if (m.kind === "kick" || m.kind === "knee") {
      const attLegSide = att.tm?.limb.endsWith("_l") ? "left" : "right";
      const attLegMods = evaluateLegDamageModifiers(att.legs, att.stance.leadFoot);
      dmg *= attLegMods.kickPowerMult[attLegSide];
    }
    if (att.isCounter) dmg *= 1.45;
    if (counterHit) dmg *= 1.2;
    // Awakened fighters hit significantly harder!
    dmg *= getAwakeningDamageMult(att.awakening);
    dmg *= region === "head" ? 1.25 : region === "legs" ? 0.85 : region === "armL" || region === "armR" ? 0.9 : 1;
    const frame = att.ch.cur!.time * 30;
    if (guarding) {
      dmg *= 0.12;
      def.hp = Math.max(1, def.hp - dmg);
      att.blocked = true;
      att.combo = 0;
      att.comboMult = 1;
      att.ribStreak = 0;
      att.stats.blocks++;
      def.counterWin = 0.72;
      def.vx += dirH.x * m.push * 4.2;
      // On blocked diagonal dive-kick, rebound cleanly upward & back so attacker lands safely in front of guard!
      if (m.id === "diveKick") {
        att.vx = -att.face * 3.4;
        att.vy = Math.max(att.vy, 2.7);
      }
      const isLowBlock = isLowKickAttack({ kind: m.kind, leg: m.leg, band: att.tm?.band }) || (m.kind === "kick" && region === "legs");
      const isPunchBlock = m.kind === "punch" || m.kind === "elbow";
      def.defense.guardBlend = 1;
      if (isLowBlock) {
        // Low kick -> raise knee / shin check (Sune-uke)!
        def.defense.mode = "low_check";
        def.defense.lowCheckT = 0.46;
        def.defense.punchParryT = 0;
        def.defense.heavyBraceT = 0;
        def.blockAnim = 0.46;
        def.ch.play("AmineSAADI_KICK_BLOCK", { fade: 0.04, rate: 1.65, restart: true });
      } else if (isPunchBlock) {
        // Punch / elbow -> grounded feet + shoulder roll & outward forearm deflection ("tirando os socos pra fora")!
        def.defense.mode = "punch_parry";
        def.defense.lowCheckT = 0;
        def.defense.heavyBraceT = 0;
        def.defense.punchParryT = 0.38;
        def.defense.punchParrySide = pickParrySideForLimb(att.tm?.limb, def.defense.punchParrySide === 1 ? -1 : 1);
        def.ch.play(def.def.idleAnim, { loop: true, fade: 0.06, rate: def.def.idleRate });
        def.ch.cloth.pulse(dirH.x * 0.14, 0.04, def.defense.punchParrySide * 0.18);
      } else {
        // Mid/high kick or knee -> grounded heavy double-arm shell brace (NO knee lift!)
        def.defense.mode = "heavy_brace";
        def.defense.lowCheckT = 0;
        def.defense.punchParryT = 0;
        def.defense.heavyBraceT = 0.40;
        def.ch.play(def.def.idleAnim, { loop: true, fade: 0.06, rate: def.def.idleRate });
      }
      def.flinch = { dir: dirH.clone(), amp: 0.11 * m.power, region };
      def.reaction.amp = Math.max(def.reaction.amp, 0.12 * m.power);
      def.reaction.region = region;
      def.reaction.kind = m.kind;
      const blockGain = computeEnergyGain({
        blocked: true,
        region,
        combo: 0,
        power: m.power,
        kind: m.kind,
        counter: false,
        spin: Boolean(m.spin),
      });
      const defAwkBlock = addAwakeningEnergy(def.awakening, blockGain.defenderGain, this.phase === "fight");
      def.awakening = defAwkBlock.state;
      def.gauge = def.awakening.energy;
      if (defAwkBlock.triggered) this.triggerAwakening(def.idx);
      registerHealthHit(def.health, def.hp, { blocked: true, power: m.power, comboCount: 0 });
      this.hitstop = 0.055;
      // Apply immediate defense parry/check pose on impact frame so it reads crisply during hitstop
      this.applyFlinch(def, 0);
      this.applyTransforms();
      def.ch.updateBones();
      this.emit({ t: "hit", att: att.idx, def: def.idx, move: m, region, bone, point, dir, power: m.power, blocked: true, dmg, combo: 0, comboMult: 1, counter: false, ko: false, decap: false, frame });
      return;
    }
    // 3 consecutive clean hits with Tobi Ushiro-geri (backKick) into the torso shatters the opponent's ribs!
    def.ribStreak = 0;
    let ribStreak = 0;
    let ribBreak = false;
    if (m.id === "backKick" && region === "torso") {
      att.ribStreak++;
      ribStreak = att.ribStreak;
      if (att.ribStreak >= 3) {
        ribBreak = true;
        att.ribStreak = 0;
        dmg += 8;
      }
    } else {
      att.ribStreak = 0;
    }
    def.hp = Math.max(0, def.hp - dmg);
    att.combo++;
    registerHealthHit(def.health, def.hp, { blocked: false, power: m.power, comboCount: att.combo });
    att.comboMult = mult;
    att.comboT = 1.45;
    att.comboDmg += dmg;
    att.stats.hits++;
    att.stats.dmg += dmg;
    att.stats.maxCombo = Math.max(att.stats.maxCombo, att.combo);
    // Skill-based slower energy charging: rewards combos, clean head strikes, counters & spins (minimal gain on isolated pokes!)
    const hitGain = computeEnergyGain({
      blocked: false,
      region,
      combo: att.combo,
      power: m.power,
      kind: m.kind,
      counter: att.isCounter || !!counterHit,
      spin: Boolean(m.spin),
    });
    const attAwkRes = addAwakeningEnergy(att.awakening, hitGain.attackerGain, this.phase === "fight");
    att.awakening = attAwkRes.state;
    att.gauge = att.awakening.energy;
    const defAwkRes = addAwakeningEnergy(def.awakening, hitGain.defenderGain, this.phase === "fight" && def.hp > 0);
    def.awakening = defAwkRes.state;
    def.gauge = def.awakening.energy;
    const isLegHit = Boolean(m.leg || region === "legs");
    let legCollapseKd = false;
    let legVulnMult = 1.0;
    if (isLegHit) {
      const struckLeg = resolveStruckLeg(bone, def.stance.leadFoot);
      const legRes = applyLegImpact(def.legs, struckLeg, m.power, {
        bone,
        combo: att.combo,
        isHeavyLow: m.id === "lowR" || m.id === "lowL" || m.id === "spinLowKnee",
      });
      def.legDmg = Math.max(def.legs.left, def.legs.right);
      const defLegMods = evaluateLegDamageModifiers(def.legs, def.stance.leadFoot);
      legVulnMult = defLegMods.vulnerabilityMult;
      legCollapseKd = legRes.triggersCollapseKd;
      if (legRes.tierIncreased) {
        def.ch.stain("legs", 0.22, "bruise");
      }
    }
    def.stance.balance = Math.max(0.42, def.stance.balance - (0.07 + m.power * 0.055));
    const ko = def.hp <= 0;
    const isFinisherEnd = att.combo >= 4 && m.power >= 3;
    const defAirborne = def.y > 0.08 || def.state === "jump" || (def.state === "attack" && !!def.move?.jump && (def.ch.P["pelvis"]?.y ?? 0.9) > 1.06);
    // Any hit on an airborne opponent, rib fracture (3× Ushiro-geri), severe leg collapse, or heavy knockdown crashes them straight to the ground!
    const kd = ko || ribBreak || defAirborne || m.power >= 4 || isFinisherEnd || (m.kd && (region === "head" || att.combo >= 2 || m.power >= 3)) || legCollapseKd;
    const decap = !!(ko && m.decapCapable && (region === "head" || m.power >= 4) && this.settings.blood >= 2);
    // Minimal penetration-only separation on impact frame so fist/foot stays visibly planted ON the 3D body during hitstop!
    const instantPush = Math.min(0.06, pen);
    def.x = THREE.MathUtils.clamp(def.x + dirH.x * instantPush, -5.2, 5.2);
    att.x = THREE.MathUtils.clamp(att.x - dirH.x * instantPush * 0.12, -5.2, 5.2);
    const isHeadKick =
      m.kind === "kick" &&
      (region === "head" || m.id === "round" || m.id === "wheel" || m.id === "k540" || m.id === "axe" || m.id === "diveKick");
    // Physical knockback & stagger synced to strike force — drives defender clearly back while combo attacker surges forward!
    const adv = computeComboAdvanceForces(m.kind, region, m.power, att.combo);
    const kbForce =
      Math.max(m.push * (isFinisherEnd ? 7.6 : 6.0) * (m.launcher ? 0.7 : 1), adv.defenderBackVel) *
      (isHeadKick ? 1.18 : 1.0) *
      getAwakeningPushMult(att.awakening);
    def.vx += dirH.x * kbForce;
    if (m.id === "diveKick") {
      // Stop cleanly in front of the struck opponent and drop straight to feet after head impact
      att.vx *= 0.22;
      att.vy = Math.min(att.vy, -2.2);
    } else {
      att.vx += dirH.x * Math.max(m.push * 1.25, adv.attackerAdvanceVel * 0.55);
    }
    const strikeSide: 1 | -1 = att.tm?.limb.endsWith("_l") ? 1 : -1;
    const hitAmp = Math.min(1.32, (0.44 + m.power * 0.20 + (isFinisherEnd ? 0.16 : 0)) * (isHeadKick ? 1.22 : 1.0));
    def.reaction = {
      dir: dirH.clone().addScaledVector(dir, 0.35).setY(0).normalize(),
      amp: hitAmp,
      region,
      kind: m.kind,
      side: strikeSide,
      legBuckle: isLegHit ? Math.min(1.32, (0.78 + m.power * 0.18) * legVulnMult) : def.reaction.legBuckle * 0.6,
      staggerBack: Math.min(1.0, 0.45 + m.power * 0.16),
    };
    def.flinch = { dir: def.reaction.dir.clone(), amp: hitAmp, region };
    if (kd) {
      def.state = ko ? "dead" : "knockdown";
      def.kdT = 0;
      def.slammed = false;
      def.stateT = 0;
      def.move = null;
      const isSpinHeadLaunch = isHeadKick && (m.spin || m.id === "k540" || m.id === "wheel" || m.id === "finisher");
      if (isSpinHeadLaunch) {
        def.vx = dirH.x * (ko ? 8.2 : 7.2);
        def.vy = 4.9;
        def.y = Math.max(def.y, 0.12);
        def.airSpinActive = true;
        def.airSpinT = 0.001;
        def.airSpinDir = att.face;
      } else {
        def.vx += dirH.x * (ko ? 4.4 : 3.6);
        def.airSpinActive = false;
        def.airSpinT = 0;
        // Heavy downward pull when struck in mid-air so they slam onto the floor instead of hovering!
        if (def.y > 0.02 || defAirborne) {
          def.y = Math.max(def.y, Math.max(0, (def.ch.P["pelvis"]?.y ?? 0.9) - 0.92));
          def.vy = Math.min(def.vy, 1.1);
        }
      }
      if (decap) def.ch.setDecapitated(true);
      def.ch.play("Hit_Knockback", { fade: 0.05, restart: true, rate: 1.25 });
      this.emit({ t: "state", f: def.idx, state: ko ? "ko" : "knockdown" });
    } else {
      def.state = "hitstun";
      def.stun = m.stun + (m.launcher ? 0.12 : 0) + (isLegHit ? 0.10 : 0);
      def.stateT = 0;
      def.move = null;
      def.y = 0;
      def.vy = 0;
      if (!isLegHit && Math.abs(def.vx) > 1.45) {
        def.ch.play("MOVE_BACK", { loop: true, fade: 0.05, rate: 1.65, restart: true });
      } else {
        def.ch.play(def.def.idleAnim, { loop: true, fade: 0.06, rate: def.def.idleRate });
      }
      // Immediately apply impact reaction / leg buckle on frame 0 so hitstop freezes the visceral impact pose!
      this.applyFlinch(def, 0);
      this.applyTransforms();
      def.ch.updateBones();
    }
    this.hitstop = [0, 0.045, 0.072, 0.11, 0.16][m.power] + (ko ? 0.07 : 0) + (isHeadKick ? 0.045 : 0);
    // Progressive realistic dark arterial blood staining, bruising, soft sweat & cloth impulse on hit!
    const settings = this.settings;
    def.ch.cloth.setExpression("hurt");
    def.ch.cloth.pulse(dirH.x * (0.14 + m.power * 0.08 + (isHeadKick ? 0.08 : 0)), 0.06, (Math.random() - 0.5) * 0.12);
    const bloodAmt = m.power * 0.17 * settings.blood * (region === "head" || isHeadKick ? 1.55 : 1.15);
    def.ch.stain(region, bloodAmt, settings.blood > 0 && (m.power >= 2 || region === "head" || isHeadKick || att.combo >= 2) ? "blood" : "bruise");
    // Attacker's striking fist/shin also picks up realistic blood splatter on brutal strikes!
    if (settings.blood > 0 && (m.power >= 3 || region === "head" || isHeadKick)) {
      const strikeReg = m.kind === "kick" || m.kind === "knee" ? "legs" : "armR";
      att.ch.stain(strikeReg, 0.14 * settings.blood, "blood");
    }
    def.ch.addWear(0.025 * m.power, 0.035 * m.power);
    att.ch.addWear(0.012, 0.03);
    this.emit({ t: "hit", att: att.idx, def: def.idx, move: m, region, bone, point, dir, power: m.power, blocked: false, dmg, combo: att.combo, comboMult: mult, counter: att.isCounter || !!counterHit, ko, decap, frame, ribStreak, ribBreak });
    if (att.combo >= 2) this.emit({ t: "combo", f: att.idx, n: att.combo, dmg: att.comboDmg, mult });

    // Dedicated Tekken-style Head-Kick Slow-Motion & Heavy Impact (fires cleanly on head kicks even outside X-ray/KO!)
    if (isHeadKick && !ko && this.headSlowCd <= 0 && !this.headless) {
      this.headSlowCd = 1.25;
      const hkDur = 0.78 * Math.max(0.55, settings.slowmo);
      this.slowDur = hkDur;
      this.slowT = settings.slowmo > 0.02 ? hkDur : 0;
      this.slowMin = 0.16;
      this.headSlowT = this.slowT;
      this.hitstop = Math.max(this.hitstop, 0.135);
    }

    // Bone-break / X-Ray cinematic ONLY on truly brutal decisive blows (KO, 3× Ushiro-geri rib break, Ki Finisher, Heavy Counter, or 4+ hit heavy combo finisher!)
    // NEVER triggers on routine normal punches/kicks!
    const mode = settings.xray;
    const brutal = ko || ribBreak || m.power >= 4 || (att.isCounter && m.power >= 3) || (isFinisherEnd && m.power >= 3);
    const want = brutal || (mode === "all" && m.power >= 3 && (region === "head" || kd));
    if (want && (this.cinCd <= 0 || ko || m.power >= 4 || ribBreak) && !this.headless) {
      this.cinCd = 5.5;
      const dur = ko ? (decap ? 2.6 : 2.1) : (m.power >= 4 || ribBreak) ? 1.9 : 1.15;
      this.slowDur = dur * Math.max(0.45, settings.slowmo);
      this.slowT = settings.slowmo > 0.02 ? this.slowDur : 0;
      this.slowMin = ko ? 0.07 : (m.power >= 3 || ribBreak) ? 0.12 : 0.2;
      this.hitstop = Math.max(this.hitstop, ko ? 0.16 : 0.11);
      const label =
        ribBreak ? "COSTELAS · FRATURA (3× USHIRO-GERI)"
        : region === "head" ? (decap ? "DECAPITAÇÃO · CERVICAL" : "CRÂNIO · MANDÍBULA")
        : region === "torso" ? "COSTELAS · ESTERNO"
        : region === "armL" || region === "armR" ? (bone.includes("lower") ? "ANTEBRAÇO · RÁDIO/ULNA" : "ÚMERO · BRAÇO")
        : bone.includes("thigh") ? "FÊMUR · COXA" : "TÍBIA · JOELHO";
      this.emit({ t: "cinematic", att: att.idx, def: def.idx, move: m, region, bone, point, dir, power: m.power, ko, decap, xray: mode !== "off" && !decap, label });
    }
    if (ko) {
      def.hp = 0;
      this.endRound(att.idx, true);
    } else {
      // Automatically fire Awakening burst impact frame & ground shatter as soon as energy hits 100%!
      if (attAwkRes.triggered) this.triggerAwakening(att.idx);
      if (defAwkRes.triggered) this.triggerAwakening(def.idx);
    }
  }

  private applyFlinch(f: Fighter, dt: number) {
    // Do NOT apply standing flinch, stance, or limp pose during knockdown/dead so Hit_Knockback drops cleanly flat onto the floor!
    if (f.state === "knockdown" || f.state === "dead") {
      applyAnatomicalDeltas(f.ch.rig.bones, f.face, []);
      f.pelvisDrop = 0;
      return;
    }
    const rx = f.reaction;
    if (dt > 0) {
      rx.amp *= Math.exp(-5.4 * dt);
      rx.legBuckle *= Math.exp(-3.3 * dt);
      rx.staggerBack *= Math.exp(-4.2 * dt);
      f.flinch.amp = rx.amp;
      if (rx.amp < 0.004) rx.amp = 0;
      if (rx.legBuckle < 0.004) rx.legBuckle = 0;
      if (rx.staggerBack < 0.004) rx.staggerBack = 0;

      const walkDir = f.state === "walk" ? (f.ch.curName === "MOVE_BACK" ? -1 : 1) : 0;
      stepAdaptiveStance(f.stance, dt, {
        isWalking: f.state === "walk",
        walkDir,
        isGuarding: f.state === "guard",
        isAttacking: f.state === "attack",
        injuredLead: f.legs[f.stance.leadFoot] >= 25,
      });
    }

    // Single unified idempotent anatomical pass combining:
    // 1. Distinct Karate Kamae + Adaptive Orthodox/Southpaw back-to-spectators stance (with forward gaze!)
    // 2. Progressive localized leg-damage limp & weight unloading
    // 3. Active defense (punch parry / shin check / heavy brace)
    // 4. Directional hit recoil, knee buckle & evasive lateral slip-lean
    const stancePose = computeKarateStancePose(f.def.stanceStyle, f.stance, this.time, { state: f.state, face: f.face });
    const legPose = computeLegDamagePose(f.legs, this.time, { state: f.state, walkSpeed: f.lastWalkSpeed });
    const defPose = computeDefensePose(f.defense);
    const hitPose = computeHitReactionPose(rx);
    const slipDip = f.slipT > 0 ? Math.sin((1 - f.slipT / 0.36) * Math.PI) : 0;
    const slipDeltas =
      slipDip > 0.01
        ? [
            { bone: "spine_01", pitch: -0.18 * slipDip, yaw: f.face * 0.28 * slipDip, roll: -0.22 * f.slipDir * slipDip },
            { bone: "spine_02", pitch: -0.15 * slipDip, yaw: f.face * 0.22 * slipDip, roll: -0.18 * f.slipDir * slipDip },
            { bone: "head", pitch: 0.14 * slipDip, yaw: -f.face * 0.30 * slipDip, roll: 0.14 * f.slipDir * slipDip },
          ]
        : [];

    const combined = [
      ...stancePose.deltas,
      ...legPose.deltas,
      ...defPose.deltas,
      ...hitPose.deltas,
      ...slipDeltas,
    ];

    applyAnatomicalDeltas(f.ch.rig.bones, f.face, combined);
    const reactionDrop = Math.min(defPose.pelvisDrop, hitPose.pelvisDrop, -0.045 * slipDip);
    f.pelvisDrop = THREE.MathUtils.clamp(stancePose.pelvisDrop + legPose.pelvisDrop + reactionDrop, -0.11, 0);
  }
}

/** Organic, personality-driven Kyokushin fighting AI with leg-protection adaptation & stance-aware combos. */
export class AI {
  cd = 0.75;
  guardT = 0;
  backT = 0;
  rhythmT = Math.random() * 6.28;
  oppLegThreat = 0;
  plan: Move[] = [];
  lastOpp = "";

  think(me: Fighter, opp: Fighter, dt: number, level: number): Intent {
    const it = emptyIntent();
    this.rhythmT += dt * (1.2 + (me.idx === 1 ? 0.27 : 0));
    this.oppLegThreat = Math.max(0, this.oppLegThreat - dt * 0.22);

    const dx = opp.x - me.x;
    const dist = Math.abs(dx);
    const toward = dx > 0 ? "right" : "left";
    const away = dx > 0 ? "left" : "right";
    const legMods = evaluateLegDamageModifiers(me.legs, me.stance.leadFoot);

    if (["hitstun", "knockdown", "getup", "dead", "attack", "jump"].includes(me.state)) {
      if (me.state === "attack" && me.connected && !me.blocked && this.plan.length) {
        const nx = this.plan[0];
        const cur = me.move!;
        const nid = CHAINS[cur.id] && Object.entries(CHAINS[cur.id]).find(([, id]) => id === nx.id);
        if (nid) {
          it.pressed.push(nid[0] as Btn);
          this.plan.shift();
        } else this.plan = [];
      }
      if (me.state !== "attack") this.plan = [];
      return it;
    }

    const oppSig = opp.state === "attack" && opp.move ? opp.move.id + ":" + Math.floor(opp.stateT * 2) : "";
    if (this.guardT > 0) {
      this.guardT -= dt;
      it.guard = true;
      return it;
    }

    // Track repeated opponent low kicks and defend legs proactively when hurt or threatened!
    if (opp.state === "attack" && opp.move?.leg && opp.stateT < 0.16 && dist < 1.6) {
      this.oppLegThreat = Math.min(1.8, this.oppLegThreat + 0.55);
    }

    if (oppSig && oppSig !== this.lastOpp && dist < 1.55 && opp.stateT < 0.22) {
      const legProtectBonus = opp.move?.leg ? this.oppLegThreat * 0.22 + legMods.maxTier * 0.16 : 0;
      const guardChance = Math.min(0.90, 0.22 + level * 0.52 + legProtectBonus);
      if (Math.random() < guardChance) {
        this.guardT = (opp.move?.leg ? 0.50 : 0.42) + Math.random() * 0.28;
        this.lastOpp = oppSig;
        it.guard = true;
        return it;
      } else if (Math.random() < level * 0.36 && legMods.maxTier < 2) {
        this.backT = 0.28 + Math.random() * 0.12;
      }
    }
    this.lastOpp = oppSig;

    if (this.backT > 0) {
      this.backT -= dt;
      it[away as "left" | "right"] = true;
      return it;
    }

    this.cd -= dt;

    // Tighter close-range style distance so strikes connect cleanly with real physical proximity!
    const styleBaseDist =
      me.def.stanceStyle === "ironwall"
        ? 0.74
        : me.def.stanceStyle === "aggressive"
          ? 0.80
          : me.def.stanceStyle === "kyokushin"
            ? 0.86
            : 0.96;
    const prefDist = styleBaseDist + Math.sin(this.rhythmT * 0.85) * 0.14;

    if (dist > prefDist + 0.18) {
      it[toward as "left" | "right"] = true;
      if (dist > 2.25 && legMods.maxTier < 2 && Math.random() < 0.012 * (0.4 + level)) it.dash = true;
      return it;
    }
    if (dist < Math.max(0.50, prefDist - 0.28) && Math.random() < 0.03) {
      it[away as "left" | "right"] = true;
      return it;
    }

    if (this.cd <= 0) {
      // Compromised legs slightly slow offensive cadence naturally
      const hurtCdPenalty = legMods.maxTier === 2 ? 0.38 : legMods.maxTier === 1 ? 0.14 : 0;
      this.cd = 1.18 - level * 0.68 + Math.random() * 0.65 + hurtCdPenalty;

      const close = dist < 0.86;
      const avoidHeavyKicks = legMods.maxTier >= 2;
      let pool: string[];
      if (avoidHeavyKicks) {
        // Heavily leg-injured fighter relies more on hands, elbows & short safe strikes!
        pool = close
          ? ["jab", "cross", "leadHook", "backHook", "elbowSide", "elbowUp", "leadUpper"]
          : ["jab", "cross", "teep", "lowL", "backHook"];
      } else if (close) {
        pool = ["jab", "cross", "lowL", "lowR", "spinLowKnee", "snapKick", "leadUpper", "elbowSide", "elbowUp", "kneeL", "kneeStrikeNew", "backHook", "teep", "leadHook"];
      } else {
        pool = ["lowL", "lowR", "spinLowKnee", "snapKick", "leadRoundhouse", "crescentKick", "teep", "round", "switch", "wheel", "axe", "teepR", "spinElbow", "spinFist", "kneeR", "backKick"];
      }

      if (me.gauge >= 100 && Math.random() < 0.6) {
        it.ctx = true;
        return it;
      }
      let id = pool[Math.floor(Math.random() * pool.length)];
      if (level < 0.3 && ["wheel", "axe", "backKick"].includes(id)) id = "lowL";
      const m = MOVE_BY_ID.get(id)!;
      this.plan = [];
      let cur = m;
      let len = Math.random() < 0.34 + level * 0.5 ? 1 + Math.floor(Math.random() * 3) : 0;
      while (len-- > 0 && CHAINS[cur.id]) {
        const opts = Object.values(CHAINS[cur.id]!);
        const nx = MOVE_BY_ID.get(opts[Math.floor(Math.random() * opts.length)]!)!;
        this.plan.push(nx);
        cur = nx;
      }
      if (m.mod === "down") it.down = true;
      if (m.mod === "up") it.up = true;
      if (m.mod === "fwd") it[toward as "left" | "right"] = true;
      if (m.mod === "back") it[away as "left" | "right"] = true;
      if (m.btn !== "ctx" && m.btn !== "counter") it.pressed.push(m.btn as Btn);
    }
    return it;
  }
}

export { MOVES };
