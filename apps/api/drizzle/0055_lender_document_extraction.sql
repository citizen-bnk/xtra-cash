ALTER TABLE accreditation_documents
  ADD COLUMN IF NOT EXISTS analysis_status text NOT NULL DEFAULT 'AWAITING_PROVIDER',
  ADD COLUMN IF NOT EXISTS analysis_attempts integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS analysis_started_at timestamptz,
  ADD COLUMN IF NOT EXISTS analysis_processed_at timestamptz,
  ADD COLUMN IF NOT EXISTS analysis_note text NOT NULL DEFAULT 'Waiting for secure document processing.',
  ADD COLUMN IF NOT EXISTS extracted jsonb;

CREATE INDEX IF NOT EXISTS lender_document_analysis_queue_idx
  ON accreditation_documents (analysis_status, created_at);

-- Requeue prior failures once so the corrected page-range and image-normalization
-- paths can process files that failed under the previous reader.
UPDATE vault_processing_jobs j
SET status = 'AWAITING_PROVIDER', attempts = 0, error_code = NULL, started_at = NULL, completed_at = NULL
FROM vault_documents d
WHERE d.id = j.document_id AND j.kind IN ('OCR', 'TRANSACTION_ANALYSIS')
  AND j.status = 'FAILED' AND d.status = 'REVIEW_REQUIRED';

UPDATE vault_documents
SET status = 'PROCESSING', processing_note = 'Retrying with the updated document reader.'
WHERE status = 'REVIEW_REQUIRED' AND id IN (
  SELECT document_id FROM vault_processing_jobs WHERE status = 'AWAITING_PROVIDER'
);

UPDATE accreditation_documents
SET analysis_status = 'AWAITING_PROVIDER', analysis_attempts = 0, analysis_started_at = NULL,
    analysis_processed_at = NULL, analysis_note = 'Retrying with the updated document reader.'
WHERE analysis_status = 'FAILED';
