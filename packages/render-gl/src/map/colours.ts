import table from './map-colours.json';

// One table with tools/worldgen/mapdraw.py's previews. The country colours are the owner's five (9 October 2026), and
// map-only: no body, building, soldier or police officer ever wears one (Countries rule 5).
export const COUNTRY_COLOURS: readonly number[] = table.countries.map(parseHexColour);

// spritekit.py's palette OUTLINE, which test_worldgen.py holds the table's outline to: the dark outline characters wear
// by day (web rules), and the ground placedraw.py fills a place with.
export const OUTLINE = parseHexColour(table.outline);

export const LINE_COLOURS = {
  water: parseHexColour(table.water),
  river: parseHexColour(table.river),
  lane: parseHexColour(table.lane),
  road: parseHexColour(table.road),
  highway: parseHexColour(table.highway),
  deck: parseHexColour(table.deck),
  rail: parseHexColour(table.rail),
  border: parseHexColour(table.border),
};

function parseHexColour(hex: string): number {
  return Number.parseInt(hex.slice(1), 16);
}
