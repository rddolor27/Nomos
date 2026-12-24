import { OCEAN } from '../climate/biomes.ts';
import { type Adjacency, hasFlaggedNeighbour, computeSquaredDistance, listNeighbours } from '../grid/grid.ts';
import type { Settlement } from '../settle/settle.ts';
import { labelLandmasses } from './graph.ts';

// The start's own parent is -1, which ends a trace.
const UNSEEN = 0x7fffffff;

// a and b are cells, with a below b.
type Pair = readonly [d2: number, a: number, b: number];

function listPathTo(came: Int32Array, goal: number): number[] {
  const path = [goal];
  for (let c = came[goal]; c >= 0; c = came[c]) path.push(c);
  return path.reverse();
}

// The search marks every neighbour it meets, sea or not, so land is met once; only a sea cell goes on to be searched.
export function findSeaPath(start: number, goal: number, nbrs: Adjacency, biome: Uint8Array): number[] {
  const came = new Int32Array(biome.length).fill(UNSEEN);
  const queue = new Int32Array(biome.length);
  came[start] = -1;
  queue[0] = start;
  let head = 0;
  let tail = 1;
  while (head < tail) {
    const c = queue[head++];
    for (let k = nbrs.start[c]; k < nbrs.start[c + 1]; k++) {
      const m = nbrs.cells[k];
      if (came[m] !== UNSEEN) continue;
      came[m] = c;
      if (m === goal) return listPathTo(came, goal);
      if (biome[m] === OCEAN) queue[tail++] = m;
    }
  }
  return [];
}

// A lake does not make a port.
function listPorts(biome: Uint8Array, nbrs: Adjacency, settlements: readonly Settlement[]): Settlement[] {
  const ocean = biome.map((cover) => (cover === OCEAN ? 1 : 0));
  return settlements.filter((s) => hasFlaggedNeighbour(ocean, nbrs, s.uid));
}

// The sort key is a total order.
function listPortPairs(ports: readonly Settlement[], label: Int32Array): Pair[] {
  const pairs: Pair[] = [];
  for (const a of ports) {
    for (const b of ports) {
      if (a.uid < b.uid && label[a.uid] !== label[b.uid]) pairs.push([computeSquaredDistance(a.x, a.y, b.x, b.y), a.uid, b.uid]);
    }
  }
  return pairs.sort((p, q) => p[0] - q[0] || p[1] - q[1] || p[2] - q[2]);
}

// Python's root dict, without path compression: a landmass not yet joined into another is its own root.
function findRoot(joined: ReadonlyMap<number, number>, landmass: number): number {
  let at = landmass;
  for (let into = joined.get(at); into !== undefined; into = joined.get(at)) at = into;
  return at;
}

// Two landmasses join only when a sail is found; otherwise a farther pair may join them.
export function sailSeaLanes(
  width: number,
  height: number,
  biome: Uint8Array,
  settlements: readonly Settlement[],
): number[][] {
  const label = labelLandmasses(width, height, biome);
  const nbrs = listNeighbours(width, height);
  const joined = new Map<number, number>();
  const out: number[][] = [];
  for (const [, a, b] of listPortPairs(listPorts(biome, nbrs, settlements), label)) {
    const ra = findRoot(joined, label[a]);
    const rb = findRoot(joined, label[b]);
    if (ra === rb) continue;
    const path = findSeaPath(a, b, nbrs, biome);
    if (path.length > 0) {
      joined.set(ra, rb);
      out.push(path);
    }
  }
  return out;
}
