import type { Tier } from '@nomos/sim-core';

export type { Tier };
export { TIER_AGENTS } from '@nomos/sim-core';
// The codes `inspected` carries for a blob's life (M3.2 Task 6), which the card words: why it is where it is, how, and its needs.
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

// The activity of a blob in a town that wanders, which has no street life to report.
export const NO_ACTIVITY = -1;

// Snapshot v1 (interfaces.md): float32 x, float32 y and the uint32 visual word, in three pooled buffers that circulate.
export const SNAPSHOT_BYTES = 12;
export const SNAPSHOT_BUFFERS = 3;

// The ticks the worker runs for each tick of wall time at 1×. Skipping and per-tier caps are M1.2's.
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

// A town's economy after each of its days (M2.2b): the last days of each figure, oldest first, and the day's last trades.
// Every array keeps its length from one message to the next, so read days and trades for how much of each is filled; the
// rest is zero. The trades name the shop and its good and never a buyer.
export interface EconomyMessage {
  type: 'economy';
  // The day that just ended, counted from 0. Point i of every series is day `day - days + 1 + i`, and days is at most
  // FEED_DAYS.
  day: number;
  days: number;
  // The firms' mean wage, in cents a month.
  meanWageCents: Float64Array;
  // The share of households out of work, in parts per million.
  unemploymentPpm: Float64Array;
  // Per town good, BREAD to FUEL: series g is good BREAD + g, and FEED_GOODS long. Units sold in the day and in stock at
  // its end, portions for a food, and the price paid in cents a unit, which is the posted mean on a day nothing sells.
  soldUnits: Float64Array[];
  stockUnits: Float64Array[];
  paidCents: Float64Array[];
  // The day's food in portions: eaten, spoiled across the four foods, and wanted but never bought.
  eaten: Float64Array;
  spoiled: Float64Array;
  unmet: Float64Array;
  // Trade i, oldest first, is tradeUnits[i] units of tradeGood[i] bought from firm row tradeShop[i] for tradeCents[i]
  // cents, for i below trades, which is at most FEED_TRADES. The day's last 8 foods come first, then its last 8 other goods.
  trades: number;
  tradeShop: Int32Array;
  tradeGood: Uint8Array;
  tradeUnits: Int32Array;
  tradeCents: Float64Array;
}

// One purchase of the day: the good (an index into GOOD_NAMES) and the firm row it was bought from.
export interface Purchase {
  good: number;
  firm: number;
}

// One of a blob's friends for its card (M3.2 Task 7): the friend's row, the name key to word its name by, and how close they are,
// from FRIEND_STRENGTH (48) to 255.
export interface Friend {
  row: number;
  nameKey: number;
  strength: number;
}

// The most friends a card lists, the strongest first.
export const FRIENDS_SHOWN = 3;

export type WorkerMessage =
  | { type: 'ready'; agents: number }
  | { type: 'snapshot'; tick: number; count: number; buffer: ArrayBuffer }
  | { type: 'stats'; tick: number; systemMs: Record<string, number> } // keyed by SYSTEM_NAMES plus 'snapshot'
  | { type: 'checkpoint'; tick: number; state: ArrayBuffer }
  // The answer to open, once the switch has landed at a day boundary (M2.2c): the town live now, which is the place asked
  // for, or the one that stays live when the request names the live town or the sim refuses it. agents is its blobs and
  // width and height its ground in tiles. The tick is the world's after the step that ran the boundary, and the town's
  // first snapshot follows. Every snapshot posted before this message is of the old town.
  | { type: 'opened'; place: number; agents: number; width: number; height: number; tick: number }
  // agent -1: no blob within a tile, or for inspectAgent no blob in that row, and every field after it 0, -1 or empty. employer is the employing firm's row, employerGood
  // its good (0 for none) and wage its pay in cents a month, or -1, 0 and 0 for someone out of work. look is one of the 96
  // (hue look % 6, eyes floor(look / 6) % 4, pattern floor(look / 24)) and action an ACTION_* code, both as the snapshot's
  // visual word holds them. home is the row of the household's home, or -1, and members the name keys of the other people
  // in its household, in household order: none for someone who lives alone, and at most five. bought is what the economy day
  // sold the blob today, from the errand store: the first food it bought and the first other good, in that order, and none
  // before it has bought any.
  //
  // The last ten fields are the blob's life (M3.2 Tasks 6 and 7), read from the errand and life stores of a town with streets. activity
  // is its ACTIVITY_* and phase its PHASE_* (where and how it is), reason what drove a free-time choice (0 for none, else the need
  // + 1), and needs the four levels from 0, met, to MAX_LEVEL, hunger, rest, fun and company, as of tick. partner is the row of the
  // blob it is chatting with, while the snapshot shows the chat, and partnerKey that blob's name key; they are -1 and 0 otherwise.
  // traits are sociable, homebody and restless, 0 to 255 each. A town that wanders has no street life, so there activity is
  // NO_ACTIVITY, and needs and traits are empty. friends (Task 7) are up to FRIENDS_SHOWN of the blob's friends, the strongest
  // first: those it remembers at FRIEND_STRENGTH or more, each with its row, name key and strength. A blob with none, and a town
  // that wanders, have an empty list. host is the row of the friend whose home the blob visits, and hostKey that blob's name key,
  // from the tick it sets off until it starts home, which is while its activity is ACTIVITY_VISIT and it is not yet walking back;
  // they are -1 and 0 otherwise.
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
