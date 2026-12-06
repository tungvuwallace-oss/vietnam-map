// Danh mục nguồn mà bộ đồng bộ dùng, kèm tình trạng giấy phép đã kiểm tra ngày 05/12/2026.
// redistribution_allowed = false → chỉ nạp staging, không tự công khai (cần xin phép bằng văn bản).
// Người vận hành có thể đổi trong DB (econ.sources) khi đã có văn bản cho phép; seed không ghi đè lựa chọn đó.

import type { Db } from '../db.ts';

export interface SourceSpec {
  source_id: string;
  source_owner: string;
  source_name: string;
  source_url: string;
  source_type: string;
  license_status: 'open' | 'facts_attribution' | 'permission_required' | 'unclear';
  redistribution_allowed: boolean;
  attribution: string;
  license_or_terms: string;
  access_method: string;
  update_frequency: string;
  permission_note?: string;
}

export const SYNC_SOURCES: SourceSpec[] = [
  {
    source_id: 'SRC-OCOP-002',
    source_owner: 'Văn phòng Điều phối nông thôn mới Trung ương (Bộ NN&MT)',
    source_name: 'Cổng theo dõi chỉ tiêu CTMTQG 2026–2035 — nhóm chỉ tiêu OCOP',
    source_url: 'https://mtqg.gov.vn/chi-tieu/OCOP-06',
    source_type: 'OFFICIAL_STATISTICS',
    license_status: 'facts_attribution',
    redistribution_allowed: true,
    attribution: 'mtqg.gov.vn (CTMTQG 2026–2035)',
    license_or_terms: 'Không thấy điều khoản sử dụng riêng. Chỉ lấy số liệu tổng hợp (sự kiện) và ghi nguồn; không sao chép nội dung biên tập.',
    access_method: 'HTML công khai; robots.txt được kiểm tra mỗi lần chạy',
    update_frequency: 'Theo kỳ báo cáo (trang ghi "Số liệu cập nhật đến …")',
    permission_note: 'Nên xin xác nhận bằng văn bản về việc tái sử dụng số liệu nếu dùng cho mục đích thương mại.',
  },
  {
    source_id: 'SRC-WIKIDATA',
    source_owner: 'Wikimedia Foundation / cộng đồng Wikidata',
    source_name: 'Wikidata — nhãn đa ngữ tỉnh/thành và khu công nghiệp',
    source_url: 'https://www.wikidata.org/wiki/Q881',
    source_type: 'OPEN_DATA',
    license_status: 'open',
    redistribution_allowed: true,
    attribution: 'Wikidata (CC0 1.0)',
    license_or_terms: 'CC0 1.0 — dữ liệu có cấu trúc. Đọc trang HTML của từng mục (/wiki/Q…), đường robots.txt cho phép; không dùng /sparql hay API vì robots.txt cấm.',
    access_method: 'Trang HTML của mục Wikidata',
    update_frequency: 'Liên tục (cộng đồng)',
  },
  {
    source_id: 'SRC-WORLDBANK',
    source_owner: 'Ngân hàng Thế giới (World Bank)',
    source_name: 'World Development Indicators — chỉ số vĩ mô Việt Nam',
    source_url: 'https://data.worldbank.org/country/vietnam',
    source_type: 'OPEN_DATA',
    license_status: 'open',
    redistribution_allowed: true,
    attribution: 'World Bank, World Development Indicators (CC BY 4.0)',
    license_or_terms: 'CC BY 4.0 (World Bank Open Data Terms of Use). Ghi nguồn khi hiển thị. API công khai, không cần khoá; robots.txt của api.worldbank.org trả 404 (theo RFC 9309: không giới hạn).',
    access_method: 'API JSON api.worldbank.org/v2',
    update_frequency: 'Theo năm (WB cập nhật nhiều lần/năm, có thể chỉnh số năm cũ)',
  },
  {
    source_id: 'SRC-NSO-PXWEB',
    source_owner: 'Cục Thống kê (Bộ Tài chính)',
    source_name: 'Cơ sở dữ liệu thống kê PX-Web — số liệu phân theo địa phương',
    source_url: 'https://www.nso.gov.vn/px-web-2/',
    source_type: 'OFFICIAL_STATISTICS',
    license_status: 'facts_attribution',
    redistribution_allowed: true,
    attribution: 'Cục Thống kê — Bộ Tài chính (PX-Web)',
    license_or_terms: 'Thống kê chính thức; trang bảng ghi "Bản quyền: Không". Luật Thống kê 2015: thông tin thống kê nhà nước được công bố công khai. Dùng có ghi nguồn. robots.txt của pxweb.nso.gov.vn không cấm.',
    access_method: 'Biểu mẫu xuất JSON-stat công khai của PX-Web (API /api/v1 không mở dưới mức gốc)',
    update_frequency: 'Theo năm (có số sơ bộ/ước tính năm gần nhất)',
  },
  {
    source_id: 'SRC-INVESTVN',
    source_owner: 'Cục Đầu tư nước ngoài / Trung tâm Xúc tiến đầu tư phía Bắc (INVESTPROCEN)',
    source_name: 'Cổng Thông tin quốc gia về đầu tư — bản đồ khu công nghiệp',
    source_url: 'https://investvietnam.gov.vn/vi/khu-cong-nghiep.pl.html',
    source_type: 'OFFICIAL_PORTAL',
    license_status: 'unclear',
    redistribution_allowed: false,
    attribution: 'investvietnam.gov.vn',
    license_or_terms: 'Chân trang ghi "© 2017 Bản quyền INVESTPROCEN"; trang "Điều khoản sử dụng" không có nội dung điều khoản (kiểm tra 05/12/2026).',
    access_method: 'Dịch vụ JSON công khai mà trang bản đồ dùng (MapService.asmx/GetKcnJson2); robots.txt chỉ cấm /Admin/ và trang in',
    update_frequency: 'Không công bố',
    permission_note: 'Cần văn bản cho phép của Cục Đầu tư nước ngoài trước khi công khai lại danh sách/toạ độ. Đến lúc đó chỉ nạp staging để đối chiếu nội bộ.',
  },
  {
    source_id: 'SRC-OSM',
    source_owner: 'OpenStreetMap Foundation / cộng đồng OSM',
    source_name: 'OpenStreetMap — vùng đất công nghiệp có tên (qua Overpass API)',
    source_url: 'https://overpass-api.de/api/interpreter',
    source_type: 'OPEN_DATA',
    license_status: 'open',
    redistribution_allowed: true,
    attribution: '© OpenStreetMap contributors (ODbL 1.0)',
    license_or_terms: 'ODbL 1.0 — phải ghi công; cơ sở dữ liệu phái sinh công khai phải chia sẻ cùng giấy phép. Không phải nguồn pháp lý: chỉ là ứng viên ranh giới để người duyệt đối chiếu.',
    access_method: 'Overpass API (giới hạn tần suất của máy chủ công cộng)',
    update_frequency: 'Liên tục (cộng đồng)',
  },
  {
    source_id: 'SRC-OCOP-THANHHOA',
    source_owner: 'Sở Nông nghiệp và Môi trường tỉnh Thanh Hoá (VP Điều phối CTXD NTM tỉnh)',
    source_name: 'Cổng dữ liệu mở tỉnh Thanh Hoá — Danh sách các sản phẩm OCOP tỉnh Thanh Hoá',
    source_url: 'https://opendata.thanhhoa.gov.vn/dataset/danh-sach-cac-san-pham-ocop-tinh-thanh-hoa',
    source_type: 'OPEN_DATA_PORTAL',
    license_status: 'facts_attribution',
    redistribution_allowed: true,
    attribution: 'Cổng dữ liệu mở tỉnh Thanh Hoá (opendata.thanhhoa.gov.vn)',
    license_or_terms: 'Bộ dữ liệu không ghi giấy phép riêng. Đăng trên cổng dữ liệu mở của tỉnh; theo NĐ 47/2020/NĐ-CP "dữ liệu mở" được tự do truy cập, sử dụng, chia sẻ. Dùng có ghi nguồn.',
    access_method: 'CKAN API package_show + tải file XLSX công khai (robots.txt trả 403 = không có giới hạn theo RFC 9309)',
    update_frequency: 'Không cố định (file ghi "cập nhật dd_mm_yyyy")',
    permission_note: 'Chủ dự án quyết định dùng theo diện dữ liệu mở ngày 05/12/2026. Nên xin Sở NN&MT Thanh Hoá xác nhận bằng văn bản. Không lưu tên người đại diện, số điện thoại.',
  },
  {
    source_id: 'SRC-OCOP-SONLA',
    source_owner: 'UBND tỉnh Sơn La (Cổng dữ liệu mở tỉnh)',
    source_name: 'Cổng dữ liệu mở tỉnh Sơn La — Dữ liệu tổng hợp về sản phẩm OCOP',
    source_url: 'https://data.sonla.gov.vn/detail_data/du-lieu-tong-hop-ve-san-pham-ocop',
    source_type: 'OPEN_DATA_PORTAL',
    license_status: 'facts_attribution',
    redistribution_allowed: true,
    attribution: 'Cổng dữ liệu mở tỉnh Sơn La (data.sonla.gov.vn)',
    license_or_terms: 'Trang không ghi giấy phép riêng. Đăng trên cổng dữ liệu mở của tỉnh; theo NĐ 47/2020/NĐ-CP "dữ liệu mở" được tự do truy cập, sử dụng, chia sẻ. Dùng có ghi nguồn.',
    access_method: 'Bảng HTML công khai có phân trang (robots.txt cho phép tất cả). API JSON của cổng yêu cầu xác thực → không dùng.',
    update_frequency: 'Không cố định (trang ghi "Ngày cập nhật")',
    permission_note: 'Chủ dự án quyết định dùng theo diện dữ liệu mở ngày 05/12/2026. Nên xin đơn vị quản lý cổng xác nhận bằng văn bản. Nguồn không có nhóm sản phẩm → ngành "chưa phân loại".',
  },
  {
    source_id: 'SRC-OCOP-QD-PHUTHO',
    source_owner: 'UBND tỉnh Phú Thọ',
    source_name: 'Quyết định công nhận sản phẩm OCOP của Chủ tịch UBND tỉnh Phú Thọ (phụ lục danh sách)',
    source_url: 'https://phutho.gov.vn/',
    source_type: 'OFFICIAL_LEGAL',
    license_status: 'open',
    redistribution_allowed: true,
    attribution: 'UBND tỉnh Phú Thọ — Cổng thông tin điện tử tỉnh (phutho.gov.vn)',
    license_or_terms: 'Văn bản hành chính của cơ quan nhà nước — không thuộc đối tượng bảo hộ quyền tác giả (Luật Sở hữu trí tuệ, Điều 15). Nội dung là thông tin sự kiện; dùng có ghi nguồn và số văn bản.',
    access_method: 'Tải file PDF đính kèm bài đăng (robots.txt cho phép /Lists/); trích bảng phụ lục theo đường kẻ, không OCR.',
    update_frequency: 'Theo từng đợt công nhận (thường 2 đợt/năm)',
    permission_note: 'Không cần xin phép (văn bản hành chính). Phụ lục không có nhóm sản phẩm → ngành "chưa phân loại"; không có toạ độ. Không lưu người đại diện/số điện thoại.',
  },
];

/** Tạo/cập nhật mô tả nguồn. Không ghi đè license_status/redistribution_allowed nếu người vận hành đã đổi. */
export async function ensureSyncSources(db: Db): Promise<void> {
  for (const s of SYNC_SOURCES) {
    await db.query(
      `INSERT INTO econ.sources (source_id, source_owner, source_name, source_url, source_type, license_status, redistribution_allowed,
         attribution, license_or_terms, access_method, update_frequency, permission_note)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
       ON CONFLICT (source_id) DO UPDATE SET
         license_or_terms = coalesce(econ.sources.license_or_terms, EXCLUDED.license_or_terms),
         attribution = coalesce(econ.sources.attribution, EXCLUDED.attribution),
         access_method = coalesce(econ.sources.access_method, EXCLUDED.access_method),
         update_frequency = coalesce(econ.sources.update_frequency, EXCLUDED.update_frequency),
         permission_note = coalesce(econ.sources.permission_note, EXCLUDED.permission_note),
         license_status = CASE WHEN econ.sources.license_status = 'unclear' AND NOT econ.sources.redistribution_allowed
                               THEN EXCLUDED.license_status ELSE econ.sources.license_status END,
         redistribution_allowed = CASE WHEN econ.sources.license_status = 'unclear' AND NOT econ.sources.redistribution_allowed
                               THEN EXCLUDED.redistribution_allowed ELSE econ.sources.redistribution_allowed END`,
      [s.source_id, s.source_owner, s.source_name, s.source_url, s.source_type, s.license_status, s.redistribution_allowed,
       s.attribution, s.license_or_terms, s.access_method, s.update_frequency, s.permission_note ?? null]);
  }
}

export async function sourceAllowsRedistribution(db: Db, sourceId: string): Promise<boolean> {
  const r = await db.query('SELECT redistribution_allowed FROM econ.sources WHERE source_id = $1', [sourceId]);
  return r.rows[0]?.redistribution_allowed === true;
}
