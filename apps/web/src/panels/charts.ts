import uPlot from 'uplot';
import 'uplot/dist/uPlot.min.css';
import './charts.css';

export interface Charts {
  push(tick: number, systemMs: Record<string, number>, frameMs: number): void;
}

interface Sample {
  tick: number;
  values: (number | null)[];
}

// Shared by the chart and its table.
export interface Plot {
  caption: string;
  labels: string[];
  samples: Sample[];
}

interface View {
  plot: Plot;
  chart: uPlot;
  tbody: HTMLTableSectionElement;
}

const SAMPLES = 20;
const REFRESH_MS = 1000;
const CHART_HEIGHT = 200;
const MISSING = '–';
const SYSTEMS_CAPTION = 'Tick time by system (ms)';
const FRAME_CAPTION = 'Frame time (ms)';

// Okabe-Ito and Tol Bright grey (round 3's colour-blind-safe palettes), each at least 3:1 on --ui-bg.
const SERIES_COLOURS = ['#56B4E9', '#E69F00', '#BBBBBB', '#F0E442', '#009E73', '#D55E00', '#CC79A7'];
// Whole ticks only.
const TICK_INCREMENTS = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10_000, 20_000, 50_000, 100_000];
// Days; 21 is the economy's month, when its series step.
const DAY_INCREMENTS = [1, 7, 21, 42, 84];
// uPlot's default 50 px labels every other month in the 320 px side column.
const DAY_TICK_SPACE_PX = 36;
const LEVEL_MIN_PAD = 0.005;
const RANGE_PAD = 0.1;

const NUMBER = new Intl.NumberFormat('en', { maximumFractionDigits: 3 });
const MILLISECONDS = new Intl.NumberFormat('en', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// From index.html's tokens, read once at mount.
function buildBaseAxis(root: HTMLElement): uPlot.Axis {
  const tokens = getComputedStyle(root);
  const grid = { stroke: tokens.getPropertyValue('--ui-raised').trim() };
  return {
    stroke: tokens.getPropertyValue('--ui-text').trim(),
    grid,
    ticks: grid,
    values: (_, splits) => splits.map((split) => NUMBER.format(split)),
  };
}

function buildTickTimeAxes(root: HTMLElement): uPlot.Axis[] {
  const axis = buildBaseAxis(root);
  return [{ ...axis, label: 'Tick', incrs: TICK_INCREMENTS }, { ...axis, label: 'Time (ms)' }];
}

function buildDayAxes(root: HTMLElement, label: string): uPlot.Axis[] {
  const axis = buildBaseAxis(root);
  return [{ ...axis, label: 'Day', incrs: DAY_INCREMENTS, space: DAY_TICK_SPACE_PX }, { ...axis, label }];
}

function formatValue(format: Intl.NumberFormat, value: number | null): string {
  return value === null ? MISSING : format.format(value);
}

function toFiniteOrNull(value: number): number | null {
  return Number.isFinite(value) ? value : null;
}

export function addSample(plot: Plot, tick: number, values: number[]): void {
  plot.samples.push({ tick, values: values.map(toFiniteOrNull) });
  if (plot.samples.length > SAMPLES) plot.samples.shift();
}

export function buildChartData({ labels, samples }: Plot): uPlot.AlignedData {
  const series = labels.map((_, index) => samples.map((sample) => sample.values[index]));
  return [samples.map((sample) => sample.tick), ...series];
}

export function buildTableCells({ samples }: Plot): string[][] {
  return samples.map(({ tick, values }) => [
    formatValue(NUMBER, tick),
    ...values.map((ms) => formatValue(MILLISECONDS, ms)),
  ]);
}

export function buildSeriesOptions(labels: string[]): uPlot.Series[] {
  const tick: uPlot.Series = { label: 'Tick', value: (_, value) => formatValue(NUMBER, value) };
  const systems = labels.map(
    (label, index): uPlot.Series => ({
      label,
      stroke: SERIES_COLOURS[index % SERIES_COLOURS.length],
      width: 2,
      points: { show: false },
      value: (_, ms) => formatValue(MILLISECONDS, ms),
    }),
  );
  return [tick, ...systems];
}

export function buildElement<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  text = '',
  ...children: Node[]
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  element.textContent = text;
  element.append(...children);
  return element;
}

export function buildDataTable(
  caption: string,
  headings: readonly string[],
  tbody: HTMLTableSectionElement,
): HTMLTableElement {
  const columns = headings.map((heading) => Object.assign(buildElement('th', heading), { scope: 'col' }));
  return buildElement('table', '', buildElement('caption', caption), buildElement('thead', '', buildElement('tr', '', ...columns)), tbody);
}

// Writes only changed cells.
export function setRows(tbody: HTMLTableSectionElement, rows: readonly (readonly string[])[]): void {
  while (tbody.rows.length > rows.length) tbody.deleteRow(-1);
  for (let r = 0; r < rows.length; r++) {
    const row = r < tbody.rows.length ? tbody.rows[r] : tbody.insertRow();
    const texts = rows[r];
    for (let c = 0; c < texts.length; c++) {
      const cell = c < row.cells.length ? row.cells[c] : row.insertCell();
      if (cell.textContent !== texts[c]) cell.textContent = texts[c];
    }
  }
}

function fitWidth(chart: uPlot, host: HTMLElement): void {
  new ResizeObserver(() => {
    if (host.clientWidth !== chart.width) chart.setSize({ width: host.clientWidth, height: CHART_HEIGHT });
  }).observe(host);
}

function createView(root: HTMLElement, plot: Plot, axes: uPlot.Axis[]): View {
  const host = buildElement('div');
  const tbody = buildElement('tbody');
  const table = buildDataTable(plot.caption, ['Tick', ...plot.labels], tbody);
  const details = buildElement('details', '', buildElement('summary', 'Data table'), table);
  root.append(buildElement('figure', '', buildElement('figcaption', plot.caption), host, details));

  const chart = new uPlot(
    {
      width: host.clientWidth,
      height: CHART_HEIGHT,
      scales: { x: { time: false } },
      axes,
      series: buildSeriesOptions(plot.labels),
    },
    buildChartData(plot),
    host,
  );
  // Assistive tech skips uPlot's legend, as the data table has the same labels.
  chart.root.querySelector('.u-legend')?.setAttribute('aria-hidden', 'true');
  fitWidth(chart, host);
  return { plot, chart, tbody };
}

function render({ plot, chart, tbody }: View): void {
  chart.setData(buildChartData(plot));
  setRows(tbody, buildTableCells(plot));
}

// A level that barely moves gets half a percent each side, so a step doesn't read as a cliff.
export function computeLevelRange(_chart: uPlot, min: number | null, max: number | null): uPlot.Range.MinMax {
  if (min === null || max === null) return [null, null];
  const pad = Math.max((max - min) * RANGE_PAD, Math.abs(max) * LEVEL_MIN_PAD);
  return [min - pad, max + pad];
}

// A flat axis would hide a price or wage's level; a rate's floor is 0.
const DAY_RANGES: Record<'level' | 'zero', uPlot.Scale.Range> = { level: computeLevelRange, zero: [0, null] };

export interface DaySpec {
  title: string;
  // Carries the unit.
  axis: string;
  labels: readonly string[];
  // Indexes into SERIES_COLOURS.
  colours: readonly number[];
  range: keyof typeof DAY_RANGES;
}

// M2.2b. No cursor, since the table holds every value. The caller refills the arrays in place.
export class DayChart {
  private readonly chart: uPlot;
  private readonly tbody: HTMLTableSectionElement;
  private readonly latest: HTMLElement;
  private readonly views: uPlot.AlignedData[];
  private readonly several: boolean;

  constructor(root: HTMLElement, spec: DaySpec, days: Float64Array, values: readonly Float64Array[]) {
    const host = buildElement('div');
    this.latest = buildElement('span');
    this.tbody = buildElement('tbody');
    this.several = spec.labels.length > 1;
    const table = buildDataTable(spec.title, ['Day', ...spec.labels], this.tbody);
    const details = buildElement('details', '', buildElement('summary', 'Data table'), table);
    root.append(buildElement('figure', '', buildElement('figcaption', spec.title, this.latest), host, details));

    this.views = Array.from({ length: days.length + 1 }, (_, count) => [
      days.subarray(0, count),
      ...values.map((series) => series.subarray(0, count)),
    ]);
    const lines = spec.labels.map(
      (label, index): uPlot.Series => ({ label, stroke: SERIES_COLOURS[spec.colours[index]], width: 2 }),
    );
    this.chart = new uPlot(
      {
        width: host.clientWidth,
        height: CHART_HEIGHT,
        legend: { show: this.several, live: false },
        cursor: { show: false },
        scales: { x: { time: false }, y: { range: DAY_RANGES[spec.range] } },
        axes: buildDayAxes(root, spec.axis),
        series: [{}, ...lines],
      },
      this.views[0],
      host,
    );
    // The data table has the same names, so assistive tech skips the legend.
    this.chart.root.querySelector('.u-legend')?.setAttribute('aria-hidden', 'true');
    fitWidth(this.chart, host);
  }

  // Rows are newest first; rows[0][1] is the first series' latest value.
  show(count: number, rows: readonly (readonly string[])[]): void {
    this.chart.setData(this.views[count]);
    setRows(this.tbody, rows);
    if (!this.several) this.latest.textContent = rows[0][1];
  }
}

// Draws nothing until the first stats, which name the systems.
export function mountCharts(root: HTMLElement): Charts {
  let plots: [Plot, Plot] | null = null;
  let views: View[] | null = null;
  let changed = false;

  setInterval(() => {
    if (!plots || !changed) return;
    changed = false;
    views ??= plots.map((plot) => createView(root, plot, buildTickTimeAxes(root)));
    views.forEach(render);
  }, REFRESH_MS);

  return {
    push(tick, systemMs, frameMs) {
      plots ??= [
        { caption: SYSTEMS_CAPTION, labels: Object.keys(systemMs), samples: [] },
        { caption: FRAME_CAPTION, labels: ['frame'], samples: [] },
      ];
      const [systems, frame] = plots;
      addSample(systems, tick, systems.labels.map((label) => systemMs[label]));
      addSample(frame, tick, [frameMs]);
      changed = true;
    },
  };
}
