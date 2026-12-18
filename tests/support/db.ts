import type { DatabaseSync, SQLInputValue } from 'node:sqlite';

/** Rows exactly as the database stores them: money in whole cents, flags as 0 or 1. */
export type PlayerRow = {
  id: string;
  email: string;
  password_hash: Uint8Array;
  password_salt: Uint8Array;
  date_of_birth: string;
  verified: 0 | 1;
  welcome_bonus_opt_in: 0 | 1;
  cash_cents: number;
  bonus_cents: number;
  created_at: string;
};

export type TransactionRow = {
  seq: number;
  id: string;
  player_id: string;
  type: string;
  cash_delta_cents: number;
  bonus_delta_cents: number;
  cash_after_cents: number;
  bonus_after_cents: number;
  round_id: string | null;
  bonus_id: string | null;
  created_at: string;
};

export type BonusRow = {
  id: string;
  player_id: string;
  amount_cents: number;
  wagering_required_cents: number;
  wagered_cents: number;
  status: 'active' | 'converted' | 'forfeited' | 'depleted';
  created_at: string;
  closed_at: string | null;
};

export type RoundRow = {
  id: string;
  player_id: string;
  bonus_id: string | null;
  stake_cents: number;
  outcome: 'win' | 'lose';
  payout_cents: number;
  created_at: string;
};

let connection: DatabaseSync | undefined;

/** This test worker's own connection to the database the app writes to. */
export function database(): DatabaseSync {
  if (!connection) {
    // Loaded on first use, so listing the tests doesn't open the database.
    const { DatabaseSync } = require('node:sqlite') as typeof import('node:sqlite');
    const file = process.env.WALLET_DB;
    if (!file) throw new Error('WALLET_DB is not set; run the tests through playwright.config.ts');
    connection = new DatabaseSync(file);
    connection.exec('PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  }
  return connection;
}

export function query<T>(sql: string, ...params: SQLInputValue[]): T[] {
  return database().prepare(sql).all(...params) as T[];
}

export function queryOne<T>(sql: string, ...params: SQLInputValue[]): T | undefined {
  return database().prepare(sql).get(...params) as T | undefined;
}

export function execute(sql: string, ...params: SQLInputValue[]): void {
  database().prepare(sql).run(...params);
}

/**
 * Runs `work` inside a transaction that is always rolled back. Whatever it changes is seen only
 * inside `work` and is gone afterwards: no other test, and no later check, ever sees it.
 */
export function insideRolledBackTransaction<T>(work: () => T): T {
  database().exec('BEGIN IMMEDIATE');
  try {
    return work();
  } finally {
    database().exec('ROLLBACK');
  }
}

// ------------------------------------------------------------------ shortcuts for one player

export const playerRow = (id: string) => queryOne<PlayerRow>('SELECT * FROM players WHERE id = ?', id);

/** Oldest first. */
export const ledgerRows = (playerId: string) =>
  query<TransactionRow>('SELECT * FROM transactions WHERE player_id = ? ORDER BY seq', playerId);

export const bonusRows = (playerId: string) =>
  query<BonusRow>('SELECT * FROM bonuses WHERE player_id = ? ORDER BY rowid', playerId);

/** Oldest first. */
export const roundRows = (playerId: string) =>
  query<RoundRow>('SELECT * FROM game_rounds WHERE player_id = ? ORDER BY rowid', playerId);

/** How many rows each money table holds for one player: a refused request must leave these unchanged. */
export function rowCounts(playerId: string) {
  const count = (table: string) => queryOne<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table} WHERE player_id = ?`, playerId)!.n;
  return { transactions: count('transactions'), bonuses: count('bonuses'), rounds: count('game_rounds') };
}
