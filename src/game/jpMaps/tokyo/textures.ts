import * as THREE from 'three';
import { JP_FONT, canvasTex, makeCanvas, rng } from '../util';

/* ------------------------------------------------------------------ */
/* Facades: albedo + emissive + (roughness/metalness packed) canvases   */
/* tile = 4 bays (3 m) x 4 floors (3.4 m) -> 12 m x 13.6 m              */
/* ------------------------------------------------------------------ */
export const TILE_W = 12, TILE_H = 13.6;
export interface FacadeSet { map: THREE.CanvasTexture; emi: THREE.CanvasTexture; rm: THREE.CanvasTexture }

const BASES = ['#2b2e38', '#3a404c', '#463f3b', '#1f2b3a', '#555b62', '#33363b', '#2e2633', '#4a5052'];
const STYLES = ['glass', 'strip', 'grid', 'balcony', 'tiles', 'glass', 'strip', 'grid'] as const;
const WARM = ['255,205,140', '255,226,170', '255,190,120'];
const COOL = ['190,225,255', '215,238,255', '150,200,255'];
const FUN = ['255,80,150', '90,200,255', '170,120,255'];

export function makeFacade(type: number, seed: number): FacadeSet {
  const S = 512, F = 128;
  const A = makeCanvas(S, S), E = makeCanvas(S, S), R = makeCanvas(S, S);
  const r = rng(seed * 31 + type);
  const style = STYLES[type % 8];
  const base = BASES[type % 8];
  A.ctx.fillStyle = base; A.ctx.fillRect(0, 0, S, S);
  E.ctx.fillStyle = '#000'; E.ctx.fillRect(0, 0, S, S);
  R.ctx.fillStyle = 'rgb(0,205,0)'; R.ctx.fillRect(0, 0, S, S);
  // concrete grain + vertical grime
  for (let i = 0; i < 5000; i++) {
    const v = r() * 255;
    A.ctx.fillStyle = `rgba(${v},${v},${v},0.05)`;
    A.ctx.fillRect(r() * S, r() * S, 2, 2);
  }
  for (let i = 0; i < 70; i++) {
    const x = r() * S, g = A.ctx.createLinearGradient(0, 0, 0, S);
    g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(0.3, `rgba(0,0,0,${0.12 + r() * 0.12})`); g.addColorStop(1, 'rgba(0,0,0,0)');
    A.ctx.fillStyle = g; A.ctx.fillRect(x, 0, 1 + r() * 3, S);
  }
  const lit = (x: number, y: number, w: number, h: number, p = 0.4) => {
    if (r() > p) return;
    const pool = r() < 0.12 ? FUN : r() < 0.5 ? WARM : COOL;
    const c = pool[Math.floor(r() * pool.length)];
    const a = 0.45 + r() * 0.4;
    E.ctx.fillStyle = `rgba(${c},${a})`; E.ctx.fillRect(x, y, w, h);
    // interior hint: curtain / ceiling gradient
    const g = E.ctx.createLinearGradient(0, y, 0, y + h);
    g.addColorStop(0, 'rgba(255,255,255,0.18)'); g.addColorStop(1, 'rgba(0,0,0,0.35)');
    E.ctx.fillStyle = g; E.ctx.fillRect(x, y, w, h);
  };
  const glass = (x: number, y: number, w: number, h: number) => {
    const g = A.ctx.createLinearGradient(x, y, x + w, y + h);
    g.addColorStop(0, '#0b1626'); g.addColorStop(0.5, '#1a2f4d'); g.addColorStop(1, '#0a1220');
    A.ctx.fillStyle = g; A.ctx.fillRect(x, y, w, h);
    A.ctx.fillStyle = 'rgba(160,190,255,0.10)';
    A.ctx.beginPath(); A.ctx.moveTo(x, y + h); A.ctx.lineTo(x + w * 0.5, y); A.ctx.lineTo(x + w * 0.75, y); A.ctx.lineTo(x + w * 0.25, y + h); A.ctx.fill();
    R.ctx.fillStyle = 'rgb(0,38,150)'; R.ctx.fillRect(x, y, w, h);
  };
  for (let f = 0; f < 4; f++) {
    // floor slab line
    A.ctx.fillStyle = 'rgba(0,0,0,0.35)'; A.ctx.fillRect(0, f * F + F - 5, S, 5);
    A.ctx.fillStyle = 'rgba(255,255,255,0.06)'; A.ctx.fillRect(0, f * F + F - 7, S, 2);
    for (let b = 0; b < 4; b++) {
      const x = b * F, y = f * F;
      if (style === 'glass') {
        glass(x + 3, y + 10, F - 6, F - 22);
        lit(x + 3, y + 10, F - 6, F - 22, 0.38);
        A.ctx.fillStyle = '#10151c'; A.ctx.fillRect(x + F / 2 - 1, y + 10, 3, F - 22);
      } else if (style === 'strip') {
        glass(x, y + 34, F, 54);
        lit(x, y + 34, F, 54, 0.45);
        A.ctx.fillStyle = '#0d1116'; A.ctx.fillRect(x, y + 34, 3, 54);
      } else if (style === 'grid' || style === 'tiles') {
        for (let k = 0; k < 2; k++) {
          const wx = x + 12 + k * 56, wy = y + 26;
          glass(wx, wy, 46, 66); lit(wx, wy, 46, 66, 0.42);
          A.ctx.fillStyle = 'rgba(255,255,255,0.08)'; A.ctx.fillRect(wx - 2, wy + 66, 50, 3);
        }
        if (style === 'tiles') {
          A.ctx.strokeStyle = 'rgba(0,0,0,0.25)'; A.ctx.lineWidth = 1;
          for (let k = 0; k < 8; k++) { A.ctx.beginPath(); A.ctx.moveTo(x, y + k * 16); A.ctx.lineTo(x + F, y + k * 16); A.ctx.stroke(); }
        }
      } else if (style === 'balcony') {
        glass(x + 14, y + 20, F - 28, 66); lit(x + 14, y + 20, F - 28, 66, 0.45);
        A.ctx.fillStyle = '#7b8088'; A.ctx.fillRect(x + 6, y + 90, F - 12, 4);
        A.ctx.strokeStyle = '#6e737a'; A.ctx.lineWidth = 2;
        for (let k = 0; k < 9; k++) { A.ctx.beginPath(); A.ctx.moveTo(x + 8 + k * 13, y + 90); A.ctx.lineTo(x + 8 + k * 13, y + 112); A.ctx.stroke(); }
        R.ctx.fillStyle = 'rgb(0,90,200)'; R.ctx.fillRect(x + 6, y + 90, F - 12, 24);
      }
      // AC unit
      if (r() < 0.22) {
        const ax = x + 18 + r() * 40, ay = y + 96;
        A.ctx.fillStyle = '#c8ccd0'; A.ctx.fillRect(ax, ay, 40, 22);
        A.ctx.fillStyle = '#1b1d20'; A.ctx.beginPath(); A.ctx.arc(ax + 20, ay + 11, 8, 0, 7); A.ctx.fill();
        R.ctx.fillStyle = 'rgb(0,140,120)'; R.ctx.fillRect(ax, ay, 40, 22);
      }
      // vertical pipe / stain
      if (r() < 0.12) { A.ctx.fillStyle = 'rgba(30,30,30,0.5)'; A.ctx.fillRect(x + 4 + r() * 100, y, 4, F); }
    }
  }
  const mk = (c: { c: HTMLCanvasElement }, srgb: boolean) => { const t = canvasTex(c.c, srgb, true); t.anisotropy = 8; return t; };
  return { map: mk(A, true), emi: mk(E, true), rm: mk(R, false) };
}

/* ------------------------------------------------------------------ */
/* Sign atlas                                                          */
/* ------------------------------------------------------------------ */
export interface SignCell { u0: number; v0: number; u1: number; v1: number; ar: number; name: string; color: string }

type VDef = [string, string | null, string, string];
const V_DEFS: VDef[] = [
  ['カラオケ', '24h', '#1747ff', '#ffffff'], ['居酒屋', null, '#d9111e', '#ffffff'], ['ラーメン', null, '#d9111e', '#ffffff'],
  ['ゲーム', null, '#ffd000', '#c40000'], ['電気館', null, '#ff2d8a', '#ffffff'], ['ホテル', null, '#7032e0', '#ffffff'],
  ['焼肉', null, '#ff7a00', '#ffffff'], ['寿司', null, '#eaf4ff', '#c4001a'], ['薬局', null, '#10c6d8', '#ffffff'],
  ['麻雀', null, '#ffc400', '#151515'], ['パチンコ', null, '#e8e8ea', '#d00018'], ['新宿', null, '#2a60ff', '#ffffff'],
  ['歌舞伎町', null, '#ff2020', '#ffffff'], ['大特価', null, '#ffee00', '#e00000'], ['東京', null, '#ff2d55', '#ffffff'],
  ['焼き鳥', null, '#ff9a1a', '#3a1000'], ['家電', null, '#2d7bff', '#ffffff'], ['居酒屋', '本日営業', '#ffae00', '#4a0000'],
  ['カフェ', null, '#18c08a', '#ffffff'], ['宿泊', '休憩', '#ff5fa8', '#ffffff'], ['ラーメン', '24h', '#ff4a1c', '#ffffff'], ['クラブ', null, '#9b30ff', '#ffffff'],
  ['寿司', '回転', '#e0102a', '#ffffff'], ['薬', null, '#ffe000', '#d00000'],
];
type HDef = [string, string, string, string, string?];
const H_DEFS: HDef[] = [
  ['ゲームセンター', '#d6101c', '#ffffff', 'game'], ['カラオケ 24h', '#1747ff', '#ffffff', 'karaoke'], ['ドラッグストア', '#ffd000', '#d00018', 'drug'],
  ['電気・家電 大特価', '#2a62ff', '#ffee40', 'electro'], ['ラーメン 一番', '#e01818', '#ffffff', 'ramen'], ['HOTEL GRACE', '#10131c', '#ffffff', 'hotel'],
  ['コンビニ 24h', '#12a24a', '#ffffff', 'konbini'], ['居酒屋 さくら', '#7a1010', '#ffe9b0', 'izakaya'], ['免税 TAX FREE', '#d5141c', '#ffffff', 'tax'],
  ['焼肉 太郎', '#e86a00', '#ffffff', 'yaki'], ['KARAOKE ROOM', '#c0208a', '#ffffff', 'karaoke2'], ['激安の殿堂', '#ffd000', '#c00000', 'disc'],
  ['GAME CENTER', '#6a2bd9', '#ffffff', 'game2'], ['寿司 回転', '#f5f5f5', '#c4001a', 'sushi'], ['パーキング 24h', '#1a4bd0', '#ffffff', 'park'], ['ビジネスホテル', '#1b1f2b', '#ffd27a', 'hotel2'],
];

function glowFrame(ctx: CanvasRenderingContext2D, w: number, h: number, col: string) {
  ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.lineWidth = 5; ctx.strokeRect(9, 9, w - 18, h - 18);
  ctx.strokeStyle = col; ctx.lineWidth = 2; ctx.strokeRect(16, 16, w - 32, h - 32);
}

export function createSignAtlas() {
  const S = 2048;
  const { c, ctx } = makeCanvas(S, S);
  const e = makeCanvas(S, S);
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, S, S);
  const cells: SignCell[] = [];
  const cell = (x: number, y: number, w: number, h: number, name: string, color: string) =>
    cells.push({ u0: (x + 2) / S, u1: (x + w - 2) / S, v0: 1 - (y + h - 2) / S, v1: 1 - (y + 2) / S, ar: w / h, name, color });

  // vertical signs 160x640
  V_DEFS.forEach(([t, sub, bg, fg], i) => {
    const w = 160, h = 640, x = (i % 12) * w, y = Math.floor(i / 12) * h;
    ctx.save(); ctx.translate(x, y);
    const g = ctx.createLinearGradient(0, 0, w, 0);
    g.addColorStop(0, bg); g.addColorStop(0.5, shade(bg, 1.12)); g.addColorStop(1, bg);
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    glowFrame(ctx, w, h, fg);
    const chars = [...t];
    const subH = sub ? 90 : 0;
    const fs = Math.min(w * 0.66, ((h - 70 - subH) / chars.length) * 0.92);
    ctx.fillStyle = fg; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.font = `900 ${fs}px ${JP_FONT}`;
    ctx.shadowColor = 'rgba(0,0,0,0.5)'; ctx.shadowBlur = 4;
    chars.forEach((ch, k) => ctx.fillText(ch, w / 2, 48 + (k + 0.5) * ((h - 80 - subH) / chars.length)));
    if (sub) { ctx.font = `800 ${w * 0.4}px ${JP_FONT}`; ctx.fillText(sub, w / 2, h - 60); }
    ctx.restore();
    cell(x, y, w, h, t, bg);
  });
  // horizontal signs 512x128
  const hy0 = 1280;
  H_DEFS.forEach(([t, bg, fg, key], i) => {
    const w = 512, h = 128, x = (i % 4) * w, y = hy0 + Math.floor(i / 4) * h;
    ctx.save(); ctx.translate(x, y);
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, shade(bg, 1.15)); g.addColorStop(1, shade(bg, 0.85));
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    glowFrame(ctx, w, h, fg);
    let fs = h * 0.6;
    ctx.font = `900 ${fs}px ${JP_FONT}`;
    const mw = ctx.measureText(t).width;
    if (mw > w - 50) fs *= (w - 50) / mw;
    ctx.font = `900 ${fs}px ${JP_FONT}`;
    ctx.fillStyle = fg; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.lineWidth = 6; ctx.strokeStyle = 'rgba(0,0,0,0.35)'; ctx.strokeText(t, w / 2, h / 2 + 3);
    ctx.fillText(t, w / 2, h / 2 + 3);
    ctx.restore();
    cell(x, y, w, h, key ?? t, bg);
  });
  void e;
  const tex = canvasTex(c, true);
  tex.generateMipmaps = true;
  return { tex, v: cells.slice(0, V_DEFS.length), h: cells.slice(V_DEFS.length) };
}

function shade(hex: string, k: number) {
  const n = parseInt(hex.slice(1), 16);
  const f = (v: number) => Math.max(0, Math.min(255, Math.round(v * k)));
  return `rgb(${f((n >> 16) & 255)},${f((n >> 8) & 255)},${f(n & 255)})`;
}

/* ------------------------------------------------------------------ */
/* Shop interiors / vending                                             */
/* ------------------------------------------------------------------ */
export function shelfTexture(kind: 'konbini' | 'drug' | 'warm' | 'electro', seed = 1) {
  const W = 512, H = 256;
  const { c, ctx } = makeCanvas(W, H);
  const r = rng(seed * 7 + kind.length);
  const bg = { konbini: '#e9f0ff', drug: '#fff6c8', warm: '#6a3b1c', electro: '#dfe8ff' }[kind];
  ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
  const shelves = 5;
  const pal = {
    konbini: ['#ff6a00', '#16a34a', '#e11d2a', '#2563eb', '#fde047', '#f8fafc', '#a855f7'],
    drug: ['#fde047', '#ec4899', '#22d3ee', '#ffffff', '#f97316', '#84cc16', '#ef4444'],
    warm: ['#ffb84d', '#c2410c', '#fde68a', '#7c2d12', '#f59e0b', '#fff7e6'],
    electro: ['#1d4ed8', '#e5e7eb', '#111827', '#06b6d4', '#f43f5e', '#fde047'],
  }[kind];
  for (let s = 0; s < shelves; s++) {
    const y = 20 + s * 44;
    for (let x = 0; x < W; ) {
      const w = 12 + r() * 22, h = 22 + r() * 16;
      ctx.fillStyle = pal[Math.floor(r() * pal.length)];
      ctx.fillRect(x, y + (40 - h), w - 2, h);
      ctx.fillStyle = 'rgba(255,255,255,0.35)'; ctx.fillRect(x + 1, y + (40 - h), 3, h);
      if (kind === 'electro' && r() < 0.15) { ctx.fillStyle = '#7dd3fc'; ctx.fillRect(x, y + 4, w * 2, 28); x += w; }
      x += w;
    }
    ctx.fillStyle = kind === 'warm' ? '#3d1f0d' : '#9aa4b2'; ctx.fillRect(0, y + 40, W, 4);
    // price tag strip
    ctx.fillStyle = kind === 'warm' ? '#ffd9a0' : '#ffffff'; ctx.fillRect(0, y + 44, W, 2);
  }
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, 'rgba(255,255,255,0.35)'); g.addColorStop(0.3, 'rgba(255,255,255,0)'); g.addColorStop(1, 'rgba(0,0,0,0.25)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  return canvasTex(c, true);
}

export function vendingTexture(seed: number) {
  const { c, ctx } = makeCanvas(128, 256);
  const r = rng(seed);
  ctx.fillStyle = seed % 2 ? '#1b4fd8' : '#d6171f'; ctx.fillRect(0, 0, 128, 256);
  ctx.fillStyle = '#f4f8ff'; ctx.fillRect(6, 14, 116, 160);
  const pal = ['#ef4444', '#22c55e', '#3b82f6', '#f59e0b', '#a855f7', '#e5e7eb', '#14b8a6', '#fde047'];
  for (let row = 0; row < 4; row++) for (let i = 0; i < 9; i++) {
    ctx.fillStyle = pal[Math.floor(r() * pal.length)];
    ctx.fillRect(10 + i * 12.5, 20 + row * 39, 8, 28);
    ctx.fillStyle = 'rgba(255,255,255,0.6)'; ctx.fillRect(11 + i * 12.5, 22 + row * 39, 2, 22);
  }
  ctx.fillStyle = '#fff'; ctx.font = `800 20px ${JP_FONT}`; ctx.textAlign = 'center'; ctx.fillText('冷たい', 64, 206); ctx.fillText('あたたか~い', 64, 232);
  return canvasTex(c, true);
}

/* ------------------------------------------------------------------ */
/* Animated LED screens                                                 */
/* ------------------------------------------------------------------ */
export interface Screen { tex: THREE.CanvasTexture; update(t: number): void; ar: number }

export function createScreen(kind: 'wave' | 'fuji' | 'ticker' | 'neon', w: number, h: number): Screen {
  const { c, ctx } = makeCanvas(w, h);
  const tex = canvasTex(c, true);
  const r = rng(w + h);
  const petals = Array.from({ length: 60 }, () => ({ x: r(), y: r(), s: 2 + r() * 5, v: 0.02 + r() * 0.05 }));
  const draw = (t: number) => {
    ctx.clearRect(0, 0, w, h);
    if (kind === 'fuji') {
      const g = ctx.createLinearGradient(0, 0, 0, h);
      g.addColorStop(0, '#4a3aff'); g.addColorStop(0.55, '#c05cd8'); g.addColorStop(1, '#ff9ac0');
      ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
      ctx.fillStyle = '#2b3a8a';
      ctx.beginPath(); ctx.moveTo(w * 0.15, h * 0.85); ctx.lineTo(w * 0.42, h * 0.4); ctx.lineTo(w * 0.5, h * 0.36); ctx.lineTo(w * 0.58, h * 0.4); ctx.lineTo(w * 0.9, h * 0.85); ctx.fill();
      ctx.fillStyle = '#f4f1ff';
      ctx.beginPath(); ctx.moveTo(w * 0.42, h * 0.4); ctx.lineTo(w * 0.5, h * 0.36); ctx.lineTo(w * 0.58, h * 0.4); ctx.lineTo(w * 0.54, h * 0.47); ctx.lineTo(w * 0.5, h * 0.43); ctx.lineTo(w * 0.46, h * 0.48); ctx.fill();
      for (const p of petals) {
        const x = ((p.x + t * p.v * 0.6) % 1) * w, y = ((p.y + t * p.v) % 1) * h;
        ctx.fillStyle = 'rgba(255,200,225,0.9)'; ctx.beginPath(); ctx.ellipse(x, y, p.s, p.s * 0.6, t + p.x * 9, 0, 7); ctx.fill();
      }
      // blossoming branch
      ctx.strokeStyle = '#3b1c2a'; ctx.lineWidth = h * 0.012; ctx.beginPath(); ctx.moveTo(w, h * 0.55); ctx.quadraticCurveTo(w * 0.8, h * 0.4, w * 0.62, h * 0.3); ctx.stroke();
      for (let i = 0; i < 60; i++) { ctx.fillStyle = `rgba(255,${150 + (i * 7) % 80},${200 + (i * 3) % 50},0.85)`; ctx.beginPath(); ctx.arc(w * (0.62 + (i % 9) * 0.04), h * (0.2 + ((i * 7) % 20) * 0.01), 7 + (i % 5), 0, 7); ctx.fill(); }
      ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.font = `700 ${h * 0.2}px ${JP_FONT}`; ctx.fillText('東京', w * 0.5, h * 0.2);
      ctx.font = `600 ${h * 0.07}px ${JP_FONT}`; ctx.fillText('T O K Y O', w * 0.5, h * 0.29);
    } else if (kind === 'wave') {
      const g = ctx.createLinearGradient(0, 0, w, h);
      g.addColorStop(0, '#b01ee0'); g.addColorStop(0.5, '#ff2d95'); g.addColorStop(1, '#2d6bff');
      ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
      for (let k = 0; k < 7; k++) {
        ctx.strokeStyle = `rgba(${k % 2 ? '120,240,255' : '255,255,255'},0.35)`; ctx.lineWidth = 3;
        ctx.beginPath();
        for (let x = 0; x <= w; x += 6) { const y = h * (0.35 + k * 0.08) + Math.sin(x * 0.02 + t * 1.6 + k) * h * 0.05; x ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }
        ctx.stroke();
      }
      const cx = w * 0.5, cy = h * 0.38;
      const rg = ctx.createRadialGradient(cx, cy, 0, cx, cy, h * 0.28);
      rg.addColorStop(0, 'rgba(255,240,250,0.95)'); rg.addColorStop(0.6, 'rgba(255,120,200,0.5)'); rg.addColorStop(1, 'rgba(255,120,200,0)');
      ctx.fillStyle = rg; ctx.fillRect(0, 0, w, h);
      // stylised headphones silhouette
      ctx.strokeStyle = '#fff'; ctx.lineWidth = h * 0.018; ctx.beginPath(); ctx.arc(cx, cy, h * 0.19, Math.PI * 1.05, Math.PI * 1.95); ctx.stroke();
      ctx.fillStyle = '#10142a'; ctx.beginPath(); ctx.ellipse(cx - h * 0.19, cy + h * 0.02, h * 0.045, h * 0.07, 0, 0, 7); ctx.ellipse(cx + h * 0.19, cy + h * 0.02, h * 0.045, h * 0.07, 0, 0, 7); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.font = `900 ${h * 0.17}px ${JP_FONT}`; ctx.fillText('新発売', cx, h * 0.78);
      ctx.font = `700 ${h * 0.07}px ${JP_FONT}`; ctx.fillText('NEW  SOUND  2025', cx, h * 0.9);
    } else if (kind === 'neon') {
      ctx.fillStyle = '#05102a'; ctx.fillRect(0, 0, w, h);
      for (let i = 0; i < 14; i++) {
        const x = ((i * 0.13 + t * 0.05) % 1) * w;
        const g = ctx.createLinearGradient(x, 0, x + w * 0.1, 0);
        g.addColorStop(0, 'rgba(0,200,255,0)'); g.addColorStop(0.5, i % 2 ? 'rgba(0,200,255,0.8)' : 'rgba(255,60,160,0.8)'); g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g; ctx.fillRect(x, 0, w * 0.1, h);
      }
      ctx.fillStyle = '#fff'; ctx.font = `900 ${h * 0.4}px ${JP_FONT}`; ctx.textAlign = 'center'; ctx.fillText('NEO', w / 2, h * 0.62);
    } else {
      ctx.fillStyle = '#00060f'; ctx.fillRect(0, 0, w, h);
      const items = ['新宿', '歌舞伎町', 'ホテル', '映画', 'TOKYO', '歌舞伎町'];
      ctx.font = `800 ${w * 0.5}px ${JP_FONT}`; ctx.textAlign = 'center'; ctx.fillStyle = '#ffd66b';
      items.forEach((s, i) => { ctx.fillText(s, w / 2, ((i * 0.3 + t * 0.06) % (items.length * 0.3)) * h * 1.2 - h * 0.1); });
    }
    // LED pixel grid
    ctx.fillStyle = 'rgba(0,0,0,0.18)';
    for (let y = 0; y < h; y += 3) ctx.fillRect(0, y, w, 1);
    tex.needsUpdate = true;
  };
  draw(0);
  return { tex, update: draw, ar: w / h };
}

/* ------------------------------------------------------------------ */
/* Road decals (near area): x -15..15, z +12..-20                       */
/* ------------------------------------------------------------------ */
export const DECAL = { x0: -15, x1: 15, z0: 12, z1: -20, W: 1536, H: 1640 };
export function roadDecal() {
  const { W, H } = DECAL;
  const { c, ctx } = makeCanvas(W, H);
  const r = rng(1234);
  const px = (x: number) => ((x - DECAL.x0) / (DECAL.x1 - DECAL.x0)) * W;
  const pz = (z: number) => ((DECAL.z0 - z) / (DECAL.z0 - DECAL.z1)) * H;
  // tire marks
  ctx.lineCap = 'round';
  for (let i = 0; i < 16; i++) {
    const x = -8 + r() * 16, z0 = 10, z1 = -18, dx = (r() - 0.5) * 3;
    ctx.strokeStyle = `rgba(8,8,10,${0.16 + r() * 0.14})`; ctx.lineWidth = 9 + r() * 6;
    ctx.beginPath(); ctx.moveTo(px(x), pz(z0)); ctx.bezierCurveTo(px(x + dx), pz(z0 - 10), px(x - dx), pz(z0 - 24), px(x + dx * 0.4), pz(z1)); ctx.stroke();
  }
  // asphalt patches
  for (let i = 0; i < 9; i++) {
    const x = px(-8 + r() * 16), y = pz(10 - r() * 28), w = 80 + r() * 160, h = 40 + r() * 120;
    ctx.fillStyle = `rgba(14,14,16,${0.5 + r() * 0.2})`; ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = 'rgba(0,0,0,0.6)'; ctx.lineWidth = 3; ctx.strokeRect(x, y, w, h);
  }
  // crosswalk bars (long axis along x)
  ctx.fillStyle = 'rgba(232,232,238,0.93)';
  for (let z = 9.0; z > -3.6; z -= 1.05) ctx.fillRect(px(-10.1), pz(z), px(10.1) - px(-10.1), 0.52 * (H / 32));
  // stop lines + dashed lane lines
  ctx.fillRect(px(-10.1), pz(-5.2), px(10.1) - px(-10.1), 0.45 * (H / 32));
  for (const x of [-3.5, 3.5]) for (let z = -6.5; z > -19.5; z -= 2.2) ctx.fillRect(px(x) - 4, pz(z), 8, 1.2 * (H / 32));
  // wear on paint
  ctx.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 9000; i++) { ctx.fillStyle = `rgba(0,0,0,${0.15 + r() * 0.5})`; ctx.fillRect(r() * W, r() * H, 1 + r() * 4, 1 + r() * 3); }
  for (let i = 0; i < 22; i++) { const x = r() * W, y = r() * H, rad = 10 + r() * 40; const g = ctx.createRadialGradient(x, y, 0, x, y, rad); g.addColorStop(0, 'rgba(0,0,0,0.5)'); g.addColorStop(1, 'rgba(0,0,0,0)'); ctx.fillStyle = g; ctx.fillRect(x - rad, y - rad, rad * 2, rad * 2); }
  ctx.globalCompositeOperation = 'source-over';
  // cracks
  ctx.strokeStyle = 'rgba(2,2,4,0.8)';
  for (let i = 0; i < 24; i++) {
    let x = r() * W, y = r() * H, a = r() * 6.28; ctx.lineWidth = 1 + r() * 1.6; ctx.beginPath(); ctx.moveTo(x, y);
    for (let k = 0; k < 10; k++) { a += (r() - 0.5) * 0.9; x += Math.cos(a) * 18; y += Math.sin(a) * 18; ctx.lineTo(x, y); }
    ctx.stroke();
  }
  // manholes + drains
  const manhole = (x: number, z: number) => {
    ctx.fillStyle = '#2a2b2e'; ctx.beginPath(); ctx.arc(px(x), pz(z), 24, 0, 7); ctx.fill();
    ctx.strokeStyle = '#6b6e75'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(px(x), pz(z), 20, 0, 7); ctx.stroke();
    ctx.lineWidth = 2; for (let k = -2; k <= 2; k++) { ctx.beginPath(); ctx.moveTo(px(x) - 14, pz(z) + k * 6); ctx.lineTo(px(x) + 14, pz(z) + k * 6); ctx.stroke(); }
  };
  manhole(3.0, -2.2); manhole(-5.2, -9); manhole(5.8, -13); manhole(-1.5, 5);
  ctx.fillStyle = '#1a1b1e';
  for (const s of [-1, 1]) for (let z = 8; z > -18; z -= 7) { ctx.fillRect(px(s * 9.85) - 12, pz(z), 24, 38); ctx.strokeStyle = '#555a60'; ctx.lineWidth = 2; for (let k = 0; k < 6; k++) { ctx.beginPath(); ctx.moveTo(px(s * 9.85) - 12, pz(z) + 3 + k * 6); ctx.lineTo(px(s * 9.85) + 12, pz(z) + 3 + k * 6); ctx.stroke(); } }
  return canvasTex(c, true);
}

/** puddle / wetness mask (tileable-ish) */
export function wetMask() {
  const S = 512;
  const { c, ctx } = makeCanvas(S, S);
  const img = ctx.createImageData(S, S);
  const r = rng(77);
  const grid = Array.from({ length: 17 * 17 }, () => r());
  const val = (x: number, y: number, f: number) => {
    const gx = (x / S) * f, gy = (y / S) * f;
    const x0 = Math.floor(gx) % 16, y0 = Math.floor(gy) % 16, x1 = (x0 + 1) % 16, y1 = (y0 + 1) % 16;
    const u = gx - Math.floor(gx), v = gy - Math.floor(gy);
    const s = (t: number) => t * t * (3 - 2 * t);
    const a = grid[y0 * 17 + x0], b = grid[y0 * 17 + x1], c2 = grid[y1 * 17 + x0], d = grid[y1 * 17 + x1];
    return (a * (1 - s(u)) + b * s(u)) * (1 - s(v)) + (c2 * (1 - s(u)) + d * s(u)) * s(v);
  };
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const n = val(x, y, 4) * 0.55 + val(x, y, 8) * 0.3 + val(x, y, 16) * 0.15;
    const k = (y * S + x) * 4; const v = Math.round(n * 255);
    img.data[k] = v; img.data[k + 1] = v; img.data[k + 2] = v; img.data[k + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const t = canvasTex(c, false, true);
  return t;
}
