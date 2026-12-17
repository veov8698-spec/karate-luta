// 10 Cinematic Walk-In Entrance Camera Approaches (Clean Natural Walk -> Grounded Karate Stance)
// - Removes ALL arm-raising, arm-folding, bowing, warm-up punches, and knee-lifting pre-match gestures
// - Both fighters walk calmly and naturally toward the center while the camera smoothly approaches / dollies in
// - Upon arrival, each fighter settles directly into their own distinct grounded Karate Kamae (ZERO knee lift!)
// - Pure camera/interpolation evaluator is decoupled for unit testing (cutscenes.test.ts)
import * as THREE from "three";
import type { Fighter } from "./match";
import { applyAnatomicalDeltas } from "./combatReactions";
import { computeKarateStancePose } from "./adaptiveStance";

export type CutsceneId =
  | "face_reveal"
  | "arena_walkin"
  | "fist_clench"
  | "kimono_adjust"
  | "kata_bow"
  | "footstep_march"
  | "eye_focus"
  | "lateral_orbit"
  | "intense_prep"
  | "dual_showdown";

export interface CutsceneDef {
  id: CutsceneId;
  index: number; // 1..10
  title: string;
  subtitle: string;
  duration: number; // seconds (3.8 .. 4.8s)
  focusFighter: 0 | 1 | "both";
}

export const CUTSCENES: CutsceneDef[] = [
  {
    id: "face_reveal",
    index: 1,
    title: "01 · Aproximação Frontal",
    subtitle: "Lutadores caminham ao centro enquanto a câmera se aproxima suavemente até a guarda",
    duration: 4.1,
    focusFighter: "both",
  },
  {
    id: "arena_walkin",
    index: 2,
    title: "02 · Entrada Ampla no Dojo",
    subtitle: "Plano aberto acompanhando a caminhada natural até a marca de combate",
    duration: 4.3,
    focusFighter: "both",
  },
  {
    id: "fist_clench",
    index: 3,
    title: "03 · Aproximação Baixa",
    subtitle: "Câmera baixa se aproxima acompanhando os passos firmes até a base de karate",
    duration: 4.1,
    focusFighter: "both",
  },
  {
    id: "kimono_adjust",
    index: 4,
    title: "04 · Travessia Diagonal",
    subtitle: "Travelling diagonal suave aproximando-se dos lutadores em caminhada",
    duration: 4.2,
    focusFighter: "both",
  },
  {
    id: "kata_bow",
    index: 5,
    title: "05 · Postura de Karate (Kamae)",
    subtitle: "Aproximação lateral suave culminando na base tradicional de cada lutador",
    duration: 4.2,
    focusFighter: "both",
  },
  {
    id: "footstep_march",
    index: 6,
    title: "06 · Passos no Tatame",
    subtitle: "Ângulo rasante no piso subindo suavemente conforme os lutadores assumem a guarda",
    duration: 4.3,
    focusFighter: "both",
  },
  {
    id: "eye_focus",
    index: 7,
    title: "07 · Encarada de Combate",
    subtitle: "Dolly-in contínuo fechando o enquadramento sobre o confronto iminente",
    duration: 4.0,
    focusFighter: "both",
  },
  {
    id: "lateral_orbit",
    index: 8,
    title: "08 · Arco Orbital Suave",
    subtitle: "Curva lateral aproximando-se do centro enquanto ambos se posicionam",
    duration: 4.3,
    focusFighter: "both",
  },
  {
    id: "intense_prep",
    index: 9,
    title: "09 · Ângulo Heroico",
    subtitle: "Câmera baixa avança em linha suave até o enquadramento clássico de luta",
    duration: 4.1,
    focusFighter: "both",
  },
  {
    id: "dual_showdown",
    index: 10,
    title: "10 · Encontro Central",
    subtitle: "Vista ampla da arena aproximando-se dos dois lutadores caminhando ao centro",
    duration: 4.6,
    focusFighter: "both",
  },
];

/** Explicit list of clips allowed during pre-match intro choreography (strictly walk + grounded stance only!) */
export const INTRO_ALLOWED_MOTION_CLIPS = [
  "MOVE_FORWARD",
  "IDLE_KYOKUSHIN",
  "IDLE_ICHIGEKI",
  "IDLE_IRONWALL",
  "IDLE_AGGRESSIVE",
  "IDLE_AGILE",
] as const;

export interface CameraShot {
  pos: [number, number, number];
  look: [number, number, number];
  fov: number;
  speedLines: number;
}

function easeInOutCubic(t: number): number {
  const x = Math.max(0, Math.min(1, t));
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / Math.max(1e-5, edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function lerp3(a: [number, number, number], b: [number, number, number], t: number): [number, number, number] {
  return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
}

/**
 * Pure camera choreography evaluator for all 10 pre-match walk-in camera approaches.
 * Every variant smoothly approaches / dollies IN from a wider view as the fighters walk calmly toward center,
 * then settles seamlessly into exact combat framing at u=1 (zero camera pops or harsh cuts).
 */
export function evaluateCutsceneCamera(
  id: CutsceneId,
  uRaw: number,
  p1X: number,
  p2X: number,
): CameraShot {
  const u = Math.max(0, Math.min(1, uRaw));
  const midX = (p1X + p2X) * 0.5;
  const fightEnd: CameraShot = {
    pos: [midX, 1.32, 4.45],
    look: [midX, 1.04, 0],
    fov: 29,
    speedLines: 0,
  };

  // Final 18% smoothly eases into exact gameplay camera framing (seamless zero-jump handoff!)
  const settle = u > 0.82 ? easeInOutCubic((u - 0.82) / 0.18) : 0;
  const t = Math.min(1, u / 0.82);
  const e = easeInOutCubic(t);

  let shot: CameraShot;

  switch (id) {
    case "face_reveal": {
      // Smooth central dolly-in from wide dojo establishing shot into close combat face-off
      shot = {
        pos: lerp3([midX, 1.62, 7.2], [midX, 1.34, 4.35], e),
        look: lerp3([midX, 1.18, 0], [midX, 1.06, 0], e),
        fov: lerp(34, 29, e),
        speedLines: 0,
      };
      break;
    }
    case "arena_walkin": {
      // Wide elevated dojo vista smoothly descending and approaching the advancing fighters
      shot = {
        pos: lerp3([midX - 1.2, 2.25, 7.6], [midX, 1.34, 4.45], e),
        look: lerp3([midX - 0.35, 1.22, -0.3], [midX, 1.05, 0], e),
        fov: lerp(35, 29, e),
        speedLines: 0,
      };
      break;
    }
    case "fist_clench": {
      // Low grounded approach gliding inward toward the fighters as they arrive and assume kamae
      shot = {
        pos: lerp3([midX + 0.85, 0.84, 6.4], [midX, 1.28, 4.30], e),
        look: lerp3([midX, 0.96, 0], [midX, 1.06, 0], e),
        fov: lerp(32, 29, e),
        speedLines: 0,
      };
      break;
    }
    case "kimono_adjust": {
      // Gentle right-to-center diagonal approach framing both fighters walking toward center
      shot = {
        pos: lerp3([midX + 1.85, 1.48, 6.7], [midX + 0.12, 1.32, 4.40], e),
        look: lerp3([midX + 0.25, 1.10, 0], [midX, 1.05, 0], e),
        fov: lerp(33, 29, e),
        speedLines: 0,
      };
      break;
    }
    case "kata_bow": {
      // Smooth slight lateral arc moving closer into classic side-profile karate stance framing
      const ang = lerp(-0.46, 0.04, e);
      const rad = lerp(6.5, 4.42, e);
      shot = {
        pos: [midX + Math.sin(ang) * rad, lerp(1.42, 1.32, e), Math.cos(ang) * rad],
        look: [midX, lerp(1.10, 1.05, e), 0],
        fov: lerp(33, 29, e),
        speedLines: 0,
      };
      break;
    }
    case "footstep_march": {
      // Low ankle-level approach tracking the calm footsteps, rising smoothly into full-body stance
      shot = {
        pos: lerp3([midX - 0.95, 0.56, 6.2], [midX, 1.30, 4.40], e),
        look: lerp3([midX - 0.15, 0.55, 0], [midX, 1.05, 0], e),
        fov: lerp(32, 29, e),
        speedLines: 0,
      };
      break;
    }
    case "eye_focus": {
      // Direct straight-in dolly tightening gently onto the fighters as they lock eyes in stance
      shot = {
        pos: lerp3([midX, 1.44, 6.8], [midX, 1.32, 4.25], e),
        look: lerp3([midX, 1.24, 0], [midX, 1.06, 0], e),
        fov: lerp(33, 28.5, e),
        speedLines: 0,
      };
      break;
    }
    case "lateral_orbit": {
      // Sweeping orbital approach from +38° down to 0° while closing distance smoothly
      const ang = lerp(0.58, -0.02, e);
      const rad = lerp(6.6, 4.45, e);
      shot = {
        pos: [midX + Math.sin(ang) * rad, lerp(1.52, 1.32, e), Math.cos(ang) * rad],
        look: [midX, lerp(1.12, 1.05, e), 0],
        fov: lerp(33, 29, e),
        speedLines: 0,
      };
      break;
    }
    case "intense_prep": {
      // Slight low-angle hero approach gliding inward from left diagonal
      shot = {
        pos: lerp3([midX - 1.55, 1.02, 6.5], [midX - 0.08, 1.30, 4.38], e),
        look: lerp3([midX - 0.12, 1.12, 0], [midX, 1.05, 0], e),
        fov: lerp(33, 29, e),
        speedLines: 0,
      };
      break;
    }
    case "dual_showdown":
    default: {
      // Grand arena establishing vista smoothly dollying straight into the dual center stance
      shot = {
        pos: lerp3([midX, 2.35, 8.4], [midX, 1.34, 4.45], e),
        look: lerp3([midX, 1.32, -0.6], [midX, 1.04, 0], e),
        fov: lerp(36, 29, e),
        speedLines: 0,
      };
      break;
    }
  }

  if (settle > 0) {
    return {
      pos: lerp3(shot.pos, fightEnd.pos, settle),
      look: lerp3(shot.look, fightEnd.look, settle),
      fov: lerp(shot.fov, fightEnd.fov, settle),
      speedLines: 0,
    };
  }
  return shot;
}

/** Smart non-repeating cutscene selector that honors character personality while cycling through all 10 approaches */
export class CutscenePicker {
  private history: CutsceneId[] = [];

  pick(preferred: string[], forcedId?: CutsceneId | "auto"): CutsceneDef {
    if (forcedId && forcedId !== "auto") {
      const found = CUTSCENES.find((c) => c.id === forcedId);
      if (found) return found;
    }
    const recent = new Set(this.history.slice(-4));
    for (const pid of preferred) {
      if (!recent.has(pid as CutsceneId)) {
        const found = CUTSCENES.find((c) => c.id === pid);
        if (found) {
          this.history.push(found.id);
          return found;
        }
      }
    }
    const unseen = CUTSCENES.filter((c) => !recent.has(c.id));
    const pool = unseen.length > 0 ? unseen : CUTSCENES;
    const chosen = pool[this.history.length % pool.length];
    this.history.push(chosen.id);
    return chosen;
  }
}

/**
 * Runtime Pre-Match Walk-In Cutscene Director:
 * - Fighters ALWAYS walk calmly and naturally toward the center (`MOVE_FORWARD`, NO arm-raising, NO knee-lifting!)
 * - Camera approaches smoothly from a wider shot into combat framing
 * - On arrival, each fighter blends smoothly into their own unique grounded Karate fighting stance!
 */
export class IntroCutsceneDirector {
  active = false;
  current: CutsceneDef | null = null;
  elapsed = 0;
  private picker = new CutscenePicker();
  private beatFlags = new Set<string>();
  private startX: [number, number] = [-0.85, 0.85];
  private walkDist = 1.55;

  start(
    fighters: [Fighter, Fighter],
    forcedId: CutsceneId | "auto" = "auto",
    onStart?: (def: CutsceneDef) => void,
  ): CutsceneDef {
    const chosen = this.picker.pick(fighters[0].def.preferredCutscenes, forcedId);
    this.current = chosen;
    this.elapsed = 0;
    this.active = true;
    this.beatFlags.clear();
    this.startX = [fighters[0].x, fighters[1].x];

    const [p1, p2] = fighters;
    p1.x = this.startX[0] - this.walkDist;
    p2.x = this.startX[1] + this.walkDist;
    p1.y = 0;
    p2.y = 0;
    p1.face = 1;
    p2.face = -1;
    p1.pelvisDrop = 0;
    p2.pelvisDrop = 0;

    // Both fighters walk calmly forward toward center — ZERO folded arms, ZERO bows, ZERO raised knees/arms!
    for (const f of fighters) {
      f.ch.cloth.setExpression("focus");
      f.ch.play("MOVE_FORWARD", { loop: true, fade: 0.06, rate: 1.12, restart: true });
      applyAnatomicalDeltas(f.ch.rig.bones, f.face, []);
    }

    onStart?.(chosen);
    return chosen;
  }

  skip(fighters: [Fighter, Fighter]) {
    if (!this.active) return;
    this.finish(fighters);
  }

  private finish(fighters: [Fighter, Fighter]) {
    this.active = false;
    fighters[0].x = this.startX[0];
    fighters[1].x = this.startX[1];
    fighters.forEach((f) => {
      f.ch.cloth.setExpression("focus");
      f.ch.play(f.def.idleAnim, { loop: true, fade: 0.18, rate: f.def.idleRate });
      const stancePose = computeKarateStancePose(f.def.stanceStyle, f.stance, this.elapsed, {
        state: "idle",
        weight: 1,
      });
      applyAnatomicalDeltas(f.ch.rig.bones, f.face, stancePose.deltas);
      f.pelvisDrop = THREE.MathUtils.clamp(stancePose.pelvisDrop, -0.09, 0);
    });
  }

  private once(key: string, fn: () => void) {
    if (this.beatFlags.has(key)) return;
    this.beatFlags.add(key);
    fn();
  }

  /**
   * Advances calm walk-in entrance toward center and settles each fighter into their distinct grounded Karate stance.
   */
  update(fighters: [Fighter, Fighter], dt: number): CameraShot | null {
    if (!this.active || !this.current) return null;

    this.elapsed += dt;
    const def = this.current;
    const u = Math.min(1, this.elapsed / def.duration);
    const [p1, p2] = fighters;

    // Walk phase: 0.00 -> 0.64 (fighters arrive slightly staggered by 0.04 so they don't look like mirrored robots!)
    const walkEnd1 = 0.62;
    const walkEnd2 = 0.66;

    const k1 = easeInOutCubic(Math.min(1, u / walkEnd1));
    const k2 = easeInOutCubic(Math.min(1, u / walkEnd2));

    const prevX1 = p1.x;
    const prevX2 = p2.x;
    p1.x = lerp(this.startX[0] - this.walkDist, this.startX[0], k1);
    p2.x = lerp(this.startX[1] + this.walkDist, this.startX[1], k2);

    // Sync walk playback rate to real ground speed so feet NEVER skate!
    if (dt > 0.0005) {
      if (u < walkEnd1 && p1.ch.cur && p1.ch.curName === "MOVE_FORWARD") {
        const v1 = Math.abs(p1.x - prevX1) / dt;
        p1.ch.cur.timeScale = THREE.MathUtils.clamp(v1 * 1.48, 0.55, 1.55);
      }
      if (u < walkEnd2 && p2.ch.cur && p2.ch.curName === "MOVE_FORWARD") {
        const v2 = Math.abs(p2.x - prevX2) / dt;
        p2.ch.cur.timeScale = THREE.MathUtils.clamp(v2 * 1.48, 0.55, 1.55);
      }
    }

    // Smoothly transition into each fighter's own distinct grounded Karate fighting stance (NO knee lift!)
    if (u >= walkEnd1) {
      this.once("p1_kamae", () => {
        p1.ch.play(p1.def.idleAnim, { loop: true, fade: 0.24, rate: p1.def.idleRate });
        p1.ch.cloth.pulse(0.08, 0.02, 0.03);
      });
    }
    if (u >= walkEnd2) {
      this.once("p2_kamae", () => {
        p2.ch.play(p2.def.idleAnim, { loop: true, fade: 0.24, rate: p2.def.idleRate });
        p2.ch.cloth.pulse(-0.08, 0.02, -0.03);
      });
    }

    // Apply each fighter's distinct grounded Karate stance overlay cleanly as they settle into fighting base!
    const w1 = smoothstep(walkEnd1 - 0.02, walkEnd1 + 0.16, u);
    const w2 = smoothstep(walkEnd2 - 0.02, walkEnd2 + 0.16, u);
    for (let i = 0; i < 2; i++) {
      const f = fighters[i];
      const sw = i === 0 ? w1 : w2;
      if (sw > 0.01) {
        const pose = computeKarateStancePose(f.def.stanceStyle, f.stance, this.elapsed, {
          state: "idle",
          weight: sw,
        });
        applyAnatomicalDeltas(f.ch.rig.bones, f.face, pose.deltas);
        f.pelvisDrop = THREE.MathUtils.clamp(pose.pelvisDrop, -0.09, 0);
      } else {
        applyAnatomicalDeltas(f.ch.rig.bones, f.face, []);
        f.pelvisDrop = 0;
      }
    }

    const shot = evaluateCutsceneCamera(def.id, u, p1.x, p2.x);

    if (this.elapsed >= def.duration) {
      this.finish(fighters);
    }

    return shot;
  }
}
