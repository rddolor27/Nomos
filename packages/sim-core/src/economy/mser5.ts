const BATCH = 5;

function computeBatchMean(series: Float64Array, batch: number): number {
  const first = batch * BATCH;
  let sum = 0;
  for (let i = 0; i < BATCH; i++) sum += series[first + i];
  return sum / BATCH;
}

// MSER-5 (White 1997): drop the k batches that minimise sum((Y_i - mean_k)^2) / (B - k)^2, ties to the smaller k.
// Welford's update keeps a flat series at exactly 0. Returns 5k observations, or -1 when k hits floor(B / 2): too short.
export function findMser5Cut(series: Float64Array, length: number): number {
  const batches = Math.floor(length / BATCH);
  const lastK = Math.floor(batches / 2);
  let bestK = lastK;
  let bestScore = Infinity;
  let count = 0;
  let mean = 0;
  let spread = 0;
  for (let k = batches - 1; k >= 0; k--) {
    const y = computeBatchMean(series, k);
    count++;
    const step = y - mean;
    mean += step / count;
    spread += step * (y - mean);
    const score = spread / (count * count);
    if (k <= lastK && score <= bestScore) {
      bestScore = score;
      bestK = k;
    }
  }
  return bestK === lastK ? -1 : bestK * BATCH;
}
