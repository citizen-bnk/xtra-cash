CREATE TABLE service_providers (
  id text PRIMARY KEY,
  slug text NOT NULL UNIQUE,
  legal_name text NOT NULL,
  display_name text NOT NULL,
  registration_number text,
  regulatory_register text,
  regulatory_status text NOT NULL DEFAULT 'UNVERIFIED' CHECK (regulatory_status IN ('UNVERIFIED','REGISTERED_TPPP','REGISTERED_SO','OTHER','NOT_APPLICABLE')),
  sponsoring_bank text,
  contact_name text,
  contact_email text,
  contact_phone text,
  verification_source_url text,
  verification_checked_at date,
  commercial_status text NOT NULL DEFAULT 'DISCOVERED' CHECK (commercial_status IN ('DISCOVERED','OUTREACH','ONBOARDING','CONTRACTED','SUSPENDED')),
  commercial_evidence_url text,
  notes text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE service_provider_platforms (
  id text PRIMARY KEY,
  provider_id text NOT NULL REFERENCES service_providers(id) ON DELETE CASCADE,
  platform_key text NOT NULL,
  name text NOT NULL,
  service_type text NOT NULL,
  status text NOT NULL DEFAULT 'PROPOSAL_ONLY' CHECK (status IN ('PROPOSAL_ONLY','CONFIRMATION_REQUIRED','CONFIRMED','SANDBOX_READY','PRODUCTION_APPROVED','SUSPENDED')),
  source_note text NOT NULL DEFAULT '',
  evidence_url text,
  confirmed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(provider_id, platform_key)
);
--> statement-breakpoint
CREATE TABLE lender_agreements (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  lender_id text NOT NULL REFERENCES lender_orgs(id) ON DELETE CASCADE,
  provider_case_id text,
  agreement_type text NOT NULL CHECK (agreement_type IN ('XTRACASH_AGENCY_SAAS','SERVICE_FEES_SLA','DATA_PROCESSING','COLLECTIONS_ADMIN_AUTHORITY','PROVIDER_MERCHANT_TERMS','PROVIDER_MANDATE_TERMS','WHOLESALE_FACILITY','BACKUP_STEP_IN')),
  title text NOT NULL,
  version text NOT NULL,
  status text NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT','LEGAL_REVIEW','READY_TO_SIGN','SENT_FOR_SIGNATURE','PARTIALLY_SIGNED','EXECUTED','REJECTED','SUPERSEDED')),
  storage_key text REFERENCES stored_files(key) ON DELETE RESTRICT,
  original_name text,
  source_link text,
  signed_by text,
  signed_at timestamptz,
  reviewed_by text REFERENCES users(id),
  notes text NOT NULL DEFAULT '',
  created_by text REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(lender_id, agreement_type, version)
);
--> statement-breakpoint
CREATE TABLE lender_provider_cases (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  lender_id text NOT NULL REFERENCES lender_orgs(id) ON DELETE CASCADE,
  provider_id text NOT NULL REFERENCES service_providers(id),
  platform_id text NOT NULL REFERENCES service_provider_platforms(id),
  status text NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT','AWAITING_LENDER','SUBMITTED_TO_PROVIDER','UNDER_REVIEW','PROVIDER_APPROVED','SANDBOX','PRODUCTION_REVIEW','PRODUCTION_APPROVED','DECLINED','PAUSED','CLOSED')),
  provider_reference text,
  secure_intake_url text,
  evidence_storage_key text REFERENCES stored_files(key) ON DELETE RESTRICT,
  evidence_name text,
  next_action text NOT NULL DEFAULT 'Confirm lender authority and prepare the referral.',
  notes text NOT NULL DEFAULT '',
  updated_by text REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX lender_provider_cases_lender_idx ON lender_provider_cases(lender_id, updated_at DESC);
CREATE INDEX lender_provider_cases_status_idx ON lender_provider_cases(status, updated_at DESC);
CREATE UNIQUE INDEX lender_provider_cases_one_open_platform_idx
  ON lender_provider_cases(lender_id, platform_id)
  WHERE status NOT IN ('CLOSED','DECLINED');
--> statement-breakpoint
CREATE TABLE lender_provider_case_documents (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  case_id text NOT NULL REFERENCES lender_provider_cases(id) ON DELETE CASCADE,
  source_kind text NOT NULL CHECK (source_kind IN ('ACCREDITATION','AGREEMENT','LEGAL_ACCEPTANCE')),
  accreditation_document_id text REFERENCES accreditation_documents(id) ON DELETE RESTRICT,
  lender_agreement_id text REFERENCES lender_agreements(id) ON DELETE RESTRICT,
  legal_acceptance_id text,
  required_by_provider boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'LINKED' CHECK (status IN ('LINKED','READY','SUBMITTED_TO_PROVIDER','ACCEPTED_BY_PROVIDER','REJECTED_BY_PROVIDER','NOT_REQUIRED')),
  provider_reference text,
  note text NOT NULL DEFAULT '',
  linked_by text REFERENCES users(id),
  submitted_by text REFERENCES users(id),
  submitted_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((source_kind='ACCREDITATION' AND accreditation_document_id IS NOT NULL AND lender_agreement_id IS NULL AND legal_acceptance_id IS NULL)
      OR (source_kind='AGREEMENT' AND lender_agreement_id IS NOT NULL AND accreditation_document_id IS NULL AND legal_acceptance_id IS NULL)
      OR (source_kind='LEGAL_ACCEPTANCE' AND legal_acceptance_id IS NOT NULL AND accreditation_document_id IS NULL AND lender_agreement_id IS NULL))
);
--> statement-breakpoint
CREATE INDEX lender_provider_case_documents_case_idx ON lender_provider_case_documents(case_id, updated_at DESC);
--> statement-breakpoint
CREATE UNIQUE INDEX lender_provider_case_documents_accreditation_unique_idx ON lender_provider_case_documents(case_id,accreditation_document_id) WHERE accreditation_document_id IS NOT NULL;
--> statement-breakpoint
CREATE UNIQUE INDEX lender_provider_case_documents_agreement_unique_idx ON lender_provider_case_documents(case_id,lender_agreement_id) WHERE lender_agreement_id IS NOT NULL;
--> statement-breakpoint
CREATE UNIQUE INDEX lender_provider_case_documents_legal_acceptance_unique_idx ON lender_provider_case_documents(case_id,legal_acceptance_id) WHERE legal_acceptance_id IS NOT NULL;
--> statement-breakpoint
ALTER TABLE lender_agreements
  ADD CONSTRAINT lender_agreements_provider_case_fk
  FOREIGN KEY (provider_case_id) REFERENCES lender_provider_cases(id) ON DELETE SET NULL;
CREATE TABLE provider_communications (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  case_id text NOT NULL REFERENCES lender_provider_cases(id) ON DELETE CASCADE,
  provider_id text NOT NULL REFERENCES service_providers(id),
  channel text NOT NULL CHECK (channel IN ('EMAIL')),
  recipient text NOT NULL,
  subject text NOT NULL,
  status text NOT NULL CHECK (status IN ('QUEUED','SENT','FAILED')),
  provider_message_id text,
  error_code text,
  sent_by text REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  sent_at timestamptz
);
--> statement-breakpoint
CREATE INDEX provider_communications_case_idx ON provider_communications(case_id, created_at DESC);
--> statement-breakpoint
ALTER TABLE provider_communications ADD COLUMN attachment_manifest jsonb NOT NULL DEFAULT '[]'::jsonb;
--> statement-breakpoint
ALTER TABLE lender_agency_signatures ADD COLUMN IF NOT EXISTS consent_version text NOT NULL DEFAULT 'agency-name-v1';
--> statement-breakpoint
CREATE TABLE lender_agency_downloads (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  contract_id text NOT NULL REFERENCES lender_agency_contracts(id) ON DELETE RESTRICT,
  lender_id text NOT NULL REFERENCES lender_orgs(id) ON DELETE RESTRICT,
  actor_id text NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  format text NOT NULL CHECK (format IN ('pdf','docx')),
  downloaded_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX lender_agency_downloads_contract_idx ON lender_agency_downloads(contract_id,downloaded_at DESC);
--> statement-breakpoint
CREATE TABLE platform_agreement_templates (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  agreement_type text NOT NULL,
  audience text NOT NULL CHECK (audience IN ('LENDER','PARTNER')),
  title text NOT NULL,
  version text NOT NULL,
  terms text NOT NULL,
  legal_approval_ref text NOT NULL,
  status text NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT','ACTIVE','RETIRED')),
  created_by text REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(agreement_type,audience,version)
);
--> statement-breakpoint
CREATE UNIQUE INDEX platform_agreement_one_active_idx ON platform_agreement_templates(agreement_type,audience) WHERE status='ACTIVE';
--> statement-breakpoint
CREATE TABLE platform_agreement_acceptances (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  template_id text NOT NULL REFERENCES platform_agreement_templates(id) ON DELETE RESTRICT,
  lender_id text NOT NULL REFERENCES lender_orgs(id) ON DELETE RESTRICT,
  user_id text NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  title text NOT NULL,
  agreement_type text NOT NULL,
  version text NOT NULL,
  legal_approval_ref text NOT NULL,
  rendered_terms text NOT NULL,
  party_snapshot jsonb NOT NULL,
  digest text NOT NULL CHECK (digest ~ '^[0-9a-f]{64}$'),
  signature_name text NOT NULL,
  authentication_at timestamptz NOT NULL,
  accepted_at timestamptz NOT NULL DEFAULT now(),
  consent_version text NOT NULL DEFAULT 'checkbox-e-sign-v1'
);
--> statement-breakpoint
CREATE INDEX platform_agreement_acceptances_lender_idx ON platform_agreement_acceptances(lender_id,accepted_at DESC);
--> statement-breakpoint
CREATE TABLE platform_agreement_events (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  acceptance_id text NOT NULL REFERENCES platform_agreement_acceptances(id) ON DELETE RESTRICT,
  actor_id text NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  event_type text NOT NULL CHECK (event_type IN ('DOWNLOAD','SHARED')),
  recipient text,
  format text NOT NULL DEFAULT 'pdf' CHECK (format IN ('pdf')),
  created_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX platform_agreement_events_acceptance_idx ON platform_agreement_events(acceptance_id,created_at DESC);
--> statement-breakpoint
ALTER TABLE lender_provider_case_documents ADD CONSTRAINT lender_provider_case_documents_legal_acceptance_fk
  FOREIGN KEY (legal_acceptance_id) REFERENCES platform_agreement_acceptances(id) ON DELETE RESTRICT;
--> statement-breakpoint
INSERT INTO service_providers
  (id, slug, legal_name, display_name, registration_number, regulatory_register, regulatory_status, sponsoring_bank,
   contact_name, contact_email, verification_source_url, verification_checked_at, commercial_status, notes)
VALUES
  ('flexifusions-sa', 'flexifusions', 'Flexifusions (Pty) Ltd', 'FlexiFusions', NULL, NULL, 'UNVERIFIED', NULL,
   NULL, NULL, NULL,
   NULL, 'DISCOVERED',
   'Provider profile seeded from XTRA-CASH onboarding correspondence. Legal entity details, registration, regulatory status, sponsor, contact routes and product permissions require current provider confirmation. No XTRA-CASH integration or lender approval is implied.')
ON CONFLICT (id) DO NOTHING;
--> statement-breakpoint
INSERT INTO service_provider_platforms (id, provider_id, platform_key, name, service_type, status, source_note) VALUES
  ('flexifusions-lender-onboarding', 'flexifusions-sa', 'LENDER_ONBOARDING', 'Microlender collector registration', 'Lender/merchant onboarding', 'CONFIRMATION_REQUIRED', 'A provider-specific registration case must be opened for every microlender. Confirm the current provider application, secure submission route, required terms and eligibility directly.'),
  ('flexifusions-veriflow', 'flexifusions-sa', 'VERIFLOW', 'VeriFlow', 'Identity and verification', 'PROPOSAL_ONLY', 'Listed in the 4 December 2026 proposal and onboarding correspondence; exact lender workflow, API and entitlement require provider confirmation.'),
  ('flexifusions-click2pay-card', 'flexifusions-sa', 'CLICK2PAY_CARD', 'Click2Pay card payments', 'Card payments', 'PROPOSAL_ONLY', 'Listed in the 4 December 2026 proposal; lender eligibility, acquiring route, price and production approval require confirmation.'),
  ('flexifusions-click2pay-debicheck', 'flexifusions-sa', 'CLICK2PAY_DEBICHECK', 'Click2Pay DebiCheck', 'Authenticated collections', 'PROPOSAL_ONLY', 'Listed in the 4 December 2026 proposal; mandate, lender approval and API scope require confirmation.'),
  ('flexifusions-click2pay-registered-mandate', 'flexifusions-sa', 'CLICK2PAY_REGISTERED_MANDATE', 'Click2Pay registered mandates', 'Mandate collections', 'PROPOSAL_ONLY', 'Listed in the 4 December 2026 proposal; supported lender/product and settlement model require confirmation.'),
  ('flexifusions-click2pay-eft-credit', 'flexifusions-sa', 'CLICK2PAY_EFT_CREDIT', 'Click2Pay EFT credits', 'EFT credits and payouts', 'PROPOSAL_ONLY', 'Listed in the 4 December 2026 proposal; beneficiary eligibility, settlement and pricing require confirmation.')
ON CONFLICT (id) DO NOTHING;
--> statement-breakpoint
INSERT INTO lender_provider_cases(id,lender_id,provider_id,platform_id,status,next_action,notes)
SELECT gen_random_uuid()::text,l.id,'flexifusions-sa',p.id,'DRAFT',
  'Complete the lender–XTRA-CASH agreements and verify lender authority before sending a provider referral.',
  'Automatically created for agency-model microlender onboarding. No provider referral has been sent.'
FROM lender_orgs l CROSS JOIN service_provider_platforms p
WHERE l.agency_onboarding=true AND p.provider_id='flexifusions-sa' AND p.platform_key='LENDER_ONBOARDING'
ON CONFLICT DO NOTHING;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION create_flexifusions_lender_case() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.agency_onboarding THEN
    INSERT INTO lender_provider_cases(id,lender_id,provider_id,platform_id,status,next_action,notes)
    SELECT gen_random_uuid()::text,NEW.id,'flexifusions-sa',p.id,'DRAFT',
      'Complete the lender–XTRA-CASH agreements and verify lender authority before sending a provider referral.',
      'Automatically created for agency-model microlender onboarding. No provider referral has been sent.'
    FROM service_provider_platforms p WHERE p.provider_id='flexifusions-sa' AND p.platform_key='LENDER_ONBOARDING'
    ON CONFLICT DO NOTHING;
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER lender_flexifusions_case_after_insert AFTER INSERT OR UPDATE OF agency_onboarding ON lender_orgs
FOR EACH ROW EXECUTE FUNCTION create_flexifusions_lender_case();
