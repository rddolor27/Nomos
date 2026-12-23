import { SOLID_DARK, SOLID_LIGHT } from './solid.ts';

// The selection ring (owner request, 12 October 2026): a flat oval of 1 px runs on the ground round a blob's feet, in cream with a dark
// edge so it reads on any ground. It is 22 px wide and 9 tall, centred on the body's 18 px, and the back of the oval passes behind the
// body. It is drawn with solid quads, so it needs no art.
//
// Each run is its offset from the blob's anchor, then its width and height. A row below is one run, or a mirrored pair. The dark edge
// is every run grown by 1 px all round.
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
// How far the ring's farthest pixel, edge included, lies from the anchor's row, above and below.
export const RING_REACH = 5;
// A half's quad is its offset from the anchor, its width and height, and its colour.
export const QUAD_VALUES = 5;

// The ring's quads within rows from to to, the second excluded, as offsets from the anchor's row: every run cut to them, the dark edge
// first and the cream over it. Bands that share no row paint, between them, each pixel as the whole ring does, in either order.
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

// The back half is the rows above the anchor's, which the body covers where it meets them. The front half is the anchor's row and those
// below, where no body reaches, so the page draws it after the blobs south of the marked one and none hides it.
export const RING_BACK = buildBandQuads(-RING_REACH, 0);
export const RING_FRONT = buildBandQuads(0, RING_REACH + 1);
// Room for both halves.
export const MARKER_QUADS = (RING_BACK.length + RING_FRONT.length) / QUAD_VALUES;
