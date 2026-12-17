// Realistic Camera-Edge Blood Splatter & Drip Overlay
// Renders jagged, multi-lobe organic arterial splashes (zero smooth pill ovals!), fine high-velocity micro-spray mist,
// and thin viscous gravity drips strictly hugging the outer viewport borders & corners!
import { useEffect, useRef } from "react";

interface BloodSplat {
  x: number;
  y: number;
  r: number;
  stretchX: number;
  stretchY: number;
  rot: number;
  age: number;
  maxAge: number;
  dripSpeed: number;
  dripLen: number;
  maxDrip: number;
  dark: number;
  /** Organic irregular polar radii (14 lobes/spikes so every splatter looks like real arterial blood hitting glass!) */
  lobes: number[];
  satellites: Array<{ dx: number; dy: number; r: number; rot: number; elong: number }>;
}

export interface LensBloodEvent {
  id: number;
  intensity: number;
}

function drawOrganicSplatPath(ctx: CanvasRenderingContext2D, r: number, lobes: number[]) {
  const n = lobes.length;
  const pts: Array<{ x: number; y: number }> = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const rad = r * lobes[i];
    pts.push({ x: Math.cos(a) * rad, y: Math.sin(a) * rad });
  }
  ctx.beginPath();
  for (let i = 0; i < n; i++) {
    const cur = pts[i];
    const next = pts[(i + 1) % n];
    const mx = (cur.x + next.x) * 0.5;
    const my = (cur.y + next.y) * 0.5;
    if (i === 0) {
      const prev = pts[n - 1];
      ctx.moveTo((prev.x + cur.x) * 0.5, (prev.y + cur.y) * 0.5);
    }
    ctx.quadraticCurveTo(cur.x, cur.y, mx, my);
  }
  ctx.closePath();
}

export function CameraBloodOverlay({
  splatEvent,
  clearToken,
}: {
  splatEvent: LensBloodEvent | null;
  clearToken: number;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const splatsRef = useRef<BloodSplat[]>([]);
  const rafRef = useRef(0);
  const lastRef = useRef(0);

  useEffect(() => {
    splatsRef.current = [];
    const cv = canvasRef.current;
    if (cv) {
      const ctx = cv.getContext("2d");
      ctx?.clearRect(0, 0, cv.width, cv.height);
    }
  }, [clearToken]);

  useEffect(() => {
    if (!splatEvent) return;
    const intensity = Math.max(0.2, Math.min(1.25, splatEvent.intensity));
    const count = Math.round(9 + intensity * 18);

    for (let i = 0; i < count; i++) {
      const edge = Math.floor(Math.random() * 4);
      let x = 0.5;
      let y = 0.5;
      const band = 0.015 + Math.pow(Math.random(), 1.8) * (0.12 + intensity * 0.06);
      if (edge === 0) {
        x = band;
        y = 0.04 + Math.random() * 0.92;
      } else if (edge === 1) {
        x = 1 - band;
        y = 0.04 + Math.random() * 0.92;
      } else if (edge === 2) {
        x = 0.03 + Math.random() * 0.94;
        y = band * 0.78;
      } else {
        x = 0.03 + Math.random() * 0.94;
        y = 1 - band * 0.78;
      }

      const outAng = Math.atan2(y - 0.5, x - 0.5);
      const isMajor = i < Math.max(3, Math.round(count * 0.30));
      const baseR = isMajor ? 8 + Math.random() * (14 * intensity) : 2.2 + Math.random() * (6.5 * intensity);

      // Irregular jagged arterial splash contour (spiky crown fingers radiating outward!)
      const lobes: number[] = [];
      const lobeN = 14;
      for (let k = 0; k < lobeN; k++) {
        const isSpike = k % 2 === 0 && Math.random() < 0.62;
        lobes.push(isSpike ? 1.18 + Math.random() * 0.68 : 0.62 + Math.random() * 0.34);
      }

      const satellites: BloodSplat["satellites"] = [];
      const satN = isMajor ? 7 + Math.floor(Math.random() * 7) : 2 + Math.floor(Math.random() * 4);
      for (let s = 0; s < satN; s++) {
        const ang = outAng + (Math.random() - 0.5) * 1.85;
        const dist = baseR * (1.25 + Math.random() * 3.1);
        satellites.push({
          dx: Math.cos(ang) * dist,
          dy: Math.sin(ang) * dist,
          r: Math.max(0.9, baseR * (0.08 + Math.random() * 0.22)),
          rot: ang,
          elong: 1.4 + Math.random() * 2.4,
        });
      }

      splatsRef.current.push({
        x,
        y,
        r: baseR,
        stretchX: 0.95 + Math.random() * 0.45,
        stretchY: 0.78 + Math.random() * 0.38,
        rot: outAng + (Math.random() - 0.5) * 0.5,
        age: 0,
        maxAge: 5.5 + Math.random() * 3.5,
        dripSpeed: isMajor && y < 0.76 ? 8 + Math.random() * 19 : 0,
        dripLen: 0,
        maxDrip: isMajor ? 22 + Math.random() * (64 * intensity) : 0,
        dark: Math.random(),
        lobes,
        satellites,
      });
    }

    if (splatsRef.current.length > 76) {
      splatsRef.current.splice(0, splatsRef.current.length - 76);
    }
  }, [splatEvent]);

  useEffect(() => {
    const cv = canvasRef.current;
    if (!cv) return;
    const ctx = cv.getContext("2d");
    if (!ctx) return;

    const resize = () => {
      const w = window.innerWidth || 1280;
      const h = window.innerHeight || 720;
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      cv.width = Math.max(2, Math.floor(w * dpr));
      cv.height = Math.max(2, Math.floor(h * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener("resize", resize);

    lastRef.current = performance.now();
    const tick = (now: number) => {
      rafRef.current = requestAnimationFrame(tick);
      const dt = Math.min(0.05, Math.max(0.001, (now - lastRef.current) / 1000));
      lastRef.current = now;

      const list = splatsRef.current;
      const w = window.innerWidth || 1280;
      const h = window.innerHeight || 720;
      ctx.clearRect(0, 0, w, h);
      if (list.length === 0) return;

      const scale = Math.max(0.65, w / 1440);

      for (let i = list.length - 1; i >= 0; i--) {
        const sp = list[i];
        sp.age += dt;
        if (sp.age >= sp.maxAge) {
          list.splice(i, 1);
          continue;
        }
        if (sp.dripSpeed > 0 && sp.dripLen < sp.maxDrip) {
          const decel = Math.max(0.14, 1 - sp.dripLen / sp.maxDrip);
          sp.dripLen = Math.min(sp.maxDrip, sp.dripLen + sp.dripSpeed * decel * dt);
        }

        const fadeIn = Math.min(1, sp.age / 0.05);
        const fadeOut = sp.age > sp.maxAge - 1.8 ? Math.max(0, (sp.maxAge - sp.age) / 1.8) : 1;
        const alpha = fadeIn * fadeOut * 0.88;
        if (alpha <= 0.01) continue;

        const px = sp.x * w;
        const py = sp.y * h;
        const r = sp.r * scale;
        const coreR = Math.round(44 + sp.dark * 38);
        const rimR = Math.round(112 + sp.dark * 44);

        ctx.save();
        ctx.globalAlpha = alpha;

        // 1. Thin viscous gravity drip streak + bulbous dark bead at tip
        if (sp.dripLen > 1.5) {
          const dl = sp.dripLen * scale;
          const dw = Math.max(1.0, r * 0.16);
          const dg = ctx.createLinearGradient(px, py, px, py + dl);
          dg.addColorStop(0, `rgba(${coreR}, 3, 6, 0.84)`);
          dg.addColorStop(0.75, `rgba(${rimR}, 6, 10, 0.74)`);
          dg.addColorStop(1, `rgba(${coreR}, 2, 5, 0.92)`);
          ctx.fillStyle = dg;
          ctx.beginPath();
          ctx.moveTo(px - dw * 0.55, py);
          ctx.quadraticCurveTo(px - dw * 0.25, py + dl * 0.6, px - dw * 0.72, py + dl);
          ctx.arc(px, py + dl, dw * 0.82, Math.PI, 0, true);
          ctx.quadraticCurveTo(px + dw * 0.25, py + dl * 0.6, px + dw * 0.55, py);
          ctx.closePath();
          ctx.fill();
        }

        // 2. Jagged multi-lobe organic arterial splatter (zero uniform pill circles!)
        ctx.save();
        ctx.translate(px, py);
        ctx.rotate(sp.rot);
        ctx.scale(sp.stretchX, sp.stretchY);

        const gr = ctx.createRadialGradient(-r * 0.18, -r * 0.14, r * 0.05, 0, 0, r * 1.65);
        gr.addColorStop(0, `rgba(${coreR}, 2, 5, 0.84)`);
        gr.addColorStop(0.55, `rgba(${rimR}, 6, 11, 0.90)`);
        gr.addColorStop(0.84, `rgba(${Math.round(coreR * 0.78)}, 2, 4, 0.94)`);
        gr.addColorStop(1, "rgba(38, 1, 4, 0.15)");
        ctx.fillStyle = gr;
        drawOrganicSplatPath(ctx, r, sp.lobes);
        ctx.fill();

        // Thin wet specular meniscus highlight
        ctx.fillStyle = "rgba(255, 224, 218, 0.22)";
        ctx.beginPath();
        ctx.ellipse(-r * 0.24, -r * 0.22, r * 0.20, r * 0.08, -0.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();

        // 3. Fine directional arterial micro-spray streaks radiating outward
        for (const sat of sp.satellites) {
          ctx.save();
          ctx.translate(px + sat.dx * scale, py + sat.dy * scale);
          ctx.rotate(sat.rot);
          ctx.fillStyle = `rgba(${rimR - 12}, 5, 9, 0.86)`;
          ctx.beginPath();
          ctx.ellipse(0, 0, sat.r * scale * sat.elong, sat.r * scale * 0.56, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }

        ctx.restore();
      }
    };

    rafRef.current = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(rafRef.current);
      window.removeEventListener("resize", resize);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 z-25 h-full w-full"
    />
  );
}
