# 4 phiên bản nhà đầu tư · Đồng bộ dữ liệu quốc gia · Rào cản giấy phép

_Kiểm tra thực tế ngày 05/12/2026 từ môi trường chạy thử (qua proxy có danh sách host cho phép)._

## 1. Bốn phiên bản thị trường

| Phiên bản | Ngôn ngữ giao diện | Mặc định | Gợi ý quốc gia trong form | Trang chính thức dẫn tới |
|---|---|---|---|---|
| `vn-us` | English, Tiếng Việt | en | US | investvietnam.gov.vn — bản en + vi |
| `cn` | 中文（简体）, English, Tiếng Việt | zh | CN | bản en (investvietnam chưa có dữ liệu zh) |
| `jp` | 日本語, English, Tiếng Việt | ja | JP | bản en (`/ja/` trả 404) |
| `kr` | 한국어, English, Tiếng Việt | ko | KR | bản en (`/ko/` trả 404) |

- Cấu hình chung: `packages/core/src/editions.ts`. Chữ giao diện: `apps/web/src/i18n.ts`. **Bản dịch zh/ja/ko cần người bản ngữ rà soát trước khi phát hành.**
- Chọn phiên bản: build riêng mỗi tên miền với `VITE_EDITION` (`make build-editions` → `dist-vn-us`, `dist-cn`, `dist-jp`, `dist-kr`). Cũng có thể dùng `?edition=kr&lang=ko`.
- **Tên địa danh, tên khu không tự dịch.** Tên đa ngữ chỉ lấy từ `econ.i18n_names`, và chỉ hiển thị khi nguồn có `redistribution_allowed = true`. Không có thì dùng tiếng Anh, rồi tên gốc tiếng Việt.
- Trang nhà đầu tư (`#/invest`):
  - hiển thị 34 tỉnh với chỉ tiêu OCOP mới nhất, kèm nguồn và ngày số liệu;
  - hồ sơ từng tỉnh (`#/invest/<province_id>`) có toàn bộ chỉ tiêu và danh sách KCN/CCN đã công khai;
  - nút **Gửi yêu cầu kết nối** gửi tới tỉnh hoặc tới từng khu.
- Form kết nối:
  - phải đồng ý nội dung có phiên bản (`INQUIRY_CONSENT_VERSION`);
  - không lưu IP hay số điện thoại; giới hạn tần suất chỉ giữ trong bộ nhớ;
  - có bẫy bot;
  - dữ liệu tự xoá sau 12 tháng (adapter `maintenance`);
  - quản trị chuyển tiếp, đóng hoặc xoá theo yêu cầu tại `#/admin/invest`.

## 2. Cơ chế cập nhật tự động

```
worker (mỗi SYNC_TICK_MINUTES, khoá advisory)  ─┐
GitHub Actions data-sync (02:17 giờ VN hằng ngày) ─┼─► sync all --due ─► adapter ─► PoliteFetcher ─► nguồn
make sync / POST /admin/sync/:adapter (thủ công) ─┘            │
                                                               ├─► econ.sync_runs (mỗi lần chạy) / econ.sync_state (trạng thái)
                                                               ├─► data/raw/sync/<adapter>/<ngày>/<sha8>-… (bản gốc bất biến)
                                                               └─► staging → publish (chỉ khi nguồn cho phép) / aggregate_stats / i18n_names
```

**Bộ tải (`services/api/src/sync/fetcher.ts`):**
- kiểm tra robots.txt trước mọi URL; nếu robots.txt lỗi 5xx hoặc mạng hỏng thì coi như **cấm**;
- giãn cách ≥ 3 giây mỗi host (hoặc theo Crawl-delay);
- User-Agent tự nhận diện;
- gửi ETag / If-Modified-Since;
- thử lại 429/5xx có lùi thời gian;
- **không thử lại 401/403/451** mà ghi `blocked`.

**Mỗi adapter:**
- băm nội dung đã chuẩn hoá; trùng lần trước thì ghi `unchanged`, không ghi DB;
- `--force` bỏ qua phép so này.

**Lịch chạy:**
- `--due` chỉ chạy adapter đã quá chu kỳ;
- sau lỗi liên tiếp, lần chạy kế tiếp lùi dần 1 → 2 → 4 … tối đa 24 giờ.

| Adapter | Nguồn | Chu kỳ | Ghi vào | Tự công khai? |
|---|---|---|---|---|
| `mtqg-ocop` | mtqg.gov.vn, chỉ tiêu OCOP-01…10 | 24 h | `econ.aggregate_stats` (toàn quốc + 34 tỉnh) | Có (số liệu tổng hợp, ghi nguồn; không bao giờ thành điểm) |
| `investvietnam-zones` | investvietnam.gov.vn, bản đồ KCN (vi + en) | 7 ngày | staging `industrial_parks` / `industrial_clusters`, `i18n_names` (en) | **Không**, đến khi có văn bản cho phép |
| `wikidata-labels` | Wikidata (CC0), trang HTML của từng mục `/wiki/Q…?uselang=…` | 7 ngày | `i18n_names` vi/en/zh/ja/ko cho 34 tỉnh/thành (mã Q lấy từ P150 của Q881) và KCN đã gắn mã Wikidata | Có |
| `worldbank-vn` | World Bank WDI API (CC BY 4.0) | 7 ngày | `aggregate_stats` (quốc gia, mã `WB:*`): GDP, tăng trưởng GDP, GDP/người, FDI ròng vào, xuất khẩu, lạm phát, dân số, lực lượng lao động — 6 năm gần nhất; hiển thị ở trang nhà đầu tư, 5 ngôn ngữ | Có |
| `nso-provinces` | Cục Thống kê — PX-Web (pxweb.nso.gov.vn), biểu mẫu xuất JSON-stat công khai | 7 ngày | `legacy_area_stats`: 11 chỉ tiêu × 63 tỉnh cũ (diện tích, dân số, mật độ, lực lượng lao động, tỷ lệ qua đào tạo, năng suất lao động, thất nghiệp, DN mới, DN đang hoạt động, thu nhập bình quân trong DN, chỉ số SXCN), gắn tỉnh mới theo `merger_note`, không cộng dồn | Có |
| `ocop-thanhhoa` | Cổng dữ liệu mở Thanh Hoá (CKAN, file XLSX) | 7 ngày | `ocop_entities`, `ocop_products` (có ngành) | Có — theo quyết định dùng diện dữ liệu mở (mục 4, dòng 10) |
| `ocop-sonla` | Cổng dữ liệu mở Sơn La (bảng HTML công khai) | 7 ngày | `ocop_entities`, `ocop_products` | Có — như trên (mục 4, dòng 11) |
| `ocop-qd-phutho` (khung `ocop-qd-*`) | Quyết định công nhận OCOP của UBND tỉnh — phụ lục PDF trên cổng thông tin điện tử tỉnh | 30 ngày | `ocop_entities`, `ocop_products` | **Không cần** — văn bản hành chính (Luật SHTT Điều 15) |
| `osm-industrial` | OpenStreetMap / Overpass (ODbL) | 7 ngày | `osm_industrial_candidates` (chỉ là ứng viên) | Không; người duyệt gắn vào khu |
| `maintenance` | — | 24 h | Chứng nhận OCOP hết hạn → hàng đợi duyệt; xoá yêu cầu nhà đầu tư quá hạn | — |

**Vận hành:**
- `make sync`, `make sync-due`, `make sync-status`;
- `docker compose --profile sync up -d sync-worker`;
- GitHub Actions `.github/workflows/data-sync.yml` (cần secret `DATABASE_URL`; không có thì tự bỏ qua).

## 3. Kết quả lần đồng bộ thật (05/12/2026)

- **mtqg-ocop — thành công.**
  - 9 chỉ tiêu (OCOP-01, 02, 03, 04, 06, 07, 08, 09, 10) × 34/34 tỉnh, cộng số toàn quốc: 315 giá trị, số liệu cập nhật đến 17/11/2026.
  - Kiểm tra chéo: OCOP-01 + 02 + 03 = 14 971 + 2 511 + 156 = 17 638 = OCOP-04.
  - Toàn quốc có 9 324 chủ thể (OCOP-06).
  - Trang ghi đây là kết quả của kỳ báo cáo năm 2026. Hạn cập nhật kết quả sơ bộ là trước 31/12/2026, nên số liệu có thể còn thay đổi; worker sẽ tự lấy lại.
- **investvietnam-zones — chỉ staging.**
  - 391 khu bản tiếng Việt (386 loại KCN/KCX/KKT, 5 CCN). Chỉ 120 khu có toạ độ (khác 0).
  - Chỉ 23 khu có đường dẫn mang tên tỉnh khớp danh mục 34 tỉnh hiện hành. Phần lớn dùng tên tỉnh trước sắp xếp 2025 (bac-giang, binh-duong, quang-nam…) và **không tự quy đổi**.
  - Bản tiếng Anh có 336 khu; 154 khu ghép được chắc chắn với bản tiếng Việt.
  - Bản tiếng Hàn có 90 mục, tiếng Nhật 35 (chủ yếu là trang "cơ hội đầu tư", không phải danh mục KCN). Bản tiếng Trung: 0.
  - Toạ độ có chỗ đặt sai tỉnh, ví dụ "KCN Đại Kim" gắn đường dẫn bac-ninh nhưng toạ độ nằm ở phía nam đồng bằng sông Hồng. Toạ độ chỉ được coi là "nguồn công bố, chưa đối chiếu".
- **wikidata-labels — ok (06/12/2026):** P150 của Q881 có 34 mã Q; 34/34 tỉnh khớp; 170 tên (đủ vi/en/zh/ja/ko). Đọc trang HTML của mục, đường robots.txt cho phép, nên không cần ngoại lệ. Một số nhãn tiếng Trung là chữ phồn thể (vd 河靜省, 興安省) vì Wikidata chưa có nhãn zh-cn/zh-hans cho các mục đó; hệ thống giữ nguyên, không tự chuyển đổi.
- **osm-industrial — bị chặn ở tầng mạng** (xem mục 4). Kiểm tra lại 06/12/2026: overpass-api.de và download.geofabrik.de (bản trích OSM thay thế) đều bị ngắt kết nối (connection reset) qua proxy — không thử vượt.
- **worldbank-vn — ok (06/12/2026):** 8 chỉ số × 6 năm = 48 giá trị, năm mới nhất 2025 (FDI ròng vào 21,99 tỷ USD; GDP 514,7 tỷ USD; tăng trưởng 8,0%).
- **nso-provinces — ok (06/12/2026):** 9/9 bảng, 9.799 giá trị, đủ 63 tỉnh cũ; năm mới nhất 2025 (sơ bộ/ước tính) hoặc 2024. Cục Thống kê vẫn công bố theo **63 tỉnh cũ**. Hệ thống lưu đúng tên tỉnh cũ và hiển thị từng thành phần trên trang tỉnh mới; không cộng dồn, không quy đổi. Bỏ "Hà Tây" (giải thể 2008) và "Không xác định", không gắn tỉnh mới.
  - Kết nối tới nso.gov.vn và pxweb.nso.gov.vn **chập chờn** (khoảng một nửa số kết nối bị ngắt). Bộ lấy dữ liệu tự thử lại, kể cả với robots.txt; một bảng lỗi không chặn bảng khác.
  - API `/api/v1` của PX-Web trả 404 dưới mức gốc. Cơ sở dữ liệu **"Đầu tư"** (FDI theo tỉnh) trả trang lỗi máy chủ ("An error has occurred"), nên chưa lấy được.
  - Định dạng PC-Axis xuất ra mất dấu tiếng Việt (ký tự "?"), nên dùng JSON-stat; đơn vị lấy từ mục "Đơn vị tính" của trang bảng.
- **ocop-thanhhoa — thành công.**
  - 441 sản phẩm còn thời hạn (file cập nhật 31/07/2026), 347 chủ thể. Khớp chỉ tiêu chính thức OCOP-04 của mtqg (446).
  - Ngành: thực phẩm 360, đồ uống 37, lưu niệm – thủ công 30, thảo dược 13; 1 "sinh vật cảnh" để chưa phân loại.
  - Ngày hết hạn = 36 tháng từ ngày quyết định, chỉ điền khi khớp "Năm hết hạn" của nguồn. Đến 05/12/2026 có 128 sản phẩm đã qua hạn, hiển thị là hết hạn.
- **ocop-sonla — thành công.**
  - 209 dòng (trang cập nhật 11/10/2026) → 186 sản phẩm, 123 chủ thể. 23 dòng lặp y hệt được gộp.
  - Mã `14-123-72-2025` được nguồn dùng cho hai sản phẩm khác nhau: giữ cả hai và ghi chú để người duyệt xét.
  - Nguồn không có nhóm sản phẩm, nên ngành là "chưa phân loại".
- **ocop-qd-phutho — thành công.**
  - QĐ 2774/QĐ-UBND ngày 20/8/2026 (đợt 1/2026): 15 sản phẩm, 6 chủ thể. Khớp từng mục của phụ lục (9 lần đầu + 1 nâng hạng + 5 công nhận lại) và tổng số ở Điều 1.
  - Hạn = 20/8/2029 theo đúng điều khoản "36 tháng kể từ ngày quyết định có hiệu lực" của văn bản.
  - Phụ lục không có nhóm sản phẩm, nên ngành là "chưa phân loại" (không đoán theo tên).
- **Chung cho các nguồn OCOP cấp tỉnh:**
  - không có toạ độ, nên không đặt điểm trên bản đồ;
  - không lưu tên người đại diện, số điện thoại;
  - mọi bản ghi để "chưa xác minh"; tên gần giống cùng tỉnh vào hàng đợi duyệt, không tự gộp.

## 4. Rào cản giấy phép / truy cập — CẦN ANH/CHỊ QUYẾT ĐỊNH

| # | Nguồn | Rào cản | Hệ thống đang xử lý | Việc cần làm để mở |
|---|---|---|---|---|
| 1 | **investvietnam.gov.vn** (Cục Đầu tư nước ngoài / INVESTPROCEN) | Chân trang ghi "© 2017 Bản quyền INVESTPROCEN". Trang "Điều khoản sử dụng" **không có nội dung điều khoản**. Không có giấy phép mở. | Thu thập để đối chiếu nội bộ: `redistribution_allowed = false`, dữ liệu chỉ nằm ở staging, tên tiếng Anh bị ẩn khỏi API công khai. | Gửi văn bản xin phép Cục ĐTNN cho phép tái sử dụng danh mục KCN và toạ độ (ghi nguồn). Khi có văn bản: `UPDATE econ.sources SET redistribution_allowed = true, license_status = 'facts_attribution', permission_note = '<số văn bản>' WHERE source_id = 'SRC-INVESTVN'`, rồi `make sync ARGS="investvietnam-zones --force"`. |
| 2 | **query.wikidata.org** (Wikidata, CC0) | robots.txt cấm `/sparql`, `/w/api.php`, `Special:EntityData`. | **Đã giải quyết (06/12/2026):** adapter đọc trang HTML của từng mục (`/wiki/Q…?uselang=…`), là đường robots.txt cho phép; mỗi trang cách nhau ≥ 3 giây. | Không cần xin phép. Chỉ gắn được KCN khi người duyệt đã nhập mã Wikidata vào `econ.external_ids`, vì không có SPARQL để tìm. |
| 3 | **overpass-api.de** (OSM, ODbL) | Kết nối bị ngắt (ECONNRESET) ngay ở robots.txt. Lỗi ở tầng mạng/proxy của môi trường chạy thử, không phải do OSM từ chối. | `blocked`; worker tự thử lại có giãn cách. | Chạy worker ở máy chủ có mạng thông. ODbL bắt buộc ghi "© OpenStreetMap contributors" và chia sẻ cùng giấy phép nếu công khai CSDL phái sinh. |
| 4 | **mtqg.gov.vn** | Không có điều khoản sử dụng riêng. Đang lấy **số liệu tổng hợp (sự kiện)** và ghi nguồn. | `license_status = facts_attribution`, tự công khai. Đây là giả định hợp lý cho số liệu thống kê nhà nước, **chưa phải văn bản cho phép**. | Nên xin xác nhận bằng văn bản của Văn phòng Điều phối NTM TW nếu dùng cho mục đích thương mại. |
| 5 | **ocop.gov.vn** | Chứng chỉ TLS không khớp tên miền (kiểm tra lại 06/12/2026: vẫn lỗi). | Không thu thập (không tắt kiểm tra TLS). | Chờ cơ quan chủ quản sửa chứng chỉ. |
| 6 | **nongthonmoi.gov.vn, mpi.gov.vn, download.geofabrik.de** | Kết nối bị reset. | Không thu thập được. | Thử lại từ máy chủ trong nước hoặc mạng khác. |
| 7 | **fia.mpi.gov.vn, www.gso.gov.vn** | HTTP 502. | Không thu thập được. | Thử lại sau; GSO/NSO có thể cung cấp dữ liệu theo yêu cầu chính thức. |
| 8 | **vbpl.vn** | HTTP 403 (từ chối truy cập tự động). | Không thử lại, không vượt chặn. | Dùng congbao.chinhphu.vn / vanban.chinhphu.vn, hoặc xin quyền truy cập. |
| 9 | **moit.gov.vn** | robots.txt cấm `/data/`, `/pages/`, `/content/download/`. | Không thu thập các đường dẫn này. | Danh mục CCN theo tỉnh cần xin Bộ Công Thương hoặc Sở Công Thương từng tỉnh, hoặc lấy từ quyết định công bố trên công báo. |
| 10 | **opendata.thanhhoa.gov.vn** (Cổng dữ liệu mở Thanh Hoá — Sở NN&MT, CKAN) | Bộ dữ liệu **không ghi giấy phép**; `robots.txt` trả 403 (theo RFC 9309 nghĩa là không giới hạn). | **Đã mở (05/12/2026):** chủ dự án quyết định dùng theo diện dữ liệu mở (NĐ 47/2020/NĐ-CP), có ghi nguồn. Adapter `ocop-thanhhoa`, `license_status = facts_attribution`. | Nên xin Sở NN&MT Thanh Hoá xác nhận bằng văn bản. Muốn dừng công khai: `UPDATE econ.sources SET redistribution_allowed = false WHERE source_id = 'SRC-OCOP-THANHHOA'`. |
| 11 | **data.sonla.gov.vn** (Cổng dữ liệu mở Sơn La) | Trang **không ghi giấy phép**. API JSON `/api/json-dataset/1221` trả **401 (cần xác thực)**. | **Đã mở (05/12/2026)** theo cùng quyết định. Adapter `ocop-sonla` chỉ đọc bảng HTML công khai (robots.txt cho phép), **không dùng API** và không vượt captcha. | Như dòng 10 (`SRC-OCOP-SONLA`). Muốn lấy thêm trường như nhóm sản phẩm hay số quyết định thì xin quyền API từ đơn vị quản lý cổng. |
| 12 | **opendata.quangngai.gov.vn** (Cổng dữ liệu mở Quảng Ngãi) | Kết nối bị **ngắt (connection reset)** từ môi trường thu thập ngày 05/12/2026; chưa đọc được robots.txt hay điều khoản. | Chưa nạp. Không thử vượt. Thử lại lần hai (cùng ngày) vẫn bị ngắt — nhiều khả năng cổng chặn truy cập từ nước ngoài. | Cổng có bộ **"Danh sách 535 sản phẩm OCOP còn thời hạn đến 6/2026" (XLSX)** — giá trị cao. Cần chạy worker từ máy chủ đặt tại Việt Nam, hoặc xin Sở NN&MT Quảng Ngãi gửi file. |
| 13 | **opendata.dienbien.gov.vn** (Cổng dữ liệu mở Điện Biên) | **Lỗi chứng chỉ TLS** ("unable to get local issuer certificate" — máy chủ không gửi đủ chuỗi chứng chỉ). | Chưa nạp. **Không tắt kiểm tra TLS.** | Đề nghị đơn vị quản trị cổng cấu hình đủ chuỗi chứng chỉ trung gian. |
| 14 | **open.data.gov.vn**, **data.gov.vn** (Cổng dữ liệu quốc gia) | Trả **502** qua proxy ngày 05/12/2026 (máy chủ không phản hồi). | Chưa nạp; adapter chưa viết. | Thử lại sau; nếu cổng có bộ dữ liệu OCOP theo tỉnh thì đây là nguồn tốt nhất cho cả 34 tỉnh. |
| 15 | **ocop.mard.gov.vn** (Hệ thống OCOP của Bộ NN&MT) | **Connection reset**. | Chưa nạp. | Xin Văn phòng Điều phối NTM Trung ương quyền truy cập/xuất dữ liệu chính thức. |
| 16 | **data.haiphong.gov.vn** (Cổng dữ liệu mở Hải Phòng) | **403** cho cả `robots.txt` và CKAN API — máy chủ chủ động từ chối. | Chưa nạp. Theo quy tắc dự án **không thử lại** yêu cầu bị 403. | Xin phép đơn vị quản lý cổng (hoặc đề nghị đưa vào danh sách cho phép). |
| 17 | **hochiminhcity.gov.vn** (Cổng TTĐT TP.HCM — phụ lục OCOP 4 sao 2023) | Máy chủ trả **trang thử thách JavaScript chống bot** thay cho nội dung, cả với robots.txt. | Chưa nạp. Đây là cơ chế kiểm soát truy cập → **không vượt**. | Văn bản hành chính không cần xin phép về nội dung, nhưng cần đơn vị quản trị cổng cho phép truy cập tự động (hoặc gửi file). |
| 18 | **laichau.gov.vn** (Danh sách OCOP Lai Châu đến 31/12/2025: 191 còn hạn, 104 hết hạn) | Bài đăng của Sở NN&MT có liên kết PDF nhưng **liên kết hỏng** — máy chủ trả trang 404 (cả ảnh cùng thư mục). | Chưa nạp. | Báo Sở NN&MT / Ban biên tập cổng sửa liên kết; khi có file thì thêm vào khung `ocop-qd-*`. |
| 19 | **laocai.gov.vn** (QĐ 2537/QĐ-UBND, 58 sản phẩm đợt 1/2026) | **Connection reset** — nhiều khả năng chặn truy cập từ nước ngoài như Quảng Ngãi. | Chưa nạp. | Chạy worker từ máy chủ tại Việt Nam. |
| 20 | **mae.gov.vn** (Bộ NN&MT — QĐ công nhận OCOP 5 sao cấp quốc gia: 2361/QĐ-BNNMT 26/6/2025 — 47 sp; 1440/QĐ-BNNMT 21/4/2026 — 40 sp; 4362/QĐ-BNNMT 23/11/2026 — 32 sp) | Thư viện "Văn bản chỉ đạo điều hành" **không đăng** các quyết định này (danh sách nhảy từ 4305 sang 4369); bài tin về QĐ 2361 **không có tệp đính kèm**. `robots.txt` trả trang lỗi 404 (theo quy tắc: coi như cho phép). | Chưa nạp — không có văn bản gốc để đối chiếu; **không dựng danh sách từ báo chí**. | Xin Văn phòng Điều phối NTM Trung ương đăng phụ lục (hoặc gửi file); khi có PDF có lớp chữ thì thêm vào `OCOP_DECISION_SETS`. |
| 21 | **bacninh.gov.vn** (QĐ 1879/QĐ-UBND, 114 sp OCOP 2025: 6 sản phẩm 4 sao, 108 sản phẩm 3 sao — theo báo chí) | Chưa tìm thấy tệp quyết định công khai; chỉ có tin tức. | Chưa nạp. | Khi cổng đăng phụ lục (PDF có lớp chữ) thì thêm vào khung `ocop-qd-*`. |
| 22 | **cdn.haiphong.gov.vn** (QĐ công nhận 58 sản phẩm OCOP 2025 của 20 chủ thể, Hải Phòng — tệp `qd-cong-nhan-san-pham-ocop-2025-1-..signed….pdf`) | **Tường lửa ứng dụng web (WAF) của máy chủ trả 403** ("blocked by a Web Application Firewall", Event Type *signature*) cho cả robots.txt và tệp PDF, ngày 06/12/2026. Tên tệp có chuỗi `..` nên có thể đã khớp mẫu chặn path traversal. | Chưa nạp. Theo quy tắc dự án **không thử lại, không đổi URL để lách WAF**. | Đề nghị Ban biên tập cổng Hải Phòng đổi tên tệp hoặc gửi bản PDF; khi có thì thêm vào `OCOP_DECISION_SETS`. |

**Nguyên tắc giữ nguyên:**
- không bịa tên, toạ độ hay trạng thái;
- KCN từ investvietnam luôn để `legal_status = unknown`, `verification_status = unverified`;
- số liệu tổng hợp không thành điểm trên bản đồ;
- không tự quy đổi tỉnh cũ → tỉnh mới;
- không vượt robots.txt, 403, TLS hay đăng nhập.

## 4b. Sản phẩm và ngành trong thông tin chủ thể OCOP

Mục đích: nhà đầu tư nước ngoài tìm được nhà sản xuất theo **sản phẩm** và **ngành** bằng ngôn ngữ của mình.

- **Ngành chuẩn hoá** theo 6 nhóm sản phẩm của Bộ tiêu chí OCOP (Quyết định 148/QĐ-TTg, 24/02/2023):
  - mã: `food`, `beverage`, `herbal`, `textile`, `souvenir_decor`, `rural_tourism`;
  - tên ngành có đủ 5 ngôn ngữ (`OCOP_SECTOR_LABEL` trong `packages/core/src/econ.ts`).
- **Cách phân loại:** cột `econ.ocop_products.sector_code` do CSDL tự tính (`econ.ocop_sector()`) từ nhóm sản phẩm mà **nguồn** ghi (`product_group`).
  - Chỉ nhận mã "1".."6" / "Nhóm 1…" hoặc tên nhóm.
  - **Không suy từ tên sản phẩm** (ví dụ "Vải thiều" không bị xếp vào may mặc).
  - Khớp nhiều nhóm hoặc không khớp → "chưa phân loại". Nhóm gốc của nguồn luôn hiện kèm.
- **Hiển thị:**
  - thẻ chủ thể trên bản đồ: ngành, danh sách sản phẩm (ngành, nhóm theo nguồn, mô tả, sao, hiệu lực);
  - bộ lọc ngành ở bảng lớp OCOP;
  - trang tỉnh của nhà đầu tư: "Sản phẩm OCOP theo ngành", có nút lọc và số đếm.
- **Tìm kiếm:** gõ ngành bằng bất kỳ ngôn ngữ nào ("food", "食品", "飲料", "음료", "가구"…) sẽ trả về các chủ thể có sản phẩm thuộc ngành đó.
- **API:**
  - `?sector=` cho `/api/map/ocop/entities` và `/api/map/ocop/products`;
  - `/api/map/search` trả thêm `matched_sectors`;
  - `/api/invest/provinces/:id` trả `ocop_products` và `ocop_sectors`.
- **Giới hạn dữ liệu:**
  - Tên sản phẩm giữ nguyên tiếng Việt như nguồn, không tự dịch.
  - Hiện CSDL mới có số liệu tổng hợp từ mtqg, chưa có danh sách sản phẩm thật. Danh sách theo tỉnh cần nhập từ quyết định công nhận OCOP của UBND tỉnh hoặc danh mục của Sở, có ghi nguồn; nhập qua CSV ở trang quản trị.
  - Nguồn nào có cột nhóm sản phẩm thì ngành được tự phân loại.

### Quyết định công nhận OCOP của UBND tỉnh (không cần xin phép)

Quyết định công nhận và phụ lục danh sách là **văn bản hành chính** — không thuộc đối tượng bảo hộ quyền tác giả (Luật Sở hữu trí tuệ, Điều 15); tên chủ thể, sản phẩm, số sao, số quyết định là thông tin sự kiện. Khung adapter `ocop-qd-*` (`services/api/src/sync/adapters/ocop-provinces.ts`, `OCOP_DECISION_SETS`):

- Tải PDF đính kèm (tuân robots.txt, ≥3 giây/host), trích bảng theo đường kẻ bằng `services/api/scripts/pdf_tables.py` (pdfplumber). **Không OCR**: PDF scan bị bỏ qua và báo lỗi.
- Ô gộp (một chủ thể nhiều sản phẩm) được điền xuống trong cùng mục; dòng mục và tiêu đề lặp mỗi trang bị bỏ qua.
- **Đối chiếu số lượng**: số sản phẩm đọc được phải khớp số ghi ở từng mục ("…: 09 sản phẩm") và tổng số ở Điều 1 (người vận hành nhập khi đăng ký văn bản). Lệch → dừng, không xuất bản.
- Hạn công nhận lấy theo điều khoản thời hạn của chính quyết định. Không có nhóm sản phẩm → ngành "chưa phân loại". Không toạ độ (chỉ có xã). Không lưu người đại diện, điện thoại, điểm hội đồng.
- **Thêm quyết định mới**: đọc văn bản, thêm một mục vào `documents` (số, ngày, hạn, tổng số sản phẩm, URL trang và file), thêm host vào danh sách mạng nếu cần, chạy `npm run econ -w services/api -- sync ocop-qd-<tỉnh> --dry-run` rồi chạy thật. Tỉnh mới: thêm một mục vào `OCOP_DECISION_SETS` và một nguồn `SRC-OCOP-QD-<TỈNH>` trong `sync/sources.ts`.
- Cần `python3` + `pip install -r services/api/scripts/requirements.txt` (đã thêm vào `make setup` và container `sync-worker`).

### Các tỉnh còn lại (rà soát 05/12/2026)

Ngoài 7 cổng ở trên, chưa tìm thấy cổng dữ liệu mở cấp tỉnh nào khác đăng danh sách OCOP dạng máy đọc được. Các nguồn còn lại là **trang tin/văn bản PDF** trên cổng thông tin điện tử của tỉnh (TP.HCM, Hải Dương cũ, Bắc Kạn cũ, Hà Nội — file Excel năm 2021), hoặc **liên kết Google Drive** (Đắk Lắk). Những nguồn này **không thuộc diện "phương án 1"** (cổng dữ liệu mở theo NĐ 47/2020) nên chưa thu thập; cần anh/chị quyết định riêng hoặc xin phép từng tỉnh. Kênh nhanh nhất để có dữ liệu thật của các tỉnh này giờ là **cổng doanh nghiệp**: chủ thể tự vào cập nhật, nhưng vẫn chỉ gắn được với chủ thể đã có trong CSDL từ nguồn chính thức.

## 4c. Cổng doanh nghiệp (tự cập nhật hồ sơ)

Chủ thể OCOP tự tạo tài khoản và cập nhật thông tin **tự khai**. Thông tin chính thức vẫn chỉ lấy từ nguồn nhà nước. Chi tiết xem [BUSINESS_PORTAL.md](BUSINESS_PORTAL.md).

## 5. Còn lại sau đợt này

- Chỉ đường (hướng dẫn rẽ, thời gian, quãng đường) và form góp ý đã dịch cho cả 5 ngôn ngữ (API `/route?lang=`). Trang quản trị giữ tiếng Việt.
- Nhãn bản đồ nền theo ngôn ngữ giao diện: dùng `name:en/zh/ja/ko` của OSM (ODbL) nếu có, kèm tên tiếng Việt nhỏ bên dưới; không có thì hiện tên tiếng Việt, không tự dịch. Nhãn chủ quyền Biển Đông không đổi. Chữ Hán/Kana/Hangul do MapLibre vẽ bằng font của máy người dùng (`localIdeographFontFamily` mặc định), vì bộ glyph Noto Sans không có các dải ký tự này.
- Glyph tự host: `scripts/fetch-glyphs.sh` tải Noto Sans (SIL OFL 1.1, kèm `OFL.txt`) về `apps/web/public/fonts`, tự chạy trước `npm run dev/build` và `make build-editions`. Lý do: khi glyph từ CDN lỗi, MapLibre bỏ cả tile chứa nhãn và **mọi điểm OCOP/KCN/CCN biến mất** (đã tái hiện khi chạy thử). Có thể trỏ CDN riêng bằng `VITE_GLYPHS_URL`.
- Trang nhà đầu tư: tên tỉnh/thành ở giao diện ngoại ngữ bỏ tiền tố "Thành phố"/"Tỉnh" và ghi loại đơn vị đã dịch (ví dụ "Hà Nội市", "Hà Nội City"). Tên riêng giữ nguyên tiếng Việt cho tới khi có tên đa ngữ từ nguồn được phép.
- Tên đa ngữ cho 34 tỉnh phụ thuộc quyết định ở mục 4.2.
- Toạ độ KCN từ investvietnam cần đối chiếu ranh giới tỉnh (cần `admin_areas.geom`) trước khi công khai.
- Liên hệ cơ quan nhận chuyển tiếp yêu cầu nhà đầu tư (Sở Tài chính / BQL KCN từng tỉnh): hiện quản trị viên nhập tay ở `forwarded_to`.
