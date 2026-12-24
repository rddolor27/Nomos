import { readFileSync } from 'node:fs';
import { createHomes, createShops, createTown, type World } from '@nomos/sim-core';
import { ENTITY_HOME, listLeisureSites, parseMap, listPremises, type MapV1 } from '../src/index.ts';

export const townFile = new URL('../../../assets/maps/town.nmap', import.meta.url);

export function loadTown(): MapV1 {
  return parseMap(new Uint8Array(readFileSync(townFile)).buffer);
}

// Highcourt as the worker builds it, with its premises, plaza, greens and water edges.
export function buildHighcourt(town: MapV1, seed = 42): World {
  const homes = createHomes(town.entities.filter((entity) => entity.kind === ENTITY_HOME));
  const world = createTown(seed, 'phone', town, homes, createShops([...listPremises(town), ...listLeisureSites(town)]));
  world.checks = false;
  return world;
}
