// lib/water/engine.ts
// The water sphere renderer: raw WebGL2, no scene library (the app has no 3D
// stack, the optics below are analytic and need no scene graph, and the phone
// bundle stays small).
//
// One engine per canvas. It owns the clock, the controls (live state ramps or
// the 30-second demonstration), the seeded bead pool and every GL resource.
// The host only sets state, input level and reduced motion. Rendering pauses
// when the canvas is off screen or the tab is hidden; the clock pauses with
// it and never takes a step longer than 1/15 s, so nothing jumps on resume.
// renderAt(t) draws any moment deterministically, for stills and video.

import { WATER, hexToLinear, vortexAxis, type OrbState, type Quality, type Tier, type TierName } from './config';
import { BG_FS, BG_VS, BODY_FS, BODY_VS, SPRITE_FS, SPRITE_VS } from './shaders';
import { CONTROL_KEYS, DemoTimeline, LiveTimeline, zeroControls, type Controls, type GateInterval } from './timeline';
import { Choreographer, makeBeads, makeWisps, SPRITE_FLOATS, mulberry32, type Frame } from './droplets';

export type EngineOptions = {
  quality?: Quality | 'export';
  /** 'navy' draws the studio backdrop; 'none' leaves the canvas transparent around the water. */
  backdrop?: 'navy' | 'none';
  /** The restrained glow just outside the rim (default on; turn it off over light pages). */
  halo?: boolean;
  /** Show the emblem alone (exact UV crop of the source). 'auto' does so below WATER.smallSize. */
  emblem?: boolean | 'auto';
  reducedMotion?: boolean;
  state?: OrbState;
  /** Keep the drawing buffer between frames (needed only for snapshots and export). */
  preserve?: boolean;
  /** Called when WebGL is lost (show the still) and when it is back. */
  onLost?: () => void;
  onRestored?: () => void;
};

export type EngineStats = {
  tier: TierName;
  width: number;
  height: number;
  dpr: number;
  fps: number;
  frameMs: number;
  cpuMs: number;
  sprites: number;
  /** Beads in flight (left the water, not yet landed): the timeline's airborne measure. */
  airborne: number;
  /** Of those, clear of the surface (neck gone, not touching down). */
  detached: number;
  visible: number;
  bumps: number;
  beads: number;
  triangles: number;
  t: number;
  state: OrbState;
  controls: Controls;
  renderer: string;
};

type Prog = { p: WebGLProgram; u: Record<string, WebGLUniformLocation | null> };

function compile(gl: WebGL2RenderingContext, type: number, src: string, name: string) {
  const s = gl.createShader(type)!;
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) {
    const log = gl.getShaderInfoLog(s) || '';
    gl.deleteShader(s);
    throw new Error(`water: ${name} shader failed to compile\n${log}`);
  }
  return s;
}

function program(gl: WebGL2RenderingContext, vs: string, fs: string, name: string): Prog {
  const p = gl.createProgram()!;
  const v = compile(gl, gl.VERTEX_SHADER, vs, name + ' vertex');
  const f = compile(gl, gl.FRAGMENT_SHADER, fs, name + ' fragment');
  gl.attachShader(p, v);
  gl.attachShader(p, f);
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) {
    throw new Error(`water: ${name} program failed to link\n${gl.getProgramInfoLog(p)}`);
  }
  gl.deleteShader(v);
  gl.deleteShader(f);
  const u: Record<string, WebGLUniformLocation | null> = {};
  const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS) as number;
  for (let i = 0; i < n; i++) {
    const info = gl.getActiveUniform(p, i);
    if (!info) continue;
    const key = info.name.replace(/\[0\]$/, '');
    u[key] = gl.getUniformLocation(p, info.name);
  }
  return { p, u };
}

/** Geodesic icosphere: every vertex shared, so the displaced surface never cracks. */
export function icosphere(level: number) {
  const t = (1 + Math.sqrt(5)) / 2;
  const v: number[][] = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]]
    .map(([x, y, z]) => { const l = Math.hypot(x, y, z); return [x / l, y / l, z / l]; });
  let f: number[][] = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
  for (let l = 0; l < level; l++) {
    const cache = new Map<number, number>();
    const mid = (a: number, b: number) => {
      const key = a < b ? a * 1e6 + b : b * 1e6 + a;
      const hit = cache.get(key);
      if (hit !== undefined) return hit;
      const p = v[a], q = v[b];
      const m = [p[0] + q[0], p[1] + q[1], p[2] + q[2]];
      const len = Math.hypot(m[0], m[1], m[2]);
      v.push([m[0] / len, m[1] / len, m[2] / len]);
      cache.set(key, v.length - 1);
      return v.length - 1;
    };
    const next: number[][] = [];
    for (const [a, b, c] of f) {
      const ab = mid(a, b), bc = mid(b, c), ca = mid(c, a);
      next.push([a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]);
    }
    f = next;
  }
  const pos = new Float32Array(v.length * 3);
  v.forEach((p, i) => pos.set(p, i * 3));
  const idx = v.length > 65535 ? new Uint32Array(f.length * 3) : new Uint16Array(f.length * 3);
  f.forEach((tri, i) => idx.set(tri, i * 3));
  return { pos, idx, triangles: f.length };
}

/** 3x3 helpers, column-major (as GLSL expects). */
function mat3Mul(a: Float32Array | number[], b: Float32Array | number[], out: Float32Array) {
  for (let c = 0; c < 3; c++) for (let r = 0; r < 3; r++) {
    out[c * 3 + r] = a[r] * b[c * 3] + a[3 + r] * b[c * 3 + 1] + a[6 + r] * b[c * 3 + 2];
  }
  return out;
}

const ss = (a: number, b: number, x: number) => {
  const u = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return u * u * (3 - 2 * u);
};

type Layer = { scale: readonly number[]; harmonic: number; offA: number[]; offB: number[] };

export function pickTier(quality: Quality | 'export', cssSize: number): TierName {
  if (quality === 'export') return 'export';
  if (quality !== 'auto') return quality;
  if (cssSize < WATER.smallSize) return 'low';
  if (cssSize < WATER.mediumSize) return 'medium';
  const cores = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 4 : 4;
  return cores <= 2 ? 'medium' : 'high';
}

export class WaterEngine {
  readonly canvas: HTMLCanvasElement;
  private gl: WebGL2RenderingContext;
  private opts: EngineOptions;
  private tierName: TierName;
  private tier: Tier;
  private emblem: boolean;
  private backdrop: 'navy' | 'none';
  private halo: boolean;

  private bg!: Prog;
  private body!: Prog;
  private sprite!: Prog;
  private bodyVao!: WebGLVertexArrayObject;
  private bgVao!: WebGLVertexArrayObject;
  private spriteVao!: WebGLVertexArrayObject;
  private spriteBuf!: WebGLBuffer;
  private indexType = 0;
  private indexCount = 0;
  private triangles = 0;
  private logoTex: WebGLTexture | null = null;
  private logoImage: HTMLImageElement | null = null;

  private choreo: Choreographer;
  private spriteData: Float32Array;
  private bump = new Float32Array(24 * 4);
  private bumpS = new Float32Array(24 * 4);
  private frame: Frame = { sprites: 0, bumps: 0, airborne: 0, detached: 0, visible: 0 };

  private live: LiveTimeline;
  private demo: DemoTimeline | null = null;
  private controlsNow: Controls = zeroControls();
  private reduced: boolean;
  private input = 0;
  private inputSmooth = 0;

  /** Engine clock, seconds. In demo mode this is the demo time. */
  t = 0;
  private playing = true;
  private demoLoop = false;
  private raf = 0;
  private last = 0;
  private visible = true;
  private onScreen = true;
  private lost = false;
  private destroyed = false;
  private wakeUntil = 0;

  private w = 1;
  private h = 1;
  private dpr = 1;
  /** A pixel ratio the host fixed (stills, export, tests); auto quality leaves it alone. */
  private dprFixed: number | null = null;
  /**
   * Auto quality: while frames keep running slow, the pixel ratio steps down
   * (brief 13: particles and pixel ratio go before the silhouette or the logo).
   */
  private dprScale = 1;
  private slow = 0;
  private adaptAfter = 0;
  private cssW = 1;
  private cssH = 1;
  private yaw = 0;
  private pitch = 0;
  private check = false;

  private layersL: Layer[];
  private layersT: Layer[];
  private fineOffsets: { a: number[]; b: number[] }[];
  private vf = new Float32Array(9);
  private otf = new Float32Array(9);
  private sigma = WATER.optics.attenuationColor.map((c) => -Math.log(c) / WATER.optics.attenuationDistance);
  private fade = [1, 0, 0];
  private pxR = 0.01;
  private minPx: readonly number[] = [0, 0, 0];
  private rendererName = '';
  private tmpM = new Float32Array(9);
  private tmpS = new Float32Array(9);
  private view = new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1]);
  private rd = new Float32Array([0, 0, -1]);
  private navy = hexToLinear(WATER.scene.backdrop);
  private axis = vortexAxis();

  private fpsEma = 0;
  private frameEma = 0;
  private cpuEma = 0;
  private io: IntersectionObserver | null = null;
  private stateCb: ((s: OrbState) => void) | null = null;

  static supported(): boolean {
    if (typeof document === 'undefined') return false;
    try {
      const c = document.createElement('canvas');
      const gl = c.getContext('webgl2');
      const ok = !!gl;
      gl?.getExtension('WEBGL_lose_context')?.loseContext();
      return ok;
    } catch {
      return false;
    }
  }

  constructor(canvas: HTMLCanvasElement, opts: EngineOptions = {}) {
    this.canvas = canvas;
    this.opts = opts;
    const rect = canvas.getBoundingClientRect();
    const cssSize = Math.min(rect.width || canvas.width, rect.height || canvas.height) || 256;
    this.tierName = pickTier(opts.quality ?? 'auto', cssSize);
    this.tier = WATER.tiers[this.tierName];
    this.emblem = opts.emblem === 'auto' || opts.emblem === undefined ? cssSize < WATER.smallSize : opts.emblem;
    this.backdrop = opts.backdrop ?? 'none';
    this.halo = opts.halo ?? true;
    this.reduced = !!opts.reducedMotion;
    this.live = new LiveTimeline(opts.state ?? 'listening', this.reduced, 0);

    const gl = canvas.getContext('webgl2', {
      antialias: true,
      alpha: true,
      premultipliedAlpha: true,
      depth: true,
      stencil: false,
      preserveDrawingBuffer: !!opts.preserve,
      powerPreference: 'default',
    });
    if (!gl) throw new Error('water: WebGL2 is not available');
    this.gl = gl;

    // Seeded fields: fixed offsets, so every run of every page draws the same water.
    const rand = mulberry32(WATER.beads.seed ^ 0x5eed);
    const vec = (len: number) => { const v = [rand() - 0.5, rand() - 0.5, rand() - 0.5]; const l = Math.hypot(v[0], v[1], v[2]) || 1; return v.map((x) => (x / l) * len); };
    const F = WATER.fields;
    this.layersL = [
      { scale: F.listening.broad, harmonic: 1, offA: vec(0.4), offB: vec(0.4) },
      { scale: F.listening.medium, harmonic: 2, offA: vec(0.5), offB: vec(0.5) },
      { scale: F.listening.fine, harmonic: 4, offA: vec(0.5), offB: vec(0.5) },
    ];
    this.layersT = [
      { scale: F.thinking.broad, harmonic: 1, offA: vec(0.35), offB: vec(0.35) },
      { scale: F.thinking.medium, harmonic: 2, offA: vec(0.5), offB: vec(0.5) },
      { scale: F.thinking.fine, harmonic: 4, offA: vec(0.6), offB: vec(0.6) },
    ];
    this.fineOffsets = [0, 1, 2].map((k) => ({ a: vec(0.6).map((x, i) => x + 17.3 * k + i * 3.1), b: vec(0.6) }));
    // the vortex frame: rows e1, e2, axis (e1 x e2 = axis)
    const a = this.axis;
    const helper = Math.abs(a[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
    let e1 = [helper[1] * a[2] - helper[2] * a[1], helper[2] * a[0] - helper[0] * a[2], helper[0] * a[1] - helper[1] * a[0]];
    const l1 = Math.hypot(e1[0], e1[1], e1[2]);
    e1 = e1.map((x) => x / l1);
    const e2 = [a[1] * e1[2] - a[2] * e1[1], a[2] * e1[0] - a[0] * e1[2], a[0] * e1[1] - a[1] * e1[0]];
    // column-major: column c holds (row0[c], row1[c], row2[c])
    this.vf.set([e1[0], e2[0], a[0], e1[1], e2[1], a[1], e1[2], e2[2], a[2]]);

    const beads = makeBeads(this.tier.beads, WATER.beads.seed);
    const wisps = makeWisps(this.tier.wisps, WATER.beads.seed);
    this.choreo = new Choreographer(beads, wisps, this.tier.neckSegments, this.tier.wispSegments);
    this.spriteData = new Float32Array(this.choreo.maxSprites * SPRITE_FLOATS);

    this.build();
    canvas.addEventListener('webglcontextlost', this.onLost, false);
    canvas.addEventListener('webglcontextrestored', this.onRestored, false);
    document.addEventListener('visibilitychange', this.onVisibility);
    if (typeof IntersectionObserver !== 'undefined') {
      this.io = new IntersectionObserver((entries) => {
        for (const e of entries) this.onScreen = e.isIntersecting;
        this.kick();
      });
      this.io.observe(canvas);
    }
    this.resize(rect.width || canvas.width, rect.height || canvas.height);
  }

  // ---------- GL resources ----------

  private build() {
    const gl = this.gl;
    this.bg = program(gl, BG_VS, BG_FS, 'background');
    this.body = program(gl, BODY_VS, BODY_FS, 'body');
    this.sprite = program(gl, SPRITE_VS, SPRITE_FS, 'sprite');

    const sphere = icosphere(this.tier.subdivisions);
    this.triangles = sphere.triangles;
    this.bodyVao = gl.createVertexArray()!;
    gl.bindVertexArray(this.bodyVao);
    const vb = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, vb);
    gl.bufferData(gl.ARRAY_BUFFER, sphere.pos, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 12, 0);
    const ib = gl.createBuffer()!;
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, sphere.idx, gl.STATIC_DRAW);
    this.indexType = sphere.idx instanceof Uint32Array ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT;
    this.indexCount = sphere.idx.length;

    this.bgVao = gl.createVertexArray()!;

    this.spriteVao = gl.createVertexArray()!;
    gl.bindVertexArray(this.spriteVao);
    const cb = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, cb);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 8, 0);
    this.spriteBuf = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.spriteBuf);
    gl.bufferData(gl.ARRAY_BUFFER, this.spriteData.byteLength, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 4, gl.FLOAT, false, SPRITE_FLOATS * 4, 0);
    gl.vertexAttribDivisor(1, 1);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 4, gl.FLOAT, false, SPRITE_FLOATS * 4, 16);
    gl.vertexAttribDivisor(2, 1);
    gl.bindVertexArray(null);

    // Until the artwork arrives, a transparent 1x1 texture (the water renders on its own).
    this.logoTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.logoTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 0]));
    if (this.logoImage) this.uploadLogo(this.logoImage);
  }

  private uploadLogo(img: HTMLImageElement) {
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, this.logoTex);
    // Exact source pixels: no colour-profile conversion; premultiplied so
    // filtering never bleeds the transparent texels into the strokes.
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, img);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const aniso = gl.getExtension('EXT_texture_filter_anisotropic');
    if (aniso) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, gl.getParameter(aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  }

  /** Load the exact logo artwork. Resolves once it is on the GPU. */
  load(src: string = WATER.logo.src): Promise<void> {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.decoding = 'async';
      img.onload = () => {
        if (this.destroyed) return resolve();
        if (img.naturalWidth !== WATER.logo.size[0] || img.naturalHeight !== WATER.logo.size[1]) {
          console.warn(`water: logo is ${img.naturalWidth}x${img.naturalHeight}, expected ${WATER.logo.size.join('x')}`);
        }
        this.logoImage = img;
        if (!this.lost) this.uploadLogo(img);
        this.kick(true);
        resolve();
      };
      img.onerror = () => reject(new Error('water: logo failed to load'));
      img.src = src;
    });
  }

  // ---------- host controls ----------

  setState(state: OrbState) {
    if (this.demo) return;
    this.live.request(state, this.t);
    this.wakeUntil = this.t + 1.6;
    this.kick();
  }
  get state(): OrbState {
    return this.demo ? this.demo.stateAt(this.t) : this.live.state;
  }
  onState(cb: ((s: OrbState) => void) | null) { this.stateCb = cb; }
  setInput(level: number) {
    this.input = Math.min(1, Math.max(0, level || 0));
    if (this.input > 0) this.kick();
  }
  /** A live input level (0..1) read once per frame, e.g. a voice; null to stop. */
  setInputSource(read: (() => number) | null) {
    this.inputSource = read;
    if (!read) this.input = 0;
    this.kick();
  }
  private inputSource: (() => number) | null = null;
  setReduced(reduced: boolean) {
    if (reduced === this.reduced) return;
    this.reduced = reduced;
    this.live.setReduced(reduced, this.t);
    this.wakeUntil = this.t + 0.5;
    this.kick();
  }
  /** Demo mode: the 30-second sequence instead of live states. */
  setDemo(on: boolean, loop = false) {
    this.demo = on ? new DemoTimeline() : null;
    this.demoLoop = loop;
    if (on) this.t = 0;
    // back to live states: start them afresh at this moment, fully in their
    // state (the old ramps and gate were timed on the clock the demo reset)
    else this.live = new LiveTimeline(this.live.state, this.reduced, this.t);
    this.kick(true);
  }
  seek(t: number) {
    this.t = Math.max(0, t);
    this.kick(true);
  }
  play(on = true) {
    this.playing = on;
    this.kick(true);
  }
  get isPlaying() { return this.playing; }
  /** Small inspection rotation of the camera (degrees). The default component never moves it. */
  setInspect(yawDeg: number, pitchDeg = 0) {
    this.yaw = (yawDeg * Math.PI) / 180;
    this.pitch = (pitchDeg * Math.PI) / 180;
    const cy = Math.cos(this.yaw), sy = Math.sin(this.yaw), cp = Math.cos(this.pitch), sp = Math.sin(this.pitch);
    // view = Rx(pitch) * Ry(yaw), column-major
    const ry = [cy, 0, -sy, 0, 1, 0, sy, 0, cy];
    const rx = [1, 0, 0, 0, cp, sp, 0, -sp, cp];
    mat3Mul(rx, ry, this.view);
    // the camera looks along view^T (0, 0, -1): minus the third row of view
    this.rd[0] = -this.view[2]; this.rd[1] = -this.view[5]; this.rd[2] = -this.view[8];
    this.kick(true);
  }
  setChecker(on: boolean) { this.check = on; this.kick(true); }

  resize(cssW: number, cssH: number, dprIn?: number) {
    this.cssW = Math.max(1, cssW);
    this.cssH = Math.max(1, cssH);
    if (dprIn !== undefined) this.dprFixed = dprIn;
    const raw = this.dprFixed ?? (typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1);
    const capped = Math.min(raw, this.tier.dprCap);
    // auto quality may have stepped the pixel ratio down (never below 1)
    this.dpr = this.dprFixed !== null ? capped : Math.max(Math.min(capped, 1), capped * this.dprScale);
    this.w = Math.max(1, Math.round(this.cssW * this.dpr));
    this.h = Math.max(1, Math.round(this.cssH * this.dpr));
    if (this.canvas.width !== this.w) this.canvas.width = this.w;
    if (this.canvas.height !== this.h) this.canvas.height = this.h;
    // Fine normal octaves fade out before they reach a few pixels (no one-pixel shimmer).
    const pxPerR = Math.min(this.w, this.h) / WATER.scene.viewSpan;
    this.fade = [0, 1, 2].map((k) => {
      if (k >= this.tier.fineOctaves) return 0;
      const wl = pxPerR / (WATER.fields.thinking.fine[2] * Math.pow(2, k));
      return ss(WATER.fields.minWavelengthPx, WATER.fields.minWavelengthPx * 1.7, wl);
    });
    // Small canvases: enlarged minimum bead sizes per class (tiny, medium, larger), in device pixels.
    this.minPx = this.tierName === 'low' ? [0.75, 1.25, 1.8] : [0, 0, 0];
    this.kick(true);
  }

  // ---------- the loop ----------

  /** Make sure a frame is coming. force: draw one even when nothing moves. */
  kick(force = false) {
    if (this.destroyed || this.lost) return;
    if (force) this.dirty = true;
    if (!this.raf && this.visible && this.onScreen) {
      this.last = 0;
      this.raf = requestAnimationFrame(this.tick);
    }
  }
  private dirty = true;

  private onVisibility = () => {
    this.visible = document.visibilityState !== 'hidden';
    if (!this.visible && this.raf) { cancelAnimationFrame(this.raf); this.raf = 0; }
    this.kick();
  };

  private moving(): boolean {
    if (this.demo) return this.playing;
    if (!this.playing) return false;
    if (this.reduced) return this.t < this.wakeUntil;
    return true;
  }

  private tick = (now: number) => {
    this.raf = 0;
    if (this.destroyed || this.lost || !this.visible || !this.onScreen) return;
    const dtWall = this.last ? (now - this.last) / 1000 : 0;
    this.last = now;
    const dt = Math.min(dtWall, 1 / 15);
    if (dtWall > 0) {
      this.fpsEma = this.fpsEma ? this.fpsEma * 0.92 + (1 / dtWall) * 0.08 : 1 / dtWall;
      this.frameEma = this.frameEma ? this.frameEma * 0.92 + dtWall * 1000 * 0.08 : dtWall * 1000;
    }
    const moving = this.moving();
    if (moving && dtWall > 0) this.adapt(dtWall, now);
    if (moving) {
      this.t += dt;
      if (this.demo && this.t >= this.demo.duration) {
        if (this.demoLoop) this.t -= this.demo.duration;
        else { this.t = this.demo.duration; this.playing = false; }
      }
    }
    if (this.inputSource) {
      let v = 0;
      try { v = this.inputSource() || 0; } catch { v = 0; }
      this.input = Math.min(1, Math.max(0, v));
    }
    // input level: 100 ms attack, 300 ms release
    const tau = this.input > this.inputSmooth ? WATER.controls.inputAttack : WATER.controls.inputRelease;
    this.inputSmooth += (this.input - this.inputSmooth) * (1 - Math.exp(-dt / tau));
    if (moving || this.dirty || Math.abs(this.input - this.inputSmooth) > 1e-3) {
      this.draw(this.t);
      this.dirty = false;
    }
    if (this.moving() || Math.abs(this.input - this.inputSmooth) > 1e-3) this.raf = requestAnimationFrame(this.tick);
  };

  /**
   * Auto quality. A frame slower than 1/40 s counts against the pixel ratio,
   * a quick one counts back; after about 45 slow frames in a row the ratio
   * drops 15% (at most every 1.5 s, never below 1). Stalls over 0.1 s are the
   * page or the tab, not the water, and are ignored.
   */
  private adapt(dtWall: number, now: number) {
    const q = this.opts.quality ?? 'auto';
    if (q !== 'auto' || this.dprFixed !== null || dtWall > 0.1) return;
    this.slow = dtWall > 1 / 40 ? this.slow + 1 : Math.max(0, this.slow - 2);
    if (this.slow < 45 || now < this.adaptAfter || this.dpr <= 1.001) return;
    this.slow = 0;
    this.adaptAfter = now + 1500;
    this.dprScale *= 0.85;
    this.resize(this.cssW, this.cssH);
  }

  /** Draw the exact frame at time t (deterministic: no wall clock involved). */
  renderAt(t: number) {
    this.t = t;
    this.draw(t);
  }

  private lastState: OrbState | null = null;

  private draw(t: number) {
    const gl = this.gl;
    if (gl.isContextLost()) return;
    const c0 = performance.now();
    const ctl = this.demo ? this.demo.controls(t, this.controlsNow) : this.live.controls(t, this.controlsNow);
    const gate: GateInterval[] = this.demo ? this.demo.gate : this.live.gate;
    const tf = this.reduced ? WATER.reduced.time : t;     // the field clock (frozen when reduced)
    const pxPerR = Math.min(this.w, this.h) / WATER.scene.viewSpan;
    this.pxR = 1 / pxPerR;
    const tier = this.tier;

    // Beads, necks and wisps (none with reduced motion).
    let sprites = 0;
    if (!this.reduced) {
      this.choreo.fill(t, gate, ctl.crest, pxPerR, this.minPx, tier.beadScale, this.spriteData, this.bump, this.bumpS, this.frame);
      sprites = this.frame.sprites;
    } else {
      this.frame.sprites = 0; this.frame.bumps = 0; this.frame.airborne = 0; this.frame.detached = 0; this.frame.visible = 0;
    }

    const half = WATER.scene.viewSpan / 2;
    const aspect = this.w / this.h;
    const hx = aspect >= 1 ? half * aspect : half;
    const hy = aspect >= 1 ? half : half / aspect;

    gl.viewport(0, 0, this.w, this.h);
    gl.clearColor(0, 0, 0, 0);
    gl.clearDepth(1);
    gl.depthMask(true);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    // Backdrop (or, on a transparent canvas, the rim glow alone)
    const solid = this.backdrop === 'navy' || this.check;
    if (solid || this.halo) {
      gl.disable(gl.DEPTH_TEST);
      gl.depthMask(false);
      gl.disable(gl.BLEND);
      gl.useProgram(this.bg.p);
      this.setCommon(this.bg, ctl, tf, hx, hy);
      gl.uniform3f(this.bg.u.uBackdrop, this.navy[0], this.navy[1], this.navy[2]);
      const H = this.halo && !this.check ? WATER.optics.halo : [0, 0, 0];
      gl.uniform3f(this.bg.u.uHalo, H[0], H[1], H[2]);
      gl.uniform1i(this.bg.u.uHaloOnly, solid ? 0 : 1);
      gl.bindVertexArray(this.bgVao);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    // The water body
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LESS);
    gl.depthMask(true);
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.BACK);
    gl.disable(gl.BLEND);
    const b = this.body;
    gl.useProgram(b.p);
    this.setCommon(b, ctl, tf, hx, hy);
    const O = WATER.optics;
    gl.uniform1f(b.u.uIor, O.ior);
    gl.uniform1f(b.u.uF0, O.f0);
    const sig = this.sigma;
    gl.uniform3f(b.u.uSigma, sig[0], sig[1], sig[2]);
    const fade = this.fade;
    gl.uniform3f(b.u.uFineFade, fade[0], fade[1], fade[2]);
    gl.uniform1i(b.u.uBackNormals, tier.backNormals ? 1 : 0);
    const L = WATER.logo;
    const rect = this.emblem ? L.emblem : L.lockup;
    const hh = L.halfHeight;
    const hw = (hh * (rect[2] - rect[0])) / (rect[3] - rect[1]);
    gl.uniform4f(b.u.uLogoRect, 0, 0, hw, hh);
    gl.uniform4f(b.u.uLogoUV, rect[0] / L.size[0], rect[1] / L.size[1], rect[2] / L.size[0], rect[3] / L.size[1]);
    const worldPerPx = 1 / (pxPerR * 1.24);
    gl.uniform2f(b.u.uLogoGrad, (worldPerPx / (2 * hw)) * ((rect[2] - rect[0]) / L.size[0]), (worldPerPx / (2 * hh)) * ((rect[3] - rect[1]) / L.size[1]));
    gl.uniform1f(b.u.uLogoZ, L.z);
    gl.uniform1f(b.u.uLogoLight, L.light);
    gl.uniform1f(b.u.uLogoSlope, L.lightSlope);
    gl.uniform1f(b.u.uFoam, 0.35 * ctl.crest);
    gl.uniform1f(b.u.uWhite, WATER.optics.whiteWater * ctl.fine);
    gl.uniform1f(b.u.uAer, WATER.optics.aeration * ctl.fine);
    gl.uniform1f(b.u.uTurbid, WATER.optics.turbidity * ctl.fine);
    // the artwork's alpha blurred over about 0.07R keeps the white water off its strokes
    gl.uniform1f(b.u.uNearLod, Math.log2((0.07 * (rect[2] - rect[0])) / (2 * hw)));
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.logoTex);
    gl.uniform1i(b.u.uLogo, 0);
    gl.bindVertexArray(this.bodyVao);
    gl.drawElements(gl.TRIANGLES, this.indexCount, this.indexType, 0);

    // Beads, necks and wisps
    if (sprites > 0) {
      gl.disable(gl.CULL_FACE);
      gl.depthMask(false);
      gl.depthFunc(gl.LEQUAL);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      const s = this.sprite;
      gl.useProgram(s.p);
      this.setCommon(s, ctl, tf, hx, hy);
      gl.uniform1f(s.u.uPxPerR, pxPerR);
      gl.uniform1f(s.u.uMinPx, WATER.beads.minPx);
      gl.uniform1f(s.u.uFrontAlpha, WATER.beads.frontAlpha);
      gl.uniform1f(s.u.uIor, O.ior);
      gl.uniform1f(s.u.uF0, O.f0);
      const bg = WATER.beads.bodyLight;
      gl.uniform3f(s.u.uBodyGlow, bg[0] * ctl.fine, bg[1] * ctl.fine, bg[2] * ctl.fine);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.spriteBuf);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.spriteData, 0, sprites * SPRITE_FLOATS);
      gl.bindVertexArray(this.spriteVao);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, sprites);
      gl.depthMask(true);
      gl.disable(gl.BLEND);
    }
    gl.bindVertexArray(null);

    const cpu = performance.now() - c0;
    this.cpuEma = this.cpuEma ? this.cpuEma * 0.9 + cpu * 0.1 : cpu;
    const st = this.state;
    if (st !== this.lastState) {
      this.lastState = st;
      this.stateCb?.(st);
    }
  }

  /** Field matrices, offsets, amplitudes and camera: identical in every program. */
  private setCommon(p: Prog, ctl: Controls, tf: number, hx: number, hy: number) {
    const gl = this.gl;
    const u = p.u;
    const C = WATER.controls;
    const lerp = (r: readonly number[], x: number) => r[0] + (r[1] - r[0]) * x;
    const TL = WATER.clocks.listeningPeriod;
    const TT = WATER.clocks.thinkingPeriod;
    const phaseL = 2 * Math.PI * ((((tf / TL) % 1) + 1) % 1);
    const phaseT = 2 * Math.PI * (((((tf - WATER.clocks.thinkingOrigin) / TT) % 1) + 1) % 1);
    const layerUniform = (layers: Layer[], phase: number, names: string[], offNames: string[]) => {
      for (let i = 0; i < 3; i++) {
        const L = layers[i];
        // M = S * Rz(-theta) * VF : the field travels with the vortex (one turn per period)
        const c = Math.cos(phase), s = Math.sin(phase);
        const kx = L.scale[0], ky = L.scale[1], kz = L.scale[2];
        // S * Rz(-theta), column-major: Rz(-th) = [[c, s, 0], [-s, c, 0], [0, 0, 1]]
        this.tmpS.set([kx * c, -ky * s, 0, kx * s, ky * c, 0, 0, 0, kz]);
        mat3Mul(this.tmpS, this.vf, this.tmpM);
        if (u[names[i]]) gl.uniformMatrix3fv(u[names[i]], false, this.tmpM);
        if (i < offNames.length && u[offNames[i]]) {
          const h = L.harmonic * phase;
          const ch = Math.cos(h), sh = Math.sin(h);
          gl.uniform3f(u[offNames[i]], L.offA[0] * ch + L.offB[0] * sh, L.offA[1] * ch + L.offB[1] * sh, L.offA[2] * ch + L.offB[2] * sh);
        }
      }
    };
    layerUniform(this.layersL, phaseL, ['uML0', 'uML1', 'uML2'], ['uOL0', 'uOL1', 'uOL2']);
    layerUniform(this.layersT, phaseT, ['uMT0', 'uMT1', 'uMT2'], ['uOT0', 'uOT1']);
    if (u.uOTF) {
      const h = 4 * phaseT;
      const ch = Math.cos(h), sh = Math.sin(h);
      const arr = this.otf;
      for (let k = 0; k < 3; k++) {
        const o = this.fineOffsets[k];
        arr[k * 3] = o.a[0] * ch + o.b[0] * sh;
        arr[k * 3 + 1] = o.a[1] * ch + o.b[1] * sh;
        arr[k * 3 + 2] = o.a[2] * ch + o.b[2] * sh;
      }
      gl.uniform3fv(u.uOTF, arr);
    }
    const listening = 1 - ctl.broad;
    const broad = lerp(C.broad, ctl.broad) + C.inputBroad * this.inputSmooth * listening;
    const fine = lerp(C.fine, ctl.fine);
    gl.uniform4f(u.uAmp, broad, lerp(C.medium, ctl.medium), fine, lerp(C.bodyLimit, ctl.surface));
    gl.uniform4f(u.uMix, ctl.flow, lerp(C.crest, ctl.crest), fine * WATER.fields.fineNormalBoost, 1);
    gl.uniform2f(u.uShear, WATER.fields.thinking.shearMedium, WATER.fields.thinking.shearFine);
    const m = WATER.mask;
    gl.uniform4f(u.uMask, m.halfExtents[0], m.halfExtents[1], m.corner, m.feather);
    gl.uniform1f(u.uMaskReduce, m.reduce);
    gl.uniform1f(u.uMaskFine, m.reduceFine);
    gl.uniform3f(u.uAxis, this.axis[0], this.axis[1], this.axis[2]);
    if (u.uVR) {
      // the vortex frame turned with the 4 s flow, for the white-water helix
      const c = Math.cos(phaseT), sn = Math.sin(phaseT);
      this.tmpS.set([c, -sn, 0, sn, c, 0, 0, 0, 1]);
      mat3Mul(this.tmpS, this.vf, this.tmpM);
      gl.uniformMatrix3fv(u.uVR, false, this.tmpM);
      const H = WATER.fields.thinking.streams;
      gl.uniform2f(u.uHelix, H.pitch, H.width);
    }
    gl.uniform4fv(u.uBump, this.bump);
    gl.uniform4fv(u.uBumpS, this.bumpS);
    gl.uniform1i(u.uBumpN, this.reduced ? 0 : this.frame.bumps);
    gl.uniform1i(u.uCheck, this.check ? 1 : 0);
    gl.uniform1f(u.uPxR, this.pxR);
    gl.uniform1f(u.uKnee, WATER.optics.highlightKnee);
    gl.uniformMatrix3fv(u.uView, false, this.view);
    gl.uniform2f(u.uHalf, hx, hy);
    gl.uniform3f(u.uRd, this.rd[0], this.rd[1], this.rd[2]);
  }

  // ---------- context loss ----------

  private onLost = (e: Event) => {
    e.preventDefault();
    this.lost = true;
    if (this.raf) { cancelAnimationFrame(this.raf); this.raf = 0; }
    this.opts.onLost?.();
  };
  private onRestored = () => {
    this.lost = false;
    try {
      this.build();
      this.opts.onRestored?.();
      this.kick(true);
    } catch (err) {
      console.error(err);
    }
  };

  stats(): EngineStats {
    const gl = this.gl;
    if (!this.rendererName) {
      this.rendererName = 'WebGL2';
      try {
        const dbg = gl.getExtension('WEBGL_debug_renderer_info');
        if (dbg) this.rendererName = String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL));
      } catch { /* not exposed */ }
    }
    const renderer = this.rendererName;
    const controls = {} as Controls;
    for (const k of CONTROL_KEYS) controls[k] = Math.round(this.controlsNow[k] * 1000) / 1000;
    return {
      tier: this.tierName,
      width: this.w,
      height: this.h,
      dpr: this.dpr,
      fps: Math.round(this.fpsEma * 10) / 10,
      frameMs: Math.round(this.frameEma * 100) / 100,
      cpuMs: Math.round(this.cpuEma * 100) / 100,
      sprites: this.frame.sprites,
      airborne: this.frame.airborne,
      detached: this.frame.detached,
      visible: this.frame.visible,
      bumps: this.frame.bumps,
      beads: this.choreo.beads.length,
      triangles: this.triangles,
      t: Math.round(this.t * 1000) / 1000,
      state: this.state,
      controls,
      renderer,
    };
  }

  /** Read the current frame as a PNG (needs preserve: true, or call right after renderAt). */
  snapshot(type = 'image/png', quality?: number): Promise<Blob> {
    return new Promise((resolve, reject) => {
      this.canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('water: snapshot failed'))), type, quality);
    });
  }

  destroy() {
    this.destroyed = true;
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.io?.disconnect();
    document.removeEventListener('visibilitychange', this.onVisibility);
    this.canvas.removeEventListener('webglcontextlost', this.onLost);
    this.canvas.removeEventListener('webglcontextrestored', this.onRestored);
    this.inputSource = null;
    this.stateCb = null;
    const gl = this.gl;
    if (!gl.isContextLost()) {
      gl.deleteProgram(this.bg.p);
      gl.deleteProgram(this.body.p);
      gl.deleteProgram(this.sprite.p);
      gl.deleteTexture(this.logoTex);
      // Hand the context back now: browsers keep only about 16, and a page
      // that opens and closes the talk screen would otherwise wait for GC.
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    }
  }
}
