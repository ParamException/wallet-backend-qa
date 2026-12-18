import { test as base, expect, type APIResponse } from '@playwright/test';
import { WalletApi, type NewPlayer, type PlayerSession } from './api';
import { buildPlayer } from './players';

export type TestPlayer = NewPlayer & { id: string; token: string; session: PlayerSession };
export type PlayerOptions = Partial<NewPlayer> & { verified?: boolean };

type Fixtures = {
  api: WalletApi;
  /** Registers and logs in a fresh player through the API, so each test starts from a known state. */
  createPlayer: (options?: PlayerOptions) => Promise<TestPlayer>;
};

export const test = base.extend<Fixtures>({
  api: async ({ request }, use) => {
    await use(new WalletApi(request));
  },

  createPlayer: async ({ api }, use) => {
    await use(async ({ verified = false, ...overrides } = {}) => {
      const details = buildPlayer(overrides);
      const registered = await api.register(details);
      expect(registered.status(), await registered.text()).toBe(201);
      const { id } = await registered.json();
      const token = await api.loginToken(details.email, details.password);
      const session = api.as(token);
      if (verified) expect((await session.verify()).status()).toBe(200);
      return { ...details, id, token, session };
    });
  },
});

export { expect };

/** Checks a refused request: HTTP status plus the machine-readable error code. */
export async function expectError(response: APIResponse, status: number, code: string): Promise<void> {
  expect(response.status(), await response.text()).toBe(status);
  expect((await response.json()).error.code).toBe(code);
}
