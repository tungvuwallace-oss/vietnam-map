-- Vietnam Map — schema ứng dụng.
-- File này chạy tự động khi container PostGIS khởi tạo lần đầu.
-- Schema `osm` do osm2pgsql ghi vào (dữ liệu gốc, có thể xoá và nhập lại bất cứ lúc nào).
-- Schema `app` là dữ liệu riêng của Vietnam Map — KHÔNG bị ghi đè khi nhập lại OSM.

CREATE EXTENSION IF NOT EXISTS postgis;
CREATE EXTENSION IF NOT EXISTS unaccent;
CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE SCHEMA IF NOT EXISTS osm;
CREATE SCHEMA IF NOT EXISTS app;

-- Bỏ dấu tiếng Việt, kể cả đ/Đ (unaccent mặc định đã xử lý, thêm replace cho chắc).
CREATE OR REPLACE FUNCTION app.vn_ascii(t text) RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT lower(public.unaccent('public.unaccent', replace(replace(coalesce(t, ''), 'đ', 'd'), 'Đ', 'D')))
$$;

-- Địa điểm hợp nhất: từ OSM + nhập từ nguồn mở + người dùng đóng góp đã duyệt.
CREATE TABLE IF NOT EXISTS app.places (
  id            bigserial PRIMARY KEY,
  source        text NOT NULL CHECK (source IN ('osm', 'import', 'user')),
  source_ref    text NOT NULL,                       -- vd 'N123456' (OSM node), 'ocop:2024-HN-001'
  name          text NOT NULL,
  name_ascii    text GENERATED ALWAYS AS (app.vn_ascii(name)) STORED,
  category      text NOT NULL,
  subcategory   text,
  address       text,
  province      text,
  phone         text,
  website       text,
  opening_hours text,
  tags          jsonb NOT NULL DEFAULT '{}'::jsonb,
  verified      boolean NOT NULL DEFAULT false,
  verified_at   timestamptz,
  hidden        boolean NOT NULL DEFAULT false,      -- ẩn thay vì xoá, để giữ lịch sử
  geom          geometry(Point, 4326) NOT NULL,
  updated_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (source, source_ref)
);
CREATE INDEX IF NOT EXISTS places_geom_idx ON app.places USING gist (geom);
CREATE INDEX IF NOT EXISTS places_name_trgm_idx ON app.places USING gin (name_ascii gin_trgm_ops);
CREATE INDEX IF NOT EXISTS places_category_idx ON app.places (category, subcategory);

-- Module B — hồ sơ doanh nghiệp (GĐ3–4), tạo sẵn bảng để không phải migrate lớn sau này.
CREATE TABLE IF NOT EXISTS app.businesses (
  id            bigserial PRIMARY KEY,
  place_id      bigint REFERENCES app.places(id) ON DELETE SET NULL,
  legal_name    text NOT NULL,
  tax_code      text UNIQUE,
  industry      text,                                -- mã ngành VSIC nếu có
  kind          text CHECK (kind IN ('company', 'factory', 'coop', 'supplier', 'household')),
  claim_status  text NOT NULL DEFAULT 'unclaimed' CHECK (claim_status IN ('unclaimed', 'pending', 'verified')),
  claimed_by    text,
  created_at    timestamptz NOT NULL DEFAULT now()
);

-- Module C — sản phẩm OCOP gắn vị trí.
CREATE TABLE IF NOT EXISTS app.ocop_products (
  id             bigserial PRIMARY KEY,
  place_id       bigint REFERENCES app.places(id) ON DELETE SET NULL,
  name           text NOT NULL,
  stars          smallint CHECK (stars BETWEEN 3 AND 5),
  category       text,
  producer       text,
  province       text NOT NULL,
  certified_year smallint,
  source_url     text,
  created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ocop_province_idx ON app.ocop_products (province);

-- Module F — đóng góp của người dùng, duyệt theo mức rủi ro.
CREATE TABLE IF NOT EXISTS app.contributions (
  id           bigserial PRIMARY KEY,
  kind         text NOT NULL CHECK (kind IN ('report_issue', 'new_place', 'edit_place', 'photo', 'close_place')),
  place_id     bigint REFERENCES app.places(id) ON DELETE SET NULL,
  payload      jsonb NOT NULL,
  geom         geometry(Point, 4326),
  risk         text NOT NULL CHECK (risk IN ('low', 'medium', 'high')),
  status       text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  created_by   text,                                 -- id thiết bị / tài khoản, ẩn danh ở GĐ1
  reviewer     text,
  review_note  text,
  created_at   timestamptz NOT NULL DEFAULT now(),
  reviewed_at  timestamptz
);
CREATE INDEX IF NOT EXISTS contributions_queue_idx ON app.contributions (status, risk, created_at);

-- Ánh xạ địa chỉ hành chính cũ → mới (sau sắp xếp tỉnh, xã năm 2025).
-- Điền dữ liệu từ nghị quyết sắp xếp đơn vị hành chính chính thức.
CREATE TABLE IF NOT EXISTS app.admin_unit_mapping (
  id             bigserial PRIMARY KEY,
  level          text NOT NULL CHECK (level IN ('province', 'commune')),
  old_name       text NOT NULL,
  old_parent     text,
  new_name       text NOT NULL,
  new_parent     text,
  effective_date date NOT NULL,
  old_ascii      text GENERATED ALWAYS AS (app.vn_ascii(old_name)) STORED
);
CREATE INDEX IF NOT EXISTS admin_map_old_idx ON app.admin_unit_mapping (level, old_ascii);
