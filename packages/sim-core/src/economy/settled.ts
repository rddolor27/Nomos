import { floorDiv } from '../maths/int.ts';
import { createFoldedRecord } from '../spawn/fold.ts';
import { DAYS_PER_MONTH } from '../time/calendar.ts';
import { createWorld } from '../world/world.ts';
import { economyDay } from './economy.ts';
import type { EconomyParams } from './params.ts';
import { startEconomy } from './start.ts';

// R* comes from this seed's hand-built city (M2.2 Ruling 12).
const SOURCE_SEED = 42;

// R*: the preset's hand-built city, run to the first month end on or after its burn-in, and folded into a ledger record.
export function settledRecord(preset: EconomyParams): Float64Array {
  const world = createWorld(SOURCE_SEED, 'phone', undefined, preset.households);
  startEconomy(world, preset);
  const days = floorDiv(preset.burnInDays + DAYS_PER_MONTH - 1, DAYS_PER_MONTH) * DAYS_PER_MONTH;
  for (let day = 0; day < days; day++) economyDay(world, preset, day);
  return createFoldedRecord(world);
}
