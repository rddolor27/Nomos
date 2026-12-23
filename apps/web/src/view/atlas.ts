import { loadAtlasPage, type AtlasPage } from '@nomos/render-gl/map';

let page: Promise<AtlasPage> | null = null;

// Fetched once for the page.
export function loadTownAtlas(): Promise<AtlasPage> {
  const base = document.baseURI;
  page ??= loadAtlasPage(new URL('atlas/atlas.json', base).href, new URL('atlas/atlas.webp', base).href);
  return page;
}
