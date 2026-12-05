-- Cổng doanh nghiệp: chủ thể OCOP tự tạo tài khoản, nhận quyền quản lý hồ sơ (được quản trị viên duyệt) và tự cập nhật
-- phần thông tin TỰ KHAI. Thông tin chính thức (tên, loại hình, sản phẩm, sao, quyết định, hạn chứng nhận) vẫn chỉ đến từ
-- nguồn có ghi nguồn và không sửa được từ cổng doanh nghiệp.
--
-- Dữ liệu cá nhân: email tài khoản, số điện thoại xác minh trong yêu cầu nhận quyền là RIÊNG TƯ (chỉ quản trị viên thấy).
-- Liên hệ công khai chỉ hiện khi doanh nghiệp tự chọn công khai. Idempotent.

CREATE TABLE IF NOT EXISTS econ.business_accounts (
  id                bigserial PRIMARY KEY,
  email             text NOT NULL,
  password_hash     text NOT NULL,
  display_name      text,
  terms_version     text NOT NULL,
  email_verified_at timestamptz,
  status            text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended')),
  created_at        timestamptz NOT NULL DEFAULT now(),
  last_login_at     timestamptz
);
CREATE UNIQUE INDEX IF NOT EXISTS econ_business_accounts_email_uq ON econ.business_accounts (lower(email));

CREATE TABLE IF NOT EXISTS econ.business_sessions (
  token_sha256 text PRIMARY KEY,
  account_id   bigint NOT NULL REFERENCES econ.business_accounts(id) ON DELETE CASCADE,
  created_at   timestamptz NOT NULL DEFAULT now(),
  expires_at   timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS econ_business_sessions_acc_idx ON econ.business_sessions (account_id);

CREATE TABLE IF NOT EXISTS econ.business_tokens (
  token_sha256 text PRIMARY KEY,
  account_id   bigint NOT NULL REFERENCES econ.business_accounts(id) ON DELETE CASCADE,
  purpose      text NOT NULL CHECK (purpose IN ('verify_email', 'reset_password')),
  expires_at   timestamptz NOT NULL,
  used_at      timestamptz
);

-- Yêu cầu nhận quyền quản lý hồ sơ một chủ thể OCOP. Quản trị viên xác minh (gọi số điện thoại công khai của cơ quan,
-- đối chiếu giấy tờ…) rồi duyệt. Một chủ thể có thể có nhiều tài khoản được duyệt (vd giám đốc + nhân viên).
CREATE TABLE IF NOT EXISTS econ.entity_claims (
  id             bigserial PRIMARY KEY,
  account_id     bigint NOT NULL REFERENCES econ.business_accounts(id) ON DELETE CASCADE,
  entity_id      text NOT NULL REFERENCES econ.ocop_entities(id),
  role_title     text,
  evidence       text,              -- vd mã số thuế, số giấy chứng nhận ĐKKD, số quyết định OCOP
  contact_phone  text,              -- RIÊNG TƯ: chỉ để quản trị viên gọi xác minh
  status         text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'revoked')),
  reviewer       text,
  review_note    text,
  reviewed_at    timestamptz,
  created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS econ_entity_claims_open_uq ON econ.entity_claims (account_id, entity_id) WHERE status IN ('pending', 'approved');
CREATE INDEX IF NOT EXISTS econ_entity_claims_status_idx ON econ.entity_claims (status, created_at);

-- Hồ sơ tự khai của chủ thể. Văn bản đa ngữ do chính doanh nghiệp viết (không tự dịch).
CREATE TABLE IF NOT EXISTS econ.entity_profiles (
  entity_id             text PRIMARY KEY REFERENCES econ.ocop_entities(id),
  description           jsonb NOT NULL DEFAULT '{}'::jsonb,   -- {vi, en, zh, ja, ko}
  cooperation_note      jsonb NOT NULL DEFAULT '{}'::jsonb,   -- nhu cầu hợp tác/đầu tư, theo ngôn ngữ
  seeking               text[] NOT NULL DEFAULT '{}',          -- investment, distribution, export, technology, joint_venture, raw_material
  website               text,
  public_email          text,
  public_phone          text,
  founded_year          smallint CHECK (founded_year BETWEEN 1900 AND 2100),
  employees_range       text CHECK (employees_range IN ('1-9', '10-49', '50-199', '200-999', '1000+')),
  annual_capacity       text,
  export_markets        text[] NOT NULL DEFAULT '{}',          -- mã quốc gia ISO 3166-1 alpha-2
  certifications        text[] NOT NULL DEFAULT '{}',          -- tự khai: ISO 22000, HACCP, VietGAP…
  -- Vị trí tự khai: chỉ lên bản đồ sau khi quản trị viên duyệt.
  location_lat          double precision CHECK (location_lat BETWEEN -90 AND 90),
  location_lng          double precision CHECK (location_lng BETWEEN -180 AND 180),
  location_status       text CHECK (location_status IN ('pending', 'approved', 'rejected')),
  location_reviewed_by  text,
  location_reviewed_at  timestamptz,
  hidden                boolean NOT NULL DEFAULT false,
  hidden_reason         text,
  updated_by_account    bigint REFERENCES econ.business_accounts(id) ON DELETE SET NULL,
  updated_at            timestamptz NOT NULL DEFAULT now(),
  CHECK ((location_lat IS NULL) = (location_lng IS NULL))
);

CREATE TABLE IF NOT EXISTS econ.product_profiles (
  product_id          text PRIMARY KEY REFERENCES econ.ocop_products(id),
  description         jsonb NOT NULL DEFAULT '{}'::jsonb,     -- {vi, en, zh, ja, ko}
  specifications      text,      -- quy cách, đóng gói
  annual_output       text,
  min_order           text,
  hidden              boolean NOT NULL DEFAULT false,
  hidden_reason       text,
  updated_by_account  bigint REFERENCES econ.business_accounts(id) ON DELETE SET NULL,
  updated_at          timestamptz NOT NULL DEFAULT now()
);

-- Lịch sử mọi lần sửa (để quản trị viên xem, ẩn, khôi phục).
CREATE TABLE IF NOT EXISTS econ.profile_revisions (
  id          bigserial PRIMARY KEY,
  entity_id   text NOT NULL REFERENCES econ.ocop_entities(id),
  product_id  text REFERENCES econ.ocop_products(id),
  account_id  bigint REFERENCES econ.business_accounts(id) ON DELETE SET NULL,
  actor       text NOT NULL,
  before      jsonb,
  after       jsonb NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS econ_profile_revisions_entity_idx ON econ.profile_revisions (entity_id, created_at DESC);

-- Lớp điểm OCOP: toạ độ chính thức đủ chính xác, HOẶC vị trí tự khai đã được duyệt (ghi rõ nguồn vị trí).
DROP VIEW IF EXISTS econ.v_coverage_by_province, econ.v_map_ocop_entities;
CREATE VIEW econ.v_map_ocop_entities AS
SELECT e.id, e.display_name, e.entity_type, e.province_name_current, e.commune_name_current,
       e.address_current, e.geocode_precision, e.verification_status, e.last_verified_at,
       CASE WHEN e.geom IS NOT NULL AND e.geocode_precision IN ('rooftop','parcel','street') THEN e.geom
            ELSE ST_SetSRID(ST_MakePoint(pr.location_lng, pr.location_lat), 4326) END AS geom,
       CASE WHEN e.geom IS NOT NULL AND e.geocode_precision IN ('rooftop','parcel','street') THEN 'official' ELSE 'self_declared' END AS location_source,
       coalesce(s.n_valid, 0) AS products_valid, s.max_star,
       coalesce(s.sectors, '{}') AS sectors, coalesce(s.product_names, '{}') AS product_names,
       (pr.entity_id IS NOT NULL AND NOT pr.hidden) AS has_profile
FROM econ.ocop_entities e
LEFT JOIN econ.entity_profiles pr ON pr.entity_id = e.id
LEFT JOIN LATERAL (
  SELECT (count(*) FILTER (WHERE public_status = 'valid'))::int AS n_valid,
         max(star_rating) FILTER (WHERE public_status = 'valid') AS max_star,
         array_agg(DISTINCT sector_code ORDER BY sector_code) FILTER (WHERE sector_code IS NOT NULL) AS sectors,
         (array_agg(product_name ORDER BY public_status = 'valid' DESC, star_rating DESC NULLS LAST, product_name))[1:5] AS product_names
  FROM econ.v_ocop_products_public p WHERE p.entity_id = e.id
) s ON true
WHERE e.verification_status <> 'rejected' AND e.merged_into IS NULL
  AND ((e.geom IS NOT NULL AND e.geocode_precision IN ('rooftop','parcel','street'))
       OR (pr.location_status = 'approved' AND pr.location_lat IS NOT NULL AND NOT pr.hidden));

-- Tạo lại view độ phủ (phụ thuộc v_map_ocop_entities) — giữ nguyên định nghĩa của 003.
CREATE OR REPLACE VIEW econ.v_coverage_by_province AS
WITH ent AS (
  SELECT app.vn_ascii(e.province_name_current) AS k, count(*)::int AS n,
         (count(*) FILTER (WHERE e.verification_status IN ('official_verified','cross_checked')))::int AS n_verified,
         (count(*) FILTER (WHERE m.id IS NULL))::int AS n_no_point,
         max(e.collected_at) AS last_collected
  FROM econ.ocop_entities e LEFT JOIN econ.v_map_ocop_entities m ON m.id = e.id
  WHERE e.verification_status <> 'rejected' AND e.merged_into IS NULL GROUP BY 1
), prod AS (
  SELECT app.vn_ascii(e.province_name_current) AS k,
         (count(*) FILTER (WHERE p.public_status = 'valid'))::int AS n_valid,
         (count(*) FILTER (WHERE p.public_status = 'expired'))::int AS n_expired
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
