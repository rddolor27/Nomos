import { SOLID_DARK, SOLID_LIGHT } from './solid.ts';

// The selection ring (owner request, 12 October 2026), cream with a dark edge so it reads on any ground. A run is its
// offset from the blob's anchor, then width and height; the edge is every run grown 1 px.
export const NO_MARK = -1;
export const RING = Int8Array.of(
  -5, -4, 10, 1,
  -8, -3, 4, 1, 4, -3, 4, 1,
  -10, -2, 2, 1, 8, -2, 2, 1,
  -11, -1, 2, 3, 9, -1, 2, 3,
  -10, 2, 2, 1, 8, 2, 2, 1,
  -8, 3, 4, 1, 4, 3, 4, 1,
  -5, 4, 10, 1,
);
export const RUN_VALUES = 4;
export const RING_REACH = 5;
// Offset from the anchor, width, height, colour.
export const QUAD_VALUES = 5;

function buildBandQuads(from: number, to: number): Int8Array {
  const quads: number[] = [];
  for (const [grow, colour] of [[1, SOLID_DARK], [0, SOLID_LIGHT]]) {
    for (let r = 0; r < RING.length; r += RUN_VALUES) {
      const top = Math.max(RING[r + 1] - grow, from);
      const bottom = Math.min(RING[r + 1] + RING[r + 3] + grow, to);
      if (bottom > top) quads.push(RING[r] - grow, top, RING[r + 2] + 2 * grow, bottom - top, colour);
    }
  }
  return Int8Array.from(quads);
}

// The front half is drawn after the blobs south of the marked one: no body reaches it, so none hides it.
export const RING_BACK = buildBandQuads(-RING_REACH, 0);
export const RING_FRONT = buildBandQuads(0, RING_REACH + 1);
export const MARKER_QUADS = (RING_BACK.length + RING_FRONT.length) / QUAD_VALUES;
