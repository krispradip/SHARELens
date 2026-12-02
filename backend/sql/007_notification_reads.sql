-- Read/unread state belongs to PostgreSQL and is scoped to each Ambassador.
BEGIN;
CREATE TABLE IF NOT EXISTS s360_notification_reads (
  communication_id uuid NOT NULL REFERENCES s360_communications(id) ON DELETE CASCADE,
  ambassador_id uuid NOT NULL REFERENCES s360_ambassadors(id) ON DELETE CASCADE,
  read_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (communication_id,ambassador_id)
);
CREATE INDEX IF NOT EXISTS idx_s360_notification_reads_ambassador ON s360_notification_reads(ambassador_id);
COMMIT;
