CREATE TABLE agreement_workflow_events (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  contract_id text NOT NULL REFERENCES lender_agency_contracts(id),
  event_key text NOT NULL,
  event_type text NOT NULL,
  actor_id text REFERENCES users(id),
  notification_id text REFERENCES activity_notifications(id),
  occurred_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(contract_id,event_key)
);
--> statement-breakpoint
CREATE FUNCTION reconcile_agency_workflow(target_id text DEFAULT NULL) RETURNS void LANGUAGE plpgsql AS $$
DECLARE c record; lender_mark record; platform_mark record; notice_id text; recipient text; event_name text; event_title text; event_body text; event_path text; event_owner text;
BEGIN
  FOR c IN SELECT * FROM lender_agency_contracts WHERE (target_id IS NULL OR id=target_id) LOOP
    INSERT INTO agreement_workflow_events(contract_id,event_key,event_type,occurred_at)
      VALUES(c.id,'issued','ISSUED',c.issued_at) ON CONFLICT(contract_id,event_key) DO NOTHING;
    SELECT * INTO lender_mark FROM lender_agency_signatures WHERE contract_id=c.id AND side='LENDER';
    SELECT * INTO platform_mark FROM lender_agency_signatures WHERE contract_id=c.id AND side='PLATFORM';
    IF lender_mark.contract_id IS NOT NULL THEN
      INSERT INTO agreement_workflow_events(contract_id,event_key,event_type,actor_id,occurred_at)
        VALUES(c.id,'lender-signed','LENDER_SIGNED',lender_mark.user_id,lender_mark.signed_at)
        ON CONFLICT(contract_id,event_key) DO NOTHING;
    END IF;
    IF platform_mark.contract_id IS NOT NULL THEN
      INSERT INTO agreement_workflow_events(contract_id,event_key,event_type,actor_id,occurred_at)
        VALUES(c.id,'platform-signed','PLATFORM_SIGNED',platform_mark.user_id,platform_mark.signed_at)
        ON CONFLICT(contract_id,event_key) DO NOTHING;
    END IF;
    IF c.superseded_at IS NOT NULL OR lender_mark.contract_id IS NULL THEN CONTINUE; END IF;
    IF platform_mark.contract_id IS NULL THEN
      recipient:=c.platform_user_id; event_name:='agency-countersign:'||c.id;
      event_title:='Agreement ready for countersignature';
      event_body:='The lender has signed. Open the agreement to review and countersign.';
      event_path:='/lenders/'||c.lender_id||'#agency-agreement'; event_owner:='Admin';
    ELSE
      recipient:=c.lender_user_id; event_name:='agency-complete:'||c.id;
      event_title:='Both parties signed the agency agreement';
      event_body:='The completed agreement is available in onboarding. Signing does not enable payment services.';
      event_path:='/lender/accreditation#agency-agreement'; event_owner:='Lender';
    END IF;
    SELECT id INTO notice_id FROM activity_notifications WHERE user_id=recipient
      AND (event_key=event_name OR event_key='agency-pending-on-launch:'||c.id)
      ORDER BY (event_key=event_name) DESC LIMIT 1;
    IF notice_id IS NULL THEN
      INSERT INTO activity_notifications(user_id,event_key,title,body,path,cta,owner)
        VALUES(recipient,event_name,event_title,event_body,event_path,'Open agreement',event_owner)
        ON CONFLICT(user_id,event_key) DO NOTHING RETURNING id INTO notice_id;
      IF notice_id IS NULL THEN
        SELECT id INTO notice_id FROM activity_notifications WHERE user_id=recipient AND event_key=event_name;
      END IF;
    END IF;
    INSERT INTO agreement_workflow_events(contract_id,event_key,event_type,notification_id)
      VALUES(c.id,CASE WHEN platform_mark.contract_id IS NULL THEN 'countersign-notified' ELSE 'completion-notified' END,
        CASE WHEN platform_mark.contract_id IS NULL THEN 'COUNTERSIGN_NOTIFICATION' ELSE 'COMPLETION_NOTIFICATION' END,notice_id)
      ON CONFLICT(contract_id,event_key) DO NOTHING;
  END LOOP;
END $$;
--> statement-breakpoint
CREATE FUNCTION on_agency_signature_recorded() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM reconcile_agency_workflow(NEW.contract_id);
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER agency_signature_workflow AFTER INSERT ON lender_agency_signatures
  FOR EACH ROW EXECUTE FUNCTION on_agency_signature_recorded();
--> statement-breakpoint
SELECT reconcile_agency_workflow();
