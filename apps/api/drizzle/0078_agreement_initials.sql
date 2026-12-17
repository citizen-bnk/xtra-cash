ALTER TABLE lender_agency_signatures ADD COLUMN signer_initials varchar(8);
--> statement-breakpoint
ALTER TABLE platform_agreement_acceptances ADD COLUMN signer_initials varchar(8);
