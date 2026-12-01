'use client';

// components/water/PictureReview.tsx
// The owner's pictures as the water (lib/water/image), for
// /admin/design/water-sphere: the sphere as the app shows it in its three
// states, and Thinking's ball turn by turn beside the keyframe that faces the
// viewer at that turn (six of the keyframes are its water: churn.ts).
// Speaking follows a voice's rhythm here (the live talk measures AI-BOS's
// real voice). Admin only, by placement. No business data.

import { useCallback, useEffect, useRef, useState } from 'react';
import { Panel } from '@/components/kit';
import { Facts, Fact, Segmented } from '@/components/hospitality/kit';
import AibosSphere, { type SpherePhase } from '@/components/talk/AibosSphere';
import WaterSphere from '@/components/water/WaterSphere';
import { CHURN } from '@/lib/water/image/churn';
import type { ImageWater, ImageWaterStats } from '@/lib/water/image/engine';

const REF = '/water/reference';

/** The sixteen keyframes of the owner's handoff (animation/KEYFRAME_INDEX.md), as given. */
const KEYFRAMES = [
  { n: 1, file: '01_00s_listening', what: 'Calm Listening: the still the app rests on' },
  { n: 2, file: '02_03s_listening', what: 'Calm Listening hold' },
  { n: 3, file: '03_05s_gather', what: 'Last calm frame; the change begins' },
  { n: 4, file: '04_06s_ridges', what: 'Waves build, early ridges' },
  { n: 5, file: '05_07s_detach', what: 'Fine ridges, the first beads leave all round (Speaking\'s ridges and beads)' },
  { n: 6, file: '06_08s_thinking', what: 'Churning' },
  { n: 7, file: '07_10s_thinking', what: 'Spray at the sides and below (glassy)' },
  { n: 8, file: '08_12s_thinking', what: 'The vortex turns on (glassy)' },
  { n: 9, file: '09_14s_thinking', what: 'The return flow descends (glassy)' },
  { n: 10, file: '10_16s_thinking', what: 'Crests release' },
  { n: 11, file: '11_18s_thinking', what: 'Beads hover and come home' },
  { n: 12, file: '12_20s_thinking', what: 'It keeps circulating' },
  { n: 13, file: '13_22s_thinking', what: 'Churning on' },
  { n: 14, file: '14_24s_return', what: 'Asked to stop: the water comes home' },
  { n: 15, file: '15_27s_settled', what: 'Settled back into calm' },
  { n: 16, file: '16_30s_listening', what: 'Closing calm Listening hold' },
];

const ORDER: readonly number[] = CHURN.order;
const SLOT = 360 / ORDER.length;
const two = (n: number) => String(n).padStart(2, '0');

type Shown = 'listening' | 'speaking' | 'thinking';

const WORDS: Record<Shown, string> = {
  listening: 'Listening: keyframe 01, exactly, and still.',
  speaking: 'Speaking: the picture moves with the voice. Its rim wobbles in the ball\'s own two, three and four lobed shapes while the middle and the logo stay; its front swells like a lens; ripples run over it and water spills from the rim.',
  thinking: `Thinking: a ball of the owner's churning water turning in 3D. Keyframes ${ORDER.map(two).join(', ')} are its water, each facing you once a turn, turning about the line their bright bands run round, in their own light. It gathers speed from keyframe 01 and comes to rest with keyframe 01 exactly back in place.`,
};

export default function PictureReview() {
  const [shown, setShown] = useState<Shown>('listening');
  const phase: SpherePhase = shown;

  const eng = useRef<ImageWater | null>(null);
  const dragging = useRef(false);
  const [deg, setDeg] = useState(0);
  const [turning, setTurning] = useState(true);
  const turningRef = useRef(turning);
  turningRef.current = turning;
  const degRef = useRef(deg);
  degRef.current = deg;
  const [stats, setStats] = useState<ImageWaterStats | null>(null);
  const onEngine = useCallback((e: ImageWater | null) => {
    eng.current = e;
    if (e && !turningRef.current) e.setTurn(degRef.current);
  }, []);

  useEffect(() => {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) setTurning(false);
  }, []);

  // Read the turn and the numbers four times a second.
  useEffect(() => {
    const id = window.setInterval(() => {
      const e = eng.current;
      if (!e) return;
      const s = e.stats();
      setStats(s);
      if (!dragging.current && turningRef.current) setDeg(s.turn);
    }, 250);
    return () => window.clearInterval(id);
  }, []);

  const hold = (v: number) => { setTurning(false); setDeg(v); eng.current?.setTurn(v); };
  const toggle = () => {
    const next = !turning;
    setTurning(next);
    eng.current?.setTurn(next ? null : deg);
  };

  const slot = Math.round(deg / SLOT) % ORDER.length;
  const facing = ORDER[slot];
  const off = deg - Math.round(deg / SLOT) * SLOT;
  const exact = Math.abs(off) < 0.5;
  const other = ORDER[(slot + (off > 0 ? 1 : ORDER.length - 1)) % ORDER.length];
  const ref = KEYFRAMES[facing - 1];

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

      <Panel title="Thinking, turn by turn">
        <p className="rs-text">The ball turning as it does while AI-BOS thinks, or held at any turn. Every {SLOT} degrees one of the {ORDER.length} pictures faces you and the ball shows its water as it is in the picture, with the exact logo; turned between two, both are on the ball, each on its own side, meeting along the dark gaps in the water.</p>
        <div className="ws-stage ws-gap">
          <div className="ws-main">
            <div className="ws-picture">
              <WaterSphere size={360} state="thinking" onEngine={onEngine} label="The AI-BOS sphere thinking: the churning ball" />
            </div>
            <div className="ws-time">
              <button type="button" className="rs-btn is-dark is-sm" onClick={toggle}>{turning ? 'Hold' : 'Turn'}</button>
              <label className="ws-range-label" htmlFor="ws-turn">
                <span>{deg.toFixed(0)} degrees, {exact ? `keyframe ${two(facing)} facing you` : `between keyframes ${two(facing)} and ${two(other)}`}</span>
                <input id="ws-turn" className="ws-range" type="range" min={0} max={360} step={0.5} value={deg}
                  onPointerDown={() => { dragging.current = true; }} onPointerUp={() => { dragging.current = false; }}
                  onBlur={() => { dragging.current = false; }}
                  onChange={(e) => hold(Number(e.target.value))} />
              </label>
            </div>
          </div>
          <div className="ws-side">
            <figure className="ws-fig">
              {/* eslint-disable-next-line @next/next/no-img-element -- a handoff keyframe, shown as given */}
              <img src={`${REF}/${ref.file}.webp`} alt={`Keyframe ${two(facing)}`} width={900} height={900} />
              <figcaption><strong>Keyframe {two(facing)}</strong>{exact ? ', facing you now' : `, the nearest (${Math.abs(off).toFixed(0)} degrees round)`}. {ref.what}.</figcaption>
            </figure>
            {stats && (
              <Facts>
                <Fact label="Churning water" value={stats.churnReady ? 'Loaded' : 'Loading'} />
                <Fact label="Frames a second" value={stats.fps ? stats.fps.toFixed(0) : 'Held'} hint={stats.frameMs ? `${stats.frameMs.toFixed(1)} ms between frames` : undefined} />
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
        <p className="rs-text">The owner&apos;s pictures, as given. The {ORDER.length} marked are the churning ball&apos;s water: tap one to turn the ball to it.</p>
        <div className="ws-grid">
          {KEYFRAMES.map((f) => {
            const at = ORDER.indexOf(f.n);
            const img = (
              // eslint-disable-next-line @next/next/no-img-element -- a handoff keyframe, shown as given
              <img src={`${REF}/${f.file}.webp`} alt="" width={900} height={900} loading="lazy" decoding="async" />
            );
            return (
              <figure key={f.file} className={`ws-fig${at >= 0 && at === slot && exact ? ' is-now' : ''}`}>
                {at >= 0
                  ? <button type="button" className="ws-fig-btn" onClick={() => hold(at * SLOT)} aria-label={`Turn the ball to keyframe ${two(f.n)}`}>{img}</button>
                  : img}
                <figcaption><strong>{two(f.n)}.</strong> {f.what}.{at >= 0 ? ' The ball\'s water.' : ''}</figcaption>
              </figure>
            );
          })}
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
            <figcaption><strong>Thinking still.</strong> The churning ball with keyframe {two(ORDER[0])} facing you, and the exact logo.</figcaption>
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
