CREATE TABLE vault_upload_sessions (
  id text PRIMARY KEY,
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  application_id text REFERENCES personal_loan_applications(id) ON DELETE CASCADE,
  type text NOT NULL CHECK (type IN ('ID_DOCUMENT','PROOF_OF_ADDRESS','BANK_STATEMENT','PROOF_OF_INCOME')),
  original_name text NOT NULL,
  mime_type text NOT NULL,
  total_bytes integer NOT NULL CHECK (total_bytes BETWEEN 1 AND 10000000),
  part_count integer NOT NULL CHECK (part_count BETWEEN 1 AND 20),
  consent integer NOT NULL DEFAULT 0 CHECK (consent IN (0,1)),
  observed_from timestamptz,
  observed_to timestamptz,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX vault_upload_session_user_expiry ON vault_upload_sessions(user_id, expires_at);
--> statement-breakpoint
CREATE TABLE vault_upload_parts (
  session_id text NOT NULL REFERENCES vault_upload_sessions(id) ON DELETE CASCADE,
  part_number integer NOT NULL CHECK (part_number >= 0),
  content bytea NOT NULL,
  size_bytes integer NOT NULL CHECK (size_bytes BETWEEN 1 AND 900000),
  content_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT vault_upload_part_session_number UNIQUE (session_id, part_number)
);
