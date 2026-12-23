import { STREETS, SUBPIXELS, type World } from '@nomos/sim-core';
import { SNAPSHOT_BUFFERS, SNAPSHOT_BYTES } from '../messages/messages.ts';
import { addStreet } from './street.ts';
import { packVisual } from './visual.ts';

const SNAPSHOT_WORDS = SNAPSHOT_BYTES / Uint32Array.BYTES_PER_ELEMENT;
// A power of two, so this matches x / SUBPIXELS bit for bit, and ran 15% faster at 100k (snapshot budget 0.3 ms).
const PX_PER_SUBPIXEL = 1 / SUBPIXELS;

export interface SnapshotPool {
  readonly bytes: number;
  // null while the app holds that buffer.
  readonly free: (Uint32Array<ArrayBuffer> | null)[];
}

export function createSnapshotPool(capacity: number): SnapshotPool {
  const bytes = capacity * SNAPSHOT_BYTES;
  const pool: SnapshotPool = { bytes, free: [] };
  for (let i = 0; i < SNAPSHOT_BUFFERS; i++) pool.free.push(new Uint32Array(new ArrayBuffer(bytes)));
  return pool;
}

export function takeView(pool: SnapshotPool): Uint32Array<ArrayBuffer> | null {
  for (let i = 0; i < pool.free.length; i++) {
    const view = pool.free[i];
    if (view !== null) {
      pool.free[i] = null;
      return view;
    }
  }
  return null;
}

// A transferred buffer comes back as a new object, so it needs a new view, made outside the tick (R1).
export function giveBack(pool: SnapshotPool, buffer: ArrayBuffer): void {
  if (buffer.byteLength !== pool.bytes) {
    throw new RangeError(`a snapshot buffer holds ${pool.bytes} bytes, not ${buffer.byteLength}`);
  }
  const slot = pool.free.indexOf(null);
  if (slot < 0) throw new RangeError('every snapshot buffer is already home');
  pool.free[slot] = new Uint32Array(buffer);
}

// Aliased arrays give a float's bits without allocation; targets are all little-endian.
const floatSlot = new Float32Array(1);
const floatSlotBits = new Uint32Array(floatSlot.buffer);

function readFloat32Bits(value: number): number {
  floatSlot[0] = value;
  return floatSlotBits[0];
}

export function writeSnapshot(world: World, view: Uint32Array): number {
  const { count, x, y, look, action, facing } = world.agents;
  const agents = count[0];
  for (let i = 0; i < agents; i++) {
    const at = i * SNAPSHOT_WORDS;
    view[at] = readFloat32Bits(x[i] * PX_PER_SUBPIXEL);
    view[at + 1] = readFloat32Bits(y[i] * PX_PER_SUBPIXEL);
    view[at + 2] = packVisual(look[i], action[i], 0, 0, facing[i], 0);
  }
  // A second pass, towns with streets only: in the one loop the errand reads took the 100k snapshot from 0.38 to 0.83 ms
  // against its 0.6 ms row (Node 24.18.0 on Windows).
  if (world.globals[STREETS] === 1) addStreet(world, view, agents);
  return agents;
}
