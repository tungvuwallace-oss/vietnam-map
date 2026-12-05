// Chỉ dùng cho test: tạo file XLSX tối giản (1 sheet, chuỗi dùng chung, có thể có công thức).
import { zipSync, strToU8 } from 'fflate';

export type TestCell = string | number | null | { f: string; v?: string | number };

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const col = (i: number) => { let s = ''; i++; while (i > 0) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; };

export function makeXlsx(rows: TestCell[][], sheetName = 'Sheet1'): Uint8Array {
  const shared: string[] = [];
  const si = (s: string) => { let i = shared.indexOf(s); if (i < 0) { i = shared.length; shared.push(s); } return i; };
  const body = rows.map((r, ri) => `<row r="${ri + 1}">${r.map((c, ci) => {
    const ref = `${col(ci)}${ri + 1}`;
    if (c === null || c === undefined) return '';
    if (typeof c === 'number') return `<c r="${ref}"><v>${c}</v></c>`;
    if (typeof c === 'string') return `<c r="${ref}" t="s"><v>${si(c)}</v></c>`;
    return `<c r="${ref}"><f>${esc(c.f.replace(/^=/, ''))}</f>${c.v !== undefined ? `<v>${c.v}</v>` : ''}</c>`;
  }).join('')}</row>`).join('');
  return zipSync({
    '[Content_Types].xml': strToU8('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>'),
    'xl/workbook.xml': strToU8(`<?xml version="1.0"?><workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${esc(sheetName)}" sheetId="1" r:id="rId1"/></sheets></workbook>`),
    'xl/_rels/workbook.xml.rels': strToU8('<?xml version="1.0"?><Relationships><Relationship Id="rId1" Type="worksheet" Target="worksheets/sheet1.xml"/></Relationships>'),
    'xl/sharedStrings.xml': strToU8(`<?xml version="1.0"?><sst>${shared.map((s) => `<si><t xml:space="preserve">${esc(s)}</t></si>`).join('')}</sst>`),
    'xl/worksheets/sheet1.xml': strToU8(`<?xml version="1.0"?><worksheet><sheetData>${body}</sheetData></worksheet>`),
  });
}

/** Bảng OCOP kiểu Thanh Hoá — dữ liệu GIẢ LẬP (tên có chữ TEST). Ngày QĐ dạng số Excel (45191 = 22/09/2023). */
export function thanhHoaSample(): Uint8Array {
  return makeXlsx([
    ['TỔNG HỢP DỮ LIỆU SẢN PHẨM OCOP TỈNH TEST'],
    ['(Tính đến 31/7/2026)'],
    [],
    ['TT', 'Tên Sản Phẩm', 'Quyết định', 'Số QĐ', 'Ngày QĐ', 'Năm hết hạn', 'Đơn vị ban hành', 'Xếp hạng', 'Nhóm', 'Tên chủ thể', 'Loại hình', 'Người đại diện', 'Điện thoại', 'Xã, Phường'],
    ['I. SẢN PHẨM CÒN THỜI HẠN'],
    [1, 'Chả TEST', { f: '=D6&" ngày "&TEXT(E6,"dd/mm/yyyy")' }, '1/QĐ-TEST', 45191, 2026, 'UBND TEST', '3 sao', 'Nhóm thực phẩm', 'Hộ kinh doanh TEST A', 'Hộ SXKD', 'Người TEST A', '0900 000 001', 'Phường TEST'],
    [2, 'Rượu TEST', null, '2/QĐ-TEST', 46178, { f: '=YEAR(E7)+3' }, 'UBND tỉnh', '4 sao', 'Nhóm đồ uống', 'HTX TEST B', 'Hợp tác xã', 'Người TEST B', '0900 000 002', 'Xã TEST'],
    [3, 'Bánh TEST', null, '3/QĐ-TEST', 45191, 2026, 'UBND TEST', '3 sao', 'Nhóm thực phẩm', 'Hộ kinh doanh TEST A', 'Hộ SXKD', 'Người TEST A', '0900 000 001', 'Phường TEST'],
    [4, 'Cây cảnh TEST', null, '4/QĐ-TEST', 45191, 2030, 'UBND TEST', '3 sao', 'Nhóm sinh vật cảnh', 'Tổ hợp tác TEST C', 'Tổ hợp tác', null, null, 'Xã TEST'],
  ], 'Tổng hợp OCOP');
}
