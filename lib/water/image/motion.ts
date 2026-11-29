// lib/water/image/motion.ts
// What the voice does to the water, stepped at a fixed rate so the same
// voice always moves the water the same way (stills, video and tests too).
//
//   the voice      two followers (syllables and phrases) and syllable starts
//   breathing      the ball swells with the phrase and each syllable
//   wobble         the ball's shape modes (2, 3, 4 lobes) as damped springs
//                  each syllable kicks: water's own jelly-like answer
//   lens           the front swells toward the viewer and settles (a spring)
//   rings          each syllable sends ripples from the front to the edge
//   spill          drops gather on the rim (it bulges), leave and fall
//                  (the rim springs back); drips form at the bottom; strong
//                  syllables spray
//   bursts         where water leaves, keyframe 05's own spray is thrown
//                  out from the rim (the shader draws it from the picture)
// Nothing here moves while AI-BOS only listens: the picture stays still.

import { IMAGE } from './config';

/** A small seeded generator (mulberry32), so every run spills the same drops. */
function generator(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const TAU = Math.PI * 2;
const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const ease = (x: number) => { const t = clamp01(x); return t * t * (3 - 2 * t); };
const follow = (y: number, x: number, [attack, release]: readonly [number, number], dt: number) =>
  y + (x - y) * (1 - Math.exp(-dt / (x > y ? attack : release)));

/** A bulge on the rim: a damped spring toward its target height (R). */
export interface Bump { th: number; amp: number; vel: number; target: number; width: number }

export interface Drop {
  x: number; y: number; vx: number; vy: number; r: number;
  age: number; life: number;
  /** Where it left the rim (rad) and the bulge it left from. */
  th: number; bump: Bump | null;
  kind: 0 | 1 | 2;              // drop, drip, spray
  seed: number;
}

interface Gather {
  start: number; dur: number; peak: number; bump: Bump;
  kind: 0 | 1; r: number; speed: number; tangential: number; life: number;
}

interface Mode { x: number; v: number; phi: number }
interface Ring { age: number; amp: number }
/** Spray thrown from the rim: where (rad), how long ago (s), how strong (0..1) and how wide (rad). */
export interface Burst { th: number; age: number; s: number; width: number }

export class Motion {
  /** Clock (s). */
  t = 0;
  /** 0..1: how much the water is speaking (eases in and out). */
  amount = 0;
  /** Voice followers 0..1. */
  fast = 0;
  slow = 0;
  speaking = false;
  /** The voice level 0..1, set by the host each frame. */
  level = 0;

  modes: Mode[] = [];
  /** The front's swell (R, a spring each syllable kicks). */
  lens = { x: 0, v: 0 };
  rings: Ring[] = [];
  bumps: Bump[] = [];
  drops: Drop[] = [];
  bursts: Burst[] = [];
  private gathers: Gather[] = [];
  private armed = true;
  private peak = 0;
  private lastOnset = -1e9;
  private nextDrip = 0;
  private rand: () => number = Math.random;
  /** Syllables heard since the start (for tests). */
  syllables = 0;

  constructor() { this.reset(); }

  reset() {
    this.t = 0; this.amount = 0; this.fast = 0; this.slow = 0; this.level = 0; this.speaking = false;
    this.rand = generator(IMAGE.spill.seed);
    this.modes = IMAGE.speak.modes.map((m, i) => ({ x: 0, v: 0, phi: 0.7 + i * 1.9 }));
    this.lens = { x: 0, v: 0 };
    this.rings = []; this.bumps = []; this.drops = []; this.gathers = []; this.bursts = [];
    this.armed = true; this.peak = 0; this.lastOnset = -1e9; this.nextDrip = 0; this.syllables = 0;
  }

  private between([a, b]: readonly [number, number]) { return a + (b - a) * this.rand(); }

  /** The ball's outline at angle th, as the shader draws it: 1 + this is the radius there (R). */
  shape(th: number, withBumps = true): number {
    let e = this.breath();
    IMAGE.speak.modes.forEach((c, i) => { e += this.modes[i].x * Math.cos(c.lobes * th - this.modes[i].phi); });
    if (withBumps) e += this.bumpAt(th);
    return e;
  }

  bumpAt(th: number): number {
    let s = 0;
    for (const b of this.bumps) {
      const d = Math.atan2(Math.sin(th - b.th), Math.cos(th - b.th));
      s += b.amp * Math.exp(-(d * d) / (b.width * b.width));
    }
    return s;
  }

  breath(): number {
    const B = IMAGE.speak.breath;
    return B.slow * this.slow + B.fast * this.fast;
  }

  /** How far the front swells (R at its strongest, half way out). */
  swell(): number {
    return this.lens.x + IMAGE.speak.lens.slow * this.slow;
  }

  /** Is anything still moving? (When not, the picture is drawn exactly still.) */
  active(): boolean {
    if (this.speaking || this.amount > 1e-3 || this.fast > 1e-3 || this.slow > 1e-3) return true;
    if (this.rings.length || this.bumps.length || this.drops.length || this.gathers.length || this.bursts.length) return true;
    if (Math.abs(this.lens.x) > 2e-5 || Math.abs(this.lens.v) > 2e-4) return true;
    return this.modes.some((m) => Math.abs(m.x) > 2e-5 || Math.abs(m.v) > 2e-4);
  }

  /** Back to the still picture exactly (once nothing moves). */
  settle() {
    this.amount = 0; this.fast = 0; this.slow = 0;
    for (const m of this.modes) { m.x = 0; m.v = 0; }
    this.lens.x = 0; this.lens.v = 0;
    this.rings = []; this.bumps = []; this.drops = []; this.gathers = []; this.bursts = [];
  }

  /** Advance by dt seconds (fixed steps inside). */
  advance(dt: number) {
    const h = IMAGE.step;
    let left = dt;
    while (left > 1e-9) {
      const s = Math.min(h, left);
      this.step(s);
      left -= s;
    }
  }

  private step(dt: number) {
    const S = IMAGE.speak;
    const D = IMAGE.spill;
    this.t += dt;
    const target = this.speaking ? 1 : 0;
    this.amount += (target - this.amount) * (1 - Math.exp(-dt / (target > this.amount ? S.on : S.off)));
    const lvl = this.speaking ? clamp01(this.level) : 0;
    this.fast = follow(this.fast, lvl, S.fast, dt);
    this.slow = follow(this.slow, lvl, S.slow, dt);

    // syllables: the fast follower jumps above the slow one; the next can
    // start once this one has fallen back from its peak (speech runs its
    // syllables together, so the voice rarely drops to the phrase level)
    const rise = this.fast - 0.85 * this.slow;
    if (this.speaking && this.armed && rise > S.onset && this.t - this.lastOnset > S.gap) {
      this.armed = false;
      this.peak = this.fast;
      this.lastOnset = this.t;
      this.onset(clamp01(this.fast));
    }
    if (!this.armed) {
      this.peak = Math.max(this.peak, this.fast);
      if (rise < S.rearm || this.fast < S.fall * this.peak) this.armed = true;
    }

    // the ball's shape modes: damped springs
    S.modes.forEach((c, i) => {
      const m = this.modes[i];
      const w = TAU * c.hz;
      m.v += (-2 * c.damping * w * m.v - w * w * m.x) * dt;
      m.x += m.v * dt;
      m.phi += c.drift * dt;
    });
    const L = S.lens;
    const wl = TAU * L.hz;
    this.lens.v += (-2 * L.damping * wl * this.lens.v - wl * wl * this.lens.x) * dt;
    this.lens.x += this.lens.v * dt;

    for (const r of this.rings) r.age += dt;
    this.rings = this.rings.filter((r) => r.age < S.rings.life);
    for (const b of this.bursts) b.age += dt;
    this.bursts = this.bursts.filter((b) => b.age < IMAGE.burst.life);

    // drops gathering on the rim: the bulge rises, then the drop leaves
    for (const g of this.gathers) {
      const p = (this.t - g.start) / g.dur;
      g.bump.target = g.peak * ease(p);
      if (p >= 1) this.detach(g);
    }
    this.gathers = this.gathers.filter((g) => this.t - g.start < g.dur);

    // every bulge is a spring toward its target (back to 0 once its drop has left: it overshoots, as water does)
    const wb = TAU * D.bulgeHz;
    for (const b of this.bumps) {
      b.vel += (-2 * D.bulgeDamping * wb * b.vel - wb * wb * (b.amp - b.target)) * dt;
      b.amp += b.vel * dt;
    }
    const gathering = new Set(this.gathers.map((g) => g.bump));
    this.bumps = this.bumps.filter((b) => gathering.has(b) || b.target > 0 || Math.abs(b.amp) > 1e-4 || Math.abs(b.vel) > 2e-3);

    // drops in the air
    const drag = Math.exp(-D.drag * dt);
    for (const d of this.drops) {
      d.age += dt;
      d.vy -= D.gravity * dt;
      d.vx *= drag; d.vy *= drag;
      d.x += d.vx * dt; d.y += d.vy * dt;
      if (d.bump && !this.bumps.includes(d.bump)) d.bump = null;
    }
    this.drops = this.drops.filter((d) => d.age < d.life && Math.hypot(d.x, d.y) < 1.62);

    // drips at the bottom while it talks
    if (this.speaking && this.amount > 0.5 && this.slow > 0.15) {
      if (!this.nextDrip) this.nextDrip = this.t + this.between(D.drip.every) * 0.6;
      else if (this.t >= this.nextDrip) { this.gather(1, 1); this.nextDrip = this.t + this.between(D.drip.every); }
    } else {
      this.nextDrip = 0;
    }
  }

  private onset(s: number) {
    const S = IMAGE.speak;
    const D = IMAGE.spill;
    this.syllables += 1;
    if (this.amount < 0.3) return;
    this.rings.push({ age: 0, amp: s });
    if (this.rings.length > S.rings.max) this.rings.shift();
    S.modes.forEach((c, i) => {
      const sign = this.rand() < 0.5 ? -1 : 1;
      this.modes[i].v += sign * c.kick * s * (0.6 + 0.4 * this.rand());
    });
    this.lens.v += S.lens.kick * s * (0.6 + 0.4 * this.rand());
    const chance = clamp01((s - D.from) / (1 - D.from)) * D.chance;
    if (this.rand() < chance) this.gather(0, s);
    else if (s > D.from && this.rand() < IMAGE.burst.alone) this.burst(this.rand() * TAU - Math.PI, 0.7 * s);
    if (s > D.spray.from && this.rand() < 0.6) this.spray(s);
  }

  private room() { return this.drops.length + this.gathers.length < IMAGE.spill.max && this.bumps.length < 8; }

  /** A drop (kind 0) or a drip (kind 1) starts gathering on the rim. */
  private gather(kind: 0 | 1, s: number) {
    if (!this.room()) return;
    const D = IMAGE.spill;
    const c = kind === 1 ? D.drip : D.drop;
    const th = kind === 1
      ? -Math.PI / 2 + (this.rand() - 0.5) * 0.5
      : this.rand() < D.low ? -Math.PI / 2 + (this.rand() - 0.5) * 2.2 : this.rand() * TAU - Math.PI;
    const bump: Bump = { th, amp: 0, vel: 0, target: 0, width: this.between(D.bulgeWidth) };
    this.bumps.push(bump);
    this.gathers.push({
      start: this.t, dur: this.between(c.gather), peak: this.between(c.bulge), bump, kind,
      r: this.between(c.radius),
      speed: kind === 1 ? D.drip.speed : this.between(D.drop.speed) * (0.6 + 0.4 * s),
      tangential: kind === 1 ? 0 : (this.rand() - 0.5) * 0.24,
      life: this.between(c.life),
    });
  }

  /** Spray from keyframe 05 is thrown out at th. */
  private burst(th: number, s: number) {
    const P = IMAGE.burst;
    this.bursts.push({ th, age: 0, s: clamp01(s), width: this.between(P.width) });
    if (this.bursts.length > P.max) this.bursts.shift();
  }

  private detach(g: Gather) {
    g.bump.target = 0;
    this.burst(g.bump.th, g.kind === 1 ? 0.45 : 0.8);
    const rr = 1 + this.shape(g.bump.th, false) + g.bump.amp + g.r * 0.55;
    const cx = Math.cos(g.bump.th), cy = Math.sin(g.bump.th);
    this.drops.push({
      x: rr * cx, y: rr * cy,
      vx: cx * g.speed - cy * g.tangential, vy: cy * g.speed + cx * g.tangential,
      r: g.r, age: 0, life: g.life, th: g.bump.th, bump: g.bump,
      kind: g.kind, seed: this.rand(),
    });
  }

  private spray(s: number) {
    const D = IMAGE.spill.spray;
    const n = Math.round(this.between(D.count));
    const th0 = this.rand() * TAU - Math.PI;
    this.burst(th0, s);
    for (let k = 0; k < n && this.drops.length < IMAGE.spill.max; k++) {
      const th = th0 + (this.rand() - 0.5) * 0.7;
      const r = this.between(D.radius);
      const rr = 1 + this.shape(th) + r;
      const sp = this.between(D.speed) * (0.7 + 0.3 * s);
      const cx = Math.cos(th), cy = Math.sin(th);
      const tang = (this.rand() - 0.5) * 0.5;
      this.drops.push({
        x: rr * cx, y: rr * cy, vx: cx * sp - cy * tang, vy: cy * sp + cx * tang,
        r, age: 0, life: this.between(D.life), th, bump: null, kind: 2, seed: this.rand(),
      });
    }
  }
}
