import skinA from './skin-a.json';

export function parseHexColour(hex: string): number {
  return Number.parseInt(hex.slice(1), 16);
}

export const OUTLINE = parseHexColour(skinA.outline.rgb);
export const RIM = parseHexColour(skinA.rim.rgb);
export const BACKGROUND = parseHexColour(skinA.background.rgb);

function toLinearChannel(channel: number): number {
  const c = channel / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

function computeLuminance(rgb: number): number {
  return 0.2126 * toLinearChannel(rgb >> 16) + 0.7152 * toLinearChannel((rgb >> 8) & 255) + 0.0722 * toLinearChannel(rgb & 255);
}

export function computeContrastRatio(a: number, b: number): number {
  const la = computeLuminance(a);
  const lb = computeLuminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

// #020202 and #F6F0DE leave every ground at least 4.26:1 from one of them, above WCAG's 3:1 for graphics (R3).
export function pickEdge(rgb: number): 'outline' | 'rim' {
  return computeContrastRatio(rgb, OUTLINE) >= computeContrastRatio(rgb, RIM) ? 'outline' : 'rim';
}
