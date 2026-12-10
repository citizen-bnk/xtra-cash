INSERT INTO platform_settings (key, value)
SELECT 'billing.price_catalogue', jsonb_agg(jsonb_build_object(
  'code', code, 'label', label, 'amountCents', amount, 'interval', 'MONTHLY',
  'dueDays', 14, 'graceDays', 7, 'status', 'DRAFT', 'version', 1,
  'effectiveAt', NULL, 'reason', 'Indicative South African API subscription pricing.'
) ORDER BY amount)
FROM (VALUES
  ('DEVELOPER_STARTER', 'Developer Starter', 9900),
  ('DEVELOPER_GROWTH', 'Developer Growth', 49900),
  ('DEVELOPER_BUSINESS', 'Developer Business', 149900)
) AS seed(code, label, amount)
ON CONFLICT (key) DO NOTHING;
