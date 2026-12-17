// Animation analysis (Agents 01/02/05/06): samples a retargeted clip through a real THREE.AnimationMixer
// and measures strike limb, contact frames, reach, height band, travel and pose continuity.
import * as THREE from "three";

export const LIMBS = [
  { id: "hand_l", kind: "fist", label: "L fist" },
  { id: "hand_r", kind: "fist", label: "R fist" },
  { id: "lowerarm_l", kind: "elbow", label: "L elbow" },
  { id: "lowerarm_r", kind: "elbow", label: "R elbow" },
  { id: "ball_l", kind: "foot", label: "L foot" },
  { id: "ball_r", kind: "foot", label: "R foot" },
  { id: "calf_l", kind: "knee", label: "L knee" },
  { id: "calf_r", kind: "knee", label: "R knee" },
] as const;
export type LimbId = (typeof LIMBS)[number]["id"];

export interface AnimReport {
  name: string;
  frames: number;
  duration: number;
  strikeLimb: LimbId | null;
  strikeKind: string;
  contactFrame: number;
  activeStart: number;
  activeEnd: number;
  reach: number; // forward extension of limb from pelvis (m) at contact
  height: number; // limb height (m) at contact
  heightBand: "low" | "mid" | "high" | "none";
  peakSpeed: number;
  travelZ: number; // pelvis net forward travel (m)
  travelX: number;
  maxLift: number; // max pelvis rise above stance (m)
  yawChange: number; // degrees of body yaw change start->end
  loopError: number; // pose difference first vs last frame (m, sum of key joints)
  startupFrame: number;
  rootMotion: number;
  footSlide: number; // m of planted-foot drift (lowest foot XZ travel while near ground)
  category: string;
}

export function analyzeClip(scene: THREE.Object3D, bones: Map<string, THREE.Bone>, clip: THREE.AnimationClip, fps = 30): AnimReport {
  const mixer = new THREE.AnimationMixer(scene);
  const act = mixer.clipAction(clip);
  act.play();
  const n = Math.max(2, Math.round(clip.duration * fps) + 1);
  const pos: Record<string, THREE.Vector3[]> = {};
  const keys = [...LIMBS.map((l) => l.id), "pelvis", "head", "foot_l", "foot_r", "spine_03", "thigh_l", "thigh_r"];
  keys.forEach((k) => (pos[k] = []));
  const yaws: number[] = [];
  for (let f = 0; f < n; f++) {
    mixer.setTime(Math.min(clip.duration, f / fps));
    scene.updateMatrixWorld(true);
    for (const k of keys) pos[k].push(bones.get(k)!.getWorldPosition(new THREE.Vector3()));
    const tl = pos["thigh_l"][f], tr = pos["thigh_r"][f];
    yaws.push(Math.atan2(-(tl.z - tr.z), tl.x - tr.x));
  }
  act.stop();
  mixer.uncacheClip(clip);
  mixer.uncacheRoot(scene);

  const p0 = pos["pelvis"][0];
  let best: { id: LimbId; score: number; fr: number; reach: number; h: number; speed: number } | null = null;
  const ext = (id: string, f: number) => pos[id][f].z - pos["pelvis"][f].z;
  for (const L of LIMBS) {
    let maxReach = -9, fr = 0, peak = 0, base = ext(L.id, 0);
    for (let f = 0; f < n; f++) {
      const r = ext(L.id, f);
      if (r > maxReach) { maxReach = r; fr = f; }
      if (f > 0) peak = Math.max(peak, pos[L.id][f].distanceTo(pos[L.id][f - 1]) * fps);
    }
    // lateral reach for hooks too: use horizontal distance from pelvis
    let maxHor = 0, frH = 0;
    for (let f = 0; f < n; f++) {
      const d = Math.hypot(pos[L.id][f].x - pos["pelvis"][f].x, pos[L.id][f].z - pos["pelvis"][f].z);
      if (d > maxHor) { maxHor = d; frH = f; }
    }
    const score = (maxHor - Math.hypot(pos[L.id][0].x - pos["pelvis"][0].x, pos[L.id][0].z - pos["pelvis"][0].z)) * 1.0 + peak * 0.05 + (maxReach - base) * 0.5;
    void fr;
    if (!best || score > best.score) best = { id: L.id, score, fr: frH, reach: maxHor, h: pos[L.id][frH].y, speed: peak };
  }
  const lastF = n - 1;
  const travelZ = pos["pelvis"][lastF].z - p0.z;
  const travelX = pos["pelvis"][lastF].x - p0.x;
  const maxLift = Math.max(...pos["pelvis"].map((p) => p.y)) - p0.y;
  let yawChange = ((yaws[lastF] - yaws[0]) * 180) / Math.PI;
  while (yawChange > 180) yawChange -= 360;
  while (yawChange < -180) yawChange += 360;
  let loopErr = 0;
  for (const k of ["hand_l", "hand_r", "foot_l", "foot_r", "head"]) loopErr += pos[k][lastF].clone().sub(pos["pelvis"][lastF]).distanceTo(pos[k][0].clone().sub(pos["pelvis"][0]));
  // foot slide: while foot y within 8cm of its minimum, accumulate XZ travel of that foot relative to start pose frame
  let slide = 0;
  for (const k of ["foot_l", "foot_r"]) {
    const minY = Math.min(...pos[k].map((p) => p.y));
    for (let f = 1; f < n; f++) {
      if (pos[k][f].y < minY + 0.04 && pos[k][f - 1].y < minY + 0.04) slide += Math.hypot(pos[k][f].x - pos[k][f - 1].x, pos[k][f].z - pos[k][f - 1].z);
    }
  }
  const strike = best && best.score > 0.25 ? best : null;
  let contact = 0, aStart = 0, aEnd = 0, startup = 0;
  if (strike) {
    contact = strike.fr;
    const sp = (f: number) => (f > 0 ? pos[strike.id][f].distanceTo(pos[strike.id][f - 1]) * fps : 0);
    const thr = Math.max(0.8, strike.speed * 0.35);
    aStart = contact; aEnd = contact;
    while (aStart > 1 && sp(aStart - 1) >= thr) aStart--;
    while (aEnd < n - 2 && sp(aEnd + 1) >= thr * 0.6) aEnd++;
    aStart = Math.min(aStart, contact);
    aEnd = Math.max(aEnd, contact);
    startup = Math.max(0, aStart - 1);
  }
  const h = strike ? strike.h : 0;
  // height band relative to the standing mannequin (pelvis 0.92, head 1.57)
  const band: AnimReport["heightBand"] = !strike ? "none" : h < 0.62 ? "low" : h < 1.22 ? "mid" : "high";
  const kind = strike ? LIMBS.find((l) => l.id === strike.id)!.kind : "none";
  let category = "movement";
  if (strike) {
    if (maxLift > 0.35) category = "jumping";
    else if (kind === "fist") category = "punch";
    else if (kind === "elbow") category = "elbow";
    else if (kind === "knee") category = "knee";
    else category = band === "low" ? "low-kick" : band === "mid" ? "mid-kick" : "high-kick";
  } else if (/BLOCK/i.test(clip.name)) category = "guard";
  return {
    name: clip.name,
    frames: n,
    duration: clip.duration,
    strikeLimb: strike ? strike.id : null,
    strikeKind: kind,
    contactFrame: contact,
    activeStart: aStart,
    activeEnd: aEnd,
    reach: strike ? strike.reach : 0,
    height: h,
    heightBand: band,
    peakSpeed: strike ? strike.speed : 0,
    travelZ,
    travelX,
    maxLift,
    yawChange,
    loopError: loopErr,
    startupFrame: startup,
    rootMotion: Math.hypot(travelX, travelZ),
    footSlide: slide,
    category,
  };
}
