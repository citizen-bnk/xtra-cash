CREATE TABLE partner_message_reads (
 message_id text NOT NULL REFERENCES partner_correspondence(id) ON DELETE CASCADE,
 user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 read_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(message_id,user_id)
);

--> statement-breakpoint
INSERT INTO activity_notifications(user_id,event_key,title,body,path,cta,owner)
SELECT CASE WHEN EXISTS(SELECT 1 FROM lender_agency_signatures s WHERE s.contract_id=c.id AND s.side='LENDER')
       THEN c.platform_user_id ELSE c.lender_user_id END,
       'agency-pending-on-launch:'||c.id,
       'Agreement ready to sign','Open the agreement to review and sign.',
       CASE WHEN EXISTS(SELECT 1 FROM lender_agency_signatures s WHERE s.contract_id=c.id AND s.side='LENDER')
       THEN '/lenders/'||c.lender_id ELSE '/lender/accreditation' END||'#agency-agreement',
       'Open agreement',
       CASE WHEN EXISTS(SELECT 1 FROM lender_agency_signatures s WHERE s.contract_id=c.id AND s.side='LENDER') THEN 'Admin' ELSE 'Lender' END
FROM lender_agency_contracts c
WHERE c.superseded_at IS NULL
 AND (SELECT count(*) FROM lender_agency_signatures s WHERE s.contract_id=c.id)<2
ON CONFLICT(user_id,event_key) DO NOTHING;
