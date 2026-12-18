# Test plan

## Objective

Prove that the wallet's money data is right: what the API reports matches what the database
stores, the stored data reconciles with itself, and every response keeps to the API contract.

## Scope

**In scope:** the wallet API and its database. Registration, login, deposits, withdrawals, game
rounds, the welcome bonus, the ledger, the reconciliation checks themselves, the database
constraints, and the OpenAPI contract.

**Out of scope:**

- The player-facing web page and browser testing (covered by
  [player-wallet-qa](https://github.com/ParamException/player-wallet-qa))
- Deposit limits and breaks (also covered there)
- Performance and load, beyond the concurrency tests below
- Real payment providers and identity checks, which the demo stands in for

## Risks and priorities

| Risk | Impact | How it is covered |
|------|--------|-------------------|
| A balance drifts from the transactions behind it | Money created or lost; the books don't balance | DATA-01 and DATA-02 after every money test, and over the whole database at the end |
| Two requests spend the same money (race condition) | Double withdrawals, duplicate bonuses | Concurrency tests: two withdrawals at once, 25 rounds at once, 10 first deposits at once |
| A game round pays the wrong amount, or pays without a round | Financial loss; disputed outcomes | DATA-04, plus round tests that check the round row and its ledger rows |
| A bonus's status doesn't match its money | Bonus paid out wrongly; player complaints | DATA-05 and DATA-06; bonus lifecycle tests for converted, forfeited and depleted |
| Bad data arrives by another route (migration, support tool, bug) | Rules broken silently | DATA-07 over the stored history; database constraints tested directly |
| The API shows something other than what's stored | Players see wrong balances | API-01 compared field by field after every money test |
| The API changes shape without notice | Broken clients and integrations | API-02: every documented status of every endpoint checked against the OpenAPI schema |
| A reconciliation check that never fires | False comfort | Every check is proven against data damaged on purpose |

## Approach

**Three layers in every money test.** Each test acts through the API, then checks:

1. the API response (status, body),
2. the exact database rows written, in whole cents, and
3. `expectConsistent`: the API matches the database field by field (API-01), and all seven
   reconciliation checks are clean for that player (DATA-01 to DATA-07).

**Refusals change nothing.** Every refused request is followed by a row count of the player's
transactions, bonuses and rounds, which must be unchanged.

**Testing the checks.** For each check, a test damages the data in one specific way inside a
database transaction that is always rolled back, runs the check, and expects exactly the damaged
row. The damage is never visible to any other test.

**Database constraints.** Bad rows are written straight into the tables, which must refuse them.

**Contract.** Each documented status of each endpoint is produced once, and the body is validated
against the OpenAPI 3.1 schema (Ajv). Response schemas use `additionalProperties: false`, so an
added or renamed field breaks the contract test.

**Postman.** A collection walks a player's journey, then the rules that must say no, with tests on
every request, including a reconciliation of the transaction history inside Postman. Newman runs it
headless, and the reconciliation checks then run on the data it wrote.

**Data gate.** A last Playwright project depends on all the others, so it runs after them. It runs
every check over the whole database; one exception anywhere fails the run.

**Test data.** Each test registers its own player with a unique email, so tests run in parallel
and never depend on each other. In test mode, the `x-test-outcome` header decides game results.

## Techniques

- Boundary values on amounts (9.99 / 10.00 / 5,000.00 / 5,000.01, 0.99 / 1.00 / 100.00 / 100.01)
- Equivalence partitioning for malformed input
- State transitions for bonuses: active → converted, forfeited or depleted
- Negative testing: every refusal checks that nothing was written
- Concurrency testing: simultaneous requests against one account
- Fault injection: damaged data proves each reconciliation check works

## Environments

| What | Where |
|------|-------|
| API | Node.js 24, Express, started by Playwright in test mode with a fresh database |
| Database | SQLite (built into Node.js), in WAL mode so tests can read while the app writes |
| CI | GitHub Actions on Ubuntu, on every push to `main` and every pull request |

## Entry and exit criteria

**Entry:** the API starts, `/api/health` answers, and the schema is created.

**Exit:** every Playwright test passes, every Postman assertion passes, and the reconciliation
report shows zero exceptions.

## Traceability

| Rule | Where it is tested |
|------|--------------------|
| REG-01 to REG-04, AUTH-01, AUTH-02 | `money/accounts.spec.ts`, `contract/`, `data-checks/schema-constraints.spec.ts` |
| DEP-01, DEP-02, DEP-04 | `money/deposits.spec.ts`, `money/concurrency.spec.ts` |
| WDR-01 to WDR-03 | `money/withdrawals.spec.ts`, `money/concurrency.spec.ts` |
| GAME-01 to GAME-03 | `money/rounds.spec.ts` |
| BON-01 to BON-04 | `money/rounds.spec.ts`, `money/withdrawals.spec.ts` |
| TXN-01 | `money/deposits.spec.ts`, `data-checks/schema-constraints.spec.ts` |
| DATA-01 to DATA-07 | `data-checks/checks-catch-bad-data.spec.ts`, `data-gate/`, and every money test |
| API-01 | Every money test, through `expectConsistent` in `support/consistency.ts` |
| API-02 | `contract/contract.spec.ts` |
