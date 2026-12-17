// 5-Beat Cinematic Spinning Head-Kick KO Finisher & Optical Rack-Focus Director
// Beat 1 (approach):      Ultra-slow-mo push-in toward coiled spinning finisher
// Beat 2 (pullback_kick): Camera pulls back wide as devastating spinning kick connects to the head
// Beat 3 (impact_spin):   Manga impact frame + 3D head whipping/spinning + spiraling blood arcing to the floor + camera-edge blood
// Beat 4 (focus_fallen):  Low floor shot — fallen bloodied 3D fighter razor-sharp in foreground, standing winner blurred behind
// Beat 5 (focus_winner):  Optical rack-focus pull — standing winner snaps razor-sharp, fallen foreground fighter blurs out
import * as THREE from "three";
import { Fighter } from "./match";
import { CombatVFX } from "./vfx";
import { audio } from "./sys";

export type KoBeatId = "approach" | "pullback_kick" | "impact_spin" | "focus_fallen" | "focus_winner";

export interface KoBeatEval {
  beat: KoBeatId;
  /** 0..1 local progress within the current beat */
  localU: number;
  /** Overall 0..1 progress */
  totalU: number;
  /** Desired animation/physics slow-motion timeScale */
  timeScale: number;
  /** 0..1 optical Depth-of-Field bokeh strength */
  dofStrength: number;
  /** 0 = focused on fallen foreground fighter, 1 = rack-focused onto standing victor */
  rackFocusBlend: number;
  /** Active spinning-head yaw angle (radians) during Beat 3 */
  headSpinYaw: number;
  /** Active spinning-head tilt/whip angle (radians) during Beat 3 */
  headSpinTilt: number;
  /** Active manga speed lines intensity (0..1) */
  speedLines: number;
  /** True once sequence finishes */
  done: boolean;
}

export const KO_CINEMATIC_DURATION = 7.2;

const smooth01 = (x: number) => {
  const t = Math.max(0, Math.min(1, x));
  return t * t * (3 - 2 * t);
};

/** Pure deterministic evaluator for the 5-beat KO Finisher timeline (unit-tested in koCinematic.test.ts) */
export function evaluateKoBeat(t: number): KoBeatEval {
  const clamped = Math.max(0, Math.min(KO_CINEMATIC_DURATION, t));
  const totalU = clamped / KO_CINEMATIC_DURATION;
  const done = t >= KO_CINEMATIC_DURATION;

  // Beat 1: 0.00 .. 1.25 — Ultra slow-mo push-in approach
  if (clamped < 1.25) {
    const u = clamped / 1.25;
    return {
      beat: "approach",
      localU: u,
      totalU,
      timeScale: 0.14 + u * 0.06,
      dofStrength: smooth01(u) * 0.25,
      rackFocusBlend: 0,
      headSpinYaw: 0,
      headSpinTilt: 0,
      speedLines: 0.22 * smooth01(u),
      done,
    };
  }

  // Beat 2: 1.25 .. 2.25 — Wide pull-back & explosive spinning head kick
  if (clamped < 2.25) {
    const u = (clamped - 1.25) / 1.0;
    return {
      beat: "pullback_kick",
      localU: u,
      totalU,
      timeScale: 0.36 + smooth01(u) * 0.56,
      dofStrength: 0.12 * (1 - u),
      rackFocusBlend: 0,
      headSpinYaw: 0,
      headSpinTilt: 0,
      speedLines: 0.35 + u * 0.45,
      done,
    };
  }

  // Beat 3: 2.25 .. 3.70 — Impact frame + slow-mo spinning head & spiraling blood vortex
  if (clamped < 3.70) {
    const u = (clamped - 2.25) / 1.45;
    // Rapid dramatic head-whip rotation (~2.6 full spins ease-out) while blood spirals off!
    const spinCurve = 1 - Math.pow(1 - Math.min(1, u * 1.18), 2.1);
    const headSpinYaw = spinCurve * Math.PI * 3.15;
    const headSpinTilt = Math.sin(u * Math.PI * 2.2) * 0.42 * (1 - u * 0.35);
    return {
      beat: "impact_spin",
      localU: u,
      totalU,
      timeScale: u < 0.55 ? 0.15 : 0.15 + smooth01((u - 0.55) / 0.45) * 0.65,
      dofStrength: 0.28,
      rackFocusBlend: 0,
      headSpinYaw,
      headSpinTilt,
      speedLines: u < 0.35 ? 0.92 * (1 - u * 2.1) : 0.18 * (1 - u),
      done,
    };
  }

  // Beat 4: 3.70 .. 5.35 — Rack-Focus A: fallen 3D fighter razor-sharp in foreground, winner blurred behind
  if (clamped < 5.35) {
    const u = (clamped - 3.70) / 1.65;
    return {
      beat: "focus_fallen",
      localU: u,
      totalU,
      timeScale: 0.72,
      dofStrength: 0.94 + smooth01(u * 2.0) * 0.06,
      rackFocusBlend: 0,
      headSpinYaw: 0,
      headSpinTilt: 0,
      speedLines: 0,
      done,
    };
  }

  // Beat 5: 5.35 .. 7.20 — Rack-Focus B: optical lens pull to standing winner sharp, fallen foreground fighter blurred
  const u = (clamped - 5.35) / (KO_CINEMATIC_DURATION - 5.35);
  const rackFocusBlend = smooth01(Math.min(1, u / 0.48));
  return {
    beat: "focus_winner",
    localU: u,
    totalU,
    timeScale: 0.85,
    dofStrength: 1.0,
    rackFocusBlend,
    headSpinYaw: 0,
    headSpinTilt: 0,
    speedLines: 0,
    done,
  };
}

export interface KoCinematicShot {
  pos: THREE.Vector3;
  look: THREE.Vector3;
  fov: number;
  beat: KoBeatId;
  timeScale: number;
  dofStrength: number;
  dofFocusDist: number;
  dofFocusRange: number;
  speedLines: number;
  impactTrigger: boolean;
  shakeBurst: number;
  label: string;
}

export class KoCinematicDirector {
  active = false;
  elapsed = 0;
  winnerIdx = 0;
  loserIdx = 1;
  spinDir = 1;

  private impactFired = false;
  private floorPoolFired = false;
  private victoryPoseFired = false;
  private bloodSpiralAccum = 0;
  private lastHeadSpin = 0;

  private winnerAnchor = new THREE.Vector3();
  private loserAnchor = new THREE.Vector3();

  /** Starts the 5-beat spinning head-kick KO sequence (works both on real combat KO and live preview) */
  start(
    fighters: [Fighter, Fighter],
    winnerIdx: number,
    loserIdx: number,
    options?: { stagedDemo?: boolean },
  ) {
    this.active = true;
    this.elapsed = 0;
    this.winnerIdx = winnerIdx;
    this.loserIdx = loserIdx;
    this.impactFired = false;
    this.floorPoolFired = false;
    this.victoryPoseFired = false;
    this.bloodSpiralAccum = 0;
    this.lastHeadSpin = 0;

    const wf = fighters[winnerIdx];
    const lf = fighters[loserIdx];

    // Ensure clean cinematic spacing so the spinning kick connects crisply & rack-focus depth separates nicely!
    const dir = lf.x >= wf.x ? 1 : -1;
    this.spinDir = dir;
    const midX = THREE.MathUtils.clamp((wf.x + lf.x) * 0.5, -2.4, 2.4);
    const sep = Math.abs(lf.x - wf.x);
    if (options?.stagedDemo || sep < 0.92 || sep > 1.55) {
      wf.x = midX - dir * 0.62;
      lf.x = midX + dir * 0.62;
    }
    wf.y = 0;
    wf.vy = 0;
    wf.vx = 0;
    wf.divePitch = 0;
    wf.face = dir as 1 | -1;

    lf.y = 0;
    lf.vy = 0;
    lf.vx = 0;
    lf.divePitch = 0;
    lf.face = (-dir) as 1 | -1;
    lf.state = "dead";

    this.winnerAnchor.set(wf.x, 0, 0);
    this.loserAnchor.set(lf.x, 0, 0);

    // Stage the spinning high head-kick wind-up from frame 0 so Beat 1 zooms into the coil and Beat 2 snaps the kick!
    const kickClip =
      wf.ch.actions.has("AmineSAADI_SPIN_KICK_01")
        ? "AmineSAADI_SPIN_KICK_01"
        : wf.ch.actions.has("AmineSAADI_HOOK_KICK")
          ? "AmineSAADI_HOOK_KICK"
          : "BACK_KICK";
    wf.ch.play(kickClip, { fade: 0.05, loop: false, rate: 0.96, start: 0.02, restart: true });
    wf.ch.cloth.setExpression("fierce");
    wf.ch.cloth.pulse(dir * 0.16, 0.04, 0.14);

    // Defender braces / reels upright briefly before impact on Beat 3
    lf.ch.play(lf.def.idleAnim, { fade: 0.06, loop: true, rate: 0.65, restart: true });
    lf.ch.cloth.setExpression("hurt");
  }

  stop() {
    this.active = false;
    this.elapsed = 0;
  }

  /** Steps the 5-beat KO sequence, driving fighter animations, head spin, spiraling blood, floor pools & optical rack-focus camera */
  update(
    fighters: [Fighter, Fighter],
    dtReal: number,
    vfx: CombatVFX,
    bloodLevel: number,
    onLensBlood: (intensity: number) => void,
  ): KoCinematicShot | null {
    if (!this.active) return null;

    this.elapsed += dtReal;
    const ev = evaluateKoBeat(this.elapsed);

    const wf = fighters[this.winnerIdx];
    const lf = fighters[this.loserIdx];
    const dir = this.spinDir;

    // Advance character mixers smoothly at cinematic slow-mo speed
    const sdt = dtReal * ev.timeScale;
    wf.ch.mixer.update(sdt);
    lf.ch.mixer.update(sdt);

    // Beat 2: Keep kick accelerating cleanly into contact & emit bold Sumi-e brush trails around the spinning foot!
    if (ev.beat === "pullback_kick") {
      const foot = wf.ch.P["foot_r"] ?? wf.ch.P["foot_l"] ?? new THREE.Vector3(wf.x + dir * 0.4, 1.35, 0);
      if (Math.random() < 0.55) {
        const back = foot.clone().add(new THREE.Vector3(-dir * 0.48, -0.14, 0.06));
        vfx.emitBrushStreak(back, foot, new THREE.Vector3(dir * 8, 1.4, 0), 1, 0.28, 0.28, 0xd41c24, 0.85);
        vfx.emitInkDrops(foot, new THREE.Vector3(dir, 0.25, 0.15).normalize(), 4, 4.8, 0.35);
      }
    }

    let impactTrigger = false;
    let shakeBurst = 0;

    // Beat 3 onset: Explosive head-kick impact frame, knockback fall, blood staining, lens border blood & spinning head!
    if (ev.beat === "impact_spin") {
      if (!this.impactFired) {
        this.impactFired = true;
        impactTrigger = true;
        shakeBurst = 1.15;

        const headP = (lf.ch.P["head"] ?? new THREE.Vector3(lf.x, 1.56, 0)).clone();
        const kickDir = new THREE.Vector3(dir, 0.22, 0.08).normalize();

        audio.hit("kick", 4, "head", false, false);
        audio.boom(true);
        audio.bone();

        // Heavy realistic blood staining on struck head, face & white kimono chest!
        if (bloodLevel > 0) {
          lf.ch.stain("head", 0.72 * Math.max(0.65, bloodLevel * 0.55), "blood");
          lf.ch.stain("torso", 0.46 * Math.max(0.65, bloodLevel * 0.55), "blood");
          wf.ch.stain("legs", 0.26, "blood");
          onLensBlood(1.0);
        }

        // Massive Sumi-e impact slash + shockwave + initial arterial burst
        vfx.emitInkSlash(headP, kickDir, 0.65, 2.25, 0.38, 0.92);
        vfx.emitInkSlash(headP, kickDir.clone().negate(), 0.52, 1.85, 0.32, 0.48);
        vfx.emitInkDrops(headP, kickDir, 28, 7.6, 0.42);
        vfx.emitShock(headP, kickDir, 0.28, 2.35, 0.42, 0xe84c18, 0xc01224, 0.88, 5.2);
        vfx.emitSparks(headP, kickDir, 26, 11.2, 0xea6e1c, 1.25, 8.2);
        if (bloodLevel > 0) {
          vfx.emitBloodSpiral(headP, 0, dir, 26, 0.10);
          vfx.emitBloodJet(headP, kickDir, 28, 4.8, 1.05);
          vfx.placeBloodDecal(lf.x + dir * 0.35, 0.05, 1.25, dir);
          vfx.placeBloodDecal(lf.x + dir * 0.95, -0.14, 0.95, dir);
        }

        // Launch defender into knockback fall away from victor (creating rich depth separation for Beat 4 & 5!)
        lf.ch.play("Hit_Knockback", { fade: 0.04, loop: false, rate: 1.15, restart: true });
        lf.ch.cloth.pulse(dir * 0.36, 0.14, 0.16);
        wf.ch.cloth.pulse(dir * 0.22, 0.06, 0.18);
      }

      // Smoothly slide knocked-out fighter outward (~1.25m) into a clear foreground resting spot
      const slideT = smooth01(Math.min(1, ev.localU / 0.78));
      lf.x = THREE.MathUtils.clamp(this.loserAnchor.x + dir * slideT * 1.18, -4.6, 4.6);

      // Apply rapid slow-motion head whip-spin right onto the 3D model's neck & head bones!
      lf.ch.applyHeadWhipSpin(ev.headSpinYaw * dir, ev.headSpinTilt, ev.headSpinTilt * 0.65 * dir);

      // Continuous spiraling blood vortex whipping off the spinning 3D head & raining down onto the wooden dojo floor!
      if (bloodLevel > 0 && ev.localU < 0.82) {
        this.bloodSpiralAccum += dtReal;
        const deltaSpin = Math.abs(ev.headSpinYaw - this.lastHeadSpin);
        if (this.bloodSpiralAccum >= 0.055 || deltaSpin > 0.45) {
          this.bloodSpiralAccum = 0;
          this.lastHeadSpin = ev.headSpinYaw;
          const headP = (lf.ch.P["head"] ?? new THREE.Vector3(lf.x, 1.25, 0)).clone();
          vfx.emitBloodSpiral(headP, ev.headSpinYaw * dir, dir, 10, 0.12);
          if (Math.random() < 0.55) {
            vfx.placeBloodDecal(headP.x + (Math.random() - 0.5) * 0.65, (Math.random() - 0.5) * 0.45, 0.65 + Math.random() * 0.45, dir);
          }
        }
      }

      // Floor body slam + spreading blood pool as defeated fighter hits the dojo floor
      if (!this.floorPoolFired && ev.localU > 0.66) {
        this.floorPoolFired = true;
        audio.slam(true);
        vfx.onSlam(new THREE.Vector3(lf.x, 0.03, 0), dir, true);
        if (bloodLevel > 0) {
          vfx.placeBloodDecal(lf.x + dir * 0.12, 0.04, 1.55, dir);
          vfx.placeBloodDecal(lf.x - dir * 0.22, -0.08, 1.12, dir);
          onLensBlood(0.75);
        }
      }
    }

    // Beat 4 & Beat 5: Victor settles into composed standing victory pose while defeated fighter lies fallen in foreground!
    if ((ev.beat === "focus_fallen" || ev.beat === "focus_winner") && !this.victoryPoseFired) {
      this.victoryPoseFired = true;
      wf.ch.cloth.setExpression("victory");
      const vClip =
        wf.ch.actions.has("Idle_FoldArms_Loop")
          ? "Idle_FoldArms_Loop"
          : wf.ch.actions.has(wf.def.idleAnim)
            ? wf.def.idleAnim
            : "IDLE_KYOKUSHIN";
      wf.ch.play(vClip, { fade: 0.35, loop: true, rate: 0.82, restart: true });
      wf.ch.cloth.pulse(dir * 0.08, 0.04, 0.04);
    }

    // Apply live root transforms cleanly
    for (const f of fighters) {
      f.ch.root.position.set(f.x, Math.max(0, f.y), 0);
      f.ch.root.rotation.order = "YXZ";
      f.ch.root.rotation.set(0, f.face > 0 ? Math.PI / 2 : -Math.PI / 2, 0);
    }

    // Compute live 3D camera + optical Depth-of-Field focal distance for each beat
    const wHead = wf.ch.P["head"] ?? new THREE.Vector3(wf.x, 1.56, 0);
    const wChest = wf.ch.P["spine_03"] ?? new THREE.Vector3(wf.x, 1.32, 0);
    const lHead = lf.ch.P["head"] ?? new THREE.Vector3(lf.x, 1.52, 0);
    const lPelvis = lf.ch.P["pelvis"] ?? new THREE.Vector3(lf.x, 0.25, 0);
    const midX = (wf.x + lf.x) * 0.5;

    const pos = new THREE.Vector3();
    const look = new THREE.Vector3();
    let fov = 29;
    let dofFocusDist = 3.5;
    let dofFocusRange = 1.4;
    let label = "";

    if (ev.beat === "approach") {
      // Beat 1: Ultra slow-mo push-in toward attacker's coiled spin & defender's face
      const u = smooth01(ev.localU);
      pos.set(
        THREE.MathUtils.lerp(midX, midX + dir * 0.22, u),
        THREE.MathUtils.lerp(1.42, 1.52, u),
        THREE.MathUtils.lerp(4.35, 2.25, u),
      );
      look.set(
        THREE.MathUtils.lerp(midX, (wHead.x + lHead.x) * 0.5, u),
        THREE.MathUtils.lerp(1.26, 1.44, u),
        0,
      );
      fov = THREE.MathUtils.lerp(29, 21, u);
      dofFocusDist = pos.distanceTo(look);
      dofFocusRange = 1.6;
      label = "GOLPE FINAL · CÂMERA LENTA";
    } else if (ev.beat === "pullback_kick") {
      // Beat 2: Dramatic camera pull-back revealing the full explosive spinning head kick!
      const u = smooth01(ev.localU);
      pos.set(
        THREE.MathUtils.lerp(midX + dir * 0.22, midX - dir * 0.15, u),
        THREE.MathUtils.lerp(1.52, 1.30, u),
        THREE.MathUtils.lerp(2.25, 4.55, u),
      );
      look.set(midX + dir * 0.12, 1.24, 0);
      fov = THREE.MathUtils.lerp(21, 31, u);
      dofFocusDist = pos.distanceTo(look);
      dofFocusRange = 2.4;
      label = "CHUTE GIRATÓRIO NA CABEÇA";
    } else if (ev.beat === "impact_spin") {
      // Beat 3: Tight dramatic close-up tracking the spinning 3D head & spiraling blood falling to the mat!
      const u = smooth01(ev.localU);
      const trackPt = lHead.clone().lerp(new THREE.Vector3(lf.x, 0.72, 0), u * 0.45);
      pos.set(
        trackPt.x + dir * THREE.MathUtils.lerp(0.68, 0.95, u),
        Math.max(0.58, trackPt.y + THREE.MathUtils.lerp(0.08, 0.16, u)),
        THREE.MathUtils.lerp(2.05, 2.48, u),
      );
      look.copy(trackPt);
      fov = THREE.MathUtils.lerp(22, 26, u);
      dofFocusDist = pos.distanceTo(trackPt);
      dofFocusRange = 1.1;
      label = "IMPACTO CRÍTICO · NOCAUTE";
    } else {
      // Beat 4 & Beat 5: Low cinematic floor-level Rack-Focus composition!
      // Camera sits low near the fallen bloodied 3D fighter in the foreground (on one side),
      // looking diagonally past them straight toward the victorious fighter standing tall behind!
      const fallenPt = new THREE.Vector3(
        THREE.MathUtils.lerp(lPelvis.x, lHead.x, 0.55),
        Math.max(0.18, Math.min(0.42, (lPelvis.y + lHead.y) * 0.5)),
        0,
      );
      const winnerPt = new THREE.Vector3(wChest.x, 1.24, 0);

      // Position camera past the fallen fighter on the opposite side of the winner with a slight front-Z offset
      // so the fallen body fills the lower-foreground while the standing winner frames crisply in the mid-background!
      const beat5Rise = ev.beat === "focus_winner" ? smooth01(ev.localU) * 0.16 : 0;
      const camX = lf.x + dir * 1.48;
      const camY = 0.44 + beat5Rise;
      const camZ = 1.24;
      pos.set(camX, camY, camZ);

      // Frame both fighters simultaneously: fallen body in foreground third, standing victor rising in background third
      look.set(
        THREE.MathUtils.lerp(fallenPt.x, winnerPt.x, 0.58),
        THREE.MathUtils.lerp(0.46, 0.92, 0.55 + beat5Rise * 0.9),
        0,
      );
      fov = ev.beat === "focus_winner" ? THREE.MathUtils.lerp(30, 27, smooth01(ev.localU)) : 30;

      // Real optical Depth-of-Field distances to the two 3D models:
      const distFallen = pos.distanceTo(fallenPt);
      const distWinner = pos.distanceTo(winnerPt);
      dofFocusDist = THREE.MathUtils.lerp(distFallen, distWinner, ev.rackFocusBlend);
      // Tight f/1.4 cinema aperture focal band so whichever fighter is NOT in focus gets unmistakable bokeh!
      dofFocusRange = Math.max(0.55, Math.abs(distWinner - distFallen) * 0.42);
      label = ev.beat === "focus_fallen" ? "DERROTADO NO CHÃO" : `${wf.def.name} · VENCEDOR`;
    }

    if (ev.done) {
      this.active = false;
    }

    return {
      pos,
      look,
      fov,
      beat: ev.beat,
      timeScale: ev.timeScale,
      dofStrength: ev.dofStrength,
      dofFocusDist,
      dofFocusRange,
      speedLines: ev.speedLines,
      impactTrigger,
      shakeBurst,
      label,
    };
  }
}
