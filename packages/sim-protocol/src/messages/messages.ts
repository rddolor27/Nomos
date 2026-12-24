import type { Tier } from '@nomos/sim-core';

export type { Tier };
export { TIER_AGENTS } from '@nomos/sim-core';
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

export const NO_ACTIVITY = -1;

// Snapshot v1 (interfaces.md): float32 x, float32 y, uint32 visual word.
export const SNAPSHOT_BYTES = 12;
export const SNAPSHOT_BUFFERS = 3;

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

// days and trades say how much of the fixed arrays is filled. Wages are cents a month, goods series g is good BREAD + g,
// price is cents a unit (the posted mean when nothing sells), eaten and food in portions. Trades never name a buyer.
export interface EconomyMessage {
  type: 'economy';
  // Counted from 0; point i of a series is day `day - days + 1 + i`.
  day: number;
  days: number;
  meanWageCents: Float64Array;
  unemploymentPpm: Float64Array;
  soldUnits: Float64Array[];
  stockUnits: Float64Array[];
  paidCents: Float64Array[];
  eaten: Float64Array;
  spoiled: Float64Array;
  unmet: Float64Array;
  trades: number;
  tradeShop: Int32Array;
  tradeGood: Uint8Array;
  tradeUnits: Int32Array;
  tradeCents: Float64Array;
}

export interface Purchase {
  good: number;
  firm: number;
}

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
  // A refused open answers with the old town still live. width and height are tiles; earlier snapshots are of the old one.
  | { type: 'opened'; place: number; agents: number; width: number; height: number; tick: number }
  // agent -1 is no blob, every later field 0, -1 or empty. employer is a firm row, wage cents a month, reason 0 or the
  // need + 1, needs 0 (met) to MAX_LEVEL as hunger, rest, fun, company. A town that wanders reports NO_ACTIVITY.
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
