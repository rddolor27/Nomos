export function copyWithFields(base: Float64Array, edits: Record<number, number>): Float64Array {
  const record = Float64Array.from(base);
  for (const [field, value] of Object.entries(edits)) record[Number(field)] = value;
  return record;
}
