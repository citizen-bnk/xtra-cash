CREATE TABLE partner_email_forward_rules (
 id text PRIMARY KEY,
 case_id text NOT NULL REFERENCES partner_compliance_cases(id),
 message_id text NOT NULL REFERENCES partner_correspondence(id),
 root_message_id text NOT NULL,
 authorized_by text NOT NULL REFERENCES users(id),
 active boolean NOT NULL DEFAULT true,
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(case_id,root_message_id)
);
--> statement-breakpoint
CREATE TABLE partner_email_forwards (
 message_id text PRIMARY KEY REFERENCES partner_correspondence(id),
 rule_id text REFERENCES partner_email_forward_rules(id),
 authorized_by text NOT NULL REFERENCES users(id),
 recipient text NOT NULL,
 status text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE partner_email_acknowledgements (
 message_id text PRIMARY KEY REFERENCES partner_correspondence(id),
 status text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now()
);
