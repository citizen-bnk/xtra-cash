CREATE TABLE growth_fire_files_visits (
 day date NOT NULL,
 channel text NOT NULL CHECK (channel IN ('youtube','facebook','linkedin','instagram','tiktok')),
 episode integer NOT NULL CHECK (episode BETWEEN 1 AND 14),
 visits bigint NOT NULL DEFAULT 0 CHECK (visits >= 0),
 PRIMARY KEY(day,channel,episode)
);
