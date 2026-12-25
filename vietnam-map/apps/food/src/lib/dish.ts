import { removeDiacritics } from '@vnmap/core';

// Món đặc trưng đọc từ chính tên quán ("Phở Hòa Pasteur" → Phở). Cụm dài đứng trước cụm ngắn.
// Tên quán không nói món gì thì để trống, không đoán.
const DISHES = `Bún đậu mắm tôm|Bún thịt nướng|Hủ tiếu Nam Vang|Cơm gà Hải Nam|Bò kho|Bún bò Huế|Bún bò|Bún đậu|Bún chả cá|Bún chả|Bún riêu|Bún mắm|Bún cá|Bún ngan|Bún ốc|Bún thang|Bún quậy
Bánh mì chảo|Bánh mì|Bánh canh|Bánh cuốn|Bánh xèo|Bánh khọt|Bánh căn|Bánh bèo|Bánh tráng|Bánh ướt|Bánh bao|Bánh flan|Bánh kem|Bánh đa cua|Bánh đa|Bánh tôm|Mì Quảng|Mì cay|Mì vịt tiềm|Cao lầu
Hủ tiếu|Hoành thánh|Miến lươn|Miến gà|Phở gà|Phở bò|Phở|Cơm tấm|Cơm gà|Cơm niêu|Cơm thố|Cơm hến|Cơm cháy|Cháo lòng|Cháo vịt|Cháo ếch|Cháo|Xôi gà|Xôi|Lẩu dê|Lẩu bò|Lẩu cá|Lẩu gà|Lẩu mắm|Lẩu cua|Lẩu ếch|Lẩu
Bò tơ|Bò né|Bò lá lốt|Bò bía|Phá lấu|Gỏi cuốn|Nem nướng|Nem lụi|Nem chua rán|Chả cá|Chả giò|Vịt quay|Heo quay|Gà nướng|Gà rán|Cà ri|Ốc|Sushi|Ramen|Udon|Dimsum|Pizza|Burger|Kebab|Tokbokki|Kimbap|Steak|Beefsteak
Trà sữa|Trà chanh|Trà đào|Cà phê muối|Cà phê|Cafe|Coffee|Sinh tố|Nước mía|Kem|Chè|Sữa chua|Tàu hũ|Hải sản|Món chay|Cơm chay|Buffet chay|BBQ|Bia`.split(/[|\n]/);
const SAME: Record<string, string> = { Cafe: 'Cà phê', Coffee: 'Cà phê', Beefsteak: 'Steak' };
const wrap = (s: string) => ` ${s.normalize('NFC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `;
/** Dùng cho tên có dấu: "mỳ" = "mì", và đặt dấu kiểu nào cũng khớp. */
const tone = (s: string) => wrap(s).replace(/mỳ/g, 'mì').replace(/tíu/g, 'tiếu');
const LIST = DISHES.map((d) => ({ label: SAME[d] ?? d, marked: tone(d), plain: wrap(removeDiacritics(d)) }));
// Bỏ dấu thì trùng với chữ khác nên không nhận khi tên quán viết không dấu
const RISKY = new Set([' che ', ' oc ', ' kem ', ' chao ', ' lau ', ' bia ', ' xoi ']);

export function dishOf(name: string): string {
  const marked = tone(name), has = removeDiacritics(name) !== name.normalize('NFC');
  for (const d of LIST) if (marked.includes(d.marked) || (!has && !RISKY.has(d.plain) && marked.includes(d.plain))) return d.label;
  return '';
}
