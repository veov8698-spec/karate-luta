import { Btn } from "./moves";
import { DEFAULT_SETTINGS, Intent, Settings, emptyIntent } from "./match";

// ---------------------------------------------------------------- settings
export function loadSettings(): Settings {
  try {
    return { ...DEFAULT_SETTINGS, ...JSON.parse(localStorage.getItem("kyokushin.settings.v2") || "{}") };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}
export const saveSettings = (s: Settings) => localStorage.setItem("kyokushin.settings.v2", JSON.stringify(s));

// ---------------------------------------------------------------- audio (fully synthesised, no external files)
class Audio {
  ctx: AudioContext | null = null;
  master!: GainNode;
  sfxG!: GainNode;
  musG!: GainNode;
  noise!: AudioBuffer;
  musicOn = false;
  step16 = 0;
  next = 0;
  timer: number | undefined;
  lp!: BiquadFilterNode;
  vol = { master: 0.8, music: 0.5, sfx: 0.9 };
  init() {
    if (this.ctx) {
      if (this.ctx.state === "suspended") this.ctx.resume();
      return;
    }
    const C = window.AudioContext || (window as any).webkitAudioContext;
    this.ctx = new C();
    const c = this.ctx;
    this.master = c.createGain();
    this.sfxG = c.createGain();
    this.musG = c.createGain();
    this.lp = c.createBiquadFilter();
    this.lp.type = "lowpass";
    this.lp.frequency.value = 18000;
    this.musG.connect(this.lp).connect(this.master);
    this.sfxG.connect(this.master);
    this.master.connect(c.destination);
    const len = c.sampleRate * 2;
    this.noise = c.createBuffer(1, len, c.sampleRate);
    const d = this.noise.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      last = (last + 0.02 * w) / 1.02;
      d[i] = w * 0.6 + last * 3;
    }
    this.setVol(this.vol.master, this.vol.music, this.vol.sfx);
    this.ambience();
  }
  setVol(m: number, mu: number, s: number) {
    this.vol = { master: m, music: mu, sfx: s };
    if (!this.ctx) return;
    this.master.gain.value = m;
    this.musG.gain.value = mu * 0.8;
    this.sfxG.gain.value = s;
  }
  private nz(dur: number, type: BiquadFilterType, f0: number, f1: number, q: number, g: number, delay = 0, dest?: AudioNode) {
    const c = this.ctx!;
    const t = c.currentTime + delay;
    const src = c.createBufferSource();
    src.buffer = this.noise;
    src.playbackRate.value = 0.8 + Math.random() * 0.5;
    const fl = c.createBiquadFilter();
    fl.type = type;
    fl.Q.value = q;
    fl.frequency.setValueAtTime(f0, t);
    fl.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    const gn = c.createGain();
    gn.gain.setValueAtTime(0.0001, t);
    gn.gain.exponentialRampToValueAtTime(g, t + Math.min(0.012, dur / 3));
    gn.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(fl).connect(gn).connect(dest ?? this.sfxG);
    src.start(t, Math.random() * 1.5, dur + 0.05);
  }
  private tone(f0: number, f1: number, dur: number, g: number, type: OscillatorType = "sine", delay = 0, dest?: AudioNode) {
    const c = this.ctx!;
    const t = c.currentTime + delay;
    const o = c.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(15, f1), t + dur);
    const gn = c.createGain();
    gn.gain.setValueAtTime(g, t);
    gn.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(gn).connect(dest ?? this.sfxG);
    o.start(t);
    o.stop(t + dur + 0.05);
  }
  private shaper: WaveShaperNode | null = null;
  private arenaFilter: BiquadFilterNode | null = null;
  private arenaEcho: DelayNode | null = null;
  private arenaEchoGain: GainNode | null = null;
  private arenaId = "dojo";
  setArenaAcoustics(id: string) {
    this.arenaId = id;
    if (!this.ctx || !this.arenaFilter || !this.arenaEcho || !this.arenaEchoGain) return;
    const t = this.ctx.currentTime;
    if (id === "snow") {
      // Snowfield: heavily damped, muffled heavy bass impact (snow absorbs highs!)
      this.arenaFilter.frequency.setTargetAtTime(1650, t, 0.05);
      this.arenaEcho.delayTime.setTargetAtTime(0.09, t, 0.05);
      this.arenaEchoGain.gain.setTargetAtTime(0.14, t, 0.05);
    } else if (id === "tokyo") {
      // Wet Shinjuku alley: moody muffled bass + crisp wet urban canyon slapback echo
      this.arenaFilter.frequency.setTargetAtTime(2450, t, 0.05);
      this.arenaEcho.delayTime.setTargetAtTime(0.135, t, 0.05);
      this.arenaEchoGain.gain.setTargetAtTime(0.26, t, 0.05);
    } else {
      // Dojo / sanctuary / concrete: tight warm wood/stone room thump
      this.arenaFilter.frequency.setTargetAtTime(2900, t, 0.05);
      this.arenaEcho.delayTime.setTargetAtTime(0.068, t, 0.05);
      this.arenaEchoGain.gain.setTargetAtTime(0.18, t, 0.05);
    }
  }
  private getPunchBus(): AudioNode {
    if (!this.shaper && this.ctx) {
      const ws = this.ctx.createWaveShaper();
      const curve = new Float32Array(256);
      for (let i = 0; i < 256; i++) {
        const x = (i * 2) / 256 - 1;
        curve[i] = Math.tanh(x * 2.6);
      }
      ws.curve = curve;
      const af = this.ctx.createBiquadFilter();
      af.type = "lowpass";
      af.frequency.value = 2600;
      af.Q.value = 0.72;
      const echo = this.ctx.createDelay(0.4);
      echo.delayTime.value = 0.085;
      const echoLp = this.ctx.createBiquadFilter();
      echoLp.type = "lowpass";
      echoLp.frequency.value = 780;
      const echoG = this.ctx.createGain();
      echoG.gain.value = 0.20;
      ws.connect(af);
      af.connect(this.sfxG);
      af.connect(echo).connect(echoLp).connect(echoG).connect(this.sfxG);
      this.shaper = ws;
      this.arenaFilter = af;
      this.arenaEcho = echo;
      this.arenaEchoGain = echoG;
      this.setArenaAcoustics(this.arenaId);
    }
    return this.shaper ?? this.sfxG;
  }
  hit(kind: "punch" | "kick" | "elbow" | "knee", power: number, region: string, blocked: boolean, decap = false) {
    if (!this.ctx) return;
    const k = 0.52 + power * 0.28;
    const bus = this.getPunchBus();
    if (blocked) {
      // Layer 1: tight forearm impact slap + Layer 2: low guard thud + Layer 3: cloth snap
      this.nz(0.11, "bandpass", 1100, 320, 1.3, 0.72 * k);
      this.tone(125, 58, 0.12, 0.52, "triangle");
      this.nz(0.06, "highpass", 2800, 1800, 1.1, 0.14);
      return;
    }
    // Layer 1: Dry contact crack (differentiated by limb & target region!)
    const regBoost = region === "head" ? 1.25 : region === "legs" ? 0.88 : 1.0;
    if (kind === "punch") {
      this.nz(0.085, "bandpass", 1650 + Math.random() * 450, 320, 0.9, 0.92 * k * regBoost, 0, bus);
      this.nz(0.032, "highpass", 3400, 2000, 1.6, 0.35 * k, 0);
    } else if (kind === "elbow" || kind === "knee") {
      // Sharp bony impact crack (dense mid-high snap + vicious sub thump)
      this.nz(0.07, "bandpass", 2400 + Math.random() * 400, 620, 1.8, 1.05 * k * regBoost, 0, bus);
      this.tone(420, 110, 0.08, 0.55 * k, "triangle", 0, bus);
    } else {
      // Heavy whip-crack kick + air displacement slap
      this.nz(0.15, "bandpass", 920 + Math.random() * 340, 210, 0.95, 1.05 * k * regBoost, 0, bus);
      this.nz(0.048, "highpass", 2800, 1600, 1.2, 0.32 * k, 0);
    }
    // Layer 2: Cinematic muffled meat-impact punch + deep chest thump (matches user's 2 dry muffled punch audio refs!)
    const subF0 = kind === "kick" || kind === "knee" ? 112 : 152;
    const subF1 = power >= 3 ? 28 : 40;
    this.tone(subF0 + Math.random() * 14, subF1, 0.17 + power * 0.048, Math.min(1.12, 0.84 * k), "sine", 0.003, bus);
    // Muffled low-mid body cavity thud (260Hz -> 78Hz) routed through arena acoustic filter/echo!
    this.nz(0.11 + power * 0.03, "lowpass", 520 + power * 90, 115, 0.9, 0.82 * k, 0.002, bus);
    this.tone(240, 68, 0.095, 0.44 * k, "triangle", 0.004, bus);
    // Layer 3: Wind pressure gust on medium/heavy strikes
    if (power >= 2) {
      this.nz(0.18 + power * 0.05, "bandpass", 650, 180, 0.7, 0.28 * k, 0.015);
    }
    // Layer 4: Secondary reaction (visceral bone fracture crack on heavy head/limb impacts, finishers & KOs)
    if (decap) {
      this.bone(true);
      this.gore(true);
      this.boom(true);
    } else if (region === "head" && power >= 3) {
      this.bone(power >= 4);
      this.gore(false);
    }
  }
  bone(heavy = true) {
    if (!this.ctx) return;
    const bus = this.getPunchBus();
    const g = heavy ? 1.0 : 0.68;
    // Layer 1: Primary dry cortical bone snap (sharp high-Q wood/bone transient)
    this.nz(0.055, "bandpass", 3150, 880, 3.6, 0.92 * g, 0.004, bus);
    this.tone(2850, 620, 0.042, 0.44 * g, "square", 0.005, bus);
    this.tone(1820, 410, 0.068, 0.36 * g, "sawtooth", 0.018, bus);
    // Layer 2: Staggered splinter crackle pops (gives unmistakable bone-breaking texture!)
    this.nz(0.042, "bandpass", 3900, 1450, 4.2, 0.68 * g, 0.036, bus);
    if (heavy) {
      this.nz(0.052, "bandpass", 2750, 820, 3.8, 0.62 * g, 0.066, bus);
      this.tone(1460, 340, 0.055, 0.28 * g, "triangle", 0.052, bus);
    }
    // Layer 3: Deep hollow marrow / skull crunch & sub-impact thump
    this.nz(0.14, "bandpass", 760, 190, 2.0, 0.72 * g, 0.016, bus);
    this.tone(heavy ? 118 : 135, 34, heavy ? 0.24 : 0.16, 0.62 * g, "sine", 0.01, bus);
  }
  gore(heavy = false) {
    if (!this.ctx) return;
    this.nz(heavy ? 0.36 : 0.16, "bandpass", heavy ? 1900 : 1400, 340, 1.4, heavy ? 0.55 : 0.24, 0.018);
    if (heavy) {
      this.tone(190, 42, 0.45, 0.55, "sawtooth", 0.01);
      this.nz(0.28, "highpass", 2600, 900, 1.1, 0.32, 0.04);
    }
  }
  slam(heavy = false) {
    if (!this.ctx) return;
    const bus = this.getPunchBus();
    // Heavy body impact against concrete + loose gravel scatter
    this.tone(heavy ? 88 : 105, 26, heavy ? 0.48 : 0.32, heavy ? 0.95 : 0.65, "sine", 0, bus);
    this.nz(heavy ? 0.34 : 0.22, "lowpass", 950, 140, 0.85, heavy ? 0.72 : 0.48, 0, bus);
    this.nz(0.24, "highpass", 2400, 1100, 1.5, heavy ? 0.22 : 0.12, 0.03);
  }
  whoosh(power: number, kind: "punch" | "kick" | "elbow" | "knee" = "punch", spin = false) {
    if (!this.ctx) return;
    const fStart = kind === "kick" ? 360 : kind === "elbow" || kind === "knee" ? 720 : 540;
    const fEnd = kind === "kick" ? 1950 : 2500 + power * 280;
    this.nz(0.19 + power * 0.045 + (spin ? 0.12 : 0), "bandpass", fStart + power * 120, fEnd, spin ? 1.8 : 1.15, 0.2 + power * 0.05);
    this.nz(0.11, "highpass", 2200, 4400, 0.7, 0.055, 0.018);
    if (spin) this.nz(0.24, "bandpass", 1100, 420, 1.6, 0.16, 0.06);
  }
  step(wet: boolean) {
    if (!this.ctx) return;
    if (wet) {
      this.nz(0.2, "bandpass", 1800, 600, 0.7, 0.22);
      this.nz(0.1, "lowpass", 500, 200, 1, 0.14);
    } else this.nz(0.07, "lowpass", 700 + Math.random() * 200, 200, 0.9, 0.18);
  }
  dash() {
    if (!this.ctx) return;
    // Explosive air-rush + gritty concrete shoe-scrape for evasive forward dash
    this.nz(0.18, "bandpass", 520, 1450, 1.4, 0.58);
    this.nz(0.14, "highpass", 1800, 3400, 0.9, 0.24, 0.01);
    this.tone(150, 62, 0.14, 0.28, "triangle");
  }
  cloth() {
    this.ctx && this.nz(0.12, "highpass", 2500, 4500, 0.5, 0.05);
  }
  breath() {
    this.ctx && this.nz(0.55, "bandpass", 700, 1200, 1.5, 0.08);
  }
  kiai() {
    if (!this.ctx) return;
    this.tone(260, 190, 0.28, 0.12, "sawtooth");
    this.nz(0.3, "bandpass", 900, 700, 2, 0.14);
  }
  boom(big = true) {
    if (!this.ctx) return;
    this.tone(70, 24, big ? 1.6 : 0.8, big ? 1.0 : 0.6);
    this.nz(big ? 1.2 : 0.6, "lowpass", 600, 60, 0.8, 0.4);
    // duck the music in slow motion
    const t = this.ctx.currentTime;
    this.lp.frequency.cancelScheduledValues(t);
    this.lp.frequency.setValueAtTime(600, t);
    this.lp.frequency.linearRampToValueAtTime(18000, t + (big ? 2.4 : 1.2));
  }
  ko() {
    this.boom(true);
    this.tone(55, 30, 2.5, 0.5, "triangle", 0.1);
  }
  gong() {
    if (!this.ctx) return;
    this.tone(196, 190, 2.5, 0.25, "triangle");
    this.tone(392, 380, 1.8, 0.1, "sine");
  }
  awaken() {
    if (!this.ctx) return;
    const bus = this.getPunchBus();
    // 1. Earth-shattering sub-bass impact drop + floor collapse slam
    this.tone(92, 22, 1.15, 1.05, "sine", 0, bus);
    this.tone(148, 38, 0.65, 0.72, "triangle", 0.01, bus);
    // 2. Jagged concrete fracture & flying stone crackle
    this.nz(0.18, "bandpass", 2400, 420, 2.2, 0.92, 0.01, bus);
    this.nz(0.45, "lowpass", 920, 110, 0.9, 0.85, 0.02, bus);
    this.nz(0.28, "highpass", 2800, 900, 1.5, 0.42, 0.06);
    // 3. Roaring anime crimson aura ignition & rising pressure roar
    this.nz(1.25, "bandpass", 320, 1650, 1.4, 0.56, 0.05);
    this.tone(110, 220, 0.85, 0.28, "sawtooth", 0.04);
    this.tone(220, 440, 0.95, 0.14, "triangle", 0.08);
    // Subtle dramatic music duck during awakening impact frame
    const t = this.ctx.currentTime;
    this.lp.frequency.cancelScheduledValues(t);
    this.lp.frequency.setValueAtTime(520, t);
    this.lp.frequency.linearRampToValueAtTime(18000, t + 1.35);
  }
  private ambience() {
    const c = this.ctx!;
    const src = c.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const f = c.createBiquadFilter();
    f.type = "lowpass";
    f.frequency.value = 380;
    const g = c.createGain();
    g.gain.value = 0.16;
    src.connect(f).connect(g).connect(this.sfxG);
    src.start();
    const lfo = c.createOscillator();
    lfo.frequency.value = 0.07;
    const lg = c.createGain();
    lg.gain.value = 150;
    lfo.connect(lg).connect(f.frequency);
    lfo.start();
    setInterval(() => {
      if (Math.random() < 0.35) this.tone(900 + Math.random() * 300, 700, 1.2, 0.012, "sine"); // distant metal creak
    }, 5000);
  }
  // restrained taiko + low drone
  startMusic() {
    if (!this.ctx || this.musicOn) return;
    this.musicOn = true;
    const c = this.ctx;
    const drone = [55, 55.4, 82.4].map((f, i) => {
      const o = c.createOscillator();
      o.type = i === 2 ? "sine" : "sawtooth";
      o.frequency.value = f;
      const fl = c.createBiquadFilter();
      fl.type = "lowpass";
      fl.frequency.value = 160;
      const g = c.createGain();
      g.gain.value = i === 2 ? 0.05 : 0.035;
      o.connect(fl).connect(g).connect(this.musG);
      o.start();
      return o;
    });
    void drone;
    this.next = c.currentTime + 0.3;
    const pat = [3, 0, 0, 1, 0, 0, 2, 0, 3, 0, 1, 0, 0, 2, 0, 1]; // 0 rest, 1 ghost, 2 don, 3 accent
    this.timer = window.setInterval(() => {
      while (this.next < c.currentTime + 0.25) {
        const v = pat[this.step16 % 16];
        const bar = Math.floor(this.step16 / 16);
        const t = this.next - c.currentTime;
        if (v && (bar % 4 !== 3 || this.step16 % 16 < 8 || v === 3)) {
          const lvl = v === 3 ? 0.95 : v === 2 ? 0.6 : 0.28;
          this.tone(v === 3 ? 95 : 130, v === 3 ? 38 : 55, v === 3 ? 0.55 : 0.3, lvl, "sine", t, this.musG);
          this.nz(0.09, "lowpass", 1400, 300, 0.8, lvl * 0.55, t, this.musG);
        }
        if (this.step16 % 32 === 24) this.tone(1400, 1380, 0.05, 0.06, "square", t, this.musG); // kane tick
        this.next += 60 / 86 / 4;
        this.step16++;
      }
    }, 80);
  }
  stopMusic() {
    this.musicOn = false;
    if (this.timer) clearInterval(this.timer);
  }
}
export const audio = new Audio();

// ---------------------------------------------------------------- input (keyboard + gamepad, configurable)
export const ACTIONS = ["left", "right", "up", "down", "lp", "mp", "hp", "lk", "mk", "hk", "guard", "dash", "stance", "counter", "ctx"] as const;
export type Action = (typeof ACTIONS)[number];
export const ACTION_LABEL: Record<Action, string> = {
  left: "Move left (A / A,A dash)", right: "Move right (D / D,D dash)", up: "Jump / W+D+Kick Dive (W)", down: "Crouch / low (S)", lp: "Light punch", mp: "Medium punch", hp: "Heavy punch",
  lk: "Light kick", mk: "Medium kick", hk: "Heavy kick", guard: "Guard", dash: "Evasive Dash / Slip (Shift)", stance: "Trocar Base (Q)", counter: "Counter", ctx: "Ki finisher",
};
const DEF_KB: Record<Action, string> = { left: "KeyA", right: "KeyD", up: "KeyW", down: "KeyS", lp: "KeyU", mp: "KeyI", hp: "KeyO", lk: "KeyJ", mk: "KeyK", hk: "KeyL", guard: "Space", dash: "ShiftLeft", stance: "KeyQ", counter: "KeyE", ctx: "KeyF" };
const DEF_PAD: Record<Action, number> = { left: 14, right: 15, up: 12, down: 13, lp: 2, mp: 3, hp: 5, lk: 0, mk: 1, hk: 7, guard: 4, dash: 6, stance: 9, counter: 8, ctx: 11 };
export interface Bindings {
  kb: Record<Action, string>;
  pad: Record<Action, number>;
}
export const keyName = (c: string) => c.replace("Key", "").replace("Digit", "").replace("ShiftLeft", "Shift").replace("ShiftRight", "Shift").replace("Arrow", "↕ ");

export class InputManager {
  bind: Bindings;
  down = new Set<string>();
  queue: Action[] = [];
  padPrev: boolean[] = [];
  lastDirTap: { dir: "left" | "right"; t: number } | null = null;
  capture: ((code: string | number, kind: "kb" | "pad") => void) | null = null;
  history: { label: string; t: number }[] = [];
  paused = false;
  constructor() {
    try {
      const b = JSON.parse(localStorage.getItem("kyokushin.bind") || "null");
      this.bind = b ? { kb: { ...DEF_KB, ...b.kb }, pad: { ...DEF_PAD, ...b.pad } } : { kb: { ...DEF_KB }, pad: { ...DEF_PAD } };
    } catch {
      this.bind = { kb: { ...DEF_KB }, pad: { ...DEF_PAD } };
    }
    window.addEventListener("keydown", (e) => {
      audio.init();
      if (this.capture) {
        e.preventDefault();
        this.capture(e.code, "kb");
        return;
      }
      if (["Space", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.code)) e.preventDefault();
      if (!this.down.has(e.code)) {
        const a = ACTIONS.find((x) => this.bind.kb[x] === e.code);
        if (a) {
          this.queue.push(a);
          // Double-tap D,D or A,A triggers instant evasive dash (in addition to Shift!)
          if (a === "left" || a === "right") {
            const now = performance.now();
            if (this.lastDirTap && this.lastDirTap.dir === a && now - this.lastDirTap.t < 260) {
              this.queue.push("dash");
              this.lastDirTap = null;
            } else {
              this.lastDirTap = { dir: a, t: now };
            }
          }
        }
      }
      this.down.add(e.code);
    });
    window.addEventListener("keyup", (e) => this.down.delete(e.code));
    window.addEventListener("blur", () => this.down.clear());
  }
  save() {
    localStorage.setItem("kyokushin.bind", JSON.stringify(this.bind));
  }
  reset() {
    this.bind = { kb: { ...DEF_KB }, pad: { ...DEF_PAD } };
    this.save();
  }
  pad() {
    const p = navigator.getGamepads ? [...navigator.getGamepads()].find((g) => g && g.connected) : null;
    return p || null;
  }
  padName() {
    return this.pad()?.id.slice(0, 40) ?? null;
  }
  private held(a: Action) {
    if (this.down.has(this.bind.kb[a])) return true;
    const p = this.pad();
    if (!p) return false;
    const b = this.bind.pad[a];
    if (p.buttons[b]?.pressed) return true;
    if (a === "left" && p.axes[0] < -0.5) return true;
    if (a === "right" && p.axes[0] > 0.5) return true;
    if (a === "up" && p.axes[1] < -0.6) return true;
    if (a === "down" && p.axes[1] > 0.6) return true;
    return false;
  }
  poll(): Intent {
    const p = this.pad();
    if (p) {
      if (this.capture) p.buttons.forEach((b, i) => { if (b.pressed && !this.padPrev[i]) this.capture!(i, "pad"); });
      ACTIONS.forEach((a) => {
        const b = this.bind.pad[a];
        const now = !!p.buttons[b]?.pressed;
        if (now && !this.padPrev[b]) this.queue.push(a);
      });
      this.padPrev = p.buttons.map((b) => b.pressed);
    }
    const it = emptyIntent();
    if (this.paused || this.capture) {
      this.queue = [];
      return it;
    }
    it.left = this.held("left");
    it.right = this.held("right");
    it.up = this.held("up");
    it.down = this.held("down");
    it.guard = this.held("guard");
    for (const a of this.queue) {
      if (["lp", "mp", "hp", "lk", "mk", "hk"].includes(a)) it.pressed.push(a as Btn);
      if (a === "dash") it.dash = true;
      if (a === "stance") it.stanceSwitch = true;
      if (a === "counter") it.counter = true;
      if (a === "ctx") it.ctx = true;
      this.history.push({ label: a, t: performance.now() });
    }
    this.queue = [];
    const now = performance.now();
    this.history = this.history.filter((h) => now - h.t < 4000).slice(-16);
    return it;
  }
}
