# Wallet Backend QA

[![Tests](https://github.com/ParamException/wallet-backend-qa/actions/workflows/tests.yml/badge.svg)](https://github.com/ParamException/wallet-backend-qa/actions/workflows/tests.yml)

Backend testing for an online-casino player wallet whose money lives in a SQL database. The tests
prove that **what the API says, what the database stores, and what the ledger adds up to all
agree**, using SQL reconciliation checks, API-versus-database comparisons, OpenAPI contract tests
and a Postman collection.

It is the companion to [player-wallet-qa](https://github.com/ParamException/player-wallet-qa), which
tests the same wallet's rules and screens through the browser. This project goes underneath.

In regulated iGaming, a lot of testing happens below the screen: confirming the backend matches
what players see, and reconciling balances, transaction history and game outcomes with SQL. This
project shows how I approach that work, on a demo wallet of my own. I built it with Claude Code as
my coding assistant.

## What's covered

| Layer | What it proves | Tests |
|-------|----------------|-------|
| Money tests | Each action writes exactly the right rows, the API matches the database, and every reconciliation check is clean | 34 |
| Reconciliation checks | Each SQL check catches the bad data it is meant to (proven by damaging data on purpose) | 12 |
| Database constraints | The database itself refuses bad rows | 6 |
| Contract | Every documented status of every endpoint matches the OpenAPI schema | 33 |
| Data gate | After all the other tests, the **whole** database reconciles | 8 |
| Postman collection | A player's journey and the rules that say no, run with Newman | 24 requests, 105 assertions |

### The seven reconciliation checks

Each check is a SQL query in [`sql/checks/`](sql/checks) that returns one row per exception, so
a healthy database returns nothing.

| Check | Rule |
|-------|------|
| DATA-01 | A player's stored balances equal the sum of their ledger |
| DATA-02 | Each ledger row's balance-after equals the running total up to that row (window function) |
| DATA-03 | No ledger row leaves a negative balance |
| DATA-04 | Every game round matches its BET and WIN rows; no BET or WIN without a round |
| DATA-05 | Every bonus has one credit row, and a closing row that matches how it ended |
| DATA-06 | A bonus's wagered amount equals the stakes of its rounds |
| DATA-07 | Every stored deposit, withdrawal and stake obeys the business rules |

Full rules: [docs/requirements.md](docs/requirements.md). Approach and risks: [docs/test-plan.md](docs/test-plan.md).

## Running it

You need Node.js 22.13 or later; the database is SQLite, built into Node, so there is nothing else
to install.

```bash
npm ci
npm test                 # Playwright: money, data checks, contract, then the data gate
npm run test:postman     # the Postman collection through Newman, then reconciliation
```

To explore by hand:

```bash
npm start                # the API at http://localhost:3000, with Swagger UI at http://localhost:3000/docs
npm run reconcile        # the reconciliation report for that database
```

To use the collection in the Postman app, import `postman/player-wallet.postman_collection.json`
and `postman/local.postman_environment.json`, then start the API with `npm run start:test`, so the
`x-test-outcome` header can decide game results.

The reconciliation report looks like this:

```
Reconciliation report for .data/wallet-test.db
Checked 210 players, 792 transactions, 237 rounds, 105 bonuses.

✓ DATA-01  A player's stored balances equal the sum of their ledger.  (0 exceptions)
✓ DATA-02  Each ledger row's balance-after equals the running total of the player's ledger up to that row.  (0 exceptions)
...
Everything reconciles.
```

On CI it is published as a table on the run's summary page.

## How it's built

```
app/
  schema.sql             tables and constraints (money in whole cents)
  wallet.mjs             business rules, each change in one database transaction
  server.mjs             REST API (Express) + Swagger UI
openapi/wallet-api.yaml  the API contract (OpenAPI 3.1)
sql/checks/              the seven reconciliation queries
scripts/
  reconcile.mjs          reconciliation report (text or Markdown); exits 1 on any exception
  run-postman.mjs        runs the Postman collection with Newman, then reconciles
postman/                 Postman collection and environment
tests/
  money/                 API actions, checked against the database rows
  data-checks/           the checks catch damaged data; the database refuses bad rows
  contract/              every response against the OpenAPI schema
  data-gate/             runs last: the whole database must reconcile
  support/               API client, database helpers, contract validator, fixtures
docs/                    requirements and test plan
```

Choices worth pointing out:

- **Three layers in every money test.** API response, exact database rows, then
  `expectConsistent`: the API matches the database field by field, and all seven checks are clean.
- **Checks return exceptions, not true/false.** Each query lists the rows that are wrong and why,
  so a failure says exactly where to look.
- **The checks are tested too.** Each one is shown a specific kind of damage inside a database
  transaction that is always rolled back, so nothing it changes is ever seen by another test.
- **Race conditions are tested.** Two withdrawals at once can't spend the same money, and ten
  first deposits at once create exactly one welcome bonus.
- **The contract is strict.** Response schemas forbid unknown fields, so any change to the API's
  shape shows up as a failing contract test.
- **A final data gate.** A Playwright project that depends on all the others runs last and
  reconciles the entire database, not one player at a time.
- **Planted bugs were caught.** Five deliberate bugs in the wallet code were each caught by the
  suite, from a bonus converting one bet late to a forfeit row losing its link to the bonus.
- **SQLite on purpose.** It is built into Node, so the project runs anywhere with no database
  server. The checks are standard SQL (CTEs, window functions, `UNION ALL`) and would carry over
  to PostgreSQL with little change.
