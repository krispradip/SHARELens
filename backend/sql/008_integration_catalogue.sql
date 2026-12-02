-- 008 Unified integration configuration. Only non-secret metadata and Vault references.
BEGIN;
ALTER TABLE s360_integrations ADD COLUMN IF NOT EXISTS integration_type text NOT NULL DEFAULT 'http_api';
ALTER TABLE s360_integrations ADD COLUMN IF NOT EXISTS config jsonb NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE s360_integrations ADD COLUMN IF NOT EXISTS credential_ref text;
ALTER TABLE s360_integrations ADD COLUMN IF NOT EXISTS last_tested_at timestamptz;
ALTER TABLE s360_integrations ADD COLUMN IF NOT EXISTS last_test_status text;
ALTER TABLE s360_integrations ADD COLUMN IF NOT EXISTS last_test_reason text;
INSERT INTO s360_integrations(integration_key,display_name,integration_type) VALUES
 ('crm-manual-transactions','Manual Transactions — SAP CPI to C4C','sap_cpi_c4c'),
 ('contact-centre-email','Contact Centre Email Fallback','email'),
 ('mitti-learning','Mitti / SafetyCulture — Learning','http_api'),
 ('service-pulse','Service Pulse — SafetyCulture','http_api'),
 ('feedback-alida','Ambassador Feedback — Alida','file_ingest'),
 ('share-wall-alida','SHARE Wall Submissions — Alida','file_ingest'),
 ('training-alida','In-store Training — Alida','file_ingest'),
 ('knowledge-checks','Knowledge Checks','http_api'),
 ('service-pass','Service Pass File','file_ingest'),
 ('genesys','Genesys','http_api'),
 ('oneview','OneView','http_api'),
 ('infobip','Infobip Communications','http_api')
ON CONFLICT(integration_key) DO NOTHING;
UPDATE s360_integrations SET integration_type='sap_cpi_c4c',display_name='Manual Transactions — SAP CPI to C4C' WHERE integration_key='crm-manual-transactions';
UPDATE s360_integrations SET integration_type='s3' WHERE integration_key='knowledge-s3';
UPDATE s360_integrations SET integration_type='http_api' WHERE integration_key IN ('gravity-sales','adjust-acquisition');
COMMIT;
