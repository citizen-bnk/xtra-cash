ALTER TABLE users ADD COLUMN IF NOT EXISTS address text;

UPDATE users u
SET address = pv.address
FROM personal_verifications pv
WHERE pv.user_id = u.id AND u.address IS NULL;
