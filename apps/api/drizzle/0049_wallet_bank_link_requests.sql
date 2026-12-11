CREATE TABLE wallet_bank_link_requests (
  id text PRIMARY KEY,
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  bank_code text NOT NULL,
  status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','COMPLETED','CANCELLED')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz
);
--> statement-breakpoint
CREATE UNIQUE INDEX wallet_bank_link_requests_one_pending
  ON wallet_bank_link_requests(user_id,bank_code) WHERE status='PENDING';
--> statement-breakpoint
CREATE INDEX wallet_bank_link_requests_user_status
  ON wallet_bank_link_requests(user_id,status,created_at DESC);
