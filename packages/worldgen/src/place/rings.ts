import { floorDiv } from '@nomos/sim-core/kernels';
import { PLAN } from './keys.ts';
import { layLane, layStreet } from './roads.ts';
import { traceLine, type Cell, type Rect, type Site } from './site.ts';
import type { Wall } from './walls.ts';

type Pair = readonly [number, number];

// gap is in tiles between rings; the extra shallow radials lie in the quadrants from `quadrant` on.
export interface RingKnobs {
  readonly gap: number;
  readonly jitter: readonly number[];
  readonly radials: number;
  readonly quadrant: number;
}

// Keys of the PLAN draws, after plan.ts's from 0 and before grid.ts's from 20.
const GAP = 10;
const JITTER = 11;
const RADIALS = 12;
const QUADRANT = 13;
const MAX_RINGS = 8;
// A ring is a band of streets this many tiles thick.
const BAND = 2;
// The last ring lies this many tiles inside the ring line on the axes.
const INSIDE_LINE = 4;
// The first ring's inner edge keeps this many tiles across and down from the plaza's corners.
const CLEAR_X = 2;
const CLEAR_Y = 3;
// Rows from one east-west lane to the next: an apartment is 4 rows tall, and the lane it faces takes one more.
const LANE_GAP = 5;
// Far enough along a radial to leave any ring line.
const REACH = 80;
const DIAGONALS: readonly Cell[] = [
  [1, -1],
  [1, 1],
  [-1, 1],
  [-1, -1],
];
const SHALLOW: readonly Cell[] = [
  [2, -1],
  [2, 1],
  [-2, 1],
  [-2, -1],
];
const AXES: Readonly<Record<string, Cell>> = { n: [0, -1], e: [1, 0], s: [0, 1], w: [-1, 0] };

export function drawRingKnobs(site: Site): RingKnobs {
  const jitter: number[] = [];
  for (let k = 0; k < 2 * MAX_RINGS; k++) jitter.push(site.drawBelow(3, PLAN, JITTER, k) - 1);
  return {
    gap: 6 + site.drawBelow(3, PLAN, GAP),
    jitter,
    radials: site.drawBelow(5, PLAN, RADIALS),
    quadrant: site.drawBelow(4, PLAN, QUADRANT),
  };
}

// Whether (dx, dy) from the centre lies inside the ellipse of half-sizes (a, b), in integers.
function isInEllipse(dx: number, dy: number, a: number, b: number): boolean {
  return dx * dx * b * b + dy * dy * a * a <= a * a * b * b;
}

function isInRingBand(dx: number, dy: number, [a, b]: Pair): boolean {
  return isInEllipse(dx, dy, a, b) && !isInEllipse(dx, dy, a - BAND, b - BAND);
}

function isInAnyRingBand(dx: number, dy: number, sizes: readonly Pair[]): boolean {
  for (const size of sizes) {
    if (isInRingBand(dx, dy, size)) return true;
  }
  return false;
}

// No main road takes the plain streets in `bare`. `half` is the ring line's half-sizes. Houses face south, so only
// east-west streets give frontage, and lanes make up for the rings' upright stretches in the east and west.
export function layRings(
  site: Site,
  wall: Wall,
  plaza: Rect,
  half: Pair,
  knobs: RingKnobs,
  bare: readonly string[],
): void {
  const sizes = computeRingSizes(half, plaza, knobs);
  const first = sizes[0];
  layBands(site, wall, sizes);
  for (const [dx, dy] of DIAGONALS) layRadial(site, wall, dx, dy, first);
  for (let k = 0; k < knobs.radials; k++) {
    const [dx, dy] = SHALLOW[(knobs.quadrant + k) & 3];
    layRadial(site, wall, dx, dy, first);
  }
  for (let off = LANE_GAP; off <= half[1] - BAND; off += LANE_GAP) {
    layLaneRow(site, wall, -off, first);
    layLaneRow(site, wall, off, first);
  }
  for (const side of bare) layAxis(site, wall, plaza, side, sizes[sizes.length - 1]);
}

// Innermost first. The first clears the plaza, the last lies INSIDE_LINE tiles inside the ring line, and every
// ring is as much wider than tall as the line, so the gap between rings is the same all round.
function computeRingSizes([hx, hy]: Pair, [, , pw, ph]: Rect, knobs: RingKnobs): Pair[] {
  const lean = hx - hy;
  const last = hy - INSIDE_LINE;
  const first = findFirstRingSize(lean, floorDiv(pw + 1, 2) + CLEAR_X, floorDiv(ph + 1, 2) + CLEAR_Y);
  const steps = Math.min(MAX_RINGS - 1, Math.max(1, floorDiv(2 * (last - first) + knobs.gap, 2 * knobs.gap)));
  const sizes: Pair[] = [];
  for (let k = 0; k <= steps; k++) {
    const b = first + floorDiv(k * (last - first), steps);
    const moves = k > 0 && k < steps;
    sizes.push([b + lean + (moves ? knobs.jitter[2 * k] : 0), b + (moves ? knobs.jitter[2 * k + 1] : 0)]);
  }
  return sizes;
}

// Its inner edge must keep a corner of the plaza inside.
function findFirstRingSize(lean: number, cornerX: number, cornerY: number): number {
  let b = BAND + 1;
  while (!isInEllipse(cornerX, cornerY, b + lean - BAND, b - BAND)) b++;
  return b;
}

// Streets clip 2 tiles inside the ring line, as the grid's do.
function layBands(site: Site, wall: Wall, sizes: readonly Pair[]): void {
  const [reachX, reachY] = sizes[sizes.length - 1];
  for (let y = site.cy - reachY; y <= site.cy + reachY; y++) {
    for (let x = site.cx - reachX; x <= site.cx + reachX; x++) {
      if (wall.measureInset(x, y) >= BAND && isInAnyRingBand(x - site.cx, y - site.cy, sizes)) layStreet(site, x, y);
    }
  }
}

// A street out of the first ring along (dx, dy) up to the ring line. It is 2 tiles thick: each cell of its line takes
// the one below it where the street runs across more than up, and the one beside it where it runs up more.
function layRadial(site: Site, wall: Wall, dx: number, dy: number, first: Pair): void {
  const acrossMore = Math.abs(dx) >= Math.abs(dy);
  for (const [x, y] of traceLine([site.cx, site.cy], [site.cx + dx * REACH, site.cy + dy * REACH])) {
    if (!isInEllipse(x - site.cx, y - site.cy, first[0] - BAND, first[1] - BAND)) layBroad(site, wall, x, y, acrossMore);
  }
}

// Runs from outside the first ring to the ring line, between the diagonals.
function layLaneRow(site: Site, wall: Wall, dy: number, first: Pair): void {
  const y = site.cy + dy;
  for (let x = wall.x0 + BAND; x <= wall.x1 - BAND; x++) {
    const dx = x - site.cx;
    if (Math.abs(dx) < Math.abs(dy) || isInEllipse(dx, dy, first[0] - BAND, first[1] - BAND)) continue;
    if (wall.measureInset(x, y) >= BAND) layLane(site, x, y);
  }
}

function layAxis(site: Site, wall: Wall, plaza: Rect, side: string, last: Pair): void {
  const [dx, dy] = AXES[side];
  const [sx, sy] = findAxisStart(site, plaza, side);
  for (let x = sx, y = sy; isInEllipse(x - site.cx, y - site.cy, last[0], last[1]); x += dx, y += dy) {
    layBroad(site, wall, x, y, dx !== 0);
  }
}

function findAxisStart(site: Site, [px, py, pw, ph]: Rect, side: string): Cell {
  if (side === 'n') return [site.cx, py - 1];
  if (side === 's') return [site.cx, py + ph];
  return side === 'w' ? [px - 1, site.cy] : [px + pw, site.cy];
}

// Both tiles must lie 2 inside the ring line.
function layBroad(site: Site, wall: Wall, x: number, y: number, below: boolean): void {
  const nx = below ? x : x + 1;
  const ny = below ? y + 1 : y;
  if (wall.measureInset(x, y) < BAND || wall.measureInset(nx, ny) < BAND) return;
  layStreet(site, x, y);
  layStreet(site, nx, ny);
}
