CREATE TABLE IF NOT EXISTS xtra_developer_accounts (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  email text NOT NULL,
  organization text NOT NULL,
  status text NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','SUSPENDED')),
  suspended_at timestamptz,
  notes text NOT NULL DEFAULT '',
  created_by text REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS xtra_developer_email_unique ON xtra_developer_accounts (lower(email));
CREATE INDEX IF NOT EXISTS xtra_developer_account_order ON xtra_developer_accounts (id);
