INSERT INTO platform_settings (key, value)
VALUES ('launch.googleSignIn', '"LIVE"'::jsonb)
ON CONFLICT (key) DO NOTHING;
--> statement-breakpoint
INSERT INTO platform_settings (key, value)
VALUES ('launch.linkedinSignIn', '"OFF"'::jsonb)
ON CONFLICT (key) DO NOTHING;
