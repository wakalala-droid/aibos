// lib/water/image/timeline.ts
// Which two of the owner's sixteen keyframes the water is between, and how
// far from one to the next (lib/water/image/sequence.ts, built from the
// pictures by scripts/water_sequence.py).
//
//   film     the owner's 30 s timeline, second for second: keyframe i shows
//            exactly at its second (01 at 0 s ... 16 at 30 s), and between two
//            the first moves onto the next; after 30 s it runs 16 back to 01
//            over 3 s and starts again.
//   the app  Listening rests on keyframe 01. Thinking goes 01, 04, 05, 06 (a
//            second each, as the film does from 6 s) and loops 06 to 13, two
//            seconds each, as long as it thinks. When it stops, the water
//            finishes the step it is on, then goes to 14 (two seconds), 15 and
//            back to 01 (three each, as the film's 24, 27 and 30 s). Thinking
//            again on the way back turns it round (15 to 04, 14 to 06); a step
//            into or out of Thinking that is no longer wanted runs backwards.
//
// The timeline only moves onto a keyframe whose plate is on the GPU (ready);
// until then it waits where it is.

import { IMAGE } from './config';
import { SEQUENCE } from './sequence';

/** Into Thinking (forward while thinking), the Thinking loop, or back out to Listening (forward while not). */
type Kind = 'entry' | 'loop' | 'exit';
type Step = { a: number; b: number; dur: number; kind: Kind };

const KEYS = SEQUENCE.keyframes;
const FILM_END = KEYS[KEYS.length - 1].t;          // 30 s: keyframe 16
const FILM_LOOP = IMAGE.sequence.filmReturn;       // 16 back to 01
export const FILM_LENGTH = FILM_END + FILM_LOOP;

const S = IMAGE.sequence;
const LOOP_FIRST = 6;
const LOOP_LAST = 13;

/** The step to take from keyframe k, thinking or not (null: stay). */
function stepFrom(k: number, thinking: boolean): Step | null {
  if (thinking) {
    if (k === 1) return { a: 1, b: 4, dur: S.entry[0], kind: 'entry' };
    if (k === 4) return { a: 4, b: 5, dur: S.entry[1], kind: 'entry' };
    if (k === 5) return { a: 5, b: 6, dur: S.entry[2], kind: 'entry' };
    if (k >= LOOP_FIRST && k < LOOP_LAST) return { a: k, b: k + 1, dur: S.loop, kind: 'loop' };
    if (k === LOOP_LAST) return { a: LOOP_LAST, b: LOOP_FIRST, dur: S.loop, kind: 'loop' };
    if (k === 14) return { a: 14, b: 6, dur: S.rethink, kind: 'entry' };
    if (k === 15) return { a: 15, b: 4, dur: S.rethink, kind: 'entry' };
    return { a: k, b: 4, dur: S.rethink, kind: 'entry' };   // 02, 03, 16: film only
  }
  if (k === 1) return null;
  // back the way it came: the entry steps, run backwards
  if (k === 4) return { a: 1, b: 4, dur: S.entry[0], kind: 'entry' };
  if (k === 5) return { a: 4, b: 5, dur: S.entry[1], kind: 'entry' };
  if (k >= LOOP_FIRST && k <= LOOP_LAST) return { a: k, b: 14, dur: S.leave, kind: 'exit' };
  if (k === 14) return { a: 14, b: 15, dur: S.calm, kind: 'exit' };
  if (k === 15) return { a: 15, b: 1, dur: S.settle, kind: 'exit' };
  return { a: k, b: 1, dur: S.settle, kind: 'exit' };
}

export type Between = {
  /** The keyframes (ids 1..16) and how far from a to b (0..1). */
  a: number; b: number; s: number;
  /** Seconds since a showed and until b shows (each streams along its own lines over that time). */
  sinceA: number; untilB: number;
  /** Moving at all (false: one keyframe, still). */
  moving: boolean;
};

export class KeyTimeline {
  /** Whether a keyframe's plate is on the GPU. */
  ready: (id: number) => boolean = () => true;
  thinking = false;
  private step: Step | null = null;
  private at = 1;        // the keyframe it rests on when step is null
  private s = 0;
  private dir: 1 | -1 = 1;
  private film: number | null = null;

  /** Film mode: the 30 s timeline at t seconds (null: the app's states). */
  setFilm(t: number | null) {
    this.film = t === null ? null : ((t % FILM_LENGTH) + FILM_LENGTH) % FILM_LENGTH;
  }
  filmTime(): number | null { return this.film; }

  /** Back to keyframe 01 at rest. */
  reset() { this.step = null; this.at = 1; this.s = 0; this.dir = 1; }

  /** Advance the app's timeline by dt seconds (film mode is set from outside). */
  advance(dt: number) {
    if (this.film !== null) return;
    let left = dt;
    for (let guard = 0; guard < 8 && left >= 0; guard++) {
      if (!this.step) {
        const next = stepFrom(this.at, this.thinking);
        if (!next) return;
        const target = next.a === this.at ? next.b : next.a;
        if (!this.ready(target)) return;
        this.step = next;
        this.s = next.a === this.at ? 0 : 1;
      }
      const st = this.step;
      this.dir = this.wanted(st);
      const target = this.dir > 0 ? st.b : st.a;
      if (!this.ready(target)) return;
      const ds = left / st.dur;
      const s = this.s + this.dir * ds;
      if (s > 0 && s < 1) { this.s = s; return; }
      // arrived: carry the rest of dt into the next step
      const used = this.dir > 0 ? (1 - this.s) * st.dur : this.s * st.dur;
      left -= used;
      this.at = this.dir > 0 ? st.b : st.a;
      this.step = null;
      this.s = 0;
      if (left <= 1e-9) return;
    }
  }

  /** Which way a step runs: into Thinking while thinking, out while not; the loop always on. */
  private wanted(st: Step): 1 | -1 {
    if (st.kind === 'loop') return 1;
    if (st.kind === 'entry') return this.thinking ? 1 : -1;
    return this.thinking ? -1 : 1;
  }

  /** Where the water is now. */
  now(): Between {
    if (this.film !== null) {
      const t = this.film;
      if (t >= FILM_END) {
        const s = (t - FILM_END) / FILM_LOOP;
        return { a: KEYS[KEYS.length - 1].id, b: KEYS[0].id, s, sinceA: t - FILM_END, untilB: FILM_LENGTH - t, moving: true };
      }
      let i = 0;
      while (i < KEYS.length - 2 && t >= KEYS[i + 1].t) i++;
      const k0 = KEYS[i], k1 = KEYS[i + 1];
      const s = (t - k0.t) / (k1.t - k0.t);
      return { a: k0.id, b: k1.id, s, sinceA: t - k0.t, untilB: k1.t - t, moving: true };
    }
    if (!this.step) return { a: this.at, b: this.at, s: 0, sinceA: 0, untilB: 0, moving: false };
    const st = this.step;
    return { a: st.a, b: st.b, s: this.s, sinceA: this.s * st.dur, untilB: (1 - this.s) * st.dur, moving: true };
  }

  /** Still moving (or about to move) on its own. */
  busy(): boolean {
    if (this.film !== null) return false;
    if (this.step) return true;
    const next = stepFrom(this.at, this.thinking);
    if (!next) return false;
    return this.ready(next.a === this.at ? next.b : next.a);
  }
}

/** The pair's morph cell in the flows atlas and its sign (stored a to b: +1; b to a: -1), or null. */
export function morphCell(a: number, b: number): { cell: number; sign: number } | null {
  const m = SEQUENCE.flows.morph as Record<string, number>;
  if (m[`${a}-${b}`] !== undefined) return { cell: m[`${a}-${b}`], sign: 1 };
  if (m[`${b}-${a}`] !== undefined) return { cell: m[`${b}-${a}`], sign: -1 };
  return null;
}

/** The keyframes the app ever shows besides 01 (the film shows all sixteen). */
export const APP_KEYS = [4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15];
