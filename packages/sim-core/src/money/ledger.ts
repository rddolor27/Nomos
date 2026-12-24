import { take, type Arena } from '../memory/arena.ts';

// Accounts 4-15 are reserved, so a new national account moves no settlement's accounts.
export const MINT = 0;
export const TREASURY = 1;
export const ROUNDING = 2;
// Pooled profits, zero outside the month end.
export const PROFITS = 3;
export const NATIONAL_ACCOUNTS = 16;

export const SECTORS = 4;
export const HOUSEHOLDS = 0;
export const FIRMS = 1;
export const LOCAL_GOVERNMENT = 2;
export const POLICE_BUDGET = 3;

export interface Ledger {
  readonly accounts: number;
  readonly firstWallet: number;
  readonly firstFirm: number;
  readonly balance: Float64Array;
}

export function createLedger(arena: Arena, settlements: number, wallets: number, firms: number = 0): Ledger {
  const firstWallet = NATIONAL_ACCOUNTS + settlements * SECTORS;
  const firstFirm = firstWallet + wallets;
  const accounts = firstFirm + firms;
  return { accounts, firstWallet, firstFirm, balance: take(arena, Float64Array, accounts, true) };
}

export function getSectorAccount(settlement: number, sector: number): number {
  return NATIONAL_ACCOUNTS + settlement * SECTORS + sector;
}

export function getWalletAccount(ledger: Ledger, slot: number): number {
  return ledger.firstWallet + slot;
}

export function getFirmAccount(ledger: Ledger, firm: number): number {
  return ledger.firstFirm + firm;
}

// Unchecked: bad accounts and fractional or lost cents surface in checkCash.
export function transfer(ledger: Ledger, from: number, to: number, cents: number): void {
  ledger.balance[from] -= cents;
  ledger.balance[to] += cents;
}

export function issue(ledger: Ledger, to: number, cents: number): void {
  transfer(ledger, MINT, to, cents);
}

export function retire(ledger: Ledger, from: number, cents: number): void {
  transfer(ledger, from, MINT, cents);
}
