import { take, type Arena } from '../memory/arena.ts';

export const MAX_HOUSEHOLD = 6;
// Zeroed memory would read as home 0.
export const NO_HOME = -1;
export const NO_HOUSEHOLD = -1;

// Members are adjacent blobs following household h - 1's, so there is no first-member index (M2.2 Ruling 2).
export interface HouseholdStore {
  readonly capacity: number;
  readonly count: Int32Array;
  readonly size: Uint8Array;
  readonly home: Int32Array;
}

export function createHouseholdStore(arena: Arena, capacity: number): HouseholdStore {
  return {
    capacity,
    count: take(arena, Int32Array, 1, true),
    size: take(arena, Uint8Array, capacity, true),
    home: take(arena, Int32Array, capacity, true),
  };
}

// Both lookups sum sizes from row 0: fine for a click, not for a tick.
export function findHousehold(households: HouseholdStore, agent: number): number {
  const { count, size } = households;
  let end = 0;
  for (let h = 0; h < count[0]; h++) {
    end += size[h];
    if (agent < end) return h;
  }
  return NO_HOUSEHOLD;
}

export function findFirstMember(households: HouseholdStore, household: number): number {
  let first = 0;
  for (let h = 0; h < household; h++) first += households.size[h];
  return first;
}
