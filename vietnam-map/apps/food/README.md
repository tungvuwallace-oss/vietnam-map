# Bản đồ quán ăn Việt Nam

Web app (PWA) cài được lên điện thoại: tìm quán, xem quán trong video, chỉ đường và dẫn đường bằng giọng nói. Dùng được cả khi **không có mạng** sau khi tải gói khu vực. Bản đồ và chỉ đường chỉ là file tĩnh; chỉ phần chia sẻ đánh giá mới cần máy chủ.

```bash
npm install                      # ở thư mục vietnam-map/
npm run dev -w @vnmap/food       # http://localhost:5174 (chưa có chế độ offline)
npm run build -w @vnmap/food     # ra apps/food/dist
npm run preview -w @vnmap/food   # chạy thử bản build, có offline
npm test -w @vnmap/food
```

Đưa `dist/` lên bất kỳ nơi chứa web tĩnh nào có **HTTPS** và hỗ trợ **Range request**. GPS và chế độ offline chỉ chạy trên HTTPS (hoặc localhost).

Bản thử nằm ở nhánh `gh-pages`, chỉ chứa `dist/` và file `.nojekyll` (GitHub Pages: Settings → Pages → `gh-pages`, thư mục gốc). `index.html` có thẻ `noindex` cho đến khi lớp ranh giới được duyệt.

iPhone, iPad: mở bằng Safari → Chia sẻ → Thêm vào MH chính. Chưa có bản App Store.

## Dữ liệu

| File | Nội dung |
| --- | --- |
| `public/packs/<id>.pmtiles` | Bản đồ nền |
| `public/packs/<id>.graph.gz` | Mạng đường: một chiều, cấm rẽ, quyền đi của từng loại xe |
| `public/packs/<id>.food.json.gz` | Quán ăn |
| `public/packs/vn.*` | Quốc lộ, tỉnh lộ cả nước, dùng để nối giữa các thành phố |
| `public/picks.json` | Quán trong video YouTube |

Nguồn: [Overture Maps](https://overturemaps.org) bản 2026-12-16 (đường, sông hồ từ © OpenStreetMap, ODbL; địa điểm theo giấy phép ghi ở từng bản ghi nguồn). Nguồn này **không có điểm đánh giá**, điểm trong app chỉ đến từ người dùng app.

Thêm khu vực: thêm một dòng vào `pipeline/areas.json` rồi chạy:

```bash
python3 -m venv .venv && .venv/bin/pip install pyarrow shapely numpy tippecanoe
mkdir -p overture
for t in place segment water land_use division division_area; do .venv/bin/python pipeline/fetch_overture.py $t overture; done   # ~2,3 GB
.venv/bin/python pipeline/build_all.py overture <id>      # bỏ <id> để build lại tất cả
```

Khi đổi bản Overture, sửa số phiên bản trong `fetch_overture.py`, `build_sea.py` và `build_all.py`; người dùng sẽ thấy "có bản mới".

## Món đặc trưng và đánh giá

Món đặc trưng hiện trên bản đồ được đọc từ **tên quán** (`src/lib/dish.ts`, ví dụ "Phở Hoà Pasteur" → Phở). Tên không nói món thì lấy món được nhắc nhiều nhất trong đánh giá; không có nữa thì để trống.

Đánh giá chia theo khách du lịch, người địa phương, reviewer. Viết được khi không có mạng, tự gửi khi có mạng. Muốn mọi người thấy đánh giá của nhau thì chạy máy chủ `services/food-reviews` rồi build với địa chỉ của nó:

```bash
VITE_REVIEWS_URL=https://dia-chi-may-chu npm run build -w @vnmap/food
```

Không đặt biến này thì đánh giá chỉ nằm trên máy người viết. App không kèm đánh giá mẫu nào.

## Thêm quán trong video cho mọi người

`public/picks.json` có `items` (quán đã có vị trí) và `unplaced` (tên quán trong video, chưa có vị trí). Một mục trong `items`:

```json
{ "id": "mã địa điểm Overture", "name": "…", "address": "…", "lat": 0, "lng": 0, "checked": false, "videos": [{ "videoId": "11 ký tự", "videoTitle": "…", "startS": 0, "published": "…" }] }
```

`checked: false` nghĩa là vị trí ghép theo tên, chưa đối chiếu với video; app sẽ ghi rõ điều đó. Xem lại video rồi đổi thành `true`.

`audit` là kết quả soát địa chỉ với nguồn khác (không phải với video): `status: "ok"` kèm `sources` (trang ghi cùng địa chỉ), hoặc `"unsure"` kèm `note` nêu chỗ chưa rõ. `movedM` là số mét đã dời ghim; khi đó `lat`, `lng` lấy từ bản ghi Overture `coordFrom` (cùng quán, hoặc cùng số nhà), còn `id` giữ nguyên để đánh giá và quán đã lưu không bị mất.

`pipeline/youtube_candidates.py` đọc danh sách video mới của kênh (tối đa 60 video qua RSS) và gợi ý quán khớp tên để người duyệt chọn. Không tự đưa kết quả vào app.

Tên, địa chỉ và toạ độ phải lấy từ video hoặc phần mô tả và đã đối chiếu. Không điền phỏng đoán. Ảnh là ảnh bìa video, hiển thị từ YouTube kèm link về video gốc.

Quán người dùng tự thêm trong app chỉ nằm trên máy của họ.

## Giới hạn

- Ngoài các khu vực trong `areas.json` chỉ có đường lớn.
- Thời gian đi là ước tính theo loại đường, không có dữ liệu kẹt xe.
- Cấm rẽ theo giờ, cấm theo tải trọng chưa được áp dụng.
- Nhãn chủ quyền dùng chung với `pipeline/boundaries`, vẫn phải duyệt trước khi ra mắt (xem README ở đó).
