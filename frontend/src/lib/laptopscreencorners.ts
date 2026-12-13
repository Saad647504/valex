import type { Point } from './quadmatrix';

/**
 * The single source of truth for where the laptop's display glass sits
 * within its bounding box (the box deskscene.tsx positions at top:17.6%,
 * left:33%, width:31.8%, height:27.2% of the scene). Used for the matrix3d
 * destination, the clip-path, AND the /dev/screen-calibrate tool - there is
 * deliberately no second "outer bezel" quad anywhere: an earlier version
 * clipped the bezel housing to one (older, narrower) quad while mapping
 * content to a second (newer, calibrated) quad, and wherever the second
 * quad was wider than the first, the housing's clip-path sliced into the
 * content - a visible diagonal cut at the top corners. One quad, used
 * everywhere, can't drift out of sync with itself.
 *
 * Hand-calibrated against the real photo via /dev/screen-calibrate -
 * dragged to match the actual display glass edges by eye.
 */
export const SCREEN_CORNERS = {
  topLeft: { x: 0.0164, y: 0.0505 },
  topRight: { x: 0.9925, y: 0.0476 },
  bottomRight: { x: 0.9693, y: 0.9075 },
  bottomLeft: { x: 0.0299, y: 0.899 },
};

export function quadClipPath(corners: { topLeft: Point; topRight: Point; bottomRight: Point; bottomLeft: Point }): string {
  return `polygon(${corners.topLeft.x * 100}% ${corners.topLeft.y * 100}%, ${corners.topRight.x * 100}% ${corners.topRight.y * 100}%, ${corners.bottomRight.x * 100}% ${corners.bottomRight.y * 100}%, ${corners.bottomLeft.x * 100}% ${corners.bottomLeft.y * 100}%)`;
}
