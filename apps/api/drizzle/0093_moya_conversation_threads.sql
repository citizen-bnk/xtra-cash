CREATE TABLE IF NOT EXISTS moya_conversation_threads (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  conversation_id text NOT NULL REFERENCES chat_conversations(id) ON DELETE CASCADE,
  thread_number integer NOT NULL,
  label text NOT NULL DEFAULT 'General help',
  service text CHECK (service IN ('GENERAL','LOAN','BILL')),
  state text NOT NULL DEFAULT 'ACTIVE' CHECK (state IN ('ACTIVE','WAITING','CLOSED')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(conversation_id,thread_number)
);

ALTER TABLE chat_conversations ADD COLUMN IF NOT EXISTS active_thread_id text;
ALTER TABLE moya_service_drafts ADD COLUMN IF NOT EXISTS thread_id text;

-- Preserve each existing conversation and draft as its first topic thread.
INSERT INTO moya_conversation_threads(conversation_id,thread_number,label,service,state,created_at,updated_at)
SELECT c.id,1,COALESCE(d.service,'GENERAL'),d.service,
  CASE WHEN d.step='SUBMITTED' THEN 'WAITING' ELSE 'ACTIVE' END,
  COALESCE(d.created_at,c.last_message_at,now()),COALESCE(d.updated_at,c.last_message_at,now())
FROM chat_conversations c LEFT JOIN moya_service_drafts d ON d.conversation_id=c.id
WHERE c.provider='moya' AND c.source='LIVE'
ON CONFLICT(conversation_id,thread_number) DO NOTHING;

UPDATE moya_service_drafts d SET thread_id=t.id
FROM moya_conversation_threads t WHERE t.conversation_id=d.conversation_id AND t.thread_number=1 AND d.thread_id IS NULL;

UPDATE chat_conversations c SET active_thread_id=t.id
FROM moya_conversation_threads t WHERE t.conversation_id=c.id AND t.thread_number=1 AND c.active_thread_id IS NULL;

ALTER TABLE moya_service_drafts ALTER COLUMN thread_id SET NOT NULL;
ALTER TABLE moya_service_drafts DROP CONSTRAINT IF EXISTS moya_service_drafts_pkey;
ALTER TABLE moya_service_drafts ADD CONSTRAINT moya_service_drafts_pkey PRIMARY KEY(thread_id);
ALTER TABLE moya_service_drafts ADD CONSTRAINT moya_service_drafts_thread_fk FOREIGN KEY(thread_id) REFERENCES moya_conversation_threads(id) ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS moya_threads_conversation_state_idx ON moya_conversation_threads(conversation_id,state,thread_number);
CREATE INDEX IF NOT EXISTS moya_drafts_conversation_updated_idx ON moya_service_drafts(conversation_id,updated_at DESC);

CREATE TABLE IF NOT EXISTS moya_thread_messages (
  thread_id text NOT NULL REFERENCES moya_conversation_threads(id) ON DELETE CASCADE,
  message_id text NOT NULL UNIQUE REFERENCES chat_messages(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(thread_id,message_id)
);

INSERT INTO moya_thread_messages(thread_id,message_id)
SELECT t.id,m.id FROM moya_conversation_threads t JOIN chat_messages m ON m.conversation_id=t.conversation_id
WHERE t.thread_number=1 AND m.provider='moya' AND m.source='LIVE'
ON CONFLICT(message_id) DO NOTHING;

ALTER TABLE moya_reply_outbox ADD COLUMN IF NOT EXISTS thread_id text;
UPDATE moya_reply_outbox o SET thread_id=tm.thread_id
FROM moya_thread_messages tm WHERE tm.message_id=o.inbound_message_id AND o.thread_id IS NULL;
ALTER TABLE moya_reply_outbox ADD CONSTRAINT moya_reply_outbox_thread_fk
  FOREIGN KEY(thread_id) REFERENCES moya_conversation_threads(id) ON DELETE SET NULL;
