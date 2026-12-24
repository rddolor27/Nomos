import { computeContrastRatio } from '@nomos/render-gl';
import { expect, test } from 'vitest';
import { addSample, buildChartData, computeLevelRange, buildSeriesOptions, buildTableCells, type Plot } from '../src/panels/charts.ts';

// The page background in index.html, its --ui-bg token.
const PAGE = 0x20242c;

function buildPlot(labels: string[]): Plot {
  return { caption: 'Tick time by system (ms)', labels, samples: [] };
}

function listStrokes(count: number): string[] {
  const labels = Array.from({ length: count }, (_, index) => `system ${index}`);
  return buildSeriesOptions(labels)
    .slice(1)
    .map((series) => String(series.stroke));
}

test('keeps the last 20 samples', () => {
  const systems = buildPlot(['day']);
  for (let tick = 1; tick <= 25; tick++) addSample(systems, tick, [tick / 10]);

  expect(systems.samples.map((sample) => sample.tick)).toEqual(Array.from({ length: 20 }, (_, index) => index + 6));
});

test('turns a missing or non-finite timing into a gap', () => {
  const systems = buildPlot(['day', 'move', 'snapshot', 'other']);
  const reported: Record<string, number> = { day: 0.5, move: Number.NaN, snapshot: Number.POSITIVE_INFINITY };
  addSample(systems, 3, systems.labels.map((label) => reported[label]));

  expect(systems.samples).toEqual([{ tick: 3, values: [0.5, null, null, null] }]);
});

test('lines the series up for uPlot', () => {
  const systems = buildPlot(['day', 'move']);
  expect(buildChartData(systems)).toEqual([[], [], []]);

  addSample(systems, 10, [0.1, 0.2]);
  addSample(systems, 13, [0.3, Number.NaN]);

  expect(buildChartData(systems)).toEqual([
    [10, 13],
    [0.1, 0.3],
    [0.2, null],
  ]);
});

test('formats the data table in the en locale', () => {
  const systems = buildPlot(['day', 'move']);
  addSample(systems, 12_345, [0.1234, 1234.5]);
  addSample(systems, 12_348, [Number.NaN, 0]);

  expect(buildTableCells(systems)).toEqual([
    ['12,345', '0.12', '1,234.50'],
    ['12,348', '–', '0.00'],
  ]);
});

test('puts the tick first and the systems after it, in order', () => {
  const labels = buildSeriesOptions(['day', 'move', 'snapshot']).map((series) => series.label);

  expect(labels).toEqual(['Tick', 'day', 'move', 'snapshot']);
});

test('gives each of the first seven series its own colour and repeats them after that', () => {
  const strokes = listStrokes(9);

  expect(new Set(strokes.slice(0, 7)).size).toBe(7);
  expect(strokes.slice(7)).toEqual(strokes.slice(0, 2));
});

test('keeps a level half a percent from its edges, and pads a larger move by a tenth of it', () => {
  // The chart is unused: uPlot passes itself first.
  const chart = undefined as never;

  expect(computeLevelRange(chart, 100, 100)).toEqual([99.5, 100.5]);
  expect(computeLevelRange(chart, 90, 110)).toEqual([88, 112]);
  expect(computeLevelRange(chart, null, null)).toEqual([null, null]);
});

test('keeps every series colour 3:1 from the page', () => {
  for (const stroke of listStrokes(4)) {
    expect(computeContrastRatio(Number.parseInt(stroke.slice(1), 16), PAGE), stroke).toBeGreaterThanOrEqual(3);
  }
});
