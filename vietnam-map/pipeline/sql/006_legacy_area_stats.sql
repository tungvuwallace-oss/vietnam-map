-- Số liệu thống kê theo ĐỊA GIỚI TRƯỚC 01/7/2025 (63 tỉnh cũ), như Cục Thống kê đang công bố trên PX-Web.
--
-- Không cộng dồn, không quy đổi sang 34 tỉnh mới: mỗi dòng giữ đúng tên địa phương nguồn ghi (legacy_area).
-- province_id chỉ là tỉnh MỚI mà tỉnh cũ đó được sáp nhập NGUYÊN VẸN vào, theo econ.admin_areas.merger_note
-- (NQ 202/2025/QH15), để trang tỉnh mới hiển thị "các thành phần" của nó. NULL khi không đối chiếu được
-- (vd "Hà Tây" — đơn vị đã giải thể từ 2008, "Không xác định", vùng kinh tế, cả nước).
-- Đây là số liệu tổng hợp: không bao giờ thành điểm trên bản đồ. Idempotent.

CREATE TABLE IF NOT EXISTS econ.legacy_area_stats (
  id              bigserial PRIMARY KEY,
  indicator_code  text NOT NULL,          -- NSO:<mã bảng>[:<chỉ tiêu>]
  indicator_name  text NOT NULL,          -- tên bảng / chỉ tiêu đúng như nguồn
  area_kind       text NOT NULL CHECK (area_kind IN ('national', 'region', 'province', 'unknown')),
  legacy_area     text NOT NULL,          -- tên địa phương đúng như nguồn ghi
  legacy_area_key text NOT NULL,          -- khoá so khớp (bỏ dấu, chuẩn hoá)
  province_id     text REFERENCES econ.admin_areas(province_id),
  year            int  NOT NULL,
  period_label    text NOT NULL,          -- vd "2024", "Sơ bộ 2025", "Ước tính 2025"
  data_status     text NOT NULL CHECK (data_status IN ('official', 'preliminary', 'estimate')),
  value           numeric NOT NULL,
  unit            text,
  source_id       text NOT NULL REFERENCES econ.sources(source_id),
  source_url      text NOT NULL,
  source_updated  date,                   -- "Cập nhật lần cuối" của bảng
  collected_at    timestamptz NOT NULL,
  updated_at      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT legacy_area_stats_uniq UNIQUE (indicator_code, legacy_area_key, year)
);

CREATE INDEX IF NOT EXISTS legacy_area_stats_province ON econ.legacy_area_stats (province_id, indicator_code, year DESC);
