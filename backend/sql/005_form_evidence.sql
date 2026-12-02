-- 005 Evidence storage: bounded file bytes live in PostgreSQL, not browser storage.
-- For larger production populations, review DB capacity/retention with DBA before increasing limits.
BEGIN;
ALTER TABLE s360_submission_files ADD COLUMN IF NOT EXISTS file_data bytea;
ALTER TABLE s360_submission_files ADD COLUMN IF NOT EXISTS sha256 text;
CREATE INDEX IF NOT EXISTS idx_s360_submission_files_submission ON s360_submission_files(submission_id);
COMMIT;
