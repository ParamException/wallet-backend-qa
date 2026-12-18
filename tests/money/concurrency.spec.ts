import { expectConsistent } from '../support/consistency';
import { bonusRows, ledgerRows, playerRow, roundRows } from '../support/db';
import { expect, test } from '../support/fixtures';

// Wallets are a classic home for race conditions: two requests read the same balance, and both
// spend it. These tests fire requests at the same moment and check that the database stays right.
test.describe('Requests at the same moment', () => {
  test('two withdrawals cannot spend the same money twice', { tag: ['@smoke', '@WDR-02', '@DATA-01'] }, async ({ createPlayer }) => {
    const player = await createPlayer({ verified: true });
    await player.session.fund('100.00');

    const responses = await Promise.all([player.session.withdraw('60.00'), player.session.withdraw('60.00')]);

    expect(responses.map((r) => r.status()).sort()).toEqual([201, 422]);
    expect(playerRow(player.id)!.cash_cents).toBe(4000);
    expect(ledgerRows(player.id).filter((t) => t.type === 'WITHDRAWAL')).toHaveLength(1);
    await expectConsistent(player);
  });

  test('25 rounds at once all land in the ledger, in a consistent order', { tag: ['@DATA-01', '@DATA-02', '@DATA-04'] }, async ({ createPlayer }) => {
    const player = await createPlayer();
    await player.session.fund('100.00');

    const outcomes = Array.from({ length: 25 }, (_, i): 'win' | 'lose' => (i % 3 === 0 ? 'win' : 'lose'));
    const responses = await Promise.all(outcomes.map((outcome) => player.session.play('2.00', outcome)));

    expect(responses.every((r) => r.status() === 201)).toBe(true);
    const wins = outcomes.filter((o) => o === 'win').length; // 9 wins, 16 losses
    expect(roundRows(player.id)).toHaveLength(25);
    expect(playerRow(player.id)!.cash_cents).toBe(10000 - 25 * 200 + wins * 400);
    await expectConsistent(player);
  });

  test('ten first deposits at once create exactly one welcome bonus', { tag: ['@DEP-04', '@DATA-05'] }, async ({ createPlayer }) => {
    const player = await createPlayer({ welcomeBonus: true });

    const responses = await Promise.all(Array.from({ length: 10 }, () => player.session.deposit('20.00')));

    expect(responses.every((r) => r.status() === 201)).toBe(true);
    expect(bonusRows(player.id)).toHaveLength(1);
    expect(playerRow(player.id)).toMatchObject({ cash_cents: 20000, bonus_cents: 2000 });
    await expectConsistent(player);
  });
});
