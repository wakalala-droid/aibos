'use client';

// components/water/WaterSphere.tsx
// The AI-BOS water sphere as one element: the owner's own pictures are the
// water (lib/water/image). Listening is keyframe 01 itself, still; Speaking
// moves whichever picture shows with AI-BOS's voice (the rim wobbles, the
// front swells, water spills); Thinking plays the owner's keyframes in turn,
// each exact at its moment (01 to 06, the loop 06 to 13, back by 14 and 15).
//
//   - The still picture shows at once (server HTML, no wait) and stays until
//     the water has drawn its first frame, then fades out.
//   - The renderer's code loads only when a live sphere mounts, so pages that
//     show a still never download it; the Thinking keyframes load after the
//     listening picture, in the order Thinking needs them.
//   - still: one picture per state, no WebGL at all (a resting button).
//   - Reduced motion: the same stills (Speaking shows the Listening picture).
//   - No WebGL2, a failed start or a lost context: the stills.
// size is the square canvas in CSS px. The water body is 64.5% of it and
// every bead stays inside it; below 120 px the emblem is shown alone.

import { useEffect, useRef, useState } from 'react';
import { WATER } from '@/lib/water/config';
import type { ImageWater } from '@/lib/water/image/engine';

/** What the sphere shows: the picture still, the picture speaking, or the keyframes thinking. */
export type SphereState = 'listening' | 'speaking' | 'thinking';

export type WaterSphereProps = {
  /** The square canvas, CSS px. */
  size: number;
  state: SphereState;
  /** AI-BOS's voice, 0..1, read once a frame while it speaks. */
  voice?: () => number;
  /** One still picture per state and no WebGL. */
  still?: boolean;
  /** The owner's 30 s film instead of the states (the review page): loads all sixteen keyframes and plays from 0 s. */
  film?: boolean;
  /** The engine once it exists (null when it goes), for a host that drives the film. */
  onEngine?: (engine: ImageWater | null) => void;
  label?: string;
  className?: string;
};

const STILLS = {
  lockup: { listening: '/water/sphere-listening.webp', thinking: '/water/sphere-thinking.webp' },
  emblem: { listening: '/water/sphere-emblem-listening.webp', thinking: '/water/sphere-emblem-thinking.webp' },
} as const;

function prefersReduced(): boolean {
  return typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}

export default function WaterSphere({ size, state, voice, still = false, film = false, onEngine, label, className }: WaterSphereProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const engine = useRef<ImageWater | null>(null);
  const stateRef = useRef(state);
  const voiceRef = useRef(voice);
  const sizeRef = useRef(size);
  const onEngineRef = useRef(onEngine);
  stateRef.current = state;
  voiceRef.current = voice;
  sizeRef.current = size;
  onEngineRef.current = onEngine;

  const [reduced, setReduced] = useState(false);
  const [failed, setFailed] = useState(false);
  /** The water has drawn. */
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
  const small = size < WATER.smallSize;

  useEffect(() => {
    if (!live) return;
    let cancelled = false;
    let made: ImageWater | null = null;
    import('@/lib/water/image/engine')
      .then(({ ImageWater }) => {
        const c = canvas.current;
        if (cancelled || !c) return;
        if (!ImageWater.supported()) { setFailed(true); return; }
        made = new ImageWater(c, {
          emblem: sizeRef.current < WATER.smallSize,
          film,
          onLost: () => setReady(false),
          onRestored: () => setReady(true),
        });
        engine.current = made;
        made.setLevelSource(() => voiceRef.current?.() ?? 0);
        made.setSpeaking(stateRef.current === 'speaking');
        made.setThinking(stateRef.current === 'thinking');
        if (film) made.setFilm(0, true);
        onEngineRef.current?.(made);
        // Ready once the water has drawn: its first frame runs in the next
        // animation frame, so two frames on it has. (A hidden tab draws
        // nothing and keeps the still.)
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
      onEngineRef.current?.(null);
      setReady(false);
    };
  }, [live, small, film]);

  useEffect(() => {
    engine.current?.setSpeaking(state === 'speaking');
    engine.current?.setThinking(state === 'thinking');
  }, [state, ready]);

  useEffect(() => {
    engine.current?.resize(size, size);
  }, [size]);

  const set = small ? STILLS.emblem : STILLS.lockup;
  const showLive = live && ready;
  // The Thinking still downloads only once something has needed it.
  const wantThinking = useRef(false);
  if (state === 'thinking' && !showLive) wantThinking.current = true;
  const stillThinking = state === 'thinking' && !showLive;
  return (
    <span className={`water-sphere${className ? ` ${className}` : ''}`} style={{ width: size, height: size }}
      role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
      {/* eslint-disable-next-line @next/next/no-img-element -- the renderer's own stills, shown at exact size */}
      <img src={set.listening} alt="" width={size} height={size} draggable={false} decoding="async"
        style={{ opacity: !showLive && !stillThinking ? 1 : 0 }} />
      {wantThinking.current && (
        // eslint-disable-next-line @next/next/no-img-element -- the renderer's own stills, shown at exact size
        <img src={set.thinking} alt="" width={size} height={size} draggable={false} decoding="async"
          style={{ opacity: stillThinking ? 1 : 0 }} />
      )}
      {live && <canvas ref={canvas} style={{ width: size, height: size, opacity: showLive ? 1 : 0 }} />}
    </span>
  );
}
