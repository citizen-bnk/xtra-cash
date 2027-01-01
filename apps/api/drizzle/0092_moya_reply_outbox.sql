CREATE TABLE IF NOT EXISTS moya_reply_outbox (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  inbound_message_id text NOT NULL UNIQUE REFERENCES chat_messages(id) ON DELETE CASCADE,
  conversation_id text NOT NULL REFERENCES chat_conversations(id) ON DELETE CASCADE,
  recipient text NOT NULL,
  reply_text text NOT NULL,
  responses jsonb NOT NULL DEFAULT '[]'::jsonb,
  status text NOT NULL DEFAULT 'READY' CHECK (status IN ('READY','SENDING','SENT','FAILED','CANCELLED')),
  attempt_count integer NOT NULL DEFAULT 0,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  claimed_at timestamptz,
  sent_at timestamptz,
  last_error_type text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

--> statement-breakpoint

CREATE INDEX IF NOT EXISTS moya_reply_outbox_due_idx
  ON moya_reply_outbox (next_attempt_at, created_at)
  WHERE status IN ('READY','SENDING');
