ALTER TABLE moya_service_drafts
  ADD COLUMN IF NOT EXISTS application_id text REFERENCES personal_loan_applications(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS last_status_notified text,
  ADD COLUMN IF NOT EXISTS status_feedback_sent_at timestamptz;

CREATE INDEX IF NOT EXISTS moya_service_drafts_application_feedback_idx
  ON moya_service_drafts (submitted_at)
  WHERE service = 'LOAN' AND application_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS moya_application_feedback (
  application_id text NOT NULL REFERENCES personal_loan_applications(id) ON DELETE CASCADE,
  conversation_id text NOT NULL REFERENCES chat_conversations(id) ON DELETE CASCADE,
  rating smallint NOT NULL CHECK (rating BETWEEN 1 AND 5),
  submitted_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (application_id, conversation_id)
);

CREATE TABLE IF NOT EXISTS moya_application_status_tracking (
  application_id text NOT NULL REFERENCES personal_loan_applications(id) ON DELETE CASCADE,
  conversation_id text NOT NULL REFERENCES chat_conversations(id) ON DELETE CASCADE,
  submitted_at timestamptz NOT NULL DEFAULT now(),
  last_status_notified text,
  status_feedback_sent_at timestamptz,
  PRIMARY KEY (application_id, conversation_id)
);

CREATE INDEX IF NOT EXISTS moya_application_status_tracking_due_idx
  ON moya_application_status_tracking (submitted_at)
  WHERE status_feedback_sent_at IS NULL;
