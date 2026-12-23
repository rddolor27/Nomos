// Every site has a flow field; 0 marks an empty slot in the errand store.
export const NO_SITE = 0;
export const SITE_SHOP = 1;
export const SITE_PLAZA = 2;
export const SITE_GREEN = 3;
export const SITE_WATER = 4;

// A site as sim-core sees it, so sim-core never imports sim-protocol (M2.7). Premises come first; doors are in tiles.
export interface ShopSite {
  readonly doorX: number;
  readonly doorY: number;
  // Bit g set when it sells good g, BREAD (1) to FUEL (7).
  readonly goods: number;
  // A stall's keeper stands at the counter instead of going indoors.
  readonly stall: boolean;
  // SITE_SHOP when left out.
  readonly kind?: number;
  // Leisure ground in tiles; the door's tile when left out.
  readonly x?: number;
  readonly y?: number;
  readonly w?: number;
  readonly h?: number;
  // Tiles the site's image hides, such as under a stall's awning; no spot lies there.
  readonly hiddenX?: number;
  readonly hiddenY?: number;
  readonly hiddenW?: number;
  readonly hiddenH?: number;
}

// An input, outside the arena and the hash. The first `premises` sites are premises.
export interface Shops {
  readonly count: number;
  readonly premises: number;
  readonly doorX: Int32Array;
  readonly doorY: Int32Array;
  readonly goods: Uint8Array;
  readonly stall: Uint8Array;
  readonly kind: Uint8Array;
  readonly areaX: Int32Array;
  readonly areaY: Int32Array;
  readonly areaW: Int32Array;
  readonly areaH: Int32Array;
  // Width 0 for none.
  readonly hiddenX: Int32Array;
  readonly hiddenY: Int32Array;
  readonly hiddenW: Int32Array;
  readonly hiddenH: Int32Array;
}

// Premises must come first, so a firm row's premises index survives any leisure sites.
function countPremises(sites: readonly ShopSite[]): number {
  let premises = 0;
  for (let p = 0; p < sites.length; p++) {
    if ((sites[p].kind ?? SITE_SHOP) !== SITE_SHOP) continue;
    if (premises < p) throw new RangeError(`site ${p} is a premises that follows a leisure site: the premises come first`);
    premises++;
  }
  return premises;
}

export function createShops(sites: readonly ShopSite[]): Shops {
  const shops: Shops = {
    count: sites.length,
    premises: countPremises(sites),
    doorX: new Int32Array(sites.length),
    doorY: new Int32Array(sites.length),
    goods: new Uint8Array(sites.length),
    stall: new Uint8Array(sites.length),
    kind: new Uint8Array(sites.length),
    areaX: new Int32Array(sites.length),
    areaY: new Int32Array(sites.length),
    areaW: new Int32Array(sites.length),
    areaH: new Int32Array(sites.length),
    hiddenX: new Int32Array(sites.length),
    hiddenY: new Int32Array(sites.length),
    hiddenW: new Int32Array(sites.length),
    hiddenH: new Int32Array(sites.length),
  };
  for (let p = 0; p < sites.length; p++) {
    shops.doorX[p] = sites[p].doorX;
    shops.doorY[p] = sites[p].doorY;
    shops.goods[p] = sites[p].goods;
    shops.stall[p] = sites[p].stall ? 1 : 0;
    shops.kind[p] = sites[p].kind ?? SITE_SHOP;
    shops.areaX[p] = sites[p].x ?? sites[p].doorX;
    shops.areaY[p] = sites[p].y ?? sites[p].doorY;
    shops.areaW[p] = Math.max(1, sites[p].w ?? 1);
    shops.areaH[p] = Math.max(1, sites[p].h ?? 1);
    setHidden(shops, p, sites[p]);
  }
  return shops;
}

function setHidden(shops: Shops, p: number, site: ShopSite): void {
  shops.hiddenX[p] = site.hiddenX ?? 0;
  shops.hiddenY[p] = site.hiddenY ?? 0;
  shops.hiddenW[p] = Math.max(0, site.hiddenW ?? 0);
  shops.hiddenH[p] = Math.max(0, site.hiddenH ?? 0);
}

// Such as a hamlet or a stand-in, which keeps wandering.
export const NO_SHOPS: Shops = createShops([]);
