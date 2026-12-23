import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { FIRST_WALKING, PHASE_KEEPING } from '../src/street/errands.ts';
import {
  computeAwayRow,
  checkGoldens,
  checkKernels,
  computeEconomyHash,
  hashSpawn,
  computeStreetsHash,
  hashSwitch,
  computeTownHash,
  hashVisit,
  type Goldens,
  type KernelFixture,
} from './engines/checks.ts';
import { buildStreetTown } from './engines/street-town.ts';
import { run } from './run.ts';

const kernels: KernelFixture = JSON.parse(readFileSync(new URL('./fixtures/kernels.json', import.meta.url), 'utf8'));
const goldens: Goldens = JSON.parse(readFileSync(new URL('./fixtures/goldens.json', import.meta.url), 'utf8'));
const CLI = fileURLToPath(new URL('../../../tools/cli/src/main.ts', import.meta.url));

describe('the engine checks', { timeout: 30_000 }, () => {
  it('matches the goldens in Node', () => {
    expect(goldens.spawn.hashes).toHaveLength(20);
    expect(checkGoldens(goldens)).toEqual({ cases: 10 + 20, failures: [] });
  });

  it('reports a wrong economy hash, and a run that depends on its seed and its months', () => {
    const { seed, tier, months } = goldens.economy;
    const wrong = {
      ...goldens,
      hashes: {},
      spawn: { ...goldens.spawn, hashes: [] },
      economy: { ...goldens.economy, hash: '00000000' },
    };
    const { failures } = checkGoldens(wrong);
    expect(failures).toHaveLength(1);
    expect(failures[0]).toContain('economy');
    expect(new Set([goldens.economy.hash, computeEconomyHash(seed + 1, tier, months), computeEconomyHash(seed, tier, months + 1)]).size).toBe(3);
  });

  it('reports a wrong town hash, and a town that depends on its seed and its crowd', () => {
    const { seed, tier, people, ticks } = goldens.town;
    const wrong = {
      ...goldens,
      hashes: {},
      spawn: { ...goldens.spawn, hashes: [] },
      town: { ...goldens.town, hash: '00000000' },
    };
    const { failures } = checkGoldens(wrong);
    expect(failures).toHaveLength(1);
    expect(failures[0]).toContain('town');
    expect(new Set([goldens.town.hash, computeTownHash(seed + 1, tier, people, ticks), computeTownHash(seed, tier, people + 1, ticks)]).size).toBe(3);
  });

  it('reports a wrong switch hash, and a switch that depends on its seed and its requests', () => {
    const { seed, tier, people, requests, ticks } = goldens.switch;
    const wrong = {
      ...goldens,
      hashes: {},
      spawn: { ...goldens.spawn, hashes: [] },
      switch: { ...goldens.switch, hash: '00000000' },
    };
    const { failures } = checkGoldens(wrong);
    expect(failures).toHaveLength(1);
    expect(failures[0]).toContain('switch');
    const unswitched = hashSwitch(seed, tier, people, [], ticks);
    const switchedOnce = hashSwitch(seed, tier, people, requests.slice(0, 1), ticks);
    expect(new Set([goldens.switch.hash, hashSwitch(seed + 1, tier, people, requests, ticks), unswitched, switchedOnce]).size).toBe(4);
  });

  it('reports a wrong away row, and a row that depends on its seed and its months', () => {
    const { seed, people, largestHome, months, row } = goldens.away;
    const wrong = {
      ...goldens,
      hashes: {},
      spawn: { ...goldens.spawn, hashes: [] },
      away: { ...goldens.away, row: row.map((value, field) => (field === 0 ? value + 1 : value)) },
    };
    const { failures } = checkGoldens(wrong);
    expect(failures).toHaveLength(1);
    expect(failures[0]).toContain('away');
    const rows = [row, computeAwayRow(seed + 1, people, largestHome, months), computeAwayRow(seed, people, largestHome, months + 1)];
    expect(new Set(rows.map((each) => each.join())).size).toBe(3);
  });

  it('reports a wrong first-visit hash, and a visit that depends on its seed and its day', () => {
    const { seed, tier, people, day } = goldens.visit;
    const wrong = {
      ...goldens,
      hashes: {},
      spawn: { ...goldens.spawn, hashes: [] },
      visit: { ...goldens.visit, hash: '00000000' },
    };
    const { failures } = checkGoldens(wrong);
    expect(failures).toHaveLength(1);
    expect(failures[0]).toContain('visit');
    const hashes = [goldens.visit.hash, hashVisit(seed + 1, tier, people, day), hashVisit(seed, tier, people, day + 21)];
    expect(new Set(hashes).size).toBe(3);
  });

  it('reports a wrong streets hash, and a street day that depends on its seed and its crowd', () => {
    const { seed, tier, people, ticks } = goldens.streets;
    const wrong = {
      ...goldens,
      hashes: {},
      spawn: { ...goldens.spawn, hashes: [] },
      streets: { ...goldens.streets, hash: '00000000' },
    };
    const { failures } = checkGoldens(wrong);
    expect(failures).toHaveLength(2);
    expect(failures[0]).toContain('streets');
    expect(failures[1]).toContain('streets restored');
    const hashes = [goldens.streets.hash, computeStreetsHash(seed + 1, tier, people, ticks), computeStreetsHash(seed, tier, people + 1, ticks)];
    expect(new Set(hashes).size).toBe(3);
  });

  it('checkpoints the street town while most blobs walk to work and a stall has its keeper', () => {
    const { seed, tier, people, saved } = goldens.streets;
    const { agents, errands } = run(buildStreetTown(seed, tier, people), saved);
    let walking = 0;
    for (let blob = 0; blob < agents.count[0]; blob++) walking += errands.phase[blob] >= FIRST_WALKING ? 1 : 0;
    expect(walking).toBeGreaterThan(people / 2);
    const stall = errands.shopStall.indexOf(1);
    expect(errands.phase[errands.keeper[stall] - 1]).toBe(PHASE_KEEPING);
  });

  it('reports a wrong spawn hash, and spawns that depend on their record', () => {
    const { seed, hashes } = goldens.spawn;
    const wrongHashes = hashes.map((hash, index) => (index === 3 ? '00000000' : hash));
    const wrong = { ...goldens, hashes: {}, spawn: { seed, hashes: wrongHashes } };
    const { failures } = checkGoldens(wrong);
    expect(failures).toHaveLength(1);
    expect(failures[0]).toContain('spawn');
    expect(failures[0]).toContain('"index":3');
    expect(new Set(hashes).size).toBe(hashes.length);
    expect(hashSpawn(seed + 1, 0)).not.toBe(hashes[0]);
  });

  it('agrees with the CLI', () => {
    const printed = execFileSync(process.execPath, [CLI, '--seed', '42', '--tier', 'phone', '--ticks', '1000'], {
      encoding: 'utf8',
    });
    expect(printed.trim()).toBe(`seed=42 tier=phone tick=${goldens.ticks} hash=${goldens.hashes['42/phone']}`);
  });

  it('reports a wrong vector', () => {
    expect(checkKernels(kernels).failures).toEqual([]);
    const wrong = structuredClone(kernels);
    wrong.fbm[0].out += 1;
    const { failures } = checkKernels(wrong);
    expect(failures).toHaveLength(1);
    expect(failures[0]).toContain('fbm');
  });
});
