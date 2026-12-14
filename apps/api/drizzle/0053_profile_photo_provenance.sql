ALTER TABLE customer_profile_photos
  ADD COLUMN IF NOT EXISTS source text NOT NULL DEFAULT 'USER_UPLOAD',
  ADD COLUMN IF NOT EXISTS verification_status text NOT NULL DEFAULT 'UNVERIFIED',
  ADD COLUMN IF NOT EXISTS source_document_id text REFERENCES vault_documents(id) ON DELETE SET NULL;
