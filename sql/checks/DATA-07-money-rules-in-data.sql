-- DATA-07: Every stored deposit, withdrawal and stake obeys the business rules.
--
-- The API enforces these rules, but data can also arrive another way (a migration, a support
-- tool, a bug). This check proves the stored history follows the rules, whatever wrote it.
SELECT player_id, id AS ref,
       printf('DEPOSIT of cash %d / bonus %d (allowed: cash 1000 to 500000, bonus 0)', cash_delta_cents, bonus_delta_cents) AS problem
FROM transactions
WHERE type = 'DEPOSIT' AND (cash_delta_cents NOT BETWEEN 1000 AND 500000 OR bonus_delta_cents <> 0)

UNION ALL

SELECT player_id, id,
       printf('WITHDRAWAL of cash %d / bonus %d (allowed: cash -2000 or less, bonus 0)', cash_delta_cents, bonus_delta_cents)
FROM transactions
WHERE type = 'WITHDRAWAL' AND (cash_delta_cents > -2000 OR bonus_delta_cents <> 0)

UNION ALL

SELECT t.player_id, t.id,
       'WITHDRAWAL by a player who is not verified'
FROM transactions t
JOIN players p ON p.id = t.player_id
WHERE t.type = 'WITHDRAWAL' AND p.verified = 0

UNION ALL

SELECT player_id, id,
       printf('round stake of %d is outside 100 to 10000', stake_cents)
FROM game_rounds
WHERE stake_cents NOT BETWEEN 100 AND 10000;
