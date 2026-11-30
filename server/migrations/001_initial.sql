CREATE TABLE IF NOT EXISTS organizations (
 id BIGSERIAL PRIMARY KEY, activity TEXT NOT NULL CHECK(activity IN ('DCI','BOA')),
 name TEXT NOT NULL, normalized_name TEXT NOT NULL, organization_type TEXT,
 city TEXT, region TEXT, country TEXT DEFAULT 'USA', website_url TEXT,
 first_season INTEGER, last_season INTEGER, status TEXT DEFAULT 'active',
 created_at TIMESTAMPTZ DEFAULT now(), updated_at TIMESTAMPTZ DEFAULT now(),
 UNIQUE(activity, normalized_name)
);
CREATE TABLE IF NOT EXISTS people (
 id BIGSERIAL PRIMARY KEY, full_name TEXT NOT NULL, normalized_name TEXT NOT NULL,
 biography TEXT, website_url TEXT, identity_status TEXT NOT NULL DEFAULT 'unverified',
 created_at TIMESTAMPTZ DEFAULT now(), updated_at TIMESTAMPTZ DEFAULT now(), UNIQUE(normalized_name)
);
CREATE INDEX IF NOT EXISTS people_name_idx ON people(normalized_name);
CREATE TABLE IF NOT EXISTS productions (
 id BIGSERIAL PRIMARY KEY, organization_id BIGINT NOT NULL REFERENCES organizations(id),
 season INTEGER NOT NULL, title TEXT, description TEXT, premiere_date DATE,
 verification_status TEXT NOT NULL DEFAULT 'unverified',
 UNIQUE(organization_id, season)
);
CREATE TABLE IF NOT EXISTS appointments (
 id BIGSERIAL PRIMARY KEY, person_id BIGINT NOT NULL REFERENCES people(id),
 organization_id BIGINT NOT NULL REFERENCES organizations(id), role TEXT NOT NULL,
 start_season INTEGER NOT NULL, end_season INTEGER, is_current BOOLEAN DEFAULT false,
 verification_status TEXT NOT NULL DEFAULT 'unverified', source_id BIGINT,
 UNIQUE(person_id, organization_id, role, start_season)
);
CREATE TABLE IF NOT EXISTS production_credits (
 id BIGSERIAL PRIMARY KEY, production_id BIGINT NOT NULL REFERENCES productions(id),
 person_id BIGINT NOT NULL REFERENCES people(id), role TEXT NOT NULL,
 verification_status TEXT NOT NULL DEFAULT 'unverified', source_id BIGINT,
 UNIQUE(production_id, person_id, role)
);
CREATE TABLE IF NOT EXISTS repertoire (
 id BIGSERIAL PRIMARY KEY, production_id BIGINT NOT NULL REFERENCES productions(id),
 work_title TEXT NOT NULL, composer TEXT, arranger TEXT, source_id BIGINT,
 UNIQUE(production_id, work_title, composer)
);
CREATE TABLE IF NOT EXISTS competitions (
 id BIGSERIAL PRIMARY KEY, activity TEXT NOT NULL CHECK(activity IN ('DCI','BOA')),
 name TEXT NOT NULL, season INTEGER NOT NULL, event_date DATE, city TEXT, region TEXT,
 source_id BIGINT, UNIQUE(activity, name, season, event_date)
);
CREATE TABLE IF NOT EXISTS results (
 id BIGSERIAL PRIMARY KEY, competition_id BIGINT NOT NULL REFERENCES competitions(id),
 organization_id BIGINT NOT NULL REFERENCES organizations(id), division TEXT,
 placement NUMERIC(8,2), score NUMERIC(10,3), round_name TEXT,
 source_id BIGINT, verification_status TEXT NOT NULL DEFAULT 'unverified',
 UNIQUE(competition_id, organization_id, round_name)
);
CREATE TABLE IF NOT EXISTS data_sources (
 id BIGSERIAL PRIMARY KEY, source_name TEXT NOT NULL, source_url TEXT,
 source_type TEXT NOT NULL DEFAULT 'manual', permission_status TEXT NOT NULL DEFAULT 'unknown',
 attribution TEXT, checked_at TIMESTAMPTZ, notes TEXT,
 created_at TIMESTAMPTZ DEFAULT now()
);
CREATE TABLE IF NOT EXISTS import_batches (
 id BIGSERIAL PRIMARY KEY, filename TEXT NOT NULL, data_type TEXT NOT NULL,
 source_id BIGINT REFERENCES data_sources(id), status TEXT NOT NULL DEFAULT 'staged',
 total_rows INTEGER DEFAULT 0, accepted_rows INTEGER DEFAULT 0, rejected_rows INTEGER DEFAULT 0,
 created_at TIMESTAMPTZ DEFAULT now(), completed_at TIMESTAMPTZ
);
CREATE TABLE IF NOT EXISTS staged_records (
 id BIGSERIAL PRIMARY KEY, batch_id BIGINT NOT NULL REFERENCES import_batches(id) ON DELETE CASCADE,
 row_number INTEGER NOT NULL, payload JSONB NOT NULL, normalized_key TEXT NOT NULL,
 status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected','duplicate')),
 duplicate_of BIGINT REFERENCES staged_records(id), validation_errors JSONB DEFAULT '[]'::jsonb,
 reviewed_by TEXT, reviewed_at TIMESTAMPTZ,
 UNIQUE(batch_id, row_number)
);
CREATE INDEX IF NOT EXISTS staged_status_idx ON staged_records(status, batch_id);
CREATE INDEX IF NOT EXISTS staged_key_idx ON staged_records(normalized_key);
