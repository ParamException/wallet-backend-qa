import { expectConsistent } from '../support/consistency';
import { bonusRows, ledgerRows, playerRow, roundRows, rowCounts } from '../support/db';
import { expect, expectError, test } from '../support/fixtures';

test.describe('Game rounds', () => {
  test('a win stores the round and its BET and WIN rows, linked to it', { tag: ['@smoke', '@GAME-03', '@DATA-04'] }, async ({ createPlayer }) => {
    const player = await createPlayer();
    await player.session.fund('50.00');

    const result = await player.session.round('10.00', 'win');

    expect(roundRows(player.id)).toEqual([
      expect.objectContaining({ id: result.roundId, stake_cents: 1000, outcome: 'win', payout_cents: 2000, bonus_id: null }),
    ]);
    expect(ledgerRows(player.id).slice(1).map((t) => [t.type, t.cash_delta_cents, t.round_id])).toEqual([
      ['BET', -1000, result.roundId],
      ['WIN', 2000, result.roundId],
    ]);
    expect(playerRow(player.id)!.cash_cents).toBe(6000);
    await expectConsistent(player);
  });

  test('a loss stores the round with no payout and only a BET row', { tag: ['@GAME-03', '@DATA-04'] }, async ({ createPlayer }) => {
    const player = await createPlayer();
    await player.session.fund('50.00');

    const result = await player.session.round('10.00', 'lose');

    expect(roundRows(player.id)).toEqual([expect.objectContaining({ outcome: 'lose', payout_cents: 0 })]);
    expect(ledgerRows(player.id).filter((t) => t.round_id === result.roundId).map((t) => t.type)).toEqual(['BET']);
    await expectConsistent(player);
  });

  for (const { stake, code, why } of [
    { stake: '100.01', code: 'AMOUNT_OUT_OF_RANGE', why: 'over the 100.00 maximum' },
    { stake: '0.99', code: 'AMOUNT_OUT_OF_RANGE', why: 'under the 1.00 minimum' },
    { stake: '60.00', code: 'INSUFFICIENT_FUNDS', why: 'more than the 50.00 balance' },
  ]) {
    test(`a refused stake (${why}) stores no round and no rows`, { tag: ['@GAME-01', '@GAME-02'] }, async ({ createPlayer }) => {
      const player = await createPlayer();
      await player.session.fund('50.00');
      const before = rowCounts(player.id);

      await expectError(await player.session.play(stake, 'win'), 422, code);

      expect(rowCounts(player.id)).toEqual(before);
      await expectConsistent(player);
    });
  }

  test('a stake is paid from cash first, and the BET row shows the split', { tag: '@BON-02' }, async ({ createPlayer }) => {
    const player = await createPlayer({ welcomeBonus: true });
    await player.session.fund('10.00'); // cash 10.00 + bonus 10.00

    await player.session.round('15.00', 'lose');

    expect(ledgerRows(player.id).at(-1)).toMatchObject({ type: 'BET', cash_delta_cents: -1000, bonus_delta_cents: -500 });
    expect(playerRow(player.id)).toMatchObject({ cash_cents: 0, bonus_cents: 500 });
    await expectConsistent(player);
  });

  test('rounds played during a bonus are linked to it and add up to its wagering', { tag: ['@BON-03', '@DATA-06'] }, async ({ createPlayer }) => {
    const player = await createPlayer({ welcomeBonus: true });
    await player.session.fund('50.00'); // bonus 50.00, wagering 500.00

    await player.session.round('30.00', 'win');
    await player.session.round('20.00', 'lose');

    const [bonus] = bonusRows(player.id);
    expect(roundRows(player.id).map((r) => r.bonus_id)).toEqual([bonus.id, bonus.id]);
    expect(bonus.wagered_cents).toBe(5000);
    await expectConsistent(player);
  });

  test('a bonus that reaches 10x wagering is closed as converted and moved to cash', { tag: ['@smoke', '@BON-03', '@DATA-05'] }, async ({ createPlayer }) => {
    const player = await createPlayer({ welcomeBonus: true });
    await player.session.fund('10.00'); // bonus 10.00, wagering 100.00

    for (let round = 1; round <= 10; round++) await player.session.round('10.00', 'win');

    const [bonus] = bonusRows(player.id);
    expect(bonus).toMatchObject({ status: 'converted', wagered_cents: 10000 });
    expect(bonus.closed_at).not.toBeNull();
    expect(ledgerRows(player.id).at(-1)).toMatchObject({ type: 'BONUS_CONVERT', cash_delta_cents: 1000, bonus_delta_cents: -1000, bonus_id: bonus.id });
    expect(playerRow(player.id)).toMatchObject({ cash_cents: 12000, bonus_cents: 0 });
    await expectConsistent(player);
  });

  test('a bonus whose funds run out is closed as depleted, with no convert row', { tag: ['@BON-04', '@DATA-05'] }, async ({ createPlayer }) => {
    const player = await createPlayer({ welcomeBonus: true });
    await player.session.fund('10.00'); // cash 10.00 + bonus 10.00

    await player.session.round('20.00', 'lose');

    expect(bonusRows(player.id)).toEqual([expect.objectContaining({ status: 'depleted' })]);
    expect(ledgerRows(player.id).some((t) => t.type === 'BONUS_CONVERT')).toBe(false);
    await expectConsistent(player);
  });
});
