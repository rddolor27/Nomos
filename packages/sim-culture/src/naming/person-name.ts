import { NAME_WORDS } from './words.ts';

const HALF_MASK = 0xffff;
const HALF_BITS = 16;

function capitalise(word: string): string {
  return `${word[0].toUpperCase()}${word.slice(1)}`;
}

// The family word moves on if it would match the given word (R8).
export function buildPersonName(nameKey: number): string {
  const size = NAME_WORDS.length;
  const given = (nameKey & HALF_MASK) % size;
  let family = (nameKey >>> HALF_BITS) % size;
  if (family === given) family = (family + 1) % size;
  return `${capitalise(NAME_WORDS[given])} ${capitalise(NAME_WORDS[family])}`;
}
