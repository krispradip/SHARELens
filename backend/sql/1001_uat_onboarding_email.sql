-- Round 1 UAT: optional for historical accounts, mandatory on all NEW Ambassador creation routes.
ALTER TABLE s360_ambassadors ADD COLUMN IF NOT EXISTS email_address varchar(254);
ALTER TABLE s360_ambassadors ADD COLUMN IF NOT EXISTS employment_type varchar(12);
ALTER TABLE s360_ambassador_requests ADD COLUMN IF NOT EXISTS email_address varchar(254);
ALTER TABLE s360_ambassador_requests ADD COLUMN IF NOT EXISTS employment_type varchar(12);
CREATE UNIQUE INDEX IF NOT EXISTS s360_ambassadors_email_unique_active
 ON s360_ambassadors(lower(email_address)) WHERE email_address IS NOT NULL;
CREATE INDEX IF NOT EXISTS s360_ambassador_requests_email_lookup
 ON s360_ambassador_requests(lower(email_address)) WHERE email_address IS NOT NULL;
-- Password reset requests: store only a one-way digest of the secret token, not the token itself.
CREATE TABLE IF NOT EXISTS s360_password_reset_tokens (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 user_id uuid NOT NULL REFERENCES s360_users(id),
 token_hash text NOT NULL UNIQUE,
 expires_at timestamptz NOT NULL,
 used_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS s360_password_reset_tokens_user_idx ON s360_password_reset_tokens(user_id,created_at DESC);
