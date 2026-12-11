ALTER TABLE wallet_deposits DROP CONSTRAINT IF EXISTS wallet_deposits_reference_key;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS wallet_deposits_reference_idx ON wallet_deposits(reference);
