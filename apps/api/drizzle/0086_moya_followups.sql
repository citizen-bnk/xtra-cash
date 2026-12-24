CREATE TABLE IF NOT EXISTS moya_followup_attempts (
  id text PRIMARY KEY,
  conversation_id text NOT NULL REFERENCES chat_conversations(id) ON DELETE CASCADE,
  inbound_message_id text NOT NULL REFERENCES chat_messages(id) ON DELETE CASCADE,
  sequence integer NOT NULL CHECK (sequence BETWEEN 1 AND 3),
  status text NOT NULL CHECK (status IN ('SENDING','SENT','UNCERTAIN')),
  provider_event_id text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(conversation_id,inbound_message_id,sequence)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS moya_followup_attempts_conversation_idx ON moya_followup_attempts(conversation_id,created_at DESC);
