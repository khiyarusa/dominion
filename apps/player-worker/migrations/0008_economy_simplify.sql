-- Economic simplification: remove active FX, add player-grown output, merge materials.
ALTER TABLE country_state ADD COLUMN economic_output INTEGER NOT NULL DEFAULT 0;
ALTER TABLE country_state ADD COLUMN deficit_days INTEGER NOT NULL DEFAULT 0;
UPDATE country_state
   SET economic_output = CAST((SELECT c.gdp * 0.9 FROM countries c WHERE c.id = country_state.country_id) AS INTEGER)
 WHERE economic_output = 0;

INSERT OR IGNORE INTO country_resources (country_id, resource, amount)
  SELECT country_id, 'materials', 0 FROM country_resources
   WHERE resource IN ('aluminium','rare_minerals') GROUP BY country_id;
UPDATE country_resources
   SET amount = amount + COALESCE((
     SELECT SUM(x.amount) FROM country_resources x
      WHERE x.country_id = country_resources.country_id AND x.resource IN ('aluminium','rare_minerals')
   ), 0)
 WHERE resource = 'materials';
DELETE FROM country_resources WHERE resource IN ('aluminium','rare_minerals');

-- Legacy unit categories are retired. Production had no units at migration time.
DELETE FROM operation_units
 WHERE unit_id IN (SELECT id FROM military_units WHERE type NOT IN ('infantry','armour','artillery','air','air_defence'));
DELETE FROM military_units WHERE type NOT IN ('infantry','armour','artillery','air','air_defence');

-- Admin: force MFA enrollment on next login; hash-chain audit.
ALTER TABLE admin_sessions ADD COLUMN mfa_ok INTEGER NOT NULL DEFAULT 1;
ALTER TABLE admin_audit ADD COLUMN prev_hash TEXT;
ALTER TABLE admin_audit ADD COLUMN row_hash TEXT;
UPDATE admin_users SET mfa_required = 1 WHERE mfa_required = 0;
