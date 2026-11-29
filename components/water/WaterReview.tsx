'use client';

// components/water/WaterReview.tsx
// /admin/design/water-sphere: the water sphere beside every reference the
// handoff gave (docs/water-sphere/handoff, revision 1.2), with its controls,
// the 30-second demonstration, the small sizes, the measured speed and the
// exports. Admin only, by placement. No business data.

import { useEffect, useRef, useState } from 'react';
import { Panel } from '@/components/kit';
import { Facts, Fact, Note, Segmented } from '@/components/hospitality/kit';
import WaterSphere from '@/components/water/WaterSphere';
import type { OrbState, Quality } from '@/lib/water/config';
import type { EngineStats, WaterEngine } from '@/lib/water/engine';

const REF = '/water/reference';

/** The sixteen keyframes (animation/KEYFRAME_INDEX.md), each an appearance target at its time. */
const KEYFRAMES = [
  { t: 0, file: '01_00s_listening', what: 'Opening calm Listening' },
  { t: 3, file: '02_03s_listening', what: 'Calm Listening hold' },
  { t: 5, file: '03_05s_gather', what: 'Last calm frame; the change begins' },
  { t: 6, file: '04_06s_ridges', what: 'Waves build, early ridges' },
  { t: 7, file: '05_07s_detach', what: 'Fine ridges, the first beads leave all round' },
  { t: 8, file: '06_08s_thinking', what: 'Thinking established, vortex phase zero' },
  { t: 10, file: '07_10s_thinking', what: 'Half a cycle; spray at the sides and below' },
  { t: 12, file: '08_12s_thinking', what: 'The cycle returns to phase zero' },
  { t: 14, file: '09_14s_thinking', what: 'Half a cycle; the return flow descends' },
  { t: 16, file: '10_16s_thinking', what: 'The cycle returns; crests release' },
  { t: 18, file: '11_18s_thinking', what: 'Half a cycle; beads hover and come home' },
  { t: 20, file: '12_20s_thinking', what: 'The cycle returns; it keeps circulating' },
  { t: 22, file: '13_22s_thinking', what: 'The last sustained half cycle' },
  { t: 24, file: '14_24s_return', what: 'Asked to stop: full water, beads heading home' },
  { t: 27, file: '15_27s_settled', what: 'Settled back into calm Listening' },
  { t: 30, file: '16_30s_listening', what: 'Closing calm Listening hold' },
];

function nearestKeyframe(t: number) {
  let best = 0;
  for (let i = 1; i < KEYFRAMES.length; i++) if (Math.abs(KEYFRAMES[i].t - t) < Math.abs(KEYFRAMES[best].t - t)) best = i;
  return best;
}

/** What the 30 seconds are doing at t (supplement section 3). */
function demoPhase(t: number) {
  if (t < 5) return 'calm Listening';
  if (t < 8) return 'building into Thinking';
  if (t < 24) return 'sustained Thinking';
  if (t < 27) return 'settling back to Listening';
  return 'calm Listening';
}

/**
 * Measured on 29 Nov 2026 on the owner's laptop: Intel Core i5-7300U with
 * Intel HD Graphics 620 (ANGLE, Direct3D 11), 8 GB, Windows 11, the desktop
 * app's Chromium browser. GPU time per frame: 30 to 90 frames drawn with a
 * one-pixel read after each, so the GPU has finished every frame (not tied
 * to the screen's refresh). Repeat runs varied by about 20%.
 */
const SPEED = [
  { where: 'Talk screen, 300 px sphere', canvas: '563 px (pixel ratio 1.5)', tier: 'High', thinking: '15 ms', listening: '12 ms' },
  { where: 'Talk screen, 300 px sphere', canvas: '750 px (pixel ratio 2)', tier: 'High', thinking: '23 ms', listening: '18 ms' },
  { where: 'Talk screen on a phone, 220 px', canvas: '550 px (pixel ratio 2)', tier: 'High', thinking: '20 ms', listening: '11 ms' },
  { where: 'This page, 520 px canvas', canvas: '780 px (pixel ratio 1.5)', tier: 'High', thinking: '24 ms', listening: '17 ms' },
  { where: 'A 560 px canvas', canvas: '840 px (pixel ratio 1.5)', tier: 'High', thinking: '38 ms', listening: '20 ms' },
  { where: 'The guide sphere, 56 px', canvas: '140 px (pixel ratio 2)', tier: 'Low', thinking: '5 ms', listening: '4 ms' },
  { where: 'Two-core machines', canvas: '563 px (pixel ratio 1.5)', tier: 'Medium', thinking: '17 ms', listening: '12 ms' },
];

type Mode = 'demo' | 'live';
type Settings = { mode: Mode; state: OrbState; reduced: boolean; level: number; checker: boolean; yaw: number; playing: boolean; loop: boolean; t: number };

export default function WaterReview() {
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const eng = useRef<WaterEngine | null>(null);
  const dragging = useRef(false);

  const [quality, setQuality] = useState<Quality>('auto');
  const [mode, setMode] = useState<Mode>('demo');
  const [state, setState] = useState<OrbState>('listening');
  const [reduced, setReduced] = useState(false);
  const [level, setLevel] = useState(0);
  const [checker, setChecker] = useState(false);
  const [yaw, setYaw] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [loop, setLoop] = useState(true);
  const [t, setT] = useState(0);
  const [shown, setShown] = useState<OrbState>('listening');
  const [stats, setStats] = useState<EngineStats | null>(null);
  const [error, setError] = useState<string | null>(null);

  // The settings as they are now, for a fresh engine (a quality change starts one).
  const S = useRef<Settings>({ mode, state, reduced, level, checker, yaw, playing, loop, t });
  S.current = { mode, state, reduced, level, checker, yaw, playing, loop, t };

  useEffect(() => {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) { setReduced(true); setPlaying(false); }
  }, []);

  // The canvas box's width: the engine starts once the box is laid out (its
  // quality tier comes from that size) and follows it after.
  const [boxW, setBoxW] = useState(0);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    setBoxW(el.clientWidth);
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => setBoxW(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const laidOut = boxW > 0;
  useEffect(() => { if (boxW > 0) eng.current?.resize(boxW, boxW); }, [boxW]);

  useEffect(() => {
    if (!laidOut) return;
    let cancelled = false;
    let made: WaterEngine | null = null;
    import('@/lib/water/engine')
      .then(({ WaterEngine }) => {
        const el = canvas.current;
        if (cancelled || !el) return;
        if (!WaterEngine.supported()) {
          setError('This browser has no WebGL 2, so the water cannot run here. Everywhere else the app shows the still pictures instead.');
          return;
        }
        const s = S.current;
        made = new WaterEngine(el, { quality, backdrop: 'navy', halo: true, emblem: 'auto', state: s.state, reducedMotion: s.reduced });
        eng.current = made;
        made.onState(setShown);
        if (s.mode === 'demo') { made.setDemo(true, s.loop); made.seek(s.t); made.play(s.playing); }
        made.setInput(s.level);
        made.setChecker(s.checker);
        made.setInspect(s.yaw, 0);
        return made.load();
      })
      .catch((err) => { if (!cancelled) setError(`The water did not start: ${err instanceof Error ? err.message : String(err)}`); });
    return () => {
      cancelled = true;
      made?.destroy();
      if (eng.current === made) eng.current = null;
    };
  }, [quality, laidOut]);

  // Read the clock and the numbers four times a second.
  useEffect(() => {
    const id = window.setInterval(() => {
      const e = eng.current;
      if (!e) return;
      setStats(e.stats());
      if (!dragging.current) setT(e.t);
      setPlaying(e.isPlaying);
    }, 250);
    return () => window.clearInterval(id);
  }, []);

  const pickMode = (m: Mode) => {
    setMode(m);
    const e = eng.current;
    if (!e) return;
    if (m === 'demo') { e.setDemo(true, loop); e.play(true); setPlaying(true); }
    else { e.setDemo(false); e.setState(state); e.play(true); setPlaying(true); }
  };
  const pickState = (s: OrbState) => { setState(s); eng.current?.setState(s); };
  const pickReduced = (r: boolean) => { setReduced(r); eng.current?.setReduced(r); };
  const pickChecker = (c: boolean) => { setChecker(c); eng.current?.setChecker(c); };
  const seek = (v: number) => { setT(v); eng.current?.seek(v); };
  const togglePlay = () => {
    const e = eng.current;
    if (!e) return;
    if (!e.isPlaying && e.t >= 30) e.seek(0);
    e.play(!e.isPlaying);
    setPlaying(e.isPlaying);
  };
  const showKeyframe = (i: number) => {
    const e = eng.current;
    setMode('demo');
    setT(KEYFRAMES[i].t);
    setPlaying(false);
    if (!e) return;
    e.setDemo(true, loop);
    e.play(false);
    e.seek(KEYFRAMES[i].t);
    box.current?.scrollIntoView({ block: 'center', behavior: reduced ? 'auto' : 'smooth' });
  };
  const saveFrame = async () => {
    const e = eng.current;
    if (!e) return;
    e.renderAt(e.t);
    const blob = await e.snapshot();
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `aibos-water-${mode === 'demo' ? `${e.t.toFixed(2)}s` : shown}.png`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };

  const k = nearestKeyframe(t);
  const word = shown === 'thinking' ? 'Thinking' : 'Listening';

  return (
    <div className="ws-page">
      <Panel title="The renderer, live">
        {error && <Note tone="bad">{error}</Note>}
        <div className="ws-stage">
          <div className="ws-main">
            <div ref={box} className="ws-view">
              <canvas ref={canvas} aria-label={`The AI-BOS water sphere, ${word}`} role="img" />
            </div>
            <p className="rs-text ws-live" aria-live="polite">The water is {word}.{reduced ? ' Reduced motion: one still picture per state.' : ''}</p>
            {mode === 'demo' && (
              <div className="ws-time">
                <button type="button" className="rs-btn is-dark is-sm" onClick={togglePlay}>{playing ? 'Pause' : 'Play'}</button>
                <label className="ws-range-label" htmlFor="ws-time">
                  <span>{t.toFixed(2)} s, {demoPhase(t)}</span>
                  <input id="ws-time" className="ws-range" type="range" min={0} max={30} step={0.01} value={t}
                    onPointerDown={() => { dragging.current = true; }} onPointerUp={() => { dragging.current = false; }}
                    onBlur={() => { dragging.current = false; }}
                    onChange={(e) => seek(Number(e.target.value))} />
                </label>
                <label className="ws-check" htmlFor="ws-loop">
                  <input id="ws-loop" type="checkbox" checked={loop}
                    onChange={(e) => { setLoop(e.target.checked); const en = eng.current; if (en) { const now = en.t, on = en.isPlaying; en.setDemo(true, e.target.checked); en.seek(now); en.play(on); } }} />
                  Start again at the end
                </label>
              </div>
            )}
          </div>

          <div className="ws-side">
            {mode === 'demo' && (
              <figure className="ws-fig">
                {/* eslint-disable-next-line @next/next/no-img-element -- a handoff reference, shown as given */}
                <img src={`${REF}/${KEYFRAMES[k].file}.webp`} alt={`Reference ${String(k + 1).padStart(2, '0')} at ${KEYFRAMES[k].t} seconds`} width={900} height={900} />
                <figcaption>Nearest reference: {String(k + 1).padStart(2, '0')} at {KEYFRAMES[k].t} s. {KEYFRAMES[k].what}.</figcaption>
              </figure>
            )}
            <div className="ws-controls">
              <div>
                <p className="ws-label" id="ws-drive">What drives it</p>
                <Segmented label="What drives it" value={mode} onChange={pickMode}
                  options={[{ value: 'demo', label: '30-second demo' }, { value: 'live', label: 'Live states' }]} />
              </div>
              {mode === 'live' && (
                <>
                  <div>
                    <p className="ws-label">State</p>
                    <Segmented label="State" value={state} onChange={pickState}
                      options={[{ value: 'listening', label: 'Listening' }, { value: 'thinking', label: 'Thinking' }]} />
                  </div>
                  <label className="ws-range-label" htmlFor="ws-level">
                    <span className="ws-label">Voice level, Listening only: {Math.round(level * 100)}%</span>
                    <input id="ws-level" className="ws-range" type="range" min={0} max={1} step={0.01} value={level}
                      onChange={(e) => { const v = Number(e.target.value); setLevel(v); eng.current?.setInput(v); }} />
                  </label>
                </>
              )}
              <div>
                <p className="ws-label">Quality</p>
                <Segmented label="Quality" value={quality} onChange={setQuality}
                  options={[{ value: 'auto', label: 'Auto' }, { value: 'high', label: 'High' }, { value: 'medium', label: 'Medium' }, { value: 'low', label: 'Low' }]} />
              </div>
              <div>
                <p className="ws-label">Motion</p>
                <Segmented label="Motion" value={reduced ? 'reduced' : 'full'} onChange={(v) => pickReduced(v === 'reduced')}
                  options={[{ value: 'full', label: 'Full' }, { value: 'reduced', label: 'Reduced' }]} />
              </div>
              <div>
                <p className="ws-label">Behind the water</p>
                <Segmented label="Behind the water" value={checker ? 'check' : 'studio'} onChange={(v) => pickChecker(v === 'check')}
                  options={[{ value: 'studio', label: 'Navy studio' }, { value: 'check', label: 'Checkerboard' }]} />
              </div>
              <label className="ws-range-label" htmlFor="ws-yaw">
                <span className="ws-label">Turn the camera: {yaw} degrees</span>
                <input id="ws-yaw" className="ws-range" type="range" min={-20} max={20} step={1} value={yaw}
                  onChange={(e) => { const v = Number(e.target.value); setYaw(v); eng.current?.setInspect(v, 0); }} />
              </label>
              <button type="button" className="rs-btn is-quiet is-sm" onClick={saveFrame}>Save this frame as a picture</button>
            </div>
          </div>
        </div>
      </Panel>

      <Panel title="What the renderer is doing">
        {stats ? (
          <Facts>
            <Fact label="Frames a second" value={stats.fps ? stats.fps.toFixed(0) : 'Paused'} hint={stats.frameMs ? `${stats.frameMs.toFixed(1)} ms between frames` : undefined} />
            <Fact label="Quality tier" value={stats.tier[0].toUpperCase() + stats.tier.slice(1)} hint={`${stats.triangles.toLocaleString()} triangles`} />
            <Fact label="Canvas" value={`${stats.width} x ${stats.height} px`} hint={`Pixel ratio ${stats.dpr.toFixed(2)}`} />
            <Fact label="Beads in the air" value={`${stats.airborne} of ${stats.beads}`} hint={`${stats.detached} clear of the water`} />
            <Fact label="Script time a frame" value={`${stats.cpuMs.toFixed(2)} ms`} />
            <Fact label="Graphics" value={stats.renderer} />
          </Facts>
        ) : <p className="rs-text is-quiet">Starting the water.</p>}
        <p className="rs-text is-quiet ws-gap">The demonstration runs the handoff&apos;s own timeline: beads leave only after 6.25 s, stop leaving at 24 s and are all home by 27 s. The pictures at 8, 12, 16 and 20 s are the same frame; the four-second loop is cut from 12 to 16 s.</p>
      </Panel>

      <Panel title="Small sizes">
        <p className="rs-text">The same water at the sizes the app uses. Below 120 px the emblem shows alone (an exact crop of the artwork), with fewer, larger beads. These follow the state above.</p>
        <div className="ws-small">
          {[{ s: 70, what: 'The guide sphere (56 px button)' }, { s: 120, what: '120 px' }, { s: 200, what: '200 px' }].map((x) => (
            <figure key={x.s} className="ws-small-item">
              <WaterSphere size={x.s} state={shown} label={`Water sphere at ${x.s} px, ${word}`} />
              <figcaption>{x.what}</figcaption>
            </figure>
          ))}
          <figure className="ws-small-item">
            <WaterSphere size={70} state={shown} still label={`Still picture at 70 px, ${word}`} />
            <figcaption>The still a resting button shows</figcaption>
          </figure>
        </div>
      </Panel>

      <Panel title="The sixteen references">
        <p className="rs-text">Appearance targets for the 30 seconds, generated separately, not video frames. Tap one to show the renderer at that moment.</p>
        <div className="ws-grid">
          {KEYFRAMES.map((f, i) => (
            <figure key={f.file} className={`ws-fig${mode === 'demo' && i === k ? ' is-now' : ''}`}>
              <button type="button" className="ws-fig-btn" onClick={() => showKeyframe(i)} aria-label={`Show the renderer at ${f.t} seconds`}>
                {/* eslint-disable-next-line @next/next/no-img-element -- a handoff reference, shown as given */}
                <img src={`${REF}/${f.file}.webp`} alt="" width={900} height={900} loading="lazy" decoding="async" />
              </button>
              <figcaption><strong>{String(i + 1).padStart(2, '0')} at {f.t} s.</strong> {f.what}.</figcaption>
            </figure>
          ))}
        </div>
      </Panel>

      <Panel title="Source images">
        <p className="rs-text">The original artwork and photographs, unchanged, with the current comparison board. The renderer samples this exact logo file inside the water.</p>
        <div className="ws-grid is-wide">
          <figure className="ws-fig">
            {/* eslint-disable-next-line @next/next/no-img-element -- the exact production artwork */}
            <img src="/water/aibos-logo-original.png" alt="The original AI-BOS logo" width={1992} height={2048} className="is-logo" loading="lazy" />
            <figcaption><strong>The original logo.</strong> 1992 x 2048 with its own transparency, byte for byte the handoff&apos;s file.</figcaption>
          </figure>
          <figure className="ws-fig">
            {/* eslint-disable-next-line @next/next/no-img-element -- a handoff reference, shown as given */}
            <img src={`${REF}/listening-water-reference.webp`} alt="The original Listening water photograph" width={736} height={1641} loading="lazy" />
            <figcaption><strong>Listening water.</strong> The original photograph.</figcaption>
          </figure>
          <figure className="ws-fig">
            {/* eslint-disable-next-line @next/next/no-img-element -- a handoff reference, shown as given */}
            <img src={`${REF}/thinking-water-reference.webp`} alt="The original Thinking water photograph" width={735} height={733} loading="lazy" />
            <figcaption><strong>Thinking water.</strong> The third original photograph: the wet raspiness to match.</figcaption>
          </figure>
          <figure className="ws-fig is-span">
            {/* eslint-disable-next-line @next/next/no-img-element -- a handoff reference, shown as given */}
            <img src={`${REF}/concept-01-listening-and-thinking-revised.webp`} alt="The current Listening and Thinking comparison board" width={1400} height={700} loading="lazy" />
            <figcaption><strong>The current comparison.</strong> Revision 1.2, the principal appearance reference.</figcaption>
          </figure>
        </div>
      </Panel>

      <Panel title="Archive, historical">
        <Note tone="warn">Historical. These two boards came before the all-around droplets and the vortex revision. They do not override the current brief.</Note>
        <div className="ws-grid is-wide ws-gap">
          <figure className="ws-fig is-span">
            {/* eslint-disable-next-line @next/next/no-img-element -- a handoff reference, shown as given */}
            <img src={`${REF}/archive-01-listening-and-thinking-v1.webp`} alt="Archived first Listening and Thinking board" width={1200} height={600} loading="lazy" />
            <figcaption>First comparison board (archive).</figcaption>
          </figure>
          <figure className="ws-fig is-span">
            {/* eslint-disable-next-line @next/next/no-img-element -- a handoff reference, shown as given */}
            <img src={`${REF}/archive-02-thinking-storyboard-v1.webp`} alt="Archived six-panel Thinking storyboard" width={1200} height={800} loading="lazy" />
            <figcaption>Six-panel Thinking storyboard (archive).</figcaption>
          </figure>
        </div>
      </Panel>

      <Panel title="Speed, measured">
        <p className="rs-text">Measured on 29 Nov 2026 on a laptop with an Intel Core i5-7300U and Intel HD Graphics 620 (8 GB, Windows 11, the desktop app&apos;s Chromium browser). Each figure is the time the graphics chip takes for one frame; 16.7 ms is 60 frames a second. Repeat runs varied by about 20%.</p>
        <div className="ws-table" role="region" aria-label="Measured frame times" tabIndex={0}>
          <table>
            <thead>
              <tr><th scope="col">Where</th><th scope="col">Canvas</th><th scope="col">Tier</th><th scope="col">Thinking</th><th scope="col">Listening</th></tr>
            </thead>
            <tbody>
              {SPEED.map((r) => (
                <tr key={r.where + r.canvas}><th scope="row">{r.where}</th><td>{r.canvas}</td><td>{r.tier}</td><td className="tnum">{r.thinking}</td><td className="tnum">{r.listening}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="rs-text is-quiet ws-gap">On a slow machine, Auto lowers the pixel ratio step by step (never below 1) while frames run slower than 40 a second; the silhouette, the logo and the beads stay. The water stops drawing when it is off screen or the tab is hidden. Above about 800 px this chip slows sharply, so this page keeps its canvas at 520 px.</p>
      </Panel>

      <Panel title="Exports">
        <p className="rs-text">Rendered by this renderer, frame by frame at exact times (frame n at n divided by the frame rate).</p>
        <div className="ws-grid is-wide">
          <figure className="ws-fig">
            <video src="/water/thinking-loop-4s.mp4" muted loop playsInline controls preload="metadata" width={720} height={720} />
            <figcaption><strong>Four-second Thinking loop.</strong> 60 frames a second, 240 frames from 12 s; the first and last frames meet.</figcaption>
          </figure>
          <figure className="ws-fig">
            {/* eslint-disable-next-line @next/next/no-img-element -- a renderer still, shown as rendered */}
            <img src="/water/sphere-listening.webp" alt="Still: Listening" width={768} height={768} loading="lazy" />
            <figcaption><strong>Listening still.</strong> What a resting button and the fallback show.</figcaption>
          </figure>
          <figure className="ws-fig">
            {/* eslint-disable-next-line @next/next/no-img-element -- a renderer still, shown as rendered */}
            <img src="/water/sphere-thinking.webp" alt="Still: Thinking, reduced motion" width={768} height={768} loading="lazy" />
            <figcaption><strong>Thinking still.</strong> The reduced-motion Thinking picture.</figcaption>
          </figure>
        </div>
        <p className="rs-text is-quiet ws-gap">The full 30-second film (30 frames a second), the four-second loop at full size and the Listening and Thinking stills are in docs/water-sphere/exports, with the usage note beside them.</p>
      </Panel>
    </div>
  );
}
