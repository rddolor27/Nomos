import { writeMap } from '@nomos/sim-protocol/map';
import { listLayoutBuffers, listPlaceBuffers, type PlaceReply, type TownReply } from '@nomos/sim-protocol/place';
import { buildPlace, TOWN, type PlaceContext } from '@nomos/worldgen';

// Its own chunk, imported on the first place request, so opening the map never pays for it.
export function buildPlaceAnswer(
  place: number,
  ctx: PlaceContext,
  now: () => number,
): { reply: PlaceReply; transfer: ArrayBuffer[] } {
  const start = now();
  const { layout, map: ground } = buildPlace(ctx);
  const map = ground ? writeMap(ground) : null;
  const ms = now() - start;
  return { reply: { type: 'place', place, layout, map, ms }, transfer: listPlaceBuffers(layout, map) };
}

// The sim's agents are its people, so it needs no ground.
export function buildTownAnswer(now: () => number): { reply: TownReply; transfer: ArrayBuffer[] } {
  const start = now();
  const { layout } = buildPlace(TOWN);
  const ms = now() - start;
  return { reply: { type: 'town', layout, ms }, transfer: listLayoutBuffers(layout) };
}
