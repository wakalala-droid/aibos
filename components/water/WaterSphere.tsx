'use client';

// components/water/WaterSphere.tsx
// The AI-BOS living water sphere (lib/water) as one element: a WebGL canvas
// over two still pictures rendered by the same renderer.
//
//   - The stills show at once (server HTML, no wait) and stay until the
//     water has drawn its first frame with the logo, then fade out.
//   - The renderer's code loads only when a live sphere mounts, so pages
//     that show a still never download it.
//   - still: one picture per state, no WebGL at all (a resting button).
//   - Reduced motion: the same stills, changing state in 250 ms (brief 13).
//   - No WebGL2, a failed start or a lost context: the stills (brief 12, 13).
// size is the square canvas in CSS px. The water body is 64.5% of it and
// every bead stays inside it; below 120 px the emblem is shown alone.

import { useEffect, useRef, useState } from 'react';
import { WATER, type OrbState, type Quality } from '@/lib/water/config';
import type { WaterEngine } from '@/lib/water/engine';

export type WaterSphereProps = {
  /** The square canvas, CSS px. */
  size: number;
  state: OrbState;
  /** A live input level 0..1 (a voice), read once per frame. Listening only. */
  input?: () => number;
  /** One still picture per state and no WebGL. */
  still?: boolean;
  quality?: Quality;
  /** The restrained rim glow (on by default; every page that shows the sphere is dark). */
  halo?: boolean;
  label?: string;
  className?: string;
};

const STILLS = {
  lockup: { listening: '/water/sphere-listening.webp', thinking: '/water/sphere-thinking.webp' },
  emblem: { listening: '/water/sphere-emblem-listening.webp', thinking: '/water/sphere-emblem-thinking.webp' },
} as const;

/** Tier bucket by size (as the engine picks it), so a resize across one starts a fresh engine. */
function bucket(size: number) {
  return size < WATER.smallSize ? 0 : size < WATER.mediumSize ? 1 : 2;
}

function prefersReduced(): boolean {
  return typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}

export default function WaterSphere({ size, state, input, still = false, quality = 'auto', halo = true, label, className }: WaterSphereProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const engine = useRef<WaterEngine | null>(null);
  const stateRef = useRef(state);
  const inputRef = useRef(input);
  stateRef.current = state;
  inputRef.current = input;

  const [reduced, setReduced] = useState(false);
  const [failed, setFailed] = useState(false);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    setReduced(prefersReduced());
    const mq = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    if (!mq) return;
    const on = () => setReduced(mq.matches);
    mq.addEventListener?.('change', on);
    return () => mq.removeEventListener?.('change', on);
  }, []);

  const live = !still && !reduced && !failed;
  const b = bucket(size);

  useEffect(() => {
    if (!live) return;
    let cancelled = false;
    let made: WaterEngine | null = null;
    import('@/lib/water/engine')
      .then(({ WaterEngine }) => {
        const el = canvas.current;
        if (cancelled || !el) return;
        if (!WaterEngine.supported()) { setFailed(true); return; }
        made = new WaterEngine(el, {
          quality,
          backdrop: 'none',
          halo,
          emblem: 'auto',
          state: stateRef.current,
          onLost: () => setReady(false),
          onRestored: () => setReady(true),
        });
        engine.current = made;
        made.setInputSource(() => inputRef.current?.() ?? 0);
        // Ready once the water has drawn with the logo: the engine's frame
        // runs first in the next animation frame, so two frames on it has.
        // (A hidden tab draws nothing and keeps the still.)
        return made.load().then(() => new Promise<void>((done) => {
          requestAnimationFrame(() => requestAnimationFrame(() => done()));
        })).then(() => { if (!cancelled) setReady(true); });
      })
      .catch((err) => {
        console.warn('water sphere: showing the still picture', err);
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
      made?.destroy();
      if (engine.current === made) engine.current = null;
      setReady(false);
    };
  }, [live, b, quality, halo]);

  useEffect(() => { engine.current?.setState(state); }, [state]);
  useEffect(() => { engine.current?.resize(size, size); }, [size]);

  const set = size < WATER.smallSize ? STILLS.emblem : STILLS.lockup;
  const showLive = live && ready;
  // The Thinking still downloads only once something has needed it.
  const wantThinking = useRef(false);
  if (state === 'thinking' && !showLive) wantThinking.current = true;
  return (
    <span className={`water-sphere${className ? ` ${className}` : ''}`} style={{ width: size, height: size }}
      role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
      {/* eslint-disable-next-line @next/next/no-img-element -- the renderer's own stills, shown at exact size */}
      <img src={set.listening} alt="" width={size} height={size} draggable={false} decoding="async"
        style={{ opacity: !showLive && state === 'listening' ? 1 : 0 }} />
      {wantThinking.current && (
        // eslint-disable-next-line @next/next/no-img-element -- the renderer's own stills, shown at exact size
        <img src={set.thinking} alt="" width={size} height={size} draggable={false} decoding="async"
          style={{ opacity: !showLive && state === 'thinking' ? 1 : 0 }} />
      )}
      {live && <canvas ref={canvas} style={{ width: size, height: size, opacity: showLive ? 1 : 0 }} />}
    </span>
  );
}
