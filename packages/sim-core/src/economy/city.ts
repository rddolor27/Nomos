import type { EconomyParams } from './params.ts';

// The city preset (M2.3): LENGNICK plus round 2's mechanisms; a field that differs cites its source.
export const CITY = Object.freeze<EconomyParams>({
  households: 1_000,
  firms: 100,
  priceSearchPpm: 250_000,
  cheaperPpm: 10_000,
  stockoutSearchPpm: 250_000,
  jobSearches: 5,
  // R2 KQ2 long spells: sweep point 232 makes 23% slow. Spells stay shorter than R2's, a documented gap.
  slowSearcherPpm: 227_437,
  slowJobSearches: 1,
  // Sweep point 232's pi. Job-to-job moves run 2.7% a month against R2's 1-2%, a documented gap.
  onJobSearchPpm: 127_732,
  consumptionPowerPpm: 900_000,
  reservationCutPpm: 100_000,
  // Gamma trades pay cuts against unemployment: 25 holds it near 8.5%, but 15% of stayers see a cut a year against R2's
  // 2% (M2.3 Ruling 12's gap).
  wageCutMonths: 25,
  wageStepPpm: 19_000,
  // R2 KQ3: 0.8 to 1.6 months of stock, where retail holds 1.27.
  stockLowPpm: 800_000,
  stockHighPpm: 600_000,
  // R2 KQ3: retail gross margins of 26 to 33% put prices 1.36 to 1.50 over unit labour cost.
  markupLowPpm: 360_000,
  markupHighPpm: 500_000,
  // M2.3 Ruling 6: the band binds, so a step stops at its edge.
  markupClamp: 1,
  priceStepPpm: 20_000,
  // Prices change in about 10.6% of firm-months (R2 KQ1: 9-12%).
  priceChancePpm: 220_000,
  unitsPerWorkerDay: 3,
  bufferPpm: 100_000,
  demandFloor: 63,
  idleMonthsToExit: 3,
  // Off until entry is designed (M2.3 Ruling 19): a re-entered firm gets no workers, so no links, and exits every month.
  shortPayExitPpm: 0,
  fiatIssuePpm: 0,
  // M2.4: the seven goods and food. { ...CITY, goods: 0 } is M2.3's city.
  goods: 1,
  openingCash: 310_000,
  openingWage: 142_800,
  // 3,200 x 63 is 1.41 x the 142,800 wage, inside the band.
  openingPrice: 3_200,
  // Measured (`economy --preset city --burn-in --seeds 5 --seed 1 --days 80000`, Node 24.18.0, 11 October 2026): MSER-5
  // cut 21,255 days of mean price, and 1.5 x 21,255 rounds up to 31,883 (M2.3 Ruling 18).
  burnInDays: 31_883,
});
