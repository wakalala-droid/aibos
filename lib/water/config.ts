// lib/water/config.ts
// The AI-BOS water sphere: every setting in one named object.
//
// Units, everywhere in lib/water:
//   lengths   fractions of R, the undeformed sphere radius (R = 1 in the scene)
//   times     seconds
//   angles    radians
// The scene: world up is +Y, the fixed orthographic camera looks from +Z at
// the origin, the sphere's centre is the origin. Built from the handoff brief
// (docs/water-sphere/handoff/AIBOS_WATER_SPHERE_CLAUDE_DESIGN.md, revision 1.2)
// and its 30-second supplement; the numbers below are its starting values
// unless a comment says why they were tuned.

export type OrbState = 'listening' | 'thinking';
export type Quality = 'auto' | 'high' | 'medium' | 'low';
export type TierName = 'high' | 'medium' | 'low' | 'export';

export const WATER = {
  scene: {
    /** Square orthographic view span, in R (brief section 4: about 3.2R; 3.1 frames the body at 64.5% and leaves 0.1R past the 1.45R effects). */
    viewSpan: 3.1,
    /** Every crest, wisp and bead stays inside this radius (brief: 1.45R). */
    effectBound: 1.45,
    /** Midnight navy backdrop, sRGB (brief section 3). */
    backdrop: '#03121D',
  },

  optics: {
    /** Water near room temperature (brief 6.1). Fixed in every state. */
    ior: 1.333,
    /** ((1.333 - 1) / (1.333 + 1))^2, the normal-incidence reflectance. */
    f0: 0.0204,
    /** Very pale aqua attenuation (linear), reached after attenuationDistance. */
    attenuationColor: [0.80, 0.94, 0.97] as const,
    /** In R: long, so the water never turns into a blue solid (brief 6.2). */
    attenuationDistance: 8,
    /** Water highlights above this (linear) roll off softly; the logo is never compressed. */
    highlightKnee: 0.72,
    /**
     * White water: light caught by the capillary creases on the raised current
     * bands (finer than the normals can carry), pale aqua, at full Thinking.
     */
    whiteWater: 1.6,
    /** Aerated water on those bands scatters a little of the cyan surround (at full Thinking). */
    aeration: 1.3,
    /**
     * Churned Thinking water is turbid: this much of its transmitted image is
     * scattered away at full Thinking (more on the bands), so the deep water
     * between the white-water streams reads darker, as in the keyframes.
     */
    turbidity: 0.6,
    /** Restrained glow just outside the rim (linear), fading over about 0.15R. */
    halo: [0.0006, 0.017, 0.032] as const,
  },

  logo: {
    /** The exact supplied artwork, byte-identical to references/aibos-logo-original.png. */
    src: '/water/aibos-logo-original.png',
    /** Source pixels: 1992 x 2048 RGBA with its own transparency. */
    size: [1992, 2048] as const,
    /** Opaque bounds of the whole lockup in source pixels [x0, y0, x1, y1), measured from the alpha. */
    lockup: [7, 1, 1865, 1954] as const,
    /** The emblem alone (the wordmark starts at y 1564): a UV crop for small sizes, never a redraw. */
    emblem: [337, 1, 1656, 1391] as const,
    /** Depth of the logo plane inside the water (brief: +0.15R to +0.30R). */
    z: 0.22,
    /**
     * Half-height of the artwork in the water, in R. Seen through the front
     * surface (magnification about 1.24 at z 0.22, traced analytically) it
     * projects to a half-height of 0.48R: 48% of the diameter (brief: 45-52%).
     */
    halfHeight: 0.3925,
    /** Gentle studio light on the insert: top a little brighter than the foot. */
    light: 1.0,
    lightSlope: 0.05,
  },

  /** Soft legibility mask round the projected logo (brief 5.2). */
  mask: {
    /** Projected half extents of the lockup, in R, plus the 0.08-0.12R expansion. */
    halfExtents: [0.457 + 0.1, 0.48 + 0.1] as const,
    corner: 0.22,
    /** Feather width (brief: at least 0.15R). */
    feather: 0.2,
    /**
     * How much medium and fine detail are reduced inside it (brief: about
     * 50-70%); crests are removed. 0.8: at 0.7 the folds still bent the thin
     * letters. The white water's shading carries the texture there instead.
     */
    reduce: 0.8,
    /** The fine normal detail is reduced further there: its finest creases tore the thin letters. */
    reduceFine: 0.95,
  },

  /** The tilted vortex shared by water, crests, wisps and beads. */
  vortex: {
    /**
     * Rotation axis. Velocity is axis x position, so at the front (0,0,1) the
     * water moves along (1,1,0): lower left to upper right, round the back,
     * and home along the opposite flank and underside (brief 7.2, 8.2).
     */
    axis: [-1, 1, 0.18] as const,
  },

  /** Periodic clocks (supplement section 4). */
  clocks: {
    /** listeningPhase = 2 pi t / 8 */
    listeningPeriod: 8,
    /** thinkingPhase = 2 pi (t - 8) / 4 */
    thinkingPeriod: 4,
    thinkingOrigin: 8,
  },

  /** Endpoints of the 0..1 controls (timeline_30s.json control_semantics). */
  controls: {
    broad: [0.004, 0.035] as const,
    medium: [0.001, 0.012] as const,
    fine: [0.0004, 0.002] as const,
    crest: [0, 0.06] as const,
    bodyLimit: [0.01, 0.07] as const,
    /** Optional listening input adds at most this to the broad amplitude (brief 7.5). */
    inputBroad: 0.003,
    inputAttack: 0.1,
    inputRelease: 0.3,
  },

  /** Field shapes: spatial frequency per R in the vortex frame [across, across, along the axis]. */
  fields: {
    listening: {
      broad: [1.05, 1.05, 1.35] as const,
      medium: [2.5, 2.5, 3.1] as const,
      fine: [6.0, 6.0, 7.0] as const,
    },
    thinking: {
      /**
       * Stretched along the flow: two or three rolling bands. Slow round the
       * axis (the first two), quicker along it, so every layer streams with
       * the current like the reference's banded water.
       */
      broad: [0.4, 0.4, 2.0] as const,
      /** Ridged folds that ride on the broad flow. */
      medium: [1.0, 1.0, 3.4] as const,
      /** Capillary octaves (each doubles): long creases drawn out by the current, fibrous like the keyframes. */
      fine: [4.5, 4.5, 16.0] as const,
      /**
       * The white-water streams: a loose helix round the vortex axis, turning
       * with the flow, so they sweep diagonally and wrap the sphere as in the
       * Thinking keyframes. Pitch along the axis and half width, in R.
       */
      streams: { pitch: 0.62, width: 0.07 },
      /** How far the broad current shears the finer layers along the flow. */
      shearMedium: 0.42,
      shearFine: 0.3,
    },
    /**
     * Fine normal detail is stronger than the fine geometry (brief table:
     * "mostly normal detail"). Tuned down from 2.6: steeper creases scattered
     * every ray and the Thinking water went grey.
     */
    fineNormalBoost: 0.6,
    /** Smallest wavelength kept in normals, in pixels (filters one-pixel shimmer, brief 7.4). */
    minWavelengthPx: 3.0,
  },

  /** Seeded droplet pool (brief 8.1, supplement 5). */
  beads: {
    seed: 0x41b05,
    /** Each bead repeats every 4 s: 1.5-1.75 s airborne, the rest attached or submerged. */
    airborne: [1.5, 1.75] as const,
    radius: { tiny: [0.0015, 0.005], medium: [0.005, 0.012], large: [0.012, 0.022] } as const,
    /** Outward separation from the flowing surface (brief 0.025-0.14R). */
    peak: [0.03, 0.14] as const,
    /** Floating pause: the bead's speed along the current eases by this much mid-flight. */
    pause: [0.45, 0.72] as const,
    /** Spiral tilt toward a vortex pole: rises or descends. */
    tilt: [0.12, 0.55] as const,
    /**
     * Seconds a bead gathers on its crest before it leaves. Its merge (sinking
     * in, then the ripple) happens inside its airborne time (droplets.ts).
     */
    gather: 0.42,
    /** Minimum drawn radius in device pixels; smaller beads keep their energy (alpha) instead. */
    minPx: 0.8,
    /** Beads in front of the body are drawn lighter, so the water behind shows. */
    frontAlpha: 0.58,
    /**
     * The churning body's light as the beads see it (linear, at full
     * Thinking): rays from a bead that meet the sphere return this, so drops
     * beside the water carry its cyan rims and crescents.
     */
    bodyLight: [0.02, 0.16, 0.34] as const,
  },

  /** Exact schedule events of the 30-second demonstration (supplement 5). */
  demo: {
    duration: 30,
    gateOpen: 6.25,
    gateClose: 24,
  },

  /** Responsive interface ramps (brief section 9), seconds after the state request. */
  live: {
    enter: {
      broad: [0, 0.55], flow: [0, 0.55], surface: [0, 0.85],
      medium: [0.18, 0.7], fine: [0.35, 0.95], crest: [0.35, 1.0],
    },
    /** Beads may leave from this moment after entering Thinking. */
    gateDelay: 0.55,
    exit: {
      crest: [0, 0.6], fine: [0.25, 0.95], medium: [0.4, 1.1],
      broad: [0.5, 1.2], flow: [0.5, 1.2], surface: [0.5, 1.2],
    },
    /** Airborne beads are steered home within this (a hard one may take up to 1.4 s). */
    returnBy: 1.1,
  },

  /** Reduced motion: frozen water, a more ridged Thinking picture, no beads, 250 ms change. */
  reduced: {
    time: 9.1,
    change: 0.25,
    thinking: { surface: 0.6, broad: 0.65, medium: 0.75, fine: 0.7, crest: 0.3, flow: 1 },
  },

  /**
   * Quality tiers. Reduce beads and pixel ratio before the silhouette or the logo (brief 13).
   * Pools: high 160 (80/15/5), medium 96, low 48 (brief: around 40-64 when small).
   * Mesh: level 5 (10,242 vertices) matches level 6 at the silhouette even on a
   * 780 px canvas and costs a quarter of the vertex work (41 -> 24.5 ms per
   * Thinking frame there on an Intel HD 620); export keeps level 7.
   * The low tier serves small canvases, where pixels are cheap and the emblem
   * needs them, so it keeps a pixel ratio of up to 2; on slow machines auto
   * quality steps the ratio down toward 1 instead (engine.adapt).
   * Wisp segments overlap (spacing under their radius), so a wisp reads as one thin thread.
   */
  tiers: {
    high: { subdivisions: 5, beads: [128, 24, 8], wisps: 44, wispSegments: 14, neckSegments: 6, fineOctaves: 3, backNormals: true, dprCap: 2, beadScale: 1 },
    medium: { subdivisions: 4, beads: [76, 15, 5], wisps: 26, wispSegments: 10, neckSegments: 5, fineOctaves: 2, backNormals: true, dprCap: 1.5, beadScale: 1.15 },
    low: { subdivisions: 4, beads: [36, 8, 4], wisps: 10, wispSegments: 6, neckSegments: 3, fineOctaves: 1, backNormals: false, dprCap: 2, beadScale: 1.9 },
    export: { subdivisions: 7, beads: [128, 24, 8], wisps: 44, wispSegments: 14, neckSegments: 6, fineOctaves: 3, backNormals: true, dprCap: 1, beadScale: 1 },
  },
  /** Below this canvas size (CSS px) the emblem is shown alone and the low tier is used. */
  smallSize: 120,
  /** Below this the medium tier is used. */
  mediumSize: 260,
} as const;

export type Tier = (typeof WATER.tiers)[TierName];

/** The vortex axis, normalised. */
export function vortexAxis(): [number, number, number] {
  const [x, y, z] = WATER.vortex.axis;
  const l = Math.hypot(x, y, z);
  return [x / l, y / l, z / l];
}

/** sRGB hex to linear RGB. */
export function hexToLinear(hex: string): [number, number, number] {
  const n = parseInt(hex.replace('#', ''), 16);
  const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    const s = v / 255;
    return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return [c[0], c[1], c[2]];
}
