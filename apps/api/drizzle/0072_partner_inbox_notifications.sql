INSERT INTO activity_notifications(user_id,event_key,title,body,path,cta,owner)
SELECT DISTINCT recipient.user_id,'partner-inbox:'||m.id,'New partner email',
 'A new message is waiting in your XTRA-CASH partner inbox.',
 '/app/partner-inbox?case='||c.lender_id,'Open partner inbox','Lender'
FROM partner_correspondence m
JOIN partner_compliance_cases c ON c.id=m.case_id
JOIN lender_orgs l ON l.id=c.lender_id
JOIN LATERAL (
 SELECT l.owner_user_id AS user_id
 UNION SELECT p.user_id FROM partner_inbox_members p WHERE p.case_id=c.id
) recipient ON true
JOIN users u ON u.id=recipient.user_id AND u.status='ACTIVE'
WHERE c.inbox_enabled=true AND m.direction='INBOUND'
ON CONFLICT(user_id,event_key) DO NOTHING;
