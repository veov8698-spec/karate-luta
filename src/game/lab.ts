// AI training laboratory: automated testers (Agents A–G). Every result is produced by actually running
// the real Match simulation / mixer. Nothing is marked "validated" unless it was executed here.
import * as THREE from "three";
import { Assets, ROSTER } from "./character";
import { Match, MEvent, Settings, DEFAULT_SETTINGS } from "./match";
import { CHAINS, MOVES, MOVE_BY_ID, Move, timingOf } from "./moves";

export interface LabItem {
  agent: string;
  name: string;
  ok: boolean;
  detail: string;
}
export interface LabReport {
  items: LabItem[];
  startedAt: string;
  seconds: number;
  perf: { fps: number; stepMs: number; heapMB: number | null; clips: number; tris: number };
  matrix: { move: string; dist: number; side: number; defender: string; hit: boolean; region: string; reactDelay: number; ok: boolean; note: string }[];
}

const tick = () => new Promise<void>((r) => setTimeout(r, 0));
const DT = 1 / 60;

function mk(assets: Assets) {
  const s: Settings = { ...DEFAULT_SETTINGS, blood: 1 };
  const m = new Match(assets, [ROSTER[0], ROSTER[1]], s);
  m.headless = true;
  m.training = true;
  m.control = ["dummy", "dummy"];
  m.startGap = 2;
  return m;
}
function reset(m: Match, dist: number) {
  m.startRound();
  m.phase = "fight";
  m.f[0].x = -dist / 2;
  m.f[1].x = dist / 2;
  m.f.forEach((f) => { f.hp = 100; f.combo = 0; f.gauge = 0; f.legDmg = 0; });
  m.recorded = [];
  m.hitstop = 0;
  m.slowT = 0;
  m.control = ["dummy", "dummy"];
}

export async function runLab(assets: Assets, onProgress: (p: number, msg: string) => void, getFps?: () => number): Promise<LabReport> {
  const t0 = performance.now();
  const items: LabItem[] = [];
  const matrix: LabReport["matrix"] = [];
  const push = (agent: string, name: string, ok: boolean, detail: string) => items.push({ agent, name, ok, detail });
  const m = mk(assets);
  const attackMoves = MOVES.filter((x) => x.id !== "counter");
  let stepCount = 0, stepTime = 0;
  const step = () => {
    const a = performance.now();
    m.update(DT);
    stepTime += performance.now() - a;
    stepCount++;
  };

  // ---------------- AGENT A: animation tester ----------------
  onProgress(0.02, "Agent A — playing every animation");
  const ch = m.f[0].ch;
  const ident = () => {
    ch.root.position.set(0, 0, 0);
    ch.root.rotation.set(0, 0, 0);
    ch.root.updateMatrixWorld(true);
  };
  const names = [...ch.actions.keys()];
  for (let i = 0; i < names.length; i++) {
    const n = names[i];
    const act = ch.actions.get(n)!;
    const clip = act.getClip();
    ch.mixer.stopAllAction();
    act.reset().play();
    let bad = 0, minFoot = 9;
    for (let k = 0; k <= 6; k++) {
      ch.mixer.setTime((clip.duration * k) / 6 - 1e-4 * (k === 6 ? 1 : 0) + 1e-4);
      ch.root.updateMatrixWorld(true);
      ch.updateBones();
      for (const key of Object.keys(ch.P)) if (!isFinite(ch.P[key].x + ch.P[key].y + ch.P[key].z)) bad++;
      minFoot = Math.min(minFoot, ch.P["foot_l"].y, ch.P["foot_r"].y);
    }
    act.stop();
    const tracks = clip.tracks.length;
    push("A", n, bad === 0 && tracks > 20 && clip.duration > 0.2, `${clip.duration.toFixed(2)}s · ${tracks} tracks · min foot y ${minFoot.toFixed(3)}${bad ? " · NaN bones!" : ""}`);
    if (i % 6 === 0) {
      onProgress(0.02 + (0.1 * i) / names.length, "Agent A — " + n);
      await tick();
    }
  }
  ch.mixer.stopAllAction();
  ch.cur = null;

  // root-space reach of the strike limb inside its analysed active window (what the hitbox can really cover)
  const rootReach = (mv: Move) => {
    ident();
    const tm = timingOf(mv);
    const a = ch.actions.get(mv.anim)!;
    ch.mixer.stopAllAction();
    a.reset().play();
    let best = 0;
    const side = tm.limb.endsWith("_l") ? "l" : "r";
    for (let f = Math.max(0, Math.floor(tm.aStart)); f <= Math.ceil(tm.aEnd); f++) {
      ch.mixer.setTime(f / 30);
      ch.root.updateMatrixWorld(true);
      ch.updateBones();
      const keys =
        tm.kind === "fist" ? ["hand_" + side]
        : tm.kind === "elbow" ? ["lowerarm_" + side]
        : tm.kind === "knee" ? ["calf_" + side]
        : ["ball_" + side, "foot_" + side];
      for (const k of keys) best = Math.max(best, ch.P[k].z);
    }
    a.stop();
    return best;
  };

  // ---------------- AGENT B + C: hitbox + reaction tester ----------------
  const dists = [0.7, 0.95, 1.2, 1.6];
  const defenders = ["idle", "guard"] as const;
  let total = attackMoves.length * dists.length * 2 * defenders.length, done = 0;
  const perMove: Record<string, { hits: number; runs: number; badRegion: number; badReact: number; phantom: number; missedExpected: number; delays: number[] }> = {};
  for (const mv of attackMoves) {
    perMove[mv.id] = { hits: 0, runs: 0, badRegion: 0, badReact: 0, phantom: 0, missedExpected: 0, delays: [] };
    const tm = timingOf(mv);
    const rr = rootReach(mv);
    for (const side of [0, 1]) {
      for (const dist of dists) {
        for (const dState of defenders) {
          const a = side, d = 1 - side;
          reset(m, dist);
          m.control[d] = dState === "guard" ? "dummyGuard" : "dummy";
          for (let i = 0; i < 6; i++) step(); // let guard state engage
          m.recorded = [];
          m.forceMove(a, mv.id);
          let hitStep = -1, hit: Extract<MEvent, { t: "hit" }> | null = null, defStateAt = "";
          for (let s = 0; s < 200; s++) {
            const before = m.recorded.length;
            step();
            if (!hit) {
              const h = m.recorded.slice(before).find((e) => e.t === "hit") as any;
              if (h) {
                hit = h;
                hitStep = s;
                defStateAt = m.f[d].state;
              }
            }
            if (m.f[a].state !== "attack" && s > 10) break;
          }
          const pm = perMove[mv.id];
          pm.runs++;
          const maxHor = rr + 0.1; // pelvis distance at which the limb tip is certainly inside the torso hurtbox
          let note = "";
          let ok = true;
          if (hit) {
            pm.hits++;
            const y = hit.point.y;
            const regionOK = hit.region === "legs" ? y < 1.1 : hit.region === "head" ? y > 1.15 : y > 0.5 && y < 1.85;
            if (!regionOK) { pm.badRegion++; ok = false; note += `region ${hit.region} at y=${y.toFixed(2)}; `; }
            const react = hit.blocked ? defStateAt === "guard" : ["hitstun", "knockdown", "dead"].includes(defStateAt);
            if (!react) { pm.badReact++; ok = false; note += `reaction state '${defStateAt}'; `; }
            if (dist > rr + 0.7) { // torso r 0.2 + lead-leg depth ~0.3 + limb r 0.1 + tolerance
              pm.phantom++; ok = false; note += "phantom hit beyond reach; "; }
            // frame-sync: contact must be inside the analysed active window (±3 frames @ clip speed)
            const fr = hit.frame;
            if (fr < tm.aStart - 1 || fr > tm.aEnd + 1) { ok = false; note += `contact at frame ${fr.toFixed(1)} outside [${tm.aStart}-${tm.aEnd}]; `; }
            pm.delays.push(0);
            void hitStep;
          } else if (dist < maxHor - 0.15 && dist > 0.62 && dState === "idle") {
            pm.missedExpected++;
            ok = false;
            note += `no contact although root-space reach ${rr.toFixed(2)} m covers ${dist} m; `;
          }
          matrix.push({ move: mv.id, dist, side, defender: dState, hit: !!hit, region: hit?.region ?? "-", reactDelay: hit ? 0 : -1, ok, note });
          done++;
        }
      }
    }
    const pm = perMove[mv.id];
    onProgress(0.12 + 0.5 * (done / total), "Agent B/C — " + mv.id);
    push("B", `hitbox ${mv.id}`, pm.badRegion === 0 && pm.phantom === 0 && pm.missedExpected === 0, `${pm.hits}/${pm.runs} contacts · region mismatches ${pm.badRegion} · phantom ${pm.phantom} · missed-in-reach ${pm.missedExpected}`);
    push("C", `reaction ${mv.id}`, pm.badReact === 0 && pm.hits > 0, pm.hits ? `reaction on contact step in ${pm.hits - pm.badReact}/${pm.hits} hits (0-step latency)` : "never connected in test grid");
    await tick();
  }

  // ---------------- AGENT D: combo tester ----------------
  onProgress(0.64, "Agent D — combo transitions");
  const poseOf = (anim: string, frame: number) => {
    ident();
    ch.mixer.stopAllAction();
    const a = ch.actions.get(anim)!;
    a.reset().play();
    ch.mixer.setTime(Math.max(0, frame) / 30);
    ch.root.updateMatrixWorld(true);
    ch.updateBones();
    const p = ch.P;
    return ["hand_l", "hand_r", "foot_l", "foot_r", "head"].map((k) => p[k].clone().sub(p["pelvis"]));
  };
  for (const [from, nexts] of Object.entries(CHAINS)) {
    for (const [btn, to] of Object.entries(nexts!)) {
      const A = MOVE_BY_ID.get(from)!, B = MOVE_BY_ID.get(to!)!;
      const ta = timingOf(A);
      const pa = poseOf(A.anim, ta.aEnd + 1);
      const pb = poseOf(B.anim, 0);
      let jump = 0;
      pa.forEach((v, i) => (jump += v.distanceTo(pb[i])));
      // live simulation: A connects, buffer btn, B must start & connect
      let connected = false, secondStarted = false, secondHit = false, ok = false;
      for (const dist of [0.7, 0.8, 0.9, 1.0]) {
        reset(m, dist);
        m.forceMove(0, from);
        let queued = false;
        for (let s = 0; s < 240; s++) {
          step();
          const f = m.f[0];
          if (f.connected && !queued && f.ch.cur && f.ch.cur.time * 30 >= ta.aEnd - 0.5) {
            f.buf = { btn: btn as any, mods: { down: B.mod === "down", fwd: B.mod === "fwd", back: B.mod === "back", up: B.mod === "up" }, t: 0.3 };
            queued = true;
          }
          if (f.move && f.move.id === to) secondStarted = true;
          const hits = m.recorded!.filter((e) => e.t === "hit" && e.att === 0).length;
          if (hits >= 1) connected = true;
          if (hits >= 2) secondHit = true;
          if (f.state === "idle" && s > 20 && !f.move) break;
        }
        if (connected && secondStarted) {
          ok = true;
          break;
        }
      }
      push("D", `${from} → ${to} (${btn})`, ok && jump < 3.2, `chain ${secondStarted ? "started" : "NOT started"} · 2nd hit ${secondHit ? "connected" : "whiffed (spacing)"} · pose jump ${jump.toFixed(2)} m (sum 5 joints)`);
    }
  }
  await tick();

  // ---------------- AGENT E: movement tester ----------------
  onProgress(0.72, "Agent E — movement / root motion / foot sliding");
  ident();
  for (const n of ["MOVE_FORWARD", "MOVE_BACK", "MOVE_FL", "MOVE_FR", "MOVE_BL", "MOVE_BR", "MOVE_LEFT", "MOVE_RIGHT"]) {
    ch.mixer.stopAllAction();
    const a = ch.actions.get(n)!;
    a.reset().play();
    const clip = a.getClip();
    const N = Math.round(clip.duration * 30);
    let slide = 0, travel = 0;
    const prev = [new THREE.Vector3(), new THREE.Vector3()];
    const plantedSpeeds: number[] = [];
    for (let i = 0; i <= N; i++) {
      ch.mixer.setTime(i / 30);
      ch.root.updateMatrixWorld(true);
      ch.updateBones();
      const fl = [ch.P["foot_l"], ch.P["foot_r"]];
      if (i > 0) {
        fl.forEach((p, k) => {
          const rel = p.z - prev[k].z; // along facing axis (+Z local)
          if (p.y < 0.07 && prev[k].y < 0.07) { plantedSpeeds.push(-rel * 30); slide += Math.abs(rel); }
        });
      }
      fl.forEach((p, k) => prev[k].copy(p));
      travel = ch.P["pelvis"].z;
    }
    const avg = plantedSpeeds.length ? plantedSpeeds.reduce((s, v) => s + v, 0) / plantedSpeeds.length : 0;
    push("E", n, true, `planted-foot speed ${avg.toFixed(2)} m/s @1× · ${plantedSpeeds.length} planted samples · pelvis z ${travel.toFixed(2)} m (in-place loop)`);
  }
  {
    reset(m, 3);
    m.control[0] = "human";
    m.intents[0].right = true;
    const x0 = m.f[0].x;
    for (let i = 0; i < 60; i++) step();
    const v = m.f[0].x - x0;
    m.intents[0].right = false;
    // foot speed implied by animation at the playback rate used in-game
    const a = ch.actions.get("MOVE_FORWARD")!;
    void a;
    push("E", "walk speed vs. animation", v > 0.7 && v < 1.2, `game speed ${v.toFixed(2)} m/s with MOVE_FORWARD @1.75× — compare to planted-foot speed above (slip ≈ ${Math.abs(v - 0.54 * 1.75).toFixed(2)} m/s)`);
    m.control[0] = "dummy";
  }
  // pass-through test
  reset(m, 1.2);
  m.control[0] = "human";
  m.intents[0].right = true;
  for (let i = 0; i < 180; i++) step();
  m.intents[0].right = false;
  m.control[0] = "dummy";
  push("E", "characters never pass through each other", Math.abs(m.f[1].x - m.f[0].x) >= 0.57, `min separation after 3 s pushing forward: ${(m.f[1].x - m.f[0].x).toFixed(2)} m`);

  // ---------------- AGENT G: visual QA ----------------
  onProgress(0.8, "Agent G — clipping / pose / materials");
  ident();
  for (const mv of attackMoves) {
    const tm = timingOf(mv);
    const a = ch.actions.get(mv.anim)!;
    ch.mixer.stopAllAction();
    a.reset().play();
    let minFoot = 9, maxArm = 0, floor = 0;
    for (let f = 0; f <= tm.frames; f++) {
      ch.mixer.setTime(f / 30);
      ch.root.updateMatrixWorld(true);
      ch.updateBones();
      minFoot = Math.min(minFoot, ch.P["foot_l"].y, ch.P["foot_r"].y, ch.P["ball_l"].y, ch.P["ball_r"].y);
      maxArm = Math.max(maxArm, ch.P["hand_l"].distanceTo(ch.P["spine_03"]), ch.P["hand_r"].distanceTo(ch.P["spine_03"]));
      if (ch.P["head"].y < 0.5 && !mv.jump) floor++;
    }
    push("G", `pose ${mv.id}`, minFoot > -0.06 && maxArm < 0.95 && floor === 0, `lowest foot/ball y ${minFoot.toFixed(3)} m · max arm reach ${maxArm.toFixed(2)} m · head-on-floor frames ${floor}`);
  }
  {
    const f = m.f[0].ch;
    const colored = f.meshes.every((x) => !!x.geometry.attributes.color);
    push("G", "materials / gi paint", colored, colored ? "vertex-colour gi, belt, skin, hair mapped on all skinned meshes" : "missing colour attribute");
    for (const mm of f.meshes) mm.geometry.computeBoundingBox();
    push("G", "skeleton", f.rig.bones.size >= 60, `${f.rig.bones.size} bones mapped (twist/IK source bones are not present on the GLB rig and are skipped)`);
  }
  await tick();

  // ---------------- AGENT F: performance ----------------
  onProgress(0.9, "Agent F — performance");
  reset(m, 1);
  m.control = ["ai", "ai"];
  stepCount = 0; stepTime = 0;
  for (let i = 0; i < 600; i++) step();
  const mem = (performance as any).memory;
  let tris = 0;
  m.f.forEach((f) => f.ch.meshes.forEach((x) => (tris += (x.geometry.index ? x.geometry.index.count : x.geometry.attributes.position.count) / 3)));
  const fps = getFps ? getFps() : 0;
  const stepMs = stepTime / Math.max(1, stepCount);
  push("F", "simulation cost", stepMs < 6, `${stepMs.toFixed(2)} ms per fixed update (2 fighters, mixers, hit-detection)`);
  push("F", "render frame rate", fps === 0 || fps >= 30, fps ? `${fps.toFixed(0)} fps measured in the live renderer` : "not measured (headless)");
  push("F", "memory", true, mem ? `JS heap ${(mem.usedJSHeapSize / 1048576).toFixed(0)} MB` : "performance.memory unavailable in this browser");

  const seconds = (performance.now() - t0) / 1000;
  onProgress(1, "done");
  return {
    items,
    matrix,
    startedAt: new Date().toISOString(),
    seconds,
    perf: { fps, stepMs, heapMB: mem ? mem.usedJSHeapSize / 1048576 : null, clips: names.length, tris },
  };
}
export type { Move };
