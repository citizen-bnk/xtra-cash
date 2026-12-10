CREATE TABLE merchant_wallet_claims (
  id text PRIMARY KEY,
  sender_id text NOT NULL REFERENCES users(id),
  request_id uuid NOT NULL,
  channel text NOT NULL CHECK (channel IN ('email','mobile')),
  recipient text NOT NULL,
  amount_cents integer NOT NULL CHECK (amount_cents BETWEEN 100 AND 1000000),
  status text NOT NULL DEFAULT 'HELD' CHECK (status IN ('HELD','CLAIMED','CANCELLED')),
  claimed_by text REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  resolved_at timestamptz,
  UNIQUE (sender_id, request_id)
);
