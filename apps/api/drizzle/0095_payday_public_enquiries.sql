CREATE TABLE IF NOT EXISTS payday_public_enquiries (
  id uuid PRIMARY KEY,
  business_name varchar(160) NOT NULL,
  contact_name varchar(120) NOT NULL,
  contact_email varchar(254) NOT NULL,
  contact_phone varchar(30),
  employee_range varchar(30),
  interest varchar(40) NOT NULL,
  status varchar(24) NOT NULL DEFAULT 'NEW',
  consent_version varchar(40) NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS payday_public_enquiries_created_at ON payday_public_enquiries(created_at DESC);
