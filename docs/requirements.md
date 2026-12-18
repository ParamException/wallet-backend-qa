# Requirements

The rules the wallet implements and the tests check. Each rule has an ID, and the tests carry the
same ID as a tag, so `npx playwright test --grep @DATA-04` runs every test for one rule.

The business rules keep the IDs they have in the companion project,
[player-wallet-qa](https://github.com/ParamException/player-wallet-qa). This project adds the
**data rules** (DATA) and the **API rules** (API), which are about the stored data rather than
the player's experience.

These rules are a simplified version of the kind found on regulated online gaming platforms,
written for this project. Amounts are in dollars; the database stores them as whole cents.

## Business rules

| ID | Rule |
|----|------|
| REG-01 | An email must have a valid format and must not already be registered, whatever its letter case. |
| REG-02 | A password must be 8 to 128 characters with at least one letter and one number. |
| REG-03 | The player must be at least 19 on the day they register. |
| REG-04 | A new account starts unverified, with cash and bonus balances of 0.00. |
| AUTH-01 | Every account endpoint needs a valid session. Logging out ends the session. |
| AUTH-02 | A failed login gives the same answer whether the email is unknown or the password is wrong. |
| DEP-01 | A deposit must be between 10.00 and 5,000.00. |
| DEP-02 | An amount must be a positive number with at most two decimal places. |
| DEP-04 | A player who opted in gets 100% of their first deposit as a bonus, up to 100.00. Later deposits earn none. |
| WDR-01 | Only a player with a verified identity can withdraw. |
| WDR-02 | A withdrawal must be at least 20.00 and no more than the cash balance. |
| WDR-03 | Withdrawing while a bonus is active forfeits all of it, and the player must confirm that first. |
| GAME-01 | A stake must be between 1.00 and 100.00. |
| GAME-02 | A stake can't be more than the cash and bonus balances together. |
| GAME-03 | A win pays twice the stake into cash. A loss pays nothing. |
| BON-01 | Bonus funds are kept apart from cash and can't be withdrawn. |
| BON-02 | A stake is paid from cash first, then from bonus funds. |
| BON-03 | After 10 times the bonus has been staked (win or lose), the remaining bonus funds move to cash. |
| BON-04 | If the bonus funds run out first, the bonus ends. |
| TXN-01 | Every balance change is recorded in the ledger: type, change to cash and to bonus, balances after, time, and the round or bonus it belongs to. |

## Data rules

Each data rule has a reconciliation query in [`sql/checks/`](../sql/checks). The query returns one
row per **exception** (`player_id`, `ref`, `problem`), so a healthy database returns no rows.

| ID | Rule | Why it matters |
|----|------|----------------|
| DATA-01 | A player's stored balances equal the sum of their ledger. | Money must never appear or vanish. |
| DATA-02 | Each ledger row's balance-after equals the running total up to that row. | A statement must add up line by line, not only at the end. |
| DATA-03 | No ledger row leaves a negative cash or bonus balance. | The balance table refuses negatives, but the ledger's history columns don't. |
| DATA-04 | Every game round has exactly one BET row for its stake, and a WIN row for twice the stake only if it won. No BET or WIN row is without a round. | Game outcomes must match the money paid. |
| DATA-05 | Every bonus has one credit row for its amount, plus one BONUS_CONVERT row if converted or one BONUS_FORFEIT row if forfeited. | A bonus's status must match what happened to its money. |
| DATA-06 | A bonus's wagered amount equals the stakes of the rounds played while it was active. | Wagering decides when bonus money becomes withdrawable cash. |
| DATA-07 | Every stored deposit, withdrawal and stake obeys the business rules, and only verified players have withdrawals. | Data can arrive by other routes (a migration, a support tool, a bug); the history must follow the rules anyway. |

Some rules are also enforced by the database itself, through constraints in
[`app/schema.sql`](../app/schema.sql): balances can't go negative, an email can't be registered
twice in any letter case, a player can't have two active bonuses, transaction types and game
outcomes are fixed lists, and every row must belong to an existing player.

## API rules

| ID | Rule |
|----|------|
| API-01 | What the API reports (balances, the active bonus, transaction history, round history) is exactly what the database stores. |
| API-02 | Every response, success or error, has a status and a body that match the OpenAPI contract in [`openapi/wallet-api.yaml`](../openapi/wallet-api.yaml). |

## Error responses

| Status | Meaning | Codes |
|--------|---------|-------|
| 400 | The request is malformed | `BAD_JSON`, `INVALID_AMOUNT`, `INVALID_EMAIL`, `WEAK_PASSWORD`, `INVALID_DATE_OF_BIRTH` |
| 401 | Not logged in, or wrong credentials | `UNAUTHENTICATED`, `INVALID_CREDENTIALS` |
| 403 | Not allowed for this account yet | `VERIFICATION_REQUIRED` |
| 409 | Conflicts with the account's state | `EMAIL_TAKEN`, `BONUS_FORFEIT_REQUIRED` |
| 422 | Well formed, but breaks a business rule | `UNDERAGE`, `AMOUNT_OUT_OF_RANGE`, `INSUFFICIENT_FUNDS` |
