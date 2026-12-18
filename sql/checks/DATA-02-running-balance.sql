-- DATA-02: Each ledger row's balance-after equals the running total of the player's ledger up to that row.
--
-- A window function replays each player's ledger in the order it happened (seq).
SELECT
  player_id,
  id AS ref,
  printf('%s row says cash %d / bonus %d after it, but the running total is cash %d / bonus %d',
         type, cash_after_cents, bonus_after_cents, running_cash, running_bonus) AS problem
FROM (
  SELECT
    t.*,
    SUM(cash_delta_cents)  OVER replay AS running_cash,
    SUM(bonus_delta_cents) OVER replay AS running_bonus
  FROM transactions t
  WINDOW replay AS (PARTITION BY player_id ORDER BY seq ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW)
)
WHERE cash_after_cents  <> running_cash
   OR bonus_after_cents <> running_bonus;
