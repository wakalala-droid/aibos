// lib/water/timeline.ts
// What drives the water over time: six 0..1 surface controls and the
// emission gate (when beads may leave the water).
//
//   DemoTimeline  the 30-second Listening -> Thinking -> Listening sequence,
//                 read from the handoff's own timeline_30s.json: monotone
//                 cubic curves through its keyframes (no overshoot), exact
//                 schedule events for the gate (6.25 s open, 24 s closed).
//   LiveTimeline  real application states: ramps from the current values
//                 whenever the host changes state (brief section 9).
// Both are pure functions of time and their event log, so any moment can be
// replayed from t = 0 (seeking and frame export).

import timeline from './timeline_30s.json';
import { WATER, type OrbState } from './config';

export type ControlKey = 'surface' | 'broad' | 'medium' | 'fine' | 'crest' | 'flow';
export type Controls = Record<ControlKey, number>;
export const CONTROL_KEYS: readonly ControlKey[] = ['surface', 'broad', 'medium', 'fine', 'crest', 'flow'];

const JSON_KEYS: Record<ControlKey, keyof (typeof timeline.keyframes)[number]['controls']> = {
  surface: 'surface_activity',
  broad: 'broad_wave_mix',
  medium: 'medium_fold_mix',
  fine: 'fine_ridge_mix',
  crest: 'crest_mix',
  flow: 'flow_speed_mix',
};

/** A span of time in which beads may leave the water; `ret` is how long airborne beads get to come home after it closes. */
export type GateInterval = { open: number; close: number; ret: number };

export function zeroControls(): Controls {
  return { surface: 0, broad: 0, medium: 0, fine: 0, crest: 0, flow: 0 };
}

/** Fritsch-Carlson monotone cubic: smooth, passes every knot, never overshoots. */
export class Monotone {
  private xs: number[];
  private ys: number[];
  private ms: number[];
  constructor(xs: number[], ys: number[]) {
    this.xs = xs;
    this.ys = ys;
    const n = xs.length;
    const d: number[] = [];
    for (let i = 0; i < n - 1; i++) d.push((ys[i + 1] - ys[i]) / (xs[i + 1] - xs[i]));
    const m: number[] = new Array(n).fill(0);
    for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2;
    m[0] = 0;
    m[n - 1] = 0;
    for (let i = 0; i < n - 1; i++) {
      if (d[i] === 0) { m[i] = 0; m[i + 1] = 0; continue; }
      const a = m[i] / d[i];
      const b = m[i + 1] / d[i];
      const s = a * a + b * b;
      if (s > 9) {
        const k = 3 / Math.sqrt(s);
        m[i] = k * a * d[i];
        m[i + 1] = k * b * d[i];
      }
    }
    this.ms = m;
  }
  at(x: number): number {
    const { xs, ys, ms } = this;
    const n = xs.length;
    if (x <= xs[0]) return ys[0];
    if (x >= xs[n - 1]) return ys[n - 1];
    let i = 0;
    while (i < n - 2 && x > xs[i + 1]) i++;
    const h = xs[i + 1] - xs[i];
    const t = (x - xs[i]) / h;
    const t2 = t * t;
    const t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * ys[i] + (t3 - 2 * t2 + t) * h * ms[i] + (-2 * t3 + 3 * t2) * ys[i + 1] + (t3 - t2) * h * ms[i + 1];
  }
}

/**
 * Extra knots inside the 24-27 s settle (the JSON gives 1 at 24 s and 0 at 27 s).
 * Each control gets its own monotone shape so crests collapse first, then the
 * fine ridges, then the folds, then the broad flow (supplement section 6).
 */
const SETTLE: Record<ControlKey, [number, number][]> = {
  crest: [[24.45, 0.62], [25.05, 0.2], [25.65, 0.03], [26.15, 0]],
  fine: [[24.6, 0.86], [25.3, 0.46], [26.0, 0.12], [26.6, 0.01]],
  medium: [[24.8, 0.87], [25.6, 0.5], [26.3, 0.15], [26.8, 0.02]],
  surface: [[24.9, 0.88], [25.8, 0.5], [26.5, 0.15]],
  broad: [[25.0, 0.9], [25.9, 0.55], [26.5, 0.2]],
  flow: [[25.0, 0.9], [25.9, 0.55], [26.5, 0.2]],
};

export class DemoTimeline {
  readonly duration = WATER.demo.duration;
  readonly gate: GateInterval[] = [{ open: WATER.demo.gateOpen, close: WATER.demo.gateClose, ret: 3 }];
  private curves: Record<ControlKey, Monotone>;
  constructor() {
    const curves = {} as Record<ControlKey, Monotone>;
    for (const key of CONTROL_KEYS) {
      const pts: [number, number][] = timeline.keyframes.map((k) => [k.time_seconds, k.controls[JSON_KEYS[key]] as number]);
      for (const p of SETTLE[key]) pts.push(p);
      pts.sort((a, b) => a[0] - b[0]);
      curves[key] = new Monotone(pts.map((p) => p[0]), pts.map((p) => p[1]));
    }
    this.curves = curves;
  }
  controls(t: number, out: Controls): Controls {
    for (const key of CONTROL_KEYS) out[key] = Math.min(1, Math.max(0, this.curves[key].at(t)));
    return out;
  }
  /** The state a viewer should be told about at time t. */
  stateAt(t: number): OrbState {
    return t >= 5 && t < 24 ? 'thinking' : 'listening';
  }
  /** The reference keyframe nearest t (1-based index into the 16 images). */
  static keyframeAt(t: number): number {
    let best = 0;
    for (let i = 0; i < timeline.keyframes.length; i++) {
      if (Math.abs(timeline.keyframes[i].time_seconds - t) < Math.abs(timeline.keyframes[best].time_seconds - t)) best = i;
    }
    return best + 1;
  }
  static readonly keyframes = timeline.keyframes.map((k) => ({ index: k.index, time: k.time_seconds, image: k.image.replace('keyframes/', ''), state: k.state }));
}

const ss = (a: number, b: number, x: number) => {
  if (b <= a) return x >= b ? 1 : 0;
  const u = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return u * u * (3 - 2 * u);
};

/** Thinking targets for a state (reduced motion uses a gentler, still picture). */
function targets(state: OrbState, reduced: boolean): Controls {
  if (state === 'listening') return zeroControls();
  if (reduced) return { ...WATER.reduced.thinking };
  return { surface: 1, broad: 1, medium: 1, fine: 1, crest: 1, flow: 1 };
}

export class LiveTimeline {
  state: OrbState;
  readonly gate: GateInterval[] = [];
  private from: Controls;
  private to: Controls;
  private t0 = 0;
  private windows: Record<ControlKey, readonly [number, number]>;
  private reduced: boolean;

  constructor(state: OrbState, reduced: boolean, t = 0) {
    this.state = state;
    this.reduced = reduced;
    this.to = targets(state, reduced);
    this.from = { ...this.to };
    this.windows = WATER.live.enter;
    this.t0 = t;
    // Starting in Thinking (a page opened mid-thought): the water is already
    // thinking, and beads leave from their next attachment phase, never midway.
    if (state === 'thinking' && !reduced) this.gate.push({ open: t, close: Infinity, ret: WATER.live.returnBy });
  }

  controls(t: number, out: Controls): Controls {
    for (const key of CONTROL_KEYS) {
      const [a, b] = this.windows[key];
      const u = ss(this.t0 + a, this.t0 + b, t);
      out[key] = this.from[key] + (this.to[key] - this.from[key]) * u;
    }
    return out;
  }

  /**
   * Intervals closed long ago can no longer move a bead (its flight, the
   * hurried return and the ripple all end within 8 s of a close), so a page
   * that changes state all day keeps a short list.
   */
  private prune(t: number) {
    while (this.gate.length && this.gate[0].close + 8 < t) this.gate.shift();
  }

  /** The host changed state at time t: retarget from wherever the water is now. */
  request(state: OrbState, t: number) {
    if (state === this.state) return;
    this.prune(t);
    const now = this.controls(t, zeroControls());
    this.state = state;
    this.from = now;
    this.to = targets(state, this.reduced);
    this.t0 = t;
    if (this.reduced) {
      const w = [0, WATER.reduced.change] as const;
      this.windows = { surface: w, broad: w, medium: w, fine: w, crest: w, flow: w };
    } else {
      this.windows = state === 'thinking' ? WATER.live.enter : WATER.live.exit;
    }
    if (this.reduced) return;
    const last = this.gate[this.gate.length - 1];
    if (state === 'thinking') {
      if (!last || last.close <= t) this.gate.push({ open: t + WATER.live.gateDelay, close: Infinity, ret: WATER.live.returnBy });
    } else if (last && last.close === Infinity) {
      // Stop new detachments now. A gate that had not opened yet never opens.
      if (last.open >= t) this.gate.pop();
      else last.close = t;
    }
  }

  setReduced(reduced: boolean, t: number) {
    if (reduced === this.reduced) return;
    this.reduced = reduced;
    this.prune(t);
    const now = this.controls(t, zeroControls());
    this.from = now;
    this.to = targets(this.state, reduced);
    this.t0 = t;
    const w = [0, WATER.reduced.change] as const;
    this.windows = { surface: w, broad: w, medium: w, fine: w, crest: w, flow: w };
    const last = this.gate[this.gate.length - 1];
    if (reduced && last && last.close === Infinity) {
      if (last.open >= t) this.gate.pop();
      else last.close = t;
    } else if (!reduced && this.state === 'thinking' && (!last || last.close <= t)) {
      this.gate.push({ open: t + WATER.live.gateDelay, close: Infinity, ret: WATER.live.returnBy });
    }
  }
}
