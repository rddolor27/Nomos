import { STAT_WAGE_BILL } from '../economy/stats.ts';
import { getFirmAccount, transfer, getWalletAccount } from '../money/ledger.ts';
import type { World } from '../world/world.ts';

// A15: a firm short of its payroll pays equal shares and keeps the remainder. Exact: whole cash under 2^53 over a whole
// worker count never rounds up to the next whole number.
function computePayPerWorkerCents(wageCents: number, workers: number, cashCents: number): number {
  return cashCents >= wageCents * workers ? wageCents : Math.floor(cashCents / workers);
}

// Every firm's pay is planned before any wallet is paid, so household order cannot change an offer.
export function payWages(world: World): void {
  const firms = world.firms;
  const cash = world.cash;
  const pay = world.economyScratch.pay;
  const firmCount = firms.count[0];
  for (let f = 0; f < firmCount; f++) {
    pay[f] = computePayPerWorkerCents(firms.wage[f], firms.employees[f], cash.balance[getFirmAccount(cash, f)]);
  }
  const employer = world.agents.employer;
  const households = world.agents.count[0];
  let billCents = 0;
  for (let h = 0; h < households; h++) {
    const f = employer[h];
    if (f < 0) continue;
    transfer(cash, getFirmAccount(cash, f), getWalletAccount(cash, h), pay[f]);
    billCents += pay[f];
  }
  world.economyScratch.stats[STAT_WAGE_BILL] += billCents;
}
