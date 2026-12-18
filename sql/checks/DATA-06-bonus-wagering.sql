-- DATA-06: A bonus's wagered amount equals the total stake of the rounds played while it was active.
SELECT
  b.player_id,
  b.id AS ref,
  printf('bonus says %d wagered, but its rounds add up to %d', b.wagered_cents, COALESCE(SUM(r.stake_cents), 0)) AS problem
FROM bonuses b
LEFT JOIN game_rounds r ON r.bonus_id = b.id
GROUP BY b.id
HAVING b.wagered_cents <> COALESCE(SUM(r.stake_cents), 0);
