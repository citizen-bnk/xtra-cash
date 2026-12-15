ALTER TABLE lender_fee_commitments ADD COLUMN commitment_rate_bps integer NOT NULL DEFAULT 300 CHECK (commitment_rate_bps BETWEEN 0 AND 10000);
--> statement-breakpoint
ALTER TABLE lender_fee_commitments DROP COLUMN commitment_cents;
--> statement-breakpoint
ALTER TABLE lender_fee_commitments ADD COLUMN commitment_cents integer GENERATED ALWAYS AS (greatest(1,round(projected_fees_cents::numeric * commitment_rate_bps / 10000)::integer)) STORED;
--> statement-breakpoint
CREATE FUNCTION set_lender_commitment_rate() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.commitment_rate_bps := COALESCE((SELECT (value->>'commitmentBps')::integer FROM platform_settings WHERE key='loan.policy'), 300);
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER lender_commitment_rate BEFORE INSERT ON lender_fee_commitments FOR EACH ROW EXECUTE FUNCTION set_lender_commitment_rate();
--> statement-breakpoint
CREATE FUNCTION prepare_lender_commitment() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE share integer;
BEGIN
  IF NEW.fee_commitment_required AND NEW.available_cents > 0 THEN
    SELECT COALESCE((SELECT (value #>> '{}')::integer FROM platform_settings WHERE key='platformShareBps'),500) INTO share;
    IF share > 0 THEN
      INSERT INTO lender_fee_commitments(lender_id,projected_fees_cents,agreement_reference,forecast_basis)
      VALUES(NEW.id, GREATEST(1,LEAST(2147483647,ceil(NEW.available_cents::numeric * 3 * share / 10000)))::integer,
        'PLAN-' || upper(substr(replace(NEW.id,'-',''),1,12)),
        'Automatic three-month estimate based on available lender funds and the platform share. Payment awaits reconciliation.')
      ON CONFLICT(lender_id) DO NOTHING;
    END IF;
  END IF;
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER lender_prepare_commitment AFTER INSERT OR UPDATE OF available_cents ON lender_orgs FOR EACH ROW EXECUTE FUNCTION prepare_lender_commitment();
--> statement-breakpoint
UPDATE lender_orgs SET available_cents=available_cents WHERE fee_commitment_required AND available_cents>0;
