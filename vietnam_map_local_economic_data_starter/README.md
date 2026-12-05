# VIETNAM MAP — LOCAL ECONOMIC DATA STARTER

**Phiên bản:** 0.1.0  
**Ngày đóng gói:** 05/12/2026  
**Mục tiêu:** Khởi tạo bộ khung dữ liệu và quy trình thu thập cho hai lớp dữ liệu quốc gia:
1. Chủ thể và sản phẩm OCOP.
2. Khu công nghiệp (KCN) và cụm công nghiệp (CCN).

> QUAN TRỌNG: Đây là **starter data package** gồm schema, CSV template, danh mục nguồn, quy tắc xác minh, SQL PostGIS và chỉ dẫn cho Claude Code. Đây **không phải** danh sách đầy đủ 9.324 chủ thể OCOP, 17.638 sản phẩm, hay toàn bộ KCN/CCN. Không được hiển thị số liệu thống kê toàn quốc như các bản ghi địa điểm. Cần thu thập từng hồ sơ từ nguồn chính thức và đối chiếu trước khi công bố.

## 1. Cấu trúc thư mục

- `data/raw/`: dữ liệu thô nguyên bản theo nguồn; không ghi đè.
- `data/processed/`: dữ liệu đã chuẩn hóa để import.
- `schemas/`: JSON Schema cho các entity chính.
- `sql/`: DDL PostgreSQL/PostGIS.
- `scripts/`: kiểm tra CSV cơ bản.
- `docs/`: từ điển dữ liệu, nguồn, quy trình, prompt giao việc Claude Code.
- `CLAUDE.md`: hướng dẫn làm việc trong repository.

## 2. Các file CSV

| File | Mục đích |
|---|---|
| `data/processed/ocop_entities.csv` | Chủ thể OCOP: doanh nghiệp, HTX, hộ/cơ sở, tổ hợp tác |
| `data/processed/ocop_products.csv` | Sản phẩm OCOP, hạng sao, chứng nhận |
| `data/processed/ocop_locations.csv` | Cơ sở sản xuất/địa điểm kinh doanh |
| `data/processed/industrial_parks.csv` | Khu công nghiệp, khu chế xuất, khu công nghệ cao nếu được phân loại rõ |
| `data/processed/industrial_clusters.csv` | Cụm công nghiệp |
| `data/processed/industrial_boundaries.csv` | Ranh giới không gian dạng GeoJSON hoặc WKT |
| `data/processed/sources_registry.csv` | Danh mục nguồn dữ liệu và lịch sử xác minh |
| `data/processed/admin_areas.csv` | Danh mục tỉnh/thành tham chiếu hiện hành; cần bổ sung mã hành chính chính thức |

## 3. Số liệu tổng hợp tham chiếu

Cổng Chương trình MTQG hiển thị dữ liệu OCOP cập nhật đến 17/11/2026:
- 9.324 chủ thể OCOP.
- 17.638 sản phẩm OCOP còn hạn.
- 1.924 chủ thể là doanh nghiệp.
- 2.574 chủ thể là hợp tác xã.
- 4.548 chủ thể là cơ sở sản xuất/hộ kinh doanh.
- 278 chủ thể là tổ hợp tác.

Đây là **số liệu thống kê cấp quốc gia**, không phải dữ liệu chi tiết từng chủ thể/sản phẩm. Cần lưu kèm ngày chụp dữ liệu và URL nguồn.

## 4. Trạng thái xác minh

- `official_verified`: có quyết định/văn bản/cổng dữ liệu chính thức hỗ trợ.
- `cross_checked`: đã đối chiếu ít nhất hai nguồn, nhưng thiếu căn cứ pháp lý trực tiếp.
- `unverified`: mới phát hiện từ nguồn thứ cấp hoặc chưa kiểm tra.
- `rejected`: trùng lặp, sai đối tượng hoặc không đủ căn cứ.

Trạng thái hoạt động và trạng thái xác minh là hai trường khác nhau. Không được suy luận “đang hoạt động” chỉ từ việc có tên trong quy hoạch.

## 5. Quy tắc địa lý

- Lưu tọa độ WGS84: `latitude`, `longitude`, EPSG:4326.
- KCN/CCN nên có geometry polygon ranh giới, không chỉ centroid.
- Phân biệt `planned_boundary` và `actual_boundary`.
- Không tự động geocode địa chỉ cấp xã thành tọa độ cơ sở chính xác.
- Ghi `geocode_precision`: `rooftop`, `parcel`, `street`, `commune_centroid`, `district_centroid`, `unknown`.
- Địa chỉ cũ và địa chỉ theo đơn vị hành chính hiện hành phải lưu riêng; không xóa địa chỉ nguồn.
- Mọi bản ghi phải có `source_id`, `source_url`, `collected_at`, `last_verified_at`.

## 6. Cách chạy kiểm tra

```bash
python scripts/validate_csv.py
```

Script kiểm tra header, encoding và một số trường bắt buộc. Đây không phải xác minh sự thật hoặc kiểm tra pháp lý.

## 7. Nguồn chính thức ưu tiên

Xem `docs/SOURCES.md`. Đặc biệt:
- OCOP: Cổng MTQG và cơ quan quản lý OCOP; dùng thống kê MTQG làm baseline, không thay thế danh mục chi tiết.
- CCN: Bộ Công Thương; Thông tư 14/2024/TT-BCT. Thông tư 69/2026/TT-BCT sửa đổi Thông tư 14 và có hiệu lực từ 18/12/2026, vì vậy tại ngày đóng gói 05/12/2026 cần đánh dấu là **đã ban hành nhưng chưa có hiệu lực**.
- KCN/KKT: cơ sở dữ liệu chuyên ngành KCN/KKT, Ban Quản lý KCN/KKT cấp tỉnh, quyết định thành lập và quy hoạch tỉnh.

## 8. Không được làm

- Không tạo dữ liệu giả để lấp đầy danh sách.
- Không tự bịa tọa độ, mã số thuế, số quyết định, diện tích, tỷ lệ lấp đầy.
- Không coi dữ liệu quy hoạch là khu đã thành lập hoặc đang hoạt động.
- Không sao chép dữ liệu từ nguồn thứ cấp mà bỏ mất nguồn gốc và điều khoản sử dụng.
- Không công khai dữ liệu cá nhân không cần thiết của chủ hộ/cá nhân.
