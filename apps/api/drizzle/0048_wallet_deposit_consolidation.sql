ALTER TABLE wallet_deposits
  ADD COLUMN requested_amount_cents integer,
  ADD COLUMN superseded_by text REFERENCES wallet_deposits(id);
--> statement-breakpoint
UPDATE wallet_deposits SET requested_amount_cents=amount_cents WHERE requested_amount_cents IS NULL;
--> statement-breakpoint
ALTER TABLE wallet_deposits
  ALTER COLUMN requested_amount_cents SET NOT NULL,
  DROP CONSTRAINT IF EXISTS wallet_deposits_status_check,
  ADD CONSTRAINT wallet_deposits_status_check CHECK (status IN ('PENDING','CONFIRMED','REJECTED','SUPERSEDED'));
--> statement-breakpoint
CREATE OR REPLACE FUNCTION notify_wallet_deposit() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='INSERT' THEN
  INSERT INTO activity_notifications(user_id,event_key,title,body,path,cta,owner)
  SELECT id,'wallet-review:'||NEW.id,'Wallet deposit awaiting confirmation',
   'A customer submitted a bank deposit reference. Reconcile the bank receipt before crediting funds.',
   '/money','Review deposit','Admin'
  FROM users WHERE status='ACTIVE' AND roles && ARRAY['ADMIN','SUPER_ADMIN']::role[] AND id<>NEW.user_id
  ON CONFLICT DO NOTHING;
 ELSIF NEW.status IS DISTINCT FROM OLD.status THEN
  IF NEW.status='SUPERSEDED' THEN RETURN NEW; END IF;
  INSERT INTO activity_notifications(user_id,event_key,title,body,path,cta,owner)
  VALUES(NEW.user_id,'wallet-deposit:'||NEW.id||':'||NEW.status,
   CASE WHEN NEW.status='CONFIRMED' THEN 'Wallet top-up confirmed' ELSE 'Wallet deposit needs attention' END,
   CASE WHEN NEW.status='CONFIRMED' THEN 'Your confirmed deposit is available in your wallet.'
    ELSE 'Your bank deposit could not be confirmed. Open your wallet to view the update.' END,
   '/app/pay','View wallet','Applicant') ON CONFLICT DO NOTHING;
 END IF;
 RETURN NEW;
END $$;
