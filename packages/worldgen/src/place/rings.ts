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
const BAND = 2;
const INSIDE_LINE = 4;
const CLEAR_X = 2;
const CLEAR_Y = 3;
// An apartment is 4 rows tall, and the lane it faces takes one more.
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

// Houses face south, so only east-west streets give frontage, and lanes make up for the rings' upright stretches.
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

function findFirstRingSize(lean: number, cornerX: number, cornerY: number): number {
  let b = BAND + 1;
  while (!isInEllipse(cornerX, cornerY, b + lean - BAND, b - BAND)) b++;
  return b;
}

function layBands(site: Site, wall: Wall, sizes: readonly Pair[]): void {
  const [reachX, reachY] = sizes[sizes.length - 1];
  for (let y = site.cy - reachY; y <= site.cy + reachY; y++) {
    for (let x = site.cx - reachX; x <= site.cx + reachX; x++) {
      if (wall.measureInset(x, y) >= BAND && isInAnyRingBand(x - site.cx, y - site.cy, sizes)) layStreet(site, x, y);
    }
  }
}

function layRadial(site: Site, wall: Wall, dx: number, dy: number, first: Pair): void {
  const acrossMore = Math.abs(dx) >= Math.abs(dy);
  for (const [x, y] of traceLine([site.cx, site.cy], [site.cx + dx * REACH, site.cy + dy * REACH])) {
    if (!isInEllipse(x - site.cx, y - site.cy, first[0] - BAND, first[1] - BAND)) layBroad(site, wall, x, y, acrossMore);
  }
}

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

function layBroad(site: Site, wall: Wall, x: number, y: number, below: boolean): void {
  const nx = below ? x : x + 1;
  const ny = below ? y + 1 : y;
  if (wall.measureInset(x, y) < BAND || wall.measureInset(nx, ny) < BAND) return;
  layStreet(site, x, y);
  layStreet(site, nx, ny);
}
