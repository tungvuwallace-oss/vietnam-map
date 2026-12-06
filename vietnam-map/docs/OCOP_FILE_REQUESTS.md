# Xin và nạp tệp quyết định công nhận OCOP do cơ quan gửi

Dùng khi văn bản không đăng công khai, hoặc cổng chặn truy cập tự động (xem bảng rào cản trong
`DATA_SYNC_AND_EDITIONS.md`, dòng 12, 18–22). Quyết định công nhận là **văn bản hành chính** (Luật SHTT, Điều 15),
nên không cần xin phép về nội dung. Ta chỉ xin **bản tệp**.

## 1. Nơi gửi đề nghị (ưu tiên theo giá trị dữ liệu)

| Cơ quan | Xin gì | Ghi chú |
|---|---|---|
| Văn phòng Điều phối NTM Trung ương (Bộ NN&MT) | Phụ lục QĐ OCOP 5 sao: 2361/QĐ-BNNMT, 1440/QĐ-BNNMT, 4362/QĐ-BNNMT; nếu được thì bản xuất toàn bộ dữ liệu từ hệ thống ocop.mard.gov.vn | Một đầu mối cho cả nước |
| Sở NN&MT Quảng Ngãi | "Danh sách 535 sản phẩm OCOP còn thời hạn" (XLSX trên cổng dữ liệu mở) | Cổng ngắt kết nối từ nước ngoài |
| Sở NN&MT Lào Cai | QĐ 2537/QĐ-UBND (58 sản phẩm, đợt 1/2026) | Như trên |
| Sở NN&MT Bắc Ninh | QĐ 1879/QĐ-UBND (114 sản phẩm, 2025) | Chưa thấy tệp công khai |
| Sở NN&MT Hải Phòng / Ban biên tập cổng | QĐ công nhận 58 sản phẩm OCOP 2025 | WAF chặn tệp trên cdn.haiphong.gov.vn |
| Sở NN&MT Lai Châu | Danh sách OCOP đến 31/12/2025 | Liên kết PDF trên cổng bị hỏng |
| Ban biên tập cổng TP.HCM | Phụ lục OCOP 4 sao 2023 | Trang có thử thách chống bot |

## 2. Mẫu công văn / email

> **Kính gửi:** [Cơ quan]
>
> **V/v:** Đề nghị cung cấp bản điện tử quyết định công nhận sản phẩm OCOP
>
> [Tên đơn vị] đang xây dựng bản đồ kinh tế Việt Nam (Vietnam Map). Bản đồ giới thiệu sản phẩm OCOP, khu công nghiệp
> và cụm công nghiệp của các địa phương tới nhà đầu tư trong và ngoài nước, với 4 phiên bản ngôn ngữ: Việt/Anh, Trung,
> Nhật, Hàn. Mỗi sản phẩm hiển thị số quyết định, ngày công nhận, hạng sao và thời hạn hiệu lực, kèm ghi nguồn
> "[Cơ quan ban hành]".
>
> Kính đề nghị Quý cơ quan cung cấp bản điện tử, ưu tiên PDF có lớp chữ hoặc Excel, của:
> - [Số/ký hiệu, ngày ban hành, trích yếu quyết định và phụ lục danh sách sản phẩm]
>
> Chúng tôi chỉ sử dụng thông tin công khai trong văn bản: tên sản phẩm, tên chủ thể, địa chỉ cấp xã, hạng sao, số
> quyết định. Chúng tôi **không** đăng tên người đại diện, số điện thoại hay dữ liệu cá nhân. Doanh nghiệp có thể tự
> nhận và bổ sung hồ sơ của mình qua cổng doanh nghiệp sau khi được xác minh.
>
> Trân trọng cảm ơn.
> [Người liên hệ, đơn vị, email]

## 3. Nạp tệp đã nhận

1. Đặt tệp vào `data/decisions/<tỉnh>/<tên-tệp>.pdf`. Thư mục `data/` bị gitignore, nên tệp không vào repo. Có thể
   đổi thư mục bằng biến môi trường `DECISIONS_DIR`.
2. Tính mã băm: `sha256sum data/decisions/<tỉnh>/<tên-tệp>.pdf`
3. Thêm mục vào `OCOP_DECISION_SETS` (`services/api/src/sync/adapters/ocop-provinces.ts`). Nếu tỉnh chưa có bộ nào
   thì thêm bộ mới, kèm nguồn `SRC-OCOP-QD-<TỈNH>` trong `sources.ts`.
   ```ts
   {
     decision_no: '2537/QĐ-UBND', decision_date: 'YYYY-MM-DD', valid_until: 'YYYY-MM-DD', // theo điều khoản thời hạn của QĐ
     expected_products: 58,                    // đọc từ Điều 1
     issuer: 'UBND tỉnh Lào Cai',
     title: 'QĐ 2537/QĐ-UBND …',
     page_url: 'https://…',                    // trang tin công bố QĐ, hoặc trang của cơ quan gửi
     local_file: 'laocai/qd-2537.pdf',
     sha256: '<64 ký tự hex>',
     received_from: 'Sở NN&MT Lào Cai gửi qua email ngày …, công văn số …',
   }
   ```
4. Chạy thử: `npm run -s econ -- sync ocop-qd-<tỉnh> --dry-run` (trong `services/api`), rồi chạy thật.

Adapter từ chối chạy (không xuất bản gì) khi:
- mục registry thiếu `sha256` hoặc `received_from`;
- mã băm của tệp khác registry;
- số sản phẩm lệch so với văn bản;
- PDF là bản scan, vì không OCR.

Với bản scan, đề nghị cơ quan gửi bản Excel, PDF có lớp chữ hoặc bản ký số.
