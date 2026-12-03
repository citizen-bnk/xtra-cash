CREATE TABLE application_lender_messages (
 id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
 application_id text NOT NULL REFERENCES personal_loan_applications(id),
 lender_id text NOT NULL REFERENCES lender_orgs(id),
 sender_id text NOT NULL REFERENCES users(id),
 body text NOT NULL CHECK (length(trim(body)) BETWEEN 1 AND 2000),
 client_key text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(sender_id,client_key)
);
CREATE INDEX application_lender_messages_thread ON application_lender_messages(application_id,lender_id,created_at DESC);
