import { describe, expect, it } from 'vitest';
import { CITY } from '../src/economy/city.ts';
import { CITY_RECORD } from '../src/economy/city-record.ts';
import { TIER_AGENTS, TIER_MEMORY_BYTES } from '../src/memory/tiers.ts';
import { PPM } from '../src/money/ppm.ts';
import * as streams from '../src/random/streams.ts';
import { AWAY_DRAW, getStreamLayer } from '../src/random/streams.ts';
import { AWAY_FIELDS, stepAwayTown, stepAwayTowns } from '../src/spawn/away.ts';
import { AWAY_LEVEL_PPM, AWAY_NOISE_PPM, AWAY_SHARE_PPM } from '../src/spawn/away-rates.ts';
import { foldToLedger } from '../src/spawn/fold.ts';
import { createStandInTownHomes } from '../src/spawn/homes.ts';
import {
  LEDGER_EMPLOYED,
  LEDGER_FIELDS,
  LEDGER_FIRMS,
  LEDGER_FIRM_CASH,
  LEDGER_HOUSEHOLDS,
  LEDGER_HOUSEHOLD_CASH,
  LEDGER_PRICE,
  LEDGER_STOCK,
  LEDGER_UNEMPLOYED,
  checkRecord,
  countPopulation,
  fillTownRecord,
} from '../src/spawn/record.ts';
import { spawnFromLedger } from '../src/spawn/spawn.ts';
import { layoutWorld } from '../src/world/world.ts';
import { sumRecordCashCents } from './books.ts';

const SEED = 42;
const HIGHCOURT_BEDS = 2_688;
const HIGHCOURT_LARGEST_HOME = 24;
const EMPTY = new Array<number>(LEDGER_FIELDS).fill(0);
// checkRecord reads only the world's room for agents and firms.
const room = layoutWorld(1, 'phone', TIER_AGENTS.phone, TIER_MEMORY_BYTES.phone);

function buildTownRow(people: number, largestHome = 6): Float64Array {
  const row = new Float64Array(LEDGER_FIELDS);
  fillTownRecord(people, largestHome, row);
  return row;
}

function buildHighcourtRow(): Float64Array {
  return buildTownRow(HIGHCOURT_BEDS, HIGHCOURT_LARGEST_HOME);
}

function buildTable(...rows: ArrayLike<number>[]): Float64Array {
  const table = new Float64Array(rows.length * LEDGER_FIELDS);
  rows.forEach((row, town) => table.set(row, town * LEDGER_FIELDS));
  return table;
}

function readTownRow(table: Float64Array, town: number): number[] {
  return Array.from(table.subarray(town * LEDGER_FIELDS, (town + 1) * LEDGER_FIELDS));
}

function createScratchRecord(): Float64Array {
  return new Float64Array(LEDGER_FIELDS);
}

// The level an away town of 1,000 people drifts to: the live town's mean, the first record's field times its fitted level.
function computeLiveMean(field: number): number {
  return (CITY_RECORD[field] * AWAY_LEVEL_PPM[AWAY_FIELDS.indexOf(field)]) / PPM;
}

// A -0 in a row would change the state hash that later carries the table.
function hasNegativeZero(table: Float64Array): boolean {
  return Array.from(table.keys()).some((field) => Object.is(table[field], -0));
}

// A table of one row, after months 1 to `months`.
function stepRow(row: ArrayLike<number>, months: number, seed = SEED): Float64Array {
  const table = buildTable(row);
  const anchor = createScratchRecord();
  for (let month = 1; month <= months; month++) stepAwayTown(table, 0, seed, month, anchor);
  return table;
}

// Highcourt at `town` of three, after one step.
function stepHighcourtOnce(seed: number, month: number, town: number): number[] {
  const table = buildTable(buildHighcourtRow(), buildHighcourtRow(), buildHighcourtRow());
  stepAwayTown(table, town, seed, month, createScratchRecord());
  return readTownRow(table, town);
}

describe('the away stream', () => {
  it('is the first ledger stream, and no other stream shares it', () => {
    expect(AWAY_DRAW).toBe(0x201);
    expect(getStreamLayer(AWAY_DRAW)).toBe('ledger');
    expect(Object.values(streams).filter((stream) => stream === AWAY_DRAW)).toHaveLength(1);
  });
});

describe('stepAwayTown', () => {
  it("keeps Highcourt's people, households, firms and cash total exact for 120 months, within checkRecord", () => {
    const first = buildHighcourtRow();
    const table = buildTable(first);
    const anchor = createScratchRecord();
    const unmoved = [...Array(LEDGER_HOUSEHOLDS + 6).keys(), LEDGER_FIRMS, LEDGER_STOCK, LEDGER_FIRM_CASH];
    const wrong: string[] = [];
    const employed = new Set<number>();
    for (let month = 1; month <= 120; month++) {
      stepAwayTown(table, 0, SEED, month, anchor);
      employed.add(table[LEDGER_EMPLOYED]);
      for (const field of unmoved) if (table[field] !== first[field]) wrong.push(`month ${month} field ${field}`);
      if (sumRecordCashCents(table) !== sumRecordCashCents(first)) wrong.push(`month ${month} cash`);
      if (table[LEDGER_EMPLOYED] + table[LEDGER_UNEMPLOYED] !== HIGHCOURT_BEDS) wrong.push(`month ${month} people`);
      if (hasNegativeZero(table)) wrong.push(`month ${month} negative zero`);
      expect(() => checkRecord(table, room), `month ${month}`).not.toThrow();
    }

    expect(wrong).toEqual([]);
    expect(countPopulation(table)).toBe(HIGHCOURT_BEDS);
    expect(employed.size).toBeGreaterThan(30);
  });

  it("returns stock and the firms' cash to the first record's, and gives the households the rest of the total", () => {
    const first = buildHighcourtRow();
    const row = Float64Array.from(first);
    row[LEDGER_STOCK] *= 2;
    row[LEDGER_FIRM_CASH] -= 1_000_000;
    row[LEDGER_HOUSEHOLD_CASH] += 1_000_000;
    const after = readTownRow(stepRow(row, 1), 0);
    const fields = [LEDGER_STOCK, LEDGER_FIRM_CASH, LEDGER_HOUSEHOLD_CASH];

    expect(fields.map((field) => after[field])).toEqual(fields.map((field) => first[field]));
  });

  it('gives a row that spawns and folds back to itself', () => {
    const row = readTownRow(stepRow(CITY_RECORD, 12), 0);
    const world = layoutWorld(SEED, 'phone', 1_024, 1 << 20);
    spawnFromLedger(world, Float64Array.from(row), createStandInTownHomes(world.ground, 1_000), CITY, 0, 0);
    const folded = createScratchRecord();
    foldToLedger(world, folded);

    expect(row).not.toEqual(Array.from(CITY_RECORD));
    expect(Array.from(folded)).toEqual(row);
  });

  it('is a function of its row and keys alone: neighbours, the scratch row and call order change nothing', () => {
    const alone = buildTable(EMPTY, buildHighcourtRow());
    const beside = buildTable(buildTownRow(300), buildHighcourtRow(), buildTownRow(69));
    stepAwayTown(alone, 1, SEED, 7, createScratchRecord());
    stepAwayTown(beside, 2, SEED, 7, createScratchRecord());
    stepAwayTown(beside, 1, SEED, 7, createScratchRecord().fill(123_456));
    stepAwayTown(beside, 0, SEED, 7, createScratchRecord());

    expect(readTownRow(beside, 1)).toEqual(readTownRow(alone, 1));
    expect(readTownRow(alone, 1)).not.toEqual(Array.from(buildHighcourtRow()));
  });

  it('draws apart by seed, by month and by town', () => {
    const steps = [stepHighcourtOnce(SEED, 7, 1), stepHighcourtOnce(SEED + 1, 7, 1), stepHighcourtOnce(SEED, 8, 1), stepHighcourtOnce(SEED, 7, 2)];

    expect(new Set(steps.map((step) => step.join())).size).toBe(4);
  });

  it("pulls a row at three times its record's unemployment back toward the live mean within 12 months", () => {
    const row = Float64Array.from(CITY_RECORD);
    row[LEDGER_UNEMPLOYED] *= 3;
    row[LEDGER_EMPLOYED] = 1_000 - row[LEDGER_UNEMPLOYED];
    const measureGap = (employed: number): number => Math.abs(employed - computeLiveMean(LEDGER_EMPLOYED));

    for (const seed of [SEED, SEED + 1]) {
      expect(measureGap(stepRow(row, 12, seed)[LEDGER_EMPLOYED]), `seed ${seed}`).toBeLessThan(measureGap(row[LEDGER_EMPLOYED]));
    }
  });

  it("closes a price's gap to the live mean by the fitted share on average, though that is under a cent a month", () => {
    const gap = 20;
    const months = 20_000;
    const share = AWAY_SHARE_PPM[AWAY_FIELDS.indexOf(LEDGER_PRICE)] / PPM;
    const mean = computeLiveMean(LEDGER_PRICE);
    const start = Math.round(mean) + gap;
    const row = createScratchRecord();
    const anchor = createScratchRecord();
    let total = 0;
    for (let month = 1; month <= months; month++) {
      row.set(CITY_RECORD);
      row[LEDGER_PRICE] = start;
      stepAwayTown(row, 0, SEED, month, anchor);
      total += row[LEDGER_PRICE];
    }

    expect(Math.abs(total / months - (mean + (start - mean) * (1 - share)))).toBeLessThan(0.12);
  });

  it('holds the fitted spread about the live mean, not the first record, at 1,000 people for 20,000 months', () => {
    const months = 20_000;
    const table = buildTable(CITY_RECORD);
    const anchor = createScratchRecord();
    const series = Array.from(AWAY_FIELDS, () => new Float64Array(months));
    for (let month = 1; month <= months; month++) {
      stepAwayTown(table, 0, SEED, month, anchor);
      for (let drift = 0; drift < AWAY_FIELDS.length; drift++) series[drift][month - 1] = table[AWAY_FIELDS[drift]];
    }

    for (let drift = 0; drift < AWAY_FIELDS.length; drift++) {
      const record = CITY_RECORD[AWAY_FIELDS[drift]];
      const share = AWAY_SHARE_PPM[drift] / PPM;
      const wanted = ((AWAY_NOISE_PPM[drift] / PPM) * record) / Math.sqrt(1 - (1 - share) * (1 - share));
      const mean = series[drift].reduce((sum, x) => sum + x, 0) / months;
      const spread = Math.sqrt(series[drift].reduce((sum, x) => sum + (x - mean) * (x - mean), 0) / months);

      expect(share, `share ${drift}`).toBeGreaterThanOrEqual(0.01);
      expect(Math.abs(spread / wanted - 1), `spread ${drift}`).toBeLessThan(0.2);
      expect(Math.abs(mean - computeLiveMean(AWAY_FIELDS[drift])), `mean ${drift}`).toBeLessThan(wanted / 2);
    }
  });

  it('replays: Highcourt after 12 months on seed 42 is these 14 fields', () => {
    expect(readTownRow(stepRow(buildHighcourtRow(), 12), 0)).toEqual([
      229, 272, 194, 165, 77, 48, 2_472, 216, 268, 798_803_642, 34_476_357, 3_360, 142_931, 117_290,
    ]);
  });

  it('leaves a row with no people untouched, and the scratch row as it was', () => {
    const table = new Float64Array(LEDGER_FIELDS);
    const anchor = createScratchRecord().fill(5);
    stepAwayTown(table, 0, SEED, 3, anchor);

    expect(Array.from(table)).toEqual(EMPTY);
    expect(Array.from(anchor)).toEqual(new Array<number>(LEDGER_FIELDS).fill(5));
  });

  it('keeps a town of 7 people and 7 firms within bounds for 1,000 months, and still moves it', () => {
    const first = buildTownRow(7);
    const table = buildTable(first);
    const anchor = createScratchRecord();
    const employed = new Set<number>();
    const negative: number[] = [];
    for (let month = 1; month <= 1_000; month++) {
      stepAwayTown(table, 0, SEED, month, anchor);
      employed.add(table[LEDGER_EMPLOYED]);
      if (hasNegativeZero(table)) negative.push(month);
      expect(() => checkRecord(table, room), `month ${month}`).not.toThrow();
    }

    expect([table[LEDGER_FIRMS], countPopulation(table), sumRecordCashCents(table)]).toEqual([7, 7, sumRecordCashCents(first)]);
    expect(negative).toEqual([]);
    // Noise this wide for 7 people meets the cap of everyone employed.
    expect([employed.size > 2, employed.has(7)]).toEqual([true, true]);
  });
});

describe('stepAwayTowns', () => {
  it('steps every row with people but the live one, each as it steps alone', () => {
    const rows = [buildHighcourtRow(), EMPTY, CITY_RECORD, buildTownRow(69)];
    const table = buildTable(...rows);
    stepAwayTowns(table, 2, SEED, 5, createScratchRecord());

    expect(readTownRow(table, 1)).toEqual(EMPTY);
    expect(readTownRow(table, 2)).toEqual(Array.from(CITY_RECORD));
    for (const town of [0, 3]) {
      const alone = buildTable(...rows);
      stepAwayTown(alone, town, SEED, 5, createScratchRecord());
      expect(readTownRow(table, town), `town ${town}`).toEqual(readTownRow(alone, town));
      expect(readTownRow(table, town), `town ${town}`).not.toEqual(Array.from(rows[town]));
    }
  });

  it('steps every row when no town is live', () => {
    const table = buildTable(buildTownRow(300), buildTownRow(300));
    stepAwayTowns(table, -1, SEED, 5, createScratchRecord());

    expect(readTownRow(table, 0)).not.toEqual(Array.from(buildTownRow(300)));
    expect(readTownRow(table, 1)).not.toEqual(Array.from(buildTownRow(300)));
  });
});
