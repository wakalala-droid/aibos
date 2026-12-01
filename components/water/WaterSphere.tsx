'use client';

// components/water/WaterSphere.tsx
// The AI-BOS water sphere as one element. Since 29 Nov 2026 the water is the
// owner's own picture (lib/water/image): Listening is the picture itself,
// still; Speaking moves that same picture with AI-BOS's voice (its keyframe 05
// gives the ridges, the spray and the beads). Thinking is lib/water's living
// water on its own canvas underneath: the picture hands over to it and takes
// the sphere back after.
//
//   - The still picture shows at once (server HTML, no wait) and stays until
//     the water has drawn its first frame, then fades out.
//   - The renderers' code loads only when a live sphere mounts, so pages that
//     show a still never download it.
//   - still: one picture per state, no WebGL at all (a resting button).
//   - Reduced motion: the same stills (Speaking shows the Listening picture).
//   - No WebGL2, a failed start or a lost context: the stills (brief 12, 13).
// size is the square canvas in CSS px. The water body is 64.5% of it and
// every bead stays inside it; below 120 px the emblem is shown alone.

import { useEffect, useRef, useState } from 'react';
import { WATER, type Quality } from '@/lib/water/config';
import type { WaterEngine } from '@/lib/water/engine';
import type { ImageWater } from '@/lib/water/image/engine';

/** What the sphere shows: the picture still, the picture speaking, or Thinking's water. */
export type SphereState = 'listening' | 'speaking' | 'thinking';

export type WaterSphereProps = {
  /** The square canvas, CSS px. */
  size: number;
  state: SphereState;
  /** AI-BOS's voice, 0..1, read once a frame while it speaks. */
  voice?: () => number;
  /** One still picture per state and no WebGL. */
  still?: boolean;
  /** Thinking's quality tier (lib/water). */
  quality?: Quality;
  /** Thinking's restrained rim glow (on by default; every page that shows the sphere is dark). */
  halo?: boolean;
  label?: string;
  className?: string;
};

const STILLS = {
  lockup: { listening: '/water/sphere-listening.webp', thinking: '/water/sphere-thinking.webp' },
  emblem: { listening: '/water/sphere-emblem-listening.webp', thinking: '/water/sphere-emblem-thinking.webp' },
} as const;

/** Tier bucket by size (as the engines pick it), so a resize across one starts fresh engines. */
function bucket(size: number) {
  return size < WATER.smallSize ? 0 : size < WATER.mediumSize ? 1 : 2;
}

function prefersReduced(): boolean {
  return typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}

export default function WaterSphere({ size, state, voice, still = false, quality = 'auto', halo = true, label, className }: WaterSphereProps) {
  const top = useRef<HTMLCanvasElement>(null);
  const under = useRef<HTMLCanvasElement>(null);
  const picture = useRef<ImageWater | null>(null);
  const thinking = useRef<WaterEngine | null>(null);
  const stateRef = useRef(state);
  const voiceRef = useRef(voice);
  const sizeRef = useRef(size);
  stateRef.current = state;
  voiceRef.current = voice;
  sizeRef.current = size;

  const [reduced, setReduced] = useState(false);
  const [failed, setFailed] = useState(false);
  /** The picture has drawn. */
  const [ready, setReady] = useState(false);
  /** Thinking's water can draw. */
  const [thinkReady, setThinkReady] = useState(false);
  /** The picture covers the whole sphere: Thinking's canvas rests (off the page, so it draws nothing). */
  const [covering, setCovering] = useState(true);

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
    let pic: ImageWater | null = null;
    let proc: WaterEngine | null = null;
    Promise.all([import('@/lib/water/image/engine'), import('@/lib/water/engine')])
      .then(([{ ImageWater }, { WaterEngine }]) => {
        const a = top.current;
        const u = under.current;
        if (cancelled || !a || !u) return;
        if (!ImageWater.supported()) { setFailed(true); return; }
        const s = sizeRef.current;
        pic = new ImageWater(a, {
          emblem: s < WATER.smallSize,
          onCover: (c) => { if (!cancelled) setCovering(c); },
          onLost: () => setReady(false),
          onRestored: () => setReady(true),
        });
        picture.current = pic;
        pic.setLevelSource(() => voiceRef.current?.() ?? 0);
        pic.setSpeaking(stateRef.current === 'speaking');
        // Thinking's water is made now, so it can take over the moment it is
        // asked; its canvas is off the page until then, so it draws nothing.
        proc = new WaterEngine(u, { quality, backdrop: 'none', halo, emblem: s < WATER.smallSize, state: 'listening' });
        proc.resize(s, s);
        thinking.current = proc;
        void proc.load().then(() => { if (!cancelled) setThinkReady(true); }).catch(() => { /* Thinking keeps its still */ });
        // Ready once the picture has drawn: its first frame runs in the next
        // animation frame, so two frames on it has. (A hidden tab draws
        // nothing and keeps the still.)
        return pic.load().then(() => new Promise<void>((done) => {
          requestAnimationFrame(() => requestAnimationFrame(() => done()));
        })).then(() => { if (!cancelled) setReady(true); });
      })
      .catch((err) => {
        console.warn('water sphere: showing the still picture', err);
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
      pic?.destroy();
      proc?.destroy();
      if (picture.current === pic) picture.current = null;
      if (thinking.current === proc) thinking.current = null;
      setReady(false);
      setThinkReady(false);
      setCovering(true);
    };
  }, [live, b, quality, halo]);

  useEffect(() => {
    const thinkingNow = state === 'thinking';
    picture.current?.setSpeaking(state === 'speaking');
    thinking.current?.setState(thinkingNow ? 'thinking' : 'listening');
    // The picture hands over only once Thinking's water can draw (it is made
    // with the sphere, so that is nearly always at once).
    picture.current?.setThinking(thinkingNow && thinkReady);
  }, [state, ready, thinkReady]);

  useEffect(() => {
    picture.current?.resize(size, size);
    thinking.current?.resize(size, size);
  }, [size]);

  const set = size < WATER.smallSize ? STILLS.emblem : STILLS.lockup;
  const showLive = live && ready;
  const thinkingShown = state === 'thinking' && thinkReady;
  // The Thinking still downloads only once something has needed it.
  const wantThinking = useRef(false);
  if (state === 'thinking' && !showLive) wantThinking.current = true;
  const stillThinking = state === 'thinking' && (!showLive || !thinkReady);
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
      {live && <canvas ref={under} style={{ width: size, height: size, display: showLive && (thinkingShown || !covering) ? 'block' : 'none' }} />}
      {live && <canvas ref={top} style={{ width: size, height: size, opacity: showLive ? 1 : 0 }} />}
    </span>
  );
}
