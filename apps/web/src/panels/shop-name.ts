import { SHOP_NAMES } from '@nomos/sim-protocol';

// Shops count from 1 on screen and firm rows from 0 in the sim.
export function getShopName(good: number, firm: number): string {
  return `${SHOP_NAMES[good]} ${firm + 1}`;
}
