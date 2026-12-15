CREATE TABLE growth_campaigns (
 id text PRIMARY KEY, name text NOT NULL, phase text NOT NULL CHECK (phase IN ('CONSUMER','LENDER')), channel text NOT NULL,
 status text NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT','ACTIVE','PAUSED','COMPLETE')), budget_cents bigint NOT NULL DEFAULT 0 CHECK (budget_cents >= 0),
 created_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE growth_metrics (
 campaign_id text NOT NULL REFERENCES growth_campaigns(id), day date NOT NULL,
 impressions integer NOT NULL CHECK (impressions >= 0), clicks integer NOT NULL CHECK (clicks >= 0),
 registrations integer NOT NULL CHECK (registrations >= 0), applications integer NOT NULL CHECK (applications >= 0),
 installs integer NOT NULL CHECK (installs >= 0), spend_cents bigint NOT NULL CHECK (spend_cents >= 0),
 PRIMARY KEY(campaign_id,day)
);
--> statement-breakpoint
CREATE TABLE growth_posts (
 id text PRIMARY KEY, campaign_id text NOT NULL REFERENCES growth_campaigns(id), channel text NOT NULL, content text NOT NULL,
 scheduled_at timestamptz NOT NULL, state text NOT NULL DEFAULT 'DRAFT' CHECK (state IN ('DRAFT','APPROVED','SENDING','PUBLISHED','FAILED','UNCERTAIN','CANCELLED')),
 approved_by text REFERENCES users(id), approved_at timestamptz, claimed_at timestamptz, published_at timestamptz, provider_id text, created_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX growth_posts_due_idx ON growth_posts(state,scheduled_at);
--> statement-breakpoint
CREATE TABLE growth_surveys (
 id text PRIMARY KEY, question text NOT NULL, active boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE growth_survey_responses (
 survey_id text NOT NULL REFERENCES growth_surveys(id), user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 rating integer NOT NULL CHECK (rating BETWEEN 1 AND 5), created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(survey_id,user_id)
);
