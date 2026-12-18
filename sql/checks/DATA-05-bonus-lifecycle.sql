-- DATA-05: Every bonus has exactly one credit row for its amount, and a closing row that matches how it ended.
--
-- converted -> exactly one BONUS_CONVERT row; forfeited -> exactly one BONUS_FORFEIT row;
-- active or depleted -> neither.
WITH rows_per_bonus AS (
  SELECT
    b.id,
    b.player_id,
    b.status,
    b.amount_cents,
    COUNT(CASE WHEN t.type = 'BONUS_CREDIT' THEN 1 END) AS credits,
    COALESCE(SUM(CASE WHEN t.type = 'BONUS_CREDIT' THEN t.bonus_delta_cents END), 0) AS credited,
    COUNT(CASE WHEN t.type = 'BONUS_CONVERT' THEN 1 END) AS converts,
    COUNT(CASE WHEN t.type = 'BONUS_FORFEIT' THEN 1 END) AS forfeits
  FROM bonuses b
  LEFT JOIN transactions t ON t.bonus_id = b.id
  GROUP BY b.id
)
SELECT
  player_id,
  id AS ref,
  printf('%s bonus of %d: %d credit row(s) for %d, %d convert row(s), %d forfeit row(s)',
         status, amount_cents, credits, credited, converts, forfeits) AS problem
FROM rows_per_bonus
WHERE credits <> 1
   OR credited <> amount_cents
   OR converts <> (status = 'converted')
   OR forfeits <> (status = 'forfeited');
