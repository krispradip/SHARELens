-- SHARE Service360 operational data model v1. Apply after 001_identity.sql and 002_first_login.sql.
-- Business event dates and organisation-at-event snapshots preserve historical reporting.
BEGIN;
CREATE TABLE IF NOT EXISTS s360_form_definitions (
  form_key text PRIMARY KEY,
  display_name text NOT NULL,
  form_version integer NOT NULL DEFAULT 1,
  enabled boolean NOT NULL DEFAULT true,
  schema_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO s360_form_definitions(form_key,display_name) VALUES
 ('feedback','Ambassador Feedback'),('suggestion','Ambassador Suggestion'),
 ('share-wall','SHARE Wall Submission'),('physical-training','In-Store Training'),
 ('manual-transaction','Manual Transaction'),('service-pulse','Service Pulse'),
 ('knowledge-check','Knowledge Check'),('campaign-participation','Campaign Participation'),
 ('broadcast-acknowledgement','Broadcast Acknowledgement')
ON CONFLICT(form_key) DO NOTHING;
CREATE TABLE IF NOT EXISTS s360_submissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  form_key text NOT NULL REFERENCES s360_form_definitions(form_key),
  form_version integer NOT NULL DEFAULT 1,
  ambassador_id uuid NOT NULL REFERENCES s360_ambassadors(id),
  created_by uuid NOT NULL REFERENCES s360_users(id),
  activity_at timestamptz NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  status text NOT NULL DEFAULT 'submitted'
    CHECK(status IN ('draft','submitted','under_review','verified','rejected','closed')),
  answers jsonb NOT NULL DEFAULT '{}'::jsonb CHECK(jsonb_typeof(answers)='object'),
  country text NOT NULL,
  business_unit text NOT NULL,
  brand text NOT NULL,
  store text NOT NULL,
  external_source text,
  external_record_id text,
  submitted_from text NOT NULL DEFAULT 'portal',
  UNIQUE(external_source,external_record_id)
);
CREATE INDEX IF NOT EXISTS idx_s360_submissions_person_date ON s360_submissions(ambassador_id,activity_at DESC);
CREATE INDEX IF NOT EXISTS idx_s360_submissions_scope_date ON s360_submissions(country,business_unit,brand,store,activity_at DESC);
CREATE INDEX IF NOT EXISTS idx_s360_submissions_form_date ON s360_submissions(form_key,activity_at DESC);
CREATE TABLE IF NOT EXISTS s360_submission_files (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  submission_id uuid NOT NULL REFERENCES s360_submissions(id) ON DELETE CASCADE,
  storage_key text NOT NULL,
  filename text NOT NULL,
  mime_type text NOT NULL,
  byte_size bigint NOT NULL CHECK(byte_size>=0),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS s360_submission_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  submission_id uuid NOT NULL REFERENCES s360_submissions(id),
  reviewer_id uuid NOT NULL REFERENCES s360_users(id),
  previous_status text NOT NULL,
  new_status text NOT NULL,
  notes text,
  reviewed_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS s360_communications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL CHECK(kind IN ('campaign','broadcast')),
  title text NOT NULL,
  body text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','published','archived')),
  created_by uuid REFERENCES s360_users(id),
  published_at timestamptz,
  starts_at timestamptz,
  ends_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS s360_communication_audience (
  communication_id uuid NOT NULL REFERENCES s360_communications(id) ON DELETE CASCADE,
  ambassador_id uuid NOT NULL REFERENCES s360_ambassadors(id),
  assigned_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(communication_id,ambassador_id)
);
CREATE TABLE IF NOT EXISTS s360_communication_responses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  communication_id uuid NOT NULL REFERENCES s360_communications(id),
  ambassador_id uuid NOT NULL REFERENCES s360_ambassadors(id),
  response_type text NOT NULL CHECK(response_type IN ('participated','acknowledged','thumbs_up','thumbs_down')),
  response_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(communication_id,ambassador_id)
);
CREATE TABLE IF NOT EXISTS s360_training_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  training_type text NOT NULL DEFAULT 'in_store',
  scheduled_at timestamptz,
  created_by uuid REFERENCES s360_users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS s360_training_participation (
  event_id uuid NOT NULL REFERENCES s360_training_events(id),
  ambassador_id uuid NOT NULL REFERENCES s360_ambassadors(id),
  status text NOT NULL DEFAULT 'assigned',
  completed_at timestamptz,
  evidence_submission_id uuid REFERENCES s360_submissions(id),
  PRIMARY KEY(event_id,ambassador_id)
);
CREATE TABLE IF NOT EXISTS s360_knowledge_assessments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  version integer NOT NULL DEFAULT 1,
  questions jsonb NOT NULL DEFAULT '[]'::jsonb,
  active boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS s360_knowledge_attempts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  assessment_id uuid NOT NULL REFERENCES s360_knowledge_assessments(id),
  ambassador_id uuid NOT NULL REFERENCES s360_ambassadors(id),
  answers jsonb NOT NULL DEFAULT '{}'::jsonb,
  score_percent numeric(5,2) CHECK(score_percent BETWEEN 0 AND 100),
  completed_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS s360_activity_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ambassador_id uuid NOT NULL REFERENCES s360_ambassadors(id),
  event_type text NOT NULL,
  activity_at timestamptz NOT NULL,
  submission_id uuid REFERENCES s360_submissions(id),
  communication_response_id uuid REFERENCES s360_communication_responses(id),
  training_event_id uuid REFERENCES s360_training_events(id),
  knowledge_attempt_id uuid REFERENCES s360_knowledge_attempts(id),
  eligible boolean NOT NULL DEFAULT false,
  eligibility_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (num_nonnulls(submission_id,communication_response_id,training_event_id,knowledge_attempt_id)=1)
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_s360_events_submission ON s360_activity_events(submission_id) WHERE submission_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_s360_events_reporting ON s360_activity_events(ambassador_id,event_type,activity_at DESC) WHERE eligible;
CREATE TABLE IF NOT EXISTS s360_scoring_rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  rule_key text NOT NULL,
  rule_version integer NOT NULL,
  effective_from timestamptz NOT NULL,
  effective_to timestamptz,
  config jsonb NOT NULL DEFAULT '{}'::jsonb,
  approved_by uuid REFERENCES s360_users(id),
  UNIQUE(rule_key,rule_version)
);
CREATE TABLE IF NOT EXISTS s360_score_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  activity_event_id uuid NOT NULL REFERENCES s360_activity_events(id),
  scoring_rule_id uuid NOT NULL REFERENCES s360_scoring_rules(id),
  points numeric(12,3) NOT NULL,
  calculated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(activity_event_id,scoring_rule_id)
);
CREATE TABLE IF NOT EXISTS s360_import_batches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source_name text NOT NULL,
  source_filename text,
  imported_by uuid REFERENCES s360_users(id),
  status text NOT NULL DEFAULT 'started',
  imported_count integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS s360_knowledge_index (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source text NOT NULL DEFAULT 's3',
  source_key text NOT NULL,
  title text NOT NULL,
  category text,
  content_type text,
  last_modified timestamptz,
  etag text,
  status text NOT NULL DEFAULT 'active',
  indexed_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(source,source_key)
);
COMMIT;
