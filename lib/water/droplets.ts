// lib/water/droplets.ts
// The seeded droplet pool and its choreography (brief section 8, supplement 5).
//
// Every bead has one fixed birth phase and one fixed airborne time (1.5-1.75 s)
// and repeats every 4 s; nothing is re-rolled between cycles. Its life:
//   rest      submerged, not drawn
//   gather    a mound rises on the moving water where it will leave (0.42 s)
//   flight    a neck pinches off, the bead lifts away (sin^2 separation), rides
//             the vortex with a floating pause mid-way, spirals up or down,
//             and comes back down onto the moving surface
//   merge     back on the surface at 86% of its flight it sinks in, and a small
//             ripple spreads, carried by the current; every trace of a birth
//             ends within 1.75 s, so the 8 s state matches 12, 16 and 20 s
// Births happen only while the emission gate is open. When the gate closes,
// births stop at once; airborne beads finish their flight (and in the live UI
// are hurried home: s = s0 + tau / D + k tau^2 keeps the speed continuous).
// Positions on the sphere are computed here; the GPU adds the water's actual
// height and normal at each anchor, so beads always sit on the real surface.

import { WATER, vortexAxis } from './config';
import type { GateInterval } from './timeline';

export type V3 = [number, number, number];

export function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function norm(v: V3): V3 {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
}
function cross(a: V3, b: V3): V3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

/** Rodrigues rotation of v about the unit axis k by angle a, written into out. */
export function rotate(out: number[], v: ArrayLike<number>, k: ArrayLike<number>, a: number) {
  const c = Math.cos(a), s = Math.sin(a);
  const kx = k[0], ky = k[1], kz = k[2];
  const vx = v[0], vy = v[1], vz = v[2];
  const dot = kx * vx + ky * vy + kz * vz;
  const cx = ky * vz - kz * vy, cy = kz * vx - kx * vz, cz = kx * vy - ky * vx;
  out[0] = vx * c + cx * s + kx * dot * (1 - c);
  out[1] = vy * c + cy * s + ky * dot * (1 - c);
  out[2] = vz * c + cz * s + kz * dot * (1 - c);
}

export type SizeClass = 0 | 1 | 2; // tiny, medium, larger

export type BeadSpec = {
  a0: V3;          // attachment site at the moment of birth
  tiltAxis: V3;    // perpendicular to the vortex axis and a0: tilting about it climbs or descends
  phase: number;   // birth phase in the 4 s cycle, 0..1
  dur: number;     // airborne seconds
  r: number;       // radius, R
  peak: number;    // peak separation from the surface, R
  pause: number;   // floating pause (speed along the current drops by this fraction mid-flight)
  tilt: number;    // spiral tilt, signed radians
  size: SizeClass;
};

export type WispSpec = {
  w0: V3;          // site in the water (it travels with the current)
  phase: number;   // when in the 4 s cycle it grows
  life: number;    // seconds from growing to fully retracted
  len: number;     // reach along the flow, R
  lift: number;    // how much it curls away from the surface
  r: number;       // base thickness, R
};

const inLogoFront = (d: V3) => d[2] > 0.5 && Math.abs(d[0]) < 0.52 && Math.abs(d[1]) < 0.58;

/** Release clusters: every side (left, right, top, underside, back, front), each tilted a little. */
function clusters(rand: () => number): { c: V3; w: number }[] {
  const base: { c: V3; w: number }[] = [
    { c: [-1, 0.15, 0.2], w: 1.15 }, { c: [1, -0.1, 0.15], w: 1.15 },
    { c: [0.1, 1, 0.15], w: 0.9 }, { c: [-0.15, -1, 0.2], w: 1.1 },
    { c: [0, 0.1, -1], w: 0.8 }, { c: [0.2, -0.2, 1], w: 0.45 },
    { c: [-0.7, -0.7, 0.1], w: 1.0 }, { c: [0.75, 0.6, -0.2], w: 0.9 },
    { c: [0.65, -0.7, 0.3], w: 0.95 }, { c: [-0.6, 0.75, -0.25], w: 0.8 },
    { c: [-0.55, -0.35, -0.75], w: 0.6 }, { c: [0.5, 0.25, -0.8], w: 0.6 },
  ];
  return base.map(({ c, w }) => ({
    c: norm([c[0] + (rand() - 0.5) * 0.35, c[1] + (rand() - 0.5) * 0.35, c[2] + (rand() - 0.5) * 0.35]),
    w,
  }));
}

function gauss(rand: () => number) {
  return Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(2 * Math.PI * rand());
}

/** A site near a cluster, keeping the front of the logo comparatively clear. */
function site(rand: () => number, cl: { c: V3; w: number }[]): V3 {
  const total = cl.reduce((s, c) => s + c.w, 0);
  for (let tries = 0; tries < 12; tries++) {
    let pick = rand() * total;
    let k = 0;
    while (k < cl.length - 1 && pick > cl[k].w) { pick -= cl[k].w; k++; }
    const c = cl[k].c;
    // a random tangent direction at the cluster centre, then a Gaussian spread
    const helper: V3 = Math.abs(c[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    const u = norm(cross(c, helper));
    const v = cross(c, u);
    const ang = rand() * Math.PI * 2;
    const t = norm([u[0] * Math.cos(ang) + v[0] * Math.sin(ang), u[1] * Math.cos(ang) + v[1] * Math.sin(ang), u[2] * Math.cos(ang) + v[2] * Math.sin(ang)]);
    const out = [0, 0, 0];
    rotate(out, c, norm(cross(c, t)), Math.abs(gauss(rand)) * 0.42);
    const d = norm(out as V3);
    if (inLogoFront(d) && rand() < 0.85) continue;
    return d;
  }
  return cl[0].c;
}

export function makeBeads(counts: readonly [number, number, number], seed: number): BeadSpec[] {
  const rand = mulberry32(seed);
  const cl = clusters(rand);
  const axis = vortexAxis();
  const total = counts[0] + counts[1] + counts[2];
  // Stratified phases, shuffled: an even stagger with natural irregularity.
  const order = Array.from({ length: total }, (_, i) => i);
  for (let i = total - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  const R = WATER.beads.radius;
  const lerp = (a: readonly number[], u: number) => a[0] + (a[1] - a[0]) * u;
  const out: BeadSpec[] = [];
  let n = 0;
  for (const size of [2, 1, 0] as SizeClass[]) {
    const count = counts[size];
    for (let i = 0; i < count; i++, n++) {
      const a0 = site(rand, cl);
      let tiltAxis = cross(axis, a0);
      if (Math.hypot(...tiltAxis) < 0.05) tiltAxis = cross([0, 0, 1], a0);
      tiltAxis = norm(tiltAxis);
      const range = size === 0 ? R.tiny : size === 1 ? R.medium : R.large;
      const r = lerp(range, size === 0 ? Math.pow(rand(), 1.4) : rand());
      const peak = lerp(WATER.beads.peak, size === 2 ? 0.35 + 0.65 * rand() : rand());
      out.push({
        a0,
        tiltAxis,
        phase: (order[n] + 0.85 * rand()) / total,
        dur: lerp(WATER.beads.airborne, rand()),
        r,
        peak,
        pause: lerp(WATER.beads.pause, rand()),
        tilt: (rand() < 0.5 ? -1 : 1) * lerp(WATER.beads.tilt, rand()),
        size,
      });
    }
  }
  return out;
}

export function makeWisps(count: number, seed: number): WispSpec[] {
  const rand = mulberry32(seed ^ 0x9e3779b9);
  const out: WispSpec[] = [];
  const golden = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < count; i++) {
    let d: V3 = [0, 0, 1];
    for (let tries = 0; tries < 8; tries++) {
      const y = 1 - ((i + rand()) / count) * 2;
      const rr = Math.sqrt(Math.max(0, 1 - y * y));
      const th = i * golden + rand() * 1.2 + tries;
      d = [Math.cos(th) * rr, y, Math.sin(th) * rr];
      if (!(inLogoFront(d) && rand() < 0.9)) break;
    }
    out.push({ w0: norm(d), phase: rand(), life: 0.8 + 0.6 * rand(), len: 0.05 + 0.06 * rand(), lift: 0.6 + 0.6 * rand(), r: 0.0028 + 0.0032 * rand() });
  }
  return out;
}

const ss = (a: number, b: number, x: number) => {
  const u = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return u * u * (3 - 2 * u);
};

/**
 * Flight progress at which a bead is back on the moving surface. It then
 * sinks in, and its merge ripple spreads, all within its airborne budget.
 */
const TOUCH = 0.86;
/**
 * The longest any bead's effects last after its birth (the supplement's
 * airborne maximum). Every trace of a birth ends by then, so at 8 s, when
 * the births suppressed before 6.25 s would all have ended, the state matches
 * the periodic schedule exactly (timeline repeat_contract).
 */
const BUDGET = 1.75;
/** How long a merge ripple lives after touch-down, for a bead of this airborne time. */
const rippleLife = (dur: number) => Math.max(0.2, BUDGET - TOUCH * dur);

/** Floats per sprite instance: anchor xyz, normal offset, radius, alpha, flow offset, flags. */
export const SPRITE_FLOATS = 8;

export type Frame = {
  sprites: number;   // instances written
  bumps: number;     // surface bumps written
  airborne: number;  // beads in flight: left the water, not yet landed (timeline airborne_target)
  detached: number;  // of those, clear of the surface (neck gone, not yet touching down)
  visible: number;   // beads drawn at all (gathering, flying, merging)
};

type Flight = { tb: number; s: number; landed: boolean; tLand: number };

export class Choreographer {
  readonly beads: BeadSpec[];
  readonly wisps: WispSpec[];
  readonly maxSprites: number;
  private neckSegments: number;
  private wispSegments: number;
  private axis = vortexAxis();
  private omega = (2 * Math.PI) / WATER.clocks.thinkingPeriod;
  private tmpA = [0, 0, 0];
  private tmpB = [0, 0, 0];
  private flight: Flight = { tb: 0, s: 0, landed: false, tLand: 0 };
  private bumpList: { x: number; y: number; z: number; amp: number; w: number; k: number; ph: number }[] = [];
  private bumpOrder: number[] = [];

  constructor(beads: BeadSpec[], wisps: WispSpec[], neckSegments: number, wispSegments: number) {
    this.beads = beads;
    this.wisps = wisps;
    this.neckSegments = neckSegments;
    this.wispSegments = wispSegments;
    const necked = beads.filter((b) => b.size > 0).length;
    this.maxSprites = beads.length + necked * neckSegments + wisps.length * (wispSegments + 1);
    for (let i = 0; i < 48; i++) this.bumpList.push({ x: 0, y: 0, z: 1, amp: 0, w: 1, k: 0, ph: 0 });
  }

  /** The gate interval that allows a birth at time tb, if any. */
  private gateFor(gate: GateInterval[], tb: number): GateInterval | null {
    for (const g of gate) if (tb >= g.open && tb < g.close) return g;
    return null;
  }

  /** Flight progress of the birth at tb, at time t (with the hurried return after a close). */
  private progress(b: BeadSpec, tb: number, t: number, g: GateInterval): Flight {
    const f = this.flight;
    f.tb = tb;
    const D = b.dur;
    const tx = g.close;
    if (tx > tb && tx < tb + D && t > tx) {
      const s0 = (tx - tb) / D;
      const T = g.ret;
      const k = Math.max(0, (1 - s0 - T / D) / (T * T));
      const tau = t - tx;
      const s = s0 + tau / D + k * tau * tau;
      if (s < 1) { f.s = s; f.landed = false; return f; }
      const land = k > 0 ? (-1 / D + Math.sqrt(1 / (D * D) + 4 * k * (1 - s0))) / (2 * k) : (1 - s0) * D;
      f.s = 1; f.landed = true; f.tLand = tx + land;
      return f;
    }
    const s = (t - tb) / D;
    if (s < 1) { f.s = s; f.landed = false; return f; }
    f.s = 1; f.landed = true; f.tLand = tb + D;
    return f;
  }

  /** The anchor direction of a bead at flight progress s, written into out. */
  anchor(out: number[], b: BeadSpec, s: number) {
    const p = b.pause;
    const angle = this.omega * b.dur * (s * (1 - p / 2) + (p * Math.sin(2 * Math.PI * s)) / (4 * Math.PI));
    const lift = b.tilt * s * s * (3 - 2 * s);
    rotate(this.tmpB, b.a0, b.tiltAxis, lift);
    rotate(out, this.tmpB, this.axis, angle);
  }

  /** A merge ripple of the given age (s since touch-down) at anchor A, written as bump n. */
  private ripple(n: number, A: number[], r: number, age: number, dur: number) {
    const life = rippleLife(dur);
    const amp = 0.9 * r * Math.exp(-age / 0.2) * ss(0, 0.05, age) * (1 - ss(0.6 * life, life, age));
    const K = (2 * Math.PI) / 0.05;
    return this.pushBump(n, A[0], A[1], A[2], amp, 0.04 + 0.22 * age, K, K * 0.22 * age);
  }

  private pushBump(n: number, x: number, y: number, z: number, amp: number, w: number, k: number, ph: number) {
    if (n >= this.bumpList.length) return n;
    const e = this.bumpList[n];
    e.x = x; e.y = y; e.z = z; e.amp = amp; e.w = w; e.k = k; e.ph = ph;
    return n + 1;
  }

  /**
   * Write every visible sprite at time t into `out` and the strongest surface
   * bumps into bump/bumpS (vec4 x 24 each). `crest` is the crest control 0..1,
   * `minPx` per size class the smallest drawn radius in device pixels.
   */
  fill(t: number, gate: GateInterval[], crest: number, pxPerR: number, minPx: readonly number[], scale: number,
    out: Float32Array, bump: Float32Array, bumpS: Float32Array, frame: Frame): Frame {
    const P = WATER.clocks.thinkingPeriod;
    const G = WATER.beads.gather;
    const A = this.tmpA;
    let n = 0;
    let nb = 0;
    let airborne = 0;
    let detached = 0;
    let visible = 0;
    const put = (x: number, y: number, z: number, off: number, r: number, alpha: number, offT: number, flags: number) => {
      const o = n * SPRITE_FLOATS;
      out[o] = x; out[o + 1] = y; out[o + 2] = z; out[o + 3] = off;
      out[o + 4] = r; out[o + 5] = alpha; out[o + 6] = offT; out[o + 7] = flags;
      n++;
    };
    const sizeOf = (b: BeadSpec) => Math.max(b.r * scale, minPx[b.size] / pxPerR);

    for (const b of this.beads) {
      const r = sizeOf(b);
      const k = Math.floor((t - WATER.clocks.thinkingOrigin) / P - b.phase);
      const tb = WATER.clocks.thinkingOrigin + P * (k + b.phase);
      const gNow = this.gateFor(gate, tb);
      if (gNow) {
        const f = this.progress(b, tb, t, gNow);
        if (!f.landed) {
          const s = f.s;
          this.anchor(A, b, s);
          // up and away, back onto the moving surface at TOUCH, then it sinks in
          const lift = -0.75 + 1.75 * ss(0, 0.14, s) * (1 - ss(0.72, TOUCH, s)) - 0.55 * ss(TOUCH, 1, s);
          const sep = s < TOUCH ? b.peak * Math.sin((Math.PI * s) / TOUCH) ** 2 : 0;
          const off = sep + r * lift;
          put(A[0], A[1], A[2], off, r, 1, 0, 0);
          visible++;
          airborne++;
          if (s > 0.15 && s < 0.8) detached++;
          // the merge ripple starts at touch-down
          if (b.size > 0 && s > TOUCH) nb = this.ripple(nb, A, r, (s - TOUCH) * b.dur, b.dur);
          // the neck: pinches thinner in the middle and breaks at s 0.15
          if (b.size > 0 && s < 0.155) {
            const w = 1 - ss(0.015, 0.15, s);
            const top = off - 0.55 * r;
            const base = -0.35 * r;
            for (let j = 0; j < this.neckSegments; j++) {
              const fj = (j + 0.5) / this.neckSegments;
              const rj = r * w * (0.62 * (1 - fj) + 0.3 * fj) * (1 - 0.35 * Math.sin(Math.PI * fj));
              if (rj > 0.0004) put(A[0], A[1], A[2], base + (top - base) * fj, rj, 1, 0, 0);
            }
          }
          // the mound it left relaxes as it lifts away
          if (b.size > 0 && s < 0.15) nb = this.pushBump(nb, A[0], A[1], A[2], 1.4 * r * (1 - ss(0, 0.15, s)), Math.max(0.035, 3.2 * r), 0, 0);
        } else if (b.size > 0) {
          // the ripple spreads on, carried by the current, and is gone within
          // the bead's 1.75 s budget (so the 8 s state matches 12, 16 and 20 s)
          const tm = t - f.tLand;
          const age = tm + (1 - TOUCH) * b.dur;
          if (age < rippleLife(b.dur)) {
            this.anchor(this.tmpB, b, 1);
            rotate(A, this.tmpB, this.axis, this.omega * tm);
            nb = this.ripple(nb, A, r, age, b.dur);
          }
        }
      }
      // gathering for the next birth
      const tn = tb + P;
      if (tn - t < G) {
        let g = 0;
        if (this.gateFor(gate, tn)) g = ss(-G, 0, t - tn);
        else {
          // the gate closed while this bead was gathering: it sinks back
          for (const gi of gate) {
            if (gi.close > tn - G && gi.close < tn && gi.close <= t && gi.open <= tn) {
              g = ss(-G, 0, gi.close - tn) * (1 - ss(gi.close, gi.close + 0.3, t));
            }
          }
        }
        if (g > 0.001) {
          rotate(A, b.a0, this.axis, this.omega * (t - tn));
          put(A[0], A[1], A[2], r * (-1.25 + 0.5 * g), r, 1, 0, 0);
          visible++;
          if (b.size > 0) nb = this.pushBump(nb, A[0], A[1], A[2], 1.4 * r * g, Math.max(0.035, 3.2 * r), 0, 0);
        }
      }
    }

    // Wisps: thin lips that grow from active crests along the flow and retract into the water.
    if (crest > 0.005) {
      const tt = t - WATER.clocks.thinkingOrigin;
      const S = this.wispSegments;
      for (const w of this.wisps) {
        const u = (((tt / P - w.phase) % 1) + 1) % 1 * P;
        if (u >= w.life) continue;
        const e = Math.sin((Math.PI * u) / w.life) ** 2 * crest;
        if (e < 0.01) continue;
        rotate(A, w.w0, this.axis, this.omega * tt);
        const rr = Math.max(w.r * scale, minPx[0] / pxPerR);
        for (let j = 0; j < S; j++) {
          const f = (j + 1) / S;
          const along = w.len * e * f;
          const up = w.len * e * w.lift * (0.18 * f + 0.5 * f * f);
          const sink = -1.1 * rr * (1 - e);
          const tip = j === S - 1;
          const rj = tip ? rr * 1.45 : rr * (1 - 0.5 * f);
          put(A[0], A[1], A[2], up + sink, rj * (0.55 + 0.45 * e), 1, along, 1);
        }
        // the root, sitting in the water
        put(A[0], A[1], A[2], -0.3 * rr, rr * 1.2 * (0.5 + 0.5 * e), 1, 0, 1);
      }
    }

    // The strongest bumps go to the body.
    const order = this.bumpOrder;
    order.length = nb;
    for (let i = 0; i < nb; i++) order[i] = i;
    order.sort((a, b) => Math.abs(this.bumpList[b].amp) - Math.abs(this.bumpList[a].amp));
    const count = Math.min(24, nb);
    for (let i = 0; i < count; i++) {
      const e = this.bumpList[order[i]];
      bump[i * 4] = e.x; bump[i * 4 + 1] = e.y; bump[i * 4 + 2] = e.z; bump[i * 4 + 3] = e.amp;
      bumpS[i * 4] = e.w; bumpS[i * 4 + 1] = e.k; bumpS[i * 4 + 2] = e.ph; bumpS[i * 4 + 3] = 0;
    }
    frame.sprites = n;
    frame.bumps = count;
    frame.airborne = airborne;
    frame.detached = detached;
    frame.visible = visible;
    return frame;
  }
}
