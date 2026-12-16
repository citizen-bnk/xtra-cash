CREATE TABLE agreement_register_actions (
 id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
 agency_contract_id text REFERENCES lender_agency_contracts(id) ON DELETE RESTRICT,
 acceptance_id text REFERENCES platform_agreement_acceptances(id) ON DELETE RESTRICT,
 actor_id text NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
 action text NOT NULL CHECK (action IN ('REQUEST_SIGNATURE','WITHDRAW')),
 signatory_id text REFERENCES users(id) ON DELETE RESTRICT,
 status text NOT NULL CHECK (status IN ('QUEUED','SENT','FAILED','RECORDED')),
 reason text,
 provider_message_id text,
 created_at timestamptz NOT NULL DEFAULT now(),
 CHECK ((agency_contract_id IS NOT NULL)::int + (acceptance_id IS NOT NULL)::int = 1)
);
--> statement-breakpoint
CREATE UNIQUE INDEX agreement_register_withdrawal_acceptance_idx ON agreement_register_actions(acceptance_id) WHERE action='WITHDRAW';
--> statement-breakpoint
CREATE INDEX agreement_register_agency_idx ON agreement_register_actions(agency_contract_id,created_at DESC);
--> statement-breakpoint
CREATE TABLE agreement_sign_authorizations (
 id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
 contract_id text NOT NULL REFERENCES lender_agency_contracts(id) ON DELETE RESTRICT,
 user_id text NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
 side text NOT NULL CHECK (side IN ('LENDER','PLATFORM')),
 digest text NOT NULL,
 image_encrypted text NOT NULL,
 authenticated_at timestamptz NOT NULL,
 expires_at timestamptz NOT NULL,
 revoked_at timestamptz,
 consumed_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE UNIQUE INDEX agreement_sign_authorization_active_idx ON agreement_sign_authorizations(contract_id,user_id) WHERE revoked_at IS NULL AND consumed_at IS NULL;
--> statement-breakpoint
ALTER TABLE personal_agreements ADD COLUMN signature_protocol integer NOT NULL DEFAULT 1;
--> statement-breakpoint
ALTER TABLE personal_agreements ALTER COLUMN signature_protocol SET DEFAULT 2;
--> statement-breakpoint
CREATE TABLE personal_lender_signatures (
 agreement_id text PRIMARY KEY REFERENCES personal_agreements(id) ON DELETE RESTRICT,
 user_id text NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
 digest text NOT NULL,
 image_encrypted text NOT NULL,
 authenticated_at timestamptz NOT NULL,
 signed_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE agreement_register_actions ADD COLUMN personal_agreement_id text REFERENCES personal_agreements(id) ON DELETE RESTRICT;
--> statement-breakpoint
ALTER TABLE agreement_register_actions DROP CONSTRAINT agreement_register_actions_check;
--> statement-breakpoint
ALTER TABLE agreement_register_actions ADD CONSTRAINT agreement_register_single_source CHECK (
 (agency_contract_id IS NOT NULL)::int + (acceptance_id IS NOT NULL)::int + (personal_agreement_id IS NOT NULL)::int = 1
);
--> statement-breakpoint
CREATE INDEX agreement_register_personal_idx ON agreement_register_actions(personal_agreement_id,created_at DESC);
