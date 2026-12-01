'use client';

// components/talk/AibosSphere.tsx
// The AI-BOS sphere: what the owner sees while they talk to AI-BOS. It is the
// water sphere (components/water): since 29 Nov 2026 the owner's own
// picture of the water with the exact AI-BOS logo inside it
// (lib/water/image), and lib/water's living water for Thinking. On the
// full-screen talk (TalkOverlay) it is the only thing on screen.
//
// It moves with the conversation, never on its own clock for show:
//   listening / idle     keyframe 01, still: AI-BOS only listens
//   speaking / briefing  the water moving with AI-BOS's voice: its rim wobbles,
//                        its front swells, waves run over it, water spills from it
//   thinking             Thinking water: streams, crests and beads leaving and coming home
// With reduced motion it is one still picture per state.

import { useCallback, useRef } from 'react';
import WaterSphere, { type SphereState } from '@/components/water/WaterSphere';

export type SpherePhase = 'idle' | 'listening' | 'speaking' | 'briefing' | 'thinking';

/**
 * The water's canvas outgrows the box: its body is 64.5% of the canvas, so at
 * 1.25 the water is 0.8 of the box (as the old glass was) and every bead
 * still lands inside the canvas.
 */
const SPREAD = 1.25;

/**
 * A voice's loudness when the real one cannot be measured (the browser's own
 * voice): about 4.6 syllables a second, each louder or softer, in phrases of
 * about 2.6 s with a short breath between.
 */
function rhythm(t: number): number {
  if (t % 3.2 > 2.6) return 0;
  const s = t * 4.6;
  const k = s - Math.floor(s);
  const a = 0.55 + 0.45 * Math.abs(Math.sin(Math.floor(s) * 12.9898 + 4.1));
  return a * (k < 0.12 ? k / 0.12 : Math.exp(-(k - 0.12) * 4.2));
}

export function spherePhaseState(phase: SpherePhase): SphereState {
  return phase === 'thinking' ? 'thinking' : phase === 'speaking' || phase === 'briefing' ? 'speaking' : 'listening';
}

export default function AibosSphere({ size = 280, phase = 'idle', voice, still = false, label }: {
  /** The sphere's height and width in px. */
  size?: number;
  phase?: SpherePhase;
  /** AI-BOS's voice, 0..1, while it speaks (the live talk measures it); without it the water follows a voice's rhythm. */
  voice?: () => number;
  /** One picture, no animation. */
  still?: boolean;
  label?: string;
}) {
  const voiceRef = useRef(voice);
  voiceRef.current = voice;
  const t0 = useRef(0);

  /** Read once per frame while AI-BOS speaks. */
  const level = useCallback(() => {
    if (voiceRef.current) return voiceRef.current();
    const now = performance.now();
    if (!t0.current) t0.current = now;
    return rhythm((now - t0.current) / 1000);
  }, []);

  return (
    <div className="aibos-sphere" style={{ width: size, height: size }} role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
      <WaterSphere className="aibos-sphere-water" size={Math.round(size * SPREAD)}
        state={spherePhaseState(phase)} voice={level} still={still} />
    </div>
  );
}
