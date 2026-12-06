ALTER TABLE admin_users ADD COLUMN username TEXT;
ALTER TABLE admin_users ADD COLUMN mfa_required INTEGER NOT NULL DEFAULT 1;
ALTER TABLE admin_users ADD COLUMN totp_pending TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS uq_admin_username ON admin_users(username) WHERE username IS NOT NULL;
