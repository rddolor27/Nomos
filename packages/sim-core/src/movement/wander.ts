import { ACTION_IDLE, ACTION_WALK } from '../agents/actions.ts';
import { draw2 } from '../random/draw.ts';
import { toTile, isWalkableAt } from '../world/ground.ts';
import type { AgentStore } from '../agents/store.ts';
import { WANDER } from '../random/streams.ts';
import { REDRAW_TICKS, STAND, findFirstRedraw, reflectOffWall, pickWanderHeading } from './steer.ts';
import { setHeading } from './walk.ts';
import { TICK, type World } from '../world/world.ts';

// Blocked agents are listed and turned after the chunk walks: any wall work inside the loop, even call-free, took move
// at 100k from 0.41 to 0.6-1.1 ms. As built 0.53 ms (Node 24.18.0), budget 0.8 ms.
const WALK_CHUNK = 1_024;
const blocked = new Int32Array(WALK_CHUNK);

export function move(world: World): void {
  const seed = world.seed;
  const ground = world.ground;
  const tick = world.globals[TICK];
  const agents = world.agents;
  const count = agents.count[0];
  const x = agents.x;
  const y = agents.y;
  const vx = agents.vx;
  const vy = agents.vy;
  const action = agents.action;
  // The redraw stays inline: as its own function it spent TurboFan's inlining budget for move, so the draw boxed a heap
  // number each time, 7.2 MB a phone day under the allocation gate.
  for (let i = findFirstRedraw(tick); i < count; i += REDRAW_TICKS) {
    const walking = action[i] === ACTION_WALK;
    const next = pickWanderHeading(agents.heading[i], walking, draw2(seed, WANDER, i, tick));
    if (next !== STAND) {
      action[i] = ACTION_WALK;
      setHeading(agents, i, next);
    } else if (walking) {
      action[i] = ACTION_IDLE;
      vx[i] = 0;
      vy[i] = 0;
    }
  }
  for (let first = 0; first < count; first += WALK_CHUNK) {
    const end = Math.min(count, first + WALK_CHUNK);
    let stuck = 0;
    for (let i = first; i < end; i++) {
      const nextX = x[i] + vx[i];
      const nextY = y[i] + vy[i];
      if (isWalkableAt(ground, nextX, nextY)) {
        x[i] = nextX;
        y[i] = nextY;
      } else {
        blocked[stuck++] = i;
      }
    }
    for (let k = 0; k < stuck; k++) meetWall(agents, blocked[k]);
  }
}

// The agent's own tile is open, so it slides along the wall within it, or stays at a corner.
function meetWall(agents: AgentStore, i: number): void {
  const x = agents.x;
  const y = agents.y;
  const nextX = x[i] + agents.vx[i];
  const nextY = y[i] + agents.vy[i];
  const wallAlongX = toTile(nextX) === toTile(x[i]);
  if (wallAlongX) x[i] = nextX;
  else if (toTile(nextY) === toTile(y[i])) y[i] = nextY;
  setHeading(agents, i, reflectOffWall(agents.heading[i], wallAlongX));
}
