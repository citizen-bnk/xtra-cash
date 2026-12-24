CREATE TABLE IF NOT EXISTS moya_link_challenges (
  id text PRIMARY KEY,
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  code_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS moya_link_challenges_user_idx ON moya_link_challenges(user_id, expires_at DESC);
--> statement-breakpoint
ALTER TABLE chat_conversations ADD COLUMN IF NOT EXISTS linked_at timestamptz;
--> statement-breakpoint
ALTER TABLE chat_conversations ADD COLUMN IF NOT EXISTS consent_expires_at timestamptz;
