-- PostgreSQL-backed approval queue; no existing Ambassador or login records are changed.
CREATE TABLE IF NOT EXISTS s360_ambassador_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_type text NOT NULL CHECK (request_type IN ('onboard','offboard')),
  state text NOT NULL DEFAULT 'pending' CHECK (state IN ('pending','approved','rejected')),
  requested_by uuid NOT NULL REFERENCES s360_users(id),
  decided_by uuid REFERENCES s360_users(id),
  requested_at timestamptz NOT NULL DEFAULT now(),
  decided_at timestamptz,
  display_name text,
  employer text,
  country text,
  business_unit text,
  brand text,
  store text,
  external_staff_id text,
  manager_name text,
  ambassador_id uuid REFERENCES s360_ambassadors(id),
  reason text,
  decision_note text
);
CREATE INDEX IF NOT EXISTS s360_ambassador_requests_state_idx ON s360_ambassador_requests(state,requested_at DESC);
CREATE INDEX IF NOT EXISTS s360_ambassador_requests_requester_idx ON s360_ambassador_requests(requested_by,requested_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS s360_ambassador_requests_one_pending_offboard ON s360_ambassador_requests(ambassador_id) WHERE request_type='offboard' AND state='pending';
