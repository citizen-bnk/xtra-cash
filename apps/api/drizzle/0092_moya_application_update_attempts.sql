CREATE TABLE IF NOT EXISTS moya_application_update_attempts (
  application_id text NOT NULL,
  conversation_id text NOT NULL,
  notification_key text NOT NULL,
  survey_prompt boolean NOT NULL DEFAULT false,
  status text NOT NULL CHECK (status IN ('SENDING','SENT','UNCERTAIN')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (application_id,conversation_id,notification_key),
  FOREIGN KEY (application_id,conversation_id)
    REFERENCES moya_application_status_tracking(application_id,conversation_id) ON DELETE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS moya_application_update_one_survey
  ON moya_application_update_attempts(application_id,conversation_id)
  WHERE survey_prompt;
