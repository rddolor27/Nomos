import { SUPPLIERS } from '../src/agents/store.ts';
import { getWalletAccount } from '../src/money/ledger.ts';
import { LEDGER_FIRM_CASH, LEDGER_HOUSEHOLD_CASH } from '../src/spawn/record.ts';
import type { World } from '../src/world/world.ts';

export function readWalletCents(world: World, household: number): number {
  return world.cash.balance[getWalletAccount(world.cash, household)];
}

export function listWalletCents(world: World, households: number): number[] {
  return Array.from({ length: households }, (_, i) => readWalletCents(world, i));
}

export function sum(values: readonly number[]): number {
  return values.reduce((total, value) => total + value, 0);
}

export function sumRecordCashCents(record: ArrayLike<number>): number {
  return record[LEDGER_HOUSEHOLD_CASH] + record[LEDGER_FIRM_CASH];
}

export function listSuppliers(world: World, household: number): number[] {
  return Array.from(world.agents.suppliers.subarray(household * SUPPLIERS, (household + 1) * SUPPLIERS));
}
