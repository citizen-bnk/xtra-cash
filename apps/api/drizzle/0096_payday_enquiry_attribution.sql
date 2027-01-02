ALTER TABLE payday_public_enquiries ADD COLUMN IF NOT EXISTS source varchar(80);
ALTER TABLE payday_public_enquiries ADD COLUMN IF NOT EXISTS campaign varchar(120);
