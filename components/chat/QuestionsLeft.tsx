'use client';

// components/chat/QuestionsLeft.tsx
// How many questions AI-BOS's AI can still answer today, as a small ring with
// the number in it. The owner, 1 Dec 2026: "a circle ... that shows the number
// of questions left we can ask in a day ... across all the users."
//
// It sits in the chat's composer and floats top left on the full-screen talk
// (End is top right). The ring empties as the day's shared allowance is
// spent (aibos-api ai_questions.py, back at midnight Pacific). An account
// without the paid chat sees its own free questions when those run out
// first. Tapping it (or pointing at it) gives the sentence. It only reads
// counts: it never asks the AI.

import { useEffect, useRef, useState } from 'react';
import { useQuestionsLeft } from '@/lib/questionsLeft';

function backAt(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? 'tomorrow' : `at ${d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
}

export default function QuestionsLeft({ size = 32, className }: {
  /** The ring's width; the tap target around it is always 44px. */
  size?: number;
  className?: string;
}) {
  const q = useQuestionsLeft();
  const [open, setOpen] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  if (!q || q.left === null) return null;

  const own = q.own_left;
  const mine = own !== null && own <= q.left;          // a free account's own questions run out first
  const left = mine ? (own as number) : q.left;
  const of = Math.max(1, mine ? (q.own_per_day || 3) : q.per_day);
  const share = Math.max(0, Math.min(1, left / of));
  const tone = left === 0 ? ' is-out' : share <= 0.25 ? ' is-low' : '';
  const when = backAt(q.resets_at);
  const sentence = left === 0
    ? (mine ? `That's all your free AI questions for today. They come back tomorrow.`
            : `No AI questions are left today for anyone on AI-BOS. They come back ${when}.`)
    : mine
      ? `You have ${left} of your ${of} free AI questions left today.`
      : `${left} AI question${left === 1 ? '' : 's'} left today for everyone on AI-BOS. They come back ${when}.`;
  const r = (size - 4) / 2;
  const c = 2 * Math.PI * r;

  return (
    <span className={`q-left${tone}${open ? ' is-open' : ''}${className ? ` ${className}` : ''}`}>
      <button type="button" className="q-left-btn" aria-label={sentence}
        onClick={() => {
          setOpen((o) => !o);
          window.clearTimeout(timer.current);
          timer.current = window.setTimeout(() => setOpen(false), 6000);
        }}>
        <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
          <circle cx={size / 2} cy={size / 2} r={r} className="q-left-track" />
          <circle cx={size / 2} cy={size / 2} r={r} className="q-left-fill"
            strokeDasharray={c} strokeDashoffset={c * (1 - share)} transform={`rotate(-90 ${size / 2} ${size / 2})`} />
        </svg>
        <span className="q-left-num" aria-hidden="true">{left > 99 ? '99+' : left}</span>
      </button>
      <span className="q-left-tip" aria-hidden="true">{sentence}</span>
    </span>
  );
}
