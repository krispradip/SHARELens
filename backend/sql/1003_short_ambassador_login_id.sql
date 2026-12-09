-- Short sequential Ambassador login IDs for new accounts only.
-- Existing S360- identifiers and accounts are unchanged.
CREATE SEQUENCE IF NOT EXISTS s360_ambassador_login_seq START WITH 1 INCREMENT BY 1;
