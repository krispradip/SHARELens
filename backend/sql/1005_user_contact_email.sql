-- User contact email, independent of login ID. Existing accounts remain valid.
ALTER TABLE s360_users ADD COLUMN IF NOT EXISTS email_address varchar(254);
CREATE UNIQUE INDEX IF NOT EXISTS s360_users_email_unique
 ON s360_users(lower(email_address)) WHERE email_address IS NOT NULL;
