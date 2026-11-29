'use client';

// components/water/PictureReview.tsx
// The owner's picture as the water (lib/water/image, 29 Nov 2026), for
// /admin/design/water-sphere: the sphere as the app shows it, in its three
// states, beside the two pictures it is made of. Speaking follows a voice's
// rhythm here (the live talk measures AI-BOS's real voice).

import { useState } from 'react';
import { Panel } from '@/components/kit';
import { Segmented } from '@/components/hospitality/kit';
import AibosSphere, { type SpherePhase } from '@/components/talk/AibosSphere';

const REF = '/water/reference';

type Shown = 'listening' | 'speaking' | 'thinking';

const WORDS: Record<Shown, string> = {
  listening: 'Listening: the owner\'s picture, exactly, and still.',
  speaking: 'Speaking: the same water breathes with the voice, ripples run over it, and keyframe 05\'s ridges, spray and beads come with each word.',
  thinking: 'Thinking: the picture hands over to the living Thinking water, and takes the sphere back after.',
};

export default function PictureReview() {
  const [shown, setShown] = useState<Shown>('listening');
  const phase: SpherePhase = shown;
  return (
    <Panel title="The owner's picture as the water">
      <div className="ws-picture">
        <AibosSphere size={300} phase={phase} label={`The AI-BOS sphere, ${shown}`} />
      </div>
      <div className="ws-picture-controls">
        <Segmented label="State" value={shown} onChange={setShown}
          options={[{ value: 'listening', label: 'Listening' }, { value: 'speaking', label: 'Speaking' }, { value: 'thinking', label: 'Thinking' }]} />
        <p className="rs-text" aria-live="polite">{WORDS[shown]}</p>
      </div>
      <div className="ws-grid is-wide">
        <figure className="ws-fig">
          {/* eslint-disable-next-line @next/next/no-img-element -- a handoff reference, shown as given */}
          <img src={`${REF}/01_00s_listening.webp`} alt="Keyframe 01, Listening" width={900} height={900} loading="lazy" decoding="async" />
          <figcaption><strong>Keyframe 01.</strong> The Listening water, used as it is. The exact logo sits where the picture drew its own.</figcaption>
        </figure>
        <figure className="ws-fig">
          {/* eslint-disable-next-line @next/next/no-img-element -- a handoff reference, shown as given */}
          <img src={`${REF}/05_07s_detach.webp`} alt="Keyframe 05, detach" width={900} height={900} loading="lazy" decoding="async" />
          <figcaption><strong>Keyframe 05.</strong> Speaking takes its fine ridges, its spray and its beads from this picture.</figcaption>
        </figure>
      </div>
    </Panel>
  );
}
