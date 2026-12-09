-- Create restaurants table
CREATE TABLE restaurants (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    google_place_id TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL,
    address TEXT,
    city TEXT,
    region TEXT CHECK (region IN ('SF', 'Peninsula', 'South Bay', 'East Bay', 'Marin')),
    cuisine TEXT,
    safety_tier TEXT CHECK (safety_tier IN ('dedicated_gf', 'protocol_driven', 'high_risk')),
    fryer_status TEXT CHECK (fryer_status IN ('dedicated', 'shared', 'unknown')),
    evidence_bullets JSONB,
    server_script JSONB,
    website_url TEXT,
    google_maps_url TEXT,
    last_verified_at TIMESTAMPTZ
);

-- Create trip_requests table
CREATE TABLE trip_requests (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    destination_city TEXT,
    travel_month TEXT,
    email TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Create protocol_flags table
CREATE TABLE protocol_flags (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    restaurant_id UUID REFERENCES restaurants(id),
    note TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW()
);