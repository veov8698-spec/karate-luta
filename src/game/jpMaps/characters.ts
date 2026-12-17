import * as THREE from 'three';
import { canvasTex, makeCanvas, rng } from './util';

export type Pose = 'fighter' | 'crossed';

export interface FighterSpec {
  height?: number;
  skin: number;
  top: number; // gi/robe colour
  pants: number;
  belt: number;
  trim?: number;
  sleeveless?: boolean;
  gloves?: number;
  headband?: number;
  hair: 'spiky-black' | 'swept-white' | 'topknot' | 'hat';
  hairColor?: number;
  robe?: boolean; // long robe + hakama
  robeInner?: number;
  pose: Pose;
  muscle?: number; // 0.7 - 1.25
  barefoot?: boolean;
  seed?: number;
  /** leads with +X (true) or -X (false) side */
  leadSide?: 1 | -1;
}

export interface Character {
  group: THREE.Group;
  update(t: number): void;
  height: number;
}

/* ---------------- shared fabric / skin textures ---------------- */
let fabric: THREE.CanvasTexture | null = null;
function fabricTex() {
  if (fabric) return fabric;
  const { c, ctx } = makeCanvas(256, 256);
  const r = rng(7);
  ctx.fillStyle = '#d8d8d8';
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 256; i += 2) {
    ctx.fillStyle = `rgba(0,0,0,${0.05 + r() * 0.06})`; ctx.fillRect(i, 0, 1, 256);
    ctx.fillStyle = `rgba(0,0,0,${0.05 + r() * 0.06})`; ctx.fillRect(0, i, 256, 1);
  }
  for (let i = 0; i < 60; i++) {
    const x = r() * 256, y = r() * 256, rad = 8 + r() * 40;
    const g = ctx.createRadialGradient(x, y, 0, x, y, rad);
    g.addColorStop(0, `rgba(60,45,30,${0.03 + r() * 0.05})`); g.addColorStop(1, 'rgba(60,45,30,0)');
    ctx.fillStyle = g; ctx.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }
  fabric = canvasTex(c, true, true);
  fabric.repeat.set(3, 3);
  return fabric;
}
let skinBump: THREE.CanvasTexture | null = null;
function skinTex() {
  if (skinBump) return skinBump;
  const { c, ctx } = makeCanvas(256, 256);
  const r = rng(11);
  ctx.fillStyle = '#808080'; ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 4000; i++) {
    const v = 110 + r() * 50;
    ctx.fillStyle = `rgba(${v},${v},${v},0.5)`;
    ctx.fillRect(r() * 256, r() * 256, 1.5, 1.5);
  }
  skinBump = canvasTex(c, false, true);
  skinBump.repeat.set(4, 4);
  return skinBump;
}

const M = (color: number, rough = 0.85, metal = 0) =>
  new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal });

function tapered(r1: number, r2: number, len: number, mat: THREE.Material, seg = 20) {
  const g = new THREE.CylinderGeometry(r1, r2, len, seg, 1);
  g.translate(0, -len / 2, 0);
  const m = new THREE.Mesh(g, mat);
  m.castShadow = true; m.receiveShadow = true;
  return m;
}
function blob(sx: number, sy: number, sz: number, mat: THREE.Material, x = 0, y = 0, z = 0, seg = 24) {
  const m = new THREE.Mesh(new THREE.SphereGeometry(1, seg, Math.floor(seg * 0.75)), mat);
  m.scale.set(sx, sy, sz); m.position.set(x, y, z);
  m.castShadow = true; m.receiveShadow = true;
  return m;
}

function lathe(profile: [number, number][], mat: THREE.Material, sx = 1, sz = 1, seg = 32) {
  const g = new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), seg);
  const m = new THREE.Mesh(g, mat);
  m.scale.set(sx, 1, sz);
  m.castShadow = true; m.receiveShadow = true;
  return m;
}

export function buildCharacter(spec: FighterSpec): Character {
  const H = spec.height ?? 1.78;
  const k = H / 1.78;
  const mus = spec.muscle ?? 1;
  const rnd = rng(spec.seed ?? 3);
  const lead = spec.leadSide ?? 1;

  const bump = skinTex();
  const skin = new THREE.MeshPhysicalMaterial({
    color: spec.skin, roughness: 0.52, bumpMap: bump, bumpScale: 0.35, sheen: 0.4,
    sheenColor: new THREE.Color(0xffb090), sheenRoughness: 0.5,
  });
  const clothTex = fabricTex();
  const cloth = (c: number, rough = 0.92) =>
    new THREE.MeshStandardMaterial({ color: c, roughness: rough, map: clothTex, bumpMap: clothTex, bumpScale: 1.2, side: THREE.DoubleSide });
  const top = cloth(spec.top);
  const pants = cloth(spec.pants);
  const belt = cloth(spec.belt, 0.7);
  const trim = cloth(spec.trim ?? spec.top);
  const hairMat = new THREE.MeshStandardMaterial({ color: spec.hairColor ?? 0x0c0a0a, roughness: 0.45, metalness: 0.1 });
  const dark = M(0x0a0808, 0.5);

  const root = new THREE.Group(); // positioned & rotated by caller
  const rig = new THREE.Group(); // scaled
  rig.scale.setScalar(k);
  root.add(rig);

  const J = (parent: THREE.Object3D, x = 0, y = 0, z = 0) => {
    const o = new THREE.Object3D(); o.position.set(x, y, z); parent.add(o); return o;
  };

  const hips = J(rig, 0, 0.92, 0);
  const pelvis = blob(0.17 * mus ** 0.3, 0.12, 0.12, spec.robe ? M(spec.pants) : pants, 0, 0.0, 0);
  hips.add(pelvis);

  /* ----- torso ----- */
  const spine = J(hips, 0, 0.04, 0);
  const torsoProfile: [number, number][] = [
    [0.001, -0.02], [0.15, 0.0], [0.168, 0.12], [0.2 * mus ** 0.35, 0.3], [0.215 * mus ** 0.4, 0.4], [0.17, 0.5], [0.08, 0.56], [0.001, 0.58],
  ];
  const torsoSkin = lathe(torsoProfile, skin, 1.15, 0.7);
  spine.add(torsoSkin);

  // gi top (sleeveless or robe)
  const giProfile: [number, number][] = torsoProfile.map(([r, y]) => [r + (spec.robe ? 0.035 : 0.018), y] as [number, number]);
  giProfile[0] = [0.001, -0.02];
  const gi = lathe(giProfile, top, 1.15, 0.72);
  gi.scale.y = 1.0;
  spine.add(gi);
  if (!spec.robe) {
    // open V neckline reveal — chest skin patch
    const v = blob(0.075, 0.13, 0.04, skin, 0, 0.45, 0.145 * 0.72 + 0.045, 16);
    v.rotation.x = -0.1;
    spine.add(v);
    // lapels
    for (const s of [-1, 1]) {
      const lap = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.2, 0.014), trim);
      lap.position.set(s * 0.055, 0.46, 0.165);
      lap.rotation.set(-0.06, 0, -s * 0.38);
      lap.castShadow = true;
      spine.add(lap);
    }
  } else {
    // robe lapels + inner collar
    for (const s of [-1, 1]) {
      const lap = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.4, 0.018), cloth(spec.robeInner ?? 0xcfc3a6));
      lap.position.set(s * 0.05, 0.4, 0.178);
      lap.rotation.set(-0.04, 0, -s * 0.22);
      lap.castShadow = true;
      spine.add(lap);
    }
  }
  // pecs + abs under skin when bare
  if (!spec.robe) {
    for (const s of [-1, 1]) {
      spine.add(blob(0.09 * mus, 0.07 * mus, 0.06, skin, s * 0.085, 0.42, 0.13, 16));
    }
  }
  // belt
  const beltRing = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.028, 10, 32), belt);
  beltRing.rotation.x = Math.PI / 2; beltRing.scale.set(1.18, 0.74, 1); beltRing.position.y = 0.08;
  beltRing.castShadow = true;
  spine.add(beltRing);
  const knot = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.06, 0.04), belt);
  knot.position.set(0.04, 0.08, 0.135); spine.add(knot);
  const tails: THREE.Mesh[] = [];
  for (const s of [-1, 1]) {
    const t = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.3, 0.012), belt);
    t.geometry.translate(0, -0.15, 0);
    t.position.set(0.04 + s * 0.018, 0.07, 0.14);
    t.rotation.set(0.1, 0, s * 0.18);
    t.castShadow = true;
    spine.add(t); tails.push(t);
  }

  /* ----- neck + head ----- */
  const neck = J(spine, 0, 0.55, 0.01);
  const neckMesh = tapered(0.058 * mus ** 0.3, 0.052, 0.12, skin, 14); neckMesh.position.y = 0.1; neck.add(neckMesh);
  const trap = blob(0.12 * mus, 0.045, 0.07, spec.robe ? top : skin, 0, -0.02, -0.01, 16);
  neck.add(trap);
  const head = J(neck, 0, 0.09, 0.015);
  head.add(blob(0.092, 0.115, 0.105, skin, 0, 0.1, 0));
  head.add(blob(0.074, 0.065, 0.082, skin, 0, 0.035, 0.028)); // jaw
  head.add(blob(0.012, 0.03, 0.03, skin, 0, 0.09, 0.105)); // nose bridge
  const nose = blob(0.018, 0.022, 0.026, skin, 0, 0.068, 0.112, 12); head.add(nose);
  for (const s of [-1, 1]) {
    head.add(blob(0.012, 0.022, 0.014, skin, s * 0.095, 0.1, -0.005, 10)); // ear
    head.add(blob(0.015, 0.009, 0.009, M(0xf2ede6, 0.3), s * 0.036, 0.113, 0.088, 10)); // eye
    head.add(blob(0.0075, 0.0075, 0.005, dark, s * 0.036, 0.113, 0.0955, 8)); // iris
    const brow = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.009, 0.012), hairMat);
    brow.position.set(s * 0.037, 0.134, 0.092); brow.rotation.z = -s * 0.26; head.add(brow);
    head.add(blob(0.022, 0.012, 0.014, skin, s * 0.045, 0.145 - 0.02, 0.09, 10)); // brow ridge
  }
  const mouth = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.005, 0.01), M(0x4a1f1c, 0.6));
  mouth.position.set(0, 0.045, 0.098); head.add(mouth);

  // hair & accessories
  let headband: THREE.Object3D | null = null;
  const bandTails: THREE.Mesh[] = [];
  if (spec.hair === 'spiky-black' || spec.hair === 'swept-white') {
    const cap = new THREE.Mesh(new THREE.SphereGeometry(1, 28, 16, 0, Math.PI * 2, 0, Math.PI * 0.58), hairMat);
    cap.scale.set(0.1, 0.12, 0.112); cap.position.set(0, 0.105, -0.005); cap.castShadow = true;
    head.add(cap);
    const n = 15;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      const sp = new THREE.Mesh(new THREE.ConeGeometry(0.028, 0.09 + rnd() * 0.05, 6), hairMat);
      const rr = 0.07 * (0.6 + rnd() * 0.5);
      sp.position.set(Math.cos(a) * rr, 0.185 + rnd() * 0.02, Math.sin(a) * rr - 0.005);
      sp.rotation.set(Math.sin(a) * 0.9 + (spec.hair === 'swept-white' ? -0.5 : 0), 0, -Math.cos(a) * 0.9);
      sp.castShadow = true; head.add(sp);
    }
    if (spec.headband) {
      const hbm = cloth(spec.headband, 0.8);
      const band = new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.014, 8, 32), hbm);
      band.rotation.x = Math.PI / 2; band.scale.set(1, 1.1, 1);
      band.position.set(0, 0.155, -0.005); band.rotation.x = Math.PI / 2 - 0.12;
      head.add(band); headband = band;
      for (const s of [0, 1]) {
        const t = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.012, 0.34, 1, 1, 8), hbm);
        t.geometry.translate(0, 0, -0.17);
        t.position.set((s ? 0.012 : -0.01), 0.155, -0.1);
        t.rotation.set(0.1 + s * 0.12, s ? 0.18 : -0.12, 0);
        t.castShadow = true;
        head.add(t); bandTails.push(t);
      }
    }
  } else if (spec.hair === 'topknot') {
    const cap = new THREE.Mesh(new THREE.SphereGeometry(1, 28, 16, 0, Math.PI * 2, 0, Math.PI * 0.5), hairMat);
    cap.scale.set(0.097, 0.11, 0.108); cap.position.set(0, 0.11, -0.012); cap.castShadow = true; head.add(cap);
    const kn = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.026, 0.07, 12), hairMat);
    kn.position.set(0, 0.255, -0.04); kn.rotation.x = -0.25; kn.castShadow = true; head.add(kn);
    head.add(blob(0.028, 0.026, 0.028, hairMat, 0, 0.3, -0.05, 12));
    // sideburn + beard
    const beard = blob(0.05, 0.05, 0.05, hairMat, 0, 0.01, 0.075, 14); head.add(beard);
  } else if (spec.hair === 'hat') {
    const cap = new THREE.Mesh(new THREE.SphereGeometry(1, 28, 16, 0, Math.PI * 2, 0, Math.PI * 0.5), hairMat);
    cap.scale.set(0.097, 0.1, 0.108); cap.position.set(0, 0.11, -0.012); head.add(cap);
    const straw = new THREE.MeshStandardMaterial({ color: 0xb59a67, roughness: 0.9, map: clothTex, side: THREE.DoubleSide });
    const hat = new THREE.Mesh(new THREE.ConeGeometry(0.34, 0.13, 40, 1, true), straw);
    hat.position.set(0, 0.27, 0.01); hat.rotation.x = 0.05; hat.castShadow = true;
    head.add(hat);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.006, 6, 48), M(0x6b5330));
    rim.rotation.x = Math.PI / 2; rim.position.set(0, 0.205, 0.01); head.add(rim);
    const strap = new THREE.Mesh(new THREE.TorusGeometry(0.08, 0.004, 6, 24), M(0x1a1410));
    strap.position.set(0, 0.06, 0.04); head.add(strap);
  }

  /* ----- arms ----- */
  interface Arm { shoulder: THREE.Object3D; elbow: THREE.Object3D; side: number }
  const arms: Arm[] = [];
  const armSkin = skin;
  for (const s of [-1, 1]) {
    const shoulder = J(spine, s * 0.265 * (mus > 1 ? 1.05 : 1), 0.49, 0);
    shoulder.add(blob(0.075 * mus, 0.075 * mus, 0.075 * mus, spec.sleeveless || !spec.robe ? armSkin : top, 0, -0.01, 0, 18));
    const upperR = (spec.robe ? 0.045 : 0.052) * mus ** 0.6;
    const upper = tapered(0.062 * mus ** 0.6, 0.047, 0.29, spec.robe ? top : armSkin);
    shoulder.add(upper);
    if (!spec.robe) {
      shoulder.add(blob(0.052 * mus, 0.075, 0.052 * mus, armSkin, 0, -0.1, 0.012, 16)); // bicep
      shoulder.add(blob(0.05 * mus, 0.07, 0.05, armSkin, 0, -0.1, -0.015, 16)); // tricep
    }
    void upperR;
    const elbow = J(shoulder, 0, -0.29, 0);
    elbow.add(blob(0.05, 0.05, 0.05, spec.robe ? top : armSkin, 0, 0, 0, 14));
    const fore = tapered(0.049 * mus ** 0.5, 0.036, 0.27, spec.robe ? top : armSkin);
    elbow.add(fore);
    if (!spec.robe) elbow.add(blob(0.05 * mus ** 0.5, 0.08, 0.05, armSkin, 0, -0.07, 0.005, 14)); // forearm bulk
    const wrist = J(elbow, 0, -0.27, 0);
    const hand = new THREE.Group(); wrist.add(hand);
    if (spec.gloves && !spec.robe) {
      const gm = cloth(spec.gloves, 0.6);
      const cuff = tapered(0.05, 0.047, 0.07, gm, 16); cuff.position.y = 0.035; hand.add(cuff);
      hand.add(blob(0.055, 0.058, 0.06, gm, 0, -0.05, 0.005, 16));
      const thumb = blob(0.02, 0.03, 0.02, gm, s * -0.045, -0.04, 0.03, 8); hand.add(thumb);
    } else {
      hand.add(blob(0.04, 0.052, 0.025, armSkin, 0, -0.045, 0, 14));
      hand.add(blob(0.015, 0.03, 0.015, armSkin, s * -0.04, -0.03, 0.01, 8));
    }
    if (spec.robe) {
      // wide kimono sleeve
      const sl = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.3, 0.12, 4, 4, 2), top);
      sl.position.set(0, -0.15, 0); sl.castShadow = true;
      elbow.add(sl); sl.position.set(s * 0.0, -0.1, 0);
      sl.scale.set(0.8, 1, 1);
    }
    arms.push({ shoulder, elbow, side: s });
  }

  /* ----- legs ----- */
  interface Leg { hip: THREE.Object3D; knee: THREE.Object3D; ankle: THREE.Object3D; side: number }
  const legs: Leg[] = [];
  const baggy = spec.robe ? 1.25 : 1.0;
  for (const s of [-1, 1]) {
    const hip = J(hips, s * 0.105, -0.02, 0);
    const thighMat = pants;
    hip.add(tapered(0.108 * baggy * mus ** 0.3, 0.075 * baggy, 0.44, thighMat, 20));
    const knee = J(hip, 0, -0.44, 0);
    knee.add(blob(0.075 * baggy, 0.075 * baggy, 0.075 * baggy, thighMat, 0, 0, 0, 14));
    if (spec.robe) {
      knee.add(tapered(0.075 * baggy, 0.12, 0.44, pants, 20));
    } else {
      // skin shin + torn flared pants down to mid-shin
      knee.add(tapered(0.056, 0.038, 0.43, skin, 14));
      knee.add(blob(0.045, 0.1, 0.05, skin, 0, -0.14, -0.03, 12)); // calf
      const pantShin = tapered(0.078, 0.108, 0.3, pants, 22);
      knee.add(pantShin);
    }
    const ankle = J(knee, 0, -0.43, 0);
    const foot = new THREE.Group(); ankle.add(foot);
    const footMat = spec.robe ? M(0x1b1612, 0.7) : skin;
    foot.add(blob(0.05, 0.04, 0.115, footMat, 0, -0.035, 0.05, 16));
    foot.add(blob(0.052, 0.025, 0.05, footMat, 0, -0.05, 0.13, 12));
    if (!spec.robe) {
      for (let i = 0; i < 5; i++) foot.add(blob(0.01, 0.01, 0.014, skin, -0.028 + i * 0.014, -0.058, 0.18 - Math.abs(i - 1.5) * 0.004, 6));
    }
    legs.push({ hip, knee, ankle, side: s });
  }

  // hakama / robe skirt (static over straight legs)
  if (spec.robe) {
    const skirt = lathe([[0.001, 0.05], [0.2, 0.0], [0.24, -0.25], [0.29, -0.55], [0.32, -0.82], [0.31, -0.86]], pants, 1.1, 0.95, 40);
    skirt.position.y = 0.0;
    hips.add(skirt);
    // gold embroidered panel
    const panel = new THREE.Mesh(new THREE.PlaneGeometry(0.2, 0.7), new THREE.MeshStandardMaterial({ color: 0xb08a3c, metalness: 0.5, roughness: 0.5, map: clothTex }));
    panel.position.set(0, -0.45, 0.285); panel.rotation.x = -0.08;
    hips.add(panel);
  }

  /* ----- pose ----- */
  const setRot = (o: THREE.Object3D, x = 0, y = 0, z = 0) => o.rotation.set(x, y, z);
  const A = arms, L = legs;
  const legSolve = (thigh: number, knee: number) => {
    const l1 = 0.44, l2 = 0.43;
    return l1 * Math.cos(thigh) + l2 * Math.cos(thigh + knee);
  };
  if (spec.pose === 'fighter') {
    const lg = L.find((l) => l.side === lead)!;
    const rg = L.find((l) => l.side === -lead)!;
    const ft = -1.02, fk = 1.3;
    setRot(lg.hip, ft, -0.05 * lead, 0.12 * lead);
    setRot(lg.knee, fk, 0, 0);
    setRot(lg.ankle, -(ft + fk) + 0.0, 0.25 * lead, 0);
    const targetY = legSolve(ft, fk);
    const rt = 0.74;
    // find rear knee
    let lo = 0, hi = 1.2;
    for (let i = 0; i < 40; i++) { const mid = (lo + hi) / 2; if (legSolve(rt, mid) > targetY) lo = mid; else hi = mid; }
    const rk = (lo + hi) / 2;
    setRot(rg.hip, rt, 0.1 * lead, -0.18 * lead);
    setRot(rg.knee, rk, 0, 0);
    setRot(rg.ankle, -(rt + rk), -0.55 * lead, 0);
    hips.position.y = 0.0 + targetY + 0.075 + 0.02;
    hips.rotation.y = 0.0;
    spine.rotation.set(0.1, 0.35 * lead, 0);
    neck.rotation.set(-0.05, -0.2 * lead, 0);
    head.rotation.set(0.05, -0.1 * lead, 0);
    const la = A.find((a) => a.side === lead)!; // guard arm
    const ra = A.find((a) => a.side === -lead)!;
    setRot(la.shoulder, -0.75, 0, -0.38 * lead * -1 * -1);
    la.shoulder.rotation.z = -0.4 * lead;
    setRot(la.elbow, -2.1, 0, 0);
    la.shoulder.rotation.y = 0;
    setRot(ra.shoulder, -0.35, 0, 0.3 * lead * -1 * -1);
    ra.shoulder.rotation.z = 0.28 * lead * -1 * -1;
    setRot(ra.elbow, -1.75, 0, 0);
  } else {
    // standing, arms crossed, slightly wide stance
    for (const l of L) {
      setRot(l.hip, -0.03, 0, l.side * 0.1);
      setRot(l.knee, 0.06, 0, 0);
      setRot(l.ankle, -0.03, 0, 0);
    }
    hips.position.y = legSolve(-0.03, 0.06) + 0.095;
    spine.rotation.set(0.02, 0, 0);
    neck.rotation.set(-0.02, 0, 0);
    for (const a of A) {
      const front = a.side === 1;
      setRot(a.shoulder, front ? -0.85 : -0.5, 0, 0);
      setRot(a.elbow, 0, 0, -a.side * (Math.PI / 2 - 0.12));
      a.elbow.rotation.x = front ? -0.1 : 0.0;
    }
  }

  // shadows
  rig.traverse((o) => { if ((o as THREE.Mesh).isMesh) { o.castShadow = true; o.receiveShadow = true; } });

  // ground the character
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(rig);
  rig.position.y -= box.min.y;
  rig.position.z -= (box.min.z + box.max.z) / 2 - (spec.pose === 'fighter' ? 0.02 : 0);

  const baseY = hips.position.y;
  const baseSpine = spine.rotation.clone();
  const phase = rnd() * 6;
  const guardArm = A.find((a) => a.side === lead)!;
  const guardElbow0 = guardArm.elbow.rotation.x;
  const breath = spec.pose === 'fighter' ? 2.4 : 1.1;
  return {
    group: root,
    height: H,
    update(t: number) {
      const b = Math.sin(t * breath + phase);
      hips.position.y = baseY + (spec.pose === 'fighter' ? b * 0.012 : b * 0.002);
      spine.rotation.x = baseSpine.x + b * 0.012;
      spine.scale.set(1 + b * 0.008, 1, 1 + b * 0.012);
      if (spec.pose === 'fighter') {
        guardArm.elbow.rotation.x = guardElbow0 + Math.sin(t * breath * 1.0 + 1) * 0.04;
        head.rotation.y = -0.1 * lead + Math.sin(t * 0.6 + phase) * 0.02;
      } else {
        head.rotation.y = Math.sin(t * 0.35 + phase) * 0.12;
      }
      bandTails.forEach((bt, i) => {
        bt.rotation.x = 0.1 + i * 0.1 + Math.sin(t * 3 + i) * 0.14;
        bt.rotation.y = (i ? 0.2 : -0.14) + Math.sin(t * 2.1 + i * 2) * 0.1;
      });
      tails.forEach((tl, i) => { tl.rotation.x = 0.1 + Math.sin(t * 1.7 + i) * 0.04; });
      void headband;
    },
  };
}
