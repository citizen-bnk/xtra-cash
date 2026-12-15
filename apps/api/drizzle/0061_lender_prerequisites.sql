CREATE FUNCTION enforce_lender_operational_prerequisite() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE state accreditation_status;
BEGIN
 IF TG_TABLE_NAME='loan_offers' THEN
   IF NOT NEW.active THEN RETURN NEW; END IF;
 ELSE
   IF NEW.status <> 'PENDING' THEN RETURN NEW; END IF;
 END IF;
 SELECT accreditation_status INTO state FROM lender_orgs WHERE id=NEW.lender_id FOR UPDATE;
 IF state IS DISTINCT FROM 'ACCREDITED' THEN
   RAISE EXCEPTION 'Lender accreditation is required for this operation.' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER lender_offer_accreditation BEFORE INSERT OR UPDATE OF active,lender_id ON loan_offers
FOR EACH ROW EXECUTE FUNCTION enforce_lender_operational_prerequisite();
--> statement-breakpoint
CREATE TRIGGER lender_funding_accreditation BEFORE INSERT ON lender_funding
FOR EACH ROW EXECUTE FUNCTION enforce_lender_operational_prerequisite();
