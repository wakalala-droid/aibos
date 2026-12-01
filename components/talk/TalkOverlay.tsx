'use client';

// components/talk/TalkOverlay.tsx
// Talking to AI-BOS, full screen (owner, 17 Nov 2026). Since 29 Nov 2026 it is
// just the sphere (owner: "the full dialogue where it's just the sphere, the
// water sphere, and only the animation itself"): the water sphere alone in
// the middle of the brief's midnight navy, moving with the conversation, and
// End in the corner. Words show only when the owner has to do something
// (type when there is no microphone, tap the sphere to talk again); what
// AI-BOS says is still read out to a screen reader. Escape ends.
//
// Every talk uses it: the live talk (components/guide/GuideSphere.tsx) and the
// earlier Talk with the browser's own speech
// (components/ui/glowing-ai-chat-assistant.tsx), where tapping the sphere
// talks over AI-BOS or wakes it from a rest.

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useModalFocus } from '@/hooks/useModalFocus';
import AibosSphere, { type SpherePhase } from './AibosSphere';
import QuestionsLeft from '@/components/chat/QuestionsLeft';

export default function TalkOverlay({ phase, voice, live, hint, onEnd, onSphere, sphereLabel = 'Talk now', children }: {
  /** What the water shows: still while AI-BOS listens, moving with its voice while it speaks, Thinking while it works. */
  phase: SpherePhase;
  /** AI-BOS's voice, 0..1, while it speaks (the live talk measures it). */
  voice?: () => number;
  /** What AI-BOS is doing and saying, read to a screen reader and never shown. */
  live: string;
  /** One short line, only when the owner has to do something. */
  hint?: string | null;
  onEnd: () => void;
  /** Tapping the sphere (the earlier Talk: talk over AI-BOS, or wake it from a rest). */
  onSphere?: (() => void) | null;
  sphereLabel?: string;
  /** What the talk cannot do without: typing when there is no microphone. */
  children?: ReactNode;
}) {
  // 300 px as the talk screen always was (the speed in lib/water/README.md is
  // measured there); 220 px on a phone or a short window.
  const [size, setSize] = useState(300);
  // Focus stays in the overlay and goes back where it was when it closes.
  const panel = useRef<HTMLDivElement>(null);
  useModalFocus(panel);
  useEffect(() => {
    const fit = () => setSize(Math.min(window.innerWidth, window.innerHeight) < 560 ? 220 : 300);
    fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, []);
  // Escape ends the talk before anything under the overlay sees the key, so
  // the chat behind the earlier Talk stays open with the conversation in it.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      e.preventDefault();
      onEnd();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onEnd]);

  return (
    <div ref={panel} className="talk-overlay" data-theme="dark" data-guide-ui="" role="dialog" aria-modal="true" aria-label="Talking to AI-BOS">
      <button type="button" className="talk-end" onClick={onEnd} aria-label="End the talk" title="End (Esc)">
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <path d="M18 6L6 18M6 6l12 12" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
        </svg>
      </button>
      {/* The day's AI questions left, top left across from End (owner, 1 Dec 2026). */}
      <QuestionsLeft className="talk-q-left" size={36} />
      <div className="talk-overlay-body">
        {/* The sphere never moves in the tree, so its water is never started again
            when it can or cannot be tapped; the tap target lies over it. */}
        <div className="talk-sphere">
          <AibosSphere size={size} phase={phase} voice={voice} />
          {onSphere && <button type="button" className="talk-sphere-btn" onClick={onSphere} aria-label={sphereLabel} />}
        </div>
        {hint ? <p className="talk-hint">{hint}</p> : null}
        {children}
      </div>
      <p className="sr-only" role="status" aria-live="polite">{live}</p>
    </div>
  );
}
