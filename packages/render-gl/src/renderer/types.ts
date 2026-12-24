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
  backend?: 'auto' | 'canvas2d';
  restoreTimeoutMs?: number;
}

export interface WorldRenderer {
  readonly backend: Backend;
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
  setSkin(skin: Skin): Skin;
  setLod(policy: 'auto' | 'fixed'): void;
  setTown(town: TownPainter): void;
  dispose(): void;
}

export interface TownView {
  readonly drawnSkin: Skin;
  readonly retained: Retained;
  readonly canvas: HTMLCanvasElement;
  readonly dpr: number;
}

// Its code loads after the first frame, so the renderer chunk holds only this hook.
export interface TownPainter {
  draw(camera: Camera, alpha: number, view: TownView): number | undefined;
}

export interface Retained {
  map: MapV1 | null;
  minimap: Uint8Array | null;
  // The last two snapshots; slot holds the current one.
  copies: Uint8Array[];
  floats: Float32Array[];
  words: Uint32Array[];
  slot: number;
  count: number;
  tick: number;
}

export interface Painter {
  refreshMap(): void;
  refreshSnapshot(): void;
  draw(camera: Camera, alpha: number): number;
  dispose(): void;
}
