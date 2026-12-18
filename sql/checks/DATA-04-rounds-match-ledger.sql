-- DATA-04: Every game round matches its ledger rows: one BET for the stake, and one WIN for twice the stake if it won.
--
-- The second half also catches BET or WIN rows that point at no round at all.
WITH legs AS (
  SELECT
    r.id AS round_id,
    r.player_id,
    r.stake_cents,
    r.outcome,
    r.payout_cents,
    COUNT(CASE WHEN t.type = 'BET' THEN 1 END) AS bet_rows,
    COALESCE(-SUM(CASE WHEN t.type = 'BET' THEN t.cash_delta_cents + t.bonus_delta_cents END), 0) AS bet_total,
    COUNT(CASE WHEN t.type = 'WIN' THEN 1 END) AS win_rows,
    COALESCE(SUM(CASE WHEN t.type = 'WIN' THEN t.cash_delta_cents END), 0) AS win_total
  FROM game_rounds r
  LEFT JOIN transactions t ON t.round_id = r.id
  GROUP BY r.id
)
SELECT
  player_id,
  round_id AS ref,
  printf('%s round, stake %d, payout %d: %d BET row(s) for %d, %d WIN row(s) for %d',
         outcome, stake_cents, payout_cents, bet_rows, bet_total, win_rows, win_total) AS problem
FROM legs
WHERE bet_rows <> 1
   OR bet_total <> stake_cents
   OR payout_cents <> CASE outcome WHEN 'win' THEN 2 * stake_cents ELSE 0 END
   OR win_rows <> CASE outcome WHEN 'win' THEN 1 ELSE 0 END
   OR win_total <> payout_cents

UNION ALL

SELECT
  t.player_id,
  t.id AS ref,
  printf('%s row is not linked to an existing game round', t.type) AS problem
FROM transactions t
LEFT JOIN game_rounds r ON r.id = t.round_id
WHERE t.type IN ('BET', 'WIN')
  AND r.id IS NULL;
