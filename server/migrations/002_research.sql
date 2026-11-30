CREATE TABLE IF NOT EXISTS research_sources (
 id BIGSERIAL PRIMARY KEY, activity TEXT NOT NULL CHECK(activity IN ('DCI','BOA')),
 source_name TEXT NOT NULL, source_url TEXT NOT NULL UNIQUE, source_kind TEXT NOT NULL DEFAULT 'general',
 permission_status TEXT NOT NULL DEFAULT 'review_required', enabled BOOLEAN NOT NULL DEFAULT true,
 notes TEXT, last_checked_at TIMESTAMPTZ, last_error TEXT, data_source_id BIGINT REFERENCES data_sources(id),
 created_at TIMESTAMPTZ DEFAULT now()
);
CREATE TABLE IF NOT EXISTS research_jobs (
 id BIGSERIAL PRIMARY KEY, activity TEXT NOT NULL DEFAULT 'ALL' CHECK(activity IN ('ALL','DCI','BOA')),
 status TEXT NOT NULL DEFAULT 'queued' CHECK(status IN ('queued','running','completed','failed','cancelled')),
 query TEXT, max_pages INTEGER NOT NULL DEFAULT 30, pages_fetched INTEGER DEFAULT 0,
 urls_discovered INTEGER DEFAULT 0, records_staged INTEGER DEFAULT 0, error_count INTEGER DEFAULT 0,
 error_message TEXT, created_at TIMESTAMPTZ DEFAULT now(), started_at TIMESTAMPTZ, finished_at TIMESTAMPTZ
);
CREATE TABLE IF NOT EXISTS research_pages (
 id BIGSERIAL PRIMARY KEY, source_id BIGINT NOT NULL REFERENCES research_sources(id), url TEXT NOT NULL UNIQUE,
 canonical_url TEXT, title TEXT, description TEXT, content_hash TEXT NOT NULL, content_excerpt TEXT,
 http_status INTEGER, fetched_at TIMESTAMPTZ DEFAULT now()
);
CREATE INDEX IF NOT EXISTS research_pages_source_idx ON research_pages(source_id,fetched_at DESC);
CREATE INDEX IF NOT EXISTS research_jobs_status_idx ON research_jobs(status,created_at DESC);
