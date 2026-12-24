import { drawKeyedBelow, floorDiv } from '@nomos/sim-core/kernels';
import { isInside, ORTHO, getX, getY } from '../grid/grid.ts';
import { MOISTURE } from '../random/streams.ts';

export const WIND = 0x100;
export const WET = 0x101;

// Cells from the windward edge in: the highest projection on the step towards the keyed side first, then the highest
// cell. A cell reads only cells of a higher projection, so the order among equal projections never shows.
function sortCellsDownwind(width: number, height: number, ux: number, uy: number): Int32Array {
  const projection = new Int32Array(width * height);
  const order = new Int32Array(projection.length);
  for (let i = 0; i < order.length; i++) {
    projection[i] = getX(i, width) * ux + getY(i, width) * uy;
    order[i] = i;
  }
  return order.sort((a, b) => projection[b] - projection[a] || b - a);
}

// The humidity carried in from the cell upwind at (px, py): that cell counted twice and the two cells beside it, where
// one off the map stands in as the upwind cell itself.
function blendUpwindHumidity(
  carry: Int32Array,
  width: number,
  height: number,
  px: number,
  py: number,
  lx: number,
  ly: number,
): number {
  const up = py * width + px;
  const mid = carry[up];
  const sideA = isInside(px + lx, py + ly, width, height) ? carry[up + ly * width + lx] : mid;
  const sideB = isInside(px - lx, py - ly, width, height) ? carry[up - ly * width - lx] : mid;
  return floorDiv(sideA + 2 * mid + sideB, 4);
}

// Humidity of air blown across the map from the keyed side: it gains over water and loses crossing high ground. Returns
// the rain, 0..255 a cell, and the wind's side as an index into SIDE_NAMES.
export function simulateRain(
  seed: number,
  width: number,
  height: number,
  elevation: Int32Array,
  water: Uint8Array,
): { rain: Int32Array; wind: number } {
  const side = drawKeyedBelow(4, seed, MOISTURE, WIND);
  const [ux, uy] = ORTHO[side];
  const lx = -uy;
  const ly = ux;
  const incoming = 170 + drawKeyedBelow(80, seed, MOISTURE, WET);
  const carry = new Int32Array(width * height);
  const out = new Int32Array(width * height);
  const order = sortCellsDownwind(width, height, ux, uy);
  for (let k = 0; k < order.length; k++) {
    const i = order[k];
    const px = getX(i, width) + ux;
    const py = getY(i, width) + uy;
    let humid = incoming;
    let rise = 0;
    if (isInside(px, py, width, height)) {
      humid = blendUpwindHumidity(carry, width, height, px, py, lx, ly);
      rise = Math.max(0, elevation[i] - Math.max(0, elevation[py * width + px]));
    }
    if (water[i] !== 0) {
      carry[i] = humid + floorDiv(255 - humid, 3);
      out[i] = humid;
    } else {
      const loss = Math.min(floorDiv(humid * 3, 10), floorDiv(humid, 64) + floorDiv(rise * humid, 400));
      carry[i] = Math.max(0, humid - loss);
      out[i] = Math.min(255, floorDiv(humid * 7, 8) + loss * 2);
    }
  }
  return { rain: out, wind: side };
}
