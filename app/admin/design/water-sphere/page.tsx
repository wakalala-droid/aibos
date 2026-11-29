'use client';

// /admin/design/water-sphere: the living water sphere (lib/water) against its
// handoff (docs/water-sphere/handoff, revision 1.2). Admin only by placement;
// no business data.

import PageHeader from '@/components/ui/PageHeader';
import WaterReview from '@/components/water/WaterReview';

export default function WaterSpherePage() {
  return (
    <div data-bento>
      <PageHeader
        title="The water sphere"
        subtitle="The AI-BOS sphere as real water with the exact logo inside, beside every reference the handoff gave. Check a change here before it ships."
      />
      <WaterReview />
    </div>
  );
}
