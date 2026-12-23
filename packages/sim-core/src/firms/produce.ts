import type { EconomyParams } from '../economy/params.ts';
import { STAT_MADE, STAT_PRODUCED } from '../economy/stats.ts';
import { addFood } from '../goods/food.ts';
import { isFood, computeOutputPerWorkerDay } from '../goods/goods.ts';
import type { World } from '../world/world.ts';

// Food enters the ring's slot for `day`, other goods go to stock. produced counts goods firms' units alone.
export function produce(world: World, params: EconomyParams, day: number): void {
  const { firms, goods } = world;
  const stats = world.economyScratch.stats;
  const count = firms.count[0];
  let made = 0;
  for (let f = 0; f < count; f++) {
    const good = goods.good[f];
    const units = computeOutputPerWorkerDay(good, params.unitsPerWorkerDay) * firms.employees[f];
    if (isFood(good)) {
      addFood(firms, goods, f, day, units);
    } else {
      firms.stock[f] += units;
      made += units;
    }
    stats[STAT_MADE + good] += units;
  }
  stats[STAT_PRODUCED] += made;
}
