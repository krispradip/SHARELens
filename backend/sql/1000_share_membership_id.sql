-- Add the actual SHARE programme membership identifier separately from the generated S360 login.
-- Existing records remain unchanged; absent membership IDs stay NULL until entered.
ALTER TABLE s360_ambassadors ADD COLUMN IF NOT EXISTS share_membership_id varchar(120);
ALTER TABLE s360_ambassador_requests ADD COLUMN IF NOT EXISTS share_membership_id varchar(120);
CREATE INDEX IF NOT EXISTS s360_ambassadors_membership_lookup
  ON s360_ambassadors(share_membership_id) WHERE share_membership_id IS NOT NULL;
