# Cổng doanh nghiệp — chủ thể OCOP tự cập nhật hồ sơ

Giao diện web: `#/biz`. Quản trị: `#/admin/biz`. API: `/api/biz/*` (doanh nghiệp) và `/admin/biz/*` (dùng ADMIN_TOKEN).

## Nguyên tắc

| Loại thông tin | Ai được sửa | Hiển thị |
|---|---|---|
| **Chính thức**: tên, loại hình, sản phẩm, số sao, số quyết định, thời hạn, toạ độ đo đạc | Chỉ đến từ nguồn có ghi nguồn (adapter/CSV đã duyệt). Doanh nghiệp **không** sửa được; nếu sai thì dùng nút "Báo sai thông tin". | Như trước, kèm nguồn. |
| **Tự khai**: giới thiệu và nhu cầu hợp tác bằng 5 ngôn ngữ, lĩnh vực đang tìm (đầu tư, phân phối, xuất khẩu…), năm thành lập, lao động, năng lực, thị trường xuất khẩu, chứng nhận, liên hệ công khai, mô tả/quy cách/MOQ sản phẩm | Tài khoản đã được duyệt quyền quản lý chủ thể. | Lên ngay, **luôn gắn nhãn "Doanh nghiệp tự cung cấp"** và ghi chú "chưa được cơ quan nhà nước kiểm chứng". Văn bản không tự động dịch; nếu không có bản theo ngôn ngữ người xem thì hiện bản khác, có ghi rõ ngôn ngữ. |
| **Vị trí tự khai** | Doanh nghiệp nhập; quản trị viên duyệt | Chỉ lên bản đồ sau khi **được duyệt** (`location_source = self_declared`). Đổi vị trí thì phải chờ duyệt lại. Toạ độ chính thức đủ chính xác luôn được ưu tiên. |

## Luồng

1. **Đăng ký** gồm email, mật khẩu (≥10 ký tự, có chữ và số) và đồng ý điều khoản `BIZ_TERMS_VERSION`. Hệ thống gửi email xác minh, có hiệu lực 48 giờ.
   - Nếu email đã có tài khoản, phản hồi API vẫn giống hệt để không lộ tài khoản tồn tại; hệ thống chỉ gửi thư báo cho chủ email.
2. **Đăng nhập** chỉ được sau khi đã xác minh email. Phiên có hiệu lực 30 ngày.
3. **Xin quyền quản lý** một chủ thể: phải kèm thông tin đối chiếu (mã số thuế, số ĐKKD hoặc số QĐ OCOP). Số điện thoại xác minh là riêng tư, chỉ quản trị viên thấy.
4. **Quản trị viên xác minh độc lập**, ví dụ gọi số công khai của chủ thể hoặc cơ quan OCOP địa phương, đối chiếu với nguồn. Sau đó duyệt, từ chối hoặc thu hồi; người yêu cầu được báo qua email.
5. **Doanh nghiệp sửa phần tự khai.** Mọi lần sửa đều được lưu vào `econ.profile_revisions`. Quản trị viên có thể ẩn hồ sơ hoặc mô tả sản phẩm (kèm lý do mà doanh nghiệp thấy được) và khoá tài khoản.
6. **Xoá tài khoản** (quyền xoá dữ liệu cá nhân): xoá tài khoản, phiên và yêu cầu. Hồ sơ tự khai thuộc về chủ thể nên được giữ, không còn gắn với tài khoản.

Nhà đầu tư thấy phần tự khai ở thẻ chủ thể trên bản đồ, ở bảng sản phẩm của hồ sơ tỉnh (`#/invest/<tỉnh>`), và có thể tìm theo mô tả tự khai bằng mọi ngôn ngữ (vd "arrowroot", "春雨").

## Bảo mật

- Mật khẩu băm bằng scrypt (N=16384, r=8, p=1, salt 16 byte).
- Token phiên, token xác minh và token đặt lại chỉ lưu SHA-256. Token một lần được đánh dấu đã dùng một cách nguyên tử.
- Đặt lại mật khẩu sẽ huỷ mọi phiên. Khoá tài khoản cũng huỷ mọi phiên.
- Giới hạn tần suất trong bộ nhớ, không lưu IP:
  - đăng ký và quên mật khẩu: 10 lần/giờ/IP;
  - đăng nhập: 20 lần/15 phút/IP và 10 lần/15 phút/email;
  - yêu cầu quản lý: 20/ngày/tài khoản.
- Khi email không tồn tại, hệ thống vẫn chạy một lần băm giả để thời gian phản hồi giống khi sai mật khẩu.
- Liên kết website tự khai có `rel="nofollow ugc"`.

## Cấu hình (`.env`)

| Biến | Ý nghĩa |
|---|---|
| `PUBLIC_WEB_URL` | Địa chỉ web công khai, dùng cho liên kết trong email. |
| `SMTP_URL`, `MAIL_FROM` | Gửi email thật (nodemailer). Nếu để trống, email chỉ được ghi log và **không được gửi**. |
| `BIZ_DEV_ECHO_TOKENS=1` | Chỉ dùng khi dev chưa có SMTP: API trả `dev_token` để thử luồng. **Luôn bị bỏ qua khi `NODE_ENV=production`.** |

**Trước khi chạy thật cần:**
1. Cấu hình SMTP.
2. Đặt `NODE_ENV=production`.
3. Rà soát nội dung điều khoản (`biz.terms` trong `apps/web/src/biz-i18n.ts`) với tư vấn pháp lý theo NĐ 13/2023/NĐ-CP về bảo vệ dữ liệu cá nhân.
4. Khi điều khoản thay đổi thì tăng `BIZ_TERMS_VERSION`.
