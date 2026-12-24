// Streams 1-255 are tools/worldgen's (rng.py). Agent and ledger streams have separate salts, so a focus change shifts no
// other layer's draws (R4 §3.7).
export const LOOK = 11;
export const AGENT_SALT = 0x100;
export const LEDGER_SALT = 0x200;
export const CULTURE = AGENT_SALT + 1;
export const SPAWN = AGENT_SALT + 2;
export const WANDER = AGENT_SALT + 3;
export const STRIDE = AGENT_SALT + 4;
export const FESTIVAL = AGENT_SALT + 5;
export const PERSON_NAME = AGENT_SALT + 6;
// One stream per drawing economy folder, so none shifts another's draws (M2.1).
export const FIRM_DRAW = AGENT_SALT + 7;
export const WAGE_DRAW = AGENT_SALT + 8;
export const LABOUR_DRAW = AGENT_SALT + 9;
export const SHOP_DRAW = AGENT_SALT + 10;
export const WEALTH_DRAW = AGENT_SALT + 11;
export const START_DRAW = AGENT_SALT + 12;
// Keyed (settlement, day), so a place on a day is one city (M2.2); apart from populate's SPAWN.
export const SPAWN_DRAW = AGENT_SALT + 13;
// M2.7: keyed (blob, day, purpose), apart from economy and spawn.
export const STREET_DRAW = AGENT_SALT + 14;
// Drawn once at birth from the id (M3.2), never from a look, culture or wallet.
export const TRAIT_DRAW = AGENT_SALT + 15;
// Keyed (blob, tick, purpose) (M3.2).
export const LIFE_DRAW = AGENT_SALT + 16;
// Away towns' summary months, keyed (town, month, field), so live agents' draws never shift them (M2.2c Ruling 8).
export const AWAY_DRAW = LEDGER_SALT + 1;

export function getStreamLayer(stream: number): 'world' | 'agent' | 'ledger' {
  if (stream < AGENT_SALT) return 'world';
  return stream < LEDGER_SALT ? 'agent' : 'ledger';
}
