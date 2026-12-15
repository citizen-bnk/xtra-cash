ALTER TABLE lender_orgs ADD COLUMN agency_onboarding boolean NOT NULL DEFAULT false;
--> statement-breakpoint
ALTER TABLE lender_orgs ADD CONSTRAINT agency_onboarding_no_legacy_money
  CHECK (NOT agency_onboarding OR (accreditation_status <> 'ACCREDITED' AND NOT assisted_accreditation));
--> statement-breakpoint
CREATE TABLE lender_agency_contracts (
  id text PRIMARY KEY,
  lender_id text NOT NULL REFERENCES lender_orgs(id),
  lender_user_id text NOT NULL REFERENCES users(id),
  platform_user_id text NOT NULL REFERENCES users(id),
  snapshot jsonb NOT NULL,
  digest text NOT NULL CHECK (digest ~ '^[0-9a-f]{64}$'),
  issued_at timestamptz NOT NULL DEFAULT now(),
  superseded_at timestamptz,
  CHECK (lender_user_id <> platform_user_id)
);
--> statement-breakpoint
CREATE UNIQUE INDEX lender_agency_current_contract ON lender_agency_contracts (lender_id) WHERE superseded_at IS NULL;
--> statement-breakpoint
CREATE TABLE lender_agency_signatures (
  contract_id text NOT NULL REFERENCES lender_agency_contracts(id),
  side text NOT NULL CHECK (side IN ('LENDER','PLATFORM')),
  user_id text NOT NULL REFERENCES users(id),
  signed_at timestamptz NOT NULL DEFAULT now(),
  mark text NOT NULL,
  authentication_at timestamptz NOT NULL,
  PRIMARY KEY (contract_id, side),
  UNIQUE (contract_id, user_id)
);
--> statement-breakpoint
CREATE TABLE lender_agency_signature_preferences (
  user_id text PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  mark text NOT NULL
);
