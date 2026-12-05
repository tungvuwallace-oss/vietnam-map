// Phương tiện và cách dựng yêu cầu chỉ đường cho Valhalla.

export type TravelMode = 'car' | 'motorbike' | 'bike' | 'foot';

export const TRAVEL_MODES: Record<TravelMode, { label: string; costing: string; costingOptions: Record<string, unknown> }> = {
  car: { label: 'Ô tô', costing: 'auto', costingOptions: {} },
  // Xe máy: dùng costing motor_scooter của Valhalla — tránh đường cao tốc (xe máy không được đi),
  // tốc độ tối đa 60 km/h, ưu tiên vừa phải đường lớn.
  motorbike: {
    label: 'Xe máy',
    costing: 'motor_scooter',
    costingOptions: { top_speed: 60, use_primary: 0.6, use_highways: 0 },
  },
  bike: { label: 'Xe đạp', costing: 'bicycle', costingOptions: { bicycle_type: 'Hybrid' } },
  foot: { label: 'Đi bộ', costing: 'pedestrian', costingOptions: {} },
};

export function isTravelMode(v: unknown): v is TravelMode {
  return typeof v === 'string' && v in TRAVEL_MODES;
}

export interface LngLat {
  lng: number;
  lat: number;
}

/** Khung bao rộng của Việt Nam (gồm vùng biển, Hoàng Sa, Trường Sa). */
export const VIETNAM_BBOX = { minLng: 102.0, minLat: 6.0, maxLng: 118.0, maxLat: 23.5 } as const;

export function inVietnam(p: LngLat): boolean {
  return (
    p.lng >= VIETNAM_BBOX.minLng && p.lng <= VIETNAM_BBOX.maxLng &&
    p.lat >= VIETNAM_BBOX.minLat && p.lat <= VIETNAM_BBOX.maxLat
  );
}

export function buildValhallaRoute(from: LngLat, to: LngLat, mode: TravelMode, alternates = 1) {
  const m = TRAVEL_MODES[mode];
  return {
    locations: [
      { lat: from.lat, lon: from.lng, type: 'break' },
      { lat: to.lat, lon: to.lng, type: 'break' },
    ],
    costing: m.costing,
    costing_options: { [m.costing]: m.costingOptions },
    // Valhalla chưa có bản dịch tiếng Việt cho hướng dẫn; app tự dịch theo loại maneuver (viInstruction).
    directions_options: { units: 'kilometers', language: 'en-US' },
    alternates,
  };
}

export interface ValhallaManeuver {
  type: number;
  street_names?: string[];
  begin_street_names?: string[];
  roundabout_exit_count?: number;
  length: number; // km
  time: number; // giây
  instruction?: string;
}

const onto = (m: ValhallaManeuver) => {
  const name = m.street_names?.[0] ?? m.begin_street_names?.[0];
  return name ? ` vào ${name}` : '';
};

/** Câu hướng dẫn tiếng Việt từ maneuver của Valhalla. */
export function viInstruction(m: ValhallaManeuver): string {
  const s = onto(m);
  switch (m.type) {
    case 1: case 2: case 3: return `Xuất phát${s}`;
    case 4: return 'Đã đến nơi';
    case 5: return 'Đã đến nơi, điểm đến ở bên phải';
    case 6: return 'Đã đến nơi, điểm đến ở bên trái';
    case 7: case 8: return `Đi thẳng${s}`;
    case 9: return `Chếch sang phải${s}`;
    case 10: return `Rẽ phải${s}`;
    case 11: return `Rẽ gắt sang phải${s}`;
    case 12: case 13: return `Quay đầu${s}`;
    case 14: return `Rẽ gắt sang trái${s}`;
    case 15: return `Rẽ trái${s}`;
    case 16: return `Chếch sang trái${s}`;
    case 17: return `Đi thẳng lên đường nhánh${s}`;
    case 18: case 20: return `Đi theo lối ra bên phải${s}`;
    case 19: case 21: return `Đi theo lối ra bên trái${s}`;
    case 22: return `Giữ làn giữa${s}`;
    case 23: return `Giữ làn phải${s}`;
    case 24: return `Giữ làn trái${s}`;
    case 25: case 37: case 38: return `Nhập làn${s}`;
    case 26: return m.roundabout_exit_count
      ? `Vào vòng xuyến, ra ở lối thứ ${m.roundabout_exit_count}`
      : 'Vào vòng xuyến';
    case 27: return `Ra khỏi vòng xuyến${s}`;
    case 28: return `Lên phà${s}`;
    case 29: return `Rời phà${s}`;
    default: return m.instruction ?? `Tiếp tục${s}`;
  }
}

export function formatDistance(km: number): string {
  if (km < 1) return `${Math.round(km * 1000 / 10) * 10} m`;
  return `${km < 10 ? km.toFixed(1).replace('.', ',') : Math.round(km)} km`;
}

export function formatDuration(seconds: number): string {
  const min = Math.max(1, Math.round(seconds / 60));
  if (min < 60) return `${min} phút`;
  const h = Math.floor(min / 60);
  const rest = min % 60;
  return rest ? `${h} giờ ${rest} phút` : `${h} giờ`;
}
