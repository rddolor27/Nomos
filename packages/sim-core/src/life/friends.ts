import { FRIENDS, type Life } from './store.ts';
import { FADE_PER_DAY, FRIEND_STRENGTH, NEWCOMER_BELOW, STRENGTH_MAX } from './table.ts';

// M3.2 Ruling 4: FRIENDS slots a blob of (other + 1, strength); meetings add, mornings fade, and FRIEND_STRENGTH or
// more is a friend. No rule reads a look, culture or wallet to pick one.
export const NO_FRIEND = -1;
const NO_SLOT = -1;

function findFriendSlot(life: Life, blob: number, other: number): number {
  const base = blob * FRIENDS;
  for (let slot = 0; slot < FRIENDS; slot++) {
    if (life.friendId[base + slot] === other + 1) return slot;
  }
  return NO_SLOT;
}

export function getFriendStrength(life: Life, blob: number, other: number): number {
  const slot = findFriendSlot(life, blob, other);
  return slot === NO_SLOT ? 0 : life.friendStrength[blob * FRIENDS + slot];
}

// The first free slot, else the weakest under NEWCOMER_BELOW, else none.
function openSlot(life: Life, blob: number): number {
  const base = blob * FRIENDS;
  let weakest = NO_SLOT;
  let least = NEWCOMER_BELOW;
  for (let slot = 0; slot < FRIENDS; slot++) {
    if (life.friendId[base + slot] === 0) return slot;
    if (life.friendStrength[base + slot] < least) {
      weakest = slot;
      least = life.friendStrength[base + slot];
    }
  }
  return weakest;
}

// A newcomer with no slot to take is not remembered.
function remember(life: Life, blob: number, other: number, amount: number): void {
  let slot = findFriendSlot(life, blob, other);
  if (slot === NO_SLOT) {
    slot = openSlot(life, blob);
    if (slot === NO_SLOT) return;
    life.friendId[blob * FRIENDS + slot] = other + 1;
    life.friendStrength[blob * FRIENDS + slot] = 0;
  }
  const at = blob * FRIENDS + slot;
  life.friendStrength[at] = Math.min(STRENGTH_MAX, life.friendStrength[at] + amount);
}

// One may have no room for the other while the other has.
export function meet(life: Life, a: number, b: number, amount: number): void {
  remember(life, a, b, amount);
  remember(life, b, a, amount);
}

// Strongest first, lower slot on a tie, as many as `out` holds; returns the count.
export function listFriendRows(life: Life, blob: number, out: Int32Array): number {
  const base = blob * FRIENDS;
  let taken = 0;
  let count = 0;
  while (count < out.length) {
    let best = NO_SLOT;
    let most = FRIEND_STRENGTH - 1;
    for (let slot = 0; slot < FRIENDS; slot++) {
      if (((taken >> slot) & 1) === 0 && life.friendStrength[base + slot] > most) {
        best = slot;
        most = life.friendStrength[base + slot];
      }
    }
    if (best === NO_SLOT) break;
    taken |= 1 << best;
    out[count++] = life.friendId[base + best] - 1;
  }
  return count;
}

// A slot that fades to 0 is free.
export function fadeFriends(life: Life, blob: number): void {
  const base = blob * FRIENDS;
  for (let slot = 0; slot < FRIENDS; slot++) {
    if (life.friendId[base + slot] === 0) continue;
    const left = life.friendStrength[base + slot] - FADE_PER_DAY;
    life.friendStrength[base + slot] = Math.max(0, left);
    if (left <= 0) life.friendId[base + slot] = 0;
  }
}
