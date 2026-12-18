import { expectConsistent } from '../support/consistency';
import { playerRow, query, queryOne } from '../support/db';
import { expect, expectError, test } from '../support/fixtures';
import { birthdayYearsAgo, buildPlayer } from '../support/players';

test.describe('Accounts', () => {
  test('registering stores one player row: zero balances, unverified, password hashed', { tag: ['@smoke', '@REG-04'] }, async ({ api }) => {
    const player = buildPlayer({ welcomeBonus: true });

    const response = await api.register(player);

    expect(response.status()).toBe(201);
    const { id } = await response.json();
    const row = playerRow(id)!;
    expect(row).toMatchObject({
      email: player.email,
      date_of_birth: player.dateOfBirth,
      verified: 0,
      welcome_bonus_opt_in: 1,
      cash_cents: 0,
      bonus_cents: 0,
    });
    // The password itself is never stored: only a salted hash of it.
    expect(Buffer.from(row.password_hash).toString('utf8')).not.toContain(player.password);
    expect(row.password_hash).toHaveLength(32);
    expect(row.password_salt).toHaveLength(16);
  });

  test('a duplicate email, in any letter case, is refused and stores nothing', { tag: '@REG-01' }, async ({ api }) => {
    const first = buildPlayer();
    expect((await api.register(first)).status()).toBe(201);

    const second = await api.register(buildPlayer({ email: first.email.toUpperCase() }));

    await expectError(second, 409, 'EMAIL_TAKEN');
    expect(query('SELECT id FROM players WHERE lower(email) = lower(?)', first.email)).toHaveLength(1);
  });

  test('a weak password is refused and nothing is stored', { tag: '@REG-02' }, async ({ api }) => {
    const player = buildPlayer({ password: 'onlyletters' });

    await expectError(await api.register(player), 400, 'WEAK_PASSWORD');

    expect(query('SELECT id FROM players WHERE email = ?', player.email)).toHaveLength(0);
  });

  test('an underage player is refused and nothing is stored', { tag: '@REG-03' }, async ({ api }) => {
    const player = buildPlayer({ dateOfBirth: birthdayYearsAgo(18) });

    await expectError(await api.register(player), 422, 'UNDERAGE');

    expect(query('SELECT id FROM players WHERE email = ?', player.email)).toHaveLength(0);
  });

  test('logging in stores a session; logging out deletes it', { tag: '@AUTH-01' }, async ({ api, createPlayer }) => {
    const player = await createPlayer();
    const token = await api.loginToken(player.email, player.password);
    expect(queryOne('SELECT player_id FROM sessions WHERE token = ?', token)).toEqual({ player_id: player.id });

    expect((await api.as(token).logout()).status()).toBe(204);

    expect(queryOne('SELECT player_id FROM sessions WHERE token = ?', token)).toBeUndefined();
    await expectError(await api.as(token).me(), 401, 'UNAUTHENTICATED');
  });

  test('a failed login stores no session', { tag: '@AUTH-02' }, async ({ api, createPlayer }) => {
    const player = await createPlayer();
    const sessionsBefore = query('SELECT token FROM sessions WHERE player_id = ?', player.id).length;

    await expectError(await api.login(player.email, 'Wr0ngPassword'), 401, 'INVALID_CREDENTIALS');

    expect(query('SELECT token FROM sessions WHERE player_id = ?', player.id)).toHaveLength(sessionsBefore);
  });

  test('verifying identity sets the flag in the database', { tag: '@WDR-01' }, async ({ createPlayer }) => {
    const player = await createPlayer();
    expect(playerRow(player.id)!.verified).toBe(0);

    expect((await player.session.verify()).status()).toBe(200);

    expect(playerRow(player.id)!.verified).toBe(1);
    await expectConsistent(player);
  });
});
