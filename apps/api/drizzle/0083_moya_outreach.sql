ALTER TABLE chat_conversations ADD COLUMN IF NOT EXISTS moya_outreach_consent_at timestamptz;
--> statement-breakpoint
ALTER TABLE chat_conversations ADD COLUMN IF NOT EXISTS moya_outreach_opt_out boolean NOT NULL DEFAULT false;
--> statement-breakpoint
ALTER TABLE growth_posts ADD COLUMN IF NOT EXISTS moya_trigger text NOT NULL DEFAULT 'GENERAL'
  CHECK (moya_trigger IN ('GENERAL','BILLS_CLEARED','LOAN_SETTLED'));
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS moya_outreach_deliveries (
  id text PRIMARY KEY,
  post_id text NOT NULL REFERENCES growth_posts(id),
  conversation_id text NOT NULL REFERENCES chat_conversations(id),
  user_id text NOT NULL REFERENCES users(id),
  status text NOT NULL CHECK (status IN ('SENDING','SENT','UNCERTAIN')),
  provider_event_id text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(post_id,user_id)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS moya_outreach_recent_idx ON moya_outreach_deliveries(user_id,created_at DESC);
