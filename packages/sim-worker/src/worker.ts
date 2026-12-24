import { createHomes, createShops, createStandInTown, createTown, type Homes, type Shops, type Tier, type World } from '@nomos/sim-core';
import { ENTITY_HOME, listLeisureSites, parseMap, listPremises, type AppMessage, type MapV1 } from '@nomos/sim-protocol';
import { createSimLoop, type TownSite } from './loop/loop.ts';

// Wakes the next turn without setTimeout's nested 4 ms clamp (R2 §2).
const channel = new MessageChannel();
let runAfterYield = (): void => {};
channel.port1.onmessage = () => runAfterYield();

// The startup gate's server prefixes this global (R5 load notes §2).
const slowdown = Number((globalThis as { __nomosCpuSlowdown?: unknown }).__nomosCpuSlowdown);
const cpuSlowdown = Number.isFinite(slowdown) && slowdown >= 1 ? slowdown : 1;

function buildHomes(map: MapV1): Homes {
  return createHomes(map.entities.filter((entity) => entity.kind === ENTITY_HOME));
}

// Premises first, then plaza, greens and water edges as leisure sites (M2.7, M3.2).
function buildShops(map: MapV1): Shops {
  return createShops([...listPremises(map), ...listLeisureSites(map)]);
}

// A bad map's MapError goes uncaught, so the page sees the Worker's error event. ?tier= sends the tier's count in stand-in
// homes, with no streets, for the perf specs; otherwise the map's homes are filled, one blob a bed.
function makeWorld(seed: number, tier: Tier, map: ArrayBuffer, agents?: number): World {
  const ground = parseMap(map);
  if (agents !== undefined) return createStandInTown(seed, tier, ground, agents);
  return createTown(seed, tier, ground, buildHomes(ground), buildShops(ground));
}

function readTown(map: ArrayBuffer): TownSite {
  const ground = parseMap(map);
  return { ground, homes: buildHomes(ground), shops: buildShops(ground) };
}

const loop = createSimLoop(
  {
    readNow: () => performance.now(),
    sleep: (fn, ms) => {
      setTimeout(fn, ms);
    },
    yieldNow: (fn) => {
      runAfterYield = fn;
      channel.port2.postMessage(null);
    },
    post: (msg, transfer) => self.postMessage(msg, transfer),
    makeWorld,
    readTown,
  },
  cpuSlowdown,
);

self.onmessage = (event: MessageEvent<AppMessage>) => loop.handle(event.data);
