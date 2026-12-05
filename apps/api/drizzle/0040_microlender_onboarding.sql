CREATE TABLE lender_onboarding_invites (
  id uuid PRIMARY KEY,
  lender_id text NOT NULL REFERENCES lender_orgs(id),
  created_by text NOT NULL REFERENCES users(id),
  expires_at timestamptz NOT NULL,
  claimed_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX lender_onboarding_invites_created_by ON lender_onboarding_invites(created_by, created_at DESC);
--> statement-breakpoint
CREATE UNIQUE INDEX lender_onboarding_invites_current ON lender_onboarding_invites(lender_id)
  WHERE claimed_at IS NULL AND revoked_at IS NULL;
--> statement-breakpoint
CREATE FUNCTION notify_lender_onboarding() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE title_text text; body_text text; action_text text;
BEGIN
  IF NEW.accreditation_status IS NOT DISTINCT FROM OLD.accreditation_status THEN RETURN NEW; END IF;
  CASE NEW.accreditation_status
    WHEN 'SUBMITTED' THEN title_text := 'Lender application submitted'; body_text := 'Your application is ready for review.'; action_text := 'Track application';
    WHEN 'UNDER_REVIEW' THEN title_text := 'Lender application under review'; body_text := 'Check your application for any information or documents our review team needs.'; action_text := 'Track review';
    WHEN 'ACCREDITED' THEN title_text := 'Lender accreditation approved'; body_text := 'Your accreditation has been approved. Sign in to manage your lender profile.'; action_text := 'Manage lender profile';
    WHEN 'REJECTED' THEN title_text := 'Lender application needs attention'; body_text := 'Sign in to read the review decision and next steps.'; action_text := 'Review next steps';
    WHEN 'SUSPENDED' THEN title_text := 'Lender accreditation update'; body_text := 'Sign in to view the update and the reviewer’s instructions.'; action_text := 'View update';
    ELSE title_text := 'Complete your lender profile'; body_text := 'Add your business details and upload your accreditation documents.'; action_text := 'Complete profile';
  END CASE;
  INSERT INTO activity_notifications(user_id,event_key,title,body,path,cta,owner)
  VALUES(NEW.owner_user_id,'lender-stage:'||NEW.id||':'||gen_random_uuid(),title_text,body_text,'/lender/accreditation',action_text,'Lender');
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER lender_onboarding_stage AFTER UPDATE OF accreditation_status ON lender_orgs
FOR EACH ROW EXECUTE FUNCTION notify_lender_onboarding();
--> statement-breakpoint
CREATE FUNCTION notify_lender_document_correction() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status = 'REJECTED' AND (NEW.status IS DISTINCT FROM OLD.status OR NEW.review_comment IS DISTINCT FROM OLD.review_comment) THEN
    INSERT INTO activity_notifications(user_id,event_key,title,body,path,cta,owner)
    SELECT owner_user_id,'lender-document:'||NEW.id||':'||gen_random_uuid(),'Replace an accreditation document',
      'Sign in to review the requested changes and upload a replacement in your lender profile.',
      '/lender/accreditation','Upload replacement','Lender' FROM lender_orgs WHERE id=NEW.lender_id;
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER lender_onboarding_document AFTER UPDATE OF status, review_comment ON accreditation_documents
FOR EACH ROW EXECUTE FUNCTION notify_lender_document_correction();
