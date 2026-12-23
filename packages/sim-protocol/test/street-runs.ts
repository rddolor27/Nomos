import { RUN_BYTES } from '@nomos/sim-core';

export function countRuns(runs: Uint8Array): number {
  let count = 0;
  while (count < RUN_BYTES / 2 && runs[2 * count + 1] !== 0) count++;
  return count;
}
