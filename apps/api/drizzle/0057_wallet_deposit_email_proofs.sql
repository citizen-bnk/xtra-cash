ALTER TABLE wallet_deposits ADD COLUMN proof_reference text;
--> statement-breakpoint
UPDATE wallet_deposits
SET proof_reference='XCPOP'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,10))
WHERE proof_reference IS NULL;
--> statement-breakpoint
ALTER TABLE wallet_deposits ALTER COLUMN proof_reference SET NOT NULL;
--> statement-breakpoint
CREATE UNIQUE INDEX wallet_deposits_proof_reference_unique ON wallet_deposits(proof_reference);
--> statement-breakpoint
CREATE TABLE wallet_deposit_proofs (
  id text PRIMARY KEY,
  deposit_id text NOT NULL REFERENCES wallet_deposits(id) ON DELETE CASCADE,
  storage_key text NOT NULL REFERENCES stored_files(key),
  name text NOT NULL,
  content_type text NOT NULL,
  source text NOT NULL CHECK (source IN ('EMAIL')),
  source_id text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX wallet_deposit_proof_deposit_created ON wallet_deposit_proofs(deposit_id,created_at DESC);
