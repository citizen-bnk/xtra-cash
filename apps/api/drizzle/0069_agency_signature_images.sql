ALTER TABLE lender_agency_signatures ADD COLUMN IF NOT EXISTS image_encrypted text;
--> statement-breakpoint
ALTER TABLE platform_agreement_acceptances ADD COLUMN IF NOT EXISTS image_encrypted text;
