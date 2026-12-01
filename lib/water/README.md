# The AI-BOS water sphere

The AI-BOS sphere as real water with the exact AI-BOS logo inside it, made of the owner's own pictures: the sixteen keyframes of the handoff brief (`AIBOS_WATER_SPHERE_HANDOFF.zip`, revision 1.2; a copy lives in `docs/water-sphere/handoff/` on the owner's machine). Review it at **/admin/design/water-sphere**.

Since 29 Nov 2026 one renderer draws it, `lib/water/image`. The owner asked for "the actual images themselves that I gave you", then for "the original shader from the images ... all 16 of them", and for the talking ball to be "a little more wobbly": its edges looked "very still, almost like 2D". The keyframes shown one after the other, each moving onto the next, were rejected outright the same day ("It's actually supposed to be a 3D ... render of water in that direction itself ... Use the very same textures from the images ... Make it as raspy as images"), so Thinking is a real ball turning in 3D, made of the pictures' own water. Never go back to playing the keyframes in turn.

- **Listening** is keyframe 01 exactly, still.
- **Speaking** moves keyframe 01 with AI-BOS's voice: the rim wobbles in a water ball's own 2, 3 and 4 lobed shapes while the middle stays, the front swells and settles like a lens, waves run over it and bend the picture inside, and water spills from the rim.
- **Thinking** is a ball of the owner's churning water turning in 3D: six of the keyframes are its water, each facing the viewer once a turn, turning about the line their bright bands run round, lit as they are lit.

The procedural water in `lib/water` (the files at its top level) drew Thinking until then. The app no longer runs it; it is kept as it was, at the end of this file.

## Where it runs

| Place | Size | What it shows |
| --- | --- | --- |
| Talk screen (`components/talk/TalkOverlay.tsx`) | 300 px box (220 px on a phone or a short window), alone on the brief's #03121D with only End | Live water: keyframe 01 still while AI-BOS listens, moving with its voice while it speaks, the churning ball turning while it thinks. Every talk opens it: the sphere, Home's Talk, the team scene, the chat's Talk |
| Guide sphere (`components/guide/GuideSphere.tsx`) | 56 px on a navy disc | The emblem still while it rests and behind the full screen; live water while AI-BOS shows something on the page during a talk |
| Team scene (`components/team/TeamScene.tsx`) | 56 px | The emblem still |

Only one sphere draws water at a time: behind the full screen the guide sphere is a picture. All three go through `components/talk/AibosSphere.tsx` (props `size`, `phase`, `voice`, `still`, `label`), which draws `components/water/WaterSphere.tsx` at 1.25 times its box, centred, so the water is 0.8 of the box (as the old glass was) and every bead lands inside the canvas. Phases map to three states: `thinking` is Thinking, `speaking` and `briefing` are Speaking, everything else is Listening (still: AI-BOS only listens). The live talk measures AI-BOS's real voice as it plays (`LiveGuide.level()`, an analyser on its audio) and passes it as `voice`; the browser's own voice cannot be measured, so there the water follows a voice's rhythm (about 4.6 syllables a second in phrases).

## Using it

```tsx
import WaterSphere from '@/components/water/WaterSphere';

<WaterSphere size={375} state="listening" />                    // keyframe 01, still
<WaterSphere size={375} state="speaking" voice={() => level} />  // moving with the voice, 0..1 a frame
<WaterSphere size={375} state="thinking" />                     // the churning ball, turning
<WaterSphere size={70} state="listening" still />               // a picture, no WebGL
```

`size` is the square canvas in CSS px. The water body is 64.5% of it; below 120 px the emblem shows alone (an exact UV crop of the artwork, never a redraw). The component:

- shows the still at once and fades to the live canvas once the water has drawn a frame with the logo;
- loads the renderer only when a live sphere mounts (`import('@/lib/water/image/engine')`), so a page of stills never downloads it;
- shows the stills instead with `still`, with `prefers-reduced-motion` (changing state in 250 ms), without WebGL 2, if the renderer fails to start or while a lost context is away;
- hands its WebGL context back on unmount (browsers keep about 16).

The engine on its own (`lib/water/image/engine.ts`, one per canvas):

```ts
const water = new ImageWater(canvas, { emblem: 'auto' });
await water.load();                  // keyframe 01 and the exact logo: it draws now, the rest follows
water.setThinking(true);             // the ball starts turning; false: it comes to rest on keyframe 01
water.setSpeaking(true);             // with setLevelSource(() => level), read once a frame
water.setTurn(144);                  // held, fully Thinking, turned 144 degrees (review page, stills); null lets it go
water.setReduced(true);
water.hold(true); water.frame(1 / 30);   // stills and video: step it by hand
await water.snapshot();              // PNG of the frame just drawn (made with { preserve: true })
water.stats();                       // fps, the turn and the keyframe facing the viewer, what is loaded, renderer
water.destroy();
```

Every setting is in `image/config.ts` (units: fractions of R, seconds, radians), each with the reason it has its value.

## Files

| File | What it holds |
| --- | --- |
| `image/config.ts` | Every setting: the logo's glow, the lights, the voice's motion (shape modes, lens, waves, rings, ridges, spray, spills) and the turn (speed, coming in and to rest, the rims) |
| `image/shaders.ts` | The water pass (the ball's shape, the waves, the churning ball, ridges, rim light, the logo, glints, spray) and the drops |
| `image/engine.ts` | WebGL 2 resources, loading in the order needed, the clock and the turn, pausing, context loss, stats and snapshots |
| `image/motion.ts` | The voice's motion: syllables and phrases, the shape modes and the lens as damped springs, rings, drops and spray, all seeded |
| `image/plate.ts`, `public/water/plate/` | Keyframe 01 (Listening) and keyframe 05's ridges and beads. Built by `scripts/water_plate.py`: do not edit by hand |
| `image/churn.ts`, `public/water/churn/` | The churning ball: its water round it (`material.webp`, a cube map), the light it is seen in (`light.png`), the pictures' colour scale and each picture's rim (`rims.webp`). Built by `scripts/water_material.py`: do not edit by hand |
| `components/water/WaterSphere.tsx` | The React element |
| `components/water/PictureReview.tsx` | The review page: the three states, Thinking turn by turn beside the keyframe facing the viewer, small sizes, the sixteen keyframes, the stills |
| `public/water/` | The logo, four stills (`sphere-*.webp`), the reference images (`reference/`) |
| `config.ts`, `shaders.ts`, `engine.ts`, `timeline.ts`, `timeline_30s.json`, `droplets.ts` | The procedural water (below). The app takes only the logo (its path and crops) and `smallSize` from `config.ts` |

## How the pictures become the water

Python with numpy, scipy and Pillow, from the `aibos` folder; about two minutes and six minutes on the owner's laptop (the second keeps the logos it finds in `--cache`, which saves a few minutes the next time):

```
python scripts/water_plate.py ../docs/water-sphere/handoff/animation/keyframes/01_00s_listening.png public/water/aibos-logo-original.png --detach ../docs/water-sphere/handoff/animation/keyframes/05_07s_detach.png
python -I scripts/water_material.py ../docs/water-sphere/handoff/animation/keyframes public/water/aibos-logo-original.png [--preview <dir>] [--cache <file.npz>]
```

- **One camera.** The generator kept the camera: every keyframe's ball sits on keyframe 01's rim circle (centre 620.5, 596.9; R 445.5 px). The churning ball is a little larger and lower (radius 1.063 R, its centre 0.051 R lower, measured from the pictures' own edges), so the ball swells to it as Thinking comes in.
- **Listening and Speaking** draw keyframe 01 (`public/water/plate/listening.webp`, 1024 px, 317 KB, its logo lifted out and the water under it filled smoothly) and keyframe 05's fine wet ridges and beads.
- **The churning water** is made of the six raspy churning keyframes (06 and 10 to 14; 07 to 09 are glassy, their mirror-like reflections belong to the camera, not the water):
  - *The light* it is seen in (the bright rim, the dark pool round the logo, the soft fall-off) is the same in all of them, since the camera and the lights never moved: their median, blurred. It stays with the viewer while the water turns.
  - *The colour* is one scale from navy through blue and cyan to white, set by brightness alone (it gives the pictures to 1 to 4% of their range), so the water is one number: its brightness over the light. Water carried into dimmer light stays blue, never grey.
  - *The axis* the ball turns about is the line the pictures' bright bands run round, fitted to their ridges, (-0.41, 0.91, 0.04): the front streams from lower left to upper right, as in the pictures.
  - *Round the ball*, unrolled about that axis, are four of them: 11 first (the Thinking still), then 12, 10 and 13, picked and ordered so the broad light carries on where one meets the next. Each faces the viewer once a turn and keeps its own fine water over its quarter of the ball; at its turn it fills the middle 71% of the ball's width, and there the ball is that picture (correlation 0.997 with keyframe 11 away from its logo; across the whole ball its brightness spread matches each picture's within 0.01 to 0.03). Where one gives way to the next the seam is cut where the two are most alike, through the dark gaps between strands, and only their broad light and shade (over 2 degrees) cross over, across 20 degrees. No two pictures' strands are ever blended: blending crossed them into a net.
  - *Under each logo* (a quarter of the ball's face) the broad light is carried across from either side along the strands, and fine water is quilted in over it from tiles of all six pictures' own fine water, each as lively as the water round about and cut in along its own least visible seam (Efros and Freeman's image quilting), so it is as raspy as the rest.
  - *The rims*: the six pictures' own lips, spray and beads, unrolled round the ball at about their own resolution. Inside the ball they fade in over its last 4.5%, so the ball's edge is the pictures' ragged edge.
- `public/water/churn/`: `material.webp` (the water round the ball as a cube map, six faces of 768 texels, grey; 1.0 MB), `light.png` (13 KB), `rims.webp` (2048 x 792, 1.4 MB). `lib/water/image/churn.ts` says where everything is and holds the colour scale. All generated: never edit them by hand.
- With `--preview <dir>` it also writes the ball at a few turns beside the pictures (`turns.jpg`), the ball unrolled, picture 11's strip with its logo filled, and the colour scale.

## What the states do

| State | What moves |
| --- | --- |
| Listening | Nothing: keyframe 01 exactly, drawn once |
| Speaking | The ball breathes with each phrase. Each syllable kicks its 2, 3 and 4 lobed shapes (damped springs): the rim wobbles, the inside by less the further in (a water ball's surface seen from the front), so the middle and the logo stay. The front swells toward the viewer and settles like a lens. The shapes tilt the surface, which bends the picture most near the rim and moves the glints, and the rim catches more light where it bulges. Waves run over the surface and bend the picture under them; each syllable sends a ring of keyframe 05's fine wet ridges from the front to the rim; drops gather on the rim and leave as keyframe 05's beads; spray is thrown out. It calms within about a second and a half of the voice stopping; once nothing moves the exact still is drawn and the loop stops |
| Thinking | A ball of the pictures' churning water turning in 3D about the line their bright bands run round, a turn every 12.6 s, each of its four pictures facing the viewer once a turn, one every 3.1 s. It gathers speed over 1.4 s as the churning water takes keyframe 01's ball from the rim inward (the spray leaves first, then the brightest strands form, as in the pictures) and the ball swells to the pictures' size; coming to rest, the middle calms first. The two are never shown at once. Round its edge each picture's own lips and spray rise and are flung out, the next rising as they go, every 1.8 s. When it stops it slows over 1.4 s and comes to rest with keyframe 01 exactly back in place. AI-BOS speaks over the turning ball. The logo stays still in the middle |

The motion is stepped at 1/120 s from a seeded generator, so the same voice always moves the water the same way (stills and video too). The handoff's 30-second film is no longer played (`film` and `setFilm` are gone): the keyframes are what the water is made of, never frames shown one after the other.

## Speed and loading

1 Dec 2026, the owner's laptop (Intel HD Graphics 620, ANGLE Direct3D 11, the Claude desktop app's Chromium, the pane in the background). GPU time per frame while Thinking, turning, with a one-pixel read after each so the GPU finished it:

| Canvas | Median | 90th percentile |
| --- | --- | --- |
| 540 px | 3.2 ms | 7.6 ms |
| 375 px (the talk screen's canvas) | 2.4 ms | 6.8 ms |

The churning water is sampled four times a pixel (each over half the pixel) with anisotropic filtering, so its fine strands stay sharp without shimmering, and toward the rim it stays sharp along the edge.

Loading, in the order it is needed: keyframe 01 and the logo (it draws), keyframe 05's ridges and beads (Speaking), then the churning water at low priority: `material.webp` (1.0 MB), `light.png` (13 KB) and `rims.webp` (1.4 MB). Until it has arrived, Thinking holds keyframe 01 still.

## The procedural water (`lib/water`, not in the app since 29 Nov 2026)

The brief's own renderer: rays traced through a displaced sphere to a studio and the logo plane. It drew Thinking from 17 to 29 Nov 2026, when the owner chose their own keyframes instead. It is kept as it was, with its review panel retired; what follows describes it.

### Its timing

- **Live states** (brief 9): entering Thinking, broad flow and surface ramp over 0.55 to 0.85 s, folds from 0.18 s, fine ridges and crests from 0.35 s; beads may leave from 0.55 s. Leaving, crests go first and the broad flow last (1.2 s); beads in the air are steered home within 1.1 s. Every change starts from wherever the water is, so quick toggles never jump.
- **The demonstration** (supplement): the JSON's 16 control keyframes are hit exactly. Beads leave only from 6.25 s, stop leaving at 24 s and are all home by 27 s (last one lands at 25.7 s). The repeat contract holds exactly: the frames at 8, 12, 16, 20 and 24 s are pixel-identical, so the four-second loop (12 to 16 s) has no seam.
- **Clocks**: Listening turns once every 8 s, Thinking once every 4 s; the clock pauses off screen and in a hidden tab; it never steps more than 1/15 s.

### Its quality tiers

| Tier | Used for | Mesh | Beads | Fine octaves | Pixel ratio cap |
| --- | --- | --- | --- | --- | --- |
| High | 260 px canvases and up | level 5, 20,480 triangles | 160 (128/24/8) | 3 | 2 |
| Medium | 120 to 260 px; two-core machines | level 4 | 96 | 2 | 1.5 |
| Low | under 120 px (the emblem) | level 4 | 48 | 1 | 2 |
| Export | stills and video | level 7 | 160 | 3 | 1 |

On `auto`, while frames run slower than 40 a second the pixel ratio steps down 15% at a time (never below 1). Beads and pixels go before the silhouette or the logo (brief 13). Level 5 matches level 6 at the silhouette even on a 780 px canvas and costs a quarter of the vertex work.

### Its speed, measured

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

Limits: 60 fps holds on this chip at the talk screen's usual size; at pixel ratio 2 auto quality steps down toward 1.7. Above about 800 px the chip slows sharply, so the review page kept its canvas at 520 px. Script time is about 0.2 ms a frame. Not measured: phones, other GPUs, Safari and Firefox.

### What it approximates

The keyframe PNGs were its appearance targets, not textures; its only texture is the logo. Where it departs from a physical or literal reading of the brief:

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
13. **The look.** Listening matched its references closely. Thinking matched the keyframes' darker interior (median colour and spread measured against keyframes 06 and 07) and their diagonal white-water bands, but it stayed glassier, with sparser spray, than the generated images: the brief's locked amplitude ranges and its rules against a fog shell or a glowing halo of spray held it back. That is why the owner chose their own keyframes.

### Its exports

Rendered frame by frame at exact times (frame n at n divided by the frame rate), on the export tier, 960 x 960 on the navy studio:

- `docs/water-sphere/exports/thinking-loop-4s-60fps.mp4`: 240 frames from 12 s (the frame at 16 s equals the one at 12 s, maximum pixel difference 0). A 720 px web copy is `public/water/thinking-loop-4s.mp4`.
- `docs/water-sphere/exports/demo-30s-30fps.mp4`: the 30-second demonstration, 900 frames at 0/30 to 899/30 s.
- `docs/water-sphere/exports/still-listening.png` (2 s) and `still-thinking.png` (10 s).
