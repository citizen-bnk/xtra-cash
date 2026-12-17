CREATE TABLE user_mail_connections (
 user_id text PRIMARY KEY REFERENCES users(id),
 address text NOT NULL,
 password_encrypted text NOT NULL,
 updated_at timestamptz NOT NULL DEFAULT now()
);
