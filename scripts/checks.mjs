// Loads the reconciliation checks in sql/checks/ and runs them against a wallet database.
import { readdirSync, readFileSync } from 'node:fs';

const DIR = new URL('../sql/checks/', import.meta.url);

/** Every check, in ID order: { id, title, file, sql }. The title is the first comment line. */
export function loadChecks() {
  return readdirSync(DIR)
    .filter((file) => file.endsWith('.sql'))
    .sort()
    .map((file) => {
      const sql = readFileSync(new URL(file, DIR), 'utf8');
      const [, id, title] = /^--\s*(DATA-\d+):\s*(.+)$/m.exec(sql) ?? [];
      if (!id) throw new Error(`${file} must start with a "-- DATA-NN: title" comment`);
      return { id, title, file, sql };
    });
}

/** Runs every check. Returns [{ check, exceptions: [{ player_id, ref, problem }] }]. */
export function runChecks(db) {
  return loadChecks().map((check) => ({ check, exceptions: db.prepare(check.sql).all() }));
}

/** How much data the checks looked at. */
export function tableCounts(db) {
  const count = (table) => db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n;
  return {
    players: count('players'),
    transactions: count('transactions'),
    rounds: count('game_rounds'),
    bonuses: count('bonuses'),
  };
}
