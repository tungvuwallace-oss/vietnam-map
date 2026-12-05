// Nhãn tiếng Việt cho loại địa điểm (category/subcategory từ pipeline/osm2pgsql/vietnam.lua).

const CATEGORY: Record<string, string> = {
  amenity: 'Tiện ích', shop: 'Cửa hàng', tourism: 'Du lịch', historic: 'Di tích', craft: 'Làng nghề, thủ công',
  office: 'Văn phòng, doanh nghiệp', leisure: 'Vui chơi, giải trí', healthcare: 'Y tế', industrial: 'Công nghiệp',
  man_made: 'Công trình', place_of_worship: 'Nơi thờ tự',
};

const SUB: Record<string, string> = {
  restaurant: 'Nhà hàng', cafe: 'Quán cà phê', fast_food: 'Đồ ăn nhanh', bar: 'Quán bar', pub: 'Quán nhậu',
  bank: 'Ngân hàng', atm: 'ATM', fuel: 'Cây xăng', hospital: 'Bệnh viện', clinic: 'Phòng khám', pharmacy: 'Nhà thuốc',
  school: 'Trường học', university: 'Trường đại học', kindergarten: 'Mầm non', police: 'Công an', post_office: 'Bưu điện',
  marketplace: 'Chợ', place_of_worship: 'Nơi thờ tự', parking: 'Bãi đỗ xe', toilets: 'Nhà vệ sinh', townhall: 'UBND',
  supermarket: 'Siêu thị', convenience: 'Cửa hàng tiện lợi', clothes: 'Quần áo', mobile_phone: 'Điện thoại',
  hotel: 'Khách sạn', guest_house: 'Nhà nghỉ', hostel: 'Hostel', motel: 'Nhà nghỉ', attraction: 'Điểm tham quan',
  museum: 'Bảo tàng', viewpoint: 'Điểm ngắm cảnh', monument: 'Đài tưởng niệm', memorial: 'Đài tưởng niệm',
  temple: 'Đền, chùa', park: 'Công viên', company: 'Công ty', government: 'Cơ quan nhà nước',
};

export function categoryLabel(category: string, subcategory?: string | null): string {
  if (subcategory && SUB[subcategory]) return SUB[subcategory]!;
  return CATEGORY[category] ?? category;
}
