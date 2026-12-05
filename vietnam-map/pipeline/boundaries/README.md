# Lớp ranh giới và chủ quyền — BẮT BUỘC trước khi ra mắt

Luật Đo đạc và bản đồ số 27/2018/QH14 yêu cầu biên giới quốc gia và chủ quyền lãnh thổ phải được thể hiện chính xác trên sản phẩm bản đồ. Dữ liệu OpenStreetMap gốc **không** tự đảm bảo điều này, nên Vietnam Map tách riêng một lớp ranh giới do mình kiểm soát.

## Cách web app xử lý (đã code sẵn)

1. Style bản đồ **ẩn** mọi đường ranh giới OSM được đánh dấu tranh chấp (`disputed = 1`) và ranh giới trên biển (`maritime = 1`) của lớp `boundary`.
2. Style **ẩn** nhãn tên biển/đảo từ OSM ở khu vực Biển Đông, thay bằng nhãn trong `sovereignty-labels.geojson`.
3. File `sovereignty-labels.geojson` vẽ nhãn "Quần đảo Hoàng Sa (Việt Nam)", "Quần đảo Trường Sa (Việt Nam)", "Biển Đông".

## Việc còn phải làm (Cổng 3 trong lộ trình)

- [ ] Lấy bản đồ chuẩn biên giới quốc gia từ cơ quan có thẩm quyền, chuyển thành GeoJSON `national-boundary.geojson` và thay lớp biên giới OSM trên đất liền.
- [ ] Đối chiếu toạ độ nhãn trong `sovereignty-labels.geojson` (hiện là **gần đúng**).
- [ ] Luật sư rà soát ảnh chụp bản đồ ở các mức zoom 4–14 cho khu vực biên giới phía Bắc, Tây Nam và Biển Đông.
- [ ] Hỏi luật sư về giấy phép hoạt động đo đạc và bản đồ có cần cho mô hình này không.
