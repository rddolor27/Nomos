import type { Tier } from '@nomos/sim-core';

export type { Tier };
export { TIER_AGENTS } from '@nomos/sim-core';
// The life codes `inspected` carries, which the card words (M3.2 Task 6).
export {
  ACTIVITY_DOORSTEP,
  ACTIVITY_EAT,
  ACTIVITY_FETCH,
  ACTIVITY_GREEN,
  ACTIVITY_PLAZA,
  ACTIVITY_SLEEP,
  ACTIVITY_STAY,
  ACTIVITY_VISIT,
  ACTIVITY_WORK,
  MAX_LEVEL,
  PHASE_ASLEEP,
  PHASE_COMING,
  PHASE_GOING,
  PHASE_LEAVING,
  PHASE_STAYING,
} from '@nomos/sim-core';

// A town that wanders has no street life.
export const NO_ACTIVITY = -1;

// Snapshot v1 (interfaces.md): float32 x, float32 y, uint32 visual word.
export const SNAPSHOT_BYTES = 12;
export const SNAPSHOT_BUFFERS = 3;

// Ticks per tick of wall time at 1×; skipping and per-tier caps are M1.2's.
export const SPEEDS = [1, 4, 16] as const;
export type Speed = (typeof SPEEDS)[number];

export type AppMessage =
  | { type: 'init'; seed: number; tier: Tier; map: ArrayBuffer; checks: boolean; agents?: number } // agents: omitted, one blob to a bed of the map's homes; sent, that many in stand-in homes
  | { type: 'pause' }
  | { type: 'resume' }
  | { type: 'speed'; speed: Speed } // changes no state, so a watch-only run accepts it; a paused run keeps it for Play
  | { type: 'checkpoint' } // a worker cannot see pagehide, so the app asks for the checkpoint
  | { type: 'inspect'; x: number; y: number } // world pixels; a read-only query, answered even while a run plays
  | { type: 'inspectAgent'; agent: number } // a blob's row, for a card that refreshes; the same read-only answer as inspect
  | { type: 'open'; place: number; map: ArrayBuffer } // switch to settlement place, whose ground is the .nmap bytes in map; answered with opened, paused or not
  | { type: 'return'; buffer: ArrayBuffer };

// A town's economy after each day (M2.2b), oldest first. Arrays keep their length, so read days and trades for how much
// is filled; the rest is zero. Trades never name a buyer.
export interface EconomyMessage {
  type: 'economy';
  // Counted from 0; point i of a series is day `day - days + 1 + i`, days at most FEED_DAYS.
  day: number;
  days: number;
  // Cents a month.
  meanWageCents: Float64Array;
  unemploymentPpm: Float64Array;
  // Series g is good BREAD + g. Portions for a food, cents a unit for price, the posted mean on a day nothing sells.
  soldUnits: Float64Array[];
  stockUnits: Float64Array[];
  paidCents: Float64Array[];
  // Portions.
  eaten: Float64Array;
  spoiled: Float64Array;
  unmet: Float64Array;
  // Trade i, oldest first, for i below trades (at most FEED_TRADES): the day's last 8 foods, then its last 8 other goods.
  trades: number;
  tradeShop: Int32Array;
  tradeGood: Uint8Array;
  tradeUnits: Int32Array;
  tradeCents: Float64Array;
}

// good indexes GOOD_NAMES.
export interface Purchase {
  good: number;
  firm: number;
}

// strength runs from FRIEND_STRENGTH (48) to 255.
export interface Friend {
  row: number;
  nameKey: number;
  strength: number;
}

export const FRIENDS_SHOWN = 3;

export type WorkerMessage =
  | { type: 'ready'; agents: number }
  | { type: 'snapshot'; tick: number; count: number; buffer: ArrayBuffer }
  | { type: 'stats'; tick: number; systemMs: Record<string, number> } // keyed by SYSTEM_NAMES plus 'snapshot'
  | { type: 'checkpoint'; tick: number; state: ArrayBuffer }
  // The answer to open, once the switch lands at a day boundary (M2.2c): the town now live, which stays the old one if the
  // request is refused. width and height are tiles. Every snapshot posted before this is of the old town.
  | { type: 'opened'; place: number; agents: number; width: number; height: number; tick: number }
  // agent -1 means no blob found, with every later field 0, -1 or empty. employer is a firm row, employerGood its good (0
  // none), wage cents a month; -1, 0, 0 out of work. look is hue look % 6, eyes floor(look / 6) % 4, pattern
  // floor(look / 24). home and members (name keys, at most five) describe the household. bought is the day's first food and
  // first other good.
  //
  // The rest is street life (M3.2 Tasks 6 and 7). reason is 0 or the need + 1; needs run 0 (met) to MAX_LEVEL: hunger,
  // rest, fun, company. partner and partnerKey are set only while the snapshot shows the chat, host and hostKey only from
  // setting off on a visit until starting home, else -1 and 0. friends are up to FRIENDS_SHOWN, strongest first. A town
  // that wanders reports NO_ACTIVITY and empty needs, traits and friends.
  | {
      type: 'inspected';
      tick: number;
      agent: number;
      nameKey: number;
      cents: number;
      employer: number;
      employerGood: number;
      wage: number;
      look: number;
      action: number;
      home: number;
      members: number[];
      bought: Purchase[];
      activity: number;
      phase: number;
      reason: number;
      partner: number;
      partnerKey: number;
      needs: number[];
      traits: number[];
      friends: Friend[];
      host: number;
      hostKey: number;
    }
  | EconomyMessage;
