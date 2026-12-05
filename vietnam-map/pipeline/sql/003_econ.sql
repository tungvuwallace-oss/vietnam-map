-- Vietnam Map — lớp dữ liệu kinh tế địa phương: OCOP, khu công nghiệp (KCN), cụm công nghiệp (CCN).
-- Chuyển thể từ vietnam_map_local_economic_data_starter/sql/001_init.sql theo quy ước của repo:
--   * schema riêng `econ` (không đụng `osm`, `app`), chạy lại nhiều lần không hỏng (idempotent);
--   * nguồn gốc (provenance) bắt buộc ở mọi bản ghi; trạng thái pháp lý / hoạt động / xác minh tách riêng;
--   * dữ liệu đi theo luồng  file nguồn → import_batches/staging_rows → bảng xuất bản → view cho bản đồ;
--   * mọi thay đổi bảng xuất bản được ghi audit_log; nghi trùng chỉ vào hàng đợi duyệt, không tự gộp.
--
-- Khác với starter (có chủ đích):
--   * BỎ ràng buộc UNIQUE(tax_id): chi nhánh/địa điểm có thể dùng chung MST; trùng MST → review_items.
--   * Ranh giới KCN/CCN để ở bảng industrial_boundaries riêng để lưu song song ranh giới quy hoạch và thực tế.
--   * Bảng cũ app.ocop_products (MVP) vẫn giữ nguyên; xem docs/ECON_DATA_PLAN.md mục "Di chuyển".

CREATE EXTENSION IF NOT EXISTS postgis;
CREATE SCHEMA IF NOT EXISTS econ;
-- Cần app.vn_ascii() từ 001_schema.sql.

-- ───────────── Danh mục ─────────────

CREATE TABLE IF NOT EXISTS econ.sources (
  source_id        text PRIMARY KEY,
  source_owner     text NOT NULL,
  source_name      text NOT NULL,
  source_url       text NOT NULL,
  source_type      text,               -- OFFICIAL_LEGAL | OFFICIAL_PORTAL | OFFICIAL_STATISTICS | SECONDARY ...
  format_available text,
  license_or_terms text,
  access_method    text,
  update_frequency text,
  last_accessed_at timestamptz,
  coverage         text,
  reliability_tier text,
  notes            text,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now()
);

-- Văn bản pháp lý có hiệu lực theo thời gian (vd TT 69/2026/TT-BCT ban hành nhưng hiệu lực từ 18/12/2026).
CREATE TABLE IF NOT EXISTS econ.legal_documents (
  document_no    text PRIMARY KEY,
  title          text NOT NULL,
  issuer         text,
  issued_at      date,
  effective_from date,
  effective_to   date,
  amends         text REFERENCES econ.legal_documents(document_no),
  source_url     text,
  notes          text,
  CHECK (effective_to IS NULL OR effective_from IS NULL OR effective_to >= effective_from)
);

CREATE OR REPLACE FUNCTION econ.legal_document_in_force(doc text, at date DEFAULT current_date) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT coalesce((SELECT (effective_from IS NULL OR effective_from <= at) AND (effective_to IS NULL OR effective_to >= at)
                   FROM econ.legal_documents WHERE document_no = doc), false)
$$;

-- 34 đơn vị hành chính cấp tỉnh sau sắp xếp 2025 (nạp từ dm_34_tinh_thanh.csv).
CREATE TABLE IF NOT EXISTS econ.admin_areas (
  province_id          text PRIMARY KEY,           -- mã nội bộ, vd VN-P-001
  province_name        text NOT NULL UNIQUE,
  province_name_ascii  text GENERATED ALWAYS AS (app.vn_ascii(province_name)) STORED,
  province_type        text,
  province_code        text,                       -- mã hành chính chính thức khi đã xác minh
  merger_note          text,
  effective_date       date,
  source_id            text REFERENCES econ.sources(source_id),
  verification_status  text NOT NULL DEFAULT 'unverified',
  notes                text,
  geom                 geometry(MultiPolygon, 4326)
);

-- Số liệu tổng hợp (vd 9.324 chủ thể OCOP toàn quốc). KHÔNG BAO GIỜ hiển thị như điểm trên bản đồ.
CREATE TABLE IF NOT EXISTS econ.aggregate_stats (
  id             bigserial PRIMARY KEY,
  indicator_code text NOT NULL,
  indicator_name text NOT NULL,
  scope          text NOT NULL CHECK (scope IN ('national', 'province')),
  province_id    text REFERENCES econ.admin_areas(province_id),
  value          numeric NOT NULL,
  unit           text,
  as_of          date NOT NULL,
  source_id      text NOT NULL REFERENCES econ.sources(source_id),
  source_url     text NOT NULL,
  collected_at   timestamptz NOT NULL,
  notes          text,
  UNIQUE (indicator_code, scope, province_id, as_of)
);

-- ───────────── Nhập dữ liệu: lô → dòng staging ─────────────

CREATE TABLE IF NOT EXISTS econ.import_batches (
  id           bigserial PRIMARY KEY,
  kind         text NOT NULL,
  file_name    text NOT NULL,
  file_sha256  text NOT NULL,
  raw_path     text,                               -- đường dẫn file gốc bất biến data/raw/<source>/<date>/...
  imported_by  text NOT NULL,
  status       text NOT NULL DEFAULT 'staged' CHECK (status IN ('staged', 'published', 'discarded')),
  rows_total   int NOT NULL DEFAULT 0,
  rows_valid   int NOT NULL DEFAULT 0,
  rows_invalid int NOT NULL DEFAULT 0,
  rows_warning int NOT NULL DEFAULT 0,
  created_at   timestamptz NOT NULL DEFAULT now(),
  published_at timestamptz
);

CREATE TABLE IF NOT EXISTS econ.staging_rows (
  id        bigserial PRIMARY KEY,
  batch_id  bigint NOT NULL REFERENCES econ.import_batches(id) ON DELETE CASCADE,
  row_no    int NOT NULL,
  record_id text,
  raw       jsonb NOT NULL,                        -- dòng CSV nguyên văn
  data      jsonb NOT NULL,                        -- giá trị đã chuẩn hoá
  errors    jsonb NOT NULL DEFAULT '[]'::jsonb,
  warnings  jsonb NOT NULL DEFAULT '[]'::jsonb,
  status    text NOT NULL CHECK (status IN ('valid', 'invalid', 'published', 'skipped')),
  UNIQUE (batch_id, row_no)
);
CREATE INDEX IF NOT EXISTS staging_rows_batch_idx ON econ.staging_rows (batch_id, status);

-- ───────────── Bảng xuất bản ─────────────
-- Cột provenance chung: verification_status, source_id, source_url, source_title, collected_at,
-- last_verified_at, verification_notes, batch_id, updated_at.

CREATE TABLE IF NOT EXISTS econ.ocop_entities (
  id                     text PRIMARY KEY,
  entity_type            text NOT NULL CHECK (entity_type IN ('enterprise','cooperative','cooperative_group','household_business','production_establishment','other')),
  legal_name             text,
  display_name           text NOT NULL,
  tax_id                 text,
  address_source         text,                     -- nguyên văn từ nguồn, không sửa
  address_current        text,                     -- theo đơn vị hành chính hiện hành
  province_name_current  text,
  province_code          text,
  commune_name_current   text,
  commune_code           text,
  latitude               double precision CHECK (latitude BETWEEN -90 AND 90),
  longitude              double precision CHECK (longitude BETWEEN -180 AND 180),
  geocode_precision      text CHECK (geocode_precision IN ('rooftop','parcel','street','commune_centroid','district_centroid','unknown')),
  geom                   geometry(Point, 4326) GENERATED ALWAYS AS (
                           CASE WHEN latitude IS NOT NULL AND longitude IS NOT NULL
                                THEN ST_SetSRID(ST_MakePoint(longitude, latitude), 4326) END) STORED,
  website                text,
  public_phone           text,
  record_status          text NOT NULL DEFAULT 'unknown' CHECK (record_status IN ('active','inactive','unknown')),
  merged_into            text REFERENCES econ.ocop_entities(id),
  verification_status    text NOT NULL DEFAULT 'unverified' CHECK (verification_status IN ('official_verified','cross_checked','unverified','rejected')),
  source_id              text NOT NULL REFERENCES econ.sources(source_id),
  source_url             text NOT NULL,
  source_title           text,
  source_document_number text,
  source_published_at    date,
  collected_at           timestamptz NOT NULL,
  last_verified_at       timestamptz,
  verification_notes     text,
  batch_id               bigint REFERENCES econ.import_batches(id),
  updated_at             timestamptz NOT NULL DEFAULT now(),
  CHECK ((latitude IS NULL) = (longitude IS NULL))
);
CREATE INDEX IF NOT EXISTS econ_ocop_entities_geom_idx ON econ.ocop_entities USING gist (geom);
CREATE INDEX IF NOT EXISTS econ_ocop_entities_tax_idx ON econ.ocop_entities (tax_id);
CREATE INDEX IF NOT EXISTS econ_ocop_entities_prov_idx ON econ.ocop_entities (province_name_current);

CREATE TABLE IF NOT EXISTS econ.ocop_products (
  id                      text PRIMARY KEY,
  entity_id               text NOT NULL REFERENCES econ.ocop_entities(id),
  product_name            text NOT NULL,
  product_group           text,
  product_description     text,
  star_rating             smallint CHECK (star_rating IN (3, 4, 5)),
  recognition_decision_no text,
  recognition_date        date,
  valid_until             date,
  certification_status    text NOT NULL DEFAULT 'unknown' CHECK (certification_status IN ('valid','expired','revoked','unknown')),
  product_image_url       text,
  verification_status     text NOT NULL DEFAULT 'unverified' CHECK (verification_status IN ('official_verified','cross_checked','unverified','rejected')),
  source_id               text NOT NULL REFERENCES econ.sources(source_id),
  source_url              text NOT NULL,
  source_title            text,
  source_document_number  text,
  source_published_at     date,
  collected_at            timestamptz NOT NULL,
  last_verified_at        timestamptz,
  verification_notes      text,
  batch_id                bigint REFERENCES econ.import_batches(id),
  updated_at              timestamptz NOT NULL DEFAULT now(),
  CHECK (valid_until IS NULL OR recognition_date IS NULL OR valid_until >= recognition_date)
);
CREATE INDEX IF NOT EXISTS econ_ocop_products_entity_idx ON econ.ocop_products (entity_id);

CREATE TABLE IF NOT EXISTS econ.ocop_locations (
  id                    text PRIMARY KEY,
  entity_id             text NOT NULL REFERENCES econ.ocop_entities(id),
  location_type         text NOT NULL CHECK (location_type IN ('production_site','store','showroom','office','experience_site','other')),
  name                  text,
  address_source        text,
  address_current       text,
  province_name_current text,
  province_code         text,
  commune_name_current  text,
  commune_code          text,
  latitude              double precision CHECK (latitude BETWEEN -90 AND 90),
  longitude             double precision CHECK (longitude BETWEEN -180 AND 180),
  geocode_precision     text CHECK (geocode_precision IN ('rooftop','parcel','street','commune_centroid','district_centroid','unknown')),
  geom                  geometry(Point, 4326) GENERATED ALWAYS AS (
                          CASE WHEN latitude IS NOT NULL AND longitude IS NOT NULL
                               THEN ST_SetSRID(ST_MakePoint(longitude, latitude), 4326) END) STORED,
  is_publicly_visitible boolean,                   -- giữ chính tả của starter để khớp template CSV
  record_status         text NOT NULL DEFAULT 'unknown' CHECK (record_status IN ('active','inactive','unknown')),
  verification_status   text NOT NULL DEFAULT 'unverified' CHECK (verification_status IN ('official_verified','cross_checked','unverified','rejected')),
  source_id             text NOT NULL REFERENCES econ.sources(source_id),
  source_url            text NOT NULL,
  source_title          text,
  collected_at          timestamptz NOT NULL,
  last_verified_at      timestamptz,
  verification_notes    text,
  batch_id              bigint REFERENCES econ.import_batches(id),
  updated_at            timestamptz NOT NULL DEFAULT now(),
  CHECK ((latitude IS NULL) = (longitude IS NULL))
);
CREATE INDEX IF NOT EXISTS econ_ocop_locations_geom_idx ON econ.ocop_locations USING gist (geom);

-- KCN, KCX, KCNC, KKT và CCN chung một bảng; asset_type phân biệt.
CREATE TABLE IF NOT EXISTS econ.industrial_assets (
  id                       text PRIMARY KEY,
  asset_type               text NOT NULL CHECK (asset_type IN ('industrial_park','industrial_cluster')),
  subtype                  text NOT NULL,          -- park_type hoặc cluster_type của template
  name                     text NOT NULL,
  province_name_current    text,
  province_code            text,
  commune_name_current     text,
  commune_code             text,
  address_source           text,
  latitude                 double precision CHECK (latitude BETWEEN -90 AND 90),
  longitude                double precision CHECK (longitude BETWEEN -180 AND 180),
  centroid                 geometry(Point, 4326) GENERATED ALWAYS AS (
                             CASE WHEN latitude IS NOT NULL AND longitude IS NOT NULL
                                  THEN ST_SetSRID(ST_MakePoint(longitude, latitude), 4326) END) STORED,
  legal_status             text NOT NULL DEFAULT 'unknown' CHECK (legal_status IN ('planned','established','expanded','terminated','unknown')),
  operating_status         text NOT NULL DEFAULT 'unknown' CHECK (operating_status IN ('operating','under_construction','partially_operating','not_started','suspended','unknown')),
  area_ha_planned          numeric(14,3) CHECK (area_ha_planned >= 0),
  area_ha_established      numeric(14,3) CHECK (area_ha_established >= 0),
  area_ha_operating        numeric(14,3) CHECK (area_ha_operating >= 0),
  occupancy_rate_pct       numeric(5,2) CHECK (occupancy_rate_pct BETWEEN 0 AND 100),
  occupancy_as_of          date,
  infrastructure_developer text,
  decision_no              text,                   -- investment_decision_no (KCN) / establishment_decision_no (CCN)
  decision_date            date,
  boundary_type            text CHECK (boundary_type IN ('planned_boundary','actual_boundary','unknown')),
  website                  text,
  merged_into              text REFERENCES econ.industrial_assets(id),
  verification_status      text NOT NULL DEFAULT 'unverified' CHECK (verification_status IN ('official_verified','cross_checked','unverified','rejected')),
  source_id                text NOT NULL REFERENCES econ.sources(source_id),
  source_url               text NOT NULL,
  source_title             text,
  collected_at             timestamptz NOT NULL,
  last_verified_at         timestamptz,
  verification_notes       text,
  batch_id                 bigint REFERENCES econ.import_batches(id),
  updated_at               timestamptz NOT NULL DEFAULT now(),
  CHECK ((latitude IS NULL) = (longitude IS NULL)),
  CHECK (occupancy_rate_pct IS NULL OR occupancy_as_of IS NOT NULL),
  -- Khu quy hoạch / đã chấm dứt không thể ghi là đang hoạt động.
  CHECK (NOT (legal_status IN ('planned','terminated') AND operating_status IN ('operating','partially_operating','under_construction')))
);
CREATE INDEX IF NOT EXISTS econ_industrial_centroid_idx ON econ.industrial_assets USING gist (centroid);
CREATE INDEX IF NOT EXISTS econ_industrial_type_idx ON econ.industrial_assets (asset_type, legal_status, operating_status);

CREATE TABLE IF NOT EXISTS econ.industrial_boundaries (
  id                     text PRIMARY KEY,
  asset_id               text NOT NULL REFERENCES econ.industrial_assets(id),
  boundary_type          text NOT NULL CHECK (boundary_type IN ('planned_boundary','actual_boundary','unknown')),
  geom                   geometry(MultiPolygon, 4326) NOT NULL CHECK (ST_IsValid(geom)),
  verification_status    text NOT NULL DEFAULT 'unverified' CHECK (verification_status IN ('official_verified','cross_checked','unverified','rejected')),
  source_id              text NOT NULL REFERENCES econ.sources(source_id),
  source_url             text NOT NULL,
  source_title           text,
  source_document_number text,
  collected_at           timestamptz NOT NULL,
  last_verified_at       timestamptz,
  notes                  text,
  batch_id               bigint REFERENCES econ.import_batches(id),
  updated_at             timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS econ_industrial_boundaries_geom_idx ON econ.industrial_boundaries USING gist (geom);
CREATE INDEX IF NOT EXISTS econ_industrial_boundaries_asset_idx ON econ.industrial_boundaries (asset_id, boundary_type);

-- ───────────── Duyệt & lịch sử ─────────────

CREATE TABLE IF NOT EXISTS econ.review_items (
  id              bigserial PRIMARY KEY,
  item_type       text NOT NULL CHECK (item_type IN ('unverified','validation_warning','duplicate_candidate','expired_certificate','user_report')),
  table_name      text NOT NULL,
  record_id       text NOT NULL,
  other_record_id text NOT NULL DEFAULT '',        -- bản ghi kia của cặp nghi trùng
  reason          text NOT NULL,
  details         jsonb NOT NULL DEFAULT '{}'::jsonb,
  priority        smallint NOT NULL DEFAULT 2,     -- 1 cao … 3 thấp
  status          text NOT NULL DEFAULT 'open' CHECK (status IN ('open','resolved','dismissed')),
  resolution      text CHECK (resolution IN ('verified','corrected','merged','rejected','kept_separate','reverify','dismissed')),
  reviewer        text,
  review_note     text,
  batch_id        bigint REFERENCES econ.import_batches(id),
  created_at      timestamptz NOT NULL DEFAULT now(),
  resolved_at     timestamptz
);
CREATE UNIQUE INDEX IF NOT EXISTS econ_review_open_uniq ON econ.review_items (item_type, table_name, record_id, other_record_id) WHERE status = 'open';
CREATE INDEX IF NOT EXISTS econ_review_queue_idx ON econ.review_items (status, priority, created_at);

CREATE TABLE IF NOT EXISTS econ.audit_log (
  id         bigserial PRIMARY KEY,
  table_name text NOT NULL,
  record_id  text NOT NULL,
  action     text NOT NULL,                        -- INSERT | UPDATE | DELETE
  actor      text NOT NULL,
  reason     text,
  old_row    jsonb,
  new_row    jsonb,
  at         timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS econ_audit_record_idx ON econ.audit_log (table_name, record_id, at DESC);

-- Ai sửa: API/CLI đặt  SET LOCAL econ.actor = '...'; SET LOCAL econ.reason = '...'  trong transaction.
CREATE OR REPLACE FUNCTION econ.audit_trigger() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  rid text;
BEGIN
  IF TG_OP <> 'DELETE' THEN NEW.updated_at := now(); END IF;
  rid := CASE WHEN TG_OP = 'DELETE' THEN OLD.id ELSE NEW.id END;
  IF TG_OP = 'UPDATE' AND to_jsonb(OLD) - 'updated_at' = to_jsonb(NEW) - 'updated_at' THEN
    RETURN NEW;                                    -- không có gì thay đổi
  END IF;
  INSERT INTO econ.audit_log (table_name, record_id, action, actor, reason, old_row, new_row)
  VALUES (TG_TABLE_NAME, rid, TG_OP,
          coalesce(nullif(current_setting('econ.actor', true), ''), current_user),
          nullif(current_setting('econ.reason', true), ''),
          CASE WHEN TG_OP <> 'INSERT' THEN to_jsonb(OLD) - 'geom' - 'centroid' END,
          CASE WHEN TG_OP <> 'DELETE' THEN to_jsonb(NEW) - 'geom' - 'centroid' END);
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END;
$$;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['ocop_entities','ocop_products','ocop_locations','industrial_assets','industrial_boundaries'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS audit ON econ.%I', t);
    EXECUTE format('CREATE TRIGGER audit BEFORE INSERT OR UPDATE OR DELETE ON econ.%I FOR EACH ROW EXECUTE FUNCTION econ.audit_trigger()', t);
  END LOOP;
END $$;

-- ───────────── Trạng thái hiển thị (khớp packages/core/src/econ.ts) ─────────────

CREATE OR REPLACE FUNCTION econ.ocop_public_status(status text, valid_until date, at date DEFAULT current_date) RETURNS text
LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE
    WHEN status = 'revoked' THEN 'revoked'
    WHEN valid_until IS NOT NULL AND valid_until < at THEN 'expired'
    WHEN status = 'expired' THEN 'expired'
    WHEN status = 'valid' THEN 'valid'
    ELSE 'unknown' END
$$;

CREATE OR REPLACE FUNCTION econ.industrial_display(legal text, operating text) RETURNS text
LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE
    WHEN legal = 'planned' THEN 'planned'
    WHEN legal = 'terminated' OR operating = 'suspended' THEN 'inactive'
    WHEN legal IN ('established','expanded') THEN CASE operating
      WHEN 'operating' THEN 'operating'
      WHEN 'partially_operating' THEN 'partially_operating'
      WHEN 'under_construction' THEN 'under_construction'
      ELSE 'established' END
    ELSE 'unknown' END
$$;

-- ───────────── Ngành sản phẩm OCOP ─────────────
-- Chuẩn hoá nhóm sản phẩm do nguồn ghi (product_group) về 6 nhóm của Bộ tiêu chí OCOP (Quyết định 148/QĐ-TTg, 24/02/2023),
-- để nhà đầu tư lọc/tìm theo ngành bằng mọi ngôn ngữ. Chỉ phân loại khi chữ của nguồn khớp đúng một nhóm
-- (mã "1".."6"/"Nhóm 1…" hoặc tên nhóm); không suy từ tên sản phẩm. Không khớp hoặc khớp nhiều nhóm → NULL ("chưa phân loại").
CREATE OR REPLACE FUNCTION econ.ocop_sector(g text) RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  WITH t AS (SELECT app.vn_ascii(g) AS s),
  c AS (
    SELECT CASE substring(s FROM '^\s*(?:nhom\s*)?([1-6])(?:[.\s:)-]|$)')
             WHEN '1' THEN 'food' WHEN '2' THEN 'beverage' WHEN '3' THEN 'herbal'
             WHEN '4' THEN 'textile' WHEN '5' THEN 'souvenir_decor' WHEN '6' THEN 'rural_tourism' END AS by_code,
           array_remove(ARRAY[
             CASE WHEN s ~ '\mthuc pham\M' THEN 'food' END,
             CASE WHEN s ~ '\mdo uong\M' THEN 'beverage' END,
             CASE WHEN s ~ '\m(thao duoc|duoc lieu)\M' THEN 'herbal' END,
             CASE WHEN s ~ '\mmay mac\M' THEN 'textile' END,
             CASE WHEN s ~ '\m(luu niem|noi that|trang tri|thu cong my nghe)\M' THEN 'souvenir_decor' END,
             CASE WHEN s ~ '\mdu lich\M' THEN 'rural_tourism' END
           ], NULL) AS by_name
    FROM t)
  SELECT coalesce(by_code, CASE WHEN cardinality(by_name) = 1 THEN by_name[1] END) FROM c
$$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'econ' AND table_name = 'ocop_products' AND column_name = 'sector_code') THEN
    DROP VIEW IF EXISTS econ.v_coverage_by_province, econ.v_map_ocop_entities, econ.v_ocop_products_public;
    ALTER TABLE econ.ocop_products ADD COLUMN sector_code text GENERATED ALWAYS AS (econ.ocop_sector(product_group)) STORED;
  END IF;
END $$;
CREATE INDEX IF NOT EXISTS econ_ocop_products_sector_idx ON econ.ocop_products (sector_code);

-- ───────────── View cho bản đồ / API ─────────────
-- Lớp điểm chỉ nhận toạ độ đủ chính xác (rooftop/parcel/street); bản ghi bị loại hoặc đã gộp bị ẩn.

-- View không giữ dữ liệu: xoá rồi tạo lại để đổi được kiểu cột khi migration thay đổi.
DROP VIEW IF EXISTS econ.v_coverage_by_province, econ.v_map_industrial_boundaries, econ.v_map_industrial, econ.v_map_ocop_entities, econ.v_ocop_products_public;

CREATE OR REPLACE VIEW econ.v_ocop_products_public AS
SELECT p.*, econ.ocop_public_status(p.certification_status, p.valid_until) AS public_status
FROM econ.ocop_products p
WHERE p.verification_status <> 'rejected';

CREATE OR REPLACE VIEW econ.v_map_ocop_entities AS
SELECT e.id, e.display_name, e.entity_type, e.province_name_current, e.commune_name_current,
       e.address_current, e.geocode_precision, e.verification_status, e.last_verified_at, e.geom,
       coalesce(s.n_valid, 0) AS products_valid, s.max_star,
       coalesce(s.sectors, '{}') AS sectors, coalesce(s.product_names, '{}') AS product_names
FROM econ.ocop_entities e
LEFT JOIN LATERAL (
  SELECT (count(*) FILTER (WHERE public_status = 'valid'))::int AS n_valid,
         max(star_rating) FILTER (WHERE public_status = 'valid') AS max_star,
         array_agg(DISTINCT sector_code ORDER BY sector_code) FILTER (WHERE sector_code IS NOT NULL) AS sectors,
         (array_agg(product_name ORDER BY public_status = 'valid' DESC, star_rating DESC NULLS LAST, product_name))[1:5] AS product_names
  FROM econ.v_ocop_products_public p WHERE p.entity_id = e.id
) s ON true
WHERE e.verification_status <> 'rejected' AND e.merged_into IS NULL
  AND e.geom IS NOT NULL AND e.geocode_precision IN ('rooftop','parcel','street');

CREATE OR REPLACE VIEW econ.v_map_industrial AS
SELECT a.id, a.asset_type, a.subtype, a.name, a.province_name_current, a.commune_name_current,
       a.legal_status, a.operating_status, econ.industrial_display(a.legal_status, a.operating_status) AS display_class,
       a.area_ha_planned, a.area_ha_established, a.occupancy_rate_pct, a.occupancy_as_of,
       a.verification_status, a.last_verified_at, a.centroid AS geom
FROM econ.industrial_assets a
WHERE a.verification_status <> 'rejected' AND a.merged_into IS NULL AND a.centroid IS NOT NULL;

CREATE OR REPLACE VIEW econ.v_map_industrial_boundaries AS
SELECT b.id, b.asset_id, b.boundary_type, a.asset_type, a.name,
       econ.industrial_display(a.legal_status, a.operating_status) AS display_class,
       b.verification_status, b.geom
FROM econ.industrial_boundaries b
JOIN econ.industrial_assets a ON a.id = b.asset_id
WHERE b.verification_status <> 'rejected' AND a.verification_status <> 'rejected' AND a.merged_into IS NULL;

-- Độ phủ theo tỉnh: dùng cho dashboard và báo cáo tỉnh còn thiếu dữ liệu.
CREATE OR REPLACE VIEW econ.v_coverage_by_province AS
WITH ent AS (
  SELECT app.vn_ascii(province_name_current) AS k,
         count(*)::int AS n, (count(*) FILTER (WHERE geom IS NULL OR geocode_precision NOT IN ('rooftop','parcel','street') OR geocode_precision IS NULL))::int AS n_no_point,
         (count(*) FILTER (WHERE verification_status IN ('official_verified','cross_checked')))::int AS n_verified,
         max(collected_at) AS last_collected
  FROM econ.ocop_entities WHERE verification_status <> 'rejected' AND merged_into IS NULL GROUP BY 1
), prod AS (
  SELECT app.vn_ascii(e.province_name_current) AS k,
         (count(*) FILTER (WHERE p.public_status = 'valid'))::int AS n_valid, (count(*) FILTER (WHERE p.public_status = 'expired'))::int AS n_expired
  FROM econ.v_ocop_products_public p JOIN econ.ocop_entities e ON e.id = p.entity_id GROUP BY 1
), ind AS (
  SELECT app.vn_ascii(province_name_current) AS k,
         (count(*) FILTER (WHERE asset_type = 'industrial_park'))::int AS n_parks,
         (count(*) FILTER (WHERE asset_type = 'industrial_cluster'))::int AS n_clusters,
         (count(*) FILTER (WHERE centroid IS NULL))::int AS n_no_point,
         max(collected_at) AS last_collected
  FROM econ.industrial_assets WHERE verification_status <> 'rejected' AND merged_into IS NULL GROUP BY 1
)
SELECT a.province_id, a.province_name,
       coalesce(ent.n, 0) AS ocop_entities, coalesce(ent.n_verified, 0) AS ocop_entities_verified,
       coalesce(ent.n_no_point, 0) AS ocop_entities_without_point,
       coalesce(prod.n_valid, 0) AS ocop_products_valid, coalesce(prod.n_expired, 0) AS ocop_products_expired,
       coalesce(ind.n_parks, 0) AS industrial_parks, coalesce(ind.n_clusters, 0) AS industrial_clusters,
       coalesce(ind.n_no_point, 0) AS industrial_without_point,
       greatest(ent.last_collected, ind.last_collected) AS last_collected_at
FROM econ.admin_areas a
LEFT JOIN ent ON ent.k = a.province_name_ascii
LEFT JOIN prod ON prod.k = a.province_name_ascii
LEFT JOIN ind ON ind.k = a.province_name_ascii;

-- ───────────── Văn bản pháp lý tham chiếu ─────────────
-- Thông tin lấy từ gói starter (docs/SOURCES.md, CLAUDE.md, ngày đóng gói 05/12/2026).
INSERT INTO econ.legal_documents (document_no, title, issuer, effective_from, source_url, notes) VALUES
  ('14/2024/TT-BCT', 'Thông tư quy định chế độ báo cáo và cơ sở dữ liệu cụm công nghiệp', 'Bộ Công Thương', '2024-10-01',
   'https://chinhphu.vn/?classid=1&docid=210968&orggroupid=4&pageid=27160', 'Ngày hiệu lực lấy theo nguon_du_lieu.csv (SRC-CCN-001); cần đối chiếu văn bản gốc.')
ON CONFLICT (document_no) DO NOTHING;
INSERT INTO econ.legal_documents (document_no, title, issuer, effective_from, amends, notes) VALUES
  ('69/2026/TT-BCT', 'Thông tư sửa đổi Thông tư 14/2024/TT-BCT', 'Bộ Công Thương', '2026-12-18', '14/2024/TT-BCT',
   'Đã ban hành, hiệu lực từ 18/12/2026 theo gói starter. Không áp dụng quy định mới trước ngày này.')
ON CONFLICT (document_no) DO NOTHING;
