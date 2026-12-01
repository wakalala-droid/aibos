// lib/water/image/engine.ts
// The image water: the owner's own pictures drawn as the water (WebGL 2), the
// exact logo inside it.
//
//   listening   keyframe 01 exactly, still (nothing is drawn after the first frame)
//   speaking    the water moved by AI-BOS's voice: the rim wobbles in the ball's
//               own modes while the middle stays, the front swells like a lens,
//               waves ripple and bend the light inside and water spills from the
//               rim (keyframe 05 gives the ridges, spray and beads)
//   thinking    a ball of the owner's churning water turning in 3D (churn.ts):
//               the pictures' own water wrapped round it, turning about the axis
//               their bright bands run round, in their light, which stays with
//               the viewer; it starts turning and comes to rest with keyframe 01
//               exactly in place
//
// One engine per canvas. It owns its clock, the voice's motion (motion.ts) and
// the turn; the host sets speaking, thinking and the voice level. It pauses off
// screen and in a hidden tab, never steps more than 1/15 s, and stops drawing
// altogether when nothing moves.

import { WATER } from '../config';
import { IMAGE } from './config';
import { PLATE } from './plate';
import { CHURN } from './churn';
import { Motion } from './motion';
import { DROP_FS, DROP_VS, FULL_VS, PLATE_FS } from './shaders';

export type ImageWaterOptions = {
  /** The mark alone, centred (as lib/water draws small spheres). 'auto' does so below 120 px. */
  emblem?: boolean | 'auto';
  /** Keep the drawing buffer (snapshots and export only). */
  preserve?: boolean;
  /** A fixed pixel ratio (stills, export, tests); otherwise the screen's, capped. */
  dpr?: number;
  onLost?: () => void;
  onRestored?: () => void;
};

export type ImageWaterStats = {
  width: number; height: number; dpr: number; fps: number; frameMs: number; cpuMs: number;
  drawing: boolean; speaking: boolean; thinking: boolean; amount: number; voice: number;
  syllables: number; drops: number; rings: number; bumps: number;
  /** How much of the churning water shows (0: the listening picture), the ball's turn (degrees) and its speed (degrees a second). */
  churn: number; turn: number; spin: number;
  /** The keyframe facing the viewer at this turn (the nearest of CHURN.order). */
  facing: number;
  /** The churning water is on the GPU. */
  churnReady: boolean;
  renderer: string;
};

type Prog = { p: WebGLProgram; u: Record<string, WebGLUniformLocation | null> };

const DROP_FLOATS = 8;
const TAU = Math.PI * 2;
const RIM_BANDS = CHURN.rims.bands;

function compile(gl: WebGL2RenderingContext, type: number, src: string, name: string) {
  const s = gl.createShader(type)!;
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) {
    const log = gl.getShaderInfoLog(s) || '';
    gl.deleteShader(s);
    throw new Error(`image water: ${name} shader failed to compile\n${log}`);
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
    throw new Error(`image water: ${name} program failed to link\n${gl.getProgramInfoLog(p)}`);
  }
  gl.deleteShader(v);
  gl.deleteShader(f);
  const u: Record<string, WebGLUniformLocation | null> = {};
  const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS) as number;
  for (let i = 0; i < n; i++) {
    const info = gl.getActiveUniform(p, i);
    if (!info) continue;
    const name0 = info.name.replace(/\[0\]$/, '');
    u[name0] = gl.getUniformLocation(p, info.name);
  }
  return { p, u };
}

function loadImage(src: string, low = false): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    if (low) (img as HTMLImageElement & { fetchPriority?: string }).fetchPriority = 'low';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`image water: ${src} failed to load`));
    img.src = src;
  });
}

const ease = (x: number) => { const t = x < 0 ? 0 : x > 1 ? 1 : x; return t * t * (3 - 2 * t); };
function norm3(v: readonly number[]): [number, number, number] {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
}
/** The half vector between a light and the viewer (+z). */
function halfVector(l: readonly number[]): [number, number, number] {
  const n = norm3(l);
  return norm3([n[0], n[1], n[2] + 1]);
}

const AXIS = norm3(CHURN.axis);
/** A turn by `a` radians about the churn's axis (right hand), column-major for uniformMatrix3fv. */
function turnMatrix(a: number, out: Float32Array): Float32Array {
  const [x, y, z] = AXIS;
  const c = Math.cos(a);
  const s = Math.sin(a);
  const t = 1 - c;
  out[0] = t * x * x + c; out[1] = t * x * y + s * z; out[2] = t * x * z - s * y;
  out[3] = t * x * y - s * z; out[4] = t * y * y + c; out[5] = t * y * z + s * x;
  out[6] = t * x * z + s * y; out[7] = t * y * z - s * x; out[8] = t * z * z + c;
  return out;
}

export class ImageWater {
  readonly canvas: HTMLCanvasElement;
  readonly motion = new Motion();
  private gl: WebGL2RenderingContext;
  private opts: ImageWaterOptions;
  private emblem: boolean;
  private plateProg!: Prog;
  private dropProg!: Prog;
  private triVao!: WebGLVertexArrayObject;
  private dropVao!: WebGLVertexArrayObject;
  private dropBuf!: WebGLBuffer;
  private plateTex: WebGLTexture | null = null;
  private logoTex: WebGLTexture | null = null;
  private detachTex: WebGLTexture | null = null;
  private beadsTex: WebGLTexture | null = null;
  private matTex: WebGLTexture | null = null;
  private lightTex: WebGLTexture | null = null;
  private rampTex: WebGLTexture | null = null;
  private rimsTex: WebGLTexture | null = null;
  private plateImg: HTMLImageElement | null = null;
  private logoImg: HTMLImageElement | null = null;
  private detachImg: HTMLImageElement | null = null;
  private beadsImg: HTMLImageElement | null = null;
  private matImg: HTMLImageElement | null = null;
  private lightImg: HTMLImageElement | null = null;
  private rimsImg: HTMLImageElement | null = null;
  private logoTexels = 1;        // texels per R in the logo texture as uploaded
  private dropData = new Float32Array(IMAGE.spill.max * DROP_FLOATS);
  private turnM = new Float32Array(9);
  private plateM = new Float32Array(9);
  private loaded = false;
  private speakingReady = false;
  private churnReady = false;

  private speaking = false;
  private thinking = false;
  private reduced = false;
  private levelSource: (() => number) | null = null;
  private voice = 0;
  private clock = 0;

  // ---- the turn (Thinking) ----
  /** How far into Thinking (0..1, linear in time): the share of speed, and (eased) of the churning water. */
  private act = 0;
  /** The ball's turn (rad) and the turn at which the listening picture sits exactly in place. */
  private turn = 0;
  private plateAt = 0;
  /** Coming to rest: from this turn, at this act, onto plateAt. */
  private settling = false;
  private settleFrom = 0;
  private settleAct = 0;
  /** The rims' own clock (s): it runs while the water churns. */
  private rimClock = IMAGE.churn.rimPeriod / 2;
  /** Held at a turn (the review page and the stills): Thinking fully, not moving. */
  private turnHeld: number | null = null;

  private raf = 0;
  private last = 0;
  private visible = true;
  private onScreen = true;
  private lost = false;
  private destroyed = false;
  private dirty = true;
  private held = false;
  private io: IntersectionObserver | null = null;

  private w = 1;
  private h = 1;
  private dpr = 1;
  private cssW = 1;
  private cssH = 1;
  private fpsEma = 0;
  private frameEma = 0;
  private cpuEma = 0;
  private drewMoving = false;
  private rendererName = '';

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

  constructor(canvas: HTMLCanvasElement, opts: ImageWaterOptions = {}) {
    this.canvas = canvas;
    this.opts = opts;
    const rect = canvas.getBoundingClientRect();
    const cssSize = Math.min(rect.width || canvas.width, rect.height || canvas.height) || 256;
    this.emblem = opts.emblem === 'auto' || opts.emblem === undefined ? cssSize < IMAGE.smallSize : opts.emblem;
    const gl = canvas.getContext('webgl2', {
      antialias: false,
      alpha: true,
      premultipliedAlpha: true,
      depth: false,
      stencil: false,
      preserveDrawingBuffer: !!opts.preserve,
      powerPreference: 'default',
    });
    if (!gl) throw new Error('image water: WebGL2 is not available');
    this.gl = gl;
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
    this.plateProg = program(gl, FULL_VS, PLATE_FS, 'plate');
    this.dropProg = program(gl, DROP_VS, DROP_FS, 'drop');

    this.triVao = gl.createVertexArray()!;
    gl.bindVertexArray(this.triVao);
    const tb = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, tb);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 8, 0);

    this.dropVao = gl.createVertexArray()!;
    gl.bindVertexArray(this.dropVao);
    const qb = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, qb);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 8, 0);
    this.dropBuf = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.dropBuf);
    gl.bufferData(gl.ARRAY_BUFFER, this.dropData.byteLength, gl.DYNAMIC_DRAW);
    for (let i = 0; i < 2; i++) {
      gl.enableVertexAttribArray(1 + i);
      gl.vertexAttribPointer(1 + i, 4, gl.FLOAT, false, DROP_FLOATS * 4, i * 16);
      gl.vertexAttribDivisor(1 + i, 1);
    }
    gl.bindVertexArray(null);

    this.plateTex = gl.createTexture();
    this.logoTex = gl.createTexture();
    this.detachTex = gl.createTexture();
    this.beadsTex = gl.createTexture();

    // The churning water: its material round the ball (a cube map), its light and the rims.
    const n = CHURN.face;
    this.matTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_CUBE_MAP, this.matTex);
    gl.texStorage2D(gl.TEXTURE_CUBE_MAP, Math.floor(Math.log2(n)) + 1, gl.R8, n, n);
    gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    // water seen edge-on toward the rim stays sharp along it
    const aniso = gl.getExtension('EXT_texture_filter_anisotropic');
    if (aniso) gl.texParameterf(gl.TEXTURE_CUBE_MAP, aniso.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, gl.getParameter(aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT) as number));
    this.lightTex = gl.createTexture();
    this.rimsTex = gl.createTexture();
    // the pictures' colour at each brightness (numbers, so no colour conversion)
    this.rampTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.rampTex);
    const ramp = new Uint8Array(CHURN.ramp.length / 3 * 4);
    for (let i = 0; i < CHURN.ramp.length / 3; i++) {
      ramp[i * 4] = CHURN.ramp[i * 3];
      ramp[i * 4 + 1] = CHURN.ramp[i * 3 + 1];
      ramp[i * 4 + 2] = CHURN.ramp[i * 3 + 2];
      ramp[i * 4 + 3] = 255;
    }
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, CHURN.ramp.length / 3, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, ramp);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    if (this.plateImg) this.uploadPlate(this.plateImg);
    if (this.logoImg) this.uploadLogo(this.logoImg);
    if (this.detachImg) this.uploadPicture(this.detachTex, this.detachImg);
    if (this.beadsImg) this.uploadPicture(this.beadsTex, this.beadsImg);
    if (this.matImg && this.lightImg && this.rimsImg) this.uploadChurn(this.matImg, this.lightImg, this.rimsImg);
  }

  private texParams() {
    const gl = this.gl;
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }

  private uploadPlate(img: HTMLImageElement) { this.uploadPicture(this.plateTex, img); }

  private uploadPicture(tex: WebGLTexture | null, img: HTMLImageElement) {
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    // The picture's own pixels: no colour conversion; premultiplied, so its soft glow filters cleanly.
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, img);
    this.texParams();
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  }

  /**
   * The churning water. The material's six cube faces come from one grey
   * picture (+X -X +Y over -Y +Z -Z), each cut out by the unpack skips; its
   * texels are numbers, so nothing converts them. The light is a grey picture
   * of numbers too. The rims are a picture with its own transparency
   * (premultiplied, as the plates).
   */
  private uploadChurn(mat: HTMLImageElement, light: HTMLImageElement, rims: HTMLImageElement) {
    const gl = this.gl;
    const n = CHURN.face;
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.bindTexture(gl.TEXTURE_CUBE_MAP, this.matTex);
    for (let f = 0; f < 6; f++) {
      gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, (f % 3) * n);
      gl.pixelStorei(gl.UNPACK_SKIP_ROWS, Math.floor(f / 3) * n);
      gl.texSubImage2D(gl.TEXTURE_CUBE_MAP_POSITIVE_X + f, 0, 0, 0, n, n, gl.RED, gl.UNSIGNED_BYTE, mat);
    }
    gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, 0);
    gl.pixelStorei(gl.UNPACK_SKIP_ROWS, 0);
    gl.generateMipmap(gl.TEXTURE_CUBE_MAP);

    gl.bindTexture(gl.TEXTURE_2D, this.lightTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, gl.RED, gl.UNSIGNED_BYTE, light);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    gl.bindTexture(gl.TEXTURE_2D, this.rimsTex);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, rims);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    // no mipmaps: round the ball the angle wraps, and a level chosen across the wrap would smear it
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }

  /**
   * The exact artwork (the same file lib/water draws), resampled once so that
   * about IMAGE.logo.texelsPerR texels span R: the logo is never drawn larger
   * than about 1R, and the full 2048 px artwork would cost four times the
   * GPU memory for nothing a screen can show.
   */
  private uploadLogo(img: HTMLImageElement) {
    const gl = this.gl;
    const L = WATER.logo;
    const lockH = L.lockup[3] - L.lockup[1];
    const fullTexelsPerR = lockH / (2 * PLATE.logo.half[1]);
    const k = Math.min(1, IMAGE.logo.texelsPerR / fullTexelsPerR);
    const tw = Math.max(1, Math.round(img.naturalWidth * k));
    const th = Math.max(1, Math.round(img.naturalHeight * k));
    let src: TexImageSource = img;
    if (k < 1 && typeof document !== 'undefined') {
      const c = document.createElement('canvas');
      c.width = tw; c.height = th;
      const ctx = c.getContext('2d');
      if (ctx) {
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, 0, 0, tw, th);
        src = c;
      }
    }
    this.logoTexels = fullTexelsPerR * (src === img ? 1 : k);
    gl.bindTexture(gl.TEXTURE_2D, this.logoTex);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, src);
    this.texParams();
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  }

  /**
   * Load the listening picture and the exact logo. Resolves once both are on
   * the GPU (and one frame is drawn). Keyframe 05's ridges and beads (for
   * speaking) and then the churning water (for Thinking) follow; until it
   * arrives Thinking stays on the listening picture.
   */
  async load(): Promise<void> {
    const [plate, logo] = await Promise.all([loadImage(PLATE.src), loadImage(WATER.logo.src)]);
    if (this.destroyed) return;
    this.plateImg = plate;
    this.logoImg = logo;
    if (!this.lost) { this.uploadPlate(plate); this.uploadLogo(logo); }
    this.loaded = true;
    this.dirty = true;
    this.draw();
    this.kick(true);
    void this.loadRest();
  }

  private async loadRest() {
    try {
      const [detach, beads] = await Promise.all([loadImage(PLATE.detach.src, true), loadImage(PLATE.beads.src, true)]);
      if (this.destroyed) return;
      this.detachImg = detach;
      this.beadsImg = beads;
      if (!this.lost) { this.uploadPicture(this.detachTex, detach); this.uploadPicture(this.beadsTex, beads); }
      this.speakingReady = true;
      this.kick();
    } catch { /* speaks without them */ }
    try {
      const [mat, light, rims] = await Promise.all([
        loadImage(CHURN.material, true), loadImage(CHURN.light, true), loadImage(CHURN.rims.src, true),
      ]);
      if (this.destroyed) return;
      this.matImg = mat;
      this.lightImg = light;
      this.rimsImg = rims;
      if (!this.lost) this.uploadChurn(mat, light, rims);
      this.churnReady = true;
      this.dirty = true;
      this.kick();
    } catch { /* Thinking stays on the listening picture */ }
  }

  /** Resolves once everything this engine loads is on the GPU (stills and video wait for it). */
  async ready(): Promise<void> {
    for (let i = 0; i < 2400 && !this.destroyed; i++) {
      if (this.speakingReady && this.churnReady) return;
      await new Promise((r) => setTimeout(r, 25));
    }
  }

  // ---------- host controls ----------

  /** AI-BOS is speaking (its voice comes from setLevelSource). */
  setSpeaking(on: boolean) {
    if (this.speaking === on) return;
    this.speaking = on;
    this.kick();
  }

  /** Thinking: the ball starts turning, or comes to rest with the listening picture in place. */
  setThinking(on: boolean) {
    if (this.thinking === on) return;
    this.thinking = on;
    this.kick();
  }

  /**
   * Hold the ball turned by `deg` degrees from keyframe CHURN.order[0] facing
   * the viewer, fully Thinking and not moving (the review page, stills); null
   * lets it go (it turns on while thinking, or comes to rest).
   */
  setTurn(deg: number | null) {
    if (deg === null) {
      if (this.turnHeld !== null) { this.plateAt = this.turn; this.settling = false; }
      this.turnHeld = null;
    } else {
      this.turnHeld = (deg * Math.PI) / 180;
      this.turn = this.turnHeld;
      this.act = 1;
      this.rimClock = IMAGE.churn.rimPeriod / 2;   // the first picture's rim, as it is in the picture
    }
    this.dirty = true;
    this.kick(true);
  }

  /** The voice level 0..1, read once a frame while speaking. */
  setLevelSource(fn: (() => number) | null) { this.levelSource = fn; }

  /** Reduced motion: no movement at all (the host shows stills instead). */
  setReduced(on: boolean) { this.reduced = on; this.kick(true); }

  /** Stop the clock and draw only on request (tests and video drive it with frame()). */
  hold(on: boolean) {
    this.held = on;
    if (on && this.raf) { cancelAnimationFrame(this.raf); this.raf = 0; }
    if (!on) this.kick(true);
  }

  resize(cssW: number, cssH: number, dprIn?: number) {
    this.cssW = Math.max(1, cssW);
    this.cssH = Math.max(1, cssH);
    const raw = dprIn ?? this.opts.dpr ?? (typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1);
    this.dpr = Math.min(raw, IMAGE.dprCap);
    this.w = Math.max(1, Math.round(this.cssW * this.dpr));
    this.h = Math.max(1, Math.round(this.cssH * this.dpr));
    if (this.canvas.width !== this.w) this.canvas.width = this.w;
    if (this.canvas.height !== this.h) this.canvas.height = this.h;
    this.kick(true);
  }

  // ---------- the loop ----------

  kick(force = false) {
    if (this.destroyed || this.lost) return;
    if (force) this.dirty = true;
    if (!this.held && !this.raf && this.visible && this.onScreen) {
      this.last = 0;
      this.raf = requestAnimationFrame(this.tick);
    }
  }

  private onVisibility = () => {
    this.visible = document.visibilityState !== 'hidden';
    if (!this.visible && this.raf) { cancelAnimationFrame(this.raf); this.raf = 0; }
    this.kick();
  };

  /** The ball is turning, or about to (Thinking wanted and its water on the GPU), or coming to rest. */
  private turning(): boolean {
    if (this.turnHeld !== null || this.reduced) return false;
    return this.act > 0 || (this.thinking && this.churnReady);
  }

  private moving(): boolean {
    if (this.reduced) return false;
    return this.motion.active() || this.turning();
  }

  private tick = (now: number) => {
    this.raf = 0;
    if (this.destroyed || this.lost || !this.visible || !this.onScreen || this.held) return;
    const dtWall = this.last ? (now - this.last) / 1000 : 0;
    this.last = now;
    if (dtWall > 0) {
      this.fpsEma = this.fpsEma ? this.fpsEma * 0.92 + (1 / dtWall) * 0.08 : 1 / dtWall;
      this.frameEma = this.frameEma ? this.frameEma * 0.92 + dtWall * 1000 * 0.08 : dtWall * 1000;
    }
    this.frame(Math.min(dtWall, 1 / 15));
    if (this.moving() || this.dirty) this.raf = requestAnimationFrame(this.tick);
  };

  /**
   * Advance by dt seconds and draw (the loop calls it; tests and video call it
   * directly while held). Draws only when something moves or changed.
   */
  frame(dt: number) {
    this.clock += dt;
    if (this.levelSource) {
      let v = 0;
      try { v = this.levelSource() || 0; } catch { v = 0; }
      this.voice = v < 0 ? 0 : v > 1 ? 1 : v;
    }
    const m = this.motion;
    m.speaking = this.speaking && !this.reduced && !this.thinking;
    m.level = this.voice;
    const wasActive = m.active();
    const wasTurning = this.turning();
    if (!this.reduced) m.advance(dt);
    if (!m.active()) m.settle();
    if (!this.reduced) this.advanceTurn(dt);
    const moving = m.active() || this.turning();
    if (moving || this.dirty || wasActive || wasTurning || this.drewMoving) {
      this.draw();
      this.dirty = false;
      this.drewMoving = moving;
    }
  }

  /**
   * The turn. Thinking, the ball gathers speed over IMAGE.churn.in seconds
   * (its speed and, eased, the churning water's share rise with act) and
   * turns on at full speed. Back to rest it slows over IMAGE.churn.out
   * seconds so that the listening picture comes round exactly into place: if
   * the picture still shows, where it is now; if not, round ahead, where the
   * turn's last stretch will bring it.
   */
  private advanceTurn(dt: number) {
    const C = IMAGE.churn;
    if (this.turnHeld !== null) return;
    if (this.thinking && this.churnReady) {
      if (this.act <= 0) this.plateAt = this.turn;     // from rest: the listening picture is exactly in place
      this.settling = false;
      this.act = Math.min(1, this.act + dt / C.in);
      this.turn += C.spin * this.act * dt;
      this.rimClock += dt;
      if (this.turn > TAU && this.plateAt > TAU) { this.turn -= TAU; this.plateAt -= TAU; }
      return;
    }
    if (this.act <= 0) return;
    if (!this.settling) {
      // the turn left at speed C.spin x act falling to nothing over act x C.out seconds: C.spin x C.out x act^2 / 2
      if (ease(this.act) > 0.98) this.plateAt = this.turn + (C.spin * C.out * this.act * this.act) / 2;
      this.settleFrom = this.turn;
      this.settleAct = this.act;
      this.settling = true;
    }
    this.act = Math.max(0, this.act - dt / C.out);
    this.rimClock += dt;
    const k = this.act / this.settleAct;
    this.turn = this.plateAt + (this.settleFrom - this.plateAt) * k * k;
    if (this.act <= 0) { this.turn = this.plateAt; this.settling = false; }
  }

  /** Draw the current state (exactly the still picture when nothing moves). */
  draw() {
    const gl = this.gl;
    if (gl.isContextLost()) return;
    const c0 = performance.now();
    gl.viewport(0, 0, this.w, this.h);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    if (!this.loaded) return;

    const half = IMAGE.viewSpan / 2;
    const aspect = this.w / this.h;
    const hx = aspect >= 1 ? half * aspect : half;
    const hy = aspect >= 1 ? half : half / aspect;
    const pxR = (2 * hy) / this.h;           // R per device pixel
    const m = this.motion;
    const S = IMAGE.speak;
    const amt = m.amount;
    const still = !m.active();

    // ---- the water ----
    gl.disable(gl.BLEND);
    const P = this.plateProg;
    const u = P.u;
    gl.useProgram(P.p);
    gl.uniform2f(u.uHalf, hx, hy);
    gl.uniform1f(u.uPxR, pxR);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.plateTex);
    gl.uniform1i(u.uPlate, 0);
    gl.uniform1f(u.uSpan, PLATE.span);
    gl.uniform1f(u.uPlateBias, IMAGE.plateBias);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.logoTex);
    gl.uniform1i(u.uLogo, 1);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, this.detachTex);
    gl.uniform1i(u.uDetach, 2);
    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_CUBE_MAP, this.matTex);
    gl.uniform1i(u.uMat, 3);
    gl.activeTexture(gl.TEXTURE4);
    gl.bindTexture(gl.TEXTURE_2D, this.lightTex);
    gl.uniform1i(u.uLightC, 4);
    gl.activeTexture(gl.TEXTURE5);
    gl.bindTexture(gl.TEXTURE_2D, this.rimsTex);
    gl.uniform1i(u.uRims, 5);
    gl.activeTexture(gl.TEXTURE6);
    gl.bindTexture(gl.TEXTURE_2D, this.rampTex);
    gl.uniform1i(u.uRamp, 6);
    gl.uniform2f(u.uDetailLod, IMAGE.ridges.lod, IMAGE.burst.lod);
    gl.uniform1f(u.uRidgeGain, IMAGE.ridges.gain);
    const B = IMAGE.burst;
    gl.uniform4f(u.uSprayShape, B.speed, B.spread, B.fall, B.life);
    const k05 = this.speakingReady ? 1 : 0;   // keyframe 05's ridges and beads on the GPU

    // ---- Thinking: the churning water and the turn ----
    const C = IMAGE.churn;
    const churn = this.churnReady ? ease(this.act) : 0;
    gl.uniform1f(u.uChurn, churn);
    // the ball swells from the listening ball to the churning pictures' as Thinking comes in
    const BL = CHURN.ball;
    gl.uniform3f(u.uBall, BL[0] * churn, BL[1] * churn, 1 + (BL[2] - 1) * churn);
    gl.uniformMatrix3fv(u.uTurn, false, turnMatrix(-this.turn, this.turnM));
    gl.uniformMatrix3fv(u.uPlateTurn, false, turnMatrix(this.plateAt - this.turn, this.plateM));
    gl.uniform2f(u.uMatRange, CHURN.matRange[0], CHURN.matRange[1]);
    gl.uniform2f(u.uLightRange, CHURN.lightRange[0], CHURN.lightRange[1]);
    gl.uniform1f(u.uMatBias, C.matBias);
    gl.uniform1f(u.uLightSpan, CHURN.lightSpan);
    gl.uniform1f(u.uPlateLod, C.plateLod);
    const R = CHURN.rims;
    gl.uniform1f(u.uRimIn, C.rimInside);
    gl.uniform4f(u.uRimGeom, R.inner, R.outer, R.rows, R.rows + R.pad);
    gl.uniform2f(u.uRimSize, R.cols, (R.rows + R.pad) * RIM_BANDS);
    // the rims' two phases: each a picture's lips and spray, flung out from the rim and fading as the next rises
    const ph = this.rimClock / C.rimPeriod;
    const rimPhase = (p: number, offset: number): [number, number, number] => {
      const n = Math.floor(p);
      const f = p - n;
      const band = (((2 * n + offset) % RIM_BANDS) + RIM_BANDS) % RIM_BANDS;
      const s = Math.sin(Math.PI * f);
      return [band, C.rimSpread * (f - 0.5), s * s * C.rimGain];
    };
    const ra = rimPhase(ph, 0);
    const rb = rimPhase(ph + 0.5, 1);
    gl.uniform4f(u.uRimA, ra[0], ra[1], ra[2], 0);
    gl.uniform4f(u.uRimB, rb[0], rb[1], rb[2], 0);
    // the logo's glow belongs to the calm water; the churning pictures have their own light round it
    gl.uniform1f(u.uGlowW, 1 - churn);

    // ---- the logo, fixed in the middle of the ball ----
    const L = WATER.logo;
    if (this.emblem) {
      // the mark alone, centred, as tall as the lockup (lib/water's small spheres)
      const r = L.emblem;
      const hh = PLATE.logo.half[1];
      const hw = (hh * (r[2] - r[0])) / (r[3] - r[1]);
      gl.uniform4f(u.uLogoRect, 0, 0, hw, hh);
      gl.uniform4f(u.uLogoUV, r[0] / L.size[0], r[1] / L.size[1], r[2] / L.size[0], r[3] / L.size[1]);
      gl.uniform3f(u.uGlowCol, 0, 0, 0);
    } else {
      gl.uniform4f(u.uLogoRect, PLATE.logo.centre[0], PLATE.logo.centre[1], PLATE.logo.half[0], PLATE.logo.half[1]);
      gl.uniform4f(u.uLogoUV, PLATE.logo.uv[0], PLATE.logo.uv[1], PLATE.logo.uv[2], PLATE.logo.uv[3]);
      const G = IMAGE.logo.glow.colour;
      gl.uniform3f(u.uGlowCol, G[0], G[1], G[2]);
    }
    const G = IMAGE.logo.glow;
    const lod = (radiusR: number) => Math.max(0, Math.log2(2 * radiusR * this.logoTexels));
    gl.uniform3f(u.uGlowLod, lod(G.near), lod(G.far), G.nearWeight);
    const M = PLATE.logoColour.matrix;
    // column-major: column c holds the weights of input channel c
    gl.uniformMatrix3fv(u.uLogoM, false, [M[0][0], M[1][0], M[2][0], M[0][1], M[1][1], M[2][1], M[0][2], M[1][2], M[2][2]]);
    const O = PLATE.logoColour.offset;
    gl.uniform3f(u.uLogoO, O[0], O[1], O[2]);
    gl.uniform1f(u.uLogoRefract, IMAGE.logo.refract);

    // ---- the voice ----
    gl.uniform1f(u.uTime, m.t);
    if (still) {
      gl.uniform1f(u.uBreath, 0);
      gl.uniform3f(u.uModeA, 0, 0, 0);
      gl.uniform1f(u.uLens, 0);
      gl.uniform1f(u.uModeTilt, 0);
      gl.uniform1f(u.uRimLight, 0);
      gl.uniform1i(u.uBumpN, 0);
      gl.uniform1i(u.uRingN, 0);
      gl.uniform1f(u.uBroad, 0);
      gl.uniform1f(u.uCap, 0);
      gl.uniform1f(u.uFlow, 0);
      gl.uniform1f(u.uCaustic, 0);
      gl.uniform1f(u.uGlint, 0);
      gl.uniform4f(u.uRidge, 0, 0, 0, 0);
      gl.uniform1i(u.uSprayN, 0);
    } else {
      gl.uniform1f(u.uBreath, m.breath());
      gl.uniform3f(u.uModeA, m.modes[0].x, m.modes[1].x, m.modes[2].x);
      gl.uniform3f(u.uModeP, m.modes[0].phi, m.modes[1].phi, m.modes[2].phi);
      gl.uniform1f(u.uLens, m.swell());
      gl.uniform1f(u.uModeTilt, S.modeTilt);
      gl.uniform1f(u.uRimLight, S.rimLight);
      const nb = Math.min(8, m.bumps.length);
      const bumps = new Float32Array(32);
      for (let i = 0; i < nb; i++) {
        const b = m.bumps[i];
        bumps.set([b.th, b.amp, b.width, 0], i * 4);
      }
      gl.uniform4fv(u.uBumps, bumps);
      gl.uniform1i(u.uBumpN, nb);
      const RS = S.rings;
      const nr = Math.min(RS.max, m.rings.length);
      const rings = new Float32Array(24);
      for (let i = 0; i < nr; i++) {
        const g = m.rings[m.rings.length - 1 - i];
        const k = g.amp * ease(g.age / 0.06) * Math.exp(-g.age / 0.55);
        rings.set([g.age, RS.height * k, k * amt * k05, 0], i * 4);
      }
      gl.uniform4fv(u.uRings, rings);
      gl.uniform1i(u.uRingN, nr);
      gl.uniform3f(u.uRingShape, RS.speed, RS.width, RS.wavenumber);
      gl.uniform1f(u.uBroad, S.broad * m.slow * amt);
      gl.uniform1f(u.uCap, S.capillary * m.fast * amt);
      gl.uniform1f(u.uFlow, S.flow * m.slow * amt);
      gl.uniform1f(u.uCaustic, S.caustic * (0.6 * m.fast + 0.4 * m.slow) * amt);
      gl.uniform1f(u.uGlint, S.glint * Math.min(1, amt));
      const RG = IMAGE.ridges;
      gl.uniform4f(u.uRidge, RG.rings, RG.crests * m.slow * amt * k05, RG.rim * k05, RG.phrase * m.slow * amt * k05);
      const nb2 = k05 ? Math.min(6, m.bursts.length) : 0;
      const bursts = new Float32Array(24);
      for (let i = 0; i < nb2; i++) {
        const b = m.bursts[m.bursts.length - 1 - i];
        bursts.set([b.th, b.age, b.s * IMAGE.burst.gain, b.width], i * 4);
      }
      gl.uniform4fv(u.uSpray, bursts);
      gl.uniform1i(u.uSprayN, nb2);
    }
    gl.uniform1f(u.uRefr, S.refraction);
    gl.uniform2f(u.uLimb, S.limb[0], S.limb[1]);
    gl.uniform1f(u.uVis, 1);
    const [l1, l2] = IMAGE.lights;
    const h1 = halfVector(l1.dir);
    const h2 = halfVector(l2.dir);
    gl.uniform3f(u.uH1, h1[0], h1[1], h1[2]);
    gl.uniform3f(u.uH2, h2[0], h2[1], h2[2]);
    gl.uniform4f(u.uLightPow, l1.power, l1.gain, l2.power, l2.gain);
    gl.bindVertexArray(this.triVao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // ---- the drops ----
    const n = this.speakingReady ? this.fillDrops(pxR) : 0;
    if (n > 0) {
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      const D = this.dropProg;
      gl.useProgram(D.p);
      gl.uniform2f(D.u.uHalf, hx, hy);
      gl.uniform1f(D.u.uPxR, pxR);
      gl.uniform1f(D.u.uVis, 1);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.beadsTex);
      gl.uniform1i(D.u.uBeads, 0);
      const cells = PLATE.beads.cells;
      const nc = Math.min(12, cells.length);
      const cv = new Float32Array(48);
      const cr = new Float32Array(12);
      for (let i = 0; i < nc; i++) {
        const c = cells[i];
        cv.set([c[0], c[1], c[2], c[3]], i * 4);
        cr[i] = c[4];
      }
      gl.uniform4fv(D.u.uCells, cv);
      gl.uniform1fv(D.u.uCellR, cr);
      gl.uniform1i(D.u.uCellN, nc);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.dropBuf);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.dropData, 0, n * DROP_FLOATS);
      gl.bindVertexArray(this.dropVao);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n);
      gl.disable(gl.BLEND);
    }
    gl.bindVertexArray(null);
    const cpu = performance.now() - c0;
    this.cpuEma = this.cpuEma ? this.cpuEma * 0.9 + cpu * 0.1 : cpu;
  }

  /** The drops in the air, as instance data. Returns how many. */
  private fillDrops(pxR: number): number {
    const m = this.motion;
    const D = IMAGE.spill;
    let n = 0;
    for (const d of m.drops) {
      if (n >= D.max) break;
      const life = d.age / d.life;
      const out = 1 - ease((life - (1 - D.fade)) / D.fade);
      const dist = Math.hypot(d.x, d.y);
      const edge = 1 - ease((dist - D.edge[0]) / (D.edge[1] - D.edge[0]));
      const alpha = out * edge * ease(d.age / 0.04 + 0.5);
      if (alpha <= 1e-3) continue;
      const sp = Math.hypot(d.vx, d.vy);
      const r = Math.max(d.r, 0.7 * pxR);
      const o = n * DROP_FLOATS;
      this.dropData[o] = d.x;
      this.dropData[o + 1] = d.y;
      this.dropData[o + 2] = r;
      this.dropData[o + 3] = alpha * Math.min(1, d.r / (0.7 * pxR));   // a drop under a pixel keeps its light as transparency
      this.dropData[o + 4] = d.vx;
      this.dropData[o + 5] = d.vy;
      this.dropData[o + 6] = 1 + Math.min(sp * 0.07, 0.14);
      this.dropData[o + 7] = d.seed;
      n++;
    }
    return n;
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

  stats(): ImageWaterStats {
    if (!this.rendererName) {
      this.rendererName = 'WebGL2';
      try {
        const dbg = this.gl.getExtension('WEBGL_debug_renderer_info');
        if (dbg) this.rendererName = String(this.gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL));
      } catch { /* not exposed */ }
    }
    const m = this.motion;
    const C = IMAGE.churn;
    const turnDeg = (((this.turn * 180) / Math.PI) % 360 + 360) % 360;
    const slot = 360 / CHURN.order.length;
    return {
      width: this.w, height: this.h, dpr: this.dpr,
      fps: Math.round(this.fpsEma * 10) / 10, frameMs: Math.round(this.frameEma * 100) / 100, cpuMs: Math.round(this.cpuEma * 100) / 100,
      drawing: !!this.raf, speaking: this.speaking, thinking: this.thinking,
      amount: Math.round(m.amount * 1000) / 1000, voice: Math.round(this.voice * 1000) / 1000,
      syllables: m.syllables, drops: m.drops.length, rings: m.rings.length, bumps: m.bumps.length,
      churn: Math.round(ease(this.act) * 1000) / 1000,
      turn: Math.round(turnDeg * 10) / 10,
      spin: this.turnHeld !== null || this.settling ? 0 : Math.round(((C.spin * this.act * 180) / Math.PI) * 10) / 10,
      facing: CHURN.order[Math.round(turnDeg / slot) % CHURN.order.length],
      churnReady: this.churnReady,
      renderer: this.rendererName,
    };
  }

  /** The frame just drawn as a PNG (needs preserve, or call right after frame()). */
  snapshot(type = 'image/png', quality?: number): Promise<Blob> {
    return new Promise((resolve, reject) => {
      this.canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('image water: snapshot failed'))), type, quality);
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
    this.levelSource = null;
    const gl = this.gl;
    if (!gl.isContextLost()) {
      gl.deleteProgram(this.plateProg.p);
      gl.deleteProgram(this.dropProg.p);
      for (const t of [this.plateTex, this.logoTex, this.detachTex, this.beadsTex, this.matTex, this.lightTex, this.rampTex, this.rimsTex]) gl.deleteTexture(t);
      // Hand the context back now (browsers keep about 16).
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    }
  }
}
