ALTER TABLE lender_agreements DROP CONSTRAINT lender_agreements_agreement_type_check;
--> statement-breakpoint
ALTER TABLE lender_agreements ADD CONSTRAINT lender_agreements_agreement_type_check CHECK (agreement_type IN ('XTRACASH_AGENCY_SAAS','SERVICE_FEES_SLA','DATA_PROCESSING','COLLECTIONS_ADMIN_AUTHORITY','PROVIDER_MERCHANT_TERMS','PROVIDER_MANDATE_TERMS','WHOLESALE_FACILITY','BACKUP_STEP_IN','NDA_NON_CIRCUMVENTION'));
--> statement-breakpoint
ALTER TABLE partner_compliance_cases ADD COLUMN office_copy_email text;
--> statement-breakpoint
INSERT INTO platform_agreement_templates(id,agreement_type,audience,title,version,terms,legal_approval_ref,status)
VALUES ('xtra-lender-nda-draft-v1','NDA_NON_CIRCUMVENTION','LENDER','Lender confidentiality and non-circumvention agreement','draft-1',
$nda$DRAFT FOR LEGAL REVIEW
Parties and purpose
{{platform.name}} and {{lender.name}} (registration {{lender.registrationNumber}}, NCR reference {{lender.ncrNumber}}) intend to exchange information to evaluate and administer lender onboarding and partner services. Effective date: {{effectiveDate}}. Authorised lender representative: {{signatory.name}}.
Confidential information
Each party will protect non-public commercial, technical, customer and partner information received for this purpose, use it only for that purpose and disclose it only to personnel or professional advisers who need it and owe equivalent confidentiality duties. Each party remains responsible for its permitted recipients. Information already lawfully known, independently developed, public without breach or lawfully received from another source is excluded.
Partner relationships
For introductions made through XTRA-CASH under the parties' agreed services, the lender will use the agreed correspondence channel and will not knowingly bypass XTRA-CASH to avoid agreed fees or obtain the same introduced services directly without XTRA-CASH's written consent. Existing relationships independently documented before introduction and communications required by law, a regulator or the provider's verification process remain permitted. Direct personal verification must use private channels.
Required disclosure and security
Where disclosure is legally required, the recipient will give notice where lawful and limit disclosure to what is required. The parties will use reasonable safeguards, promptly report suspected unauthorised disclosure and return or securely delete information when no longer needed, subject to lawful retention.
Duration and remedies
The proposed confidentiality and non-circumvention period is 24 months from the effective date, subject to the final approved agreement. Confidentiality of personal information remains subject to applicable law. The parties may seek remedies available under applicable law. Nothing grants authority to collect funds, bind a provider or restrict lawful regulatory reporting.
Governing law and acceptance
The proposed governing law is South African law. Acceptance requires an authorised representative to review and electronically sign the approved version. Any changes require a new version and acceptance.$nda$,
'PENDING LEGAL REVIEW','DRAFT') ON CONFLICT (agreement_type,audience,version) DO NOTHING;
--> statement-breakpoint
INSERT INTO partner_compliance_cases(id,entity_key,lender_id,inbox_address,inbox_enabled)
SELECT gen_random_uuid()::text,l.id,l.id,'precious-affinity@partners.xtra-cash.com',false FROM lender_orgs l
WHERE l.id='0ea7458b-8c1e-4f3e-b361-2041dd90e23a'
AND NOT EXISTS (SELECT 1 FROM partner_compliance_cases WHERE inbox_address='precious-affinity@partners.xtra-cash.com')
ON CONFLICT (entity_key) DO NOTHING;
--> statement-breakpoint
UPDATE partner_compliance_cases SET inbox_address='precious-affinity@partners.xtra-cash.com',updated_at=now()
WHERE lender_id='0ea7458b-8c1e-4f3e-b361-2041dd90e23a' AND inbox_address IS NULL
AND NOT EXISTS (SELECT 1 FROM partner_compliance_cases WHERE inbox_address='precious-affinity@partners.xtra-cash.com');
--> statement-breakpoint
UPDATE partner_compliance_cases SET office_copy_email='phafanep@gmail.com',updated_at=now()
WHERE lender_id='0ea7458b-8c1e-4f3e-b361-2041dd90e23a' AND office_copy_email IS NULL;
--> statement-breakpoint
UPDATE service_providers SET contact_email='tayne@flexifusions.co.za',contact_name=COALESCE(contact_name,'Tayne Meyer'),updated_at=now()
WHERE id='flexifusions-sa' AND contact_email IS NULL;
--> statement-breakpoint
CREATE UNIQUE INDEX provider_intro_once_idx ON provider_communications(case_id) WHERE subject LIKE 'Partner onboarding enquiry%';
