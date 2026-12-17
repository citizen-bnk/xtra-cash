CREATE TABLE lender_agency_forwards (
 id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
 contract_id text NOT NULL REFERENCES lender_agency_contracts(id),
 actor_id text NOT NULL REFERENCES users(id),
 recipient text NOT NULL,
 status text NOT NULL CHECK (status IN ('QUEUED','SENT','FAILED')),
 provider_message_id text,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX lender_agency_forwards_contract_idx ON lender_agency_forwards(contract_id,created_at DESC);
