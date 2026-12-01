'use client';

// lib/questionsLeft.ts
// The day's AI questions left, shared by every ring on the page (the chat's
// composer and the talk screen), so they show one number and ask the API once.
// Read on mount, when the window comes back into focus, every minute while a
// ring is showing, and straight after each question the chat answers.

import { useEffect, useSyncExternalStore } from 'react';
import { getQuestionsLeft, type QuestionsLeft } from '@/lib/api';

let state: QuestionsLeft | null = null;
let readAt = 0;
let inflight: Promise<void> | null = null;
const subscribers = new Set<() => void>();

export function refreshQuestionsLeft(force = false): Promise<void> {
  if (inflight) return inflight;
  if (!force && Date.now() - readAt < 20_000) return Promise.resolve();
  inflight = getQuestionsLeft()
    .then((q) => {
      state = q;
      readAt = Date.now();
      subscribers.forEach((f) => f());
    })
    .catch(() => { /* the last count stays */ })
    .finally(() => { inflight = null; });
  return inflight;
}

/** A question was just answered (lib/aiAssistant): read the count again. */
export function questionAsked() {
  void refreshQuestionsLeft(true);
}

function subscribe(f: () => void) {
  subscribers.add(f);
  return () => { subscribers.delete(f); };
}

export function useQuestionsLeft(): QuestionsLeft | null {
  const q = useSyncExternalStore(subscribe, () => state, () => null);
  useEffect(() => {
    void refreshQuestionsLeft();
    const again = () => { if (document.visibilityState !== 'hidden') void refreshQuestionsLeft(); };
    window.addEventListener('focus', again);
    const timer = window.setInterval(again, 60_000);
    return () => {
      window.removeEventListener('focus', again);
      window.clearInterval(timer);
    };
  }, []);
  return q;
}
