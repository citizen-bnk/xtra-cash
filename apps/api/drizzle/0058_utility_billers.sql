CREATE TABLE utility_billers (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  slug text NOT NULL UNIQUE,
  name text NOT NULL,
  category text NOT NULL DEFAULT 'UTILITIES',
  provider_key text NOT NULL,
  status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','ACTIVE','SUSPENDED')),
  connection_status text NOT NULL DEFAULT 'NOT_CONNECTED' CHECK (connection_status IN ('NOT_CONNECTED','SANDBOX','LIVE','ERROR')),
  capabilities jsonb NOT NULL DEFAULT '{"accountLookup":true,"billFetch":true,"payment":true}'::jsonb,
  last_checked_at timestamptz,
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE utility_biller_accounts (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  biller_id text NOT NULL REFERENCES utility_billers(id),
  account_reference_encrypted text NOT NULL,
  account_reference_masked text NOT NULL,
  nickname text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','ACTIVE','ERROR','REMOVED')),
  provider_account_id text,
  last_synced_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(user_id,biller_id,account_reference_masked)
);
CREATE INDEX utility_accounts_user_idx ON utility_biller_accounts(user_id,created_at DESC);
CREATE TABLE utility_bills (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  account_id text NOT NULL REFERENCES utility_biller_accounts(id) ON DELETE CASCADE,
  provider_reference text NOT NULL,
  period_label text,
  due_date date,
  amount_cents integer NOT NULL CHECK (amount_cents > 0),
  outstanding_cents integer NOT NULL CHECK (outstanding_cents >= 0),
  status text NOT NULL DEFAULT 'DUE' CHECK (status IN ('DUE','PAYMENT_PENDING','PAID','OVERDUE','CANCELLED')),
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  fetched_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(account_id,provider_reference)
);
CREATE INDEX utility_bills_account_idx ON utility_bills(account_id,fetched_at DESC);
CREATE TABLE utility_bill_payments (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  bill_id text NOT NULL REFERENCES utility_bills(id),
  user_id text NOT NULL REFERENCES users(id),
  amount_cents integer NOT NULL CHECK (amount_cents > 0),
  idempotency_key text NOT NULL,
  status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','SUBMITTED','CONFIRMED','FAILED')),
  wallet_journal_id text,
  provider_reference text,
  failure_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(user_id,idempotency_key)
);
CREATE TABLE utility_bill_rules (
  account_id text PRIMARY KEY REFERENCES utility_biller_accounts(id) ON DELETE CASCADE,
  threshold_cents integer NOT NULL CHECK (threshold_cents > 0),
  max_payment_cents integer NOT NULL CHECK (max_payment_cents > 0),
  enabled boolean NOT NULL DEFAULT false,
  wallet_only boolean NOT NULL DEFAULT true CHECK (wallet_only = true),
  consented_at timestamptz,
  last_evaluated_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO utility_billers(slug,name,category,provider_key,status,connection_status,last_error)
VALUES ('meerkat-utilities','Meerkat Utilities','UTILITIES','MEERKAT_UTILITIES','PENDING','NOT_CONNECTED','Partner API access and production credentials are not configured.')
ON CONFLICT (slug) DO NOTHING;
