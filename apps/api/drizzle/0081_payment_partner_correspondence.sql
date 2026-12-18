CREATE TABLE payment_partner_contacts (
 id text PRIMARY KEY, case_id text NOT NULL REFERENCES lender_provider_cases(id),
 name text NOT NULL, email text NOT NULL, verified_by text NOT NULL REFERENCES users(id),
 verified_at timestamptz NOT NULL DEFAULT now(), active boolean NOT NULL DEFAULT true,
 UNIQUE(case_id,email)
);
--> statement-breakpoint
CREATE TABLE payment_partner_document_rules (
 lender_id text NOT NULL REFERENCES lender_orgs(id), source_kind text NOT NULL, document_id text NOT NULL,
 secure_upload_only boolean NOT NULL DEFAULT true, reason text NOT NULL,
 updated_by text NOT NULL REFERENCES users(id), updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(lender_id,source_kind,document_id)
);
--> statement-breakpoint
CREATE TABLE payment_partner_document_processes (
 lender_id text NOT NULL REFERENCES lender_orgs(id), case_id text NOT NULL REFERENCES lender_provider_cases(id),
 source_kind text NOT NULL, document_id text NOT NULL, process_key text NOT NULL,
 assigned_by text NOT NULL REFERENCES users(id), assigned_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(lender_id,case_id,source_kind,document_id,process_key)
);
--> statement-breakpoint
CREATE TABLE payment_partner_threads (
 id text PRIMARY KEY, lender_id text NOT NULL REFERENCES lender_orgs(id),
 case_id text NOT NULL REFERENCES lender_provider_cases(id), created_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE payment_partner_messages (
 id text PRIMARY KEY, thread_id text NOT NULL REFERENCES payment_partner_threads(id),
 lender_id text NOT NULL REFERENCES lender_orgs(id), case_id text NOT NULL REFERENCES lender_provider_cases(id),
 direction text NOT NULL DEFAULT 'OUTBOUND' CHECK(direction IN ('OUTBOUND','INBOUND')),
 status text NOT NULL DEFAULT 'DRAFT' CHECK(status IN ('DRAFT','SENDING','ACCEPTED','DELIVERED','BOUNCED','COMPLAINED','FAILED','DELIVERY_UNCONFIRMED','RECEIVED')),
 process_key text NOT NULL DEFAULT 'OTHER', purpose text NOT NULL DEFAULT '', subject text NOT NULL, body text NOT NULL DEFAULT '',
 contact_id text REFERENCES payment_partner_contacts(id), cc_contact_ids jsonb NOT NULL DEFAULT '[]',
 document_refs jsonb NOT NULL DEFAULT '[]', revision integer NOT NULL DEFAULT 1,
 reply_to_id text REFERENCES payment_partner_messages(id),
 review_snapshot jsonb, review_file_keys jsonb, review_digest text, reviewed_revision integer,
 provider_email_id text UNIQUE, internet_message_id text, provider_event_at timestamptz,
 created_by text REFERENCES users(id), sent_by text REFERENCES users(id),
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(), sent_at timestamptz,
 CHECK(direction='INBOUND' OR created_by IS NOT NULL)
);
--> statement-breakpoint
CREATE INDEX payment_partner_messages_lender ON payment_partner_messages(lender_id,created_at DESC);
--> statement-breakpoint
CREATE INDEX payment_partner_messages_thread ON payment_partner_messages(thread_id,created_at);
