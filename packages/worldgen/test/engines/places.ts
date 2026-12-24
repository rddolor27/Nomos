// Free of Node imports, like stages.ts. tools/worldgen/place_goldens.py's folds, line for line: a place's context, its
// site after each stage group of build_settlement, and its layout, checked against the committed prints.
import {
  NO_CODE,
  PLACE_EMOTES,
  PLACE_EXPRESSIONS,
  PLACE_FACINGS,
  PLACE_JOBS,
  PLACE_POSES,
  type PlaceLayout,
} from '@nomos/sim-protocol/place';
import { buildPlace, SETTLEMENT_STAGES, createSite } from '../../src/place/build.ts';
import type { PlaceContext } from '../../src/place/context.ts';
import { listPlaceContexts } from '../../src/place/contexts.ts';
import { buildLayout } from '../../src/place/layout.ts';
import type { Person, Site, Sprite } from '../../src/place/site.ts';
import { layGround } from '../../src/place/terrain.ts';
import { buildVista } from '../../src/place/vista.ts';
import { generateWorld } from '../../src/world/generate.ts';
import { foldParts, toHex8 } from './fold.ts';

export interface PlaceGoldens {
  version: number;
  stages: { settlement: string[]; vista: string[] };
  kinds: string[];
  // Hand-made places that reach what the golden worlds' places do not (place_goldens.py's PINNED).
  pinned: { name: string; context: PlaceContext; prints: string }[];
  worlds: { seed: number; settlements: number; places: string[] }[];
}

export interface PlaceReport {
  places: number;
  failures: string[];
}

// The share of the place goldens that Vitest and the browser spec check, besides the pinned places: all 20 worlds took
// about 3 minutes.
export const ENGINE_WORLDS = 2;

const CONTEXT_FIELDS = [
  'seed',
  'name',
  'biome',
  'temperature',
  'moisture',
  'tier',
  'population',
  'sea',
  'coast',
  'river',
  'roads',
  'farmland',
  'landmarks',
  'wonder',
] as const;
function encodeText(s: string): number[] {
  return Array.from(s, (c) => c.charCodeAt(0));
}

// json.dumps of the context with compact separators, as Python writes it.
export function foldContext(ctx: PlaceContext): number {
  return foldParts(encodeText(JSON.stringify(Object.fromEntries(CONTEXT_FIELDS.map((field) => [field, ctx[field]])))));
}

function encodeSprites(items: readonly Sprite[]): number[] {
  return items.flatMap((s) => [s.category.length + 1 + s.name.length, ...encodeText(`${s.category}/${s.name}`), s.x, s.y]);
}

function findCode(list: readonly string[], value: string | null): number {
  return value === null ? NO_CODE : list.indexOf(value);
}

function encodePerson(p: Person): number[] {
  return [
    p.look,
    findCode(PLACE_POSES, p.pose),
    findCode(PLACE_FACINGS, p.facing),
    p.step,
    findCode(PLACE_EXPRESSIONS, p.expression),
    findCode(PLACE_JOBS, p.job),
    findCode(PLACE_EMOTES, p.emote),
    p.x,
    p.y,
    p.lift,
  ];
}

export function foldSite(site: Site, kinds: readonly string[]): number {
  const n = site.w * site.h;
  const kind = new Array<number>(n);
  const flags = new Array<number>(n);
  for (let c = 0; c < n; c++) {
    kind[c] = kinds.indexOf(site.kind[c]);
    flags[c] =
      site.sea[c] |
      (site.road[c] << 1) |
      ((site.solid[c] === null ? 0 : 1) << 2) |
      (site.big[c] << 3) |
      (site.shade[c] << 4) |
      (site.crown[c] << 5) |
      (site.keep[c] << 6);
  }
  const doors = site.doors.flatMap((d) => [d.x, d.y]);
  const people = site.people.flatMap(encodePerson);
  return foldParts(kind, flags, encodeSprites(site.ground), encodeSprites(site.standing), doors, [site.cx, site.cy], people);
}

export function foldLayout(layout: PlaceLayout): number {
  const p = layout.people;
  return foldParts(
    [layout.width, layout.height],
    encodeText(layout.frames.join('\n')),
    layout.tiles,
    layout.ground,
    layout.standing,
    p.look,
    p.pose,
    p.facing,
    p.step,
    p.expression,
    p.job,
    p.emote,
    p.x,
    p.y,
    p.lift,
  );
}

// The context, the ground, each settlement stage group, then the layout.
export function placePrints(ctx: PlaceContext, kinds: readonly string[]): number[] {
  const site = createSite(ctx);
  layGround(site);
  const prints = [foldContext(ctx), foldSite(site, kinds)];
  if (ctx.wonder) buildVista(site);
  else {
    for (const stage of SETTLEMENT_STAGES) {
      stage(site);
      prints.push(foldSite(site, kinds));
    }
  }
  prints.push(foldLayout(buildLayout(site)));
  return prints;
}

function checkPlace(report: PlaceReport, goldens: PlaceGoldens, label: string, ctx: PlaceContext, want: string): void {
  const stages = ctx.wonder ? goldens.stages.vista : goldens.stages.settlement;
  const got = placePrints(ctx, goldens.kinds).map(toHex8);
  const wanted = want.split(' ');
  const stage = got.findIndex((print, k) => print !== wanted[k]);
  if (stage >= 0) report.failures.push(`${label} ${stages[stage]}: got ${got[stage]}, want ${wanted[stage]}`);
}

// The pinned places, then every place of the first `worlds` worlds, against the goldens, each stopping at its first
// stage that differs. The pinned places and the first world's must also match buildPlace's layout, as place_goldens.py
// checks its folding run against place.build.
export function checkPlaces(goldens: PlaceGoldens, worlds: number): PlaceReport {
  const report: PlaceReport = { places: 0, failures: [] };
  for (const pin of goldens.pinned) checkBuilt(report, goldens, `pinned ${pin.name}`, pin.context, pin.prints, true);
  goldens.worlds.slice(0, worlds).forEach((world, w) => {
    const contexts = listPlaceContexts(generateWorld(world.seed, 'standard'));
    if (contexts.length !== world.places.length) {
      report.failures.push(`${toHex8(world.seed)}: ${contexts.length} places, want ${world.places.length}`);
      return;
    }
    contexts.forEach((ctx, i) => {
      checkBuilt(report, goldens, `${toHex8(world.seed)} place ${i} (${ctx.name})`, ctx, world.places[i], w === 0);
    });
  });
  return report;
}

function checkBuilt(
  report: PlaceReport,
  goldens: PlaceGoldens,
  label: string,
  ctx: PlaceContext,
  want: string,
  againstBuild: boolean,
): void {
  report.places++;
  checkPlace(report, goldens, label, ctx, want);
  const layoutPrint = want.split(' ').at(-1);
  if (againstBuild && toHex8(foldLayout(buildPlace(ctx).layout)) !== layoutPrint) {
    report.failures.push(`${label}: the folding run drifts from buildPlace`);
  }
}
