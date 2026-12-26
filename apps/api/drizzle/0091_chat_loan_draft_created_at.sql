ALTER TABLE moya_service_drafts
  ADD COLUMN IF NOT EXISTS created_at timestamptz;

UPDATE moya_service_drafts d
SET created_at = COALESCE(
  (SELECT min(m.occurred_at) FROM chat_messages m
   WHERE m.conversation_id=d.conversation_id AND m.direction='INBOUND' AND m.source='LIVE'),
  d.submitted_at,
  d.updated_at
)
WHERE d.created_at IS NULL;

ALTER TABLE moya_service_drafts
  ALTER COLUMN created_at SET DEFAULT now(),
  ALTER COLUMN created_at SET NOT NULL;

CREATE INDEX IF NOT EXISTS moya_service_drafts_created_at_idx
  ON moya_service_drafts (created_at DESC);
