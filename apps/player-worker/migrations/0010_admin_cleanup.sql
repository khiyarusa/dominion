DELETE FROM config WHERE key = 'world.name';
UPDATE admin_sessions SET mfa_ok = 0;
