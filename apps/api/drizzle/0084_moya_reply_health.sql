ALTER TABLE chat_conversations ADD COLUMN IF NOT EXISTS human_takeover_at timestamptz;
--> statement-breakpoint
UPDATE chat_conversations c SET human_takeover_at=COALESCE(
  (SELECT max(m.occurred_at) FROM chat_messages m WHERE m.conversation_id=c.id AND m.direction='OUTBOUND'),
  c.updated_at
) WHERE c.provider='moya' AND c.state='HUMAN_ACTIVE' AND c.human_takeover_at IS NULL;
--> statement-breakpoint
ALTER TABLE chat_channel_status ADD COLUMN IF NOT EXISTS last_reply_failure_at timestamptz;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS moya_health_checks (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  checked_at timestamptz NOT NULL DEFAULT now(),
  status text NOT NULL,
  detail text NOT NULL,
  provider_http_status integer,
  provider_latency_ms integer,
  unanswered_count integer NOT NULL DEFAULT 0
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS moya_health_checks_checked_idx ON moya_health_checks(checked_at DESC);
