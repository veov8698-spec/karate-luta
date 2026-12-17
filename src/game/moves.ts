// Move table: all animations come from the real UE4.27 Kickboxing/Muay Thai V1 & V2 repository database.
// Includes punches, kicks, elbows, knees, spinning strikes, launchers, aerial combos, counters and finishers.
import REPORT from "./report.json";

export type Btn = "lp" | "mp" | "hp" | "lk" | "mk" | "hk";
export type Mod = "" | "down" | "fwd" | "back" | "up";
export type Band = "low" | "mid" | "high";
export type StrikeKind = "fist" | "foot" | "elbow" | "knee";

export interface Move {
  id: string;
  label: string;
  jp: string;
  anim: string;
  btn: Btn | "ctx" | "counter";
  mod: Mod;
  rate: number;
  dmg: number;
  power: 1 | 2 | 3 | 4;
  stun: number;
  push: number;
  kind: "punch" | "kick" | "elbow" | "knee";
  jump?: boolean;
  kd?: boolean;
  leg?: boolean;
  spin?: boolean;
  launcher?: boolean;
  decapCapable?: boolean;
  /** Exact anatomical bone & timing override for clips where offline report picked a pivot foot */
  overrideLimb?: string;
  overrideKind?: StrikeKind;
  overrideActive?: [number, number, number]; // [start, contact, end]
}

const A = (n: string) => (/^(540|AXE|BACK_KICK|BICYCLE|WHEEL|MOVE|DOWN_ELBOWS|SIDE_ELBOWS|UPPERCUT_ELBOWS|SPINNING_)/.test(n) ? n : "AmineSAADI_" + n);

export const MOVES: Move[] = [
  // ---- Punches & Elbows (blistering rapid punches, heavy hooks & full A/D/W/S directional moveset) ----
  { id: "jab", label: "Jab (Seiken tsuki)", jp: "正拳突き", anim: A("JAB_01"), btn: "lp", mod: "", rate: 2.28, dmg: 4, power: 1, stun: 0.44, push: 0.12, kind: "punch" },
  { id: "cross", label: "Gyaku-zuki", jp: "逆突き", anim: A("CROSS_01"), btn: "mp", mod: "", rate: 2.14, dmg: 7, power: 2, stun: 0.52, push: 0.22, kind: "punch" },
  { id: "backHook", label: "Mawashi tsuki", jp: "廻し突き", anim: A("BACK_HOOK"), btn: "hp", mod: "", rate: 1.92, dmg: 10, power: 3, stun: 0.62, push: 0.36, kind: "punch", decapCapable: true },
  { id: "leadHook", label: "Kake-te tsuki", jp: "掛け手突き", anim: A("LEAD_HOOK"), btn: "hp", mod: "fwd", rate: 2.04, dmg: 8, power: 2, stun: 0.54, push: 0.26, kind: "punch" },
  { id: "leadUpper", label: "Age-zuki (Uppercut)", jp: "上げ突き", anim: A("LEAD_UPPERCUT"), btn: "lp", mod: "up", rate: 1.84, dmg: 7, power: 2, stun: 0.54, push: 0.2, kind: "punch", launcher: true },
  { id: "backUpper", label: "Gyaku Age-zuki", jp: "逆上げ突き", anim: A("BACK_UPPERCUT"), btn: "mp", mod: "up", rate: 1.76, dmg: 8, power: 2, stun: 0.56, push: 0.24, kind: "punch", launcher: true },
  { id: "elbowSide", label: "Hiji-ate (Cotovelada Dir.)", jp: "肘当て", anim: A("SIDE_ELBOWS_RIGHT"), btn: "mp", mod: "fwd", rate: 1.74, dmg: 9, power: 3, stun: 0.62, push: 0.28, kind: "elbow", overrideLimb: "lowerarm_r", overrideKind: "elbow", overrideActive: [13, 18, 22] },
  { id: "elbowSideL", label: "Hiji-ate (Cotovelada Esq.)", jp: "左肘当て", anim: A("SIDE_ELBOWS_LEFT"), btn: "mp", mod: "fwd", rate: 1.76, dmg: 9, power: 3, stun: 0.62, push: 0.26, kind: "elbow", overrideLimb: "lowerarm_l", overrideKind: "elbow", overrideActive: [12, 17, 22] },
  { id: "elbowUp", label: "Age-hiji (Cotovelo Asc.)", jp: "上げ肘", anim: A("UPPERCUT_ELBOWS_RIGHT"), btn: "hp", mod: "up", rate: 1.72, dmg: 10, power: 3, stun: 0.66, push: 0.26, kind: "elbow", launcher: true, overrideLimb: "lowerarm_r", overrideKind: "elbow", overrideActive: [12, 16, 20] },
  { id: "elbowUpL", label: "Age-hiji Esq.", jp: "左上げ肘", anim: A("UPPERCUT_ELBOWS_LEFT"), btn: "hp", mod: "up", rate: 1.74, dmg: 10, power: 3, stun: 0.66, push: 0.26, kind: "elbow", launcher: true, overrideLimb: "lowerarm_l", overrideKind: "elbow", overrideActive: [12, 16, 20] },
  { id: "elbowDown", label: "Otoshi-hiji (Cotovelo Desc.)", jp: "落とし肘", anim: A("DOWN_ELBOWS_RIGHT"), btn: "lp", mod: "back", rate: 1.76, dmg: 8, power: 2, stun: 0.56, push: 0.22, kind: "elbow", overrideLimb: "lowerarm_r", overrideKind: "elbow", overrideActive: [13, 20, 24] },
  { id: "elbowDownL", label: "Otoshi-hiji Esq.", jp: "左落とし肘", anim: A("DOWN_ELBOWS_LEFT"), btn: "lp", mod: "back", rate: 1.78, dmg: 8, power: 2, stun: 0.56, push: 0.22, kind: "elbow", overrideLimb: "lowerarm_l", overrideKind: "elbow", overrideActive: [11, 16, 21] },
  { id: "spinFist", label: "Uraken Uchi (Giro)", jp: "裏拳打ち", anim: A("SPINNING_BACK_FIST"), btn: "mp", mod: "back", rate: 2.12, dmg: 11, power: 3, stun: 0.66, push: 0.4, kind: "punch", spin: true, decapCapable: true, overrideLimb: "hand_r", overrideKind: "fist", overrideActive: [13, 17, 22] },
  { id: "spinElbow", label: "Ushiro Hiji (Cotovelada Giro)", jp: "後ろ肘", anim: A("SPINNING_BACK_ELBOW"), btn: "hp", mod: "back", rate: 2.08, dmg: 13, power: 3, stun: 0.72, push: 0.44, kind: "elbow", spin: true, kd: true, decapCapable: true, overrideLimb: "lowerarm_r", overrideKind: "elbow", overrideActive: [14, 21, 28] },

  // ---- Kicks & Knees (Whip-fast kicks & spinning strikes! A+Chute = Giratórios, W = Pulo + Aéreo, S+Chute = Baixos) ----
  { id: "lowL", label: "Gedan Mawashi (Lead)", jp: "下段廻し蹴り", anim: A("LOW_KICK_LEFT"), btn: "lk", mod: "", rate: 2.16, dmg: 6, power: 1, stun: 0.46, push: 0.16, kind: "kick", leg: true },
  { id: "lowR", label: "Gedan Mawashi (Pesado)", jp: "下段廻し蹴り", anim: A("LOW_KICK_RIGHT"), btn: "lk", mod: "down", rate: 2.12, dmg: 9, power: 2, stun: 0.56, push: 0.24, kind: "kick", leg: true, overrideActive: [21, 27, 32] },
  { id: "kneeL", label: "Hiza-geri (Joelhada)", jp: "膝蹴り", anim: A("LEFT_STRAIGHT_KNEE"), btn: "lk", mod: "fwd", rate: 1.94, dmg: 9, power: 2, stun: 0.6, push: 0.28, kind: "knee", overrideLimb: "calf_l", overrideKind: "knee", overrideActive: [23, 27, 31] },
  { id: "kneeR", label: "Hiza-geri Alta", jp: "重膝蹴り", anim: A("RIGHT_STRAIGHT_KNEE"), btn: "lk", mod: "up", rate: 1.9, dmg: 11, power: 3, stun: 0.66, push: 0.36, kind: "knee", kd: true, overrideLimb: "calf_r", overrideKind: "knee", overrideActive: [24, 28, 32] },
  { id: "teep", label: "Mae-geri (Frontal)", jp: "前蹴り", anim: A("LEFT_TEEP__FRONT_KICK_"), btn: "mk", mod: "", rate: 2.08, dmg: 6, power: 1, stun: 0.52, push: 0.38, kind: "kick" },
  { id: "teepR", label: "Mae-geri Pesado", jp: "強前蹴り", anim: A("RIGHT_TEEP__FRONT_KICK_"), btn: "mk", mod: "fwd", rate: 2.04, dmg: 8, power: 2, stun: 0.56, push: 0.44, kind: "kick" },
  { id: "wheel", label: "Ushiro Mawashi-geri (Giro)", jp: "後ろ廻し蹴り", anim: "WHEEL_KICK", btn: "mk", mod: "back", rate: 2.18, dmg: 13, power: 3, stun: 0.7, push: 0.5, kind: "kick", spin: true, kd: true, decapCapable: true },
  { id: "spinLowKnee", label: "Kansetsu Ushiro-geri (Giratório Joelho)", jp: "関節後ろ蹴り", anim: A("LOW_KICK_RIGHT"), btn: "lk", mod: "back", rate: 2.18, dmg: 11, power: 3, stun: 0.66, push: 0.34, kind: "kick", leg: true, spin: true, overrideLimb: "ball_r", overrideKind: "foot", overrideActive: [18, 27, 36] },
  { id: "round", label: "Jodan Mawashi-geri (Cabeça Lateral)", jp: "上段廻し蹴り", anim: A("ROUNDHOUSE_KICK"), btn: "hk", mod: "", rate: 2.18, dmg: 14, power: 3, stun: 0.74, push: 0.52, kind: "kick", kd: true, decapCapable: true, overrideLimb: "ball_r", overrideKind: "foot", overrideActive: [22, 27, 34] },
  { id: "switch", label: "Switch Kick (Mawashi Esq.)", jp: "上段左廻し蹴り", anim: A("SWITCH_KICK"), btn: "hk", mod: "fwd", rate: 2.14, dmg: 12, power: 3, stun: 0.68, push: 0.44, kind: "kick", decapCapable: true },
  { id: "axe", label: "Uchi Kakato Otoshi (Machado Topo)", jp: "内踵落とし", anim: "AXE_KICK", btn: "mk", mod: "up", rate: 1.95, dmg: 15, power: 3, stun: 0.78, push: 0.32, kind: "kick", kd: true, decapCapable: true, overrideLimb: "ball_r", overrideKind: "foot", overrideActive: [21, 25, 31] },
  // ---- New Animations from `animacoes luta` GLB pack ----
  { id: "snapKick", label: "Mae-geri Chicote", jp: "前蹴り速射", anim: "Kick", btn: "lp", mod: "down", rate: 1.55, dmg: 8, power: 2, stun: 0.56, push: 0.36, kind: "kick", overrideLimb: "foot_r", overrideKind: "foot", overrideActive: [7, 13, 19] },
  { id: "leadRoundhouse", label: "Mawashi-geri Frontal", jp: "前廻し蹴り", anim: "Kick_-_lead_roundhouse_right", btn: "mp", mod: "down", rate: 2.15, dmg: 11, power: 3, stun: 0.66, push: 0.42, kind: "kick", overrideLimb: "foot_r", overrideKind: "foot", overrideActive: [22, 32, 44] },
  { id: "kneeStrikeNew", label: "Hiza-geri Explosiva", jp: "強膝蹴り", anim: "Kick_-_knee_strike", btn: "hp", mod: "down", rate: 1.38, dmg: 12, power: 3, stun: 0.68, push: 0.32, kind: "knee", overrideLimb: "calf_r", overrideKind: "knee", overrideActive: [6, 11, 16] },
  { id: "crescentKick", label: "Mikazuki-geri (Meia-Lua)", jp: "三日月蹴り", anim: "Kick_-_crescent_left", btn: "hk", mod: "down", rate: 1.95, dmg: 12, power: 3, stun: 0.68, push: 0.44, kind: "kick", spin: true, overrideLimb: "foot_l", overrideKind: "foot", overrideActive: [18, 28, 40] },

  // ---- Aerial & Spinning Finishing Strikes (whip snap + stay at landing position!) ----
  { id: "backKick", label: "Tobi Ushiro-geri (Coice Costela)", jp: "飛び後ろ蹴り", anim: "BACK_KICK", btn: "mk", mod: "down", rate: 2.12, dmg: 12, power: 3, stun: 0.68, push: 0.5, kind: "kick", jump: true, spin: true },
  { id: "k540", label: "Tobi Mawashi 540 (Giro)", jp: "飛び廻し蹴り", anim: "540_KICK", btn: "hk", mod: "back", rate: 2.22, dmg: 15, power: 3, stun: 0.76, push: 0.58, kind: "kick", jump: true, spin: true, kd: true, decapCapable: true },
  { id: "bicycle", label: "Tobi Nidan-geri (Aéreo)", jp: "飛び二段蹴り", anim: "BICYCLE_KICK_RIGHT", btn: "hk", mod: "up", rate: 2.14, dmg: 14, power: 3, stun: 0.72, push: 0.48, kind: "kick", jump: true, kd: true },
  { id: "diveKick", label: "Tobi Yoko-geri (Voadora Diagonal)", jp: "飛び横蹴り", anim: A("RIGHT_TEEP__FRONT_KICK_"), btn: "hk", mod: "up", rate: 1.45, dmg: 14, power: 3, stun: 0.72, push: 0.54, kind: "kick", jump: true, kd: true, decapCapable: true, overrideLimb: "ball_r", overrideKind: "foot", overrideActive: [16, 26, 38] },
  { id: "finisher", label: "Kiwame · Tobi 540 Fatal", jp: "極め", anim: "540_KICK", btn: "ctx", mod: "", rate: 1.92, dmg: 28, power: 4, stun: 1.1, push: 0.88, kind: "kick", jump: true, spin: true, kd: true, decapCapable: true },
  { id: "counter", label: "Kaeshi Ushiro-Hiji", jp: "返し肘", anim: A("SPINNING_BACK_ELBOW"), btn: "counter", mod: "", rate: 2.22, dmg: 13, power: 3, stun: 0.72, push: 0.42, kind: "elbow", spin: true, decapCapable: true, overrideLimb: "lowerarm_r", overrideKind: "elbow", overrideActive: [14, 21, 28] },
];
export const MOVE_BY_ID = new Map(MOVES.map((m) => [m.id, m]));

export interface Timing {
  frames: number;
  fps: number;
  limb: string;
  kind: StrikeKind;
  aStart: number;
  aEnd: number;
  contact: number;
  reach: number;
  height: number;
  band: Band;
  lift: number;
}
const rep = new Map((REPORT as any[]).map((r) => [r.name, r]));
export function timingOf(m: Move): Timing {
  const r: any = rep.get(m.anim);
  const lim = m.overrideLimb ?? r?.strikeLimb ?? "hand_r";
  const kind: StrikeKind = m.overrideKind ?? (r?.strikeKind as StrikeKind) ?? (m.kind === "punch" ? "fist" : m.kind === "kick" ? "foot" : m.kind);
  let aStart = m.overrideActive ? m.overrideActive[0] : Math.max(0, (r?.activeStart ?? 10) - (m.jump ? 3 : 1));
  let contact = m.overrideActive ? m.overrideActive[1] : (r?.contactFrame ?? 12);
  let aEnd = m.overrideActive ? m.overrideActive[2] : (r?.activeEnd ?? 14) + (m.jump ? 4 : 2);
  // Guarantee at least a 5-frame natural contact window so fast strikes never skip between frames
  if (aEnd - aStart < 5) {
    aStart = Math.max(1, contact - 2);
    aEnd = Math.min((r?.frames ?? 30) - 1, contact + 3);
  }
  return {
    frames: r?.frames ?? 30,
    fps: 30,
    limb: lim,
    kind,
    aStart,
    aEnd,
    contact,
    reach: r?.reach ?? 0.82,
    height: r?.height ?? 1.2,
    band: r?.heightBand === "none" ? "mid" : r?.heightBand ?? "mid",
    lift: r?.maxLift ?? 0,
  };
}
export const reportOf = (anim: string) => rep.get(anim) as any;

/** Professional hit-confirmed combo routes (openers -> body/hooks -> thigh low kicks -> knees/elbows -> spinning finishers). */
export const CHAINS: Record<string, Partial<Record<Btn, string>>> = {
  jab:        { lp: "cross",     mp: "cross",     hp: "leadHook",  lk: "lowR",          mk: "kneeL",          hk: "round" },
  cross:      { lp: "leadHook",  mp: "elbowSideL",hp: "backHook",  lk: "spinLowKnee",   mk: "snapKick",       hk: "leadRoundhouse" },
  leadUpper:  { lp: "elbowDown", mp: "elbowUp",   hp: "spinElbow", lk: "kneeStrikeNew", mk: "k540",           hk: "bicycle" },
  backUpper:  { lp: "leadHook",  mp: "spinFist",  hp: "spinElbow", lk: "kneeR",         mk: "wheel",          hk: "crescentKick" },
  leadHook:   { lp: "cross",     mp: "elbowSide", hp: "backHook",  lk: "spinLowKnee",   mk: "kneeStrikeNew",  hk: "switch" },
  backHook:   { lp: "spinFist",  mp: "spinElbow", hp: "axe",       lk: "lowL",          mk: "wheel",          hk: "k540" },
  elbowDown:  { lp: "cross",     mp: "elbowSideL",hp: "spinElbow", lk: "kneeL",         mk: "kneeStrikeNew",  hk: "round" },
  elbowDownL: { lp: "cross",     mp: "elbowSide", hp: "backHook",  lk: "lowR",          mk: "kneeR",          hk: "crescentKick" },
  elbowSide:  { lp: "spinFist",  mp: "elbowUpL",  hp: "spinElbow", lk: "kneeR",         mk: "wheel",          hk: "leadRoundhouse" },
  elbowSideL: { lp: "cross",     mp: "elbowUp",   hp: "spinElbow", lk: "spinLowKnee",   mk: "wheel",          hk: "k540" },
  elbowUp:    { lp: "spinFist",  mp: "spinElbow", hp: "k540",      lk: "kneeR",         mk: "bicycle",        hk: "axe" },
  elbowUpL:   { lp: "backHook",  mp: "spinElbow", hp: "k540",      lk: "kneeL",         mk: "wheel",          hk: "axe" },
  spinFist:   { lp: "backHook",  mp: "spinElbow", hp: "wheel",     lk: "spinLowKnee",   mk: "k540",           hk: "crescentKick" },
  lowL:       { lp: "jab",       mp: "cross",     hp: "leadHook",  lk: "spinLowKnee",   mk: "snapKick",       hk: "leadRoundhouse" },
  lowR:       { lp: "leadHook",  mp: "elbowSideL",hp: "spinFist",  lk: "spinLowKnee",   mk: "wheel",          hk: "backKick" },
  spinLowKnee:{ lp: "cross",     mp: "spinFist",  hp: "spinElbow", lk: "lowR",          mk: "backKick",       hk: "crescentKick" },
  snapKick:   { lp: "cross",     mp: "leadHook",  hp: "spinElbow", lk: "spinLowKnee",   mk: "leadRoundhouse", hk: "round" },
  leadRoundhouse:{ lp: "jab",    mp: "elbowSide", hp: "spinFist",  lk: "spinLowKnee",   mk: "wheel",          hk: "k540" },
  kneeStrikeNew:{ lp: "elbowDown",mp: "elbowSide",hp: "spinElbow", lk: "lowR",          mk: "backKick",       hk: "round" },
  crescentKick:{ lp: "cross",    mp: "spinFist",  hp: "axe",       lk: "spinLowKnee",   mk: "wheel",          hk: "k540" },
  kneeL:      { lp: "elbowDown", mp: "elbowSide", hp: "spinElbow", lk: "kneeStrikeNew", mk: "snapKick",       hk: "round" },
  kneeR:      { lp: "spinFist",  mp: "spinElbow", hp: "axe",       lk: "spinLowKnee",   mk: "wheel",          hk: "k540" },
  teep:       { lp: "cross",     mp: "elbowSide", hp: "backHook",  lk: "lowR",          mk: "teepR",          hk: "leadRoundhouse" },
  teepR:      { lp: "leadHook",  mp: "spinFist",  hp: "spinElbow", lk: "kneeL",         mk: "wheel",          hk: "k540" },
  switch:     { lp: "cross",     mp: "spinElbow", hp: "axe",       lk: "spinLowKnee",   mk: "wheel",          hk: "k540" },
  round:      { lp: "leadHook",  mp: "spinFist",  hp: "spinElbow", lk: "lowL",          mk: "wheel",          hk: "crescentKick" },
  wheel:      { lp: "jab",       mp: "cross",     hp: "spinFist",  lk: "spinLowKnee",   mk: "snapKick",       hk: "k540" },
};

export const COMBO_SCALE = [1, 0.92, 0.85, 0.78, 0.72, 0.65];
export const COMBO_MULT = [1.0, 1.0, 1.15, 1.3, 1.5, 1.75, 2.0];

export function pickMove(btn: Btn, mods: { down: boolean; fwd: boolean; back?: boolean; up: boolean }): Move {
  const order: Mod[] = mods.up ? ["up", ""] : mods.down ? ["down", ""] : mods.back ? ["back", ""] : mods.fwd ? ["fwd", ""] : [""];
  for (const mod of order) {
    const m = MOVES.find((x) => x.btn === btn && x.mod === mod);
    if (m) return m;
  }
  return MOVES.find((x) => x.btn === btn && x.mod === "")!;
}

/** Mid-air attack selection when player jumps with W and presses an attack button in the air */
export function pickAirMove(btn: Btn, fwdHeld: boolean, backHeld: boolean): Move {
  // Jumping forward + ANY kick (J/K/L) launches the signature Diagonal Downward Head Dive-Kick (Voadora Diagonal)!
  if (fwdHeld && (btn === "lk" || btn === "mk" || btn === "hk")) {
    return MOVE_BY_ID.get("diveKick")!;
  }
  const id =
    btn === "hk" ? (backHeld ? "k540" : "bicycle")
    : btn === "mk" ? (backHeld ? "wheel" : "axe")
    : btn === "lk" ? (backHeld ? "backKick" : "kneeR")
    : btn === "hp" ? "spinElbow"
    : btn === "mp" ? "spinFist"
    : "elbowDown";
  return MOVE_BY_ID.get(id)!;
}

export const COMBOS: { name: string; seq: string[]; note: string }[] = [
  { name: "Mawashi Lateral + Uchi Kakato", seq: ["jab", "round", "axe"], note: "U → L (lateral cabeça) → W+K (machado topo)" },
  { name: "Giratório Linha do Joelho", seq: ["jab", "spinLowKnee", "crescentKick"], note: "A+J (joelho) → S+L" },
  { name: "Sequência Kyokushin", seq: ["jab", "cross", "elbowSide", "round"], note: "U → I → D+I → L" },
  { name: "Fratura de Costela (3× Ushiro-geri)", seq: ["backKick", "backKick", "backKick"], note: "S+K × 3 seguidos (ou W+A+J)" },
  { name: "Chutes Novos (animacoes luta)", seq: ["snapKick", "leadRoundhouse", "crescentKick"], note: "S+U → S+I → S+L" },
  { name: "Joelhada Explosiva → Giro", seq: ["kneeStrikeNew", "spinLowKnee", "k540"], note: "S+O → A+J → A+L" },
  { name: "Voadora Diagonal na Cabeça", seq: ["diveKick"], note: "W + D + J/K/L (ou pular pra frente + chute)" },
  { name: "Dash Esquivo com Poeira", seq: [], note: "Shift ou D,D / A,A (desvia de golpe alto)" },
  { name: "Giratório Traseiro (A+Chute)", seq: ["jab", "lowL", "wheel"], note: "U → J → A+K" },
  { name: "Launcher + Aéreo Bicicleta", seq: ["leadUpper", "elbowUp", "bicycle"], note: "W+U → W+O → W+L" },
];
