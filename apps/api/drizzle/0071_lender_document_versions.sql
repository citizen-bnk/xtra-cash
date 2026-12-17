ALTER TABLE accreditation_documents ADD COLUMN version integer NOT NULL DEFAULT 1;
--> statement-breakpoint
WITH ranked AS (
  SELECT id, row_number() OVER (PARTITION BY lender_id, type ORDER BY created_at, id)::integer AS n
  FROM accreditation_documents
)
UPDATE accreditation_documents d SET version = ranked.n FROM ranked WHERE d.id = ranked.id;
