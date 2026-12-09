-- UAT password recovery: encrypted, time-limited handover to authorised Programme Lead/Admin.
-- Non-destructive migration; no existing user, submission or campaign rows are changed.
CREATE TABLE IF NOT EXISTS s360_uat_credential_handover (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 user_id uuid NOT NULL REFERENCES s360_users(id),
 credential_encrypted text NOT NULL,
 requested_at timestamptz NOT NULL DEFAULT now(),
 expires_at timestamptz NOT NULL,
 viewed_at timestamptz,
 viewed_by uuid REFERENCES s360_users(id)
);
CREATE INDEX IF NOT EXISTS s360_uat_handover_pending ON s360_uat_credential_handover(requested_at DESC) WHERE viewed_at IS NULL;
CREATE INDEX IF NOT EXISTS s360_uat_handover_user ON s360_uat_credential_handover(user_id,requested_at DESC);
