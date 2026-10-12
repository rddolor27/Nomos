import { FRIENDS, type Life } from './store.ts';
import { FADE_PER_DAY, NEWCOMER_BELOW, STRENGTH_MAX } from './table.ts';

// What a blob remembers of the blobs it has met (M3.2 Ruling 4): FRIENDS slots a blob, each the other blob + 1 and a strength, in the
// life store. A meeting adds to the strength on both sides, a morning takes a little off every slot, and a slot at FRIEND_STRENGTH
// or more is a friend. Only a blob's own card shows its friends: no rule reads a look, a culture or a wallet to pick one.
export const NO_FRIEND = -1;
const NO_SLOT = -1;

function slotOf(life: Life, blob: number, other: number): number {
  const base = blob * FRIENDS;
  for (let slot = 0; slot < FRIENDS; slot++) {
    if (life.friendId[base + slot] === other + 1) return slot;
  }
  return NO_SLOT;
}

// How close the blob is to the other, from 0 for a blob it does not remember.
export function strengthOf(life: Life, blob: number, other: number): number {
  const slot = slotOf(life, blob, other);
  return slot === NO_SLOT ? 0 : life.friendStrength[blob * FRIENDS + slot];
}

// The slot a newcomer takes: the first free one, else the weakest of those under NEWCOMER_BELOW, the first at a tie, else none.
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

// Adds `amount` to the blob's strength for the other, to at most STRENGTH_MAX. A newcomer with no slot to take is not remembered.
function remember(life: Life, blob: number, other: number, amount: number): void {
  let slot = slotOf(life, blob, other);
  if (slot === NO_SLOT) {
    slot = openSlot(life, blob);
    if (slot === NO_SLOT) return;
    life.friendId[blob * FRIENDS + slot] = other + 1;
    life.friendStrength[blob * FRIENDS + slot] = 0;
  }
  const at = blob * FRIENDS + slot;
  life.friendStrength[at] = Math.min(STRENGTH_MAX, life.friendStrength[at] + amount);
}

// Two blobs have met: each remembers the other a little better. One may have no room for the newcomer while the other has.
export function meet(life: Life, a: number, b: number, amount: number): void {
  remember(life, a, b, amount);
  remember(life, b, a, amount);
}

// A morning's fade: every slot loses FADE_PER_DAY, and one that reaches 0 is free again.
export function fadeFriends(life: Life, blob: number): void {
  const base = blob * FRIENDS;
  for (let slot = 0; slot < FRIENDS; slot++) {
    if (life.friendId[base + slot] === 0) continue;
    const left = life.friendStrength[base + slot] - FADE_PER_DAY;
    life.friendStrength[base + slot] = Math.max(0, left);
    if (left <= 0) life.friendId[base + slot] = 0;
  }
}
