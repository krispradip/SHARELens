-- 004 Core application: management audit, integration registry, configuration, login tracking.
-- Existing data and identities are preserved. Apply after 001, 002, 003.
BEGIN;
ALTER TABLE s360_users ADD COLUMN IF NOT EXISTS last_login_at timestamptz;
ALTER TABLE s360_communications ADD COLUMN IF NOT EXISTS audience text NOT NULL DEFAULT 'All Ambassadors';
ALTER TABLE s360_communications ADD COLUMN IF NOT EXISTS publisher_role text NOT NULL DEFAULT 'service';
CREATE TABLE IF NOT EXISTS s360_ambassador_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ambassador_id uuid NOT NULL REFERENCES s360_ambassadors(id),
  reviewer_id uuid NOT NULL REFERENCES s360_users(id),
  outcome text NOT NULL,
  reviewed_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_s360_reviews_ambassador ON s360_ambassador_reviews(ambassador_id,reviewed_at DESC);
CREATE TABLE IF NOT EXISTS s360_platform_settings (
  key text PRIMARY KEY,
  value jsonb NOT NULL DEFAULT '{}'::jsonb,
  modified_by uuid REFERENCES s360_users(id),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS s360_integrations (
  integration_key text PRIMARY KEY,
  display_name text NOT NULL,
  enabled boolean NOT NULL DEFAULT false,
  mode text NOT NULL DEFAULT 'not_configured'
    CHECK(mode IN ('not_configured','configured','disabled')),
  notes text,
  changed_by uuid REFERENCES s360_users(id),
  changed_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO s360_integrations(integration_key,display_name) VALUES
('gravity-sales','Gravity SHARE Sales'),
('adjust-acquisition','Adjust Personalised Acquisition QR'),
('knowledge-s3','SHARE Knowledge S3')
ON CONFLICT(integration_key) DO NOTHING;
COMMIT;