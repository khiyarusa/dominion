ALTER TABLE admin_users ADD COLUMN mfa_confirmed INTEGER NOT NULL DEFAULT 0;
UPDATE admin_users SET totp_secret = '', mfa_required = 1, mfa_confirmed = 0;
