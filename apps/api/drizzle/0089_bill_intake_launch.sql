WITH changed AS (
  INSERT INTO platform_settings(key,value) VALUES('launch.billPayments','"LIVE"'::jsonb)
  ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value,updated_at=now()
    WHERE platform_settings.value<>EXCLUDED.value
  RETURNING key
)
INSERT INTO audit_logs(id,action,entity_type,entity_id,meta)
SELECT gen_random_uuid()::text,'launch_control.release_enabled','launch_feature','billPayments',
  '{"mode":"LIVE","scope":"biller_intake_only","reason":"CUSTOMER_REQUEST"}'::jsonb
FROM changed;
