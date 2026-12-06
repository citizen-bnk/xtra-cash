ALTER TABLE external_loan_payments ADD COLUMN route text NOT NULL DEFAULT 'WALLET_DEPOSIT'
  CHECK (route IN ('WALLET_DEPOSIT','DIRECT_BANK','PLATFORM_BANK'));
--> statement-breakpoint
ALTER TABLE external_loan_payments ADD COLUMN bank_reference text;
--> statement-breakpoint
ALTER TABLE external_loan_payments ADD COLUMN paid_at timestamptz;
--> statement-breakpoint
CREATE UNIQUE INDEX external_payment_bank_reference_once ON external_loan_payments(bank_reference)
  WHERE bank_reference IS NOT NULL;
--> statement-breakpoint
CREATE TABLE disbursement_proofs (
  id uuid PRIMARY KEY,
  application_id text NOT NULL REFERENCES personal_loan_applications(id),
  storage_key text NOT NULL REFERENCES stored_files(key),
  name text NOT NULL,
  source text NOT NULL CHECK(source IN ('UPLOAD','EMAIL')),
  source_id text UNIQUE,
  uploaded_by text REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX disbursement_proofs_by_application ON disbursement_proofs(application_id,created_at DESC);
--> statement-breakpoint
CREATE INDEX personal_agreement_deposit_reference ON personal_agreements((terms->>'depositReference'));
--> statement-breakpoint
CREATE TABLE wallet_repayment_mandates (
  id uuid PRIMARY KEY,
  loan_id text NOT NULL REFERENCES loans(id),
  terms jsonb NOT NULL,
  accepted_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz,
  notice_reference text,
  notice_delivered_at timestamptz,
  notice_recorded_by text REFERENCES users(id)
);
--> statement-breakpoint
CREATE UNIQUE INDEX wallet_repayment_current ON wallet_repayment_mandates(loan_id) WHERE revoked_at IS NULL;
--> statement-breakpoint
CREATE FUNCTION adjust_disbursement_notice() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.application_id IS NOT NULL AND NEW.title='Funds are in your wallet' AND EXISTS
    (SELECT 1 FROM external_loan_payments WHERE application_id=NEW.application_id AND route<>'WALLET_DEPOSIT') THEN
    NEW.title:='Loan paid to your bank account';
    NEW.body:='Open your loan application to view the payment reference and repayment schedule.';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER disbursement_destination_notice BEFORE INSERT ON activity_notifications
FOR EACH ROW EXECUTE FUNCTION adjust_disbursement_notice();
