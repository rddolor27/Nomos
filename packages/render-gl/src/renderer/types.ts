import type { MapV1 } from '@nomos/sim-protocol';
import type { Skin } from '../skins/skin.ts';

export type Backend = 'webgl2' | 'canvas2d';

// x and y are the world pixel at the view's top-left; zoom is whole device pixels per texel.
export interface Camera {
  x: number;
  y: number;
  zoom: number;
}

export interface RendererOptions {
  release(buffer: ArrayBuffer): void;
  // 'canvas2d' skips WebGL2, as M0.5's ?canvas asks; 'auto' is the default.
  backend?: 'auto' | 'canvas2d';
  // How long a lost WebGL2 context may stay lost before Canvas2D takes over; 3,000 ms by default.
  restoreTimeoutMs?: number;
}

export interface WorldRenderer {
  // After dispose, the last one used.
  readonly backend: Backend;
  // The Canvas2D fallback replaces it.
  readonly canvas: HTMLCanvasElement;
  readonly drawnAgents: number;
  readonly drawnSkin: Skin;
  init(): Backend;
  // Callers observe the canvas's container, never the canvas: this fixes its CSS size.
  resize(deviceWidth: number, deviceHeight: number, dpr: number): void;
  setMap(map: MapV1): void;
  // Copies the snapshot and hands the buffer to options.release before returning (interfaces.md).
  pushSnapshot(frame: { tick: number; count: number; buffer: ArrayBuffer }): void;
  draw(camera: Camera, alpha: number): void;
  // Returns the skin drawn for it: dots until the others are built.
  setSkin(skin: Skin): Skin;
  // 'auto', the default, picks dots or town each draw from the tile's CSS size and the agents in view (R3).
  setLod(policy: 'auto' | 'fixed'): void;
  // The town loads after the first frame, and draws dots until then. The renderer never disposes it.
  setTown(town: TownPainter): void;
  dispose(): void;
}

export interface TownView {
  readonly drawnSkin: Skin;
  readonly retained: Retained;
  readonly canvas: HTMLCanvasElement;
  readonly dpr: number;
}

// Draws on its own canvas over the dots'. For any other skin it hides that canvas and returns undefined. Its code
// loads after the first frame, so the renderer chunk holds only this hook.
export interface TownPainter {
  draw(camera: Camera, alpha: number, view: TownView): number | undefined;
}

// Kept beyond any backend, so a restored context is rebuilt from it.
export interface Retained {
  map: MapV1 | null;
  minimap: Uint8Array | null;
  // The last two snapshots; slot holds the current one.
  copies: Uint8Array[];
  floats: Float32Array[];
  words: Uint32Array[];
  slot: number;
  count: number;
  // The Town skin's eating loop steps with it.
  tick: number;
}

// draw returns the agents it drew.
export interface Painter {
  refreshMap(): void;
  refreshSnapshot(): void;
  draw(camera: Camera, alpha: number): number;
  dispose(): void;
}
