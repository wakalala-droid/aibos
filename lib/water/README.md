# The AI-BOS water sphere

The AI-BOS sphere as real water with the exact AI-BOS logo inside it, made of the owner's own pictures: the sixteen keyframes of the handoff brief (`AIBOS_WATER_SPHERE_HANDOFF.zip`, revision 1.2; a copy lives in `docs/water-sphere/handoff/` on the owner's machine). Review it at **/admin/design/water-sphere**.

Since 29 Nov 2026 one renderer draws it, `lib/water/image`. The owner asked for "the actual images themselves that I gave you", then for "the original shader from the images ... all 16 of them ... frame for frame, second for second", and for the talking ball to be "a little more wobbly": its edges looked "very still, almost like 2D".

- **Listening** is keyframe 01 exactly, still.
- **Speaking** moves whichever keyframe shows with AI-BOS's voice: the rim wobbles in a water ball's own 2, 3 and 4 lobed shapes while the middle stays, the front swells and settles like a lens, waves run over it and bend the picture inside, and water spills from the rim.
- **Thinking** is the keyframes themselves, in turn, each flowing into the next.

The procedural water in `lib/water` (the files at its top level) drew Thinking until then. The app no longer runs it; it is kept as it was, at the end of this file.

## Where it runs

| Place | Size | What it shows |
| --- | --- | --- |
| Talk screen (`components/talk/TalkOverlay.tsx`) | 300 px box (220 px on a phone or a short window), alone on the brief's #03121D with only End | Live water: keyframe 01 still while AI-BOS listens, moving with its voice while it speaks, the keyframes in turn while it thinks. Every talk opens it: the sphere, Home's Talk, the team scene, the chat's Talk |
| Guide sphere (`components/guide/GuideSphere.tsx`) | 56 px on a navy disc | The emblem still while it rests and behind the full screen; live water while AI-BOS shows something on the page during a talk |
| Team scene (`components/team/TeamScene.tsx`) | 56 px | The emblem still |

Only one sphere draws water at a time: behind the full screen the guide sphere is a picture. All three go through `components/talk/AibosSphere.tsx` (props `size`, `phase`, `voice`, `still`, `label`), which draws `components/water/WaterSphere.tsx` at 1.25 times its box, centred, so the water is 0.8 of the box (as the old glass was) and every bead lands inside the canvas. Phases map to three states: `thinking` is Thinking, `speaking` and `briefing` are Speaking, everything else is Listening (still: AI-BOS only listens). The live talk measures AI-BOS's real voice as it plays (`LiveGuide.level()`, an analyser on its audio) and passes it as `voice`; the browser's own voice cannot be measured, so there the water follows a voice's rhythm (about 4.6 syllables a second in phrases).

## Using it

```tsx
import WaterSphere from '@/components/water/WaterSphere';

<WaterSphere size={375} state="listening" />                    // keyframe 01, still
<WaterSphere size={375} state="speaking" voice={() => level} />  // moving with the voice, 0..1 a frame
<WaterSphere size={375} state="thinking" />                     // the keyframes in turn
<WaterSphere size={360} state="thinking" film />                // the owner's 30 seconds, playing (review page)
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
water.setThinking(true);             // the keyframes in turn, from wherever the water is
water.setSpeaking(true);             // with setLevelSource(() => level), read once a frame
water.setFilm(12.5, true);           // the 30 s film from 12.5 s, playing; setFilm(null) goes back to the states
water.setReduced(true);
water.hold(true); water.frame(1 / 30);   // stills and video: step it by hand
await water.snapshot();              // PNG of the frame just drawn (made with { preserve: true })
water.stats();                       // fps, the keyframes it is between, plates loaded, renderer
water.destroy();
```

Every setting is in `image/config.ts` (units: fractions of R, seconds, radians), each with the reason it has its value.

## Files

| File | What it holds |
| --- | --- |
| `image/config.ts` | Every setting: the logo's glow, the lights, the voice's motion (shape modes, lens, waves, rings, ridges, spray, spills) and the keyframes' timing and blending |
| `image/shaders.ts` | The water pass (the ball's shape, the waves, the keyframes' blend, ridges, rim light, the logo, glints, spray) and the drops |
| `image/engine.ts` | WebGL 2 resources, loading in the order needed, the clock, pausing, context loss, stats and snapshots |
| `image/timeline.ts` | Which two keyframes the water is between: the film second for second, and the app's steps into, round and out of Thinking |
| `image/motion.ts` | The voice's motion: syllables and phrases, the shape modes and the lens as damped springs, rings, drops and spray, all seeded |
| `image/plate.ts`, `public/water/plate/` | Keyframe 01 (Listening) and keyframe 05's ridges and beads. Built by `scripts/water_plate.py`: do not edit by hand |
| `image/sequence.ts`, `public/water/seq/` | The sixteen keyframes' plates, how each lit the water round its logo (`shade.png`) and how each streams and moves onto the next (`flows.png`). Built by `scripts/water_sequence.py`: do not edit by hand |
| `components/water/WaterSphere.tsx` | The React element |
| `components/water/PictureReview.tsx` | The review page: the three states, the 30 seconds with a scrubber, the sixteen keyframes, small sizes, the stills |
| `public/water/` | The logo, four stills (`sphere-*.webp`), the reference images (`reference/`) |
| `config.ts`, `shaders.ts`, `engine.ts`, `timeline.ts`, `timeline_30s.json`, `droplets.ts` | The procedural water (below). The app takes only the logo (its path and crops) and `smallSize` from `config.ts` |

## How the pictures become the water

Python with numpy, scipy and Pillow (and PyTorch for the flows), from the `aibos` folder; about two minutes and twenty minutes on the owner's laptop:

```
python scripts/water_plate.py ../docs/water-sphere/handoff/animation/keyframes/01_00s_listening.png public/water/aibos-logo-original.png --detach ../docs/water-sphere/handoff/animation/keyframes/05_07s_detach.png
python scripts/water_sequence.py ../docs/water-sphere/handoff/animation/keyframes public/water/aibos-logo-original.png
```

- **One camera.** The generator kept the camera: every keyframe's ball sits on keyframe 01's rim circle (centre 620.5, 596.9; R 445.5 px), so every plate is the same square, 1.36 R each way round the ball.
- **The logo.** Each keyframe's generated logo is found (the mark and the wordmark registered apart), lifted out, and the water under it filled in: calm keyframes with a smooth (harmonic) fill, churning ones by quilting the keyframe's own water into the hole, matched on its detail against the light, so the bands carry on under the logo. The picture's own light round the logo stays in the plate; the engine draws the exact artwork there, in the colour the picture gives it, with its glow.
- **Outside the ball** each plate holds the picture's light over its backdrop as cover, so over the talk screen's navy it is the picture again, spray and beads too.
- `public/water/seq/kf01.webp` to `kf16.webp`: 672 px, 100 to 210 KB each. Keyframe 01 itself is drawn from the 1024 px listening plate (`public/water/plate/listening.webp`, 317 KB).
- `shade.png` (64 KB): how each churning keyframe lit the water round its logo (darker near it, so the logo reads), as a ratio to the light expected there.
- `flows.png` (307 KB): each keyframe's own streaming, along its light lines round the brief's tilted vortex, and for each of the 28 pairs the water moves between, how the first keyframe's shapes move onto the second's (optical flow, measured halfway).

At rest each plate is within 1.1 to 1.8/255 (mean) of its picture outside the logo, and the engine draws each plate to within 0.4/255 of an exact resample of it (99th percentile 1.1/255): at its own second each keyframe is that keyframe.

## What the states do

| State | What moves |
| --- | --- |
| Listening | Nothing: keyframe 01 exactly, drawn once |
| Speaking | The ball breathes with each phrase. Each syllable kicks its 2, 3 and 4 lobed shapes (damped springs): the rim wobbles, the inside by less the further in (a water ball's surface seen from the front), so the middle and the logo stay. The front swells toward the viewer and settles like a lens. The shapes tilt the surface, which bends the picture most near the rim and moves the glints, and the rim catches more light where it bulges. Waves run over the surface and bend the picture under them; each syllable sends a ring of keyframe 05's fine wet ridges from the front to the rim; drops gather on the rim and leave as keyframe 05's beads; spray is thrown out. It calms within about a second and a half of the voice stopping; once nothing moves the exact still is drawn and the loop stops |
| Thinking | The keyframes in turn: 01 to 04, 05 and 06, a second each (the film's 6, 7 and 8 s), then 06 to 13 and back to 06, two seconds each, as long as it thinks. When it stops, the water finishes its step and goes to 14 (two seconds), 15 and 01 (three each). Thinking again on the way back turns it round (14 to 06, 15 to 04); an entry step no longer wanted runs backwards. AI-BOS speaks over whichever keyframe shows |

Between two keyframes:

- the first keyframe's shapes move onto the second's while each streams along its own lines (0.05 R a second);
- their light and shade cross over (mip level 3.5) while the fine detail keeps its full strength (a plain crossfade would fade it to 71% halfway), so frames between keyframes are as crisp as the keyframes;
- each keyframe's shading round the logo stays round the logo, and the dark pool round it moves 0.3 as much as the rest;
- the logo stays where it is.

The motion is stepped at 1/120 s from a seeded generator, so the same voice always moves the water the same way (stills and video too).

## The 30 seconds

`<WaterSphere film />` and `setFilm(t)` play the owner's own timeline: each keyframe exactly at its second (01 at 0 s, 02 at 3, 03 at 5, 04 at 6, 05 at 7, 06 at 8, then one every two seconds to 14 at 24, 15 at 27 and 16 at 30), the water moving from each to the next between them, then 16 back to 01 over 3 s so it loops (33 s).

Checked 29 Nov 2026: frames at each keyframe's second, 720 px, against the keyframe resized to the same framing: mean 3.5 to 7.5/255 outside the logo, and the plate resized the same way scores the same, so all of it is the resizing.

## Speed and loading

29 Nov 2026, the owner's laptop (Intel HD Graphics 620, ANGLE Direct3D 11, the Claude desktop app's Chromium, the pane in the background). GPU time per frame, with a one-pixel read after each so the GPU finished it:

| What | Canvas | Median | 90th percentile |
| --- | --- | --- | --- |
| The 30 s film | 720 px | 6.7 ms | 9.2 ms |
| Speaking | 540 px | 7.4 ms | 12 ms |
| Listening, Speaking and Thinking in turn (25 s) | 540 px | 5.3 ms | 7.6 ms |

Loading, in the order it is needed: keyframe 01 and the logo (it draws), keyframe 05's ridges and beads (Speaking), the flows and shading (370 KB), then keyframes 04 to 15 (2.1 MB in all), at low priority. Until a keyframe arrives Thinking waits on the one before. The review page's film loads all sixteen.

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
