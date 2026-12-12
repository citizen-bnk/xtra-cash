CREATE TABLE IF NOT EXISTS chat_channel_status (
  provider text PRIMARY KEY,
  status text NOT NULL DEFAULT 'UNKNOWN',
  status_detail text,
  last_status_at timestamptz,
  last_inbound_at timestamptz,
  last_outbound_at timestamptz,
  inbound_count integer NOT NULL DEFAULT 0,
  failure_count integer NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS chat_conversations (
  id text PRIMARY KEY,
  provider text NOT NULL,
  external_contact text NOT NULL,
  user_id text REFERENCES users(id) ON DELETE SET NULL,
  source text NOT NULL DEFAULT 'LIVE',
  state text NOT NULL DEFAULT 'OPEN',
  last_message_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(provider, external_contact, source)
);
CREATE INDEX IF NOT EXISTS chat_conversations_recent_idx ON chat_conversations(last_message_at DESC);

CREATE TABLE IF NOT EXISTS chat_messages (
  id text PRIMARY KEY,
  conversation_id text NOT NULL REFERENCES chat_conversations(id) ON DELETE CASCADE,
  provider text NOT NULL,
  provider_event_id text,
  direction text NOT NULL,
  message_type text NOT NULL DEFAULT 'TEXT',
  content text NOT NULL,
  source text NOT NULL DEFAULT 'LIVE',
  delivery_status text NOT NULL DEFAULT 'RECEIVED',
  occurred_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(provider, provider_event_id)
);
CREATE INDEX IF NOT EXISTS chat_messages_conversation_idx ON chat_messages(conversation_id, occurred_at);

