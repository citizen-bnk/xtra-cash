ALTER TABLE personal_loan_applications
  ADD COLUMN IF NOT EXISTS repayment_days integer;

ALTER TABLE loan_offers
  ADD COLUMN IF NOT EXISTS repayment_days integer;

ALTER TABLE loans
  ADD COLUMN IF NOT EXISTS repayment_days integer;

ALTER TABLE personal_loan_applications
  ADD CONSTRAINT personal_loan_repayment_days_check
  CHECK (repayment_days IS NULL OR repayment_days IN (1, 7, 30));

ALTER TABLE loans
  ADD CONSTRAINT loans_repayment_days_check
  CHECK (repayment_days IS NULL OR repayment_days IN (1, 7, 30));

ALTER TABLE loan_offers
  ADD CONSTRAINT loan_offers_repayment_days_check
  CHECK (repayment_days IS NULL OR repayment_days IN (1, 7, 30));
