CREATE TABLE loan_collection_attempts (
 id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
 loan_id text NOT NULL REFERENCES loans(id),
 requested_by text REFERENCES users(id),
 source text NOT NULL CHECK(source IN ('MANUAL','SCHEDULED','WALLET_CREDIT')),
 status text NOT NULL CHECK(status IN ('RUNNING','COLLECTED','PARTIAL','NO_FUNDS','NO_AUTHORIZATION','FAILED')),
 overdue_cents integer NOT NULL CHECK(overdue_cents>0),
 collected_cents integer NOT NULL DEFAULT 0 CHECK(collected_cents>=0),
 created_at timestamptz NOT NULL DEFAULT now(),
 finished_at timestamptz,
 next_attempt_at timestamptz NOT NULL DEFAULT now()+interval '12 hours',
 failure_reason text
);
--> statement-breakpoint
CREATE INDEX loan_collection_attempts_history ON loan_collection_attempts(loan_id,created_at DESC);
