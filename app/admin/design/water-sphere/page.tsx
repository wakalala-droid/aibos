'use client';

// /admin/design/water-sphere: the water sphere against the owner's own
// pictures (docs/water-sphere/handoff): Listening is keyframe 01 itself,
// Speaking moves it with the voice, and Thinking turns a ball of the owner's
// churning water in 3D (lib/water/image). Admin only by placement; no business data.

import PageHeader from '@/components/ui/PageHeader';
import PictureReview from '@/components/water/PictureReview';

export default function WaterSpherePage() {
  return (
    <div data-bento>
      <PageHeader
        title="The water sphere"
        subtitle="The AI-BOS sphere made of the owner's own pictures of the water, with the exact logo inside, beside every keyframe. Check a change here before it ships."
      />
      <PictureReview />
    </div>
  );
}
