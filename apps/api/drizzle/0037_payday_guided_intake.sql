ALTER TABLE payday_meeting_evidence ALTER COLUMN storage_key DROP NOT NULL;
--> statement-breakpoint
ALTER TABLE payday_meeting_evidence ADD COLUMN source text NOT NULL DEFAULT 'recording'
  CHECK (source IN ('recording','fireflies','otter'));
--> statement-breakpoint
ALTER TABLE payday_meeting_evidence ADD COLUMN source_ref text;
--> statement-breakpoint
CREATE UNIQUE INDEX payday_meeting_source_idx ON payday_meeting_evidence(employee_id,source,source_ref)
  WHERE employer_id IS NULL AND source_ref IS NOT NULL;
--> statement-breakpoint
CREATE TABLE payday_intake_links (
  id uuid PRIMARY KEY,
  owner_id text NOT NULL REFERENCES users(id),
  employer_id text REFERENCES payday_employers(id),
  token_hash text UNIQUE NOT NULL,
  business_label text NOT NULL,
  questions jsonb NOT NULL,
  answers jsonb,
  consent_version text,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  submitted_at timestamptz
);
--> statement-breakpoint
CREATE INDEX payday_intake_owner_recent ON payday_intake_links(owner_id,created_at DESC);
--> statement-breakpoint
CREATE INDEX payday_intake_employer ON payday_intake_links(employer_id) WHERE employer_id IS NOT NULL;
