import type { PlaceLayout } from '@nomos/sim-protocol/place';
import type { AtlasFrame, AtlasPage } from '../map/frames.ts';

// Stock pips (M2.7 Part 1, Ruling 8): three beads over each shop and stall, and the closed stall in place of one that
// holds nothing. They are standing sprites added to the town's layout once, so the place pass sorts them with the
// buildings, and a new level only rewrites a sprite's frame in place.
//
// A pip sorts at its premises' own anchor row, so what stands behind, such as the building a stall abuts, cannot
// cover it. A sprite draws at its sort row less its anchor, so each bead frame has a copy for every building anchor
// height (addPipFrames), anchored above the top row.

// A level past MOST_BEADS, such as NO_LEVEL, draws no pip: there is no stock to show before the first day ends.
export const MOST_BEADS = 3;
export const NO_LEVEL = 255;
const LEVELS = MOST_BEADS + 1;
const BEAD_FRAMES = ['icons/pip_stock_0', 'icons/pip_stock_1', 'icons/pip_stock_2', 'icons/pip_stock_3'];
const CLOSED_STALL = 'buildings/shop_market-stall_closed';
const BUILDINGS = 'buildings/';
// Clear rows between a pip's bottom row and its sprite's top row.
const GAP = 1;
// Off every view, where both painters skip a sprite.
const HIDDEN_X = -4096;
// A standing sprite is its frame, then its anchor's x and y.
const SPRITE_INTS = 3;

// x and y are the sprite's anchor, the bottom middle of its footprint, in art px.
export interface PipSite {
  frame: string;
  x: number;
  y: number;
  stall: boolean;
}

function getBeadName(level: number, anchorY: number): string {
  return `${BEAD_FRAMES[level]}@${anchorY}`;
}

// Each bead copy stands GAP rows above the top row. An atlas without the beads gains none.
export function addPipFrames(frames: AtlasPage['frames']): Record<string, AtlasFrame> {
  const out: Record<string, AtlasFrame> = { ...frames };
  const heights = new Set<number>();
  for (const [name, frame] of Object.entries(frames)) {
    if (name.startsWith(BUILDINGS)) heights.add(frame.anchor[1]);
  }
  BEAD_FRAMES.forEach((name, level) => {
    const bead = frames[name];
    if (!bead) return;
    for (const anchorY of heights) out[getBeadName(level, anchorY)] = { ...bead, anchor: [bead.anchor[0], anchorY + GAP + bead.h] };
  });
  return out;
}

function findOrAddFrame(names: string[], name: string): number {
  const found = names.indexOf(name);
  return found >= 0 ? found : names.push(name) - 1;
}

// An offset into `standing`, or -1.
function findStandingAt(standing: Int32Array, frame: number, x: number, y: number): number {
  for (let at = 0; at < standing.length; at += SPRITE_INTS) {
    if (standing[at] === frame && standing[at + 1] === x && standing[at + 2] === y) return at;
  }
  return -1;
}

export class TownPips {
  // The town's own layout, or a copy with the pips and their frames added at the end.
  readonly layout: PlaceLayout;
  private readonly standing: Int32Array;
  // For each site, its offset in `standing` and the x it shows at.
  private readonly pipAt: Int32Array;
  private readonly pipX: Int32Array;
  // LEVELS frames to a site.
  private readonly beads: Int32Array;
  // For each site, its stall's offset in `standing` and open frame, or -1 with no stall to close.
  private readonly stallAt: Int32Array;
  private readonly stallOpen: Int32Array;
  private readonly closed: number;

  // `frames` must be the addPipFrames result the place draws with. Every pip starts hidden.
  constructor(layout: PlaceLayout, sites: readonly PipSite[], frames: AtlasPage['frames']) {
    const count = sites.length;
    const own = layout.standing.length;
    const names = [...layout.frames];
    const standing = new Int32Array(own + SPRITE_INTS * count);
    standing.set(layout.standing);
    this.closed = sites.some((site) => site.stall) ? findOrAddFrame(names, CLOSED_STALL) : -1;
    this.beads = new Int32Array(LEVELS * count);
    this.pipAt = new Int32Array(count);
    this.pipX = new Int32Array(count);
    this.stallAt = new Int32Array(count).fill(-1);
    this.stallOpen = new Int32Array(count);
    sites.forEach((site, i) => {
      const sprite = frames[site.frame];
      if (!sprite) throw new Error(`the atlas has no frame ${site.frame}`);
      for (let level = 0; level < LEVELS; level++) {
        const bead = getBeadName(level, sprite.anchor[1]);
        if (!frames[bead]) throw new Error(`the atlas has no frame ${BEAD_FRAMES[level]} to hang over ${site.frame}`);
        this.beads[LEVELS * i + level] = findOrAddFrame(names, bead);
      }
      const at = own + SPRITE_INTS * i;
      this.pipAt[i] = at;
      this.pipX[i] = site.x;
      standing[at] = this.beads[LEVELS * i];
      standing[at + 1] = HIDDEN_X;
      standing[at + 2] = site.y;
      const open = layout.frames.indexOf(site.frame);
      this.stallOpen[i] = open;
      if (site.stall && open >= 0) this.stallAt[i] = findStandingAt(layout.standing, open, site.x, site.y);
    });
    this.standing = standing;
    this.layout = count === 0 ? layout : { ...layout, frames: names, standing };
  }

  // In place, with nothing made. A stall closes at 0.
  setLevels(levels: ArrayLike<number>): void {
    const { standing, beads } = this;
    for (let i = 0; i < this.pipAt.length; i++) {
      const level = levels[i];
      const at = this.pipAt[i];
      const lit = level <= MOST_BEADS;
      standing[at] = beads[LEVELS * i + (lit ? level : 0)];
      standing[at + 1] = lit ? this.pipX[i] : HIDDEN_X;
      const stall = this.stallAt[i];
      if (stall >= 0) standing[stall] = level === 0 ? this.closed : this.stallOpen[i];
    }
  }
}
