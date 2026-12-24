// The first screen loads assets/maps/town.nmap, so it waits for no generator. Parsing before writing means a map that
// reaches disk loads.
import { readFileSync, writeFileSync } from 'node:fs';
import { parseMap, writeMap } from '@nomos/sim-protocol/map';
import { buildPlace } from '../src/place/build.ts';
import { TOWN } from '../src/place/town.ts';
import { findFirstDifferingByte } from '../test/bytes.ts';

const FILE = new URL('../../../assets/maps/town.nmap', import.meta.url);
const NAME = 'assets/maps/town.nmap';

function buildTownBytes(): Uint8Array {
  const { map } = buildPlace(TOWN);
  if (map === null) throw new Error('Highcourt has no ground map');
  const bytes = writeMap(map);
  parseMap(bytes);
  return new Uint8Array(bytes);
}

const built = buildTownBytes();
if (!process.argv.includes('--check')) {
  writeFileSync(FILE, built);
  console.log(`wrote ${NAME}: ${built.length} bytes`);
} else {
  const committed = new Uint8Array(readFileSync(FILE));
  const at = findFirstDifferingByte(built, committed);
  if (at < 0) {
    console.log(`${NAME} matches the place builder: ${built.length} bytes`);
  } else {
    console.error(
      `${NAME} differs from the place builder at byte ${at} (built ${built.length} bytes, committed ${committed.length}): ` +
        'run node packages/worldgen/scripts/town-map.ts and commit the result',
    );
    process.exitCode = 1;
  }
}
