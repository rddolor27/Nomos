import type { EconomyParams } from '../economy/params.ts';
import { mulPpm } from '../money/ppm.ts';
import type { World } from '../world/world.ts';

// A17: the reservation wage rises to higher pay and falls a floored share per month out of work; runs after payWages.
export function updateReservationWages(world: World, params: EconomyParams): void {
  const agents = world.agents;
  const pay = world.economyScratch.pay;
  const households = agents.count[0];
  for (let h = 0; h < households; h++) {
    const employer = agents.employer[h];
    if (employer < 0) agents.reservationWage[h] -= mulPpm(agents.reservationWage[h], params.reservationCutPpm);
    else agents.reservationWage[h] = Math.max(agents.reservationWage[h], pay[employer]);
  }
}
