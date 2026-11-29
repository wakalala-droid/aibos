// lib/water/image/config.ts
// The image water: the owner's own pictures are the water (29 Nov 2026).
//
// The owner: "Use the actual images themselves that I gave you ... when it's
// still listening, it should be still ... when it's talking, it should have
// some motion with the waves in the water, kinda spilling from it". Then, the
// same day: Thinking must be "the original shader from the images", all 16
// of them, "frame for frame, second for second", and the talking ball "a
// little more wobbly ... the edges ... look very still, almost like 2D. We
// need to make it look 3D, realistic sphere."
//
// So Listening is keyframe 01 of the handoff exactly (public/water/plate,
// built by scripts/water_plate.py), with the exact logo where the picture
// drew its own. Thinking is the sixteen keyframes themselves (public/water/seq,
// built by scripts/water_sequence.py), each shown at its own second, one
// moving onto the next (timeline.ts). Speaking moves whichever picture shows:
// the ball's rim wobbles in its own 2, 3 and 4 lobed modes while its middle
// stays (as a water ball does), its front swells and settles like a lens,
// waves run over it and bend the light inside, and water spills from the rim.
//
// Units as in lib/water: lengths in R (the ball's radius), seconds, radians,
// colours sRGB 0..1 (the picture is sRGB; this water works on it directly).

export const IMAGE = {
  /** The same framing as lib/water (WATER.scene.viewSpan) and its stills: +-1.55 R across the canvas. */
  viewSpan: 3.1,

  logo: {
    /**
     * The picture's logo glows into the water round it (measured: about
     * #0a3850 against #01283b water at its edge, gone 18 px out at the
     * picture's 445 px R). The plate has that glow lifted out with the old
     * logo; it is drawn here, with the exact logo, so it moves with the logo.
     */
    glow: {
      colour: [0.075, 0.13, 0.17] as const,
      /** Blur radii, in R: near the strokes and the soft tail. */
      near: 0.011,
      far: 0.03,
      nearWeight: 0.62,
    },
    /** How much of the waves' bending the logo takes: it sits inside the water, behind the surface. */
    refract: 0.3,
    /** The logo texture is drawn at most about 1R tall; this many texels to R is plenty and saves GPU memory. */
    texelsPerR: 1000,
  },

  /** One key light up and to the left, as the picture's highlights show, and a softer one above. */
  lights: [
    { dir: [-0.36, 0.56, 0.75] as const, power: 70, gain: 1 },
    { dir: [0.05, 0.86, 0.5] as const, power: 40, gain: 0.55 },
  ],

  speak: {
    /** Speaking comes in over 0.18 s and the water settles back to the still picture over 0.7 s. */
    on: 0.18,
    off: 0.7,
    /** Voice followers: syllables (fast) and phrases (slow), attack and release. */
    fast: [0.03, 0.12] as const,
    slow: [0.25, 0.8] as const,
    /** A syllable starts when the fast follower rises this far above the slow one (re-arms below `rearm`, or once it falls under `fall` of its peak). */
    onset: 0.08,
    rearm: 0.04,
    fall: 0.8,
    /** At most one syllable this often. */
    gap: 0.1,

    /** Breathing: the whole ball swells with the phrase and a little with each syllable (in R). */
    breath: { slow: 0.02, fast: 0.01 },
    /**
     * The ball's own wobble: a water ball's shape modes (2, 3 and 4 lobes)
     * as damped springs a syllable kicks. Frequency (Hz), damping ratio, the
     * kick per unit syllable (R/s) and how fast each mode's axis drifts
     * (rad/s). Each moves the rim by its height and the inside by rho^(n+1)
     * of it (a water ball's surface modes seen from the front), so the edge
     * wobbles while the middle, and the logo, stay. The kicks were 0.11,
     * 0.11 and 0.085 until the owner asked for a more wobbly, 3D edge.
     */
    modes: [
      { lobes: 2, hz: 1.35, damping: 0.16, kick: 0.26, drift: 0.32 },
      { lobes: 3, hz: 2.5, damping: 0.2, kick: 0.3, drift: -0.45 },
      { lobes: 4, hz: 3.9, damping: 0.24, kick: 0.28, drift: 0.6 },
    ],
    /**
     * The front of the ball swells toward the viewer and settles with each
     * syllable (a spring: Hz, damping, kick R/s) and a little with the phrase:
     * the water inside magnifies like a lens (by this much of R at its
     * strongest, half way out), while the logo, which sits in it, does not.
     */
    lens: { hz: 1.7, damping: 0.22, kick: 0.5, slow: 0.03 },
    /** The modes tilt the front surface: its slope bends the picture inside (most near the rim) and moves the glints. */
    modeTilt: 0.9,
    /** Where the rim bulges it curves more and catches more light: brighter by this much per unit curvature change. */
    rimLight: 0.55,

    /**
     * Waves over the surface, as heights (R): long ones with the phrase,
     * fine capillary ripples with each syllable. Their slope bends the
     * picture under them (refraction) and catches the light (glints).
     */
    broad: 0.009,
    capillary: 0.0017,
    /** The picture under a tilted surface shifts by this much of the slope (R per unit slope). */
    refraction: 0.55,
    /** Each syllable sends a ring of ripples from the front of the ball to its edge. */
    rings: { max: 6, height: 0.0024, speed: 1.65, width: 0.15, wavenumber: 26, life: 1.4 },
    /** Currents inside: the picture's light lines sway with the phrase (R). */
    flow: 0.016,
    /** The picture's light lines brighten where the waves focus light and dim where they spread it. */
    caustic: 0.5,
    /** Light caught by the moving surface (on top of the picture's own highlights). */
    glint: 0.9,
    /** The waves fade out over the last part of the ball before the rim, which moves only with the ball's shape. */
    limb: [0.9, 0.995] as const,
  },

  /**
   * Keyframe 05's fine wet ridges (the picture less its blurred self at mip
   * `lod`) show where the voice ruffles the water: on each syllable's ring,
   * on the long waves' crests and at the rim where water spills; a little
   * everywhere with the phrase. All of it as the water hands over to Thinking.
   */
  ridges: { lod: 3, gain: 1.7, rings: 1.2, crests: 0.6, rim: 1.2, phrase: 0.22 },

  /**
   * Spray: where water leaves, keyframe 05's own strands and beads round the
   * rim are thrown out, spreading, falling and fading. Speed (R/s), spread
   * (1/s), fall (R/s^2), life (s), width round the rim (rad), brightness, at
   * most `max`. A syllable that spills no drop may still throw spray (`alone`).
   */
  burst: { lod: 2.5, speed: 0.3, spread: 1.4, fall: 0.8, life: 0.95, width: [0.3, 0.55] as const, gain: 1.6, alone: 0.5, max: 6 },

  spill: {
    /** Seeded, so the same voice always spills the same way. */
    seed: 0x5917,
    max: 40,
    /** Gravity and air drag on drops (R/s^2, 1/s), y up. */
    gravity: 1.7,
    drag: 0.35,
    /** A syllable this strong may spill; the chance rises with strength to `chance`. */
    from: 0.28,
    chance: 0.85,
    /** A drop gathers on the rim (the rim bulges out) before it leaves, then the bulge springs back. */
    drop: { radius: [0.016, 0.034] as const, gather: [0.08, 0.14] as const, bulge: [0.035, 0.06] as const, speed: [0.35, 0.9] as const, life: [1.0, 1.6] as const },
    /** Drips form slowly at the bottom while it talks, and fall. */
    drip: { every: [1.4, 3.0] as const, radius: [0.026, 0.04] as const, gather: [0.3, 0.45] as const, bulge: [0.06, 0.085] as const, speed: 0.08, life: [1.3, 1.8] as const },
    /** Strong syllables throw a little fine spray. */
    spray: { from: 0.72, count: [2, 4] as const, radius: [0.006, 0.012] as const, speed: [0.8, 1.3] as const, life: [0.4, 0.65] as const },
    /** The rim bulge as a spring: Hz and damping ratio (it overshoots a little: water). */
    bulgeHz: 6,
    bulgeDamping: 0.35,
    /** Bulge width round the rim (rad). */
    bulgeWidth: [0.15, 0.22] as const,
    /** Drops fade out over this last share of their life, and near the canvas edge. */
    fade: 0.35,
    edge: [1.3, 1.5] as const,
    /** Fewer than this share of drops come from the lower half (gravity pulls the water down there). */
    low: 0.6,
  },

  /**
   * Thinking: the owner's keyframes in turn (timeline.ts). Seconds per step:
   * into Thinking 01 to 04, 04 to 05 and 05 to 06 (the film's 6, 7 and 8 s);
   * the loop 06 to 13 (the film's two seconds each); leaving it, to 14 (two),
   * 14 to 15 and 15 back to 01 (three each, the film's 24, 27 and 30 s);
   * turning back to Thinking from 14 or 15; the film's 16 back to 01.
   */
  sequence: {
    entry: [1, 1, 1] as const,
    loop: 2,
    leave: 2,
    calm: 3,
    settle: 3,
    rethink: 2,
    filmReturn: 3,
    /** Each keyframe's water streams along its own lines at this speed (R/s at the flow's full strength). */
    stream: 0.05,
    /**
     * Between two keyframes the light and shade (mip level `lod`) cross over
     * and the fine detail is kept at full strength (it would fade to 71% half
     * way in a plain crossfade); `corr` is how alike the two keyframes' detail
     * is once one has moved onto the other.
     */
    lod: 3.5,
    corr: 0.3,
    /** Mip bias for the keyframes' plates (R is 247 texels; the talk screen shows it in 180 to 480 px). */
    bias: -0.4,
    /** Where water moves, the keyframe's shading round the logo stays: at most this much brighter or darker. */
    shadeRatio: [0.4, 2.5] as const,
    /**
     * The water right round the logo (the pictures' dark, calmer pool) moves
     * this much of the rest (full again 0.22 R from the logo's box): what lies
     * under the logo in each keyframe is filled in, and should stay there.
     */
    calmCore: 0.3,
  },

  /**
   * Mip bias for the picture. The plate holds R in 376 texels and the talk
   * screen shows R in 181 to 242 pixels, so plain trilinear filtering blends
   * in the half-size level and softens the picture's fine light lines; -0.6
   * keeps it as crisp as the original without shimmer (it is a still picture).
   */
  plateBias: -0.6,
  /** Quality: the pixel ratio cap (the picture has R = 376 texels; past that, pixels add nothing). */
  dprCap: 2,
  /** Below this canvas size (CSS px) the mark is shown alone, as lib/water does (WATER.smallSize). */
  smallSize: 120,
  /** Simulation step (s): the motion is stepped at this rate whatever the frame rate. */
  step: 1 / 120,
} as const;
