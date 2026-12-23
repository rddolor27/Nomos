import type { PlaceError, PlaceReply, PlaceRequest, TownError, TownReply } from '@nomos/sim-protocol/place';
import { listWorldMapBuffers, type MapAppMessage, type MapWorkerMessage } from '@nomos/sim-protocol/world-map';
import { generateWorld, listPlaceContexts, listPlaceNames, TOWN, type PlaceContext } from '@nomos/worldgen';

export interface MapAnswer {
  reply: MapWorkerMessage;
  transfer: ArrayBuffer[];
  // What the worker keeps to build the world's places, since every column of the map is transferred away.
  contexts: PlaceContext[];
}

export interface PlaceAnswer {
  reply: PlaceReply | PlaceError;
  transfer: ArrayBuffer[];
}

export interface TownAnswer {
  reply: TownReply | TownError;
  transfer: ArrayBuffer[];
}

// Settlement 0 is each world's capital, and the first screen's town stands in its place (M2.2c Ruling 1): Highcourt's pinned
// context and name, so every map holds the town the sim starts in.
const HOME = 0;

// The map worker's first job: a world and its names, every buffer listed, so the page never copies a column.
export function answerGenerate(msg: MapAppMessage, now: () => number): MapAnswer {
  const stageMs: Record<string, number> = {};
  let last = now();
  const recordStage = (stage: string): void => {
    const at = now();
    stageMs[stage] = at - last;
    last = at;
  };
  const map = generateWorld(msg.seed, msg.size, { recordLap: recordStage });
  const names = listPlaceNames(map);
  names[map.countries.capital.length + HOME] = TOWN.name;
  recordStage('names');
  const contexts = listPlaceContexts(map);
  contexts[HOME] = TOWN;
  recordStage('contexts');
  const transfer = [...listWorldMapBuffers(map)];
  return { reply: { type: 'world', map, names, stageMs }, transfer, contexts };
}

// Its second: place p of the world the request was made in, or a place-error for p, never a throw, so the page can match
// a failure to its request. The builder loads on the first request only.
export async function answerPlace(
  msg: PlaceRequest,
  contexts: readonly PlaceContext[],
  now: () => number,
): Promise<PlaceAnswer> {
  const ctx = contexts[msg.place];
  if (!ctx) return placeError(msg.place, `the map worker has no place ${msg.place}; its world has ${contexts.length}`);
  try {
    const { buildPlaceAnswer } = await import('./place-builder.ts');
    return buildPlaceAnswer(msg.place, ctx, now);
  } catch (error) {
    return placeError(msg.place, messageOf(error));
  }
}

// Its third: Highcourt for the first screen's Town skin, through the same lazy builder, or a town-error, never a throw.
export async function answerTown(now: () => number): Promise<TownAnswer> {
  try {
    const { buildTownAnswer } = await import('./place-builder.ts');
    return buildTownAnswer(now);
  } catch (error) {
    return { reply: { type: 'town-error', message: messageOf(error) }, transfer: [] };
  }
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function placeError(place: number, message: string): PlaceAnswer {
  return { reply: { type: 'place-error', place, message }, transfer: [] };
}
