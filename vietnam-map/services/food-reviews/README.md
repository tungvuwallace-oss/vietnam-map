# Máy chủ đánh giá quán ăn

Node 22.13+, dữ liệu trong một file SQLite.

```bash
npm start -w @vnmap/food-reviews
npm test -w @vnmap/food-reviews
```

| Biến | Ý nghĩa |
| --- | --- |
| `PORT` | mặc định 3002 |
| `DB_PATH` | file SQLite; phải nằm trên ổ đĩa không bị xoá khi khởi động lại |
| `WEB_ORIGIN` | địa chỉ của app được phép gọi |
| `ADMIN_TOKEN` | từ 12 ký tự; cần để đăng với vai reviewer và xoá đánh giá |
| `TRUST_PROXY` | bật khi đứng sau proxy, để giới hạn lượt gửi đúng theo từng người |

Mỗi IP gửi tối đa 10 lượt/giờ, không lưu IP. Đánh giá bị báo cáo 5 lần sẽ tự ẩn.

Vai "người địa phương" và "khách du lịch" do người viết tự chọn, máy chủ không xác minh được.
