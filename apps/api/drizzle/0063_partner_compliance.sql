CREATE TABLE partner_compliance_cases (
 id text PRIMARY KEY, entity_key text NOT NULL UNIQUE, lender_id text UNIQUE REFERENCES lender_orgs(id),
 provider_reference text, tasks jsonb NOT NULL DEFAULT '{}'::jsonb,
 inbox_address text UNIQUE, inbox_opt_in_ref text, inbox_provider_ref text,
 inbox_enabled boolean NOT NULL DEFAULT false, updated_at timestamptz NOT NULL DEFAULT now(),
 CHECK ((entity_key = 'PLATFORM' AND lender_id IS NULL) OR (entity_key = lender_id AND lender_id IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE partner_correspondence (
 id text PRIMARY KEY, case_id text NOT NULL REFERENCES partner_compliance_cases(id),
 direction text NOT NULL CHECK(direction IN ('INBOUND','DRAFT','SENT')),
 provider_event_id text UNIQUE, sender text, recipient text, subject text NOT NULL, body text NOT NULL DEFAULT '',
 thread_ref text, status text NOT NULL, created_by text REFERENCES users(id), approved_by text REFERENCES users(id),
 created_at timestamptz NOT NULL DEFAULT now(), sent_at timestamptz
);
--> statement-breakpoint
CREATE TABLE lender_logo_versions (
 id text PRIMARY KEY, lender_id text NOT NULL REFERENCES lender_orgs(id), png bytea NOT NULL,
 sha256 text NOT NULL, created_by text NOT NULL REFERENCES users(id), created_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
ALTER TABLE lender_orgs ADD COLUMN active_logo_version text REFERENCES lender_logo_versions(id);


--> statement-breakpoint
CREATE UNIQUE INDEX partner_case_provider_reference ON partner_compliance_cases(provider_reference) WHERE provider_reference IS NOT NULL;

--> statement-breakpoint
CREATE TABLE partner_inbox_members (
 case_id text NOT NULL REFERENCES partner_compliance_cases(id),
 user_id text NOT NULL REFERENCES users(id),
 access text NOT NULL CHECK(access IN ('VIEWER','EDITOR')),
 granted_by text NOT NULL REFERENCES users(id),
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(case_id,user_id)
);

--> statement-breakpoint
CREATE TABLE partner_verification_handoffs (
 id text PRIMARY KEY, case_id text NOT NULL REFERENCES partner_compliance_cases(id),
 task_key text NOT NULL, user_id text NOT NULL REFERENCES users(id), encrypted_url text,
 expires_at timestamptz NOT NULL, opened_at timestamptz, created_by text NOT NULL REFERENCES users(id),
 created_at timestamptz NOT NULL DEFAULT now()
);
