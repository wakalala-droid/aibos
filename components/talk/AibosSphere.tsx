'use client';

// components/talk/AibosSphere.tsx
// The AI-BOS sphere: what the owner sees while they talk to AI-BOS. Since
// 29 Nov 2026 it is the living water sphere (components/water, lib/water,
// built to docs/water-sphere/handoff): real water with the exact AI-BOS logo
// inside it. On the full-screen talk (TalkOverlay) it is the only thing on
// screen.
//
// It moves with the conversation, never on its own clock for show:
//   speaking / briefing  calm Listening water that swells with the voice
//   listening            calm Listening water that stirs each time a word is heard
//   thinking             Thinking water: streams, crests and beads leaving and coming home
//   idle                 calm Listening water (a resting button shows a still picture)
// With reduced motion it is one still picture per state.

import { useCallback, useEffect, useRef } from 'react';
import WaterSphere from '@/components/water/WaterSphere';

export type SpherePhase = 'idle' | 'listening' | 'speaking' | 'briefing' | 'thinking';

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

export default function AibosSphere({ size = 280, phase = 'idle', pulse = 0, still = false, label }: {
  /** The sphere's height and width in px. */
  size?: number;
  phase?: SpherePhase;
  /** Change it (a word heard) and the water stirs. */
  pulse?: number | string;
  /** One picture, no animation. */
  still?: boolean;
  label?: string;
}) {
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

  return (
    <div className="aibos-sphere" style={{ width: size, height: size }} role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
      <WaterSphere className="aibos-sphere-water" size={Math.round(size * SPREAD)}
        state={phase === 'thinking' ? 'thinking' : 'listening'} input={input} still={still} />
    </div>
  );
}
