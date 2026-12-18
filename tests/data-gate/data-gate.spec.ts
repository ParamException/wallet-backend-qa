import { checks, exceptions } from '../support/checks';
import { queryOne } from '../support/db';
import { expect, test } from '../support/fixtures';

// The final gate. This project runs after every other test has written to the database
// (see `dependencies` in playwright.config.ts). Then every reconciliation check runs over the
// WHOLE database, not one player at a time: a single exception anywhere fails the run.

test.describe('Data gate: the whole database reconciles', () => {
  test('there is real data to check', async () => {
    const count = (table: string) => queryOne<{ n: number }>(`SELECT COUNT(*) AS n FROM ${table}`)!.n;
    const counts = { players: count('players'), transactions: count('transactions'), rounds: count('game_rounds'), bonuses: count('bonuses') };
    test.info().annotations.push({ type: 'checked', description: JSON.stringify(counts) });

    expect(counts.players).toBeGreaterThan(50);
    expect(counts.transactions).toBeGreaterThan(200);
    expect(counts.rounds).toBeGreaterThan(50);
    expect(counts.bonuses).toBeGreaterThan(10);
  });

  for (const c of checks) {
    test(`${c.id}: ${c.title}`, { tag: `@${c.id}` }, async () => {
      const found = exceptions(c.id);

      expect(found, `first exceptions:\n${JSON.stringify(found.slice(0, 5), null, 2)}`).toEqual([]);
    });
  }
});
