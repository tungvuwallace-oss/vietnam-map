-- 004: đồng bộ tự động nguồn quốc gia, tên đa ngữ (4 phiên bản thị trường), kết nối nhà đầu tư.
-- Idempotent: chạy lại nhiều lần không hỏng dữ liệu.

-- ───────────── Giấy phép / quyền tái phân phối của từng nguồn ─────────────
-- license_status:
--   open                 giấy phép mở rõ ràng (CC0, CC-BY, ODbL…) — vẫn phải ghi công theo giấy phép
--   facts_attribution    trang công khai của cơ quan nhà nước, chỉ lấy số liệu/sự kiện + ghi nguồn; chưa có văn bản cho phép
--   permission_required  điều khoản cấm/giới hạn tái sử dụng — phải xin phép bằng văn bản trước khi công khai
--   unclear              không tìm thấy điều khoản sử dụng
-- redistribution_allowed = false → bộ đồng bộ chỉ nạp vào staging, KHÔNG tự xuất bản.
ALTER TABLE econ.sources ADD COLUMN IF NOT EXISTS license_status text NOT NULL DEFAULT 'unclear';
ALTER TABLE econ.sources ADD COLUMN IF NOT EXISTS redistribution_allowed boolean NOT NULL DEFAULT false;
ALTER TABLE econ.sources ADD COLUMN IF NOT EXISTS attribution text;
ALTER TABLE econ.sources ADD COLUMN IF NOT EXISTS permission_note text;
DO $$ BEGIN
  ALTER TABLE econ.sources ADD CONSTRAINT sources_license_status_chk
    CHECK (license_status IN ('open', 'facts_attribution', 'permission_required', 'unclear'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Số liệu tổng hợp: NULL province_id (toàn quốc) cũng phải duy nhất.
ALTER TABLE econ.aggregate_stats DROP CONSTRAINT IF EXISTS aggregate_stats_indicator_code_scope_province_id_as_of_key;
DO $$ BEGIN
  ALTER TABLE econ.aggregate_stats ADD CONSTRAINT aggregate_stats_uniq
    UNIQUE NULLS NOT DISTINCT (indicator_code, scope, province_id, as_of);
EXCEPTION WHEN duplicate_object OR duplicate_table THEN NULL; END $$;
ALTER TABLE econ.aggregate_stats ADD COLUMN IF NOT EXISTS source_province_code text;   -- mã tỉnh như nguồn ghi
ALTER TABLE econ.aggregate_stats ADD COLUMN IF NOT EXISTS source_label text;           -- tên tỉnh như nguồn ghi
ALTER TABLE econ.aggregate_stats ADD COLUMN IF NOT EXISTS period text;                 -- vd "2026"
ALTER TABLE econ.aggregate_stats ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

-- ───────────── Đồng bộ ─────────────
CREATE TABLE IF NOT EXISTS econ.sync_state (
  adapter              text PRIMARY KEY,
  source_id            text REFERENCES econ.sources(source_id),
  content_sha256       text,          -- băm nội dung đã chuẩn hoá lần thành công gần nhất
  etag                 jsonb NOT NULL DEFAULT '{}'::jsonb,   -- url → {etag, last_modified}
  last_attempt_at      timestamptz,
  last_success_at      timestamptz,
  last_status          text,
  consecutive_failures int NOT NULL DEFAULT 0,
  enabled              boolean NOT NULL DEFAULT true
);

CREATE TABLE IF NOT EXISTS econ.sync_runs (
  id              bigserial PRIMARY KEY,
  adapter         text NOT NULL,
  trigger         text NOT NULL DEFAULT 'manual',   -- manual | schedule | api
  started_at      timestamptz NOT NULL DEFAULT now(),
  finished_at     timestamptz,
  -- running | ok | unchanged | staged_only (nguồn chưa cho phép công khai) | blocked (robots/403/mạng) | failed
  status          text NOT NULL DEFAULT 'running',
  http_requests   int NOT NULL DEFAULT 0,
  content_sha256  text,
  records_seen    int NOT NULL DEFAULT 0,
  records_written int NOT NULL DEFAULT 0,
  batch_ids       bigint[] NOT NULL DEFAULT '{}',
  raw_paths       text[] NOT NULL DEFAULT '{}',
  message         text,
  details         jsonb NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS sync_runs_adapter_idx ON econ.sync_runs (adapter, started_at DESC);

-- ───────────── Tên đa ngữ (chỉ lấy từ nguồn, không tự dịch) ─────────────
CREATE TABLE IF NOT EXISTS econ.i18n_names (
  entity_table  text NOT NULL CHECK (entity_table IN ('admin_areas', 'industrial_assets', 'ocop_entities')),
  entity_id     text NOT NULL,
  lang          text NOT NULL CHECK (lang IN ('vi', 'en', 'zh', 'ja', 'ko')),
  name          text NOT NULL,
  source_id     text NOT NULL REFERENCES econ.sources(source_id),
  source_url    text NOT NULL,
  collected_at  timestamptz NOT NULL,
  verification_status text NOT NULL DEFAULT 'unverified',
  PRIMARY KEY (entity_table, entity_id, lang, source_id)
);
CREATE INDEX IF NOT EXISTS i18n_names_lookup ON econ.i18n_names (entity_table, lang, entity_id);

-- Mã định danh bên ngoài (Wikidata QID, id trên cổng investvietnam, OSM…)
CREATE TABLE IF NOT EXISTS econ.external_ids (
  entity_table  text NOT NULL,
  entity_id     text NOT NULL,
  scheme        text NOT NULL,      -- wikidata | investvietnam | osm | mtqg_province
  external_id   text NOT NULL,
  source_id     text NOT NULL REFERENCES econ.sources(source_id),
  collected_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (entity_table, entity_id, scheme),
  UNIQUE (scheme, external_id, entity_table)
);

-- Ứng viên ranh giới KCN/CCN từ OSM: KHÔNG tự gắn vào khu nào; người duyệt quyết định.
CREATE TABLE IF NOT EXISTS econ.osm_industrial_candidates (
  osm_key       text PRIMARY KEY,           -- way/123, relation/456
  name          text,
  tags          jsonb NOT NULL,
  geom          geometry(Geometry, 4326),
  matched_asset_id text REFERENCES econ.industrial_assets(id),
  status        text NOT NULL DEFAULT 'candidate' CHECK (status IN ('candidate', 'linked', 'rejected')),
  source_id     text NOT NULL REFERENCES econ.sources(source_id),
  collected_at  timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS osm_industrial_candidates_geom ON econ.osm_industrial_candidates USING gist (geom);

-- ───────────── Kết nối nhà đầu tư ─────────────
-- Tối thiểu dữ liệu cá nhân: không lưu IP, không lưu số điện thoại; có hạn lưu trữ và xoá tự động.
CREATE TABLE IF NOT EXISTS econ.investor_inquiries (
  id                bigserial PRIMARY KEY,
  edition           text NOT NULL CHECK (edition IN ('vn-us', 'cn', 'jp', 'kr')),
  lang              text NOT NULL CHECK (lang IN ('vi', 'en', 'zh', 'ja', 'ko')),
  target_type       text NOT NULL CHECK (target_type IN ('province', 'industrial_asset')),
  target_id         text NOT NULL,
  organization      text,
  investor_country  text,                -- mã ISO 3166-1 alpha-2 do người gửi tự chọn
  sector            text,
  land_need_ha      numeric CHECK (land_need_ha IS NULL OR land_need_ha >= 0),
  timeline          text,
  message           text NOT NULL CHECK (length(message) BETWEEN 10 AND 4000),
  contact_name      text,
  contact_email     text NOT NULL CHECK (contact_email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  consent_version   text NOT NULL,
  consent_at        timestamptz NOT NULL,
  status            text NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'forwarded', 'answered', 'closed', 'spam')),
  forwarded_to      text,                -- cơ quan/đơn vị nhận chuyển tiếp (vd Sở Tài chính tỉnh, BQL KCN)
  admin_note        text,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  retention_until   timestamptz NOT NULL DEFAULT now() + interval '12 months'
);
CREATE INDEX IF NOT EXISTS investor_inquiries_status ON econ.investor_inquiries (status, created_at DESC);

CREATE OR REPLACE FUNCTION econ.purge_expired_inquiries() RETURNS int LANGUAGE sql AS $$
  WITH d AS (DELETE FROM econ.investor_inquiries WHERE retention_until < now() RETURNING 1)
  SELECT count(*)::int FROM d;
$$;

-- Chỉ số công khai cho trang nhà đầu tư: số liệu tổng hợp mới nhất theo tỉnh.
CREATE OR REPLACE VIEW econ.v_latest_aggregate AS
SELECT DISTINCT ON (indicator_code, scope, province_id)
  indicator_code, indicator_name, scope, province_id, value, unit, as_of, period, source_id, source_url, collected_at
FROM econ.aggregate_stats
ORDER BY indicator_code, scope, province_id, as_of DESC;
