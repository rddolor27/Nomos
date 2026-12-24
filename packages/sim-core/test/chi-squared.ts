export function computeChiSquared(counts: Uint32Array, total: number): number {
  const expected = total / counts.length;
  let sum = 0;
  for (const count of counts) {
    const diff = count - expected;
    sum += (diff * diff) / expected;
  }
  return sum;
}

// Pearson's test of independence on a rows x cols table, with expected counts from its margins.
export function computeIndependenceChiSquared(table: Uint32Array, rows: number, cols: number, total: number): number {
  const rowSums = new Float64Array(rows);
  const colSums = new Float64Array(cols);
  for (let i = 0; i < table.length; i++) {
    rowSums[Math.floor(i / cols)] += table[i];
    colSums[i % cols] += table[i];
  }
  let sum = 0;
  for (let i = 0; i < table.length; i++) {
    const expected = (rowSums[Math.floor(i / cols)] * colSums[i % cols]) / total;
    const diff = table[i] - expected;
    sum += (diff * diff) / expected;
  }
  return sum;
}
