import type { APIRequestContext, APIResponse } from '@playwright/test';
import type { WalletApi } from '../support/api';
import { expectMatchesContract } from '../support/contract';
import { expect, test, type PlayerOptions, type TestPlayer } from '../support/fixtures';
import { birthdayYearsAgo, buildPlayer } from '../support/players';

// Every documented status of every endpoint is produced once here, and the response is checked
// against the OpenAPI contract in openapi/wallet-api.yaml (API-02). If the API adds, removes or
// renames a field, or returns a status the contract doesn't list, one of these fails.

type Tools = {
  request: APIRequestContext;
  api: WalletApi;
  createPlayer: (options?: PlayerOptions) => Promise<TestPlayer>;
};

type Case = { method: 'get' | 'post' | 'delete'; route: string; status: number; when: string; call: (tools: Tools) => Promise<APIResponse> };

const cases: Case[] = [
  { method: 'get', route: '/api/health', status: 200, when: 'the API is up', call: ({ request }) => request.get('/api/health') },

  { method: 'post', route: '/api/players', status: 201, when: 'a player registers', call: ({ api }) => api.register(buildPlayer()) },
  { method: 'post', route: '/api/players', status: 400, when: 'the email is malformed', call: ({ api }) => api.register(buildPlayer({ email: 'not-an-email' })) },
  {
    method: 'post', route: '/api/players', status: 409, when: 'the email is taken',
    call: async ({ api, createPlayer }) => api.register(buildPlayer({ email: (await createPlayer()).email })),
  },
  { method: 'post', route: '/api/players', status: 422, when: 'the player is 18', call: ({ api }) => api.register(buildPlayer({ dateOfBirth: birthdayYearsAgo(18) })) },

  {
    method: 'post', route: '/api/sessions', status: 201, when: 'the password is right',
    call: async ({ api, createPlayer }) => {
      const p = await createPlayer();
      return api.login(p.email, p.password);
    },
  },
  {
    method: 'post', route: '/api/sessions', status: 400, when: 'the body is not valid JSON',
    call: ({ request }) => request.post('/api/sessions', { data: '{"email": ', headers: { 'content-type': 'application/json' } }),
  },
  { method: 'post', route: '/api/sessions', status: 401, when: 'the password is wrong', call: async ({ api, createPlayer }) => api.login((await createPlayer()).email, 'Wr0ngPassword') },
  { method: 'delete', route: '/api/sessions', status: 204, when: 'the player logs out', call: async ({ createPlayer }) => (await createPlayer()).session.logout() },
  { method: 'delete', route: '/api/sessions', status: 401, when: 'there is no token', call: ({ request }) => request.delete('/api/sessions') },

  { method: 'get', route: '/api/me', status: 200, when: 'a bonus is active', call: async ({ createPlayer }) => {
    const p = await createPlayer({ welcomeBonus: true });
    await p.session.fund('20.00');
    return p.session.me();
  } },
  { method: 'get', route: '/api/me', status: 200, when: 'there is no bonus', call: async ({ createPlayer }) => (await createPlayer()).session.me() },
  { method: 'get', route: '/api/me', status: 401, when: 'the token is made up', call: ({ api }) => api.as('made-up-token').me() },

  { method: 'post', route: '/api/me/verify', status: 200, when: 'a player verifies', call: async ({ createPlayer }) => (await createPlayer()).session.verify() },
  { method: 'post', route: '/api/me/verify', status: 401, when: 'there is no token', call: ({ request }) => request.post('/api/me/verify') },

  { method: 'get', route: '/api/me/transactions', status: 200, when: 'the history has every kind of row', call: async ({ createPlayer }) => {
    const p = await createPlayer({ verified: true, welcomeBonus: true });
    await p.session.fund('20.00');
    await p.session.round('10.00', 'win');
    await p.session.cashOut('20.00', { forfeitBonus: true });
    return p.session.transactions();
  } },
  { method: 'get', route: '/api/me/transactions', status: 401, when: 'there is no token', call: ({ request }) => request.get('/api/me/transactions') },

  { method: 'post', route: '/api/me/deposits', status: 201, when: 'the first deposit earns a bonus', call: async ({ createPlayer }) => (await createPlayer({ welcomeBonus: true })).session.deposit('20.00') },
  { method: 'post', route: '/api/me/deposits', status: 400, when: 'the amount has three decimals', call: async ({ createPlayer }) => (await createPlayer()).session.deposit('10.001') },
  { method: 'post', route: '/api/me/deposits', status: 401, when: 'there is no token', call: ({ request }) => request.post('/api/me/deposits', { data: { amount: '20.00' } }) },
  { method: 'post', route: '/api/me/deposits', status: 422, when: 'the amount is too small', call: async ({ createPlayer }) => (await createPlayer()).session.deposit('9.99') },

  { method: 'post', route: '/api/me/withdrawals', status: 201, when: 'a bonus is forfeited', call: async ({ createPlayer }) => {
    const p = await createPlayer({ verified: true, welcomeBonus: true });
    await p.session.fund('30.00');
    return p.session.withdraw('20.00', { forfeitBonus: true });
  } },
  { method: 'post', route: '/api/me/withdrawals', status: 400, when: 'the amount is not a number', call: async ({ createPlayer }) => (await createPlayer({ verified: true })).session.withdraw('lots') },
  { method: 'post', route: '/api/me/withdrawals', status: 401, when: 'there is no token', call: ({ request }) => request.post('/api/me/withdrawals', { data: { amount: '20.00' } }) },
  { method: 'post', route: '/api/me/withdrawals', status: 403, when: 'the player is not verified', call: async ({ createPlayer }) => (await createPlayer()).session.withdraw('20.00') },
  { method: 'post', route: '/api/me/withdrawals', status: 409, when: 'the bonus forfeit is not confirmed', call: async ({ createPlayer }) => {
    const p = await createPlayer({ verified: true, welcomeBonus: true });
    await p.session.fund('30.00');
    return p.session.withdraw('20.00');
  } },
  { method: 'post', route: '/api/me/withdrawals', status: 422, when: 'it is more than the cash', call: async ({ createPlayer }) => {
    const p = await createPlayer({ verified: true });
    await p.session.fund('30.00');
    return p.session.withdraw('30.01');
  } },

  { method: 'get', route: '/api/me/rounds', status: 200, when: 'rounds were played', call: async ({ createPlayer }) => {
    const p = await createPlayer({ welcomeBonus: true });
    await p.session.fund('20.00');
    await p.session.round('5.00', 'win');
    await p.session.round('5.00', 'lose');
    return p.session.rounds();
  } },
  { method: 'get', route: '/api/me/rounds', status: 401, when: 'there is no token', call: ({ request }) => request.get('/api/me/rounds') },
  { method: 'post', route: '/api/me/rounds', status: 201, when: 'the round converts the bonus', call: async ({ createPlayer }) => {
    const p = await createPlayer({ welcomeBonus: true });
    await p.session.fund('10.00'); // wagering 100.00
    for (let i = 0; i < 9; i++) await p.session.round('10.00', 'win');
    return p.session.play('10.00', 'win');
  } },
  { method: 'post', route: '/api/me/rounds', status: 400, when: 'the stake is missing', call: async ({ createPlayer }) => (await createPlayer()).session.play(undefined, 'win') },
  { method: 'post', route: '/api/me/rounds', status: 401, when: 'there is no token', call: ({ request }) => request.post('/api/me/rounds', { data: { stake: '5.00' } }) },
  { method: 'post', route: '/api/me/rounds', status: 422, when: 'the balance is too low', call: async ({ createPlayer }) => (await createPlayer()).session.play('5.00', 'win') },
];

test.describe('Every response matches the OpenAPI contract', { tag: '@API-02' }, () => {
  for (const c of cases) {
    test(`${c.method.toUpperCase()} ${c.route} → ${c.status} when ${c.when}`, async ({ request, api, createPlayer }) => {
      const response = await c.call({ request, api, createPlayer });

      expect(response.status(), await response.text()).toBe(c.status);
      await expectMatchesContract(response, c.method, c.route);
    });
  }
});
