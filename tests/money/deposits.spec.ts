import { expectConsistent } from '../support/consistency';
import { bonusRows, ledgerRows, playerRow, rowCounts } from '../support/db';
import { expect, expectError, test } from '../support/fixtures';

test.describe('Deposits', () => {
  test('a deposit writes one DEPOSIT row and the balance follows it', { tag: ['@smoke', '@DEP-01', '@TXN-01'] }, async ({ createPlayer }) => {
    const player = await createPlayer();

    const result = await player.session.fund('50.00');

    expect(result.balance).toEqual({ cash: '50.00', bonus: '0.00', total: '50.00' });
    expect(playerRow(player.id)).toMatchObject({ cash_cents: 5000, bonus_cents: 0 });
    expect(ledgerRows(player.id)).toEqual([
      expect.objectContaining({ type: 'DEPOSIT', cash_delta_cents: 5000, bonus_delta_cents: 0, cash_after_cents: 5000, round_id: null, bonus_id: null }),
    ]);
    await expectConsistent(player);
  });

  for (const { amount, status, code } of [
    { amount: '9.99', status: 422, code: 'AMOUNT_OUT_OF_RANGE' },
    { amount: '5000.01', status: 422, code: 'AMOUNT_OUT_OF_RANGE' },
    { amount: '10.001', status: 400, code: 'INVALID_AMOUNT' },
    { amount: 'ten', status: 400, code: 'INVALID_AMOUNT' },
  ]) {
    test(`a refused deposit of "${amount}" writes nothing`, { tag: ['@DEP-01', '@DEP-02'] }, async ({ createPlayer }) => {
      const player = await createPlayer({ welcomeBonus: true });
      await player.session.fund('20.00');
      const before = rowCounts(player.id);

      await expectError(await player.session.deposit(amount), status, code);

      expect(rowCounts(player.id)).toEqual(before);
      expect(playerRow(player.id)).toMatchObject({ cash_cents: 2000, bonus_cents: 2000 });
      await expectConsistent(player);
    });
  }

  test('amounts are stored as whole cents, so 10.10 + 10.20 is exactly 20.30', { tag: '@DEP-02' }, async ({ createPlayer }) => {
    const player = await createPlayer();

    await player.session.fund('10.10');
    await player.session.fund('10.20');

    const { cash_cents } = playerRow(player.id)!;
    expect(cash_cents).toBe(2030);
    expect(Number.isInteger(cash_cents)).toBe(true);
    await expectConsistent(player);
  });

  test('a first deposit with the welcome bonus creates an active bonus linked to its credit row', { tag: ['@smoke', '@DEP-04'] }, async ({ createPlayer }) => {
    const player = await createPlayer({ welcomeBonus: true });

    const result = await player.session.fund('40.00');

    const [bonus] = bonusRows(player.id);
    expect(bonus).toMatchObject({ amount_cents: 4000, wagering_required_cents: 40000, wagered_cents: 0, status: 'active', closed_at: null });
    expect(ledgerRows(player.id).map((t) => [t.type, t.cash_delta_cents, t.bonus_delta_cents, t.bonus_id])).toEqual([
      ['DEPOSIT', 4000, 0, null],
      ['BONUS_CREDIT', 0, 4000, bonus.id],
    ]);
    expect(result.bonus?.id).toBe(bonus.id);
    await expectConsistent(player);
  });

  test('the bonus is capped at 100.00 in the database too', { tag: '@DEP-04' }, async ({ createPlayer }) => {
    const player = await createPlayer({ welcomeBonus: true });

    await player.session.fund('250.00');

    expect(bonusRows(player.id)).toEqual([expect.objectContaining({ amount_cents: 10000, wagering_required_cents: 100000 })]);
    await expectConsistent(player);
  });

  test('a second deposit creates no second bonus', { tag: '@DEP-04' }, async ({ createPlayer }) => {
    const player = await createPlayer({ welcomeBonus: true });

    await player.session.fund('20.00');
    await player.session.fund('30.00');

    expect(bonusRows(player.id)).toHaveLength(1);
    expect(playerRow(player.id)).toMatchObject({ cash_cents: 5000, bonus_cents: 2000 });
    await expectConsistent(player);
  });

  test('a player who did not opt in gets no bonus row', { tag: '@DEP-04' }, async ({ createPlayer }) => {
    const player = await createPlayer({ welcomeBonus: false });

    await player.session.fund('40.00');

    expect(bonusRows(player.id)).toEqual([]);
    await expectConsistent(player);
  });
});
