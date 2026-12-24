-- Tables used by lib/db/postgres.js. Safe to run more than once.
CREATE TABLE IF NOT EXISTS users (
  id            text PRIMARY KEY,
  email         text NOT NULL UNIQUE CHECK (email = lower(email)),
  name          text NOT NULL,
  role          text NOT NULL CHECK (role IN ('lead', 'pilot', 'operator', 'crew')),
  password_hash text NOT NULL,
  status        text NOT NULL CHECK (status IN ('pending', 'active', 'disabled')),
  created       timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS mission (
  id      text PRIMARY KEY,
  state   jsonb NOT NULL,
  version bigint NOT NULL,
  updated timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS reports (
  id    text PRIMARY KEY,
  saved timestamptz NOT NULL,
  step  integer NOT NULL,
  items integer NOT NULL,
  body  jsonb NOT NULL
);
CREATE INDEX IF NOT EXISTS reports_saved ON reports (saved DESC);
