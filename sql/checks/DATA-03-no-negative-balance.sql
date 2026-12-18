-- DATA-03: No ledger row leaves a player with a negative cash or bonus balance.
--
-- The players table refuses a negative balance (a CHECK constraint), but the ledger's
-- balance-after columns have no such constraint, so this check watches them.
SELECT
  player_id,
  id AS ref,
  printf('%s row leaves cash %d / bonus %d', type, cash_after_cents, bonus_after_cents) AS problem
FROM transactions
WHERE cash_after_cents < 0
   OR bonus_after_cents < 0;
