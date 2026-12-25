# Vietnam Map — MVP web (Giai đoạn 0–1)

Bản đồ khám phá Việt Nam: bản đồ toàn quốc tiếng Việt, tìm kiếm có/không dấu, chỉ đường **ô tô · xe máy · xe đạp · đi bộ**, người dùng góp ý và trang duyệt. Dựng theo kế hoạch *Kế hoạch thực hiện dự án Vietnam Map (Web + App)*.

## Kiến trúc

```
OpenStreetMap (Geofabrik)
   ├─ Planetiler ──► vietnam.pmtiles ──► Caddy/CDN ──► Web (MapLibre GL JS)
   ├─ Valhalla  ──► chỉ đường ─────────────────────► API ─┐
   └─ osm2pgsql ──► PostGIS (osm.* → app.places) ──► API ─┤──► Web
                         └─► OpenSearch (tìm kiếm) ► API ─┘
```

| Thư mục | Nội dung |
| --- | --- |
| `pipeline/` | Tải OSM, nhập PostGIS (`osm2pgsql/vietnam.lua`), schema SQL, build PMTiles, cắt gói theo tỉnh, lớp chủ quyền |
| `packages/core` | Thư viện dùng chung web ↔ API ↔ (sau này) mobile: bỏ dấu, chuẩn hoá viết tắt, tách địa chỉ VN, polyline, phương tiện, câu chỉ đường tiếng Việt, chấm rủi ro đóng góp |
| `services/api` | API Fastify: `/search`, `/reverse`, `/places`, `/route`, `/contributions`, `/admin/contributions` |
| `apps/web` | Web app React + MapLibre: tìm kiếm, thẻ địa điểm, chỉ đường 4 phương tiện, góp ý, trang duyệt `/#/admin` |
| `apps/food` | Bản đồ quán ăn, dùng được khi không có mạng; độc lập với API ([README](apps/food/README.md)) |
| `services/food-reviews` | Máy chủ chia sẻ đánh giá cho `apps/food` ([README](services/food-reviews/README.md)) |
| `infra/` | Cấu hình tile server (Caddy) |

## Chạy lần đầu

Cần: Docker, Node.js ≥ 20, ~15 GB ổ trống, 8 GB RAM. Nên có `osm2pgsql` ≥ 1.9 (không có thì script tự dùng Docker).

```bash
make setup        # npm install + tạo .env (đổi ADMIN_TOKEN, tối thiểu 12 ký tự)
make infra        # bật PostGIS, OpenSearch, tile server
make data         # tải OSM Việt Nam (~300 MB) và nhập PostGIS  (~10 phút)
make tiles        # build vietnam.pmtiles                         (~10–20 phút)
make routing      # bật Valhalla, lần đầu tự build đồ thị          (~10–30 phút)
make index        # đổ địa điểm sang OpenSearch
make dev          # API http://localhost:3001 · web http://localhost:5173
```

Trang duyệt góp ý: `http://localhost:5173/#/admin`, nhập `ADMIN_TOKEN`.

Cập nhật dữ liệu hằng tuần: chạy lại `make data tiles index`; Valhalla cần `force_rebuild=True` một lần.

## Thử API

```bash
curl "localhost:3001/search?q=ho guom&lat=21.03&lng=105.85"
curl "localhost:3001/route?from=105.852,21.0285&to=105.8342,21.0368&mode=motorbike"
curl "localhost:3001/reverse?lat=21.0285&lng=105.852"
curl -X POST localhost:3001/contributions -H 'content-type: application/json' \
  -d '{"kind":"report_issue","payload":{"lat":21.03,"lng":105.85,"message":"Phố này cấm xe máy giờ cao điểm"}}'
```

## Test

```bash
npm test   # 13 test: bỏ dấu, viết tắt, tách địa chỉ, polyline, chỉ đường tiếng Việt, rủi ro, truy vấn tìm kiếm
```

## Tiến độ so với kế hoạch

**Giai đoạn 0 — Khởi động**
- [x] Script tải OSM, dựng tile PMTiles, Valhalla, tìm kiếm
- [ ] Thử 50 tuyến ở Hà Nội và TP.HCM, 100 địa chỉ thật → ghi tỉ lệ đúng (cần chạy trên dữ liệu thật)
- [ ] Gặp luật sư — xem `pipeline/boundaries/README.md`

**Giai đoạn 1 — MVP web**
- [x] Bản đồ toàn VN tiếng Việt, GPS, chỉ đường 4 phương tiện (xe máy tránh cao tốc)
- [x] Tìm kiếm có/không dấu, viết tắt (Q.1, TP.HCM, KCN…), ưu tiên kết quả gần
- [x] Báo lỗi, thêm/sửa/báo đóng cửa địa điểm; hàng đợi duyệt theo mức rủi ro
- [x] Ẩn ranh giới tranh chấp của OSM, nhãn Hoàng Sa / Trường Sa / Biển Đông (toạ độ tạm, **phải duyệt**)
- [x] Bảng sẵn cho OCOP, doanh nghiệp, ánh xạ địa chỉ cũ → mới
- [ ] Nhập dữ liệu OCOP và du lịch của 1–2 tỉnh thí điểm (chờ chọn tỉnh + nguồn)
- [ ] Lớp khu công nghiệp từ nguồn công khai
- [ ] Điền bảng `app.admin_unit_mapping` từ nghị quyết sắp xếp đơn vị hành chính
- [ ] Tìm theo số nhà (đã có `osm.addresses`, chưa đưa vào index)

## Lưu ý kỹ thuật

- **Câu chỉ đường tiếng Việt:** Valhalla chưa có bản dịch `vi-VN`, nên `packages/core/src/routing.ts` tự dịch theo loại maneuver. Về lâu dài có thể đóng góp file ngôn ngữ cho Valhalla.
- **Font:** đang dùng glyph Noto Sans từ CDN công khai của Protomaps. Trước khi ra mắt, tự host glyph trên CDN của mình.
- **Đăng nhập quản trị:** GĐ1 dùng một token chung. Thay bằng tài khoản thật trước GĐ2.
- **Giấy phép dữ liệu:** dữ liệu OSM theo ODbL — giữ ghi nguồn "© OpenStreetMap contributors". Dữ liệu riêng của Vietnam Map nằm ở schema `app`, tách khỏi schema `osm`.
