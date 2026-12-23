import { PLACE_TILE_PX, type PlaceLayout } from '@nomos/sim-protocol/place';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AtlasPage } from '../src/map/frames.ts';
import type { Camera, Retained } from '../src/renderer/types.ts';
import { TownSkin } from '../src/town/town-skin.ts';
import { buildManifestFrames } from './manifest-frames.ts';
import { placeLayout } from './place-fixtures.ts';
import { buildTownAgents } from './town-agents.ts';

const FRAMES = buildManifestFrames();
const NAME_AT = new Map(Object.entries(FRAMES).map(([name, frame]) => [frame.x, name]));
const IMAGE = {} as ImageBitmap;
const PAGE: AtlasPage = { image: IMAGE, frames: FRAMES };
// Both places fit in this view, drawn from their top-left at 1x, so the Canvas2D painter culls none of their sprites.
const VIEW_PX = { width: 176 * PLACE_TILE_PX, height: 112 * PLACE_TILE_PX };
const CAMERA: Camera = { x: 0, y: 0, zoom: 1 };

// A sprite the painter drew: its frame's name and its top-left art px. The ground's offscreen canvas, blitted over the
// background in one call, is GROUND and its size.
const GROUND = 'ground';
type Drawn = [name: string, x: number, y: number];
// A rectangle the painter filled: its colour, then its left, top, width and height in device px.
type Fill = [style: string, x: number, y: number, w: number, h: number];

interface FakeCanvas {
  width: number;
  height: number;
  hidden: boolean;
  style: object;
  getContext(): object;
}

function createRecordingContext(canvas: object, log: Drawn[], fills: Fill[]): object {
  return {
    canvas,
    fillStyle: '',
    imageSmoothingEnabled: true,
    fillRect(this: { fillStyle: string }, x: number, y: number, w: number, h: number): void {
      fills.push([this.fillStyle, x, y, w, h]);
    },
    drawImage(image: unknown, sx: number, _sy: number, w: number, h: number, dx: number, dy: number): void {
      log.push(image === IMAGE ? [NAME_AT.get(sx) ?? `atlas x ${sx}`, dx, dy] : [GROUND, w, h]);
    },
  };
}

function createRecordingCanvas(log: Drawn[], fills: Fill[] = []): HTMLCanvasElement {
  const canvas: FakeCanvas = { width: 0, height: 0, hidden: false, style: {}, getContext: () => createRecordingContext(canvas, log, fills) };
  return canvas as unknown as HTMLCanvasElement;
}

// What one draw sent the Canvas2D painter: the ground's tiles and sprites it painted on the offscreen canvas, what it drew on
// the town's own, and the rectangles it filled there, the background first.
interface Frame {
  drawn: number | undefined;
  ground: Drawn[];
  scene: Drawn[];
  fills: Fill[];
}

// A skin on the Canvas2D backend with a recording canvas, and a way to draw one frame of agents with it.
function createRig(layout: PlaceLayout): { skin: TownSkin; drawScene(agents: Retained): Frame } {
  const scene: Drawn[] = [];
  const ground: Drawn[] = [];
  const fills: Fill[] = [];
  vi.stubGlobal('document', { createElement: () => createRecordingCanvas(ground) });
  vi.stubGlobal('requestAnimationFrame', () => 0);
  const skin = new TownSkin(createRecordingCanvas(scene, fills), layout, PAGE, { backend: 'canvas2d' });
  const dots = { ...VIEW_PX, style: {} } as unknown as HTMLCanvasElement;
  return {
    skin,
    drawScene(agents) {
      scene.length = 0;
      ground.length = 0;
      fills.length = 0;
      const drawn = skin.draw(CAMERA, 1, { drawnSkin: 'town', retained: agents, canvas: dots, dpr: 1 });
      return { drawn, ground: [...ground], scene: [...scene], fills: [...fills] };
    },
  };
}

const countBodies = (scene: Drawn[]): number => scene.filter(([name]) => name.startsWith('characters/blob_')).length;

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("the Town skin's swap", () => {
  const large = placeLayout('capital');
  const small = placeLayout('coastal-town');
  const largeAgents = buildTownAgents(large);
  const smallAgents = buildTownAgents(small);

  it("draws a smaller town, its ground and buildings and the sim's agents, as a skin made on it does", () => {
    const swapped = createRig(large);
    swapped.drawScene(largeAgents);
    swapped.skin.setLayout(small);
    // Before the sim's agents change, which the count of them would show, the town has already changed.
    expect(swapped.drawScene(largeAgents).scene[0]).toEqual([GROUND, small.width * PLACE_TILE_PX, small.height * PLACE_TILE_PX]);
    const after = swapped.drawScene(smallAgents);
    const made = createRig(small).drawScene(smallAgents);

    expect(after).toEqual(made);
    expect(after.drawn).toBe(smallAgents.count);
    expect(countBodies(after.scene)).toBe(smallAgents.count);
    expect(after.ground).toHaveLength(small.tiles.length + small.ground.length / 3);
    // The ground is painted once for the swap, never again by a frame.
    expect(swapped.drawScene(smallAgents)).toEqual({ ...made, ground: [] });
  });

  it('draws the first town again, exactly as before, when swapped back', () => {
    const swapped = createRig(large);
    const first = swapped.drawScene(largeAgents);
    swapped.skin.setLayout(small);
    const between = swapped.drawScene(smallAgents);
    swapped.skin.setLayout(large);
    const back = swapped.drawScene(largeAgents);

    expect(first.ground).toHaveLength(large.tiles.length + large.ground.length / 3);
    expect(countBodies(first.scene)).toBe(largeAgents.count);
    expect(between.scene[0]).not.toEqual(first.scene[0]);
    expect(back).toEqual(first);
  });
});

describe("the Town skin's selection ring", () => {
  const layout = placeLayout('coastal-town');
  const agents = buildTownAgents(layout);
  // Row 2 is a stander of the fixture's agents, so it stands where its person does.
  const ROW = 2;
  const [anchorX, anchorY] = [layout.people.x[ROW], layout.people.y[ROW]];

  it('goes under the blob of the selected row from the next draw, as solid fills round its anchor, and is gone once cleared', () => {
    const { skin, drawScene } = createRig(layout);
    // The first frame paints the ground, which no later frame does.
    drawScene(agents);
    const bare = drawScene(agents);
    skin.setSelected(ROW);
    const ringed = drawScene(agents);
    skin.setSelected(-1);
    const cleared = drawScene(agents);
    // The first fill of a frame is the background. The ring's are its dark edge, a pixel round each cream run, and then the cream, for
    // its back half and then its front: 28 in all, since the anchor's row cuts the two 3 px side runs and their edges in two.
    const quads = ringed.fills.slice(1);
    const edge = quads.filter(([style]) => style === '#020202');
    const cream = quads.filter(([style]) => style === '#f6f0de');

    expect(bare.fills).toHaveLength(1);
    expect(quads).toHaveLength(28);
    expect([edge.length, cream.length]).toEqual([14, 14]);
    expect([Math.min(...edge.map(([, x]) => x)), Math.max(...edge.map(([, x, , w]) => x + w))]).toEqual([anchorX - 12, anchorX + 12]);
    expect([Math.min(...edge.map(([, , y]) => y)), Math.max(...edge.map(([, , y, , h]) => y + h))]).toEqual([anchorY - 5, anchorY + 6]);
    // The ring takes no sprite, so every sprite is drawn as before, and a cleared frame is the bare frame again.
    expect(ringed.scene).toEqual(bare.scene);
    expect(cleared).toEqual(bare);
  });
});
