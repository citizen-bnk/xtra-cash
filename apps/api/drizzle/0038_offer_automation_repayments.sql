ALTER TABLE repayments ADD COLUMN idempotency_key text;
--> statement-breakpoint
ALTER TABLE repayments ADD COLUMN requested_cents integer;
--> statement-breakpoint
CREATE UNIQUE INDEX repayment_loan_request ON repayments(loan_id, idempotency_key);
--> statement-breakpoint
ALTER TABLE lender_verified_assessments DROP CONSTRAINT lender_verified_assessments_pkey;
--> statement-breakpoint
ALTER TABLE lender_verified_assessments ADD PRIMARY KEY(application_id,lender_id,offer_id);
--> statement-breakpoint
DROP INDEX lender_agent_run_step;
--> statement-breakpoint
CREATE UNIQUE INDEX lender_agent_run_step ON lender_agent_runs(application_id,lender_id,step);
--> statement-breakpoint
WITH updated AS (
  UPDATE personal_loan_applications a SET status='OFFERS_AVAILABLE'
  WHERE a.status IN ('SUBMITTED','REFERRED','UNDER_REVIEW')
    AND EXISTS (
      SELECT 1 FROM application_candidate_offers c JOIN loan_offers p ON p.id=c.offer_id
      WHERE c.application_id=a.id AND c.status='SUBMITTED' AND p.active AND NOT p.suspended
        AND (c.decision_payload->>'expiresAt' IS NULL OR (c.decision_payload->>'expiresAt')::timestamptz>now())
    )
  RETURNING a.id
)
INSERT INTO personal_application_events(id,application_id,status,message)
SELECT gen_random_uuid()::text,id,'OFFERS_AVAILABLE','Lender offers are available for comparison.'
FROM updated;
