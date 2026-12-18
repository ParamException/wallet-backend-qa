-- Player wallet database. Money is stored in whole cents (INTEGER), never as decimals.
--
-- Some rules are enforced by the database itself (the CHECK, UNIQUE and FOREIGN KEY constraints
-- below). The rules that span several rows or tables, such as "a balance equals the sum of its
-- ledger", cannot be constraints; the reconciliation queries in sql/checks/ watch those instead.

CREATE TABLE IF NOT EXISTS players (
  id                   TEXT    PRIMARY KEY,
  email                TEXT    NOT NULL,
  password_hash        BLOB    NOT NULL,
  password_salt        BLOB    NOT NULL,
  date_of_birth        TEXT    NOT NULL,
  verified             INTEGER NOT NULL DEFAULT 0 CHECK (verified IN (0, 1)),
  welcome_bonus_opt_in INTEGER NOT NULL CHECK (welcome_bonus_opt_in IN (0, 1)),
  cash_cents           INTEGER NOT NULL DEFAULT 0 CHECK (cash_cents >= 0),
  bonus_cents          INTEGER NOT NULL DEFAULT 0 CHECK (bonus_cents >= 0),
  created_at           TEXT    NOT NULL
);

-- One account per email, whatever the letter case.
CREATE UNIQUE INDEX IF NOT EXISTS players_email_unique ON players (lower(email));

CREATE TABLE IF NOT EXISTS sessions (
  token      TEXT PRIMARY KEY,
  player_id  TEXT NOT NULL REFERENCES players (id),
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS bonuses (
  id                      TEXT    PRIMARY KEY,
  player_id               TEXT    NOT NULL REFERENCES players (id),
  amount_cents            INTEGER NOT NULL CHECK (amount_cents > 0),
  wagering_required_cents INTEGER NOT NULL,
  wagered_cents           INTEGER NOT NULL DEFAULT 0,
  status                  TEXT    NOT NULL CHECK (status IN ('active', 'converted', 'forfeited', 'depleted')),
  created_at              TEXT    NOT NULL,
  closed_at               TEXT
);

-- At most one active bonus per player.
CREATE UNIQUE INDEX IF NOT EXISTS bonuses_one_active ON bonuses (player_id) WHERE status = 'active';

CREATE TABLE IF NOT EXISTS game_rounds (
  id           TEXT    PRIMARY KEY,
  player_id    TEXT    NOT NULL REFERENCES players (id),
  bonus_id     TEXT    REFERENCES bonuses (id), -- the bonus that was active during the round, if any
  stake_cents  INTEGER NOT NULL,
  outcome      TEXT    NOT NULL CHECK (outcome IN ('win', 'lose')),
  payout_cents INTEGER NOT NULL,
  created_at   TEXT    NOT NULL
);

CREATE TABLE IF NOT EXISTS transactions (
  seq               INTEGER PRIMARY KEY AUTOINCREMENT, -- the order things happened in
  id                TEXT    NOT NULL UNIQUE,
  player_id         TEXT    NOT NULL REFERENCES players (id),
  type              TEXT    NOT NULL CHECK (type IN ('DEPOSIT', 'WITHDRAWAL', 'BET', 'WIN', 'BONUS_CREDIT', 'BONUS_CONVERT', 'BONUS_FORFEIT')),
  cash_delta_cents  INTEGER NOT NULL,
  bonus_delta_cents INTEGER NOT NULL,
  cash_after_cents  INTEGER NOT NULL,
  bonus_after_cents INTEGER NOT NULL,
  round_id          TEXT    REFERENCES game_rounds (id),
  bonus_id          TEXT    REFERENCES bonuses (id),
  created_at        TEXT    NOT NULL
);

CREATE INDEX IF NOT EXISTS transactions_by_player ON transactions (player_id, seq);
CREATE INDEX IF NOT EXISTS transactions_by_round ON transactions (round_id);
CREATE INDEX IF NOT EXISTS transactions_by_bonus ON transactions (bonus_id);
CREATE INDEX IF NOT EXISTS rounds_by_bonus ON game_rounds (bonus_id);
