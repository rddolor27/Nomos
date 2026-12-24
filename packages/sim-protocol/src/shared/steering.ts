// The town view's look-only walkers steer by sim-core's wander rule (owner request, 10 October 2026).
export {
  REDRAW_TICKS,
  STAND,
  WALK_X_Q8,
  WALK_Y_Q8,
  WANDER,
  draw2,
  findFirstRedraw,
  reflectOffWall,
  pickWanderHeading,
} from '@nomos/sim-core';
