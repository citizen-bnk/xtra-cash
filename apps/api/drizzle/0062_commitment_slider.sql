ALTER TABLE lender_fee_commitments ADD COLUMN requested_commitment_cents integer CHECK (requested_commitment_cents > 0);
--> statement-breakpoint
ALTER TABLE lender_fee_commitments DROP COLUMN commitment_cents;
--> statement-breakpoint
ALTER TABLE lender_fee_commitments ADD COLUMN commitment_cents integer GENERATED ALWAYS AS (
  greatest(1, round(projected_fees_cents::numeric * commitment_rate_bps / 10000)::integer, coalesce(requested_commitment_cents, 0))
) STORED;
