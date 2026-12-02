-- 006 Manual Transaction routing and centrally managed CRM-email fallback.
-- No email is sent until a controlled corporate relay is connected and enabled.
BEGIN;
INSERT INTO s360_integrations(integration_key,display_name,enabled,mode)
VALUES ('crm-manual-transactions','CRM Manual Transaction Routing',false,'not_configured')
ON CONFLICT (integration_key) DO NOTHING;
CREATE TABLE IF NOT EXISTS s360_manual_transaction_routing (
  id integer PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  crm_enabled boolean NOT NULL DEFAULT false,
  fallback_enabled boolean NOT NULL DEFAULT false,
  fallback_email text,
  updated_by uuid REFERENCES s360_users(id),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (fallback_email IS NULL OR length(fallback_email) <= 254),
  CHECK (NOT fallback_enabled OR fallback_email IS NOT NULL)
);
INSERT INTO s360_manual_transaction_routing(id) VALUES(1)
ON CONFLICT(id) DO NOTHING;
CREATE TABLE IF NOT EXISTS s360_manual_transaction_delivery (
  submission_id uuid PRIMARY KEY REFERENCES s360_submissions(id) ON DELETE RESTRICT,
  state text NOT NULL DEFAULT 'pending_crm' CHECK(state IN (
    'pending_crm','crm_processing','crm_sent',
    'fallback_pending','fallback_processing','fallback_sent',
    'manual_attention','cancelled'
  )),
  crm_reference text,
  last_error_code text,
  attempt_count integer NOT NULL DEFAULT 0 CHECK(attempt_count>=0),
  last_attempt_at timestamptz,
  routed_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_s360_manual_delivery_state ON s360_manual_transaction_delivery(state,updated_at);
COMMIT;
