-- Keep actual thread opens separate from dismissing the bell.
ALTER TABLE activity_notifications ADD COLUMN message_opened_at timestamptz;
--> statement-breakpoint
-- Historical loan conversations have no read receipts. Do not resend them.
UPDATE activity_notifications SET message_opened_at=COALESCE(read_at,now())
WHERE event_key LIKE 'loan-message:%';
--> statement-breakpoint
CREATE INDEX pending_inbox_notifications ON activity_notifications(user_id,created_at)
WHERE message_opened_at IS NULL AND (event_key LIKE 'loan-message:%' OR event_key LIKE 'partner-inbox:%');
--> statement-breakpoint
CREATE VIEW pending_inbox_mail AS
SELECT n.user_id,n.created_at,n.owner,
 '/app/partner-inbox?case='||l.id||'&message='||m.id AS path
FROM activity_notifications n
JOIN users u ON u.id=n.user_id AND u.status='ACTIVE'
JOIN partner_correspondence m ON m.id=split_part(n.event_key,':',2) AND m.direction='INBOUND'
 AND m.status IN ('QUARANTINED','REVIEWED') AND m.sender IS NOT NULL AND m.provider_event_id IS NOT NULL
JOIN partner_compliance_cases c ON c.id=m.case_id AND c.inbox_enabled
JOIN lender_orgs l ON l.id=c.lender_id
WHERE n.event_key LIKE 'partner-inbox:%' AND n.message_opened_at IS NULL
 AND (l.owner_user_id=n.user_id OR EXISTS(SELECT 1 FROM partner_inbox_members p WHERE p.case_id=c.id AND p.user_id=n.user_id))
 AND NOT EXISTS(SELECT 1 FROM partner_message_reads r WHERE r.message_id=m.id AND r.user_id=n.user_id)
 AND NOT EXISTS(SELECT 1 FROM partner_correspondence r WHERE r.case_id=m.case_id AND r.thread_ref=m.id AND r.status='ACCEPTED_BY_PROVIDER')
UNION ALL
SELECT n.user_id,n.created_at,n.owner,n.path
FROM activity_notifications n
JOIN users u ON u.id=n.user_id AND u.status='ACTIVE'
JOIN application_lender_messages m ON m.id=split_part(n.event_key,':',2)
JOIN personal_loan_applications a ON a.id=m.application_id
JOIN lender_orgs l ON l.id=m.lender_id
WHERE n.event_key LIKE 'loan-message:%' AND n.message_opened_at IS NULL
 AND n.user_id<>m.sender_id AND n.user_id IN(a.user_id,l.owner_user_id)
 AND NOT EXISTS(SELECT 1 FROM application_lender_messages r WHERE r.application_id=m.application_id
    AND r.lender_id=m.lender_id AND r.sender_id=n.user_id AND r.created_at>m.created_at);
