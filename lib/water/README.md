# The AI-BOS water sphere

The AI-BOS sphere as real water: a WebGL 2 renderer with the exact AI-BOS logo inside the water, built to the handoff brief (`AIBOS_WATER_SPHERE_HANDOFF.zip`, revision 1.2; a copy lives in `docs/water-sphere/handoff/` on the owner's machine). Review it at **/admin/design/water-sphere**.

## Where it runs

| Place | Size | What it shows |
| --- | --- | --- |
| Talk screen (`components/talk/TalkOverlay.tsx`) | 300 px box (220 px on a phone or a short window), alone on the brief's #03121D with only End | Live water: Listening while AI-BOS listens or speaks, Thinking while it thinks. Every talk opens it: the sphere, Home's Talk, the team scene, the chat's Talk |
| Guide sphere (`components/guide/GuideSphere.tsx`) | 56 px on a navy disc | The emblem still while it rests and behind the full screen; live water while AI-BOS shows something on the page during a talk |
| Team scene (`components/team/TeamScene.tsx`) | 56 px | The emblem still |

Only one sphere draws water at a time: behind the full screen the guide sphere is a picture. All three go through `components/talk/AibosSphere.tsx` (props `size`, `phase`, `pulse`, `still`, `label`; the voice bars either side went on 29 Nov 2026), which draws `components/water/WaterSphere.tsx` at 1.25 times its box, centred, so the water is 0.8 of the box (as the old glass was) and every bead lands inside the canvas. Phases map to the two water states: `thinking` is Thinking, everything else is Listening. While AI-BOS speaks, its voice feeds the water's input level; each word heard gives a short stir.

## Using it

```tsx
import WaterSphere from '@/components/water/WaterSphere';

<WaterSphere size={375} state="thinking" />                 // live
<WaterSphere size={70} state="listening" still />           // a picture, no WebGL
<WaterSphere size={375} state="listening" input={() => micLevel} />
```

`size` is the square canvas in CSS px. The water body is 64.5% of it; below 120 px the emblem shows alone (an exact UV crop of the artwork, never a redraw). The component:

- shows the renderer's own still at once and fades to the live canvas once the water has drawn a frame with the logo;
- loads the renderer's code only when a live sphere mounts (`import('@/lib/water/engine')`), so a page of stills never downloads it;
- shows the stills instead with `still`, with `prefers-reduced-motion` (changing state in 250 ms), without WebGL 2, if the renderer fails to start or while a lost context is away;
- hands its WebGL context back on unmount (browsers keep about 16).

The engine on its own (`lib/water/engine.ts`, one per canvas):

```ts
const engine = new WaterEngine(canvas, { quality: 'auto', backdrop: 'none', halo: true, emblem: 'auto', state: 'listening' });
await engine.load();               // the exact logo, public/water/aibos-logo-original.png
engine.setState('thinking');       // live ramps from wherever the water is now
engine.setInput(0.4);              // or setInputSource(() => level), read once a frame
engine.setReduced(true);
engine.setDemo(true);              // the 30-second sequence; seek(t), play(on)
engine.renderAt(12.5);             // any moment, deterministically (stills, video)
await engine.snapshot();           // PNG of the frame just drawn
engine.stats();                    // fps, tier, canvas, beads in the air, renderer
engine.destroy();
```

Every setting is in `config.ts` (units: fractions of R, seconds, radians), each with the reason it has its value.

## Files

| File | What it holds |
| --- | --- |
| `config.ts` | Every setting: optics, logo placement, mask, vortex, clocks, control ranges, field shapes, beads, demo events, live ramps, reduced motion, quality tiers |
| `shaders.ts` | The surface field (noise layers, ridges, crests, helix streams, bead bumps), the analytic optics, the studio, the logo, the beads and wisps |
| `engine.ts` | WebGL 2 resources, the clock, pausing, auto quality, context loss, stats and snapshots |
| `timeline.ts`, `timeline_30s.json` | The 30-second demo read from the handoff's own JSON (monotone curves through its keyframes, exact gate events) and the live state ramps |
| `droplets.ts` | The seeded bead pool and wisps: gather, neck, flight, floating pause, return and merge, all on the one vortex |
| `components/water/WaterSphere.tsx` | The React element |
| `components/water/WaterReview.tsx` | The review page |
| `public/water/` | The logo, four stills (`sphere-*.webp`), the four-second loop, the reference images (`reference/`) |

## Timing

- **Live states** (brief 9): entering Thinking, broad flow and surface ramp over 0.55 to 0.85 s, folds from 0.18 s, fine ridges and crests from 0.35 s; beads may leave from 0.55 s. Leaving, crests go first and the broad flow last (1.2 s); beads in the air are steered home within 1.1 s. Every change starts from wherever the water is, so quick toggles never jump.
- **The demonstration** (supplement): the JSON's 16 control keyframes are hit exactly. Beads leave only from 6.25 s, stop leaving at 24 s and are all home by 27 s (last one lands at 25.7 s). The repeat contract holds exactly: the frames at 8, 12, 16, 20 and 24 s are pixel-identical, so the four-second loop (12 to 16 s) has no seam.
- **Clocks**: Listening turns once every 8 s, Thinking once every 4 s; the clock pauses off screen and in a hidden tab; it never steps more than 1/15 s.

## Quality

| Tier | Used for | Mesh | Beads | Fine octaves | Pixel ratio cap |
| --- | --- | --- | --- | --- | --- |
| High | 260 px canvases and up | level 5, 20,480 triangles | 160 (128/24/8) | 3 | 2 |
| Medium | 120 to 260 px; two-core machines | level 4 | 96 | 2 | 1.5 |
| Low | under 120 px (the emblem) | level 4 | 48 | 1 | 2 |
| Export | stills and video | level 7 | 160 | 3 | 1 |

On `auto`, while frames run slower than 40 a second the pixel ratio steps down 15% at a time (never below 1). Beads and pixels go before the silhouette or the logo (brief 13). Level 5 matches level 6 at the silhouette even on a 780 px canvas and costs a quarter of the vertex work.

## Speed, measured

29 Nov 2026, the owner's laptop: Intel Core i5-7300U, Intel HD Graphics 620 (ANGLE, Direct3D 11), 8 GB, Windows 11, the Claude desktop app's Chromium browser. Each figure is GPU time per frame: 30 to 90 frames drawn with a one-pixel read after each, so the GPU finished every frame. 16.7 ms is 60 frames a second. Repeat runs varied by about 20%; the browser pane was in the background.

| Where | Canvas | Tier | Thinking | Listening |
| --- | --- | --- | --- | --- |
| Talk screen, 300 px | 563 px (pixel ratio 1.5) | High | 15 ms | 12 ms |
| Talk screen, 300 px | 750 px (pixel ratio 2) | High | 23 ms | 18 ms |
| Talk screen on a phone, 220 px | 550 px (pixel ratio 2) | High | 20 ms | 11 ms |
| Review page, 520 px | 780 px (pixel ratio 1.5) | High | 24 ms | 17 ms |
| A 560 px canvas | 840 px (pixel ratio 1.5) | High | 38 ms | 20 ms |
| Guide sphere, 56 px | 140 px (pixel ratio 2) | Low | 5 ms | 4 ms |
| Two-core machines | 563 px (pixel ratio 1.5) | Medium | 17 ms | 12 ms |

Limits: 60 fps holds on this chip at the talk screen's usual size; at pixel ratio 2 auto quality steps down toward 1.7. Above about 800 px the chip slows sharply, so the review page keeps its canvas at 520 px. Script time is about 0.2 ms a frame. Not measured: phones, other GPUs, Safari and Firefox.

## Approximations

The keyframe PNGs are generated appearance targets, not video frames or textures; the only texture is the logo. Where the renderer departs from a physical or literal reading of the brief:

1. **Optics are analytic.** Rays are traced through the displaced sphere in the fragment shader (IOR 1.333, Fresnel, pale aqua attenuation) to a fixed procedural studio and the logo plane at +0.22R. There is no refraction capture buffer.
2. **Edge light.** The outermost sliver of the rim takes the cyan surround, as in the keyframes; a real ball is darker there.
3. **White water is shading.** In Thinking, the crease lines of the fine layer and strands inside the streams are lit pale aqua (`optics.whiteWater`, `aeration`); turbid water between them scatters part of the transmitted light away (`optics.turbidity`), so the deep water reads darker. None of it is geometry or foam particles.
4. **Helix streams.** The white-water streams follow a loose helix round the vortex axis that turns with the 4 s flow, warped by the broad current (`fields.thinking.streams`), to give the keyframes' diagonal bands.
5. **Near the logo.** Bright refracted light and white water roll off near the strokes (the artwork's alpha, blurred through its mip chain), so the letters stay readable.
6. **Mask slope.** The legibility mask fades the waves out round the logo, but its own slope is left out of the normals: it acted as a prism and showed duplicate pieces of the letters.
7. **Mask strength.** Medium and fine detail are reduced 80% over the logo (brief: about 50 to 70%) and the finest creases 95%: at 70% the folds still bent the thin letters.
8. **Bead light.** Tiny beads would be under a pixel: their rims and glints widen to about a pixel and take the body's cyan light (`beads.bodyLight`); under 0.8 device px a bead keeps its energy as transparency instead of size.
9. **Merging inside the budget.** Each bead touches down at 86% of its flight and its ripple ends inside the 1.75 s budget, which is what makes 8, 12, 16 and 20 s the same frame.
10. **Caustics.** The bright image of the studio seen through the ball stands in for caustics; the halo outside the rim is a restrained analytic glow, not bloom.
11. **Wisps** are chains of overlapping sprite segments on the crests, not crest meshes.
12. **Small canvases** keep a pixel ratio up to 2 (the brief suggests 1 to 1.25 for the lower-cost mode): they are cheap and the emblem needs the pixels. Slow machines get the lower ratio through auto quality instead.
13. **The look.** Listening matches its references closely. Thinking matches the keyframes' darker interior (median colour and spread measured against keyframes 06 and 07) and their diagonal white-water bands, but it stays glassier, with sparser spray, than the generated images: the brief's locked amplitude ranges and its rules against a fog shell or a glowing halo of spray hold it back.

## Exports

Rendered by this renderer, frame by frame at exact times (frame n at n divided by the frame rate), on the export tier, 960 x 960 on the navy studio:

- `docs/water-sphere/exports/thinking-loop-4s-60fps.mp4`: 240 frames from 12 s (the frame at 16 s equals the one at 12 s, maximum pixel difference 0). A 720 px web copy is `public/water/thinking-loop-4s.mp4`.
- `docs/water-sphere/exports/demo-30s-30fps.mp4`: the 30-second demonstration, 900 frames at 0/30 to 899/30 s.
- `docs/water-sphere/exports/still-listening.png` (2 s) and `still-thinking.png` (10 s).
- `public/water/sphere-*.webp`: the app's stills, transparent: Listening at 0 s and the reduced-motion Thinking picture, lockup (768 px) and emblem (192 px).
