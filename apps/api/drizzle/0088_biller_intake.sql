CREATE TABLE utility_biller_leads (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  name text NOT NULL,
  name_key text NOT NULL UNIQUE,
  website text,
  contact_email text,
  search_results jsonb NOT NULL DEFAULT '[]'::jsonb,
  search_status text NOT NULL DEFAULT 'PENDING' CHECK (search_status IN ('PENDING','COMPLETE','UNAVAILABLE')),
  status text NOT NULL DEFAULT 'NEW' CHECK (status IN ('NEW','RESEARCHING','CONTACTED','ONBOARDING','CONNECTED','CLOSED')),
  outreach_due_at timestamptz NOT NULL DEFAULT now() + interval '24 hours',
  intro_sent_at timestamptz,
  intro_message_id text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX utility_biller_leads_due_idx ON utility_biller_leads(status,outreach_due_at);
--> statement-breakpoint
CREATE TABLE utility_biller_requests (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  lead_id text NOT NULL REFERENCES utility_biller_leads(id),
  account_reference_encrypted text NOT NULL,
  account_reference_masked text NOT NULL,
  estimated_amount_cents integer CHECK (estimated_amount_cents > 0),
  status text NOT NULL DEFAULT 'AWAITING_BILLER' CHECK (status IN ('AWAITING_BILLER','BILLER_REVIEW','READY_TO_PAY','CLOSED')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(user_id,lead_id,account_reference_masked)
);
CREATE INDEX utility_biller_requests_user_idx ON utility_biller_requests(user_id,created_at DESC);
