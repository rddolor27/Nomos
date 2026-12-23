import { TICK, type World } from '../world/world.ts';
import { FIRST_WALKING, PHASE_COMING } from './errands.ts';
import { resumeRun, snapToTile, startRun } from './motion.ts';
import { MAX_RUNS, RUN_BYTES } from './runs.ts';
import { arrive, wake } from './timetable.ts';

// A diagonal run overshoots the cell's centre by up to a sub-pixel step, so snap back.
function endRun(world: World, i: number, tick: number): void {
  const errands = world.errands;
  snapToTile(world, i);
  const backward = errands.phase[i] >= PHASE_COMING;
  const next = errands.run[i] + (backward ? -1 : 1);
  if (next >= 0 && next < MAX_RUNS && errands.runs[i * RUN_BYTES + 2 * next + 1] !== 0) startRun(world, i, tick, next, backward);
  else arrive(world, i, tick);
}

// Movement for a town with streets, in move's place (M2.7). No wall check, since ways lie over open cells. Never touches
// money, stock or economy rows. Blobs that come free are listed in blob order for the life system (M3.2 Ruling 2). A walker
// a chat stopped (street/chat.ts) sets off again on the chat's last tick.
export function walkStreets(world: World): void {
  const tick = world.globals[TICK];
  const { agents, errands, life } = world;
  const count = agents.count[0];
  life.dueCount[0] = 0;
  const { x, y, vx, vy } = agents;
  const { phase, endTick } = errands;
  const chatUntil = life.chatUntil;
  for (let i = 0; i < count; i++) {
    if (phase[i] < FIRST_WALKING) {
      if (tick >= endTick[i]) wake(world, i, tick);
    } else {
      x[i] += vx[i];
      y[i] += vy[i];
      if (tick >= endTick[i]) endRun(world, i, tick);
      else if (tick === chatUntil[i]) resumeRun(world, i, phase[i] >= PHASE_COMING);
    }
  }
}
