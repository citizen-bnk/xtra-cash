-- Product planning is intentionally separate from live offer, accreditation,
-- capacity and finance ledgers. No existing lender gets an activation change.
CREATE TABLE lender_product_preparations (
  lender_id text NOT NULL REFERENCES lender_orgs(id),
  product text NOT NULL CHECK (product IN ('PERSONAL', 'BNPL')),
  proposed_model text NOT NULL CHECK (proposed_model IN ('UNDECIDED', 'PROVIDER_LED', 'CREDIT_MALL')),
  proposed_fee_basis text NOT NULL CHECK (proposed_fee_basis IN ('NOT_AGREED', 'NO_UPFRONT_PROPOSED', 'FIXED_UPFRONT_PROPOSED')),
  proposed_fee_cents integer CHECK (proposed_fee_cents > 0),
  planned_capacity_cents integer CHECK (planned_capacity_cents >= 0),
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by text NOT NULL REFERENCES users(id),
  PRIMARY KEY (lender_id, product),
  CHECK ((proposed_fee_basis = 'FIXED_UPFRONT_PROPOSED') = (proposed_fee_cents IS NOT NULL))
);
