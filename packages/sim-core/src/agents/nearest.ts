import { isIndoorsPhase } from '../street/errands.ts';
import type { AgentStore } from './store.ts';

// Squared Q8 distances are whole, so "< r^2 + 1" means "within r", and < keeps the lower index on a tie. A town with
// streets passes its errand phases to skip blobs indoors; an empty store would read every blob as indoors.
export function findNearestAgent(agents: AgentStore, xQ8: number, yQ8: number, radiusQ8: number, phase?: Uint8Array): number {
  const { x, y } = agents;
  const count = agents.count[0];
  let nearest = -1;
  let nearestSq = radiusQ8 * radiusQ8 + 1;
  for (let i = 0; i < count; i++) {
    if (phase !== undefined && isIndoorsPhase(phase[i])) continue;
    const dx = x[i] - xQ8;
    const dy = y[i] - yQ8;
    const sq = dx * dx + dy * dy;
    if (sq < nearestSq) {
      nearest = i;
      nearestSq = sq;
    }
  }
  return nearest;
}
