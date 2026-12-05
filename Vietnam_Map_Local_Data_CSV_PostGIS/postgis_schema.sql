-- Vietnam Map Local Economic Data schema
-- PostgreSQL + PostGIS; coordinate reference system: EPSG:4326
CREATE EXTENSION IF NOT EXISTS postgis;

CREATE TABLE IF NOT EXISTS dm_34_tinh (
  province_id varchar(20) PRIMARY KEY,
  province_name text NOT NULL UNIQUE,
  province_type text NOT NULL,
  administrative_merger_note text,
  effective_date date NOT NULL,
  admin_source_id varchar(40),
  verification_status varchar(30) NOT NULL,
  latitude double precision,
  longitude double precision,
  notes text
);

CREATE TABLE IF NOT EXISTS nguon_du_lieu (
  source_id varchar(40) PRIMARY KEY,
  source_name text NOT NULL,
  publisher text,
  source_url text NOT NULL,
  coverage_description text,
  source_class text,
  applies_to text,
  effective_or_reference_date date,
  collection_notes text
);

CREATE TABLE IF NOT EXISTS local_entities (
  entity_id varchar(40) PRIMARY KEY,
  entity_name text NOT NULL,
  entity_type varchar(30),
  tax_code varchar(20),
  province_id varchar(20) REFERENCES dm_34_tinh(province_id),
  commune_name text,
  address_full text,
  latitude double precision,
  longitude double precision,
  location_type varchar(30),
  phone_public text,
  email_public text,
  website text,
  activity_status varchar(30),
  verification_status varchar(30) NOT NULL DEFAULT 'UNVERIFIED',
  source_id varchar(40) REFERENCES nguon_du_lieu(source_id),
  source_record_url text,
  source_document_no text,
  valid_from date,
  valid_to date,
  last_verified_at date,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now(),
  geom geometry(Point,4326)
);

CREATE TABLE IF NOT EXISTS ocop_products (
  product_id varchar(40) PRIMARY KEY,
  entity_id varchar(40) REFERENCES local_entities(entity_id),
  product_name text NOT NULL,
  product_group varchar(40),
  ocop_star_rating smallint CHECK (ocop_star_rating IN (3,4,5)),
  recognition_decision_no text,
  recognition_date date,
  valid_to date,
  province_id varchar(20) REFERENCES dm_34_tinh(province_id),
  product_origin_address text,
  latitude double precision,
  longitude double precision,
  product_description text,
  image_url text,
  verification_status varchar(30) NOT NULL DEFAULT 'UNVERIFIED',
  source_id varchar(40) REFERENCES nguon_du_lieu(source_id),
  source_record_url text,
  last_verified_at date,
  geom geometry(Point,4326)
);

CREATE TABLE IF NOT EXISTS local_business_locations (
  location_id varchar(40) PRIMARY KEY,
  entity_id varchar(40) REFERENCES local_entities(entity_id),
  location_name text NOT NULL,
  location_category varchar(40),
  province_id varchar(20) REFERENCES dm_34_tinh(province_id),
  commune_name text,
  address_full text,
  latitude double precision,
  longitude double precision,
  phone_public text,
  website text,
  opening_hours text,
  activity_status varchar(30),
  verification_status varchar(30) NOT NULL DEFAULT 'UNVERIFIED',
  source_id varchar(40) REFERENCES nguon_du_lieu(source_id),
  source_record_url text,
  last_verified_at date,
  geom geometry(Point,4326)
);

CREATE TABLE IF NOT EXISTS industrial_parks (
  industrial_park_id varchar(40) PRIMARY KEY,
  official_name text NOT NULL,
  park_type varchar(30),
  province_id varchar(20) REFERENCES dm_34_tinh(province_id),
  commune_name text,
  address_full text,
  area_planned_ha numeric(14,2),
  area_cleared_ha numeric(14,2),
  area_infrastructure_ha numeric(14,2),
  occupancy_rate_pct numeric(5,2),
  infrastructure_investor text,
  target_industries text,
  legal_status varchar(30),
  establishment_decision_no text,
  establishment_date date,
  latitude double precision,
  longitude double precision,
  boundary_source_id varchar(40),
  source_id varchar(40) REFERENCES nguon_du_lieu(source_id),
  source_record_url text,
  verification_status varchar(30) NOT NULL DEFAULT 'UNVERIFIED',
  last_verified_at date,
  geom geometry(Point,4326),
  boundary_geom geometry(MultiPolygon,4326)
);

CREATE TABLE IF NOT EXISTS industrial_clusters (
  industrial_cluster_id varchar(40) PRIMARY KEY,
  official_name text NOT NULL,
  province_id varchar(20) REFERENCES dm_34_tinh(province_id),
  commune_name text,
  address_full text,
  area_planned_ha numeric(14,2),
  area_infrastructure_ha numeric(14,2),
  occupancy_rate_pct numeric(5,2),
  infrastructure_investor text,
  target_industries text,
  legal_status varchar(30),
  establishment_decision_no text,
  establishment_date date,
  latitude double precision,
  longitude double precision,
  boundary_source_id varchar(40),
  source_id varchar(40) REFERENCES nguon_du_lieu(source_id),
  source_record_url text,
  verification_status varchar(30) NOT NULL DEFAULT 'UNVERIFIED',
  last_verified_at date,
  geom geometry(Point,4326),
  boundary_geom geometry(MultiPolygon,4326)
);

CREATE TABLE IF NOT EXISTS industrial_infrastructure (
  facility_id varchar(40) PRIMARY KEY,
  facility_name text NOT NULL,
  facility_type varchar(40),
  province_id varchar(20) REFERENCES dm_34_tinh(province_id),
  address_full text,
  latitude double precision,
  longitude double precision,
  operator_name text,
  website text,
  activity_status varchar(30),
  verification_status varchar(30) NOT NULL DEFAULT 'UNVERIFIED',
  source_id varchar(40) REFERENCES nguon_du_lieu(source_id),
  source_record_url text,
  last_verified_at date,
  geom geometry(Point,4326)
);

CREATE INDEX IF NOT EXISTS idx_local_entities_province ON local_entities(province_id);
CREATE INDEX IF NOT EXISTS idx_ocop_products_province ON ocop_products(province_id);
CREATE INDEX IF NOT EXISTS idx_industrial_parks_province ON industrial_parks(province_id);
CREATE INDEX IF NOT EXISTS idx_industrial_clusters_province ON industrial_clusters(province_id);
CREATE INDEX IF NOT EXISTS idx_local_entities_geom ON local_entities USING GIST(geom);
CREATE INDEX IF NOT EXISTS idx_ocop_products_geom ON ocop_products USING GIST(geom);
CREATE INDEX IF NOT EXISTS idx_industrial_parks_geom ON industrial_parks USING GIST(geom);
CREATE INDEX IF NOT EXISTS idx_industrial_parks_boundary ON industrial_parks USING GIST(boundary_geom);
CREATE INDEX IF NOT EXISTS idx_industrial_clusters_geom ON industrial_clusters USING GIST(geom);
CREATE INDEX IF NOT EXISTS idx_industrial_clusters_boundary ON industrial_clusters USING GIST(boundary_geom);

-- After loading coordinate columns, populate point geometry safely:
-- UPDATE local_entities SET geom = ST_SetSRID(ST_MakePoint(longitude, latitude),4326)
-- WHERE longitude BETWEEN -180 AND 180 AND latitude BETWEEN -90 AND 90;
