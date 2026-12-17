import { useCallback, useEffect, useRef, useState } from "react";
import { Pause, Play, RotateCcw, Volume2, VolumeX, Film, MapPin, Swords, Upload } from "lucide-react";
import p1Url from "./assets/p1.txt?inline";
import p2Url from "./assets/p2.txt?inline";
import binUrl from "./assets/anims.txt?inline";
import meta from "./assets/anims.json";
import REPORT from "./game/report.json";
import { Assets, buildAssets, importCustomModel3D, ROSTER } from "./game/character";
import { Control, Match, MEvent, Settings, DEFAULT_SETTINGS } from "./game/match";
import { COMBOS, MOVES, timingOf } from "./game/moves";
import { ACTIONS, ACTION_LABEL, InputManager, audio, keyName, loadSettings, saveSettings } from "./game/sys";
import { CinInfo, CutsceneStateInfo, View } from "./game/view";
import { LabReport, runLab } from "./game/lab";
import { ARENAS, ArenaId } from "./game/arenas";
import { CUTSCENES, CutsceneId } from "./game/cutscenes";
import { CameraBloodOverlay, LensBloodEvent } from "./components/CameraBloodOverlay";
import { Character } from "./game/character";
import { getLegTier } from "./game/legDamage";
import { applyLegImpact, evaluateLegDamageModifiers } from "./game/legDamage";
import { switchStanceTo, toggleStance } from "./game/adaptiveStance";
import { getHealthZone } from "./game/healthHud";

type Screen = "boot" | "menu" | "select" | "game" | "lab" | "settings" | "controls";
type Mode = "fight" | "training" | "ai";

const KEYSYM: Record<string, string> = { left: "←", right: "→", up: "↑", down: "↓" };

/** Bespoke sumi-e brushstroke Kyokushin Kanku-inspired emblem SVG */
function KyokushinEmblem({ className = "h-12 w-12" }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" fill="none" className={className} aria-hidden="true">
      <circle cx="32" cy="32" r="27" stroke="#dc2626" strokeWidth="3.2" strokeDasharray="132 16" strokeLinecap="round" />
      <circle cx="32" cy="32" r="19" stroke="#f5f0e6" strokeWidth="1.6" strokeOpacity="0.82" />
      <path d="M32 9 L36 22 L32 18 L28 22 Z" fill="#f5f0e6" />
      <path d="M32 55 L36 42 L32 46 L28 42 Z" fill="#f5f0e6" />
      <path d="M9 32 L22 28 L18 32 L22 36 Z" fill="#dc2626" />
      <path d="M55 32 L42 28 L46 32 L42 36 Z" fill="#dc2626" />
      <circle cx="32" cy="32" r="5.5" stroke="#dc2626" strokeWidth="2.4" fill="#0f0e0d" />
    </svg>
  );
}

const NavBtn = ({
  children,
  onClick,
  active,
  small,
  primary,
  dataStart,
}: {
  children: React.ReactNode;
  onClick?: () => void;
  active?: boolean;
  small?: boolean;
  primary?: boolean;
  dataStart?: boolean;
}) => (
  <button
    type="button"
    data-start={dataStart ? "true" : undefined}
    onClick={(e) => {
      (e.currentTarget as HTMLButtonElement).blur();
      audio.init();
      onClick?.();
    }}
    className={`font-display group relative text-left uppercase transition-all cursor-pointer ${
      primary
        ? "border-l-4 border-red-500 bg-red-700/95 px-7 py-3.5 text-2xl font-extrabold tracking-[0.22em] text-white shadow-lg hover:bg-red-600"
        : small
          ? `border-l-2 px-3 py-1.5 text-xs font-bold tracking-[0.18em] ${
              active
                ? "border-red-500 bg-red-700/85 text-white"
                : "border-white/25 bg-stone-950/80 text-stone-200 hover:border-red-500 hover:bg-stone-900 hover:text-white"
            }`
          : `border-l-2 px-6 py-2.5 text-xl font-bold tracking-[0.2em] ${
              active
                ? "border-red-500 bg-white/14 text-white"
                : "border-white/20 bg-stone-950/55 text-stone-200 hover:border-red-500 hover:bg-stone-900/80 hover:text-white"
            }`
    }`}
  >
    {children}
  </button>
);

const StatBar = ({ v, color }: { v: number; color: string }) => (
  <div className="h-2 bg-white/15">
    <div className={`h-full ${color}`} style={{ width: `${Math.min(100, v * 10)}%` }} />
  </div>
);

export default function App() {
  const [screen, setScreen] = useState<Screen>("boot");
  const [prog, setProg] = useState("Carregando modelos 3D e técnicas Kyokushin…");
  const [settings, setSettingsS] = useState<Settings>(loadSettings);
  const [muted, setMuted] = useState(false);
  const [sel, setSel] = useState<[number, number]>([0, 1]); // Sosai Oyama vs Francisco Filho
  const [focus, setFocus] = useState(0);
  const [arenaId, setArenaId] = useState<ArenaId>("testgrid");
  const [arenaStatus, setArenaStatus] = useState<string | null>(null);
  const [cutsceneChoice, setCutsceneChoice] = useState<CutsceneId | "auto">("auto");
  const [cutsceneInfo, setCutsceneInfo] = useState<CutsceneStateInfo>({ active: false, def: null, fighterName: "", progress: 0 });
  const [mode, setMode] = useState<Mode>("fight");
  const [paused, setPaused] = useState(false);
  const [matchWinner, setMatchWinner] = useState<number | null>(null);
  const [hud, setHud] = useState<any>(null);
  const [banner, setBanner] = useState("");
  const [koCaption, setKoCaption] = useState<string | null>(null);
  const [comboCaption, setComboCaption] = useState<string | null>(null);
  const [xr, setXr] = useState<(CinInfo & { id: number }) | null>(null);
  const [lensBlood, setLensBlood] = useState<LensBloodEvent | null>(null);
  const [bloodClearToken, setBloodClearToken] = useState(0);
  const [portraits, setPortraits] = useState<Record<string, string>>({});
  const [showSelectOptions, setShowSelectOptions] = useState(false);
  const [lastHit, setLastHit] = useState<{ n: number; dmg: number; label: string } | null>(null);
  const [lab, setLab] = useState<{ running: boolean; p: number; msg: string; rep: LabReport | null }>({ running: false, p: 0, msg: "", rep: null });
  const [labOpen, setLabOpen] = useState<string>("B");
  const [rebinding, setRebinding] = useState<string | null>(null);
  const [modelMsg, setModelMsg] = useState<string | null>(null);
  const [, force] = useState(0);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const view = useRef<View | null>(null);
  const assets = useRef<Assets | null>(null);
  const input = useRef<InputManager | null>(null);
  const match = useRef<Match | null>(null);
  const screenRef = useRef<Screen>("boot");
  screenRef.current = screen;
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const selRef = useRef(sel);
  selRef.current = sel;
  const cutsceneChoiceRef = useRef(cutsceneChoice);
  cutsceneChoiceRef.current = cutsceneChoice;

  const setSettings = (s: Settings) => {
    setSettingsS(s);
    saveSettings(s);
    audio.setVol(muted ? 0 : s.master, s.music, s.sfx);
    if (match.current) match.current.settings = s;
  };

  const toggleMute = useCallback(() => {
    setMuted((prev) => {
      const next = !prev;
      audio.setVol(next ? 0 : settingsRef.current.master, settingsRef.current.music, settingsRef.current.sfx);
      return next;
    });
  }, []);

  // Sync document.body.dataset.state for predictable UI / testing hooks
  useEffect(() => {
    if (screen === "game") {
      if (matchWinner !== null) document.body.dataset.state = "gameover";
      else if (paused) document.body.dataset.state = "paused";
      else document.body.dataset.state = "playing";
    } else {
      document.body.dataset.state = "title";
    }
  }, [screen, paused, matchWinner]);

  const showcase = useCallback(
    (f: number, s: [number, number], opts?: { mode?: "title" | "select"; walkIn?: 0 | 1 | "both" }) => {
      if (!assets.current || !view.current) return;
      const m = new Match(assets.current, [ROSTER[s[0]], ROSTER[s[1]]], settingsRef.current);
      m.control = ["dummy", "dummy"];
      match.current = m;
      view.current.setMatch(m);
      view.current.paused = false;
      view.current.showcase = { focus: f, mode: opts?.mode ?? (f < 0 ? "title" : "select") };
      view.current.tickHook = () => {
        if (!view.current?.isCutsceneActive() && !view.current?.koCinematic.active && !view.current?.comboCinematic.active) {
          m.phase = "intro";
          m.phaseT = 0;
        }
      };
      if (opts?.walkIn !== undefined) {
        view.current.triggerShowcaseWalkIn(opts.walkIn);
      }
    },
    [],
  );

  const captureAllPortraits = useCallback(() => {
    if (!assets.current || !view.current) return;
    const next: Record<string, string> = {};
    for (const def of ROSTER) {
      const ch = new Character(def, assets.current);
      // Use clean upright neutral pose so fists never block faces in MK11 roster tiles!
      if (def.modelKey === "p1" || def.modelKey === "p2") {
        ch.play("Idle_FoldArms_Loop", { loop: true, fade: 0.01, rate: 0 });
        ch.mixer.update(0.01);
      } else {
        ch.play(def.idleAnim, { loop: true, fade: 0.01, rate: 0 });
        ch.mixer.update(0.01);
      }
      const url = view.current.capturePortraitFromRoot(ch.root);
      if (url) next[def.id] = url;
    }
    setPortraits(next);
  }, []);

  const startGame = useCallback((md: Mode, opts?: { skipCutscene?: boolean }) => {
    if (!assets.current || !view.current) return;
    audio.init();
    audio.setVol(muted ? 0 : settingsRef.current.master, settingsRef.current.music, settingsRef.current.sfx);
    audio.startMusic();
    const s = selRef.current;
    const m = new Match(assets.current, [ROSTER[s[0]], ROSTER[s[1]]], settingsRef.current);
    m.training = md === "training";
    m.control = md === "ai" ? ["ai", "ai"] : ["human", "ai"];
    if (md === "training") m.control = ["human", "dummy"];
    match.current = m;
    view.current.setMatch(m);
    view.current.showcase = null;
    view.current.tickHook =
      md === "training"
        ? () => {
            for (const f of m.f) if (f.hp < 100 && f.state === "idle" && m.time % 2 < 0.02) f.hp = Math.min(100, f.hp + 25);
          }
        : md === "ai"
          ? () => {
              if (m.phase === "end") m.restartMatch();
            }
          : null;
    view.current.paused = false;
    input.current!.paused = false;
    setPaused(false);
    setMatchWinner(null);
    setKoCaption(null);
    setBloodClearToken((t) => t + 1);
    setMode(md);
    setScreen("game");
    setLastHit(null);
    setBanner("");

    if (!opts?.skipCutscene && md !== "training") {
      view.current.startIntroCutscene(cutsceneChoiceRef.current);
    } else if (opts?.skipCutscene) {
      // Instant fight ready when ?autostart=1 or quick rematch
      m.phase = "fight";
      m.phaseT = 0;
    }
  }, [muted]);

  const restartCurrentMatch = useCallback(() => {
    const m = match.current;
    if (!m || !view.current) return;
    view.current.skipIntroCutscene();
    view.current.stopKoFinisher();
    view.current.stopComboCinematic();
    m.restartMatch();
    view.current.paused = false;
    input.current!.paused = false;
    setPaused(false);
    setMatchWinner(null);
    setKoCaption(null);
    setComboCaption(null);
    setBloodClearToken((t) => t + 1);
    setBanner("");
    setLastHit(null);
    if (mode !== "training") {
      view.current.startIntroCutscene(cutsceneChoiceRef.current);
    }
  }, [mode]);

  const toMenu = useCallback((s: Screen = "menu") => {
    audio.stopMusic();
    view.current?.skipIntroCutscene();
    view.current?.stopKoFinisher();
    view.current?.stopComboCinematic();
    showcase(-1, selRef.current, { mode: "title" });
    if (view.current) view.current.paused = false;
    setPaused(false);
    setMatchWinner(null);
    setKoCaption(null);
    setComboCaption(null);
    setBloodClearToken((t) => t + 1);
    setXr(null);
    setBanner("");
    setScreen(s);
  }, [showcase]);

  // ---------------------------------------------------------------- boot
  useEffect(() => {
    let dead = false;
    (async () => {
      try {
        input.current = new InputManager();
        const get = async (u: string) => (await fetch(u)).arrayBuffer();
        setProg("Preparando lutadores e animações Kyokushin…");
        const [a, b, bin] = await Promise.all([get(p1Url), get(p2Url), get(binUrl)]);
        setProg("Carregando modelos 3D do repositório e rig UE4…");
        await new Promise((r) => setTimeout(r, 20));
        assets.current = await buildAssets({ p1: a, p2: b }, bin, meta as any, (msg) => {
          if (!dead) setProg(msg);
        });
        if (dead) return;

        const params = new URLSearchParams(window.location.search);
        const paramArena = params.get("arena") as ArenaId | null;
        const initialArena: ArenaId =
          paramArena === "testgrid" ||
          paramArena === "houshi" ||
          paramArena === "sanctuary" ||
          paramArena === "concrete" ||
          paramArena === "snow" ||
          paramArena === "tokyo"
            ? paramArena
            : "testgrid";
        setArenaId(initialArena);

        const v = new View(canvasRef.current!, initialArena);
        v.input = input.current;
        v.onArenaStatus = (msg) => setArenaStatus(msg);
        v.onCutsceneChange = (info) => setCutsceneInfo(info);
        v.onKoCaption = (cap) => setKoCaption(cap);
        v.onComboCaption = (cap) => setComboCaption(cap);
        v.onCin = (c) => {
          const id = Date.now();
          setXr({ ...c, id });
          setTimeout(() => setXr((x) => (x && x.id === id ? null : x)), Math.max(900, c.dur * 1000 * 0.95 + 250));
        };
        v.onLensBlood = (intensity) => {
          setLensBlood({ id: Date.now() + Math.random(), intensity });
        };
        v.onEvent = (e: MEvent) => {
          if (e.t === "round") {
            const label = e.text === "FIGHT!" ? "LUTAR!" : e.text;
            if (e.text !== "FIGHT!") setBloodClearToken((t) => t + 1);
            setBanner(label);
            setTimeout(() => setBanner(""), e.text === "FIGHT!" ? 850 : 1400);
          }
          if (e.t === "roundEnd") {
            setBanner(e.winner < 0 ? "EMPATE" : e.ko ? "NOCAUTE!" : "TEMPO ESGOTADO");
            setTimeout(() => setBanner(""), 2400);
          }
          if (e.t === "matchEnd") {
            // Let the 5-beat KO Finisher + Rack-Focus sequence finish cleanly before displaying the match-end modal!
            const delay = view.current?.koCinematic.active ? 7100 : 400;
            setTimeout(() => {
              setMatchWinner(e.winner);
              const winName = match.current?.f[e.winner]?.def.name ?? "VENCEDOR";
              setBanner(`${winName} VENCE`);
            }, delay);
          }
          if (e.t === "hit" && !e.blocked && e.att === 0) {
            const ribTag = e.ribBreak
              ? " · COSTELA FRATURADA!"
              : e.ribStreak && e.ribStreak > 0
                ? ` · COSTELA ${e.ribStreak}/3`
                : "";
            setLastHit({ n: e.combo, dmg: e.dmg, label: e.move.label + (e.counter ? " · CONTRA-GOLPE" : "") + ribTag });
          }
        };
        view.current = v;
        v.start();

        // Capture real 3D model headshot portraits for the MK11 central roster tiles!
        captureAllPortraits();

        // Expose lightweight debug hooks for deterministic Playwright verification
        (window as any).__karateDebug = {
          triggerKoFinisher: () => v.startKoFinisher(0, 1, true),
          seekKoBeat: (sec: number) => {
            if (!v.koCinematic.active) v.startKoFinisher(0, 1, true);
            v.koCinematic.elapsed = sec;
          },
          triggerComboCinematic: () => v.startComboCinematic(0),
          seekComboStep: (stepIdx: number, u?: number) => {
            const mCur = match.current;
            if (!mCur) return;
            if (!v.comboCinematic.active) v.startComboCinematic(0);
            v.comboCinematic.seekStep(mCur.f, stepIdx, u);
          },
          triggerXRayDemo: () => {
            const mCur = match.current;
            if (!mCur) return;
            const def = mCur.f[1];
            const pt = (def.ch.P["spine_03"] ?? def.ch.root.position.clone().setY(1.22)).clone();
            const dir = pt.clone().set(1, 0.1, 0).normalize();
            v.xray3d.trigger(def.ch, "torso", "spine_03", pt, dir, 3.0, 4);
          },
          splatBlood: (amt = 1.0) => v.onLensBlood(amt),
          stageGuardTest: (moveId: string) => {
            const mCur = match.current;
            if (!mCur) return;
            v.skipIntroCutscene();
            v.stopKoFinisher();
            v.stopComboCinematic();
            mCur.phase = "fight";
            mCur.hitstop = 0;
            mCur.slowT = 0;
            mCur.control = ["dummy", "dummyGuard"];
            const [att, def] = mCur.f;
            for (const f of [att, def]) {
              f.y = 0;
              f.vx = 0;
              f.vy = 0;
              f.pelvisDrop = 0;
              f.flinch.amp = 0;
              f.reaction.amp = 0;
              f.reaction.legBuckle = 0;
              f.reaction.staggerBack = 0;
              f.hitDone = false;
              f.connected = false;
              f.blocked = false;
              f.ch.play(f.def.idleAnim, { loop: true, fade: 0.01, rate: f.def.idleRate, restart: true });
            }
            att.x = -0.52;
            def.x = 0.52;
            att.face = 1;
            def.face = -1;
            def.state = "guard";
            def.defense.mode = "standing";
            def.defense.guardBlend = 1;
            def.defense.lowCheckT = 0;
            def.defense.punchParryT = 0;
            def.defense.heavyBraceT = 0;
            mCur.forceMove(0, moveId);
          },
          stageHeadKickTest: (moveId: string = "round") => {
            const mCur = match.current;
            if (!mCur) return;
            v.skipIntroCutscene();
            v.stopKoFinisher();
            v.stopComboCinematic();
            mCur.phase = "fight";
            mCur.hitstop = 0;
            mCur.slowT = 0;
            mCur.headSlowCd = 0;
            mCur.headSlowT = 0;
            mCur.control = ["dummy", "dummy"];
            const [att, def] = mCur.f;
            for (const f of [att, def]) {
              f.hp = f.def.hp;
              f.y = 0;
              f.z = 0;
              f.vx = 0;
              f.vy = 0;
              f.pelvisDrop = 0;
              f.flinch.amp = 0;
              f.reaction.amp = 0;
              f.reaction.legBuckle = 0;
              f.reaction.staggerBack = 0;
              f.hitDone = false;
              f.connected = false;
              f.blocked = false;
              f.state = "idle";
              f.ch.play(f.def.idleAnim, { loop: true, fade: 0.01, rate: f.def.idleRate, restart: true });
            }
            att.x = -0.52;
            def.x = 0.52;
            att.face = 1;
            def.face = -1;
            mCur.forceMove(0, moveId);
          },
          getMatchState: () => {
            const mCur = match.current;
            if (!mCur) return null;
            return {
              slowT: Number(mCur.slowT.toFixed(3)),
              headSlowT: Number(mCur.headSlowT.toFixed(3)),
              timeScale: Number(mCur.timeScale.toFixed(3)),
              p1State: mCur.f[0].state,
              p2State: mCur.f[1].state,
              p2Hp: Math.round(mCur.f[1].hp),
              p1Lead: mCur.f[0].stance.leadFoot,
              camMode: v.combatCam.mode,
              camDist: Number(v.combatCam.dist.toFixed(2)),
              camYaw: Number(v.combatCam.yaw.toFixed(3)),
            };
          },
          stepMatch: (steps = 1, dt = 1 / 60) => {
            const mCur = match.current;
            if (!mCur) return null;
            for (let i = 0; i < steps; i++) mCur.update(dt);
            return {
              slowT: Number(mCur.slowT.toFixed(3)),
              headSlowT: Number(mCur.headSlowT.toFixed(3)),
              timeScale: Number(mCur.timeScale.toFixed(3)),
              p1State: mCur.f[0].state,
              p2State: mCur.f[1].state,
              p2Hp: Math.round(mCur.f[1].hp),
              p1Lead: mCur.f[0].stance.leadFoot,
            };
          },
          stageIntroWalk: (cutsceneId: CutsceneId = "arena_walkin", seekSec?: number) => {
            startGame("fight", { skipCutscene: true });
            const mCur = match.current;
            if (!mCur) return;
            v.startIntroCutscene(cutsceneId);
            if (typeof seekSec === "number" && seekSec > 0) {
              v.cutscene.update(mCur.f, seekSec);
            }
          },
          stageStanceTest: (p1Idx: number, p2Idx: number) => {
            setSel([p1Idx, p2Idx]);
            selRef.current = [p1Idx, p2Idx];
            startGame("fight", { skipCutscene: true });
            const mCur = match.current;
            if (!mCur) return;
            mCur.control = ["human", "dummy"];
            mCur.phase = "fight";
            mCur.f[0].x = -0.82;
            mCur.f[1].x = 0.82;
            mCur.f[0].face = 1;
            mCur.f[1].face = -1;
          },
          stageAdaptiveCombo: () => {
            startGame("fight", { skipCutscene: true });
            const mCur = match.current;
            if (!mCur) return;
            mCur.control = ["dummy", "dummy"];
            mCur.phase = "fight";
            mCur.f[0].x = -0.50;
            mCur.f[1].x = 0.42;
            mCur.f[0].face = 1;
            mCur.f[1].face = -1;
            mCur.forceMove(0, "jab");
            setTimeout(() => {
              if (match.current === mCur) mCur.forceMove(0, "cross", { isChaining: true, adaptToStance: true });
            }, 240);
            setTimeout(() => {
              if (match.current === mCur) mCur.forceMove(0, "lowR", { isChaining: true, adaptToStance: false });
            }, 500);
          },
          stageLegDamageTest: (hits = 3) => {
            startGame("fight", { skipCutscene: true });
            const mCur = match.current;
            if (!mCur) return;
            mCur.control = ["dummy", "dummy"];
            mCur.phase = "fight";
            const [att, def] = mCur.f;
            att.x = -0.68;
            def.x = 0.68;
            att.face = 1;
            def.face = -1;
            for (let k = 0; k < hits; k++) {
              applyLegImpact(def.legs, "left", 2, { bone: "thigh_l", combo: k + 1, isHeavyLow: true });
            }
            def.legDmg = Math.max(def.legs.left, def.legs.right);
            const mods = evaluateLegDamageModifiers(def.legs, def.stance.leadFoot);
            if (mods.recommendSwitchTo) {
              switchStanceTo(def.stance, mods.recommendSwitchTo);
            }
            def.ch.stain("legs", 0.42, "bruise");
          },
          toggleP1Stance: () => {
            const mCur = match.current;
            if (!mCur) return null;
            return toggleStance(mCur.f[0].stance);
          },
          triggerAwakening: (who: 0 | 1 = 0, mode: "impact" | "sustained" = "sustained") => {
            if (!match.current || screenRef.current !== "game") {
              startGame("fight", { skipCutscene: true });
            }
            const mCur = match.current;
            if (!mCur) return null;
            v.skipIntroCutscene();
            v.stopKoFinisher();
            v.stopComboCinematic();
            v.xray3d.clear();
            v.vfx.resetRound();
            setBloodClearToken((t) => t + 1);
            mCur.phase = "fight";
            mCur.control = ["dummy", "dummy"];
            mCur.hitstop = 0;
            mCur.slowT = 0;
            mCur.f[0].x = -0.86;
            mCur.f[1].x = 0.86;
            mCur.f[0].y = 0;
            mCur.f[1].y = 0;
            mCur.f[0].vx = 0;
            mCur.f[1].vx = 0;
            mCur.f[0].face = 1;
            mCur.f[1].face = -1;
            mCur.triggerAwakening(who);
            const stepVfx = (steps: number, sustained: boolean) => {
              for (let k = 0; k < steps; k++) {
                mCur.update(1 / 60);
                v.awakeningVfx.update(
                  1 / 60,
                  mCur.time,
                  [0, 1].map((idx) => ({
                    pos: mCur.f[idx].ch.root.position.clone().setY(Math.max(0, mCur.f[idx].y)),
                    handL: mCur.f[idx].ch.P["hand_l"],
                    handR: mCur.f[idx].ch.P["hand_r"],
                    bones: mCur.f[idx].ch.P,
                    visuals: {
                      auraIntensity: idx === who ? (sustained ? 0.94 : 1.0) : 0,
                      burstIntensity: idx === who ? (sustained ? 0 : 0.92) : 0,
                      impactFrame: idx === who ? (sustained ? 0 : 0.85) : 0,
                      somberShading: idx === who ? 0.96 : 0,
                      fistSpiralIntensity: idx === who ? 1.0 : 0,
                      airDistortion: idx === who ? (sustained ? 0.56 : 0.95) : 0,
                      clothTurbulence: idx === who ? 0.92 : 0,
                      groundWindIntensity: idx === who ? 0.85 : 0,
                    },
                  })),
                  v.cam.position,
                );
              }
            };
            if (mode === "sustained") {
              mCur.hitstop = 0;
              mCur.slowT = 0;
              v.impactT = 0;
              v.waveT = 2.0;
              stepVfx(72, true);
            } else {
              mCur.hitstop = 0;
              stepVfx(5, false);
            }
            return {
              active: mCur.f[who].awakening.active,
              energy: Math.round(mCur.f[who].awakening.energy),
              elapsed: Number(mCur.f[who].awakening.elapsed.toFixed(2)),
            };
          },
          inspectComboCStep: (stepIdx: number, u?: number) => {
            if (!match.current || screenRef.current !== "game") {
              startGame("fight", { skipCutscene: true });
            }
            const mCur = match.current;
            if (!mCur) return null;
            v.skipIntroCutscene();
            v.stopKoFinisher();
            v.comboCinematic.seekStep(mCur.f, stepIdx, u);
            mCur.comboCinematicHold = true;
            const att = mCur.f[0];
            const cur = att.ch.cur;
            return {
              stepIndex: v.comboCinematic.stepIndex,
              curName: att.ch.curName,
              clipTime: cur ? Number(cur.time.toFixed(3)) : null,
              effectiveWeight: cur ? Number(cur.getEffectiveWeight().toFixed(3)) : 0,
              attY: Number(att.y.toFixed(3)),
              handR: att.ch.P["hand_r"] ? [Number(att.ch.P["hand_r"].x.toFixed(2)), Number(att.ch.P["hand_r"].y.toFixed(2))] : null,
              ballR: att.ch.P["ball_r"] ? [Number(att.ch.P["ball_r"].x.toFixed(2)), Number(att.ch.P["ball_r"].y.toFixed(2))] : null,
            };
          },
          testJumpSpinHeadKick: (guarding = false) => {
            if (!match.current || screenRef.current !== "game") {
              startGame("fight", { skipCutscene: true });
            }
            const mCur = match.current;
            if (!mCur) return null;
            v.skipIntroCutscene();
            v.stopKoFinisher();
            v.stopComboCinematic();
            v.awakeningVfx.reset();
            v.impactT = 0;
            v.waveT = 2.0;
            mCur.phase = "fight";
            mCur.hitstop = 0;
            mCur.slowT = 0;
            mCur.headSlowCd = 0;
            mCur.headSlowT = 0;
            mCur.control = ["dummy", guarding ? "dummyGuard" : "dummy"];
            const [att, def] = mCur.f;
            for (const f of [att, def]) {
              f.hp = f.def.hp;
              f.awakening.active = false;
              f.awakening.energy = 0;
              f.gauge = 0;
              f.ch.setAwakenedShading(0, 0);
              f.y = 0;
              f.z = 0;
              f.vx = 0;
              f.vy = 0;
              f.pelvisDrop = 0;
              f.flinch.amp = 0;
              f.reaction.amp = 0;
              f.hitDone = false;
              f.connected = false;
              f.blocked = false;
              f.state = "idle";
              f.ch.play(f.def.idleAnim, { loop: true, fade: 0.01, rate: f.def.idleRate, restart: true });
            }
            att.x = -0.88;
            def.x = 0.56;
            att.face = 1;
            def.face = -1;
            if (guarding) {
              // Step a few ticks so defender settles firmly into guard state before kick starts
              for (let k = 0; k < 6; k++) mCur.update(1 / 60);
            }
            const hits: Array<{ region: string; bone: string; blocked: boolean; dmg: number; frame: number }> = [];
            const prevRec = mCur.recorded;
            mCur.recorded = [];
            mCur.forceMove(0, "k540");
            for (let step = 0; step < 180; step++) {
              mCur.update(1 / 60);
              const evs = mCur.recorded;
              for (const ev of evs) {
                if (ev.t === "hit" && ev.att === 0) {
                  hits.push({ region: ev.region, bone: ev.bone, blocked: ev.blocked, dmg: ev.dmg, frame: Number(ev.frame.toFixed(1)) });
                }
              }
              if (hits.length > 0) break;
            }
            mCur.recorded = prevRec;
            const firstHit = hits[0] ?? null;
            return {
              connected: Boolean(firstHit),
              blocked: firstHit?.blocked ?? false,
              region: firstHit?.region ?? null,
              bone: firstHit?.bone ?? null,
              dmg: firstHit ? Number(firstHit.dmg.toFixed(1)) : 0,
              hitFrame: firstHit?.frame ?? null,
              p2Hp: Math.round(def.hp),
              p2State: def.state,
            };
          },
          getMatch: () => match.current,
          getView: () => v,
        };

        if (params.get("koDemo") === "1") {
          startGame("fight", { skipCutscene: true });
          setTimeout(() => v.startKoFinisher(0, 1, true), 250);
        } else if (params.get("autostart") === "1") {
          startGame("fight", { skipCutscene: true });
        } else {
          showcase(-1, [0, 1], { mode: "title" });
          setScreen("menu");
        }
      } catch (err: any) {
        setProg("Erro ao iniciar: " + (err?.message || err));
        console.error(err);
      }
    })();
    return () => {
      dead = true;
      view.current?.dispose();
    };
    // eslint-disable-next-line
  }, []);

  // HUD polling
  useEffect(() => {
    if (screen !== "game") return;
    const id = setInterval(() => {
      const m = match.current;
      if (!m) return;
      setHud({
        hp: m.f.map((f) => f.hp),
        gauge: m.f.map((f) => f.gauge),
        wins: m.f.map((f) => f.wins),
        timer: m.timer,
        round: m.round,
        combo: m.f.map((f) => f.combo),
        comboDmg: m.f.map((f) => f.comboDmg),
        comboMult: m.f.map((f) => f.comboMult),
        ribStreak: m.f.map((f) => f.ribStreak),
        phase: m.phase,
        slow: m.slowT > 0,
        stats: m.f.map((f) => ({ ...f.stats })),
        state: m.f.map((f) => f.state),
        move: m.f[0].move?.id ?? "",
        hist: input.current!.history.slice(-14).map((h) => h.label),
        counter: m.f[0].counterWin > 0,
        legDmg: m.f[1].legDmg,
        leadFoot: m.f.map((f) => f.stance.leadFoot),
        awakened: m.f.map((f) => f.awakening.active),
        awakenBurst: m.f.map((f) => f.awakening.active && f.awakening.elapsed < f.awakening.burstDuration),
        health: m.f.map((f) => ({
          hp: f.health.hp,
          trailHp: f.health.trailHp,
          recoverableHp: f.health.recoverableHp,
          guard: f.health.guard,
          flash: f.health.flash,
          shake: f.health.shake,
          pendingComboDmg: f.health.pendingComboDmg,
          zone: getHealthZone(f.health.hp),
        })),
        legTiers: m.f.map((f) => ({
          left: getLegTier(f.legs.left),
          right: getLegTier(f.legs.right),
          maxTier: Math.max(getLegTier(f.legs.left), getLegTier(f.legs.right)),
          worstLeg: f.legs.left >= f.legs.right ? "E" : "D",
        })),
      });
    }, 50);
    return () => clearInterval(id);
  }, [screen]);

  // Global keyboard shortcuts: Enter/Space to start on Title, Space to skip cutscene, Esc/P to pause, M mute, R restart
  useEffect(() => {
    const fn = (e: KeyboardEvent) => {
      if (rebinding) return;
      const curScreen = screenRef.current;

      // Skip active cutscene, combo cinematic, or KO finisher with Space or Enter
      if (view.current?.koCinematic.active && (e.code === "Space" || e.code === "Enter" || e.code === "Escape")) {
        e.preventDefault();
        view.current.stopKoFinisher();
        return;
      }
      if (view.current?.comboCinematic.active && (e.code === "Space" || e.code === "Enter" || e.code === "Escape")) {
        e.preventDefault();
        view.current.stopComboCinematic();
        return;
      }
      if (view.current?.isCutsceneActive() && (e.code === "Space" || e.code === "Enter" || e.code === "Escape")) {
        e.preventDefault();
        view.current.skipIntroCutscene();
        return;
      }

      if (curScreen === "menu" && (e.code === "Enter" || e.code === "Space")) {
        e.preventDefault();
        startGame("fight");
        return;
      }

      if (curScreen === "game") {
        if (e.code === "KeyC" && !e.repeat && !paused && matchWinner === null && match.current?.phase === "fight" && !view.current?.comboCinematic.active) {
          e.preventDefault();
          audio.init();
          view.current?.startComboCinematic(0);
          return;
        }
        if (e.code === "Escape" || e.code === "KeyP") {
          e.preventDefault();
          const p = !view.current!.paused;
          view.current!.paused = p;
          input.current!.paused = p;
          setPaused(p);
        } else if (e.code === "KeyM") {
          toggleMute();
        } else if (e.code === "KeyR" && (paused || matchWinner !== null)) {
          e.preventDefault();
          restartCurrentMatch();
        }
      }
    };
    window.addEventListener("keydown", fn);
    return () => window.removeEventListener("keydown", fn);
  }, [rebinding, startGame, toggleMute, paused, matchWinner, restartCurrentMatch]);

  const pickFighter = (who: 0 | 1, idx: number) => {
    const n: [number, number] = who === 0 ? [idx, sel[1]] : [sel[0], idx];
    setSel(n);
    setFocus(who);
    view.current?.skipIntroCutscene();
    view.current?.stopKoFinisher();
    audio.init();
    // Spawn selected fighter off the outer side and walk cleanly into the large MK11 side spot, stopping into idle!
    showcase(who, n, { mode: "select", walkIn: who });
  };

  const changeArena = (id: ArenaId) => {
    setArenaId(id);
    view.current?.setArena(id);
  };

  const previewCutsceneNow = (id: CutsceneId | "auto") => {
    if (!view.current || !match.current) return;
    audio.init();
    view.current.stopKoFinisher();
    view.current.startIntroCutscene(id);
  };

  const previewKoFinisherNow = () => {
    if (!view.current || !match.current) return;
    audio.init();
    view.current.skipIntroCutscene();
    view.current.stopComboCinematic();
    view.current.startKoFinisher(0, 1, true);
  };

  const previewComboCinematicNow = () => {
    if (!view.current || !match.current) return;
    audio.init();
    view.current.skipIntroCutscene();
    view.current.stopKoFinisher();
    view.current.startComboCinematic(0);
  };

  const rebind = (a: string, kind: "kb" | "pad") => {
    const inp = input.current!;
    setRebinding(a + kind);
    inp.capture = (code, k) => {
      if (k !== kind) return;
      (inp.bind[kind] as any)[a] = code;
      inp.save();
      inp.capture = null;
      setRebinding(null);
    };
  };

  const runTheLab = async () => {
    if (!assets.current) return;
    setLab({ running: true, p: 0, msg: "Iniciando bateria de testes…", rep: null });
    const fps = Number(localStorage.getItem("kyokushin.fps") || 0);
    const rep = await runLab(assets.current, (p, msg) => setLab((l) => ({ ...l, p, msg })), () => fps);
    setLab({ running: false, p: 1, msg: "Concluído", rep });
  };

  const D = ROSTER;
  const inGame = screen === "game";
  const showUI = (s: Screen) => screen === s;
  const pct = (v: number) => `${Math.max(0, Math.min(100, v))}%`;
  const hudP = hud;
  const letterboxActive = Boolean(xr || cutsceneInfo.active || koCaption);

  const Slider = ({ label, k, min = 0, max = 1, step = 0.05 }: { label: string; k: keyof Settings; min?: number; max?: number; step?: number }) => (
    <label className="flex items-center justify-between gap-6 py-2 text-sm uppercase tracking-wider text-stone-200">
      <span className="w-56">{label}</span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={settings[k] as number}
        onChange={(e) => setSettings({ ...settings, [k]: Number(e.target.value) })}
        className="w-60 accent-red-600"
      />
      <span className="font-mono w-12 text-right text-stone-400">{(settings[k] as number).toFixed(step < 1 ? 2 : 0)}</span>
    </label>
  );

  const Choice = ({ label, k, opts }: { label: string; k: keyof Settings; opts: [any, string][] }) => (
    <div className="flex items-center justify-between gap-6 py-2 text-sm uppercase tracking-wider text-stone-200">
      <span className="w-56">{label}</span>
      <div className="flex gap-1.5">
        {opts.map(([v, l]) => (
          <NavBtn key={String(v)} small active={settings[k] === v} onClick={() => setSettings({ ...settings, [k]: v })}>
            {l}
          </NavBtn>
        ))}
      </div>
    </div>
  );

  return (
    <div className="fixed inset-0 overflow-hidden bg-stone-950 text-white select-none">
      {/* Live 3D WebGL Viewport */}
      <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" />

      {/* Cinematic Letterbox Bars (X-Ray & 10 Entrance Cutscenes) */}
      <div className={`pointer-events-none absolute inset-x-0 top-0 z-20 bg-black transition-all duration-300 ${letterboxActive ? "h-[9.5%]" : "h-0"}`} />
      <div className={`pointer-events-none absolute inset-x-0 bottom-0 z-20 bg-black transition-all duration-300 ${letterboxActive ? "h-[9.5%]" : "h-0"}`} />

      {/* Active Cutscene Title Card & Skip Button */}
      {cutsceneInfo.active && cutsceneInfo.def && (
        <div className="pointer-events-none absolute inset-x-0 bottom-[11.5%] z-30 flex items-end justify-between px-8" style={{ animation: "cutsceneSlide 0.38s ease-out" }}>
          <div className="border-l-4 border-red-600 bg-stone-950/88 px-5 py-3 shadow-2xl">
            <div className="font-mono text-[11px] uppercase tracking-[0.34em] text-red-400">{cutsceneInfo.def.title}</div>
            <div className="font-display text-3xl font-extrabold tracking-[0.14em] text-white">{cutsceneInfo.fighterName}</div>
            <div className="mt-0.5 text-xs text-stone-300">{cutsceneInfo.def.subtitle}</div>
          </div>
          <button
            type="button"
            onClick={(e) => {
              (e.currentTarget as HTMLButtonElement).blur();
              view.current?.skipIntroCutscene();
            }}
            className="pointer-events-auto font-display cursor-pointer border border-white/30 bg-stone-950/85 px-4 py-2 text-sm font-bold uppercase tracking-[0.2em] text-stone-100 hover:border-red-500 hover:bg-red-700"
          >
            Pular Cutscene · Espaço
          </button>
        </div>
      )}

      {/* Active KO Finisher Cinematic Caption & Skip Button */}
      {koCaption && (
        <div className="pointer-events-none absolute inset-x-0 bottom-[11.5%] z-30 flex items-end justify-between px-8" style={{ animation: "cutsceneSlide 0.35s ease-out" }}>
          <div className="border-l-4 border-red-600 bg-stone-950/88 px-5 py-2.5 shadow-2xl">
            <div className="font-mono text-[10px] uppercase tracking-[0.36em] text-amber-400">FINALIZAÇÃO CINEMATOGRÁFICA</div>
            <div className="font-display text-3xl font-extrabold tracking-[0.14em] text-white">{koCaption}</div>
          </div>
          <button
            type="button"
            onClick={(e) => {
              (e.currentTarget as HTMLButtonElement).blur();
              view.current?.stopKoFinisher();
            }}
            className="pointer-events-auto font-display cursor-pointer border border-white/30 bg-stone-950/85 px-4 py-2 text-sm font-bold uppercase tracking-[0.2em] text-stone-100 hover:border-red-500 hover:bg-red-700"
          >
            Pular · Espaço
          </button>
        </div>
      )}

      {/* Active Kyokushin Cinematic Combo Caption & Skip Button */}
      {comboCaption && !koCaption && (
        <div className="pointer-events-none absolute inset-x-0 bottom-[11.5%] z-30 flex items-end justify-between px-8" style={{ animation: "cutsceneSlide 0.28s ease-out" }}>
          <div className="border-l-4 border-amber-400 bg-stone-950/88 px-5 py-2.5 shadow-2xl">
            <div className="font-mono text-[10px] uppercase tracking-[0.36em] text-amber-400">COMBO KYOKUSHIN CINEMATOGRÁFICO</div>
            <div className="font-display text-3xl font-extrabold tracking-[0.14em] text-white">{comboCaption}</div>
          </div>
          <button
            type="button"
            onClick={(e) => {
              (e.currentTarget as HTMLButtonElement).blur();
              view.current?.stopComboCinematic();
            }}
            className="pointer-events-auto font-display cursor-pointer border border-white/30 bg-stone-950/85 px-4 py-2 text-sm font-bold uppercase tracking-[0.2em] text-stone-100 hover:border-amber-400 hover:bg-amber-600"
          >
            Encerrar · Espaço
          </button>
        </div>
      )}

      {/* 3D Anatomical X-Ray Clinical Caption */}
      {xr && !koCaption && (
        <div key={xr.id} className="pointer-events-none absolute inset-x-0 bottom-[2.5%] z-30 flex flex-col items-center">
          <div className="border-x-2 border-red-600 bg-stone-950/90 px-6 py-1.5 font-display text-sm font-bold uppercase tracking-[0.32em] text-stone-100">
            {xr.decap ? "FINALIZAÇÃO FATAL" : xr.xray ? "RAIO-X 3D" : "IMPACTO CRÍTICO"} · <span className="text-red-500">{xr.label}</span> ·{" "}
            {xr.ko ? "NOCAUTE" : xr.power >= 4 ? "FINISHER" : xr.power >= 3 ? "FRATURA" : "CONTATO LIMPO"}
          </div>
        </div>
      )}

      {/* Realistic Wet Crimson Blood Splatters & Viscous Drips Along the Camera Lens Edges */}
      <CameraBloodOverlay splatEvent={lensBlood} clearToken={bloodClearToken} />

      {/* BOOT */}
      {showUI("boot") && (
        <div className="absolute inset-0 z-40 flex flex-col items-center justify-center bg-stone-950">
          <KyokushinEmblem className="h-16 w-16" />
          <div className="font-display mt-4 text-5xl font-extrabold tracking-[0.24em] text-white">KARATE LUTA</div>
          <div className="mt-2 text-xs uppercase tracking-[0.34em] text-stone-400">{prog}</div>
          <div className="mt-6 h-0.5 w-64 overflow-hidden bg-white/15">
            <div className="h-full w-2/5 animate-pulse bg-red-600" />
          </div>
        </div>
      )}

      {/* TITLE / MAIN MENU — Full-bleed live sunlit 3D arena with fighters idling */}
      {showUI("menu") && (
        <div className="absolute inset-0 z-10 flex flex-col justify-between bg-gradient-to-r from-stone-950/85 via-stone-950/35 to-transparent p-10">
          <div className="mt-auto mb-auto ml-[2vw] max-w-md">
            <div className="flex items-center gap-3.5">
              <KyokushinEmblem className="h-12 w-12 shrink-0" />
              <div>
                <div className="font-mono text-[11px] uppercase tracking-[0.42em] text-red-400">極真 · KYOKUSHIN FULL-CONTACT</div>
                <h1 className="font-display text-7xl font-extrabold leading-[0.88] tracking-[0.06em] text-white">KARATE LUTA</h1>
              </div>
            </div>
            <p className="mt-3 text-sm leading-relaxed text-stone-200/90">
              Combate cinematográfico 3D com física de kimono e faixa, cenários históricos japoneses e 10 cutscenes de entrada.
            </p>

            <div className="mt-7 flex w-80 flex-col gap-2">
              <NavBtn primary dataStart onClick={() => startGame("fight")}>
                <span className="flex items-center justify-between">
                  Lutar
                  <Swords className="h-5 w-5" />
                </span>
              </NavBtn>
              <NavBtn
                onClick={() => {
                  showcase(0, sel, { mode: "select", walkIn: "both" });
                  setFocus(0);
                  setScreen("select");
                }}
              >
                Lutadores, Arenas & Cutscenes
              </NavBtn>
              <NavBtn onClick={() => startGame("training")}>Treino Livre</NavBtn>
              <NavBtn onClick={() => startGame("ai")}>IA vs IA</NavBtn>
              <div className="mt-1 flex flex-wrap gap-1.5">
                <NavBtn small onClick={() => setScreen("controls")}>
                  Controles
                </NavBtn>
                <NavBtn small onClick={() => setScreen("settings")}>
                  Configurações
                </NavBtn>
                <NavBtn small onClick={() => setScreen("lab")}>
                  Laboratório QA
                </NavBtn>
              </div>
            </div>
          </div>

          {/* Flat borderless bottom controls legend */}
          <div className="flex items-center justify-between text-[11px] uppercase tracking-[0.24em] text-stone-300/85">
            <span>WASD Mover/Pular · Q Trocar Base · U/I/O Socos · J/K/L Chutes · Shift Esquiva/Dash · Espaço Guarda · C Combo · F Finisher</span>
            <span className="font-mono text-stone-400">
              {ARENAS.find((a) => a.id === arenaId)?.name}
              {arenaStatus ? ` · ${arenaStatus}` : ""}
            </span>
          </div>
        </div>
      )}

      {/* SFV-STYLE CHARACTER SELECT: Huge close-up 3D fighters dominating left & right, centered bottom slanted portrait strip */}
      {showUI("select") && !cutsceneInfo.active && !koCaption && !comboCaption && (
        <div className="pointer-events-none absolute inset-0 z-10 flex flex-col justify-between bg-[linear-gradient(to_top,rgba(5,4,4,0.88)_0%,rgba(8,6,5,0.22)_34%,rgba(8,6,5,0.12)_72%,rgba(5,4,4,0.58)_100%)] px-6 pb-4 pt-3.5">
          {/* Top Bar: Minimal Voltar + Arena/Cutscenes left | Fight CTA right (center completely clear for fighters!) */}
          <div className="flex items-center justify-between">
            <div className="pointer-events-auto flex items-center gap-2">
              <NavBtn small onClick={() => toMenu()}>
                ← Voltar
              </NavBtn>
              <NavBtn small active={showSelectOptions} onClick={() => setShowSelectOptions((v) => !v)}>
                <span className="inline-flex items-center gap-1.5">
                  <Film className="h-3.5 w-3.5 text-amber-400" />
                  Arena & Cutscenes
                </span>
              </NavBtn>
            </div>
            <div className="pointer-events-auto flex items-center gap-2">
              <NavBtn primary dataStart onClick={() => startGame("fight")}>
                Lutar ▸
              </NavBtn>
            </div>
          </div>

          {/* Optional Arena / Cutscenes Drawer (floating cleanly near top-center when toggled) */}
          {showSelectOptions && (
            <div className="pointer-events-auto mx-auto mb-auto mt-2 w-[min(760px,92vw)] border border-amber-500/40 bg-stone-950/92 px-3.5 py-2.5 shadow-2xl">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-2">
                <div className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.26em] text-amber-300">
                  <MapPin className="h-3.5 w-3.5 text-red-500" />
                  Arena 3D
                </div>
                <div className="flex flex-wrap gap-1">
                  {ARENAS.map((ar) => (
                    <NavBtn key={ar.id} small active={arenaId === ar.id} onClick={() => changeArena(ar.id)}>
                      {ar.name}
                    </NavBtn>
                  ))}
                </div>
              </div>
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                <div className="font-mono text-[10px] uppercase tracking-[0.26em] text-stone-300">
                  Cutscenes (1–10) & Finalização KO
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <NavBtn small active onClick={() => previewCutsceneNow(cutsceneChoice)}>
                    ▶ Entrada
                  </NavBtn>
                  <NavBtn small active onClick={previewComboCinematicNow}>
                    ▶ Combo Cinematográfico
                  </NavBtn>
                  <NavBtn small active onClick={previewKoFinisherNow}>
                    ▶ Finalização KO (Foco)
                  </NavBtn>
                </div>
              </div>
              <div className="mt-1.5 flex flex-wrap gap-1">
                <NavBtn small active={cutsceneChoice === "auto"} onClick={() => setCutsceneChoice("auto")}>
                  Aleatória
                </NavBtn>
                {CUTSCENES.map((cs) => (
                  <NavBtn
                    key={cs.id}
                    small
                    active={cutsceneChoice === cs.id}
                    onClick={() => setCutsceneChoice(cs.id)}
                  >
                    {String(cs.index).padStart(2, "0")} · {cs.title.replace(/^\d+\s*·\s*/, "")}
                  </NavBtn>
                ))}
              </div>
            </div>
          )}

          {/* Bottom SFV-Style Zone: Giant Names flanking "CHARACTER SELECT" + Gold Crest + Slanted 3 | ? | 3 Roster Strip */}
          <div className="mx-auto flex w-full max-w-[1160px] flex-col items-center">
            {/* Header row directly above slanted portrait strip */}
            <div className="mb-1 grid w-full grid-cols-[1fr_auto_1fr] items-end gap-4 px-4">
              {/* P1 Giant Fighter Name (Left) */}
              <div className="flex flex-col items-start">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setFocus(0)}
                    className={`pointer-events-auto cursor-pointer px-2 py-0.5 font-mono text-[10px] font-black uppercase tracking-[0.2em] transition ${
                      focus === 0 ? "bg-amber-400 text-stone-950 shadow-[0_0_12px_rgba(251,191,36,0.6)]" : "border border-amber-400/50 bg-stone-950/70 text-amber-300"
                    }`}
                  >
                    1P
                  </button>
                  <span className="font-mono text-[10px] uppercase tracking-[0.24em] text-amber-200/85 drop-shadow">
                    {D[sel[0]].title}
                  </span>
                </div>
                <div className="font-display text-4xl font-black italic uppercase leading-none tracking-[0.06em] text-white drop-shadow-[0_4px_18px_rgba(0,0,0,0.95)] lg:text-[46px]">
                  {D[sel[0]].name}
                </div>
              </div>

              {/* Center "CHARACTER SELECT" + Gold Kyokushin Emblem Crest */}
              <div className="flex flex-col items-center pb-0.5">
                <div className="font-mono text-[12px] font-bold uppercase tracking-[0.34em] text-amber-100/95 drop-shadow-[0_2px_10px_rgba(0,0,0,0.95)]">
                  CHARACTER SELECT
                </div>
                <div className="mt-0.5 flex items-center justify-center rounded-full border border-amber-400/65 bg-stone-950/85 p-1 shadow-[0_0_20px_rgba(245,158,11,0.45)]">
                  <KyokushinEmblem className="h-7 w-7" />
                </div>
              </div>

              {/* P2/CPU Giant Fighter Name (Right) */}
              <div className="flex flex-col items-end text-right">
                <div className="flex flex-row-reverse items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setFocus(1)}
                    className={`pointer-events-auto cursor-pointer px-2 py-0.5 font-mono text-[10px] font-black uppercase tracking-[0.2em] transition ${
                      focus === 1 ? "bg-red-600 text-white shadow-[0_0_12px_rgba(239,68,68,0.65)]" : "border border-red-500/55 bg-stone-950/70 text-red-300"
                    }`}
                  >
                    CPU
                  </button>
                  <span className="font-mono text-[10px] uppercase tracking-[0.24em] text-stone-200/85 drop-shadow">
                    {D[sel[1]].title}
                  </span>
                </div>
                <div className="font-display text-4xl font-black italic uppercase leading-none tracking-[0.06em] text-white drop-shadow-[0_4px_18px_rgba(0,0,0,0.95)] lg:text-[46px]">
                  {D[sel[1]].name}
                </div>
              </div>
            </div>

            {/* Slanted SFV Parallelogram Portrait Strip: [3 Left] [ ? ] [2 Right + Slot Toggle] */}
            <div className="pointer-events-auto relative flex items-center justify-center gap-2 px-3 py-1">
              {(() => {
                const renderTile = (fighterIdx: number) => {
                  const fighter = D[fighterIdx];
                  if (!fighter) return null;
                  const isP1 = sel[0] === fighterIdx;
                  const isP2 = sel[1] === fighterIdx;
                  const thumb = portraits[fighter.id];
                  return (
                    <button
                      key={fighter.id}
                      type="button"
                      onClick={(e) => {
                        (e.currentTarget as HTMLButtonElement).blur();
                        pickFighter(focus as 0 | 1, fighterIdx);
                      }}
                      className={`group relative h-[96px] w-[108px] -skew-x-[12deg] cursor-pointer overflow-hidden border-2 bg-stone-900/95 transition-transform duration-150 hover:z-10 hover:scale-[1.06] ${
                        isP1 && isP2
                          ? "border-amber-300 shadow-[0_0_18px_rgba(251,191,36,0.85)]"
                          : isP1
                            ? "border-amber-400 shadow-[0_0_16px_rgba(245,158,11,0.72)]"
                            : isP2
                              ? "border-red-500 shadow-[0_0_16px_rgba(239,68,68,0.72)]"
                              : "border-stone-400/55 hover:border-amber-300"
                      }`}
                    >
                      <div className="h-full w-full skew-x-[12deg] scale-[1.2]">
                        {thumb ? (
                          <img
                            src={thumb}
                            alt={fighter.name}
                            className="h-full w-full object-cover object-top transition duration-200 group-hover:scale-105"
                          />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center bg-gradient-to-b from-stone-700 to-stone-950">
                            <KyokushinEmblem className="h-8 w-8 opacity-75" />
                          </div>
                        )}
                      </div>
                      <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/95 via-black/70 to-transparent px-1 pb-0.5 pt-3 text-center">
                        <div className="font-display skew-x-[12deg] truncate text-[10px] font-extrabold uppercase tracking-[0.06em] text-amber-50">
                          {fighter.name.split(" ")[0]}
                        </div>
                      </div>
                      {isP1 && (
                        <span className="absolute top-1 left-1 skew-x-[12deg] bg-amber-400 px-1 py-0 font-mono text-[8px] font-black text-stone-950">
                          1P
                        </span>
                      )}
                      {isP2 && (
                        <span className="absolute top-1 right-1 skew-x-[12deg] bg-red-600 px-1 py-0 font-mono text-[8px] font-black text-white">
                          2P
                        </span>
                      )}
                    </button>
                  );
                };

                return (
                  <>
                    {/* Left Wing (3 fighters) */}
                    <div className="flex items-center gap-1.5">
                      {[0, 1, 2].map((i) => renderTile(i))}
                    </div>

                    {/* Center Random "?" Slot (SFV signature keystone) */}
                    <button
                      type="button"
                      title="Lutador aleatório"
                      onClick={(e) => {
                        (e.currentTarget as HTMLButtonElement).blur();
                        const rnd = Math.floor(Math.random() * D.length);
                        pickFighter(focus as 0 | 1, rnd);
                      }}
                      className="group relative mx-1 flex h-[108px] w-[74px] cursor-pointer items-center justify-center border-2 border-amber-400/80 bg-gradient-to-b from-stone-800/95 via-stone-950/95 to-black shadow-[0_0_24px_rgba(0,0,0,0.9),0_0_12px_rgba(245,158,11,0.3)] transition hover:scale-105 hover:border-amber-200"
                      style={{ clipPath: "polygon(6% 0%, 94% 0%, 84% 100%, 16% 100%)" }}
                    >
                      <span className="font-display text-4xl font-black text-amber-300/95 drop-shadow-[0_2px_10px_rgba(245,158,11,0.5)] group-hover:text-white">
                        ?
                      </span>
                    </button>

                    {/* Right Wing (2 fighters + Active Slot Toggle tile for crisp 3 | ? | 3 symmetry) */}
                    <div className="flex items-center gap-1.5">
                      {[3, 4].map((i) => renderTile(i))}
                      <button
                        type="button"
                        onClick={() => setFocus(focus === 0 ? 1 : 0)}
                        className={`flex h-[96px] w-[108px] -skew-x-[12deg] cursor-pointer flex-col items-center justify-center border-2 bg-stone-950/90 transition hover:scale-[1.04] ${
                          focus === 0
                            ? "border-amber-400/75 text-amber-300 hover:bg-amber-950/40"
                            : "border-red-500/80 text-red-300 hover:bg-red-950/40"
                        }`}
                      >
                        <div className="skew-x-[12deg] text-center">
                          <div className="font-mono text-[9px] uppercase tracking-[0.2em] text-stone-400">
                            ALVO
                          </div>
                          <div className="font-display text-lg font-black leading-tight">
                            {focus === 0 ? "1P → CPU" : "CPU → 1P"}
                          </div>
                          <div className="font-mono text-[8px] uppercase tracking-wider text-stone-400">
                            Alternar
                          </div>
                        </div>
                      </button>
                    </div>
                  </>
                );
              })()}
            </div>

            {/* Ultra-slim bottom stats + .GLB/.FBX uploader bar */}
            <div className="mt-1.5 grid w-full grid-cols-[1fr_auto_1fr] items-center gap-4 px-4">
              {[0, 1].map((who) => {
                const c = D[sel[who]];
                const isRight = who === 1;
                return (
                  <div
                    key={who}
                    className={`pointer-events-auto flex items-center gap-3 ${
                      isRight ? "col-start-3 row-start-1 flex-row-reverse justify-start" : "col-start-1 row-start-1"
                    }`}
                  >
                    <div className="flex w-[220px] items-center gap-2">
                      {(
                        [
                          ["power", "FOR"],
                          ["speed", "VEL"],
                          ["reach", "ALC"],
                          ["defense", "DEF"],
                        ] as const
                      ).map(([k, lbl]) => (
                        <div key={k} className="flex-1 font-mono text-[8px] uppercase tracking-wider text-stone-300">
                          <div className="mb-0.5 text-center text-stone-400">{lbl}</div>
                          <StatBar v={c.stats[k]} color={who === 0 ? "bg-amber-400" : "bg-red-500"} />
                        </div>
                      ))}
                    </div>
                    <label className="inline-flex cursor-pointer items-center gap-1 border border-amber-500/35 bg-stone-950/80 px-1.5 py-0.5 font-mono text-[8px] font-bold uppercase tracking-wider text-amber-300 hover:bg-stone-800 hover:text-white">
                      <Upload className="h-2.5 w-2.5" />
                      .GLB
                      <input
                        type="file"
                        accept=".glb,.gltf,.fbx"
                        className="hidden"
                        onChange={async (e) => {
                          const file = e.target.files?.[0];
                          e.target.value = "";
                          if (!file || !assets.current) return;
                          try {
                            setModelMsg(`Carregando ${file.name}…`);
                            await importCustomModel3D(assets.current, file, c.modelKey);
                            setModelMsg(`Modelo 3D aplicado em ${c.name}: ${file.name}`);
                            captureAllPortraits();
                            showcase(who, sel, { mode: "select", walkIn: who as 0 | 1 });
                            setTimeout(() => setModelMsg(null), 4000);
                          } catch (err: any) {
                            setModelMsg(`Erro ao carregar ${file.name}: ${err?.message || err}`);
                          }
                        }}
                      />
                    </label>
                  </div>
                );
              })}
              <div className="col-start-2 row-start-1 text-center font-mono text-[9px] text-amber-300">
                {modelMsg ?? ""}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* SERIOUS MINIMALIST DYNAMIC COMBAT HUD (>= 90% clear viewport) */}
      {inGame && hudP && !cutsceneInfo.active && !koCaption && (
        <div className="pointer-events-none absolute inset-0 z-10">
          {/* Subtle Crimson Screen Rim Pulse when either fighter is Awakened (zero backdrop-blur) */}
          {(hudP.awakened?.[0] || hudP.awakened?.[1]) && (
            <div
              className="pointer-events-none absolute inset-0 transition-opacity duration-500"
              style={{
                background:
                  "radial-gradient(ellipse at center, transparent 58%, rgba(165, 12, 20, 0.24) 100%)",
              }}
            />
          )}

          {/* Top Edge Minimalist Vitality, Guard Hairline, Energy Gauge & Timer */}
          <div className="absolute inset-x-0 top-0 flex items-start justify-between gap-5 bg-gradient-to-b from-black/70 via-black/22 to-transparent px-7 pb-8 pt-4">
            {/* Fighter 1 HUD (Left) */}
            {(() => {
              const h0 = hudP.health?.[0] ?? {
                hp: hudP.hp[0],
                trailHp: hudP.hp[0],
                recoverableHp: hudP.hp[0],
                guard: 100,
                flash: 0,
                shake: 0,
                pendingComboDmg: 0,
                zone: getHealthZone(hudP.hp[0]),
              };
              const isAwk0 = Boolean(hudP.awakened?.[0]);
              const e0 = Math.max(0, Math.min(100, hudP.gauge[0] ?? 0));
              const shakeX = h0.shake > 0.02 ? Math.sin(performance.now() * 0.09) * h0.shake * 6.5 : 0;
              const hpGradient =
                h0.zone === "danger"
                  ? "from-red-800 via-red-600 to-rose-400"
                  : h0.zone === "mid"
                    ? "from-amber-700 via-amber-500 to-amber-300"
                    : "from-zinc-300 via-stone-100 to-white";
              return (
                <div className="flex-1" style={{ transform: shakeX ? `translateX(${shakeX.toFixed(1)}px)` : undefined }}>
                  {/* Name + Minimal Round Win Diamonds + Active Combo Damage Delta */}
                  <div className="flex items-baseline justify-between gap-2 pb-1">
                    <div className="flex items-center gap-3">
                      <span
                        className={`font-display text-lg font-extrabold uppercase tracking-[0.22em] transition-colors ${
                          isAwk0 ? "text-red-400 drop-shadow-[0_0_10px_rgba(220,38,38,0.85)]" : "text-zinc-100"
                        }`}
                        style={{ textShadow: "0 2px 10px rgba(0,0,0,0.85)" }}
                      >
                        {D[sel[0]].name}
                      </span>
                      <span className="flex items-center gap-1.5">
                        {[0, 1].map((k) => (
                          <i
                            key={k}
                            className={`h-2 w-2 rotate-45 border transition-all ${
                              hudP.wins[0] > k
                                ? "border-red-400 bg-red-600 shadow-[0_0_8px_rgba(220,38,38,0.9)]"
                                : "border-white/35 bg-black/50"
                            }`}
                          />
                        ))}
                      </span>
                    </div>
                    {h0.pendingComboDmg >= 2 && (
                      <span className="font-mono text-[11px] font-bold tracking-[0.14em] text-red-400 drop-shadow">
                        -{Math.round(h0.pendingComboDmg)}
                      </span>
                    )}
                  </div>

                  {/* Chamfered Serious Vitality Bar */}
                  <div
                    className={`relative h-[15px] border bg-black/82 shadow-[0_6px_18px_rgba(0,0,0,0.65)] transition-colors ${
                      isAwk0
                        ? "border-red-500/80 shadow-[0_0_14px_rgba(220,38,38,0.45)]"
                        : h0.zone === "danger"
                          ? "border-red-500/85"
                          : "border-white/25"
                    }`}
                    style={{ clipPath: "polygon(0 0, 100% 0, calc(100% - 9px) 100%, 0 100%)" }}
                  >
                    {/* Delayed Crimson Combo Trail */}
                    <div
                      className="absolute inset-y-0 left-0 bg-gradient-to-r from-red-950 via-red-700 to-red-500"
                      style={{ width: pct(h0.trailHp) }}
                    />
                    {/* Recoverable Silver Vitality */}
                    <div
                      className="absolute inset-y-0 left-0 bg-zinc-500/75"
                      style={{ width: pct(h0.recoverableHp) }}
                    />
                    {/* Active Vitality Fill */}
                    <div
                      className={`absolute inset-y-0 left-0 bg-gradient-to-r ${hpGradient}`}
                      style={{ width: pct(h0.hp) }}
                    />
                    {/* Subtle Glass Sheen */}
                    <div className="pointer-events-none absolute inset-x-0 top-0 h-[36%] bg-gradient-to-b from-white/25 to-transparent" />
                    {/* Impact Flash */}
                    {h0.flash > 0.04 && (
                      <div className="pointer-events-none absolute inset-0 bg-white" style={{ opacity: Math.min(0.42, h0.flash * 0.42) }} />
                    )}
                  </div>

                  {/* Hairline Guard Strip (no verbose label) */}
                  <div className="mt-[3px] h-[2px] w-[62%] bg-black/60">
                    <div
                      className={`h-full transition-colors ${h0.guard < 28 ? "animate-pulse bg-red-500" : "bg-zinc-400/70"}`}
                      style={{ width: pct(h0.guard) }}
                    />
                  </div>

                  {/* Dynamic Anime Energy / Awakening Gauge */}
                  <div className="mt-1.5 flex items-center gap-2.5">
                    <div
                      className={`relative h-[8px] w-[74%] overflow-hidden border bg-black/85 transition-all duration-200 ${
                        isAwk0
                          ? "border-red-400 shadow-[0_0_16px_rgba(239,68,68,0.85)]"
                          : e0 >= 80
                            ? "border-red-500/75 shadow-[0_0_10px_rgba(220,38,38,0.45)]"
                            : "border-white/20"
                      }`}
                      style={{ clipPath: "polygon(0 0, 100% 0, calc(100% - 6px) 100%, 0 100%)" }}
                    >
                      <div
                        className={`relative h-full transition-[width] duration-75 ${
                          isAwk0
                            ? "bg-gradient-to-r from-red-800 via-red-500 to-amber-300"
                            : "bg-gradient-to-r from-red-950 via-red-600 to-orange-500"
                        }`}
                        style={{ width: pct(e0) }}
                      >
                        {/* Leading molten spark edge */}
                        {e0 > 2 && (
                          <div className="absolute inset-y-0 right-0 w-2 bg-gradient-to-r from-transparent to-amber-200/95" />
                        )}
                      </div>
                      <div className="pointer-events-none absolute inset-x-0 top-0 h-[40%] bg-white/15" />
                    </div>
                    {isAwk0 && (
                      <span className="animate-pulse font-display text-[10px] font-extrabold uppercase tracking-[0.26em] text-red-400 drop-shadow-[0_0_8px_rgba(239,68,68,0.9)]">
                        DESPERTAR
                      </span>
                    )}
                  </div>
                </div>
              );
            })()}

            {/* Center Minimalist Timer + Discreet Icon Controls */}
            <div className="flex shrink-0 flex-col items-center px-1">
              <div
                className="font-display text-5xl font-extrabold leading-none tabular-nums tracking-tight text-white"
                style={{ textShadow: "0 3px 16px rgba(0,0,0,0.85)" }}
              >
                {mode === "training" ? "∞" : Math.ceil(Math.max(0, hudP.timer))}
              </div>
              {!comboCaption && (
                <div className="pointer-events-auto mt-2 flex items-center gap-1 opacity-55 transition-opacity hover:opacity-100">
                  <button
                    type="button"
                    tabIndex={-1}
                    title="Pausar (P / Esc)"
                    onClick={(e) => {
                      (e.currentTarget as HTMLButtonElement).blur();
                      const p = !view.current!.paused;
                      view.current!.paused = p;
                      input.current!.paused = p;
                      setPaused(p);
                    }}
                    className="cursor-pointer border border-white/15 bg-black/65 p-1 text-zinc-300 transition hover:border-red-500/80 hover:text-white"
                  >
                    {paused ? <Play className="h-3 w-3" /> : <Pause className="h-3 w-3" />}
                  </button>
                  <button
                    type="button"
                    tabIndex={-1}
                    title="Mudo (M)"
                    onClick={(e) => {
                      (e.currentTarget as HTMLButtonElement).blur();
                      toggleMute();
                    }}
                    className="cursor-pointer border border-white/15 bg-black/65 p-1 text-zinc-300 transition hover:border-red-500/80 hover:text-white"
                  >
                    {muted ? <VolumeX className="h-3 w-3 text-red-400" /> : <Volume2 className="h-3 w-3" />}
                  </button>
                  <button
                    type="button"
                    tabIndex={-1}
                    title="Reiniciar"
                    onClick={(e) => {
                      (e.currentTarget as HTMLButtonElement).blur();
                      restartCurrentMatch();
                    }}
                    className="cursor-pointer border border-white/15 bg-black/65 p-1 text-zinc-300 transition hover:border-red-500/80 hover:text-white"
                  >
                    <RotateCcw className="h-3 w-3" />
                  </button>
                </div>
              )}
            </div>

            {/* Fighter 2 HUD (Right) */}
            {(() => {
              const h1 = hudP.health?.[1] ?? {
                hp: hudP.hp[1],
                trailHp: hudP.hp[1],
                recoverableHp: hudP.hp[1],
                guard: 100,
                flash: 0,
                shake: 0,
                pendingComboDmg: 0,
                zone: getHealthZone(hudP.hp[1]),
              };
              const isAwk1 = Boolean(hudP.awakened?.[1]);
              const e1 = Math.max(0, Math.min(100, hudP.gauge[1] ?? 0));
              const shakeX = h1.shake > 0.02 ? Math.sin(performance.now() * 0.09 + 1.4) * h1.shake * 6.5 : 0;
              const hpGradient =
                h1.zone === "danger"
                  ? "from-rose-400 via-red-600 to-red-800"
                  : h1.zone === "mid"
                    ? "from-amber-300 via-amber-500 to-amber-700"
                    : "from-white via-stone-100 to-zinc-300";
              return (
                <div className="flex-1 text-right" style={{ transform: shakeX ? `translateX(${shakeX.toFixed(1)}px)` : undefined }}>
                  {/* Name + Minimal Round Win Diamonds + Active Combo Damage Delta */}
                  <div className="flex flex-row-reverse items-baseline justify-between gap-2 pb-1">
                    <div className="flex flex-row-reverse items-center gap-3">
                      <span
                        className={`font-display text-lg font-extrabold uppercase tracking-[0.22em] transition-colors ${
                          isAwk1 ? "text-red-400 drop-shadow-[0_0_10px_rgba(220,38,38,0.85)]" : "text-zinc-100"
                        }`}
                        style={{ textShadow: "0 2px 10px rgba(0,0,0,0.85)" }}
                      >
                        {D[sel[1]].name}
                      </span>
                      <span className="flex items-center gap-1.5">
                        {[0, 1].map((k) => (
                          <i
                            key={k}
                            className={`h-2 w-2 rotate-45 border transition-all ${
                              hudP.wins[1] > k
                                ? "border-red-400 bg-red-600 shadow-[0_0_8px_rgba(220,38,38,0.9)]"
                                : "border-white/35 bg-black/50"
                            }`}
                          />
                        ))}
                      </span>
                    </div>
                    {h1.pendingComboDmg >= 2 && (
                      <span className="font-mono text-[11px] font-bold tracking-[0.14em] text-red-400 drop-shadow">
                        -{Math.round(h1.pendingComboDmg)}
                      </span>
                    )}
                  </div>

                  {/* Mirrored Chamfered Serious Vitality Bar */}
                  <div
                    className={`relative h-[15px] border bg-black/82 shadow-[0_6px_18px_rgba(0,0,0,0.65)] transition-colors ${
                      isAwk1
                        ? "border-red-500/80 shadow-[0_0_14px_rgba(220,38,38,0.45)]"
                        : h1.zone === "danger"
                          ? "border-red-500/85"
                          : "border-white/25"
                    }`}
                    style={{ clipPath: "polygon(0 0, 100% 0, 100% 100%, 9px 100%)" }}
                  >
                    {/* Delayed Crimson Combo Trail */}
                    <div
                      className="absolute inset-y-0 right-0 bg-gradient-to-l from-red-950 via-red-700 to-red-500"
                      style={{ width: pct(h1.trailHp) }}
                    />
                    {/* Recoverable Silver Vitality */}
                    <div
                      className="absolute inset-y-0 right-0 bg-zinc-500/75"
                      style={{ width: pct(h1.recoverableHp) }}
                    />
                    {/* Active Vitality Fill */}
                    <div
                      className={`absolute inset-y-0 right-0 bg-gradient-to-l ${hpGradient}`}
                      style={{ width: pct(h1.hp) }}
                    />
                    {/* Subtle Glass Sheen */}
                    <div className="pointer-events-none absolute inset-x-0 top-0 h-[36%] bg-gradient-to-b from-white/25 to-transparent" />
                    {/* Impact Flash */}
                    {h1.flash > 0.04 && (
                      <div className="pointer-events-none absolute inset-0 bg-white" style={{ opacity: Math.min(0.42, h1.flash * 0.42) }} />
                    )}
                  </div>

                  {/* Hairline Guard Strip (Mirrored, no verbose label) */}
                  <div className="ml-auto mt-[3px] h-[2px] w-[62%] bg-black/60">
                    <div
                      className={`ml-auto h-full transition-colors ${h1.guard < 28 ? "animate-pulse bg-red-500" : "bg-zinc-400/70"}`}
                      style={{ width: pct(h1.guard) }}
                    />
                  </div>

                  {/* Dynamic Anime Energy / Awakening Gauge (Mirrored) */}
                  <div className="mt-1.5 flex flex-row-reverse items-center gap-2.5">
                    <div
                      className={`relative h-[8px] w-[74%] overflow-hidden border bg-black/85 transition-all duration-200 ${
                        isAwk1
                          ? "border-red-400 shadow-[0_0_16px_rgba(239,68,68,0.85)]"
                          : e1 >= 80
                            ? "border-red-500/75 shadow-[0_0_10px_rgba(220,38,38,0.45)]"
                            : "border-white/20"
                      }`}
                      style={{ clipPath: "polygon(0 0, 100% 0, 100% 100%, 6px 100%)" }}
                    >
                      <div
                        className={`relative ml-auto h-full transition-[width] duration-75 ${
                          isAwk1
                            ? "bg-gradient-to-l from-red-800 via-red-500 to-amber-300"
                            : "bg-gradient-to-l from-red-950 via-red-600 to-orange-500"
                        }`}
                        style={{ width: pct(e1) }}
                      >
                        {e1 > 2 && (
                          <div className="absolute inset-y-0 left-0 w-2 bg-gradient-to-l from-transparent to-amber-200/95" />
                        )}
                      </div>
                      <div className="pointer-events-none absolute inset-x-0 top-0 h-[40%] bg-white/15" />
                    </div>
                    {isAwk1 && (
                      <span className="animate-pulse font-display text-[10px] font-extrabold uppercase tracking-[0.26em] text-red-400 drop-shadow-[0_0_8px_rgba(239,68,68,0.9)]">
                        DESPERTAR
                      </span>
                    )}
                  </div>
                </div>
              );
            })()}
          </div>

          {/* Minimal Brutal Combo Counter (appears dynamically only on 2+ hit streaks) */}
          {hudP.combo.map(
            (c: number, i: number) =>
              c >= 2 && (
                <div key={i} className={`absolute top-24 ${i === 0 ? "left-7" : "right-7 text-right"}`}>
                  <div
                    className="font-display text-6xl font-extrabold leading-none text-red-500"
                    style={{ textShadow: "0 4px 18px rgba(0,0,0,0.92)" }}
                  >
                    {c}
                    <span className="ml-2 text-lg tracking-[0.26em] text-zinc-100">HITS</span>
                  </div>
                </div>
              ),
          )}

          {hudP.counter && mode !== "ai" && !comboCaption && (
            <div className="absolute bottom-14 left-1/2 -translate-x-1/2 animate-pulse font-display text-sm font-bold uppercase tracking-[0.32em] text-amber-300 drop-shadow-[0_2px_10px_rgba(0,0,0,0.9)]">
              CONTRA-GOLPE [E]
            </div>
          )}

          {banner && matchWinner === null && (
            <div
              className="font-display absolute inset-x-0 top-[34%] text-center text-8xl font-extrabold tracking-[0.2em] text-white"
              style={{ textShadow: "0 6px 28px rgba(0,0,0,0.92)", animation: "popBanner 0.45s ease-out" }}
            >
              {banner}
            </div>
          )}

          {/* Training Panel */}
          {mode === "training" && (
            <div className="pointer-events-auto absolute bottom-4 left-4 w-72 border border-white/15 bg-stone-950/88 p-3 text-xs uppercase tracking-wider text-stone-200">
              <div className="mb-1.5 font-mono text-red-400">Treino · Histórico</div>
              <div className="flex h-7 flex-wrap items-center gap-1">
                {hudP.hist.map((h: string, i: number) => (
                  <span key={i} className="border border-white/25 px-1.5 py-0.5 font-mono text-[10px]">
                    {KEYSYM[h] ?? h.toUpperCase()}
                  </span>
                ))}
              </div>
              <div className="mt-2 font-mono text-[10px] text-stone-400">Oponente</div>
              <div className="mt-1 flex gap-1">
                {(["dummy", "dummyGuard", "ai"] as Control[]).map((c) => (
                  <NavBtn
                    key={c}
                    small
                    active={match.current?.control[1] === c}
                    onClick={() => {
                      match.current!.control[1] = c;
                      force((x) => x + 1);
                    }}
                  >
                    {c === "dummy" ? "Parado" : c === "dummyGuard" ? "Guarda" : "IA"}
                  </NavBtn>
                ))}
              </div>
              {hudP.move &&
                (() => {
                  const mv = MOVES.find((m) => m.id === hudP.move)!;
                  const t = timingOf(mv);
                  return (
                    <div className="mt-2 font-mono text-[10px] leading-5 text-stone-300">
                      <div className="font-bold text-white">{mv.label}</div>
                      Início {Math.round(t.aStart / mv.rate)}f · Contato {Math.round(t.contact / mv.rate)}f · Dano {mv.dmg}
                    </div>
                  );
                })()}
            </div>
          )}

          {/* AI vs AI Telemetry */}
          {mode === "ai" && (
            <div className="pointer-events-auto absolute bottom-4 left-1/2 w-[28rem] -translate-x-1/2 border border-white/15 bg-stone-950/88 p-3 text-xs uppercase tracking-wider text-stone-200">
              <div className="mb-2 font-mono text-red-400">Sparring IA vs IA</div>
              <table className="w-full font-mono text-[11px]">
                <thead className="text-stone-400">
                  <tr>
                    <td></td>
                    <td>Acertos</td>
                    <td>Bloq</td>
                    <td>Dano</td>
                    <td>Combo</td>
                  </tr>
                </thead>
                <tbody>
                  {[0, 1].map((i) => (
                    <tr key={i}>
                      <td>{D[sel[i]].name}</td>
                      <td>{hudP.stats[i].hits}</td>
                      <td>{hudP.stats[i].blocks}</td>
                      <td>{hudP.stats[i].dmg.toFixed(0)}</td>
                      <td>{hudP.stats[i].maxCombo}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className="mt-2 flex items-center gap-2 text-[11px]">
                Nível IA
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={settings.difficulty}
                  onChange={(e) => setSettings({ ...settings, difficulty: Number(e.target.value) })}
                  className="accent-red-600"
                />
              </div>
            </div>
          )}
        </div>
      )}

      {/* VICTORY / DEFEAT MODAL (Match End) */}
      {inGame && matchWinner !== null && hudP && (
        <div className="absolute inset-0 z-30 flex items-center justify-center bg-stone-950/78">
          <div className="w-[460px] border-t-4 border-red-600 bg-stone-950/96 p-8 shadow-2xl">
            <div className="font-mono text-xs uppercase tracking-[0.4em] text-amber-400">
              {matchWinner === 0 ? "Vitória" : "Derrota"} · Fim de Combate
            </div>
            <div className="font-display mt-1 text-5xl font-extrabold tracking-[0.1em] text-white">
              {D[sel[matchWinner]].name} VENCE
            </div>
            <div className="mt-5 grid grid-cols-3 gap-3 border-y border-white/15 py-3 text-center">
              <div>
                <div className="font-mono text-[10px] uppercase tracking-widest text-stone-400">Golpes</div>
                <div className="font-display text-2xl font-bold text-white">{hudP.stats[0].hits}</div>
              </div>
              <div>
                <div className="font-mono text-[10px] uppercase tracking-widest text-stone-400">Maior Combo</div>
                <div className="font-display text-2xl font-bold text-amber-300">{hudP.stats[0].maxCombo}×</div>
              </div>
              <div>
                <div className="font-mono text-[10px] uppercase tracking-widest text-stone-400">Dano Total</div>
                <div className="font-display text-2xl font-bold text-red-400">{Math.round(hudP.stats[0].dmg)}</div>
              </div>
            </div>
            <div className="mt-6 flex flex-col gap-2">
              <NavBtn primary dataStart onClick={restartCurrentMatch}>
                {matchWinner === 0 ? "Lutar Novamente" : "Tentar Novamente"}
              </NavBtn>
              <NavBtn
                onClick={() => {
                  toMenu("select");
                  showcase(0, sel);
                }}
              >
                Trocar Lutadores ou Arena
              </NavBtn>
              <NavBtn onClick={() => toMenu("menu")}>Menu Principal</NavBtn>
            </div>
          </div>
        </div>
      )}

      {/* PAUSE MODAL */}
      {inGame && paused && matchWinner === null && (
        <div className="absolute inset-0 z-30 flex items-center justify-center bg-stone-950/78">
          <div className="flex w-80 flex-col gap-2 border-t-4 border-red-600 bg-stone-950/95 p-7">
            <div className="font-display mb-2 text-4xl font-extrabold tracking-[0.2em]">PAUSADO</div>
            <NavBtn
              primary
              onClick={() => {
                view.current!.paused = false;
                input.current!.paused = false;
                setPaused(false);
              }}
            >
              Continuar
            </NavBtn>
            <NavBtn onClick={restartCurrentMatch}>Reiniciar Luta</NavBtn>
            <NavBtn onClick={() => setScreen("controls")}>Controles</NavBtn>
            <NavBtn onClick={() => setScreen("settings")}>Configurações</NavBtn>
            <NavBtn onClick={() => toMenu("menu")}>Menu Principal</NavBtn>
          </div>
        </div>
      )}

      {/* SETTINGS */}
      {showUI("settings") && (
        <Panel
          title="Configurações"
          onBack={() => (match.current && view.current && !view.current.showcase ? setScreen("game") : setScreen("menu"))}
        >
          <Choice label="Sangue" k="blood" opts={[[0, "Desligado"], [1, "Suave"], [2, "Realista"]]} />
          <Choice label="Raio-X 3D" k="xray" opts={[["off", "Off"], ["heavy", "Críticos / KO"], ["all", "Todos Golpes"]]} />
          <Slider label="Câmera Lenta" k="slowmo" />
          <Slider label="Tremor de Câmera" k="shake" />
          <Choice label="Desfoque de Movimento" k="blur" opts={[[true, "Ligado"], [false, "Desligado"]]} />
          <Choice label="Qualidade Gráfica" k="quality" opts={[["high", "Alta (Sombras)"], ["low", "Desempenho"]]} />
          <Slider label="Dificuldade IA" k="difficulty" />
          <Slider label="Tempo do Round (s)" k="roundTime" min={30} max={99} step={1} />
          <Slider label="Volume Geral" k="master" />
          <Slider label="Música (Taiko)" k="music" />
          <Slider label="Efeitos Sonoros" k="sfx" />
          <div className="mt-4">
            <NavBtn small onClick={() => setSettings({ ...DEFAULT_SETTINGS })}>
              Restaurar Padrão
            </NavBtn>
          </div>
        </Panel>
      )}

      {/* CONTROLS */}
      {showUI("controls") && (
        <Panel
          title="Controles & Golpes"
          onBack={() => {
            input.current!.capture = null;
            setRebinding(null);
            setScreen(view.current && !view.current.showcase ? "game" : "menu");
          }}
          wide
        >
          <div className="mb-3 font-mono text-[11px] uppercase tracking-[0.22em] text-stone-400">
            Clique em um botão para redefinir tecla ou controle · Gamepad: {input.current?.padName() ?? "não conectado"}
          </div>
          <div className="grid grid-cols-2 gap-x-8">
            <div>
              {ACTIONS.map((a) => (
                <div key={a} className="flex items-center justify-between border-b border-white/10 py-1 text-xs uppercase tracking-wider text-stone-200">
                  <span className="w-44">{ACTION_LABEL[a]}</span>
                  <div className="flex gap-1">
                    <NavBtn small active={rebinding === a + "kb"} onClick={() => rebind(a, "kb")}>
                      {rebinding === a + "kb" ? "tecla…" : keyName(input.current!.bind.kb[a])}
                    </NavBtn>
                    <NavBtn small active={rebinding === a + "pad"} onClick={() => rebind(a, "pad")}>
                      {rebinding === a + "pad" ? "botão…" : "PAD " + input.current!.bind.pad[a]}
                    </NavBtn>
                  </div>
                </div>
              ))}
              <div className="mt-3">
                <NavBtn
                  small
                  onClick={() => {
                    input.current!.reset();
                    force((x) => x + 1);
                  }}
                >
                  Restaurar Controles
                </NavBtn>
              </div>
            </div>
            <div className="max-h-[60vh] overflow-auto pr-2 font-mono text-[11px] uppercase tracking-wider text-stone-300">
              <div className="mb-1.5 font-bold text-red-400">Técnicas Kyokushin</div>
              {MOVES.map((m) => (
                <div key={m.id} className="flex justify-between border-b border-white/10 py-0.5">
                  <span>
                    {m.jp} · {m.label}
                  </span>
                  <span className="text-amber-300">
                    {m.id === "diveKick"
                      ? "W+D+J/K/L (ar)"
                      : m.btn === "ctx"
                        ? "F (Ki cheio)"
                        : m.btn === "counter"
                          ? "E após bloqueio"
                          : `${{ "": "", down: "S+", fwd: "D+", back: "A+", up: "W+" }[m.mod]}${{ lp: "U", mp: "I", hp: "O", lk: "J", mk: "K", hk: "L" }[m.btn as string]}`}
                  </span>
                </div>
              ))}
              <div className="mb-1.5 mt-4 font-bold text-red-400">Combos Encadeados</div>
              {COMBOS.map((c) => (
                <div key={c.name} className="flex justify-between border-b border-white/10 py-0.5">
                  <span>{c.name}</span>
                  <span className="text-stone-400">{c.note}</span>
                </div>
              ))}
            </div>
          </div>
        </Panel>
      )}

      {/* AI QA LAB */}
      {showUI("lab") && (
        <Panel title="Laboratório QA · Simulação de Combate" onBack={() => setScreen("menu")} wide>
          <div className="flex items-center gap-3">
            <NavBtn small active onClick={runTheLab}>
              {lab.running ? "Executando…" : "Executar Agentes (A–G)"}
            </NavBtn>
            {lab.rep && (
              <NavBtn
                small
                onClick={() => {
                  const b = new Blob([JSON.stringify(lab.rep, null, 2)], { type: "application/json" });
                  const a = document.createElement("a");
                  a.href = URL.createObjectURL(b);
                  a.download = "kyokushin-lab-report.json";
                  a.click();
                }}
              >
                Baixar JSON
              </NavBtn>
            )}
            <div className="flex-1">
              <div className="h-1.5 bg-white/15">
                <div className="h-full bg-red-600 transition-all" style={{ width: pct(lab.p * 100) }} />
              </div>
              <div className="mt-1 font-mono text-[10px] uppercase tracking-wider text-stone-400">{lab.msg}</div>
            </div>
          </div>
          <div className="mt-3 max-h-[58vh] overflow-auto font-mono text-[11px] uppercase tracking-wider text-stone-200">
            {!lab.rep && (
              <table className="w-full">
                <thead className="text-stone-400">
                  <tr>
                    <td>Clipe</td>
                    <td>Dur.</td>
                    <td>Fr.</td>
                    <td>Membro</td>
                    <td>Contato</td>
                    <td>Altura</td>
                  </tr>
                </thead>
                <tbody>
                  {(REPORT as any[]).map((r) => (
                    <tr key={r.name} className="border-b border-white/10">
                      <td>{r.name.replace("AmineSAADI_", "")}</td>
                      <td>{r.duration.toFixed(2)}s</td>
                      <td>{r.frames}</td>
                      <td>{r.strikeLimb ?? "—"}</td>
                      <td>{r.strikeLimb ? r.contactFrame : "—"}</td>
                      <td>{r.strikeLimb ? r.height.toFixed(2) + " " + r.heightBand : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            {lab.rep && (
              <div>
                <div className="mb-2 text-stone-300">
                  Concluído em {lab.rep.seconds.toFixed(1)}s · {lab.rep.perf.stepMs.toFixed(2)} ms/step · {lab.rep.perf.clips} clipes ·{" "}
                  {lab.rep.perf.tris} tris
                </div>
                <div className="mb-2 flex flex-wrap gap-1">
                  {"ABCDEFG".split("").map((a) => {
                    const it = lab.rep!.items.filter((i) => i.agent === a);
                    if (!it.length) return null;
                    const ok = it.filter((i) => i.ok).length;
                    return (
                      <NavBtn key={a} small active={labOpen === a} onClick={() => setLabOpen(a)}>
                        {a} · {ok}/{it.length}
                      </NavBtn>
                    );
                  })}
                </div>
                <table className="w-full">
                  <tbody>
                    {lab.rep.items
                      .filter((i) => i.agent === labOpen)
                      .map((i, k) => (
                        <tr key={k} className="border-b border-white/10">
                          <td className={`w-14 ${i.ok ? "text-emerald-400" : "text-red-400"}`}>{i.ok ? "PASS" : "FAIL"}</td>
                          <td className="w-56">{i.name}</td>
                          <td className="text-stone-400">{i.detail}</td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </Panel>
      )}
    </div>
  );
}

function Panel({ title, children, onBack, wide }: { title: string; children: React.ReactNode; onBack: () => void; wide?: boolean }) {
  return (
    <div className="absolute inset-0 z-30 flex items-center justify-center bg-stone-950/86">
      <div className={`border-t-4 border-red-600 bg-stone-950/96 p-7 shadow-2xl ${wide ? "w-[min(1100px,94vw)]" : "w-[640px]"}`}>
        <div className="mb-5 flex items-center justify-between">
          <div className="font-display text-3xl font-extrabold uppercase tracking-[0.18em]">{title}</div>
          <NavBtn small onClick={onBack}>
            Voltar
          </NavBtn>
        </div>
        {children}
      </div>
    </div>
  );
}
