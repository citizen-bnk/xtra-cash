ALTER TABLE users
  ADD COLUMN wallet_account_number text;
--> statement-breakpoint
UPDATE users
SET wallet_account_number = 'XCW' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12))
WHERE wallet_account_number IS NULL;
--> statement-breakpoint
ALTER TABLE users
  ALTER COLUMN wallet_account_number SET DEFAULT 'XCW' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12)),
  ALTER COLUMN wallet_account_number SET NOT NULL;
--> statement-breakpoint
CREATE UNIQUE INDEX users_wallet_account_number_unique ON users(wallet_account_number);
--> statement-breakpoint
CREATE TABLE wallet_transfers (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  reference text NOT NULL UNIQUE,
  payer_user_id text NOT NULL REFERENCES users(id),
  receiver_user_id text NOT NULL REFERENCES users(id),
  amount_cents integer NOT NULL CHECK (amount_cents BETWEEN 100 AND 1000000),
  idempotency_key text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (payer_user_id <> receiver_user_id),
  UNIQUE(payer_user_id, idempotency_key)
);
--> statement-breakpoint
CREATE INDEX wallet_transfers_payer_created ON wallet_transfers(payer_user_id, created_at DESC);
--> statement-breakpoint
CREATE INDEX wallet_transfers_receiver_created ON wallet_transfers(receiver_user_id, created_at DESC);
