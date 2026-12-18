import { randomUUID } from 'node:crypto';
import { checks, exceptions } from '../support/checks';
import { bonusRows, execute, insideRolledBackTransaction, ledgerRows, roundRows } from '../support/db';
import { expect, test, type PlayerOptions, type TestPlayer } from '../support/fixtures';

// A reconciliation check that never fires is worse than none: it gives false comfort.
// Each test below damages the data in one specific way, inside a transaction that is always
// rolled back, and proves the matching check catches exactly that damage.

/**
 * A player who has touched every part of the wallet:
 * DEPOSIT + BONUS_CREDIT, a winning and a losing round during the bonus,
 * a withdrawal that forfeits the bonus, then a second deposit. Cash ends at 65.00.
 */
async function busyPlayer(createPlayer: (options?: PlayerOptions) => Promise<TestPlayer>): Promise<TestPlayer> {
  const player = await createPlayer({ verified: true, welcomeBonus: true });
  await player.session.fund('50.00');
  await player.session.round('10.00', 'win');
  await player.session.round('5.00', 'lose');
  await player.session.cashOut('20.00', { forfeitBonus: true });
  await player.session.fund('30.00');
  for (const c of checks) expect(exceptions(c.id, player.id), `${c.id} before the damage`).toEqual([]);
  return player;
}

/** Applies the damage, runs one check for this player, then undoes everything. */
function findAfterDamage(checkId: string, playerId: string, damage: () => void) {
  const found = insideRolledBackTransaction(() => {
    damage();
    return exceptions(checkId, playerId);
  });
  expect(exceptions(checkId, playerId), 'the damage was rolled back').toEqual([]);
  return found;
}

test.describe('Each reconciliation check catches the damage it is meant to', () => {
  test('DATA-01 catches a stored balance that drifts from the ledger by one cent', { tag: '@DATA-01' }, async ({ createPlayer }) => {
    const player = await busyPlayer(createPlayer);

    const found = findAfterDamage('DATA-01', player.id, () =>
      execute('UPDATE players SET cash_cents = cash_cents + 1 WHERE id = ?', player.id),
    );

    expect(found).toEqual([
      expect.objectContaining({ ref: player.id, problem: 'stored cash 6501 / bonus 0, but the ledger adds up to cash 6500 / bonus 0' }),
    ]);
  });

  test('DATA-02 catches one ledger row with a wrong balance-after', { tag: '@DATA-02' }, async ({ createPlayer }) => {
    const player = await busyPlayer(createPlayer);
    const firstRow = ledgerRows(player.id)[0];

    const found = findAfterDamage('DATA-02', player.id, () =>
      execute('UPDATE transactions SET cash_after_cents = 4900 WHERE id = ?', firstRow.id),
    );

    expect(found.map((e) => e.ref)).toEqual([firstRow.id]);
  });

  test('DATA-03 catches a ledger row that leaves a negative balance', { tag: '@DATA-03' }, async ({ createPlayer }) => {
    const player = await busyPlayer(createPlayer);
    const bet = ledgerRows(player.id).find((t) => t.type === 'BET')!;

    const found = findAfterDamage('DATA-03', player.id, () =>
      execute('UPDATE transactions SET cash_after_cents = -100 WHERE id = ?', bet.id),
    );

    expect(found).toEqual([expect.objectContaining({ ref: bet.id, problem: 'BET row leaves cash -100 / bonus 5000' })]);
  });

  test('DATA-04 catches a winning round whose WIN row is missing', { tag: '@DATA-04' }, async ({ createPlayer }) => {
    const player = await busyPlayer(createPlayer);
    const win = ledgerRows(player.id).find((t) => t.type === 'WIN')!;

    const found = findAfterDamage('DATA-04', player.id, () => execute('DELETE FROM transactions WHERE id = ?', win.id));

    expect(found).toEqual([
      expect.objectContaining({ ref: win.round_id, problem: 'win round, stake 1000, payout 2000: 1 BET row(s) for 1000, 0 WIN row(s) for 0' }),
    ]);
  });

  test('DATA-04 catches a round whose payout was changed', { tag: '@DATA-04' }, async ({ createPlayer }) => {
    const player = await busyPlayer(createPlayer);
    const winning = roundRows(player.id).find((r) => r.outcome === 'win')!;

    const found = findAfterDamage('DATA-04', player.id, () =>
      execute('UPDATE game_rounds SET payout_cents = 3000 WHERE id = ?', winning.id),
    );

    expect(found.map((e) => e.ref)).toEqual([winning.id]);
  });

  test('DATA-04 catches a BET row that points at no round', { tag: '@DATA-04' }, async ({ createPlayer }) => {
    const player = await busyPlayer(createPlayer);
    const bet = ledgerRows(player.id).find((t) => t.type === 'BET')!;

    const found = findAfterDamage('DATA-04', player.id, () =>
      execute('UPDATE transactions SET round_id = NULL WHERE id = ?', bet.id),
    );

    // The round now has no BET row, and the BET row has no round: both sides are reported.
    expect(found.map((e) => e.ref).sort()).toEqual([bet.id, bet.round_id].sort());
  });

  test('DATA-05 catches a bonus marked converted with no conversion in the ledger', { tag: '@DATA-05' }, async ({ createPlayer }) => {
    const player = await busyPlayer(createPlayer);
    const [bonus] = bonusRows(player.id);

    const found = findAfterDamage('DATA-05', player.id, () =>
      execute("UPDATE bonuses SET status = 'converted' WHERE id = ?", bonus.id),
    );

    expect(found).toEqual([
      expect.objectContaining({ ref: bonus.id, problem: 'converted bonus of 5000: 1 credit row(s) for 5000, 0 convert row(s), 1 forfeit row(s)' }),
    ]);
  });

  test('DATA-05 catches a bonus whose credit row is missing', { tag: '@DATA-05' }, async ({ createPlayer }) => {
    const player = await busyPlayer(createPlayer);
    const credit = ledgerRows(player.id).find((t) => t.type === 'BONUS_CREDIT')!;

    const found = findAfterDamage('DATA-05', player.id, () => execute('DELETE FROM transactions WHERE id = ?', credit.id));

    expect(found.map((e) => e.ref)).toEqual([credit.bonus_id]);
  });

  test('DATA-06 catches a wagering total that does not match the rounds', { tag: '@DATA-06' }, async ({ createPlayer }) => {
    const player = await busyPlayer(createPlayer);
    const [bonus] = bonusRows(player.id);

    const found = findAfterDamage('DATA-06', player.id, () =>
      execute('UPDATE bonuses SET wagered_cents = wagered_cents + 500 WHERE id = ?', bonus.id),
    );

    expect(found).toEqual([expect.objectContaining({ ref: bonus.id, problem: 'bonus says 2000 wagered, but its rounds add up to 1500' })]);
  });

  test('DATA-07 catches a deposit below the minimum that bypassed the API', { tag: '@DATA-07' }, async ({ createPlayer }) => {
    const player = await busyPlayer(createPlayer);
    const sneaky = randomUUID();

    const found = findAfterDamage('DATA-07', player.id, () =>
      execute(
        `INSERT INTO transactions (id, player_id, type, cash_delta_cents, bonus_delta_cents, cash_after_cents, bonus_after_cents, created_at)
         VALUES (?, ?, 'DEPOSIT', 500, 0, 7000, 0, ?)`,
        sneaky, player.id, new Date().toISOString(),
      ),
    );

    expect(found).toEqual([expect.objectContaining({ ref: sneaky, problem: 'DEPOSIT of cash 500 / bonus 0 (allowed: cash 1000 to 500000, bonus 0)' })]);
  });

  test('DATA-07 catches a withdrawal by a player who is not verified', { tag: '@DATA-07' }, async ({ createPlayer }) => {
    const player = await busyPlayer(createPlayer);
    const withdrawal = ledgerRows(player.id).find((t) => t.type === 'WITHDRAWAL')!;

    const found = findAfterDamage('DATA-07', player.id, () => execute('UPDATE players SET verified = 0 WHERE id = ?', player.id));

    expect(found).toEqual([expect.objectContaining({ ref: withdrawal.id, problem: 'WITHDRAWAL by a player who is not verified' })]);
  });

  test('DATA-07 catches a stake outside the allowed range', { tag: '@DATA-07' }, async ({ createPlayer }) => {
    const player = await busyPlayer(createPlayer);
    const losing = roundRows(player.id).find((r) => r.outcome === 'lose')!;

    const found = findAfterDamage('DATA-07', player.id, () =>
      execute('UPDATE game_rounds SET stake_cents = 50 WHERE id = ?', losing.id),
    );

    expect(found).toEqual([expect.objectContaining({ ref: losing.id, problem: 'round stake of 50 is outside 100 to 10000' })]);
  });
});
