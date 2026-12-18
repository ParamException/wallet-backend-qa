import { expectConsistent } from '../support/consistency';
import { bonusRows, ledgerRows, playerRow, rowCounts } from '../support/db';
import { expect, expectError, test } from '../support/fixtures';

test.describe('Withdrawals', () => {
  test('a withdrawal writes one negative WITHDRAWAL row', { tag: ['@smoke', '@WDR-02'] }, async ({ createPlayer }) => {
    const player = await createPlayer({ verified: true });
    await player.session.fund('100.00');

    await player.session.cashOut('40.00');

    expect(playerRow(player.id)!.cash_cents).toBe(6000);
    expect(ledgerRows(player.id).at(-1)).toMatchObject({ type: 'WITHDRAWAL', cash_delta_cents: -4000, bonus_delta_cents: 0, cash_after_cents: 6000 });
    await expectConsistent(player);
  });

  test('an unverified player is refused and nothing is written', { tag: '@WDR-01' }, async ({ createPlayer }) => {
    const player = await createPlayer({ verified: false });
    await player.session.fund('100.00');
    const before = rowCounts(player.id);

    await expectError(await player.session.withdraw('40.00'), 403, 'VERIFICATION_REQUIRED');

    expect(rowCounts(player.id)).toEqual(before);
    expect(playerRow(player.id)!.cash_cents).toBe(10000);
  });

  test('more than the cash balance is refused, even when bonus funds would cover it', { tag: ['@WDR-02', '@BON-01'] }, async ({ createPlayer }) => {
    const player = await createPlayer({ verified: true, welcomeBonus: true });
    await player.session.fund('50.00'); // cash 50.00 + bonus 50.00
    const before = rowCounts(player.id);

    await expectError(await player.session.withdraw('60.00', { forfeitBonus: true }), 422, 'INSUFFICIENT_FUNDS');

    expect(rowCounts(player.id)).toEqual(before);
    expect(bonusRows(player.id)[0].status).toBe('active');
    await expectConsistent(player);
  });

  test('with an active bonus and no confirmation, nothing is written and the bonus stays active', { tag: '@WDR-03' }, async ({ createPlayer }) => {
    const player = await createPlayer({ verified: true, welcomeBonus: true });
    await player.session.fund('50.00');
    const before = rowCounts(player.id);

    await expectError(await player.session.withdraw('20.00'), 409, 'BONUS_FORFEIT_REQUIRED');

    expect(rowCounts(player.id)).toEqual(before);
    expect(bonusRows(player.id)).toEqual([expect.objectContaining({ status: 'active', closed_at: null })]);
    await expectConsistent(player);
  });

  test('a confirmed forfeit closes the bonus and writes a BONUS_FORFEIT row for all of it', { tag: ['@smoke', '@WDR-03', '@DATA-05'] }, async ({ createPlayer }) => {
    const player = await createPlayer({ verified: true, welcomeBonus: true });
    await player.session.fund('50.00');
    await player.session.round('15.00', 'lose'); // cash 35.00, bonus 50.00

    await player.session.cashOut('20.00', { forfeitBonus: true });

    const [bonus] = bonusRows(player.id);
    expect(bonus.status).toBe('forfeited');
    expect(bonus.closed_at).not.toBeNull();
    expect(ledgerRows(player.id).slice(-2).map((t) => [t.type, t.cash_delta_cents, t.bonus_delta_cents, t.bonus_id])).toEqual([
      ['BONUS_FORFEIT', 0, -5000, bonus.id],
      ['WITHDRAWAL', -2000, 0, null],
    ]);
    expect(playerRow(player.id)).toMatchObject({ cash_cents: 1500, bonus_cents: 0 });
    await expectConsistent(player);
  });
});
