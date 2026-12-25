# Bản đồ quán ăn Việt Nam

Web app (PWA) cài được lên điện thoại: tìm quán, xem quán trong video, chỉ đường và dẫn đường bằng giọng nói. Dùng được cả khi **không có mạng** sau khi tải gói khu vực. Không cần máy chủ riêng: chỉ là file tĩnh.

```bash
npm install                      # ở thư mục vietnam-map/
npm run dev -w @vnmap/food       # http://localhost:5174 (chưa có chế độ offline)
npm run build -w @vnmap/food     # ra apps/food/dist
npm run preview -w @vnmap/food   # chạy thử bản build, có offline
npm test -w @vnmap/food
```

Đưa `dist/` lên bất kỳ nơi chứa web tĩnh nào có **HTTPS** và hỗ trợ **Range request**. GPS và chế độ offline chỉ chạy trên HTTPS (hoặc localhost).

## Dữ liệu

| File | Nội dung |
| --- | --- |
| `public/packs/<id>.pmtiles` | Bản đồ nền |
| `public/packs/<id>.graph.gz` | Mạng đường: một chiều, cấm rẽ, quyền đi của từng loại xe |
| `public/packs/<id>.food.json.gz` | Quán ăn |
| `public/packs/vn.*` | Quốc lộ, tỉnh lộ cả nước, dùng để nối giữa các thành phố |
| `public/picks.json` | Quán trong video YouTube |

Nguồn: [Overture Maps](https://overturemaps.org) bản 2026-12-16 (đường, sông hồ từ © OpenStreetMap, ODbL; địa điểm theo giấy phép ghi ở từng bản ghi nguồn). Nguồn này **không có điểm đánh giá**, nên app không xếp hạng quán.

Thêm khu vực: thêm một dòng vào `pipeline/areas.json` rồi chạy:

```bash
python3 -m venv .venv && .venv/bin/pip install pyarrow shapely numpy tippecanoe
mkdir -p overture
for t in place segment water land_use division division_area; do .venv/bin/python pipeline/fetch_overture.py $t overture; done   # ~2,3 GB
.venv/bin/python pipeline/build_all.py overture <id>      # bỏ <id> để build lại tất cả
```

Khi đổi bản Overture, sửa số phiên bản trong `fetch_overture.py`, `build_sea.py` và `build_all.py`; người dùng sẽ thấy "có bản mới".

## Thêm quán trong video cho mọi người

Mỗi quán là một mục trong `items` của `public/picks.json`:

```json
{ "id": "…", "name": "…", "address": "…", "lat": 0, "lng": 0, "videoId": "11 ký tự", "videoTitle": "…", "startS": 0, "note": "…" }
```

Tên, địa chỉ và toạ độ phải lấy từ video hoặc phần mô tả và đã đối chiếu. Không điền phỏng đoán. Ảnh là ảnh bìa video, hiển thị từ YouTube kèm link về video gốc.

Quán người dùng tự thêm trong app chỉ nằm trên máy của họ.

## Giới hạn

- Ngoài các khu vực trong `areas.json` chỉ có đường lớn.
- Thời gian đi là ước tính theo loại đường, không có dữ liệu kẹt xe.
- Cấm rẽ theo giờ, cấm theo tải trọng chưa được áp dụng.
- Nhãn chủ quyền dùng chung với `pipeline/boundaries`, vẫn phải duyệt trước khi ra mắt (xem README ở đó).
