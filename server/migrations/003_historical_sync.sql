CREATE TABLE IF NOT EXISTS historical_sync_runs (
  id BIGSERIAL PRIMARY KEY,
  activity TEXT NOT NULL CHECK(activity IN ('DCI','BOA')),
  from_year INTEGER NOT NULL,
  to_year INTEGER NOT NULL,
  organization_limit INTEGER NOT NULL DEFAULT 10,
  status TEXT NOT NULL DEFAULT 'running' CHECK(status IN ('running','completed','failed')),
  summary JSONB NOT NULL DEFAULT '{}'::jsonb,
  error_message TEXT,
  started_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS historical_sync_runs_started_idx ON historical_sync_runs(started_at DESC);
