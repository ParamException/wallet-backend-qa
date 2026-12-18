import { expect, type APIRequestContext, type APIResponse } from '@playwright/test';

export type Money = string;
export type Balance = { cash: Money; bonus: Money; total: Money };
export type ActiveBonus = { id: string; amount: Money; wageringRequired: Money; wagered: Money; wageringRemaining: Money };

export type Profile = {
  id: string;
  email: string;
  dateOfBirth: string;
  verified: boolean;
  createdAt: string;
  balance: Balance;
  bonus: ActiveBonus | null;
};

export type Transaction = {
  id: string;
  type: string;
  cash: Money;
  bonus: Money;
  cashBalance: Money;
  bonusBalance: Money;
  roundId: string | null;
  bonusId: string | null;
  createdAt: string;
};

export type Round = { id: string; stake: Money; outcome: 'win' | 'lose'; payout: Money; bonusId: string | null; createdAt: string };
export type MoneyResult = { transactions: Transaction[]; balance: Balance; bonus: ActiveBonus | null };
export type RoundResult = MoneyResult & { roundId: string; outcome: 'win' | 'lose'; payout: Money };

export type NewPlayer = { email: string; password: string; dateOfBirth: string; welcomeBonus: boolean };

/** Calls that don't need a logged-in player. */
export class WalletApi {
  constructor(private readonly request: APIRequestContext) {}

  register(player: Partial<NewPlayer>): Promise<APIResponse> {
    return this.request.post('/api/players', { data: player });
  }

  login(email: string, password: string): Promise<APIResponse> {
    return this.request.post('/api/sessions', { data: { email, password } });
  }

  async loginToken(email: string, password: string): Promise<string> {
    const response = await this.login(email, password);
    expect(response.status(), await response.text()).toBe(201);
    return (await response.json()).token;
  }

  as(token: string): PlayerSession {
    return new PlayerSession(this.request, token);
  }
}

/** Calls made as one logged-in player. */
export class PlayerSession {
  constructor(
    private readonly request: APIRequestContext,
    readonly token: string,
  ) {}

  private get auth() {
    return { authorization: `Bearer ${this.token}` };
  }

  me() {
    return this.request.get('/api/me', { headers: this.auth });
  }

  verify() {
    return this.request.post('/api/me/verify', { headers: this.auth });
  }

  transactions() {
    return this.request.get('/api/me/transactions', { headers: this.auth });
  }

  rounds() {
    return this.request.get('/api/me/rounds', { headers: this.auth });
  }

  deposit(amount: unknown) {
    return this.request.post('/api/me/deposits', { data: { amount }, headers: this.auth });
  }

  withdraw(amount: unknown, { forfeitBonus }: { forfeitBonus?: boolean } = {}) {
    return this.request.post('/api/me/withdrawals', { data: { amount, forfeitBonus }, headers: this.auth });
  }

  play(stake: unknown, outcome: 'win' | 'lose') {
    return this.request.post('/api/me/rounds', { data: { stake }, headers: { ...this.auth, 'x-test-outcome': outcome } });
  }

  logout() {
    return this.request.delete('/api/sessions', { headers: this.auth });
  }

  // ------------------------------------------------ shortcuts that fail the test straight away if refused

  async profile(): Promise<Profile> {
    return ok(await this.me(), 200);
  }

  async history(): Promise<Transaction[]> {
    return ok(await this.transactions(), 200);
  }

  async roundHistory(): Promise<Round[]> {
    return ok(await this.rounds(), 200);
  }

  async fund(amount: string): Promise<MoneyResult> {
    return ok(await this.deposit(amount), 201);
  }

  async cashOut(amount: string, options?: { forfeitBonus?: boolean }): Promise<MoneyResult> {
    return ok(await this.withdraw(amount, options), 201);
  }

  async round(stake: string, outcome: 'win' | 'lose'): Promise<RoundResult> {
    return ok(await this.play(stake, outcome), 201);
  }
}

async function ok<T>(response: APIResponse, status: number): Promise<T> {
  expect(response.status(), await response.text()).toBe(status);
  return response.json();
}
