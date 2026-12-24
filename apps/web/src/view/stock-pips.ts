import type { PipSite } from '@nomos/render-gl/town';
import { BREAD, type EconomyMessage, type MapV1 } from '@nomos/sim-protocol';
import { PLACE_TILE_PX } from '@nomos/sim-protocol/place';
import { listPremises, isSelling, type Premises } from '@nomos/sim-protocol/premises';

// Beads are days of cover: 0 with no stock, 1 under a day (where a food firm turns hirer, decideFood), 2 under three
// (fish's shelf life), else 3. Unsold stock reads as full.
export function computeStockLevel(stock: number, sold: number): number {
  if (stock <= 0) return 0;
  if (stock < sold) return 1;
  return stock < 3 * sold ? 2 : 3;
}

// worldgen anchors a building sprite at its footprint's bottom middle.
function buildPipSite(map: MapV1, premises: Premises): PipSite {
  const { x, y, w, h, frame } = map.entities[premises.entity];
  return {
    frame: map.frames[frame],
    x: x * PLACE_TILE_PX + ((w * PLACE_TILE_PX) >> 1),
    y: (y + h) * PLACE_TILE_PX - 1,
    stall: premises.stall,
  };
}

// M2.7 Ruling 8. The feed holds stock for the whole town, so every premises of a good shows one level, and a general shop
// adds its goods up.
export class StockPips {
  // In listPremises order, as levels.
  readonly sites: PipSite[];
  readonly levels: Uint8Array;
  private readonly premises: Premises[];

  constructor(map: MapV1) {
    this.premises = listPremises(map);
    this.sites = this.premises.map((premises) => buildPipSite(map, premises));
    this.levels = new Uint8Array(this.premises.length);
  }

  // The feed must hold a day.
  read(feed: EconomyMessage): Uint8Array {
    const newest = feed.days - 1;
    for (let p = 0; p < this.premises.length; p++) {
      let stock = 0;
      let sold = 0;
      for (let g = 0; g < feed.stockUnits.length; g++) {
        if (!isSelling(this.premises[p], BREAD + g)) continue;
        stock += feed.stockUnits[g][newest];
        sold += feed.soldUnits[g][newest];
      }
      this.levels[p] = computeStockLevel(stock, sold);
    }
    return this.levels;
  }
}
