import { PLACE_TILE_PX } from '@nomos/sim-protocol/place';
import { loadAtlasPage, type AtlasPage } from '../src/map.ts';
import type { PlaceBackend, PlaceRendererOptions } from '../src/place.ts';
import type { Camera, Retained } from '../src/renderer/types.ts';
import { TownSkin } from '../src/town.ts';
import { placeLayout } from '../test/place-fixtures.ts';
import { buildStreetAgents, buildTownAgents, type StreetAgent } from '../test/town-agents.ts';
import { readFrame, hashSha256 } from './read-frame.ts';

export interface ShownTown {
  backend: PlaceBackend;
  // What the skin reported drawing: one person for each agent.
  drawn: number | undefined;
  // Of the canvas's RGBA bytes, top row first, whichever the backend.
  sha256: string;
}

// The box, in device px with right and bottom exclusive, that two frames differ in, and how many pixels differ.
export interface Differing {
  left: number;
  top: number;
  right: number;
  bottom: number;
  pixels: number;
}

export interface TownHarness {
  // A fresh Town skin on the fixture place's layout, its agents the place's people.
  boot(name: string, options?: PlaceRendererOptions): Promise<PlaceBackend>;
  // Swaps the same skin to another fixture place, and its agents to that place's people.
  swap(name: string): void;
  // Draws one frame from the place's top-left at 1x, then reads the frame back in the same task, since WebGL2 keeps no
  // drawing buffer, and hashes it.
  render(): Promise<ShownTown>;
  // The same, of exactly these agents as the snapshot at this tick shows them, a blob's art px being its anchor's on the place, with
  // the selection ring under the agent of that row, or none for -1 or a row the agents lack.
  renderAgents(agents: StreetAgent[], tick: number, selected?: number): Promise<ShownTown>;
  // Draws each list of agents in turn at 1x, the second with the ring under that row, and gives where the two frames differ, or null
  // where they match.
  differ(before: StreetAgent[], after: StreetAgent[], tick: number, selected?: number): Differing | null;
}

declare global {
  interface Window {
    townHarness: TownHarness;
  }
}

interface Booted {
  skin: TownSkin;
  agents: Retained;
}

// The row that selects no blob.
const NO_ROW = -1;
// The capital's size in device px, which holds every fixture place whole at 1x.
const VIEW_PX = { width: 176 * PLACE_TILE_PX, height: 112 * PLACE_TILE_PX };
const CAMERA: Camera = { x: 0, y: 0, zoom: 1 };

let atlas: Promise<AtlasPage> | null = null;
let booted: Booted | null = null;
// Stands in for the dots' canvas, whose device size the skin takes.
const dots = Object.assign(document.createElement('canvas'), VIEW_PX);

function requireBooted(): Booted {
  if (!booted) throw new Error('boot the town harness first');
  return booted;
}

function detectBackend(canvas: HTMLCanvasElement): PlaceBackend {
  return canvas.getContext('webgl2') ? 'webgl2' : 'canvas2d';
}


// One frame of these agents, drawn and read back before anything awaits, with the ring under the agent of row `selected`.
function drawFrame(
  agents: Retained,
  selected: number,
): { backend: PlaceBackend; drawn: number | undefined; bytes: Uint8Array<ArrayBuffer>; width: number } {
  const { skin } = requireBooted();
  skin.setSelected(selected);
  const drawn = skin.draw(CAMERA, 1, { drawnSkin: 'town', retained: agents, canvas: dots, dpr: 1 });
  const { canvas } = skin;
  return { backend: detectBackend(canvas), drawn, bytes: readFrame(canvas), width: canvas.width };
}

function drawAndHash(agents: Retained, selected = NO_ROW): Promise<ShownTown> {
  const { backend, drawn, bytes } = drawFrame(agents, selected);
  return hashSha256(bytes).then((hash) => ({ backend, drawn, sha256: hash }));
}

function findDifference(before: Uint8Array<ArrayBuffer>, after: Uint8Array<ArrayBuffer>, width: number): Differing | null {
  const box: Differing = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity, pixels: 0 };
  for (let i = 0; i < before.length; i += 4) {
    if (before[i] === after[i] && before[i + 1] === after[i + 1] && before[i + 2] === after[i + 2]) continue;
    const x = (i / 4) % width;
    const y = Math.floor(i / 4 / width);
    box.left = Math.min(box.left, x);
    box.top = Math.min(box.top, y);
    box.right = Math.max(box.right, x + 1);
    box.bottom = Math.max(box.bottom, y + 1);
    box.pixels++;
  }
  return box.pixels > 0 ? box : null;
}

window.townHarness = {
  async boot(name, options) {
    booted?.skin.dispose();
    const layout = placeLayout(name);
    const canvas = document.createElement('canvas');
    document.body.replaceChildren(canvas);
    atlas ??= loadAtlasPage('/atlas/atlas.json', '/atlas/atlas.webp');
    const skin = new TownSkin(canvas, layout, await atlas, options);
    booted = { skin, agents: buildTownAgents(layout) };
    return detectBackend(skin.canvas);
  },
  swap(name) {
    const layout = placeLayout(name);
    const now = requireBooted();
    now.skin.setLayout(layout);
    now.agents = buildTownAgents(layout);
  },
  render() {
    return drawAndHash(requireBooted().agents);
  },
  renderAgents(agents, tick, selected) {
    return drawAndHash(buildStreetAgents(agents, tick), selected);
  },
  differ(before, after, tick, selected = NO_ROW) {
    const first = drawFrame(buildStreetAgents(before, tick), NO_ROW);
    const second = drawFrame(buildStreetAgents(after, tick), selected);
    return findDifference(first.bytes, second.bytes, first.width);
  },
};
