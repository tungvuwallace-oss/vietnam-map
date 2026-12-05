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
| `services/api` | API Fastify: `/search`, `/reverse`, `/places`, `/route`, `/contributions`, `/admin/contributions`; lớp kinh tế `/api/map/*`, quản trị `/admin/econ/*`; CLI `npm run econ` |
| `apps/web` | Web app React + MapLibre: tìm kiếm, thẻ địa điểm, chỉ đường 4 phương tiện, góp ý, trang duyệt `/#/admin`; lớp OCOP/KCN/CCN, quản trị dữ liệu `/#/admin/econ`, độ phủ `/#/coverage` |
| `docs/ECON_DATA_PLAN.md` | Kiểm kê, mô hình dữ liệu, ma trận nguồn, kế hoạch cho lớp dữ liệu OCOP · KCN · CCN |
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

## Lớp dữ liệu kinh tế: OCOP · KCN · CCN

Dữ liệu chủ thể/sản phẩm OCOP, khu và cụm công nghiệp nằm ở schema `econ`, mỗi bản ghi đều có nguồn, ngày thu thập,
trạng thái xác minh, lịch sử sửa. Chi tiết: [`docs/ECON_DATA_PLAN.md`](docs/ECON_DATA_PLAN.md).

```bash
make econ-migrate            # tạo schema econ (DB tạo mới bằng docker compose đã tự chạy)
make econ-seed               # 7 nguồn + 34 tỉnh/thành
make econ-import DIR=../vietnam_map_local_economic_data_starter/data/processed
make econ-report             # tỉnh còn thiếu dữ liệu, bản ghi thiếu toạ độ, hàng đợi duyệt
```

Hoặc nhập CSV trên web tại `/#/admin/econ`. Bản đồ chỉ hiện địa điểm có toạ độ đủ chính xác (rooftop/parcel/street);
khu **quy hoạch** vẽ vòng rỗng và ranh giới nét đứt, không bao giờ trông như khu đang hoạt động; sản phẩm OCOP quá
`valid_until` tự hiện "hết hạn". Số liệu tổng hợp quốc gia chỉ xem ở `/#/coverage`, không thành điểm trên bản đồ.

Cập nhật dữ liệu hằng tuần: chạy lại `make data tiles index`; Valhalla cần `force_rebuild=True` một lần.

## 4 phiên bản nhà đầu tư & đồng bộ dữ liệu quốc gia

- **Phiên bản** `vn-us` (en/vi), `cn` (zh), `jp` (ja), `kr` (ko): `?edition=kr` hoặc build riêng `make build-editions`. Trang nhà đầu tư `#/invest` (34 tỉnh, chỉ tiêu có nguồn, KCN/CCN, form kết nối có đồng ý). Quản trị yêu cầu + đồng bộ: `#/admin/invest`.
- **Đồng bộ tự động**: `make sync-status`, `make sync`, `make sync-due`; worker `docker compose --profile sync up -d sync-worker`; hoặc GitHub Actions `data-sync` (secret `DATABASE_URL`). Mỗi lần chạy ghi `econ.sync_runs`, bản gốc ở `data/raw/sync/`.
- **Rào cản giấy phép/truy cập và việc cần anh/chị quyết định**: xem [`docs/DATA_SYNC_AND_EDITIONS.md`](docs/DATA_SYNC_AND_EDITIONS.md).

## Thử API

```bash
curl "localhost:3001/search?q=ho guom&lat=21.03&lng=105.85"
curl "localhost:3001/route?from=105.852,21.0285&to=105.8342,21.0368&mode=motorbike"
curl "localhost:3001/reverse?lat=21.0285&lng=105.852"
curl "localhost:3001/api/map/industrial-parks?province=Bắc Ninh&display=operating"
curl "localhost:3001/api/map/ocop/entities?bbox=105.5,20.8,106.2,21.3&rating=4"
curl "localhost:3001/api/map/coverage"
curl -X POST localhost:3001/contributions -H 'content-type: application/json' \
  -d '{"kind":"report_issue","payload":{"lat":21.03,"lng":105.85,"message":"Phố này cấm xe máy giờ cao điểm"}}'
```

## Test

```bash
npm test   # 22 test core: bỏ dấu, viết tắt, địa chỉ, polyline, chỉ đường, rủi ro góp ý, kiểm tra dữ liệu OCOP/KCN/CCN, trạng thái, trùng lặp, CSV
# + 4 test tích hợp PostGIS (nhập → xuất bản → duyệt/gộp → API), chạy khi có CSDL test riêng:
TEST_DATABASE_URL=postgres://vnmap:vnmap_dev@localhost:5432/vnmap_test npm test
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
- [x] Khung nhập dữ liệu OCOP / KCN / CCN có nguồn gốc, kiểm tra, hàng đợi duyệt, audit, API + lớp bản đồ (`docs/ECON_DATA_PLAN.md`)
- [ ] Nhập dữ liệu OCOP và du lịch của 1–2 tỉnh thí điểm (chờ chọn tỉnh + nguồn — repo hiện chỉ có template rỗng)
- [ ] Dữ liệu khu/cụm công nghiệp từ nguồn chính thức (chờ quyền truy cập / thoả thuận dữ liệu, xem mục 5 của tài liệu)
- [ ] Điền bảng `app.admin_unit_mapping` từ nghị quyết sắp xếp đơn vị hành chính
- [ ] Tìm theo số nhà (đã có `osm.addresses`, chưa đưa vào index)

## Lưu ý kỹ thuật

- **Câu chỉ đường tiếng Việt:** Valhalla chưa có bản dịch `vi-VN`, nên `packages/core/src/routing.ts` tự dịch theo loại maneuver. Về lâu dài có thể đóng góp file ngôn ngữ cho Valhalla.
- **Font:** đang dùng glyph Noto Sans từ CDN công khai của Protomaps. Trước khi ra mắt, tự host glyph trên CDN của mình.
- **Đăng nhập quản trị:** GĐ1 dùng một token chung. Thay bằng tài khoản thật trước GĐ2.
- **Giấy phép dữ liệu:** dữ liệu OSM theo ODbL — giữ ghi nguồn "© OpenStreetMap contributors". Dữ liệu riêng của Vietnam Map nằm ở schema `app`, tách khỏi schema `osm`.
