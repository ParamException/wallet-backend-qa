-- DATA-01: A player's stored balances equal the sum of their ledger.
--
-- Every row returned is an exception. A healthy database returns no rows.
-- Columns: player_id, ref (what to look at), problem (what is wrong, in cents).
SELECT
  p.id AS player_id,
  p.id AS ref,
  printf('stored cash %d / bonus %d, but the ledger adds up to cash %d / bonus %d',
         p.cash_cents, p.bonus_cents,
         COALESCE(SUM(t.cash_delta_cents), 0), COALESCE(SUM(t.bonus_delta_cents), 0)) AS problem
FROM players p
LEFT JOIN transactions t ON t.player_id = p.id
GROUP BY p.id
HAVING p.cash_cents  <> COALESCE(SUM(t.cash_delta_cents), 0)
    OR p.bonus_cents <> COALESCE(SUM(t.bonus_delta_cents), 0);
