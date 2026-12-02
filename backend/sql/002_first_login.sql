-- SHARE Service360: first-login security. Apply AFTER 001_identity.sql.
BEGIN;
ALTER TABLE s360_users ADD COLUMN IF NOT EXISTS must_change_password boolean NOT NULL DEFAULT false;
ALTER TABLE s360_users ADD COLUMN IF NOT EXISTS password_changed_at timestamptz;
ALTER TABLE s360_users ADD COLUMN IF NOT EXISTS temporary_password_expires_at timestamptz;
CREATE INDEX IF NOT EXISTS idx_s360_users_password_change ON s360_users(must_change_password) WHERE must_change_password = true;
COMMIT;
