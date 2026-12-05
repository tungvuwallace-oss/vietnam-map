-- PostgreSQL + PostGIS schema for Vietnam Map local economic layers.
CREATE EXTENSION IF NOT EXISTS postgis;
CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS sources_registry (
  source_id TEXT PRIMARY KEY,
  source_owner TEXT,
  source_name TEXT NOT NULL,
  source_url TEXT NOT NULL,
  source_type TEXT,
  format_available TEXT,
  license_or_terms TEXT,
  access_method TEXT,
  update_frequency TEXT,
  last_accessed_at TIMESTAMPTZ,
  coverage TEXT,
  reliability_tier TEXT,
  notes TEXT
);

CREATE TABLE IF NOT EXISTS admin_areas (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  province_name_current TEXT NOT NULL,
  province_code TEXT,
  commune_name_current TEXT,
  commune_code TEXT,
  valid_from DATE,
  valid_to DATE,
  source_id TEXT REFERENCES sources_registry(source_id),
  verification_status TEXT NOT NULL DEFAULT 'unverified',
  geom geometry(MultiPolygon, 4326)
);

CREATE TABLE IF NOT EXISTS ocop_entities (
  id TEXT PRIMARY KEY,
  entity_type TEXT NOT NULL,
  legal_name TEXT,
  display_name TEXT NOT NULL,
  tax_id TEXT,
  address_source TEXT,
  address_current TEXT,
  province_name_current TEXT,
  province_code TEXT,
  commune_name_current TEXT,
  commune_code TEXT,
  latitude DOUBLE PRECISION,
  longitude DOUBLE PRECISION,
  geocode_precision TEXT,
  geom geometry(Point, 4326),
  website TEXT,
  public_phone TEXT,
  record_status TEXT NOT NULL DEFAULT 'unknown',
  verification_status TEXT NOT NULL DEFAULT 'unverified',
  source_id TEXT REFERENCES sources_registry(source_id),
  source_url TEXT,
  source_title TEXT,
  source_document_number TEXT,
  source_published_at DATE,
  collected_at TIMESTAMPTZ,
  last_verified_at TIMESTAMPTZ,
  verification_notes TEXT,
  UNIQUE (tax_id) DEFERRABLE INITIALLY DEFERRED
);

CREATE TABLE IF NOT EXISTS ocop_products (
  id TEXT PRIMARY KEY,
  entity_id TEXT REFERENCES ocop_entities(id),
  product_name TEXT NOT NULL,
  product_group TEXT,
  product_description TEXT,
  star_rating SMALLINT CHECK (star_rating IN (3,4,5)),
  recognition_decision_no TEXT,
  recognition_date DATE,
  valid_until DATE,
  certification_status TEXT NOT NULL DEFAULT 'unknown',
  product_image_url TEXT,
  verification_status TEXT NOT NULL DEFAULT 'unverified',
  source_id TEXT REFERENCES sources_registry(source_id),
  source_url TEXT,
  source_title TEXT,
  source_document_number TEXT,
  source_published_at DATE,
  collected_at TIMESTAMPTZ,
  last_verified_at TIMESTAMPTZ,
  verification_notes TEXT
);

CREATE TABLE IF NOT EXISTS ocop_locations (
  id TEXT PRIMARY KEY,
  entity_id TEXT REFERENCES ocop_entities(id),
  location_type TEXT NOT NULL,
  name TEXT,
  address_source TEXT,
  address_current TEXT,
  province_name_current TEXT,
  province_code TEXT,
  commune_name_current TEXT,
  commune_code TEXT,
  latitude DOUBLE PRECISION,
  longitude DOUBLE PRECISION,
  geocode_precision TEXT,
  geom geometry(Point, 4326),
  is_publicly_visitible BOOLEAN,
  record_status TEXT NOT NULL DEFAULT 'unknown',
  verification_status TEXT NOT NULL DEFAULT 'unverified',
  source_id TEXT REFERENCES sources_registry(source_id),
  source_url TEXT,
  source_title TEXT,
  collected_at TIMESTAMPTZ,
  last_verified_at TIMESTAMPTZ,
  verification_notes TEXT
);

CREATE TABLE IF NOT EXISTS industrial_assets (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  asset_type TEXT NOT NULL CHECK (asset_type IN ('industrial_park','export_processing_zone','high_tech_park','economic_zone','industrial_cluster','other')),
  subtype TEXT,
  province_name_current TEXT,
  province_code TEXT,
  commune_name_current TEXT,
  commune_code TEXT,
  address_source TEXT,
  legal_status TEXT NOT NULL DEFAULT 'unknown',
  operating_status TEXT NOT NULL DEFAULT 'unknown',
  area_ha_planned NUMERIC(14,3),
  area_ha_established NUMERIC(14,3),
  area_ha_operating NUMERIC(14,3),
  occupancy_rate_pct NUMERIC(5,2),
  occupancy_as_of DATE,
  infrastructure_developer TEXT,
  decision_no TEXT,
  decision_date DATE,
  boundary_type TEXT,
  website TEXT,
  centroid geometry(Point, 4326),
  boundary geometry(MultiPolygon, 4326),
  verification_status TEXT NOT NULL DEFAULT 'unverified',
  source_id TEXT REFERENCES sources_registry(source_id),
  source_url TEXT,
  source_title TEXT,
  collected_at TIMESTAMPTZ,
  last_verified_at TIMESTAMPTZ,
  verification_notes TEXT
);

CREATE INDEX IF NOT EXISTS idx_ocop_entities_geom ON ocop_entities USING GIST (geom);
CREATE INDEX IF NOT EXISTS idx_ocop_locations_geom ON ocop_locations USING GIST (geom);
CREATE INDEX IF NOT EXISTS idx_industrial_assets_centroid ON industrial_assets USING GIST (centroid);
CREATE INDEX IF NOT EXISTS idx_industrial_assets_boundary ON industrial_assets USING GIST (boundary);
CREATE INDEX IF NOT EXISTS idx_ocop_products_entity ON ocop_products(entity_id);
CREATE INDEX IF NOT EXISTS idx_industrial_assets_province ON industrial_assets(province_code);
