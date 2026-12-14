CREATE TABLE IF NOT EXISTS chat_message_status_events (
  provider text NOT NULL,
  event_id text NOT NULL,
  recipient_id text NOT NULL,
  status text NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(provider, event_id)
);

CREATE INDEX IF NOT EXISTS chat_message_status_events_received_idx
  ON chat_message_status_events(received_at DESC);
