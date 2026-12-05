# Lớp dữ liệu kinh tế địa phương — OCOP, KCN, CCN

Tài liệu này trả lời phần "Expected first response" trong `vietnam_map_local_economic_data_starter/CLAUDE.md`
và ghi lại những gì đã làm. Ngày lập: 05/12/2026.

> Repo **chưa có dữ liệu bản ghi thật**: mọi CSV trong hai gói starter đều là template rỗng, trừ danh mục
> 34 tỉnh/thành và 7 nguồn. Không bản ghi OCOP/KCN/CCN nào được tạo ra để lấp chỗ trống.

## 1. Kiểm kê repo

| Thành phần | Trạng thái trước | Sau đợt này |
| --- | --- | --- |
| `apps/web` (React + MapLibre + PMTiles) | Có, nhưng **thiếu** `src/map/style.ts` và `src/labels.ts` → không build được | Đã bổ sung; thêm lớp OCOP/KCN/CCN, thẻ chi tiết, trang quản trị dữ liệu, trang độ phủ |
| `services/api` | README nhắc tới nhưng **không có code** | Dựng lại API Fastify: `/search`, `/reverse`, `/places/:id`, `/route`, `/contributions`, `/admin/contributions`; thêm `/api/map/*`, `/admin/econ/*` |
| `packages/core` | Bỏ dấu, viết tắt, địa chỉ, polyline, chỉ đường, rủi ro góp ý | Thêm `econ.ts` (kiểm tra, trạng thái, trùng lặp) và `csv.ts` |
| `pipeline/sql` | `001_schema.sql` (schema `app`, `osm`), `002_refresh.sql` | Thêm `003_econ.sql` (schema `econ`) |
| `.env.example` | Thiếu (Makefile `setup` cần) | Đã thêm |
| `vietnam_map_local_economic_data_starter/` | Gói starter (schema, template, tài liệu) | Giữ nguyên, dùng làm chuẩn |
| `Vietnam_Map_Local_Data_CSV_PostGIS/` + `.xlsx` | Template tiếng Việt thứ hai (mã viết hoa) + danh mục 34 tỉnh, 7 nguồn | Giữ nguyên; có adapter đọc được |

Kiến trúc bản đồ: PMTiles (Planetiler, schema OpenMapTiles) phát qua Caddy → MapLibre; định tuyến Valhalla;
tìm kiếm OpenSearch (có dự phòng pg_trgm); PostGIS 16.

## 2. Xung đột giữa schema starter và schema app — đã xử lý thế nào

| Xung đột | Quyết định |
| --- | --- |
| Starter tạo bảng ở schema `public`; app dùng `app`/`osm` | Đặt ở schema riêng **`econ`** — nhập lại OSM không ảnh hưởng, có thể cấp quyền riêng |
| `app.ocop_products` (MVP) trùng tên với `ocop_products` của starter, mô hình đơn giản (không nguồn, không hạn) | **Không xoá/đổi** bảng cũ. Bảng mới là `econ.ocop_products`. Kế hoạch di chuyển ở mục 7 |
| Starter đặt `UNIQUE(tax_id)` | **Bỏ**: chi nhánh/cơ sở có thể dùng chung MST; trùng MST → hàng đợi duyệt (quy tắc 11: không gộp tự động) |
| Starter có `boundary` ngay trong `industrial_assets` | Tách bảng `econ.industrial_boundaries` để lưu **song song** ranh giới quy hoạch và thực tế (quy tắc 5 README) |
| Template thứ hai gộp pháp lý + hoạt động trong một cột `legal_status` (OPERATING, UNDER_CONSTRUCTION…) | Adapter tách thành `legal_status` + `operating_status`; ghi chú vào cảnh báo để người duyệt thấy |
| Template thứ hai không có `geocode_precision`, `collected_at`, `operating_status` (KCN), loại CCN | Adapter **không đoán**: độ chính xác để trống (→ không lên lớp điểm), `collected_at` = thời điểm Vietnam Map nhập, `operating_status` = `unknown`, loại CCN tạm `general` kèm cảnh báo bắt buộc duyệt |
| `province_id` (VN-P-001…) của template thứ hai là mã nội bộ, không phải mã hành chính | Lưu ở `econ.admin_areas.province_id`; cột `province_code` để trống cho tới khi nạp bộ mã chính thức |
| Chính tả `is_publicly_visitible` trong starter | Giữ nguyên để khớp template CSV |

## 3. Mô hình dữ liệu (schema `econ`)

```
file nguồn ──(sao chép bất biến)──► data/raw/<loại>/<ngày>/<sha8>-<tên>.csv
    │
    ▼  stageCsv: adapter → validateEconRecord (packages/core)
econ.import_batches ─┬─ econ.staging_rows (dữ liệu thô + chuẩn hoá + lỗi + cảnh báo)
                     │
                     ▼  publishBatch (chỉ dòng hợp lệ; savepoint từng dòng)
econ.sources ◄── econ.ocop_entities ◄── econ.ocop_products
                 econ.ocop_locations
                 econ.industrial_assets ◄── econ.industrial_boundaries (quy hoạch | thực tế)
                     │  trigger audit → econ.audit_log (ai, lúc nào, lý do, trước/sau)
                     ▼
                 econ.review_items (unverified | validation_warning | duplicate_candidate | expired_certificate | user_report)
                     ▼
view: v_ocop_products_public, v_map_ocop_entities, v_map_industrial, v_map_industrial_boundaries, v_coverage_by_province
```

Bảng phụ: `econ.admin_areas` (34 tỉnh), `econ.aggregate_stats` (số liệu tổng hợp — **không bao giờ** lên bản đồ),
`econ.legal_documents` (hiệu lực theo ngày; TT 69/2026/TT-BCT có `effective_from = 2026-12-18`, hàm
`econ.legal_document_in_force()` trả `false` trước ngày đó).

Quy tắc được ép ở **hai tầng** (core TypeScript + ràng buộc PostGIS):

- Provenance bắt buộc: `source_id` (khoá ngoại tới `econ.sources`), `source_url`, `collected_at`.
- Ba trạng thái tách riêng: pháp lý, hoạt động, xác minh.
- `CHECK`: khu `planned`/`terminated` không thể `operating`/`partially_operating`/`under_construction`;
  tỷ lệ lấp đầy phải kèm `occupancy_as_of`; đủ cặp vĩ độ/kinh độ; ranh giới phải `ST_IsValid`.
- Lớp điểm chỉ nhận `geocode_precision ∈ {rooftop, parcel, street}`. Tâm xã/huyện không thành điểm cơ sở.
- Hết hạn OCOP tính lúc đọc từ `valid_until` (`econ.ocop_public_status`), kể cả khi nguồn vẫn ghi "valid".
- Không ghi đè bản ghi `official_verified`/`cross_checked` bằng dữ liệu `unverified`; không cho chuyển pháp lý
  ngược (`established → planned`). Cả hai trường hợp → giữ lại, tạo mục duyệt ưu tiên cao.
- Trùng lặp: trùng MST, trùng số quyết định, trùng tên + địa chỉ, tên gần giống cùng tỉnh (Dice ≥ 0,85 và
  phần số giống nhau). **Mọi** cặp vào hàng đợi; chỉ người duyệt mới gộp. Cặp đã xác nhận "khác nhau" không bị hỏi lại.

## 4. Ma trận nguồn

Truy cập từ môi trường phát triển hiện tại: các tên miền `.gov.vn` bị proxy mạng của sandbox chặn, nên **chưa
kiểm tra được** định dạng/trường dữ liệu thực tế. Cột "Dự kiến" dưới đây lấy từ mô tả trong gói starter, cần
xác nhận khi có quyền truy cập.

| source_id | Nguồn | Loại | Dự kiến định dạng | Bản ghi chi tiết? | Cách lấy | Trạng thái |
| --- | --- | --- | --- | --- | --- | --- |
| SRC-ADMIN-001 | NQ 202/2025/QH15 (baochinhphu.vn) | Pháp lý | HTML/PDF | Danh mục 34 tỉnh | Đã nạp từ `dm_34_tinh_thanh.csv` | Đã có trong DB |
| SRC-OCOP-002 | Cổng MTQG — chỉ tiêu OCOP-06 | Thống kê | HTML | **Không** — chỉ số tổng hợp | Nhập tay vào `econ.aggregate_stats` | Chưa nhập (cần chụp số liệu + ngày) |
| SRC-OCOP-001 | Cổng Nông thôn mới | Cổng chính thức | HTML, có thể PDF quyết định | Có thể, theo địa phương | Adapter riêng sau khi kiểm tra điều khoản | Chưa kiểm tra |
| SRC-OCOP-003 | Cổng OCOP Việt Nam | Tham khảo | HTML | Có thể | Đối chiếu, không dùng làm căn cứ duy nhất | Chưa kiểm tra |
| SRC-CCN-001 | TT 14/2024/TT-BCT | Pháp lý | Văn bản | Không (quy định CSDL CCN) | Căn cứ pháp lý | Đã ghi `econ.legal_documents` |
| SRC-IND-001 | Bộ Công Thương | Cổng chính thức | HTML/PDF | CCN theo Sở Công Thương | Ưu tiên xin trích xuất CSDL CCN quốc gia | Chưa kiểm tra |
| SRC-LEGAL-001 | Công báo Chính phủ | Pháp lý | PDF/HTML | Quyết định thành lập KCN/điều chỉnh quy hoạch | Tra theo số quyết định | Chưa kiểm tra |
| (chưa có) | Ban quản lý KCN/KKT 34 tỉnh, Sở Công Thương, Sở NN&MT | Cơ quan địa phương | Excel/PDF/HTML | Có | Văn bản xin dữ liệu | Cần bổ sung vào `sources_registry.csv` |
| (chưa có) | Ranh giới KCN/CCN (quy hoạch tỉnh, QĐ thành lập) | Pháp lý/quy hoạch | Bản đồ PDF/DWG/SHP | Có | Xin file vector; số hoá thủ công nếu chỉ có PDF (ghi rõ trong `notes`) | Chưa có |

## 5. Quyền truy cập / thoả thuận dữ liệu còn thiếu

1. **Mạng phát triển**: cho phép các host `.gov.vn` cần kiểm tra (hoặc kiểm tra từ máy có mạng mở) trước khi viết adapter thu thập.
2. **Điều khoản sử dụng** của từng cổng (robots.txt, giấy phép tái sử dụng) — ghi vào `license_or_terms` trước khi thu thập.
3. **Văn bản đề nghị cung cấp dữ liệu** gửi: Văn phòng Điều phối NTM Trung ương (danh sách chủ thể/sản phẩm OCOP có quyết định),
   Bộ Công Thương / Sở Công Thương (CSDL CCN theo TT 14/2024), Ban quản lý KCN/KKT các tỉnh (danh mục KCN, ranh giới).
4. **Bộ mã đơn vị hành chính chính thức** sau sắp xếp 2025 (tỉnh + xã) để điền `province_code`, `commune_code` và bảng `app.admin_unit_mapping`.
5. **Ranh giới hành chính chính thức** (thay cho tâm tỉnh đang để trống trong `dm_34_tinh_thanh.csv`).
6. **Pháp lý về dữ liệu cá nhân** (Nghị định 13/2023/NĐ-CP): xác nhận phạm vi công bố tên/điện thoại của hộ kinh doanh OCOP. Hiện chỉ hiển thị `public_phone` khi nguồn đã công khai.

## 6. Kế hoạch theo giai đoạn

| GĐ | Nội dung | Trạng thái |
| --- | --- | --- |
| 0 | Kiểm kê repo, đối chiếu schema, đề xuất di chuyển | ✅ tài liệu này |
| 1 | Nguồn + provenance; migration `003_econ.sql`; nhập CSV (CLI + API); kiểm tra trường bắt buộc, enum, toạ độ, hạng sao, thứ tự ngày, nguồn; phát hiện trùng → duyệt; GeoJSON/WKT ranh giới; hàng đợi duyệt; audit | ✅ |
| 2 | Adapter thu thập theo nguồn (MTQG thống kê, NTM/OCOP theo tỉnh, Sở Công Thương, BQL KCN) | ⏳ chờ mục 5.1–5.3. Khung adapter có sẵn (`services/api/src/econ/adapters.ts`) |
| 3 | API bản đồ: `/api/map/ocop/entities`, `/ocop/products`, `/industrial-parks`, `/industrial-clusters`, `/industrial-boundaries`, `/search`, chi tiết có nguồn + huy hiệu xác minh; lọc bbox, bán kính, tỉnh/xã, loại, hạng sao, pháp lý, hoạt động | ✅ |
| 4 | Giao diện: bật/tắt lớp, gom cụm ở zoom thấp, polygon từ zoom 11, thẻ chi tiết có nguồn/ngày xác minh/trạng thái, quy hoạch ≠ thực tế | ✅ |
| 5 | Test schema + chuyển trạng thái (core), test nhập/duyệt/không gian (PostGIS), dashboard độ phủ, báo cáo tỉnh thiếu dữ liệu + bản ghi thiếu toạ độ | ✅ |
| 6 | Hàng đợi geocode có người kiểm tra (độ chính xác + độ tin cậy), không tự geocode cấp xã | ⏳ đề xuất kế tiếp |
| 7 | Tài khoản quản trị thật (thay token chung), phân quyền theo tỉnh | ⏳ trước khi mở cho đối tác |
| 8 | Chạy `expire` hằng ngày (cron), cảnh báo nguồn quá hạn cập nhật theo `update_frequency` | ⏳ |

## 7. Di chuyển từ `app.ocop_products` (MVP)

`app.ocop_products` chỉ được thẻ địa điểm OSM (`/places/:id`) đọc. Đề xuất, **chưa thực hiện**:

1. Khi có dữ liệu OCOP thật trong `econ`, viết view `app.ocop_products_v` đọc từ `econ.v_ocop_products_public`
   (chỉ sản phẩm còn hạn) nối qua toạ độ/`place_id` đã duyệt.
2. Chuyển `/places/:id` sang view mới; so sánh kết quả trong một bản phát hành.
3. Đổi tên bảng cũ thành `app.ocop_products_legacy`, giữ ít nhất một chu kỳ sao lưu, rồi mới xoá.

Không bước nào xoá dữ liệu mà không có bản sao lưu và xác nhận của chủ dự án.

## 8. Quy trình vận hành

```bash
make econ-migrate                       # chạy pipeline/sql/*.sql (idempotent)
make econ-seed                          # nạp 7 nguồn + 34 tỉnh từ Vietnam_Map_Local_Data_CSV_PostGIS
npm run econ -w @vnmap/api -- validate path/to/ocop_entities.csv          # chỉ kiểm tra
npm run econ -w @vnmap/api -- import path/to/sources_registry.csv --publish
npm run econ -w @vnmap/api -- import-dir path/to/thu_muc --publish        # tự xếp thứ tự phụ thuộc
make econ-report                        # báo cáo độ phủ (Markdown)
make econ-export                        # GeoJSON + CSV ra data/output/econ
npm run econ -w @vnmap/api -- expire    # đưa chứng nhận hết hạn vào hàng đợi (nên chạy hằng ngày)
```

Trên web: `/#/admin/econ` (nhập CSV, xem lỗi từng dòng, xuất bản/huỷ lô, duyệt: xác minh, đối chiếu, sửa,
gộp, loại, bỏ qua; lịch sử thay đổi từng bản ghi), `/#/coverage` (độ phủ theo tỉnh, theo nguồn, số liệu tổng hợp, tải dữ liệu).

Thứ tự nhập: `sources_registry` → `ocop_entities` → `ocop_products` / `ocop_locations` → `industrial_parks` /
`industrial_clusters` → `industrial_boundaries`. Khoá ngoại sai (vd sản phẩm của chủ thể chưa có) bị từ chối
ở dòng đó, các dòng khác vẫn xuất bản.
