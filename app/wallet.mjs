// Player wallet business rules, stored in SQL. Requirement IDs (DEP-01, BON-03, ...) refer to
// docs/requirements.md. Amounts are written dollars_cents for readability: 10_00 is $10.00.
import { randomBytes, randomInt, randomUUID, scryptSync, timingSafeEqual } from 'node:crypto';
import { inTransaction } from './database.mjs';

export const RULES = Object.freeze({
  minAgeYears: 19,
  minDepositCents: 10_00,
  maxDepositCents: 5_000_00,
  minWithdrawalCents: 20_00,
  minStakeCents: 1_00,
  maxStakeCents: 100_00,
  winMultiplier: 2,
  welcomeBonusCapCents: 100_00,
  wageringMultiplier: 10,
});

export class WalletError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const fail = (status, code, message) => {
  throw new WalletError(status, code, message);
};

// ---------------------------------------------------------------- money

const AMOUNT_PATTERN = /^\d+(\.\d{1,2})?$/;

export function toCents(value, label = 'Amount') {
  const text = typeof value === 'number' ? String(value) : value;
  if (typeof text !== 'string' || !AMOUNT_PATTERN.test(text)) {
    fail(400, 'INVALID_AMOUNT', `${label} must be a number with at most 2 decimal places`);
  }
  const [whole, fraction = ''] = text.split('.');
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  if (!Number.isSafeInteger(cents)) fail(400, 'INVALID_AMOUNT', `${label} is too large`);
  return cents;
}

export const formatCents = (cents) => (cents / 100).toFixed(2);

const iso = (ms) => new Date(ms).toISOString();

// ---------------------------------------------------------------- registration helpers

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function checkEmail(email) {
  if (typeof email !== 'string' || !EMAIL_PATTERN.test(email)) fail(400, 'INVALID_EMAIL', 'Enter a valid email address');
}

function checkPassword(password) {
  const strong =
    typeof password === 'string' &&
    password.length >= 8 &&
    password.length <= 128 &&
    /[A-Za-z]/.test(password) &&
    /\d/.test(password);
  if (!strong) fail(400, 'WEAK_PASSWORD', 'Password must be 8 to 128 characters and include a letter and a number');
}

function parseDateOfBirth(value, now) {
  const invalid = () => fail(400, 'INVALID_DATE_OF_BIRTH', 'Enter a real date of birth (YYYY-MM-DD)');
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) invalid();
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) invalid();
  if (date.getTime() > now) invalid();
  return { year, month, day };
}

function ageOn({ year, month, day }, now) {
  const today = new Date(now);
  const [thisMonth, thisDay] = [today.getUTCMonth() + 1, today.getUTCDate()];
  const hadBirthday = thisMonth > month || (thisMonth === month && thisDay >= day);
  return today.getUTCFullYear() - year - (hadBirthday ? 0 : 1);
}

const hashPassword = (password, salt) => scryptSync(password, salt, 32);
const DUMMY_SALT = randomBytes(16);
const DUMMY_HASH = hashPassword('not-a-real-password-1', DUMMY_SALT);

// ---------------------------------------------------------------- service

export class WalletService {
  #db;
  #sql;

  constructor(db) {
    this.#db = db;
    const sql = (text) => db.prepare(text);
    this.#sql = {
      playerById: sql('SELECT * FROM players WHERE id = ?'),
      playerByEmail: sql('SELECT * FROM players WHERE lower(email) = lower(?)'),
      insertPlayer: sql(`
        INSERT INTO players (id, email, password_hash, password_salt, date_of_birth, welcome_bonus_opt_in, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)`),
      verify: sql('UPDATE players SET verified = 1 WHERE id = ?'),
      moveMoney: sql(`
        UPDATE players SET cash_cents = cash_cents + ?, bonus_cents = bonus_cents + ?
        WHERE id = ? RETURNING cash_cents, bonus_cents`),

      insertSession: sql('INSERT INTO sessions (token, player_id, created_at) VALUES (?, ?, ?)'),
      deleteSession: sql('DELETE FROM sessions WHERE token = ?'),
      sessionPlayer: sql('SELECT player_id FROM sessions WHERE token = ?'),

      insertTransaction: sql(`
        INSERT INTO transactions (id, player_id, type, cash_delta_cents, bonus_delta_cents,
                                  cash_after_cents, bonus_after_cents, round_id, bonus_id, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`),
      lastSeq: sql('SELECT COALESCE(MAX(seq), 0) AS seq FROM transactions'),
      transactionsSince: sql('SELECT * FROM transactions WHERE player_id = ? AND seq > ? ORDER BY seq'),
      transactions: sql('SELECT * FROM transactions WHERE player_id = ? ORDER BY seq DESC'),
      depositCount: sql("SELECT COUNT(*) AS n FROM transactions WHERE player_id = ? AND type = 'DEPOSIT'"),

      activeBonus: sql("SELECT * FROM bonuses WHERE player_id = ? AND status = 'active'"),
      insertBonus: sql(`
        INSERT INTO bonuses (id, player_id, amount_cents, wagering_required_cents, status, created_at)
        VALUES (?, ?, ?, ?, 'active', ?)`),
      addWagering: sql(`
        UPDATE bonuses SET wagered_cents = wagered_cents + ?
        WHERE id = ? RETURNING wagered_cents, wagering_required_cents`),
      closeBonus: sql('UPDATE bonuses SET status = ?, closed_at = ? WHERE id = ?'),

      insertRound: sql(`
        INSERT INTO game_rounds (id, player_id, bonus_id, stake_cents, outcome, payout_cents, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)`),
      rounds: sql('SELECT * FROM game_rounds WHERE player_id = ? ORDER BY rowid DESC'),
    };
  }

  // ------------------------------------------------ accounts

  register(body, now) {
    const { email, password, dateOfBirth, welcomeBonus = false } = body;
    checkEmail(email);
    checkPassword(password);
    const dob = parseDateOfBirth(dateOfBirth, now);
    if (typeof welcomeBonus !== 'boolean') fail(400, 'INVALID_WELCOME_BONUS', 'welcomeBonus must be true or false');
    if (ageOn(dob, now) < RULES.minAgeYears) fail(422, 'UNDERAGE', `You must be at least ${RULES.minAgeYears} to register`);
    if (this.#sql.playerByEmail.get(email)) fail(409, 'EMAIL_TAKEN', 'An account with this email already exists');

    const id = randomUUID();
    const salt = randomBytes(16);
    this.#sql.insertPlayer.run(id, email, hashPassword(password, salt), salt, dateOfBirth, welcomeBonus ? 1 : 0, iso(now));
    return this.profile(id);
  }

  login(body, now) {
    const { email, password } = body;
    const player = typeof email === 'string' ? this.#sql.playerByEmail.get(email) : undefined;
    const attempt = typeof password === 'string' ? password : '';
    // Hash even when the email is unknown, so response time doesn't reveal which emails exist (AUTH-02).
    const matches = player
      ? timingSafeEqual(hashPassword(attempt, player.password_salt), player.password_hash)
      : timingSafeEqual(hashPassword(attempt, DUMMY_SALT), DUMMY_HASH) && false;
    if (!player || !matches) fail(401, 'INVALID_CREDENTIALS', 'Incorrect email or password');
    const token = randomBytes(24).toString('hex');
    this.#sql.insertSession.run(token, player.id, iso(now));
    return { token };
  }

  logout(token) {
    this.#sql.deleteSession.run(token);
  }

  /** The id of the player a session token belongs to. */
  playerForToken(token) {
    const session = token ? this.#sql.sessionPlayer.get(token) : undefined;
    if (!session) fail(401, 'UNAUTHENTICATED', 'Log in to continue');
    return session.player_id;
  }

  verify(playerId) {
    // Stands in for a real identity (KYC) check, which this demo does not perform.
    this.#sql.verify.run(playerId);
    return this.profile(playerId);
  }

  // ------------------------------------------------ money movement

  deposit(playerId, amount, now) {
    const cents = toCents(amount, 'Deposit amount');
    if (cents < RULES.minDepositCents || cents > RULES.maxDepositCents) {
      fail(422, 'AMOUNT_OUT_OF_RANGE', `Deposits must be between ${formatCents(RULES.minDepositCents)} and ${formatCents(RULES.maxDepositCents)}`);
    }
    return inTransaction(this.#db, () => {
      const start = this.#sql.lastSeq.get().seq;
      const player = this.#player(playerId);
      const isFirst = this.#sql.depositCount.get(playerId).n === 0;
      this.#record(playerId, 'DEPOSIT', cents, 0, now);

      if (isFirst && player.welcome_bonus_opt_in) {
        const bonusCents = Math.min(cents, RULES.welcomeBonusCapCents);
        const bonusId = randomUUID();
        this.#sql.insertBonus.run(bonusId, playerId, bonusCents, bonusCents * RULES.wageringMultiplier, iso(now));
        this.#record(playerId, 'BONUS_CREDIT', 0, bonusCents, now, { bonusId });
      }
      return this.#moneyResult(playerId, start);
    });
  }

  withdraw(playerId, body, now) {
    return inTransaction(this.#db, () => {
      const player = this.#player(playerId);
      if (!player.verified) fail(403, 'VERIFICATION_REQUIRED', 'Verify your identity before withdrawing');
      const cents = toCents(body.amount, 'Withdrawal amount');
      if (cents < RULES.minWithdrawalCents) {
        fail(422, 'AMOUNT_OUT_OF_RANGE', `The minimum withdrawal is ${formatCents(RULES.minWithdrawalCents)}`);
      }
      if (cents > player.cash_cents) {
        fail(422, 'INSUFFICIENT_FUNDS', `You can withdraw up to ${formatCents(player.cash_cents)}. Bonus funds can't be withdrawn.`);
      }
      const bonus = this.#sql.activeBonus.get(playerId);
      if (bonus && body.forfeitBonus !== true) {
        fail(409, 'BONUS_FORFEIT_REQUIRED', `Withdrawing now forfeits your active bonus of ${formatCents(player.bonus_cents)}. Confirm to continue.`);
      }

      const start = this.#sql.lastSeq.get().seq;
      if (bonus) {
        this.#sql.closeBonus.run('forfeited', iso(now), bonus.id);
        this.#record(playerId, 'BONUS_FORFEIT', 0, -player.bonus_cents, now, { bonusId: bonus.id });
      }
      this.#record(playerId, 'WITHDRAWAL', -cents, 0, now);
      return this.#moneyResult(playerId, start);
    });
  }

  playRound(playerId, stake, now, outcome = randomInt(100) < 48 ? 'win' : 'lose') {
    const cents = toCents(stake, 'Stake');
    if (cents < RULES.minStakeCents || cents > RULES.maxStakeCents) {
      fail(422, 'AMOUNT_OUT_OF_RANGE', `Stakes must be between ${formatCents(RULES.minStakeCents)} and ${formatCents(RULES.maxStakeCents)}`);
    }
    return inTransaction(this.#db, () => {
      const player = this.#player(playerId);
      if (cents > player.cash_cents + player.bonus_cents) fail(422, 'INSUFFICIENT_FUNDS', 'Your balance is too low for this stake');

      const start = this.#sql.lastSeq.get().seq;
      const bonus = this.#sql.activeBonus.get(playerId);
      const roundId = randomUUID();
      const payout = outcome === 'win' ? cents * RULES.winMultiplier : 0;
      this.#sql.insertRound.run(roundId, playerId, bonus?.id ?? null, cents, outcome, payout, iso(now));

      // Cash is spent before bonus funds (BON-02).
      const fromCash = Math.min(cents, player.cash_cents);
      this.#record(playerId, 'BET', -fromCash, -(cents - fromCash), now, { roundId });
      if (payout > 0) this.#record(playerId, 'WIN', payout, 0, now, { roundId });

      if (bonus) {
        const progress = this.#sql.addWagering.get(cents, bonus.id);
        const bonusLeft = this.#player(playerId).bonus_cents;
        if (progress.wagered_cents >= progress.wagering_required_cents) {
          this.#sql.closeBonus.run('converted', iso(now), bonus.id);
          this.#record(playerId, 'BONUS_CONVERT', bonusLeft, -bonusLeft, now, { bonusId: bonus.id });
        } else if (bonusLeft === 0) {
          this.#sql.closeBonus.run('depleted', iso(now), bonus.id); // BON-04
        }
      }
      return { roundId, outcome, payout: formatCents(payout), ...this.#moneyResult(playerId, start) };
    });
  }

  // ------------------------------------------------ views

  profile(playerId) {
    const player = this.#player(playerId);
    return {
      id: player.id,
      email: player.email,
      dateOfBirth: player.date_of_birth,
      verified: player.verified === 1,
      createdAt: player.created_at,
      balance: balanceView(player),
      bonus: this.#bonusView(playerId),
    };
  }

  transactions(playerId) {
    return this.#sql.transactions.all(playerId).map(transactionView);
  }

  rounds(playerId) {
    return this.#sql.rounds.all(playerId).map(roundView);
  }

  // ------------------------------------------------ internals

  #player(playerId) {
    return this.#sql.playerById.get(playerId);
  }

  // The only place balances change, so every change lands in the ledger (TXN-01).
  #record(playerId, type, cashDelta, bonusDelta, now, { roundId = null, bonusId = null } = {}) {
    cashDelta ||= 0; // -0 (e.g. a bet paid entirely from bonus funds) is stored as 0
    bonusDelta ||= 0;
    const after = this.#sql.moveMoney.get(cashDelta, bonusDelta, playerId);
    this.#sql.insertTransaction.run(
      randomUUID(), playerId, type, cashDelta, bonusDelta,
      after.cash_cents, after.bonus_cents, roundId, bonusId, iso(now),
    );
  }

  #moneyResult(playerId, start) {
    return {
      transactions: this.#sql.transactionsSince.all(playerId, start).map(transactionView),
      balance: balanceView(this.#player(playerId)),
      bonus: this.#bonusView(playerId),
    };
  }

  #bonusView(playerId) {
    const bonus = this.#sql.activeBonus.get(playerId);
    if (!bonus) return null;
    return {
      id: bonus.id,
      amount: formatCents(bonus.amount_cents),
      wageringRequired: formatCents(bonus.wagering_required_cents),
      wagered: formatCents(bonus.wagered_cents),
      wageringRemaining: formatCents(bonus.wagering_required_cents - bonus.wagered_cents),
    };
  }
}

function balanceView(player) {
  return {
    cash: formatCents(player.cash_cents),
    bonus: formatCents(player.bonus_cents),
    total: formatCents(player.cash_cents + player.bonus_cents),
  };
}

function transactionView(t) {
  return {
    id: t.id,
    type: t.type,
    cash: formatCents(t.cash_delta_cents),
    bonus: formatCents(t.bonus_delta_cents),
    cashBalance: formatCents(t.cash_after_cents),
    bonusBalance: formatCents(t.bonus_after_cents),
    roundId: t.round_id,
    bonusId: t.bonus_id,
    createdAt: t.created_at,
  };
}

function roundView(r) {
  return {
    id: r.id,
    stake: formatCents(r.stake_cents),
    outcome: r.outcome,
    payout: formatCents(r.payout_cents),
    bonusId: r.bonus_id,
    createdAt: r.created_at,
  };
}
