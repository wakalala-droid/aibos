'use client';

// components/water/PictureReview.tsx
// The owner's pictures as the water (lib/water/image, 29 Nov 2026), for
// /admin/design/water-sphere: the sphere as the app shows it in its three
// states, and the owner's 30 s timeline played second for second beside the
// keyframe it is passing (each keyframe is shown exactly at its second).
// Speaking follows a voice's rhythm here (the live talk measures AI-BOS's
// real voice). Admin only, by placement. No business data.

import { useCallback, useEffect, useRef, useState } from 'react';
import { Panel } from '@/components/kit';
import { Facts, Fact, Segmented } from '@/components/hospitality/kit';
import AibosSphere, { type SpherePhase } from '@/components/talk/AibosSphere';
import WaterSphere from '@/components/water/WaterSphere';
import type { ImageWater, ImageWaterStats } from '@/lib/water/image/engine';

const REF = '/water/reference';
const FILM_END = 33;   // 30 s, then 16 back to 01 over 3 s

/** The sixteen keyframes (animation/KEYFRAME_INDEX.md): each is the water exactly at its second. */
const KEYFRAMES = [
  { t: 0, file: '01_00s_listening', what: 'Calm Listening: the still the app rests on' },
  { t: 3, file: '02_03s_listening', what: 'Calm Listening hold' },
  { t: 5, file: '03_05s_gather', what: 'Last calm frame; the change begins' },
  { t: 6, file: '04_06s_ridges', what: 'Waves build, early ridges (Thinking starts here)' },
  { t: 7, file: '05_07s_detach', what: 'Fine ridges, the first beads leave all round' },
  { t: 8, file: '06_08s_thinking', what: 'Thinking: the loop starts' },
  { t: 10, file: '07_10s_thinking', what: 'Spray at the sides and below' },
  { t: 12, file: '08_12s_thinking', what: 'The vortex turns on' },
  { t: 14, file: '09_14s_thinking', what: 'The return flow descends' },
  { t: 16, file: '10_16s_thinking', what: 'Crests release' },
  { t: 18, file: '11_18s_thinking', what: 'Beads hover and come home' },
  { t: 20, file: '12_20s_thinking', what: 'It keeps circulating' },
  { t: 22, file: '13_22s_thinking', what: 'The loop\'s last step (then back to 06)' },
  { t: 24, file: '14_24s_return', what: 'Asked to stop: the water comes home' },
  { t: 27, file: '15_27s_settled', what: 'Settled back into calm' },
  { t: 30, file: '16_30s_listening', what: 'Closing calm Listening hold' },
];

type Shown = 'listening' | 'speaking' | 'thinking';

const WORDS: Record<Shown, string> = {
  listening: 'Listening: keyframe 01, exactly, and still.',
  speaking: 'Speaking: the picture moves with the voice. Its rim wobbles in the ball\'s own two, three and four lobed shapes while the middle and the logo stay; its front swells like a lens; ripples run over it and water spills from the rim.',
  thinking: 'Thinking: the keyframes in turn. 01 to 04, 05 and 06 a second each, then 06 to 13 two seconds each, round again for as long as it thinks. Back to Listening it goes on to 14, then 15 and 01, three seconds each.',
};

function nearest(t: number) {
  let best = 0;
  for (let i = 1; i < KEYFRAMES.length; i++) if (Math.abs(KEYFRAMES[i].t - t) < Math.abs(KEYFRAMES[best].t - t)) best = i;
  return best;
}

export default function PictureReview() {
  const [shown, setShown] = useState<Shown>('listening');
  const phase: SpherePhase = shown;

  const eng = useRef<ImageWater | null>(null);
  const dragging = useRef(false);
  const [t, setT] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [stats, setStats] = useState<ImageWaterStats | null>(null);
  const onEngine = useCallback((e: ImageWater | null) => { eng.current = e; }, []);

  useEffect(() => {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) setPlaying(false);
  }, []);

  // Read the film's clock and the numbers four times a second.
  useEffect(() => {
    const id = window.setInterval(() => {
      const e = eng.current;
      if (!e) return;
      const s = e.stats();
      setStats(s);
      if (!dragging.current && s.film !== null) setT(s.film);
    }, 250);
    return () => window.clearInterval(id);
  }, []);

  const seek = (v: number, play = playing) => { setT(v); eng.current?.setFilm(v, play); };
  const togglePlay = () => {
    const next = !playing;
    setPlaying(next);
    eng.current?.setFilm(t, next);
  };
  const showKeyframe = (i: number) => {
    setPlaying(false);
    seek(KEYFRAMES[i].t, false);
  };

  const k = nearest(t);
  const exact = Math.abs(KEYFRAMES[k].t - t) < 0.005;
  const between = stats && stats.a !== stats.b && stats.s > 0
    ? `between keyframes ${String(stats.a).padStart(2, '0')} and ${String(stats.b).padStart(2, '0')}, ${Math.round(stats.s * 100)}% of the way`
    : null;

  return (
    <div className="ws-page">
      <Panel title="The owner's pictures as the water">
        <div className="ws-picture">
          <AibosSphere size={300} phase={phase} label={`The AI-BOS sphere, ${shown}`} />
        </div>
        <div className="ws-picture-controls">
          <Segmented label="State" value={shown} onChange={setShown}
            options={[{ value: 'listening', label: 'Listening' }, { value: 'speaking', label: 'Speaking' }, { value: 'thinking', label: 'Thinking' }]} />
          <p className="rs-text" aria-live="polite">{WORDS[shown]}</p>
        </div>
      </Panel>

      <Panel title="The 30 seconds, second for second">
        <p className="rs-text">The owner&apos;s timeline as the water plays it. At each keyframe&apos;s second the sphere is that picture (with the exact logo where the picture drew its own); between two, the first one&apos;s water moves onto the next while each streams along its own lines. After 30 s it runs from 16 back to 01 and starts again.</p>
        <div className="ws-stage ws-gap">
          <div className="ws-main">
            <div className="ws-picture">
              <WaterSphere size={360} state="listening" film onEngine={onEngine} label="The AI-BOS sphere playing the 30 second timeline" />
            </div>
            <div className="ws-time">
              <button type="button" className="rs-btn is-dark is-sm" onClick={togglePlay}>{playing ? 'Pause' : 'Play'}</button>
              <label className="ws-range-label" htmlFor="ws-film">
                <span>{t.toFixed(2)} s{exact ? `, keyframe ${String(k + 1).padStart(2, '0')} exactly` : between ? `, ${between}` : ''}</span>
                <input id="ws-film" className="ws-range" type="range" min={0} max={FILM_END} step={0.01} value={t}
                  onPointerDown={() => { dragging.current = true; }} onPointerUp={() => { dragging.current = false; }}
                  onBlur={() => { dragging.current = false; }}
                  onChange={(e) => seek(Number(e.target.value))} />
              </label>
            </div>
          </div>
          <div className="ws-side">
            <figure className="ws-fig">
              {/* eslint-disable-next-line @next/next/no-img-element -- a handoff keyframe, shown as given */}
              <img src={`${REF}/${KEYFRAMES[k].file}.webp`} alt={`Keyframe ${String(k + 1).padStart(2, '0')} at ${KEYFRAMES[k].t} seconds`} width={900} height={900} />
              <figcaption><strong>Keyframe {String(k + 1).padStart(2, '0')} at {KEYFRAMES[k].t} s</strong>{exact ? ', shown now' : `, the nearest (${Math.abs(KEYFRAMES[k].t - t).toFixed(1)} s away)`}. {KEYFRAMES[k].what}.</figcaption>
            </figure>
            {stats && (
              <Facts>
                <Fact label="Keyframes loaded" value={`${stats.keys + 1} of ${stats.keysWanted + 1}`} />
                <Fact label="Frames a second" value={stats.fps ? stats.fps.toFixed(0) : 'Paused'} hint={stats.frameMs ? `${stats.frameMs.toFixed(1)} ms between frames` : undefined} />
                <Fact label="Canvas" value={`${stats.width} x ${stats.height} px`} hint={`Pixel ratio ${stats.dpr.toFixed(2)}`} />
                <Fact label="Graphics" value={stats.renderer} />
              </Facts>
            )}
          </div>
        </div>
      </Panel>

      <Panel title="Small sizes">
        <p className="rs-text">The same water at the sizes the app uses. Below 120 px the mark shows alone. These follow the state above.</p>
        <div className="ws-small">
          {[{ s: 70, what: 'The guide sphere (56 px button)' }, { s: 120, what: '120 px' }, { s: 200, what: '200 px' }].map((x) => (
            <figure key={x.s} className="ws-small-item">
              <WaterSphere size={x.s} state={shown} label={`Water sphere at ${x.s} px, ${shown}`} />
              <figcaption>{x.what}</figcaption>
            </figure>
          ))}
          <figure className="ws-small-item">
            <WaterSphere size={70} state={shown} still label={`Still picture at 70 px, ${shown}`} />
            <figcaption>The still a resting button shows</figcaption>
          </figure>
        </div>
      </Panel>

      <Panel title="The sixteen keyframes">
        <p className="rs-text">The owner&apos;s pictures, as given. Tap one to show the water at its second.</p>
        <div className="ws-grid">
          {KEYFRAMES.map((f, i) => (
            <figure key={f.file} className={`ws-fig${i === k ? ' is-now' : ''}`}>
              <button type="button" className="ws-fig-btn" onClick={() => showKeyframe(i)} aria-label={`Show the water at ${f.t} seconds`}>
                {/* eslint-disable-next-line @next/next/no-img-element -- a handoff keyframe, shown as given */}
                <img src={`${REF}/${f.file}.webp`} alt="" width={900} height={900} loading="lazy" decoding="async" />
              </button>
              <figcaption><strong>{String(i + 1).padStart(2, '0')} at {f.t} s.</strong> {f.what}.</figcaption>
            </figure>
          ))}
        </div>
      </Panel>

      <Panel title="Stills and the logo">
        <p className="rs-text">What a resting button, reduced motion and a browser without WebGL 2 show, and the exact logo the water carries.</p>
        <div className="ws-grid is-wide">
          <figure className="ws-fig">
            {/* eslint-disable-next-line @next/next/no-img-element -- a renderer still, shown as rendered */}
            <img src="/water/sphere-listening.webp" alt="Still: Listening" width={768} height={768} loading="lazy" />
            <figcaption><strong>Listening still.</strong> Keyframe 01 with the exact logo.</figcaption>
          </figure>
          <figure className="ws-fig">
            {/* eslint-disable-next-line @next/next/no-img-element -- a renderer still, shown as rendered */}
            <img src="/water/sphere-thinking.webp" alt="Still: Thinking" width={768} height={768} loading="lazy" />
            <figcaption><strong>Thinking still.</strong> Keyframe 08 with the exact logo.</figcaption>
          </figure>
          <figure className="ws-fig">
            {/* eslint-disable-next-line @next/next/no-img-element -- the exact production artwork */}
            <img src="/water/aibos-logo-original.png" alt="The original AI-BOS logo" width={1992} height={2048} className="is-logo" loading="lazy" />
            <figcaption><strong>The original logo.</strong> 1992 x 2048 with its own transparency, byte for byte the handoff&apos;s file.</figcaption>
          </figure>
        </div>
      </Panel>
    </div>
  );
}
