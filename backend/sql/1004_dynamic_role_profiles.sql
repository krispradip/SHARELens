-- Non-destructive role profiles; existing four role types remain compatibility boundaries.
CREATE TABLE IF NOT EXISTS s360_role_profiles (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 code varchar(64) NOT NULL UNIQUE,
 name varchar(120) NOT NULL,
 base_role varchar(20) NOT NULL CHECK (base_role IN ('admin','service','manager','ambassador')),
 permissions jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(permissions)='array'),
 is_system boolean NOT NULL DEFAULT false,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE s360_users ADD COLUMN IF NOT EXISTS role_profile_id uuid REFERENCES s360_role_profiles(id);
CREATE INDEX IF NOT EXISTS s360_users_role_profile_idx ON s360_users(role_profile_id);
INSERT INTO s360_role_profiles(code,name,base_role,permissions,is_system)
VALUES
 ('admin','Platform Administrator','admin','["read","manage_users","manage_roles","manage_ambassadors","manage_campaigns","manage_training","manage_integrations","manage_scoring","view_reports","submit_forms"]'::jsonb,true),
 ('service','Programme Lead','service','["read","manage_ambassadors","manage_campaigns","manage_training","view_reports","submit_forms"]'::jsonb,true),
 ('manager','BU Lead','manager','["read","view_reports","submit_forms"]'::jsonb,true),
 ('ambassador','Ambassador','ambassador','["read","submit_forms"]'::jsonb,true)
ON CONFLICT(code) DO NOTHING;
UPDATE s360_users u SET role_profile_id=p.id FROM s360_role_profiles p
 WHERE u.role_profile_id IS NULL AND p.code=u.role;
