CREATE TABLE IF NOT EXISTS moya_service_drafts (
  conversation_id text PRIMARY KEY REFERENCES chat_conversations(id) ON DELETE CASCADE,
  service text NOT NULL CHECK (service IN ('LOAN','BILL')),
  step text NOT NULL,
  application_key text NOT NULL DEFAULT gen_random_uuid()::text,
  claimed_email text,
  claimed_mobile text,
  amount_cents integer,
  term_months integer,
  purpose text,
  bill_id text,
  consent_at timestamptz,
  submitted_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);
