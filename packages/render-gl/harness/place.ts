import { PLACE_FACINGS, PLACE_POSES, PLACE_TILE_PX, type PlaceLayout } from '@nomos/sim-protocol/place';
import { loadAtlasPage, type AtlasPage } from '../src/map.ts';
import {
  createPlaceRenderer,
  type PlaceBackend,
  type PlaceCamera,
  type PlaceRenderer,
  type PlaceRendererOptions,
} from '../src/place.ts';
import { placeLayout } from '../test/place-fixtures.ts';
import { ContextLoss } from './context-loss.ts';
import { readFrame, hashSha256 } from './read-frame.ts';

export interface ShownPlace {
  backend: PlaceBackend;
  // True once the Canvas2D fallback has replaced the canvas the renderer booted on.
  swapped: boolean;
  width: number;
  height: number;
  // Of the frame's RGBA bytes, top row first, as place_fixtures.py hashes placedraw.draw's.
  sha256: string;
}

export interface PlaceHarness {
  // A fresh renderer on a canvas of the fixture place's size times scale, given the town atlas and the place.
  boot(name: string, scale: number, options?: PlaceRendererOptions): Promise<PlaceBackend>;
  // Draws, then reads the frame back in the same task, since WebGL2 keeps no drawing buffer, and hashes it: scaled up
  // first by whole nearest-neighbour steps when upscale is more than 1, so a zoomed frame can be held to a 1x one.
  render(camera: PlaceCamera, upscale?: number): Promise<ShownPlace>;
  // Reads and hashes what the renderer shows, without drawing.
  readShown(): Promise<ShownPlace>;
  // Moves person j in the layout's own columns, as a walker's motion will.
  move(j: number, dx: number, dy: number): void;
  // Paces every walker out along its facing and back, drawing once an animation frame, until stop.
  walk(camera: PlaceCamera): void;
  stop(): void;
  // Draws this many animation frames with the walkers pacing, and gives each draw's main-thread ms.
  timeFrames(frames: number, camera: PlaceCamera): Promise<number[]>;
  // False when the browser has no WEBGL_lose_context to lose with.
  loseContext(): Promise<boolean>;
  restoreContext(): Promise<void>;
}

declare global {
  interface Window {
    placeHarness: PlaceHarness;
  }
}

type Facing = (typeof PLACE_FACINGS)[number];

const WALK = PLACE_POSES.indexOf('walk');
const STEP: Record<Facing, [number, number]> = { down: [0, 1], up: [0, -1], left: [-1, 0], right: [1, 0] };
const BACK: Record<Facing, Facing> = { down: 'up', up: 'down', left: 'right', right: 'left' };
// A walker paces PACE art px out and back, changing its step every STEP_FRAMES frames.
const PACE = 24;
const STEP_FRAMES = 6;

let atlas: Promise<AtlasPage> | null = null;
let renderer: PlaceRenderer | null = null;
let bootCanvas: HTMLCanvasElement | null = null;
let layout: PlaceLayout | null = null;
let start: PlaceLayout['people'] | null = null;
let frame = 0;
let walking = 0;
const contextLoss = new ContextLoss();

function requireBooted(): PlaceRenderer {
  if (!renderer) throw new Error('boot the place harness first');
  return renderer;
}

function pace(): void {
  if (!layout || !start) return;
  const { people } = layout;
  const t = frame % (2 * PACE);
  const along = t < PACE ? t : 2 * PACE - t;
  for (let j = 0; j < people.pose.length; j++) {
    if (people.pose[j] !== WALK) continue;
    const facing = PLACE_FACINGS[start.facing[j]];
    const [dx, dy] = STEP[facing];
    people.x[j] = start.x[j] + dx * along;
    people.y[j] = start.y[j] + dy * along;
    people.facing[j] = PLACE_FACINGS.indexOf(t < PACE ? facing : BACK[facing]);
    people.step[j] = Math.floor(frame / STEP_FRAMES) % 2;
  }
  frame++;
}


// Each pixel repeated k times across and down, as PIL's Image.NEAREST resize does by a whole factor.
function upscaleNearest(bytes: Uint8Array<ArrayBuffer>, width: number, height: number, k: number): Uint8Array<ArrayBuffer> {
  const from = new Uint32Array(bytes.buffer, bytes.byteOffset, width * height);
  const to = new Uint32Array(width * k * height * k);
  for (let y = 0; y < height * k; y++) {
    for (let x = 0; x < width * k; x++) to[y * width * k + x] = from[Math.floor(y / k) * width + Math.floor(x / k)];
  }
  return new Uint8Array(to.buffer);
}

// The bytes are read before the first await, in the task that called.
function readShownFrame(upscale = 1): Promise<ShownPlace> {
  const drawn = requireBooted();
  const { backend, canvas } = drawn;
  const read = readFrame(canvas);
  const bytes = upscale > 1 ? upscaleNearest(read, canvas.width, canvas.height, upscale) : read;
  const [width, height] = [canvas.width * upscale, canvas.height * upscale];
  return hashSha256(bytes).then((hash) => ({ backend, swapped: canvas !== bootCanvas, width, height, sha256: hash }));
}

function copyPeople(people: PlaceLayout['people']): PlaceLayout['people'] {
  return { ...people, x: people.x.slice(), y: people.y.slice(), facing: people.facing.slice() };
}

window.placeHarness = {
  async boot(name, scale, options) {
    this.stop();
    renderer?.dispose();
    layout = placeLayout(name);
    start = copyPeople(layout.people);
    frame = 0;
    bootCanvas = document.createElement('canvas');
    document.body.replaceChildren(bootCanvas);
    renderer = createPlaceRenderer(bootCanvas, options);
    const backend = renderer.init();
    renderer.resize(layout.width * PLACE_TILE_PX * scale, layout.height * PLACE_TILE_PX * scale, devicePixelRatio);
    atlas ??= loadAtlasPage('/atlas/atlas.json', '/atlas/atlas.webp');
    renderer.setAtlas(await atlas);
    renderer.setPlace(layout);
    return backend;
  },
  render(camera, upscale) {
    requireBooted().draw(camera);
    return readShownFrame(upscale);
  },
  readShown: () => readShownFrame(),
  move(j, dx, dy) {
    if (!layout) throw new Error('boot the place harness first');
    layout.people.x[j] += dx;
    layout.people.y[j] += dy;
  },
  walk(camera) {
    this.stop();
    const tick = (): void => {
      pace();
      renderer?.draw(camera);
      walking = requestAnimationFrame(tick);
    };
    walking = requestAnimationFrame(tick);
  },
  stop() {
    cancelAnimationFrame(walking);
    walking = 0;
  },
  timeFrames(frames, camera) {
    this.stop();
    const drawn = requireBooted();
    const spent: number[] = [];
    return new Promise((resolve) => {
      const tick = (): void => {
        pace();
        const begin = performance.now();
        drawn.draw(camera);
        spent.push(performance.now() - begin);
        if (spent.length < frames) requestAnimationFrame(tick);
        else resolve(spent);
      };
      requestAnimationFrame(tick);
    });
  },
  loseContext: () => contextLoss.lose(renderer?.canvas),
  restoreContext: () => contextLoss.restore(renderer?.canvas),
};
