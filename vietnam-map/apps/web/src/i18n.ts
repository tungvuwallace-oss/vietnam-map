// Đa ngữ giao diện cho 4 phiên bản (vn-us: en+vi, cn: zh, jp: ja, kr: ko).
// Chỉ dịch CHỮ GIAO DIỆN. Tên địa danh/khu/doanh nghiệp không tự dịch: lấy từ nguồn (i18n_names) hoặc giữ tên gốc.
// Bản dịch zh/ja/ko nên được người bản ngữ rà soát trước khi phát hành.
//
// Phiên bản: VITE_EDITION lúc build (mỗi tên miền một bản) → ?edition= trên URL → lựa chọn đã lưu.
// Ngôn ngữ:  ?lang= → lựa chọn đã lưu (nếu thuộc phiên bản) → ngôn ngữ mặc định của phiên bản.

import { useSyncExternalStore } from 'react';
import { BIZ_DICTS } from './biz-i18n';
import { EDITIONS, isEdition, isLang, type Edition, type EditionId, type Lang } from '@vnmap/core';

type Dict = Record<string, string>;

const vi: Dict = {
  'sector.label': 'Ngành', 'sector.all': 'Tất cả ngành', 'sector.unclassified': 'Chưa phân loại ngành', 'sector.sourceGroup': 'Nhóm theo nguồn', 'invest.products': 'Sản phẩm OCOP theo ngành', 'invest.productsNote': 'Danh sách bản ghi có nguồn trong CSDL Vietnam Map, chưa phải toàn bộ sản phẩm của tỉnh; số chính thức xem phần chỉ tiêu.', 'invest.noProducts': 'Chưa có sản phẩm OCOP nào của tỉnh trong CSDL.', 'invest.producer': 'Chủ thể', 'invest.countProducts': '{n} sản phẩm', 'search.noPrecise': 'chưa có vị trí chính xác', 'econ.ocopProduct': 'Sản phẩm OCOP',
  'ptype.city': 'Thành phố {name}', 'ptype.province': 'Tỉnh {name}',
  'route.from': 'Chọn điểm xuất phát…', 'route.searching': 'Đang tìm đường…', 'route.alternates': '{n} tuyến khác (màu nhạt)', 'report.title': 'Góp ý cho bản đồ', 'report.done': 'Cảm ơn bạn! Góp ý sẽ được biên tập viên duyệt trước khi hiển thị.', 'report.kind': 'Loại góp ý', 'report.k.report_issue': 'Báo lỗi bản đồ (đường, chỉ dẫn sai…)', 'report.k.new_place': 'Thêm địa điểm còn thiếu', 'report.k.edit_place': 'Sửa thông tin địa điểm', 'report.k.close_place': 'Địa điểm đã đóng cửa', 'report.name': 'Tên', 'report.category': 'Loại', 'report.c.amenity': 'Quán ăn, tiện ích', 'report.c.shop': 'Cửa hàng', 'report.c.tourism': 'Du lịch, lưu trú', 'report.c.historic': 'Di tích', 'report.c.craft': 'Làng nghề, thủ công', 'report.c.office': 'Doanh nghiệp, văn phòng', 'report.describe': 'Mô tả lỗi', 'report.note': 'Ghi chú (không bắt buộc)', 'report.cancel': 'Huỷ', 'report.submit': 'Gửi góp ý',
  'brand': 'Vietnam Map',
  'nav.map': 'Bản đồ', 'nav.invest': 'Nhà đầu tư', 'nav.coverage': 'Độ phủ dữ liệu',
  'lang.label': 'Ngôn ngữ', 'edition.label': 'Phiên bản',
  'edition.vn-us': 'Việt Nam / Hoa Kỳ', 'edition.cn': 'Trung Quốc', 'edition.jp': 'Nhật Bản', 'edition.kr': 'Hàn Quốc',
  'common.close': 'Đóng', 'common.loading': 'Đang tải…', 'common.loadFailed': 'Không tải được', 'common.directions': 'Chỉ đường',
  'common.source': 'Nguồn', 'common.terms': 'Điều khoản', 'common.collected': 'Thu thập', 'common.lastVerified': 'Xác minh gần nhất',
  'common.asOf': 'số liệu đến', 'common.back': '← Quay lại',
  'search.placeholder': 'Tìm địa điểm, địa chỉ…', 'search.econHead': 'OCOP · Khu, cụm công nghiệp',
  'search.none': 'Không thấy kết quả. Bấm lên bản đồ để chọn điểm, hoặc báo cho chúng tôi địa điểm còn thiếu.',
  'layers.title': 'Lớp dữ liệu kinh tế', 'layers.ocop': 'Chủ thể OCOP', 'layers.parks': 'Khu công nghiệp (KCN)', 'layers.clusters': 'Cụm công nghiệp (CCN)',
  'layers.points': '{n} điểm', 'layers.noValid': 'chưa có SP còn hạn', 'layers.operating': 'đang hoạt động', 'layers.construction': 'đang xây dựng',
  'layers.planned': 'quy hoạch', 'layers.inactive': 'tạm dừng / chưa rõ', 'layers.bPlanned': 'ranh giới quy hoạch', 'layers.bActual': 'ranh giới thực tế',
  'layers.note': 'Chỉ hiện địa điểm có toạ độ đủ chính xác và có nguồn. Số liệu tổng hợp theo tỉnh xem ở trang Nhà đầu tư.',
  'layers.error': 'Chưa tải được lớp {name} — kiểm tra API.',
  'v.official_verified': 'Xác minh chính thức', 'v.cross_checked': 'Đã đối chiếu', 'v.unverified': 'Chưa xác minh', 'v.rejected': 'Đã loại',
  'd.operating': 'Đang hoạt động', 'd.partially_operating': 'Hoạt động một phần', 'd.under_construction': 'Đang xây dựng hạ tầng',
  'd.established': 'Đã thành lập', 'd.planned': 'Quy hoạch (chưa thành lập)', 'd.inactive': 'Tạm dừng / chấm dứt', 'd.unknown': 'Chưa rõ trạng thái',
  'legal.planned': 'Quy hoạch', 'legal.established': 'Đã thành lập', 'legal.expanded': 'Đã mở rộng', 'legal.terminated': 'Đã chấm dứt', 'legal.unknown': 'Chưa rõ',
  'op.operating': 'Đang hoạt động', 'op.under_construction': 'Đang xây dựng hạ tầng', 'op.partially_operating': 'Hoạt động một phần',
  'op.not_started': 'Chưa triển khai', 'op.suspended': 'Tạm dừng', 'op.unknown': 'Chưa rõ',
  'cert.valid': 'Còn hiệu lực', 'cert.expired': 'Hết hạn', 'cert.revoked': 'Bị thu hồi', 'cert.unknown': 'Chưa rõ',
  'et.enterprise': 'Doanh nghiệp', 'et.cooperative': 'Hợp tác xã', 'et.cooperative_group': 'Tổ hợp tác', 'et.household_business': 'Hộ kinh doanh',
  'et.production_establishment': 'Cơ sở sản xuất', 'et.other': 'Khác',
  'st.industrial_park': 'Khu công nghiệp', 'st.export_processing_zone': 'Khu chế xuất', 'st.high_tech_park': 'Khu công nghệ cao', 'st.economic_zone': 'Khu kinh tế',
  'st.general': 'CCN đa ngành', 'st.craft_village': 'CCN làng nghề', 'st.agro_processing': 'CCN chế biến nông sản', 'st.supporting_industry': 'CCN công nghiệp hỗ trợ',
  'st.specialized': 'CCN chuyên ngành', 'st.other': 'Khác',
  'b.planned_boundary': 'Ranh giới quy hoạch', 'b.actual_boundary': 'Ranh giới thực tế', 'b.unknown': 'Ranh giới (chưa rõ loại)',
  'econ.ocopEntity': 'Chủ thể OCOP', 'econ.address': 'Địa chỉ', 'econ.addressSource': 'Địa chỉ theo nguồn', 'econ.province': 'Tỉnh/thành',
  'econ.taxId': 'Mã số thuế', 'econ.phone': 'Điện thoại', 'econ.website': 'Website', 'econ.location': 'Vị trí',
  'econ.noPoint': 'Chưa có toạ độ đủ chính xác để đánh dấu', 'econ.legal': 'Pháp lý', 'econ.operating': 'Hoạt động', 'econ.area': 'Diện tích',
  'econ.areaPlanned': 'Quy hoạch', 'econ.areaEstablished': 'Thành lập', 'econ.occupancy': 'Lấp đầy', 'econ.developer': 'Chủ đầu tư hạ tầng',
  'econ.boundary': 'Ranh giới', 'econ.legalBasis': 'Căn cứ', 'econ.effectiveFrom': 'hiệu lực từ {d}', 'econ.decision': 'QĐ',
  'econ.products': 'Sản phẩm OCOP ({n})', 'econ.noProducts': 'Chưa có sản phẩm được nhập.', 'econ.validUntil': 'hạn {d}',
  'econ.verifyNote': 'Ghi chú xác minh', 'econ.report': 'Báo sai thông tin', 'econ.inquire': 'Liên hệ đầu tư',
  'econ.reportPrompt': 'Thông tin nào của "{name}" chưa đúng? (ghi rõ, kèm nguồn nếu có)', 'econ.reportThanks': 'Cảm ơn bạn! Góp ý đã vào hàng đợi duyệt.',
  'econ.localName': 'Tên ({lang}) theo {source}',
  'place.verified': '✓ Đã xác minh', 'place.hours': 'Giờ mở cửa', 'place.ocop': 'Sản phẩm OCOP', 'place.edit': 'Sửa / báo lỗi', 'place.add': 'Thêm địa điểm / báo lỗi',
  'place.lookup': 'Đang tra địa chỉ…', 'place.you': 'Vị trí của bạn',
  'invest.title': 'Kết nối đầu tư với địa phương Việt Nam',
  'invest.lead': 'Hồ sơ 34 tỉnh/thành: chỉ tiêu do cơ quan nhà nước công bố và các khu, cụm công nghiệp đã công khai trên bản đồ. Mọi số liệu đều kèm nguồn và ngày cập nhật.',
  'invest.search': 'Lọc tỉnh/thành…', 'invest.ocopEntities': 'Chủ thể OCOP', 'invest.ocopValid': 'SP OCOP còn hạn', 'invest.ocop5': 'SP OCOP 5 sao',
  'invest.parks': 'KCN trên bản đồ', 'invest.clusters': 'CCN trên bản đồ', 'invest.open': 'Xem hồ sơ',
  'invest.aggregateNote': 'Chỉ tiêu là số liệu tổng hợp, không phải danh sách địa điểm.',
  'invest.national': 'Việt Nam — số liệu vĩ mô', 'invest.nationalNote': 'Số liệu năm cấp quốc gia của Ngân hàng Thế giới; năm trong ngoặc là năm số liệu.', 'invest.prevYear': 'Năm trước',
  'invest.legacy.title': 'Thống kê kinh tế – xã hội (Cục Thống kê)', 'invest.legacy.merged': 'Cục Thống kê đang công bố theo địa giới trước 01/7/2025. Tỉnh/thành này hợp thành từ: {list}. Số liệu giữ riêng từng tỉnh cũ, không cộng dồn.', 'invest.legacy.single': 'Cục Thống kê đang công bố theo địa giới trước 01/7/2025; tỉnh/thành này không sắp xếp lại.', 'invest.legacy.note': 'Năm ghi bên phải là năm số liệu mới nhất; "sơ bộ"/"ước tính" theo nhãn của nguồn.', 'invest.legacy.preliminary': 'Sơ bộ', 'invest.legacy.estimate': 'Ước tính',
  'ind.WB:NY.GDP.MKTP.CD': 'GDP (giá hiện hành)', 'ind.WB:NY.GDP.MKTP.KD.ZG': 'Tăng trưởng GDP', 'ind.WB:NY.GDP.PCAP.CD': 'GDP bình quân đầu người', 'ind.WB:BX.KLT.DINV.CD.WD': 'Vốn FDI ròng vào', 'ind.WB:NE.EXP.GNFS.CD': 'Xuất khẩu hàng hoá và dịch vụ', 'ind.WB:FP.CPI.TOTL.ZG': 'Lạm phát (CPI)', 'ind.WB:SP.POP.TOTL': 'Dân số', 'ind.WB:SL.TLF.TOTL.IN': 'Lực lượng lao động',
  'invest.indicators': 'Chỉ tiêu (nguồn công bố)', 'invest.zones': 'Khu, cụm công nghiệp đã công khai', 'invest.noZones': 'Chưa có khu nào được công khai cho tỉnh này.',
  'invest.contact': 'Gửi yêu cầu kết nối tới địa phương', 'invest.guides': 'Trang chính thức', 'invest.noData': 'chưa có số liệu',
  'invest.originalName': 'Tên gốc', 'invest.unverified': 'chưa xác minh',
  'inq.title': 'Yêu cầu kết nối đầu tư', 'inq.target': 'Gửi tới', 'inq.org': 'Tổ chức / doanh nghiệp', 'inq.country': 'Quốc gia của nhà đầu tư',
  'inq.sector': 'Ngành nghề', 'inq.land': 'Nhu cầu đất (ha)', 'inq.timeline': 'Dự kiến thời gian', 'inq.message': 'Nội dung yêu cầu',
  'inq.name': 'Người liên hệ (không bắt buộc)', 'inq.email': 'Email liên hệ', 'inq.optional': 'không bắt buộc',
  'inq.consent': 'Tôi đồng ý để Vietnam Map lưu yêu cầu này tối đa 12 tháng và chuyển tới cơ quan/ban quản lý liên quan của địa phương. Tôi có thể yêu cầu xoá bất cứ lúc nào.',
  'inq.privacy': 'Chúng tôi không lưu địa chỉ IP hay số điện thoại. Không gửi thông tin mật trong biểu mẫu này.',
  'inq.submit': 'Gửi yêu cầu', 'inq.sending': 'Đang gửi…', 'inq.done': 'Đã nhận yêu cầu (mã #{id}). Chúng tôi sẽ chuyển tới địa phương và phản hồi qua email.',
  'inq.err.message': 'Nội dung cần ít nhất 10 ký tự', 'inq.err.contact_email': 'Email không hợp lệ', 'inq.err.consent': 'Cần đồng ý để gửi',
  'inq.err.land_need_ha': 'Số ha không hợp lệ', 'inq.err.generic': 'Không gửi được: {msg}', 'inq.chooseCountry': '— Chọn —',
};

const en: Dict = {
  'sector.label': 'Sector', 'sector.all': 'All sectors', 'sector.unclassified': 'Sector not classified', 'sector.sourceGroup': 'Group (as published)', 'invest.products': 'OCOP products by sector', 'invest.productsNote': 'Records with cited sources in the Vietnam Map database — not yet every product in the province. Official totals are in the indicators above.', 'invest.noProducts': 'No OCOP product records for this province yet.', 'invest.producer': 'Producer', 'invest.countProducts': '{n} products', 'search.noPrecise': 'no precise location', 'econ.ocopProduct': 'OCOP product',
  'ptype.city': '{name} City', 'ptype.province': '{name} Province',
  'route.from': 'Choose a starting point…', 'route.searching': 'Finding a route…', 'route.alternates': '{n} alternative route(s) (light colour)', 'report.title': 'Feedback on the map', 'report.done': 'Thank you! Editors will review your feedback before it appears.', 'report.kind': 'Type of feedback', 'report.k.report_issue': 'Report a map error (road, wrong directions…)', 'report.k.new_place': 'Add a missing place', 'report.k.edit_place': 'Edit place details', 'report.k.close_place': 'Place has closed', 'report.name': 'Name', 'report.category': 'Category', 'report.c.amenity': 'Food & amenities', 'report.c.shop': 'Shop', 'report.c.tourism': 'Tourism & lodging', 'report.c.historic': 'Historic site', 'report.c.craft': 'Craft village / handicraft', 'report.c.office': 'Business / office', 'report.describe': 'Describe the problem', 'report.note': 'Note (optional)', 'report.cancel': 'Cancel', 'report.submit': 'Send feedback',
  'unit.sản phẩm': 'products', 'unit.chủ thể': 'producers',
  'ind.OCOP-01': '3-star OCOP products', 'ind.OCOP-02': '4-star OCOP products', 'ind.OCOP-03': '5-star OCOP products', 'ind.OCOP-04': 'Valid OCOP products (total)', 'ind.OCOP-06': 'OCOP producers (total)', 'ind.OCOP-07': 'OCOP producers: enterprises', 'ind.OCOP-08': 'OCOP producers: cooperatives', 'ind.OCOP-09': 'OCOP producers: production units & household businesses', 'ind.OCOP-10': 'OCOP producers: cooperative groups',
  'brand': 'Vietnam Map',
  'nav.map': 'Map', 'nav.invest': 'Investors', 'nav.coverage': 'Data coverage',
  'lang.label': 'Language', 'edition.label': 'Edition',
  'edition.vn-us': 'Vietnam / United States', 'edition.cn': 'China', 'edition.jp': 'Japan', 'edition.kr': 'Korea',
  'common.close': 'Close', 'common.loading': 'Loading…', 'common.loadFailed': 'Could not load', 'common.directions': 'Directions',
  'common.source': 'Source', 'common.terms': 'Terms', 'common.collected': 'Collected', 'common.lastVerified': 'Last verified',
  'common.asOf': 'as of', 'common.back': '← Back',
  'search.placeholder': 'Search places, addresses…', 'search.econHead': 'OCOP · Industrial parks & clusters',
  'search.none': 'No results. Click the map to pick a point, or tell us about a missing place.',
  'layers.title': 'Economic data layers', 'layers.ocop': 'OCOP producers', 'layers.parks': 'Industrial parks (IP)', 'layers.clusters': 'Industrial clusters (IC)',
  'layers.points': '{n} points', 'layers.noValid': 'no valid product', 'layers.operating': 'operating', 'layers.construction': 'under construction',
  'layers.planned': 'planned', 'layers.inactive': 'suspended / unknown', 'layers.bPlanned': 'planned boundary', 'layers.bActual': 'actual boundary',
  'layers.note': 'Only places with accurate coordinates and a cited source are shown. Province-level statistics are on the Investors page.',
  'layers.error': 'Could not load the {name} layer — check the API.',
  'v.official_verified': 'Officially verified', 'v.cross_checked': 'Cross-checked', 'v.unverified': 'Unverified', 'v.rejected': 'Rejected',
  'd.operating': 'Operating', 'd.partially_operating': 'Partially operating', 'd.under_construction': 'Infrastructure under construction',
  'd.established': 'Established', 'd.planned': 'Planned (not yet established)', 'd.inactive': 'Suspended / terminated', 'd.unknown': 'Status unknown',
  'legal.planned': 'Planned', 'legal.established': 'Established', 'legal.expanded': 'Expanded', 'legal.terminated': 'Terminated', 'legal.unknown': 'Unknown',
  'op.operating': 'Operating', 'op.under_construction': 'Infrastructure under construction', 'op.partially_operating': 'Partially operating',
  'op.not_started': 'Not started', 'op.suspended': 'Suspended', 'op.unknown': 'Unknown',
  'cert.valid': 'Valid', 'cert.expired': 'Expired', 'cert.revoked': 'Revoked', 'cert.unknown': 'Unknown',
  'et.enterprise': 'Enterprise', 'et.cooperative': 'Cooperative', 'et.cooperative_group': 'Cooperative group', 'et.household_business': 'Household business',
  'et.production_establishment': 'Production establishment', 'et.other': 'Other',
  'st.industrial_park': 'Industrial park', 'st.export_processing_zone': 'Export processing zone', 'st.high_tech_park': 'High-tech park', 'st.economic_zone': 'Economic zone',
  'st.general': 'Multi-sector cluster', 'st.craft_village': 'Craft-village cluster', 'st.agro_processing': 'Agro-processing cluster', 'st.supporting_industry': 'Supporting-industry cluster',
  'st.specialized': 'Specialized cluster', 'st.other': 'Other',
  'b.planned_boundary': 'Planned boundary', 'b.actual_boundary': 'Actual boundary', 'b.unknown': 'Boundary (type unknown)',
  'econ.ocopEntity': 'OCOP producer', 'econ.address': 'Address', 'econ.addressSource': 'Address (as in source)', 'econ.province': 'Province/city',
  'econ.taxId': 'Tax ID', 'econ.phone': 'Phone', 'econ.website': 'Website', 'econ.location': 'Location',
  'econ.noPoint': 'No coordinates precise enough to place a marker', 'econ.legal': 'Legal status', 'econ.operating': 'Operation', 'econ.area': 'Area',
  'econ.areaPlanned': 'Planned', 'econ.areaEstablished': 'Established', 'econ.occupancy': 'Occupancy', 'econ.developer': 'Infrastructure developer',
  'econ.boundary': 'Boundary', 'econ.legalBasis': 'Legal basis', 'econ.effectiveFrom': 'effective from {d}', 'econ.decision': 'Decision',
  'econ.products': 'OCOP products ({n})', 'econ.noProducts': 'No products entered yet.', 'econ.validUntil': 'valid until {d}',
  'econ.verifyNote': 'Verification note', 'econ.report': 'Report an error', 'econ.inquire': 'Investment inquiry',
  'econ.reportPrompt': 'What is wrong about "{name}"? (please be specific and cite a source if possible)', 'econ.reportThanks': 'Thank you! Your report is in the review queue.',
  'econ.localName': 'Name ({lang}) per {source}',
  'place.verified': '✓ Verified', 'place.hours': 'Opening hours', 'place.ocop': 'OCOP products', 'place.edit': 'Edit / report', 'place.add': 'Add place / report',
  'place.lookup': 'Looking up address…', 'place.you': 'Your location',
  'invest.title': 'Connect with Vietnamese localities',
  'invest.lead': 'Profiles of all 34 provinces and cities: indicators published by government bodies and the industrial parks and clusters published on the map. Every figure cites its source and update date.',
  'invest.search': 'Filter provinces…', 'invest.ocopEntities': 'OCOP producers', 'invest.ocopValid': 'Valid OCOP products', 'invest.ocop5': '5-star OCOP products',
  'invest.parks': 'Parks on map', 'invest.clusters': 'Clusters on map', 'invest.open': 'View profile',
  'invest.aggregateNote': 'Indicators are aggregate statistics, not lists of locations.',
  'invest.national': 'Vietnam at a glance', 'invest.nationalNote': 'Annual national figures from the World Bank; the year in brackets is the data year.', 'invest.prevYear': 'Previous year',
  'invest.legacy.title': 'Socio-economic statistics (National Statistics Office)', 'invest.legacy.merged': 'The Statistics Office still publishes by pre-1 July 2025 boundaries. This province was formed from: {list}. Figures are shown separately for each former province, not summed.', 'invest.legacy.single': 'The Statistics Office still publishes by pre-1 July 2025 boundaries; this province was not merged.', 'invest.legacy.note': 'The year on the right is the latest data year; "preliminary"/"estimate" follow the source label.', 'invest.legacy.preliminary': 'Preliminary', 'invest.legacy.estimate': 'Estimate', 'ind.NSO:V02.01:area': 'Area', 'ind.NSO:V02.01:population': 'Average population', 'ind.NSO:V02.01:density': 'Population density', 'ind.NSO:V02.37': 'Labour force aged 15+', 'ind.NSO:V02.55': 'Share of trained workers aged 15+', 'ind.NSO:V02.58': 'Labour productivity', 'ind.NSO:V02.63': 'Unemployment rate (working age)', 'ind.NSO:V05.02': 'Newly registered enterprises', 'ind.NSO:V05.04': 'Active enterprises (as of 31 Dec)', 'ind.NSO:V05.35': 'Average monthly income of enterprise employees', 'ind.NSO:V07.02': 'Index of industrial production', 'unit.Km2': 'km²', 'unit.Nghìn người': 'thousand people', 'unit.Người/km2': 'people/km²', 'unit.%': '%', 'unit.Triệu đồng/lao động': 'million VND per worker', 'unit.Doanh nghiệp': 'enterprises', 'unit.Nghìn đồng': 'thousand VND',
  'ind.WB:NY.GDP.MKTP.CD': 'GDP (current US$)', 'ind.WB:NY.GDP.MKTP.KD.ZG': 'GDP growth', 'ind.WB:NY.GDP.PCAP.CD': 'GDP per capita', 'ind.WB:BX.KLT.DINV.CD.WD': 'FDI net inflows', 'ind.WB:NE.EXP.GNFS.CD': 'Exports of goods and services', 'ind.WB:FP.CPI.TOTL.ZG': 'Inflation (CPI)', 'ind.WB:SP.POP.TOTL': 'Population', 'ind.WB:SL.TLF.TOTL.IN': 'Labor force',
  'invest.indicators': 'Indicators (as published)', 'invest.zones': 'Published industrial parks and clusters', 'invest.noZones': 'No parks published for this province yet.',
  'invest.contact': 'Send a connection request to this locality', 'invest.guides': 'Official resources', 'invest.noData': 'no data yet',
  'invest.originalName': 'Original name', 'invest.unverified': 'unverified',
  'inq.title': 'Investment connection request', 'inq.target': 'To', 'inq.org': 'Organization / company', 'inq.country': 'Investor country',
  'inq.sector': 'Sector', 'inq.land': 'Land needed (ha)', 'inq.timeline': 'Expected timeline', 'inq.message': 'Your request',
  'inq.name': 'Contact person (optional)', 'inq.email': 'Contact email', 'inq.optional': 'optional',
  'inq.consent': 'I agree that Vietnam Map stores this request for up to 12 months and forwards it to the relevant local authority or management board. I can ask for deletion at any time.',
  'inq.privacy': 'We do not store IP addresses or phone numbers. Do not send confidential information through this form.',
  'inq.submit': 'Send request', 'inq.sending': 'Sending…', 'inq.done': 'Request received (ref. #{id}). We will forward it to the locality and reply by email.',
  'inq.err.message': 'Please write at least 10 characters', 'inq.err.contact_email': 'Invalid email', 'inq.err.consent': 'Consent is required',
  'inq.err.land_need_ha': 'Invalid hectares', 'inq.err.generic': 'Could not send: {msg}', 'inq.chooseCountry': '— Select —',
};

const zh: Dict = {
  'sector.label': '行业', 'sector.all': '全部行业', 'sector.unclassified': '未分类', 'sector.sourceGroup': '来源分组', 'invest.products': '按行业分的 OCOP 产品', 'invest.productsNote': '以下为 Vietnam Map 数据库中有来源的记录，并非该省全部产品；官方总数见上方指标。', 'invest.noProducts': '该省暂无 OCOP 产品记录。', 'invest.producer': '生产主体', 'invest.countProducts': '{n} 个产品', 'search.noPrecise': '暂无精确位置', 'econ.ocopProduct': 'OCOP 产品',
  'ptype.city': '{name}市', 'ptype.province': '{name}省',
  'route.from': '选择出发地…', 'route.searching': '正在规划路线…', 'route.alternates': '另有 {n} 条路线（浅色）', 'report.title': '地图反馈', 'report.done': '谢谢！编辑审核后才会显示。', 'report.kind': '反馈类型', 'report.k.report_issue': '报告地图错误（道路、路线有误…）', 'report.k.new_place': '添加缺少的地点', 'report.k.edit_place': '修改地点信息', 'report.k.close_place': '地点已关闭', 'report.name': '名称', 'report.category': '类别', 'report.c.amenity': '餐饮与便民设施', 'report.c.shop': '商店', 'report.c.tourism': '旅游与住宿', 'report.c.historic': '历史遗迹', 'report.c.craft': '手工艺村', 'report.c.office': '企业 / 办公', 'report.describe': '问题描述', 'report.note': '备注（选填）', 'report.cancel': '取消', 'report.submit': '提交反馈',
  'unit.sản phẩm': '个产品', 'unit.chủ thể': '个主体',
  'ind.OCOP-01': '三星 OCOP 产品', 'ind.OCOP-02': '四星 OCOP 产品', 'ind.OCOP-03': '五星 OCOP 产品', 'ind.OCOP-04': '有效 OCOP 产品（合计）', 'ind.OCOP-06': 'OCOP 生产主体（合计）', 'ind.OCOP-07': 'OCOP 生产主体：企业', 'ind.OCOP-08': 'OCOP 生产主体：合作社', 'ind.OCOP-09': 'OCOP 生产主体：生产单位和个体工商户', 'ind.OCOP-10': 'OCOP 生产主体：合作组',
  'brand': '越南地图',
  'nav.map': '地图', 'nav.invest': '投资者', 'nav.coverage': '数据覆盖',
  'lang.label': '语言', 'edition.label': '版本',
  'edition.vn-us': '越南 / 美国', 'edition.cn': '中国', 'edition.jp': '日本', 'edition.kr': '韩国',
  'common.close': '关闭', 'common.loading': '加载中…', 'common.loadFailed': '加载失败', 'common.directions': '路线',
  'common.source': '来源', 'common.terms': '使用条款', 'common.collected': '采集于', 'common.lastVerified': '最近核实',
  'common.asOf': '数据截至', 'common.back': '← 返回',
  'search.placeholder': '搜索地点、地址…', 'search.econHead': 'OCOP · 工业园区与工业集群',
  'search.none': '未找到结果。可点击地图选择位置，或告诉我们缺少的地点。',
  'layers.title': '经济数据图层', 'layers.ocop': 'OCOP 生产主体', 'layers.parks': '工业园区', 'layers.clusters': '工业集群',
  'layers.points': '{n} 个点', 'layers.noValid': '无有效产品', 'layers.operating': '运营中', 'layers.construction': '建设中',
  'layers.planned': '规划中', 'layers.inactive': '暂停 / 不明', 'layers.bPlanned': '规划边界', 'layers.bActual': '实际边界',
  'layers.note': '仅显示坐标足够精确且有来源的地点。省级统计请见“投资者”页面。',
  'layers.error': '无法加载 {name} 图层，请检查 API。',
  'v.official_verified': '官方核实', 'v.cross_checked': '已交叉核对', 'v.unverified': '未核实', 'v.rejected': '已剔除',
  'd.operating': '运营中', 'd.partially_operating': '部分运营', 'd.under_construction': '基础设施建设中',
  'd.established': '已设立', 'd.planned': '规划中（尚未设立）', 'd.inactive': '暂停 / 终止', 'd.unknown': '状态不明',
  'legal.planned': '规划', 'legal.established': '已设立', 'legal.expanded': '已扩建', 'legal.terminated': '已终止', 'legal.unknown': '不明',
  'op.operating': '运营中', 'op.under_construction': '基础设施建设中', 'op.partially_operating': '部分运营',
  'op.not_started': '尚未开工', 'op.suspended': '暂停', 'op.unknown': '不明',
  'cert.valid': '有效', 'cert.expired': '已过期', 'cert.revoked': '已撤销', 'cert.unknown': '不明',
  'et.enterprise': '企业', 'et.cooperative': '合作社', 'et.cooperative_group': '合作组', 'et.household_business': '个体工商户',
  'et.production_establishment': '生产单位', 'et.other': '其他',
  'st.industrial_park': '工业园区', 'st.export_processing_zone': '出口加工区', 'st.high_tech_park': '高新技术园区', 'st.economic_zone': '经济区',
  'st.general': '综合工业集群', 'st.craft_village': '手工艺村集群', 'st.agro_processing': '农产品加工集群', 'st.supporting_industry': '配套工业集群',
  'st.specialized': '专业工业集群', 'st.other': '其他',
  'b.planned_boundary': '规划边界', 'b.actual_boundary': '实际边界', 'b.unknown': '边界（类型不明）',
  'econ.ocopEntity': 'OCOP 生产主体', 'econ.address': '地址', 'econ.addressSource': '地址（来源原文）', 'econ.province': '省 / 市',
  'econ.taxId': '税号', 'econ.phone': '电话', 'econ.website': '网站', 'econ.location': '位置',
  'econ.noPoint': '暂无足够精确的坐标', 'econ.legal': '法律状态', 'econ.operating': '运营状态', 'econ.area': '面积',
  'econ.areaPlanned': '规划', 'econ.areaEstablished': '设立', 'econ.occupancy': '出租率', 'econ.developer': '基础设施开发商',
  'econ.boundary': '边界', 'econ.legalBasis': '依据', 'econ.effectiveFrom': '自 {d} 起生效', 'econ.decision': '决定',
  'econ.products': 'OCOP 产品（{n}）', 'econ.noProducts': '尚未录入产品。', 'econ.validUntil': '有效期至 {d}',
  'econ.verifyNote': '核实备注', 'econ.report': '报告错误', 'econ.inquire': '投资咨询',
  'econ.reportPrompt': '“{name}”的哪些信息有误？（请具体说明，如有来源请附上）', 'econ.reportThanks': '谢谢！您的反馈已进入审核队列。',
  'econ.localName': '名称（{lang}）来源：{source}',
  'place.verified': '✓ 已核实', 'place.hours': '营业时间', 'place.ocop': 'OCOP 产品', 'place.edit': '编辑 / 报错', 'place.add': '添加地点 / 报错',
  'place.lookup': '正在查询地址…', 'place.you': '您的位置',
  'invest.title': '对接越南地方投资机会',
  'invest.lead': '34 个省市概况：政府机构公布的指标，以及地图上已公开的工业园区和工业集群。所有数据均注明来源和更新日期。',
  'invest.search': '筛选省市…', 'invest.ocopEntities': 'OCOP 生产主体', 'invest.ocopValid': '有效 OCOP 产品', 'invest.ocop5': '五星 OCOP 产品',
  'invest.parks': '地图上的园区', 'invest.clusters': '地图上的集群', 'invest.open': '查看概况',
  'invest.aggregateNote': '指标为汇总统计，并非地点名单。',
  'invest.national': '越南宏观经济概览', 'invest.nationalNote': '世界银行发布的全国年度数据；括号内为数据年份。', 'invest.prevYear': '上一年',
  'invest.legacy.title': '经济社会统计（国家统计局）', 'invest.legacy.merged': '统计局仍按 2025 年 7 月 1 日前的行政区划发布数据。本省/市由以下原省份合并而成：{list}。各原省份数据分别列示，未加总。', 'invest.legacy.single': '统计局仍按 2025 年 7 月 1 日前的行政区划发布数据；本省/市未合并。', 'invest.legacy.note': '右侧年份为最新数据年份；“初步”/“估计”沿用来源标注。', 'invest.legacy.preliminary': '初步', 'invest.legacy.estimate': '估计', 'ind.NSO:V02.01:area': '面积', 'ind.NSO:V02.01:population': '年均人口', 'ind.NSO:V02.01:density': '人口密度', 'ind.NSO:V02.37': '15 岁及以上劳动力', 'ind.NSO:V02.55': '15 岁及以上受过培训的劳动者比例', 'ind.NSO:V02.58': '劳动生产率', 'ind.NSO:V02.63': '劳动年龄人口失业率', 'ind.NSO:V05.02': '新注册企业数', 'ind.NSO:V05.04': '在营企业数（12 月 31 日）', 'ind.NSO:V05.35': '企业职工月均收入', 'ind.NSO:V07.02': '工业生产指数', 'unit.Km2': '平方公里', 'unit.Nghìn người': '千人', 'unit.Người/km2': '人/平方公里', 'unit.%': '%', 'unit.Triệu đồng/lao động': '百万越南盾/劳动者', 'unit.Doanh nghiệp': '家企业', 'unit.Nghìn đồng': '千越南盾',
  'ind.WB:NY.GDP.MKTP.CD': '国内生产总值（现价）', 'ind.WB:NY.GDP.MKTP.KD.ZG': 'GDP 增长率', 'ind.WB:NY.GDP.PCAP.CD': '人均 GDP', 'ind.WB:BX.KLT.DINV.CD.WD': '外国直接投资净流入', 'ind.WB:NE.EXP.GNFS.CD': '货物和服务出口', 'ind.WB:FP.CPI.TOTL.ZG': '通货膨胀率（CPI）', 'ind.WB:SP.POP.TOTL': '人口', 'ind.WB:SL.TLF.TOTL.IN': '劳动力',
  'invest.indicators': '指标（按来源公布）', 'invest.zones': '已公开的工业园区和集群', 'invest.noZones': '该省暂无已公开的园区。',
  'invest.contact': '向该地方发送对接请求', 'invest.guides': '官方资源', 'invest.noData': '暂无数据',
  'invest.originalName': '原名', 'invest.unverified': '未核实',
  'inq.title': '投资对接请求', 'inq.target': '发送至', 'inq.org': '机构 / 公司', 'inq.country': '投资者所在国家/地区',
  'inq.sector': '行业', 'inq.land': '用地需求（公顷）', 'inq.timeline': '预计时间', 'inq.message': '请求内容',
  'inq.name': '联系人（选填）', 'inq.email': '联系邮箱', 'inq.optional': '选填',
  'inq.consent': '我同意 Vietnam Map 保存此请求最长 12 个月，并转交给当地相关主管部门或管理委员会。我可以随时要求删除。',
  'inq.privacy': '我们不保存 IP 地址或电话号码。请勿通过此表单发送机密信息。',
  'inq.submit': '发送请求', 'inq.sending': '发送中…', 'inq.done': '已收到请求（编号 #{id}）。我们将转交给当地并通过邮件回复。',
  'inq.err.message': '请至少填写 10 个字符', 'inq.err.contact_email': '邮箱无效', 'inq.err.consent': '需同意后才能发送',
  'inq.err.land_need_ha': '公顷数无效', 'inq.err.generic': '发送失败：{msg}', 'inq.chooseCountry': '— 请选择 —',
};

const ja: Dict = {
  'sector.label': '業種', 'sector.all': 'すべての業種', 'sector.unclassified': '業種未分類', 'sector.sourceGroup': '出典上の分類', 'invest.products': '業種別の OCOP 製品', 'invest.productsNote': 'Vietnam Map データベース内の出典付き記録であり、省内の全製品ではありません。公式の合計は上の指標をご覧ください。', 'invest.noProducts': 'この省の OCOP 製品の記録はまだありません。', 'invest.producer': '生産主体', 'invest.countProducts': '{n} 製品', 'search.noPrecise': '正確な位置なし', 'econ.ocopProduct': 'OCOP 製品',
  'ptype.city': '{name}市', 'ptype.province': '{name}省',
  'route.from': '出発地を選択…', 'route.searching': '経路を検索中…', 'route.alternates': 'ほかに {n} 経路（薄い色）', 'report.title': '地図へのフィードバック', 'report.done': 'ありがとうございます。編集者が確認した後に反映されます。', 'report.kind': '種類', 'report.k.report_issue': '地図の誤りを報告（道路・案内の誤りなど）', 'report.k.new_place': '不足している場所を追加', 'report.k.edit_place': '場所の情報を修正', 'report.k.close_place': '閉店・閉鎖した場所', 'report.name': '名称', 'report.category': 'カテゴリー', 'report.c.amenity': '飲食・生活施設', 'report.c.shop': '店舗', 'report.c.tourism': '観光・宿泊', 'report.c.historic': '史跡', 'report.c.craft': '伝統工芸村', 'report.c.office': '企業・オフィス', 'report.describe': '問題の内容', 'report.note': 'メモ（任意）', 'report.cancel': 'キャンセル', 'report.submit': '送信',
  'unit.sản phẩm': '製品', 'unit.chủ thể': '主体',
  'ind.OCOP-01': '3つ星 OCOP 製品', 'ind.OCOP-02': '4つ星 OCOP 製品', 'ind.OCOP-03': '5つ星 OCOP 製品', 'ind.OCOP-04': '有効な OCOP 製品（合計）', 'ind.OCOP-06': 'OCOP 生産主体（合計）', 'ind.OCOP-07': 'OCOP 生産主体：企業', 'ind.OCOP-08': 'OCOP 生産主体：協同組合', 'ind.OCOP-09': 'OCOP 生産主体：生産事業所・個人事業', 'ind.OCOP-10': 'OCOP 生産主体：協同グループ',
  'brand': 'ベトナムマップ',
  'nav.map': '地図', 'nav.invest': '投資家向け', 'nav.coverage': 'データ収録状況',
  'lang.label': '言語', 'edition.label': 'エディション',
  'edition.vn-us': 'ベトナム / 米国', 'edition.cn': '中国', 'edition.jp': '日本', 'edition.kr': '韓国',
  'common.close': '閉じる', 'common.loading': '読み込み中…', 'common.loadFailed': '読み込めませんでした', 'common.directions': '経路',
  'common.source': '出典', 'common.terms': '利用条件', 'common.collected': '収集日', 'common.lastVerified': '最終確認',
  'common.asOf': '時点', 'common.back': '← 戻る',
  'search.placeholder': '場所・住所を検索…', 'search.econHead': 'OCOP · 工業団地・工業クラスター',
  'search.none': '該当なし。地図をクリックして地点を選ぶか、不足している場所をお知らせください。',
  'layers.title': '経済データレイヤー', 'layers.ocop': 'OCOP 生産主体', 'layers.parks': '工業団地', 'layers.clusters': '工業クラスター',
  'layers.points': '{n} 地点', 'layers.noValid': '有効な製品なし', 'layers.operating': '稼働中', 'layers.construction': '建設中',
  'layers.planned': '計画', 'layers.inactive': '停止 / 不明', 'layers.bPlanned': '計画境界', 'layers.bActual': '実際の境界',
  'layers.note': '十分に正確な座標と出典がある地点のみ表示します。省別統計は「投資家向け」ページをご覧ください。',
  'layers.error': '{name} レイヤーを読み込めません。API を確認してください。',
  'v.official_verified': '公式確認済み', 'v.cross_checked': '照合済み', 'v.unverified': '未確認', 'v.rejected': '除外',
  'd.operating': '稼働中', 'd.partially_operating': '一部稼働', 'd.under_construction': 'インフラ建設中',
  'd.established': '設立済み', 'd.planned': '計画（未設立）', 'd.inactive': '停止 / 終了', 'd.unknown': '状況不明',
  'legal.planned': '計画', 'legal.established': '設立済み', 'legal.expanded': '拡張済み', 'legal.terminated': '終了', 'legal.unknown': '不明',
  'op.operating': '稼働中', 'op.under_construction': 'インフラ建設中', 'op.partially_operating': '一部稼働',
  'op.not_started': '未着手', 'op.suspended': '停止中', 'op.unknown': '不明',
  'cert.valid': '有効', 'cert.expired': '期限切れ', 'cert.revoked': '取消', 'cert.unknown': '不明',
  'et.enterprise': '企業', 'et.cooperative': '協同組合', 'et.cooperative_group': '協同グループ', 'et.household_business': '個人事業',
  'et.production_establishment': '生産事業所', 'et.other': 'その他',
  'st.industrial_park': '工業団地', 'st.export_processing_zone': '輸出加工区', 'st.high_tech_park': 'ハイテクパーク', 'st.economic_zone': '経済区',
  'st.general': '総合工業クラスター', 'st.craft_village': '伝統工芸村クラスター', 'st.agro_processing': '農産物加工クラスター', 'st.supporting_industry': '裾野産業クラスター',
  'st.specialized': '専門工業クラスター', 'st.other': 'その他',
  'b.planned_boundary': '計画境界', 'b.actual_boundary': '実際の境界', 'b.unknown': '境界（種別不明）',
  'econ.ocopEntity': 'OCOP 生産主体', 'econ.address': '住所', 'econ.addressSource': '住所（出典の表記）', 'econ.province': '省・市',
  'econ.taxId': '税番号', 'econ.phone': '電話', 'econ.website': 'ウェブサイト', 'econ.location': '位置',
  'econ.noPoint': 'マーカーを置けるほど正確な座標がありません', 'econ.legal': '法的状況', 'econ.operating': '稼働状況', 'econ.area': '面積',
  'econ.areaPlanned': '計画', 'econ.areaEstablished': '設立', 'econ.occupancy': '入居率', 'econ.developer': 'インフラ開発事業者',
  'econ.boundary': '境界', 'econ.legalBasis': '根拠', 'econ.effectiveFrom': '{d} から施行', 'econ.decision': '決定',
  'econ.products': 'OCOP 製品（{n}）', 'econ.noProducts': '製品は未登録です。', 'econ.validUntil': '{d} まで有効',
  'econ.verifyNote': '確認メモ', 'econ.report': '誤りを報告', 'econ.inquire': '投資の問い合わせ',
  'econ.reportPrompt': '「{name}」のどの情報が誤っていますか？（具体的に、可能なら出典も）', 'econ.reportThanks': 'ありがとうございます。審査キューに追加しました。',
  'econ.localName': '名称（{lang}）出典：{source}',
  'place.verified': '✓ 確認済み', 'place.hours': '営業時間', 'place.ocop': 'OCOP 製品', 'place.edit': '編集 / 報告', 'place.add': '場所を追加 / 報告',
  'place.lookup': '住所を検索中…', 'place.you': '現在地',
  'invest.title': 'ベトナムの地方と投資をつなぐ',
  'invest.lead': '34 の省・市のプロフィール：政府機関が公表した指標と、地図で公開されている工業団地・工業クラスター。すべての数値に出典と更新日を表示します。',
  'invest.search': '省・市を絞り込み…', 'invest.ocopEntities': 'OCOP 生産主体', 'invest.ocopValid': '有効な OCOP 製品', 'invest.ocop5': '5 つ星 OCOP 製品',
  'invest.parks': '地図上の工業団地', 'invest.clusters': '地図上のクラスター', 'invest.open': 'プロフィールを見る',
  'invest.aggregateNote': '指標は集計統計であり、地点の一覧ではありません。',
  'invest.national': 'ベトナムのマクロ経済指標', 'invest.nationalNote': '世界銀行による国全体の年次データ。括弧内はデータの年です。', 'invest.prevYear': '前年',
  'invest.legacy.title': '経済・社会統計（国家統計局）', 'invest.legacy.merged': '統計局は現在も 2025 年 7 月 1 日以前の行政区画で公表しています。この省・市は次の旧省から構成されています：{list}。旧省ごとに個別に表示し、合算していません。', 'invest.legacy.single': '統計局は現在も 2025 年 7 月 1 日以前の行政区画で公表しています。この省・市は再編されていません。', 'invest.legacy.note': '右側の年は最新のデータ年です。「速報」「推計」は出典の表記に従います。', 'invest.legacy.preliminary': '速報', 'invest.legacy.estimate': '推計', 'ind.NSO:V02.01:area': '面積', 'ind.NSO:V02.01:population': '年平均人口', 'ind.NSO:V02.01:density': '人口密度', 'ind.NSO:V02.37': '15 歳以上の労働力人口', 'ind.NSO:V02.55': '15 歳以上の訓練を受けた労働者の割合', 'ind.NSO:V02.58': '労働生産性', 'ind.NSO:V02.63': '生産年齢人口の失業率', 'ind.NSO:V05.02': '新規登録企業数', 'ind.NSO:V05.04': '稼働中の企業数（12 月 31 日時点）', 'ind.NSO:V05.35': '企業従業員の平均月収', 'ind.NSO:V07.02': '鉱工業生産指数', 'unit.Km2': 'km²', 'unit.Nghìn người': '千人', 'unit.Người/km2': '人/km²', 'unit.%': '%', 'unit.Triệu đồng/lao động': '百万ドン/労働者', 'unit.Doanh nghiệp': '社', 'unit.Nghìn đồng': '千ドン',
  'ind.WB:NY.GDP.MKTP.CD': 'GDP（名目）', 'ind.WB:NY.GDP.MKTP.KD.ZG': 'GDP 成長率', 'ind.WB:NY.GDP.PCAP.CD': '1人当たり GDP', 'ind.WB:BX.KLT.DINV.CD.WD': '海外直接投資（純流入）', 'ind.WB:NE.EXP.GNFS.CD': '財・サービスの輸出', 'ind.WB:FP.CPI.TOTL.ZG': 'インフレ率（CPI）', 'ind.WB:SP.POP.TOTL': '人口', 'ind.WB:SL.TLF.TOTL.IN': '労働力人口',
  'invest.indicators': '指標（公表値）', 'invest.zones': '公開済みの工業団地・クラスター', 'invest.noZones': 'この省で公開済みの団地はまだありません。',
  'invest.contact': 'この地方に連絡リクエストを送る', 'invest.guides': '公式情報', 'invest.noData': 'データなし',
  'invest.originalName': '原語名', 'invest.unverified': '未確認',
  'inq.title': '投資マッチングのリクエスト', 'inq.target': '送信先', 'inq.org': '組織・企業名', 'inq.country': '投資家の国・地域',
  'inq.sector': '業種', 'inq.land': '必要な用地（ha）', 'inq.timeline': '予定時期', 'inq.message': 'リクエスト内容',
  'inq.name': '担当者名（任意）', 'inq.email': '連絡先メール', 'inq.optional': '任意',
  'inq.consent': 'Vietnam Map がこのリクエストを最長 12 か月保存し、地方の関係機関または管理委員会へ転送することに同意します。いつでも削除を依頼できます。',
  'inq.privacy': 'IP アドレスや電話番号は保存しません。機密情報はこのフォームで送らないでください。',
  'inq.submit': '送信', 'inq.sending': '送信中…', 'inq.done': 'リクエストを受け付けました（番号 #{id}）。地方へ転送し、メールでご連絡します。',
  'inq.err.message': '10 文字以上入力してください', 'inq.err.contact_email': 'メールアドレスが無効です', 'inq.err.consent': '同意が必要です',
  'inq.err.land_need_ha': 'ヘクタールの値が無効です', 'inq.err.generic': '送信できませんでした：{msg}', 'inq.chooseCountry': '— 選択 —',
};

const ko: Dict = {
  'sector.label': '업종', 'sector.all': '전체 업종', 'sector.unclassified': '업종 미분류', 'sector.sourceGroup': '출처상 분류', 'invest.products': '업종별 OCOP 제품', 'invest.productsNote': 'Vietnam Map 데이터베이스에 출처와 함께 수록된 기록이며 해당 성의 전체 제품은 아닙니다. 공식 합계는 위 지표를 참고하세요.', 'invest.noProducts': '이 성의 OCOP 제품 기록이 아직 없습니다.', 'invest.producer': '생산 주체', 'invest.countProducts': '제품 {n}개', 'search.noPrecise': '정확한 위치 없음', 'econ.ocopProduct': 'OCOP 제품',
  'ptype.city': '{name} 시', 'ptype.province': '{name} 성',
  'route.from': '출발지 선택…', 'route.searching': '경로 찾는 중…', 'route.alternates': '다른 경로 {n}개(연한 색)', 'report.title': '지도 피드백', 'report.done': '감사합니다! 편집자가 검토한 후 반영됩니다.', 'report.kind': '피드백 유형', 'report.k.report_issue': '지도 오류 신고(도로, 잘못된 안내 등)', 'report.k.new_place': '누락된 장소 추가', 'report.k.edit_place': '장소 정보 수정', 'report.k.close_place': '폐업한 장소', 'report.name': '이름', 'report.category': '분류', 'report.c.amenity': '음식점·편의시설', 'report.c.shop': '상점', 'report.c.tourism': '관광·숙박', 'report.c.historic': '유적지', 'report.c.craft': '공예 마을', 'report.c.office': '기업·사무실', 'report.describe': '문제 설명', 'report.note': '메모(선택)', 'report.cancel': '취소', 'report.submit': '피드백 보내기',
  'unit.sản phẩm': '개 제품', 'unit.chủ thể': '개 주체',
  'ind.OCOP-01': '3성 OCOP 제품', 'ind.OCOP-02': '4성 OCOP 제품', 'ind.OCOP-03': '5성 OCOP 제품', 'ind.OCOP-04': '유효 OCOP 제품(합계)', 'ind.OCOP-06': 'OCOP 생산 주체(합계)', 'ind.OCOP-07': 'OCOP 생산 주체: 기업', 'ind.OCOP-08': 'OCOP 생산 주체: 협동조합', 'ind.OCOP-09': 'OCOP 생산 주체: 생산시설·개인사업자', 'ind.OCOP-10': 'OCOP 생산 주체: 협동조',
  'brand': '베트남 맵',
  'nav.map': '지도', 'nav.invest': '투자자', 'nav.coverage': '데이터 현황',
  'lang.label': '언어', 'edition.label': '에디션',
  'edition.vn-us': '베트남 / 미국', 'edition.cn': '중국', 'edition.jp': '일본', 'edition.kr': '한국',
  'common.close': '닫기', 'common.loading': '불러오는 중…', 'common.loadFailed': '불러오지 못했습니다', 'common.directions': '길찾기',
  'common.source': '출처', 'common.terms': '이용 조건', 'common.collected': '수집일', 'common.lastVerified': '최근 확인',
  'common.asOf': '기준', 'common.back': '← 뒤로',
  'search.placeholder': '장소, 주소 검색…', 'search.econHead': 'OCOP · 산업단지 및 산업클러스터',
  'search.none': '검색 결과가 없습니다. 지도를 클릭해 지점을 선택하거나 누락된 장소를 알려 주세요.',
  'layers.title': '경제 데이터 레이어', 'layers.ocop': 'OCOP 생산 주체', 'layers.parks': '산업단지', 'layers.clusters': '산업클러스터',
  'layers.points': '{n}개 지점', 'layers.noValid': '유효 제품 없음', 'layers.operating': '운영 중', 'layers.construction': '건설 중',
  'layers.planned': '계획', 'layers.inactive': '중단 / 미확인', 'layers.bPlanned': '계획 경계', 'layers.bActual': '실제 경계',
  'layers.note': '좌표가 충분히 정확하고 출처가 있는 장소만 표시합니다. 성별 통계는 ‘투자자’ 페이지에서 확인하세요.',
  'layers.error': '{name} 레이어를 불러오지 못했습니다. API를 확인하세요.',
  'v.official_verified': '공식 확인', 'v.cross_checked': '교차 확인', 'v.unverified': '미확인', 'v.rejected': '제외',
  'd.operating': '운영 중', 'd.partially_operating': '일부 운영', 'd.under_construction': '기반시설 건설 중',
  'd.established': '설립됨', 'd.planned': '계획(미설립)', 'd.inactive': '중단 / 종료', 'd.unknown': '상태 미확인',
  'legal.planned': '계획', 'legal.established': '설립됨', 'legal.expanded': '확장됨', 'legal.terminated': '종료됨', 'legal.unknown': '미확인',
  'op.operating': '운영 중', 'op.under_construction': '기반시설 건설 중', 'op.partially_operating': '일부 운영',
  'op.not_started': '미착수', 'op.suspended': '중단', 'op.unknown': '미확인',
  'cert.valid': '유효', 'cert.expired': '만료', 'cert.revoked': '취소', 'cert.unknown': '미확인',
  'et.enterprise': '기업', 'et.cooperative': '협동조합', 'et.cooperative_group': '협동조', 'et.household_business': '개인사업자',
  'et.production_establishment': '생산시설', 'et.other': '기타',
  'st.industrial_park': '산업단지', 'st.export_processing_zone': '수출가공구', 'st.high_tech_park': '첨단기술단지', 'st.economic_zone': '경제구역',
  'st.general': '종합 산업클러스터', 'st.craft_village': '공예마을 클러스터', 'st.agro_processing': '농산물 가공 클러스터', 'st.supporting_industry': '부품소재 산업클러스터',
  'st.specialized': '전문 산업클러스터', 'st.other': '기타',
  'b.planned_boundary': '계획 경계', 'b.actual_boundary': '실제 경계', 'b.unknown': '경계(유형 미확인)',
  'econ.ocopEntity': 'OCOP 생산 주체', 'econ.address': '주소', 'econ.addressSource': '주소(출처 표기)', 'econ.province': '성 / 시',
  'econ.taxId': '사업자 세금번호', 'econ.phone': '전화', 'econ.website': '웹사이트', 'econ.location': '위치',
  'econ.noPoint': '표시할 만큼 정확한 좌표가 없습니다', 'econ.legal': '법적 상태', 'econ.operating': '운영 상태', 'econ.area': '면적',
  'econ.areaPlanned': '계획', 'econ.areaEstablished': '설립', 'econ.occupancy': '입주율', 'econ.developer': '기반시설 개발사',
  'econ.boundary': '경계', 'econ.legalBasis': '근거', 'econ.effectiveFrom': '{d}부터 시행', 'econ.decision': '결정',
  'econ.products': 'OCOP 제품 ({n})', 'econ.noProducts': '등록된 제품이 없습니다.', 'econ.validUntil': '{d}까지 유효',
  'econ.verifyNote': '확인 메모', 'econ.report': '오류 신고', 'econ.inquire': '투자 문의',
  'econ.reportPrompt': '"{name}"의 어떤 정보가 틀렸나요? (구체적으로, 가능하면 출처와 함께)', 'econ.reportThanks': '감사합니다! 검토 대기열에 추가되었습니다.',
  'econ.localName': '이름({lang}) 출처: {source}',
  'place.verified': '✓ 확인됨', 'place.hours': '영업시간', 'place.ocop': 'OCOP 제품', 'place.edit': '수정 / 신고', 'place.add': '장소 추가 / 신고',
  'place.lookup': '주소 찾는 중…', 'place.you': '내 위치',
  'invest.title': '베트남 지방과 투자를 연결합니다',
  'invest.lead': '34개 성·시 프로필: 정부 기관이 공표한 지표와 지도에 공개된 산업단지·산업클러스터. 모든 수치에 출처와 업데이트 날짜를 표시합니다.',
  'invest.search': '성·시 필터…', 'invest.ocopEntities': 'OCOP 생산 주체', 'invest.ocopValid': '유효 OCOP 제품', 'invest.ocop5': '5성 OCOP 제품',
  'invest.parks': '지도상의 산업단지', 'invest.clusters': '지도상의 클러스터', 'invest.open': '프로필 보기',
  'invest.aggregateNote': '지표는 집계 통계이며 장소 목록이 아닙니다.',
  'invest.national': '베트남 거시경제 지표', 'invest.nationalNote': '세계은행의 국가 단위 연간 수치이며, 괄호 안은 자료 연도입니다.', 'invest.prevYear': '전년',
  'invest.legacy.title': '경제·사회 통계(국가통계청)', 'invest.legacy.merged': '통계청은 아직 2025년 7월 1일 이전 행정구역 기준으로 공표합니다. 이 성·시는 다음 옛 성이 합쳐져 구성되었습니다: {list}. 옛 성별로 따로 표시하며 합산하지 않았습니다.', 'invest.legacy.single': '통계청은 아직 2025년 7월 1일 이전 행정구역 기준으로 공표합니다. 이 성·시는 통합되지 않았습니다.', 'invest.legacy.note': '오른쪽 연도는 최신 자료 연도이며, "잠정"/"추정"은 출처 표기를 따릅니다.', 'invest.legacy.preliminary': '잠정', 'invest.legacy.estimate': '추정', 'ind.NSO:V02.01:area': '면적', 'ind.NSO:V02.01:population': '연평균 인구', 'ind.NSO:V02.01:density': '인구 밀도', 'ind.NSO:V02.37': '15세 이상 경제활동인구', 'ind.NSO:V02.55': '15세 이상 훈련받은 근로자 비율', 'ind.NSO:V02.58': '노동생산성', 'ind.NSO:V02.63': '생산가능인구 실업률', 'ind.NSO:V05.02': '신규 등록 기업 수', 'ind.NSO:V05.04': '영업 중인 기업 수(12월 31일 기준)', 'ind.NSO:V05.35': '기업 근로자 월평균 소득', 'ind.NSO:V07.02': '산업생산지수', 'unit.Km2': 'km²', 'unit.Nghìn người': '천 명', 'unit.Người/km2': '명/km²', 'unit.%': '%', 'unit.Triệu đồng/lao động': '백만 동/근로자', 'unit.Doanh nghiệp': '개 기업', 'unit.Nghìn đồng': '천 동',
  'ind.WB:NY.GDP.MKTP.CD': 'GDP(명목)', 'ind.WB:NY.GDP.MKTP.KD.ZG': 'GDP 성장률', 'ind.WB:NY.GDP.PCAP.CD': '1인당 GDP', 'ind.WB:BX.KLT.DINV.CD.WD': '외국인직접투자 순유입', 'ind.WB:NE.EXP.GNFS.CD': '재화 및 서비스 수출', 'ind.WB:FP.CPI.TOTL.ZG': '물가상승률(CPI)', 'ind.WB:SP.POP.TOTL': '인구', 'ind.WB:SL.TLF.TOTL.IN': '경제활동인구',
  'invest.indicators': '지표(공표 기준)', 'invest.zones': '공개된 산업단지·클러스터', 'invest.noZones': '이 성에 공개된 산업단지가 아직 없습니다.',
  'invest.contact': '이 지방에 연결 요청 보내기', 'invest.guides': '공식 자료', 'invest.noData': '데이터 없음',
  'invest.originalName': '원어 이름', 'invest.unverified': '미확인',
  'inq.title': '투자 연결 요청', 'inq.target': '받는 곳', 'inq.org': '기관 / 회사', 'inq.country': '투자자 국가',
  'inq.sector': '업종', 'inq.land': '필요 부지(ha)', 'inq.timeline': '예정 시기', 'inq.message': '요청 내용',
  'inq.name': '담당자(선택)', 'inq.email': '연락 이메일', 'inq.optional': '선택',
  'inq.consent': 'Vietnam Map이 이 요청을 최대 12개월 보관하고 지방의 관련 기관 또는 관리위원회에 전달하는 데 동의합니다. 언제든지 삭제를 요청할 수 있습니다.',
  'inq.privacy': 'IP 주소나 전화번호는 저장하지 않습니다. 이 양식으로 기밀 정보를 보내지 마세요.',
  'inq.submit': '요청 보내기', 'inq.sending': '보내는 중…', 'inq.done': '요청이 접수되었습니다(번호 #{id}). 지방에 전달한 뒤 이메일로 회신드립니다.',
  'inq.err.message': '10자 이상 입력하세요', 'inq.err.contact_email': '이메일이 올바르지 않습니다', 'inq.err.consent': '동의가 필요합니다',
  'inq.err.land_need_ha': '헥타르 값이 올바르지 않습니다', 'inq.err.generic': '보내지 못했습니다: {msg}', 'inq.chooseCountry': '— 선택 —',
};

export const DICTS: Record<Lang, Dict> = {
  vi: { ...vi, ...BIZ_DICTS.vi }, en: { ...en, ...BIZ_DICTS.en }, zh: { ...zh, ...BIZ_DICTS.zh }, ja: { ...ja, ...BIZ_DICTS.ja }, ko: { ...ko, ...BIZ_DICTS.ko },
};
export const LANG_NAME: Record<Lang, string> = { vi: 'Tiếng Việt', en: 'English', zh: '中文（简体）', ja: '日本語', ko: '한국어' };

// ───────────── Trạng thái phiên bản / ngôn ngữ ─────────────

const store = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const save = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* chế độ riêng tư */ } };

function initialEdition(): EditionId {
  const q = new URLSearchParams(window.location.search).get('edition');
  if (isEdition(q)) { save('vnmap.edition', q); return q; }
  const built = import.meta.env.VITE_EDITION;
  if (isEdition(built)) return built;
  const s = store('vnmap.edition');
  return isEdition(s) ? s : 'vn-us';
}

function initialLang(ed: Edition): Lang {
  const q = new URLSearchParams(window.location.search).get('lang');
  if (isLang(q) && ed.langs.includes(q)) { save('vnmap.lang', q); return q; }
  const s = store('vnmap.lang');
  return isLang(s) && ed.langs.includes(s) ? s : ed.defaultLang;
}

let edition: EditionId = initialEdition();
let lang: Lang = initialLang(EDITIONS[edition]);
const listeners = new Set<() => void>();
let snapshot = { edition, lang };
const emit = () => { snapshot = { edition, lang }; document.documentElement.lang = lang === 'zh' ? 'zh-CN' : lang; listeners.forEach((l) => l()); };
document.documentElement.lang = lang === 'zh' ? 'zh-CN' : lang;

export function setLang(l: Lang) { if (EDITIONS[edition].langs.includes(l)) { lang = l; save('vnmap.lang', l); emit(); } }
export function setEdition(e: EditionId) {
  edition = e; save('vnmap.edition', e);
  if (!EDITIONS[e].langs.includes(lang)) lang = EDITIONS[e].defaultLang;
  emit();
}

export function translate(l: Lang, key: string, vars?: Record<string, string | number>): string {
  const s = DICTS[l][key] ?? DICTS.en[key] ?? DICTS.vi[key] ?? key;
  return vars ? s.replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? '')) : s;
}

export function useI18n() {
  const s = useSyncExternalStore((cb) => { listeners.add(cb); return () => listeners.delete(cb); }, () => snapshot);
  const ed = EDITIONS[s.edition];
  const locale = s.lang === 'vi' ? 'vi-VN' : s.lang === 'en' ? ed.locale.startsWith('en') ? ed.locale : 'en-US' : ed.locale;
  return {
    edition: ed, lang: s.lang,
    t: (key: string, vars?: Record<string, string | number>) => translate(s.lang, key, vars),
    /** Nhãn của một giá trị liệt kê, vd tl('d', 'operating'). */
    tl: (group: string, value: string | null | undefined) => (value ? translate(s.lang, `${group}.${value}`) : '—'),
    /** Đơn vị nguồn ghi (vd "sản phẩm") → nhãn dịch nếu có. */
    unit: (u: string | null | undefined) => (u ? (s.lang !== 'vi' && DICTS[s.lang][`unit.${u}`]) || u : ''),
    /** Tên chỉ tiêu: nhãn dịch theo mã nếu có, không thì giữ đúng tên nguồn công bố. */
    indicator: (code: string, sourceName: string) => ((s.lang !== 'vi' || code.startsWith('WB:')) && DICTS[s.lang][`ind.${code}`]) || sourceName,
    /** Số lớn dạng rút gọn theo ngôn ngữ (vd 514,7 tỷ / 5147億 / 5,147억). */
    compact: (n: number) => new Intl.NumberFormat(locale, { notation: 'compact', maximumSignificantDigits: 4 }).format(n),
    num: (n: number | null | undefined, unit = '') => (n === null || n === undefined ? '—' : `${Number(n).toLocaleString(locale)}${unit}`),
    date: (d: string | null | undefined) => (d ? new Date(d).toLocaleDateString(locale) : '—'),
    country: (code: string) => { try { return new Intl.DisplayNames([locale], { type: 'region' }).of(code) ?? code; } catch { return code; } },
  };
}

/** Thêm edition/lang vào URL API để máy chủ trả tên đa ngữ đúng phiên bản. */
export function i18nQuery(): string {
  return `edition=${encodeURIComponent(snapshot.edition)}&lang=${encodeURIComponent(snapshot.lang)}`;
}
