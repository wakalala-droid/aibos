'use client';

// /admin/design/water-sphere: the water sphere against its handoff
// (docs/water-sphere/handoff, revision 1.2): the owner's picture as the
// water (lib/water/image) for Listening and Speaking, and the living water
// (lib/water) for Thinking. Admin only by placement; no business data.

import PageHeader from '@/components/ui/PageHeader';
import PictureReview from '@/components/water/PictureReview';
import WaterReview from '@/components/water/WaterReview';

export default function WaterSpherePage() {
  return (
    <div data-bento>
      <PageHeader
        title="The water sphere"
        subtitle="The AI-BOS sphere as real water with the exact logo inside, beside every reference the handoff gave. Check a change here before it ships."
      />
      <div className="ws-page">
        <PictureReview />
        <WaterReview />
      </div>
    </div>
  );
}
