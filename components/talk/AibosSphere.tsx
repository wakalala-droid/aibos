'use client';

// components/talk/AibosSphere.tsx
// The AI-BOS sphere: what the owner sees while they talk to AI-BOS. Since
// 29 Nov 2026 it is the living water sphere (components/water, lib/water,
// built to docs/water-sphere/handoff): real water with the exact AI-BOS logo
// inside it, with the voice drawn either side as bars.
//
// It moves with the conversation, never on its own clock for show:
//   speaking / briefing  calm Listening water that swells with the voice; the bars follow it
//   listening            calm Listening water that stirs each time a word is heard
//   thinking             Thinking water: streams, crests and beads leaving and coming home
//   idle                 calm Listening water (a resting button shows a still picture)
// With reduced motion it is one still picture per state.

import { useCallback, useEffect, useRef } from 'react';
import WaterSphere from '@/components/water/WaterSphere';

export type SpherePhase = 'idle' | 'listening' | 'speaking' | 'briefing' | 'thinking';

const TARGET: Record<SpherePhase, number> = { idle: 0.05, listening: 0.2, speaking: 0.7, briefing: 0.7, thinking: 0.14 };

/**
 * The water's canvas outgrows the box: its body is 64.5% of the canvas, so at
 * 1.25 the water is 0.8 of the box (as the old glass was) and every bead
 * still lands inside the canvas.
 */
const SPREAD = 1.25;

/** Something like the loudness of a voice: a few sines, never smooth. */
function voice(t: number): number {
  const v = Math.sin(t * 7.3) + 0.6 * Math.sin(t * 11.1 + 1.3) + 0.8 * Math.sin(t * 3.1 + 0.5) + 0.4 * Math.sin(t * 17.9);
  return Math.min(1, Math.abs(v) / 2.2);
}

export default function AibosSphere({ size = 280, phase = 'idle', pulse = 0, bars = false, width, still = false, label }: {
  /** The sphere's height and width in px. */
  size?: number;
  phase?: SpherePhase;
  /** Change it (a word heard) and the water stirs. */
  pulse?: number | string;
  /** The voice bars either side. */
  bars?: boolean;
  /** Width of the whole drawing when bars are shown. */
  width?: number;
  /** One picture, no animation. */
  still?: boolean;
  label?: string;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const phaseRef = useRef(phase);
  const heardAt = useRef(-1e9);
  const t0 = useRef(0);
  phaseRef.current = phase;

  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    heardAt.current = performance.now();
  }, [pulse]);

  /** The water's input, read once per frame: the voice while AI-BOS talks, a short stir for each word heard. */
  const input = useCallback(() => {
    const now = performance.now();
    if (!t0.current) t0.current = now;
    const p = phaseRef.current;
    const k = Math.max(0, 1 - (now - heardAt.current) / 450);
    const talk = p === 'speaking' || p === 'briefing' ? 0.3 + 0.7 * voice((now - t0.current) / 1000) : 0;
    return Math.min(1, talk + 0.8 * k * k);
  }, []);

  const W = bars ? Math.max(size, width ?? size * 3) : size;
  const H = size;

  // The voice bars either side (a 2D canvas behind the water).
  useEffect(() => {
    if (!bars) return;
    const el = canvas.current;
    const ctx = el?.getContext('2d');
    if (!el || !ctx) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    el.width = Math.round(W * dpr);
    el.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const cx = W / 2;
    const cy = H / 2;
    const R = size * 0.4;
    let level = TARGET[phaseRef.current];
    let raf = 0;
    let bump = 0;
    let lastHeard = heardAt.current;
    const start = performance.now();

    const draw = (now: number) => {
      const t = (now - start) / 1000;
      const p = phaseRef.current;
      let target = TARGET[p];
      if (p === 'speaking' || p === 'briefing') target = 0.3 + 0.7 * voice(t);
      if (heardAt.current !== lastHeard) { lastHeard = heardAt.current; bump = 0.75; }
      bump *= 0.94;
      target = Math.min(1, target + bump);
      level += (target - level) * 0.15;

      ctx.clearRect(0, 0, W, H);
      const side = cx - R * 1.45;
      if (side >= 24) {
        const n = Math.max(8, Math.floor(side / 14));
        for (const dir of [-1, 1]) {
          for (let i = 0; i < n; i++) {
            const x = cx + dir * (R * 1.45 + i * (side / n));
            const along = i / (n - 1);
            // Tallest a third of the way out, dots at the far ends.
            const env = Math.exp(-Math.pow((along - 0.32) / 0.28, 2));
            const wobble = 0.55 + 0.45 * Math.sin(t * 9 + i * 1.7 + (dir > 0 ? 0.9 : 0));
            const h = Math.max(3, H * 0.42 * env * (0.12 + level * 0.88) * wobble);
            const bright = env > 0.6 && level > 0.3;
            ctx.fillStyle = bright ? 'rgba(226,236,255,0.95)' : `rgba(59,130,246,${0.35 + env * 0.55})`;
            const bw = h <= 3.5 ? 3 : 2.5;
            ctx.beginPath();
            if (typeof ctx.roundRect === 'function') ctx.roundRect(x - bw / 2, cy - h / 2, bw, h, bw / 2);
            else ctx.rect(x - bw / 2, cy - h / 2, bw, h);    // older Safari
            ctx.fill();
          }
        }
      }
      if (!still && !reduce) raf = requestAnimationFrame(draw);
    };
    draw(still || reduce ? start + 1200 : performance.now());
    return () => cancelAnimationFrame(raf);
  }, [W, H, size, bars, still]);

  return (
    <div className="aibos-sphere" style={{ width: W, height: H }} role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
      {bars && <canvas ref={canvas} className="aibos-sphere-bars" style={{ width: W, height: H }} />}
      <WaterSphere className="aibos-sphere-water" size={Math.round(size * SPREAD)}
        state={phase === 'thinking' ? 'thinking' : 'listening'} input={input} still={still} />
    </div>
  );
}
