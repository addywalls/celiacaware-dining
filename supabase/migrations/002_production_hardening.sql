-- Production hardening migration (idempotent on top of 001_init.sql)

ALTER TABLE restaurants
    ADD COLUMN IF NOT EXISTS verified_by_human BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS confidence_score DOUBLE PRECISION DEFAULT 0,
    ADD COLUMN IF NOT EXISTS context_text TEXT,
    ADD COLUMN IF NOT EXISTS rating DOUBLE PRECISION,
    ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

ALTER TABLE protocol_flags
    ALTER COLUMN restaurant_id DROP NOT NULL,
    ADD COLUMN IF NOT EXISTS google_place_id TEXT,
    ADD COLUMN IF NOT EXISTS restaurant_name TEXT;

-- Recreate foreign key safely to allow ON DELETE SET NULL
DO $$
BEGIN
    IF EXISTS (
        SELECT 1
        FROM information_schema.table_constraints
        WHERE constraint_name = 'protocol_flags_restaurant_id_fkey'
          AND table_name = 'protocol_flags'
    ) THEN
        ALTER TABLE protocol_flags DROP CONSTRAINT protocol_flags_restaurant_id_fkey;
    END IF;
    ALTER TABLE protocol_flags
        ADD CONSTRAINT protocol_flags_restaurant_id_fkey
        FOREIGN KEY (restaurant_id) REFERENCES restaurants(id) ON DELETE SET NULL;
END $$;

CREATE INDEX IF NOT EXISTS restaurants_region_idx ON restaurants (region);
CREATE INDEX IF NOT EXISTS restaurants_safety_tier_idx ON restaurants (safety_tier);
CREATE INDEX IF NOT EXISTS restaurants_fryer_status_idx ON restaurants (fryer_status);
CREATE INDEX IF NOT EXISTS restaurants_verified_idx ON restaurants (verified_by_human);

-- Enable Row Level Security (RLS) with least-privilege public policies
ALTER TABLE restaurants ENABLE ROW LEVEL SECURITY;
ALTER TABLE trip_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE protocol_flags ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_policies
        WHERE tablename = 'restaurants' AND policyname = 'Public read restaurants'
    ) THEN
        CREATE POLICY "Public read restaurants"
            ON restaurants FOR SELECT
            TO anon, authenticated
            USING (true);
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_policies
        WHERE tablename = 'trip_requests' AND policyname = 'Public insert trip_requests'
    ) THEN
        CREATE POLICY "Public insert trip_requests"
            ON trip_requests FOR INSERT
            TO anon, authenticated
            WITH CHECK (true);
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM pg_policies
        WHERE tablename = 'protocol_flags' AND policyname = 'Public insert protocol_flags'
    ) THEN
        CREATE POLICY "Public insert protocol_flags"
            ON protocol_flags FOR INSERT
            TO anon, authenticated
            WITH CHECK (true);
    END IF;
END $$;
