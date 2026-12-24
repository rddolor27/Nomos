/* Generated from schema/sprite-manifest.schema.json by `pnpm --filter @nomos/sim-protocol types`; do not edit. */

export interface SpriteManifest {
  image: string;
  size: [number, number];
  tile: 16;
  frames: {
    [k: string]: SpriteFrame;
  };
}
export interface SpriteFrame {
  x: number;
  y: number;
  w: number;
  h: number;
  anchor: [number, number];
  footprint?: [number, number];
  door?: [number, number];
  face?: [number, number];
  hitch?: [number, number];
  hold?: [number, number];
  eat?: [[number, number], [number, number], [number, number]];
  joins?: '' | 'l' | 'lr' | 'r' | 'u' | 'ul' | 'ur';
  layer?: 'body' | 'face' | 'ground' | 'job' | 'night' | 'pattern' | 'snow';
  night?: string;
  snow?: string;
  target?: string;
  overlay?: boolean;
  review_only?: boolean;
  view?: 'true';
  colour?: string;
  corners?: string;
  cord_row?: number;
  frame?: number;
  hue?: 'ice' | 'lilac' | 'mint' | 'rose' | 'silver' | 'sun';
  pose?: 'sit' | 'sneak' | 'stand' | 'walk';
  facing?: 'down' | 'left' | 'right' | 'up';
  job?: 'builder' | 'clinic' | 'farmer' | 'merchant' | 'police' | 'soldier';
  eyes?: 'dot' | 'round' | 'tall' | 'wide';
  pattern?: 'patch' | 'speckle' | 'spots';
}
