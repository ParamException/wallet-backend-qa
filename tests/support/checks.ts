import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { query } from './db';

/** One reconciliation query from sql/checks/. It returns a row for every exception it finds. */
export type Check = { id: string; title: string; sql: string };
export type Exception = { player_id: string; ref: string; problem: string };

const DIR = path.join(__dirname, '..', '..', 'sql', 'checks');

export const checks: Check[] = readdirSync(DIR)
  .filter((file) => file.endsWith('.sql'))
  .sort()
  .map((file) => {
    const sql = readFileSync(path.join(DIR, file), 'utf8');
    const [, id, title] = /^--\s*(DATA-\d+):\s*(.+)$/m.exec(sql) ?? [];
    if (!id) throw new Error(`${file} must start with a "-- DATA-NN: title" comment`);
    return { id, title, sql };
  });

export function check(id: string): Check {
  const found = checks.find((c) => c.id === id);
  if (!found) throw new Error(`No check called ${id}`);
  return found;
}

/** Runs one check over the whole database, or only for one player. */
export function exceptions(id: string, playerId?: string): Exception[] {
  const rows = query<Exception>(check(id).sql);
  return playerId ? rows.filter((row) => row.player_id === playerId) : rows;
}
