import { expect } from '@playwright/test';
import { checks, exceptions } from './checks';
import { bonusRows, ledgerRows, playerRow, roundRows } from './db';
import type { TestPlayer } from './fixtures';
import { money } from './players';

/**
 * The closing check of every money test. For one player, it proves that:
 *   1. what the API reports (balances, active bonus, transaction history, round history)
 *      is exactly what the database stores (API-01), and
 *   2. every reconciliation check in sql/checks/ finds nothing wrong (DATA-01 to DATA-07).
 */
export async function expectConsistent(player: TestPlayer): Promise<void> {
  const { session, id } = player;
  const [profile, history, rounds] = await Promise.all([session.profile(), session.history(), session.roundHistory()]);

  const stored = playerRow(id)!;
  expect(profile.balance, 'balances: API vs database').toEqual({
    cash: money(stored.cash_cents),
    bonus: money(stored.bonus_cents),
    total: money(stored.cash_cents + stored.bonus_cents),
  });
  expect(profile.verified, 'verified flag: API vs database').toBe(stored.verified === 1);

  const active = bonusRows(id).filter((b) => b.status === 'active');
  expect(profile.bonus, 'active bonus: API vs database').toEqual(
    active.length === 0
      ? null
      : {
          id: active[0].id,
          amount: money(active[0].amount_cents),
          wageringRequired: money(active[0].wagering_required_cents),
          wagered: money(active[0].wagered_cents),
          wageringRemaining: money(active[0].wagering_required_cents - active[0].wagered_cents),
        },
  );

  const ledger = ledgerRows(id).reverse(); // the API lists newest first
  expect(history, 'transaction history: API vs database').toEqual(
    ledger.map((t) => ({
      id: t.id,
      type: t.type,
      cash: money(t.cash_delta_cents),
      bonus: money(t.bonus_delta_cents),
      cashBalance: money(t.cash_after_cents),
      bonusBalance: money(t.bonus_after_cents),
      roundId: t.round_id,
      bonusId: t.bonus_id,
      createdAt: t.created_at,
    })),
  );

  const storedRounds = roundRows(id).reverse();
  expect(rounds, 'round history: API vs database').toEqual(
    storedRounds.map((r) => ({
      id: r.id,
      stake: money(r.stake_cents),
      outcome: r.outcome,
      payout: money(r.payout_cents),
      bonusId: r.bonus_id,
      createdAt: r.created_at,
    })),
  );

  for (const c of checks) {
    expect(exceptions(c.id, id), `${c.id}: ${c.title}`).toEqual([]);
  }
}
