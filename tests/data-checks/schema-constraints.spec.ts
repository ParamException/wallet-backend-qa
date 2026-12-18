import { randomUUID } from 'node:crypto';
import { execute, insideRolledBackTransaction } from '../support/db';
import { expect, test } from '../support/fixtures';

// Some rules are enforced by the database itself, so bad data can't get in whichever way it
// arrives. These tests try to write bad data straight into the tables and expect a refusal.
// Each attempt runs in a rolled-back transaction, so nothing survives even if a constraint is missing.

const now = () => new Date().toISOString();
const attempt = (sql: string, ...params: (string | number)[]) =>
  () => insideRolledBackTransaction(() => execute(sql, ...params));

test.describe('The database refuses bad data on its own', () => {
  test('a negative cash balance', { tag: '@DATA-03' }, async ({ createPlayer }) => {
    const player = await createPlayer();

    expect(attempt('UPDATE players SET cash_cents = -1 WHERE id = ?', player.id)).toThrow(/CHECK constraint failed/);
  });

  test('a second account with the same email in different letter case', { tag: '@REG-01' }, async ({ createPlayer }) => {
    const player = await createPlayer();

    expect(
      attempt(
        `INSERT INTO players (id, email, password_hash, password_salt, date_of_birth, welcome_bonus_opt_in, created_at)
         VALUES (?, ?, x'00', x'00', '1990-01-01', 0, ?)`,
        randomUUID(), player.email.toUpperCase(), now(),
      ),
    ).toThrow(/UNIQUE constraint failed/);
  });

  test('a transaction type the wallet does not know', { tag: '@TXN-01' }, async ({ createPlayer }) => {
    const player = await createPlayer();

    expect(
      attempt(
        `INSERT INTO transactions (id, player_id, type, cash_delta_cents, bonus_delta_cents, cash_after_cents, bonus_after_cents, created_at)
         VALUES (?, ?, 'REFUND', 100, 0, 100, 0, ?)`,
        randomUUID(), player.id, now(),
      ),
    ).toThrow(/CHECK constraint failed/);
  });

  test('a transaction for a player who does not exist', { tag: '@TXN-01' }, async () => {
    expect(
      attempt(
        `INSERT INTO transactions (id, player_id, type, cash_delta_cents, bonus_delta_cents, cash_after_cents, bonus_after_cents, created_at)
         VALUES (?, ?, 'DEPOSIT', 1000, 0, 1000, 0, ?)`,
        randomUUID(), randomUUID(), now(),
      ),
    ).toThrow(/FOREIGN KEY constraint failed/);
  });

  test('a second active bonus for the same player', { tag: '@DATA-05' }, async ({ createPlayer }) => {
    const player = await createPlayer({ welcomeBonus: true });
    await player.session.fund('20.00'); // the first active bonus

    expect(
      attempt(
        `INSERT INTO bonuses (id, player_id, amount_cents, wagering_required_cents, status, created_at)
         VALUES (?, ?, 1000, 10000, 'active', ?)`,
        randomUUID(), player.id, now(),
      ),
    ).toThrow(/UNIQUE constraint failed/);
  });

  test('a game outcome other than win or lose', { tag: '@GAME-03' }, async ({ createPlayer }) => {
    const player = await createPlayer();

    expect(
      attempt(
        `INSERT INTO game_rounds (id, player_id, stake_cents, outcome, payout_cents, created_at)
         VALUES (?, ?, 100, 'draw', 100, ?)`,
        randomUUID(), player.id, now(),
      ),
    ).toThrow(/CHECK constraint failed/);
  });
});
