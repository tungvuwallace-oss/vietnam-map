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

export type RouteLang = 'vi' | 'en' | 'zh' | 'ja' | 'ko';

type Phrase = 'depart' | 'arrive' | 'arriveRight' | 'arriveLeft' | 'straight' | 'slightRight' | 'right' | 'sharpRight' | 'uturn'
  | 'sharpLeft' | 'left' | 'slightLeft' | 'ramp' | 'exitRight' | 'exitLeft' | 'keepStraight' | 'keepRight' | 'keepLeft' | 'merge'
  | 'roundabout' | 'roundaboutExitN' | 'roundaboutLeave' | 'ferryOn' | 'ferryOff' | 'continue';

// Câu hướng dẫn tự dịch theo loại maneuver (Valhalla không có tiếng Việt/Trung; giữ một bộ câu thống nhất cho 5 ngôn ngữ).
// {s} = tên đường (đã ghép theo ngữ pháp từng ngôn ngữ, có thể rỗng); {n} = số lối ra vòng xuyến.
const PHRASES: Record<RouteLang, { onto: (name: string) => string } & Record<Phrase, string>> = {
  vi: {
    onto: (n) => ` vào ${n}`,
    depart: 'Xuất phát{s}', arrive: 'Đã đến nơi', arriveRight: 'Đã đến nơi, điểm đến ở bên phải', arriveLeft: 'Đã đến nơi, điểm đến ở bên trái',
    straight: 'Đi thẳng{s}', slightRight: 'Chếch sang phải{s}', right: 'Rẽ phải{s}', sharpRight: 'Rẽ gắt sang phải{s}', uturn: 'Quay đầu{s}',
    sharpLeft: 'Rẽ gắt sang trái{s}', left: 'Rẽ trái{s}', slightLeft: 'Chếch sang trái{s}', ramp: 'Đi thẳng lên đường nhánh{s}',
    exitRight: 'Đi theo lối ra bên phải{s}', exitLeft: 'Đi theo lối ra bên trái{s}', keepStraight: 'Giữ làn giữa{s}', keepRight: 'Giữ làn phải{s}',
    keepLeft: 'Giữ làn trái{s}', merge: 'Nhập làn{s}', roundabout: 'Vào vòng xuyến', roundaboutExitN: 'Vào vòng xuyến, ra ở lối thứ {n}',
    roundaboutLeave: 'Ra khỏi vòng xuyến{s}', ferryOn: 'Lên phà{s}', ferryOff: 'Rời phà{s}', continue: 'Tiếp tục{s}',
  },
  en: {
    onto: (n) => ` onto ${n}`,
    depart: 'Depart{s}', arrive: 'You have arrived', arriveRight: 'You have arrived; destination on the right', arriveLeft: 'You have arrived; destination on the left',
    straight: 'Go straight{s}', slightRight: 'Bear right{s}', right: 'Turn right{s}', sharpRight: 'Make a sharp right{s}', uturn: 'Make a U-turn{s}',
    sharpLeft: 'Make a sharp left{s}', left: 'Turn left{s}', slightLeft: 'Bear left{s}', ramp: 'Take the ramp straight ahead{s}',
    exitRight: 'Take the exit on the right{s}', exitLeft: 'Take the exit on the left{s}', keepStraight: 'Keep straight{s}', keepRight: 'Keep right{s}',
    keepLeft: 'Keep left{s}', merge: 'Merge{s}', roundabout: 'Enter the roundabout', roundaboutExitN: 'Enter the roundabout and take exit {n}',
    roundaboutLeave: 'Exit the roundabout{s}', ferryOn: 'Board the ferry{s}', ferryOff: 'Leave the ferry{s}', continue: 'Continue{s}',
  },
  zh: {
    onto: (n) => `，进入${n}`,
    depart: '出发{s}', arrive: '已到达目的地', arriveRight: '已到达，目的地在右侧', arriveLeft: '已到达，目的地在左侧',
    straight: '直行{s}', slightRight: '向右前方行驶{s}', right: '右转{s}', sharpRight: '向右急转{s}', uturn: '掉头{s}',
    sharpLeft: '向左急转{s}', left: '左转{s}', slightLeft: '向左前方行驶{s}', ramp: '直行进入匝道{s}',
    exitRight: '从右侧出口驶出{s}', exitLeft: '从左侧出口驶出{s}', keepStraight: '保持中间车道{s}', keepRight: '靠右行驶{s}',
    keepLeft: '靠左行驶{s}', merge: '并道{s}', roundabout: '进入环岛', roundaboutExitN: '进入环岛，从第 {n} 个出口驶出',
    roundaboutLeave: '驶出环岛{s}', ferryOn: '登上渡轮{s}', ferryOff: '离开渡轮{s}', continue: '继续行驶{s}',
  },
  ja: {
    onto: (n) => `（${n}）`,
    depart: '出発{s}', arrive: '目的地に到着しました', arriveRight: '到着しました。目的地は右側です', arriveLeft: '到着しました。目的地は左側です',
    straight: '直進{s}', slightRight: '右方向へ{s}', right: '右折{s}', sharpRight: '大きく右折{s}', uturn: 'Uターン{s}',
    sharpLeft: '大きく左折{s}', left: '左折{s}', slightLeft: '左方向へ{s}', ramp: '直進してランプへ{s}',
    exitRight: '右側の出口へ{s}', exitLeft: '左側の出口へ{s}', keepStraight: '中央車線を維持{s}', keepRight: '右車線を維持{s}',
    keepLeft: '左車線を維持{s}', merge: '合流{s}', roundabout: 'ロータリーに入る', roundaboutExitN: 'ロータリーに入り、{n} 番目の出口へ',
    roundaboutLeave: 'ロータリーを出る{s}', ferryOn: 'フェリーに乗る{s}', ferryOff: 'フェリーを降りる{s}', continue: '道なりに進む{s}',
  },
  ko: {
    onto: (n) => ` (${n})`,
    depart: '출발{s}', arrive: '목적지에 도착했습니다', arriveRight: '도착했습니다. 목적지는 오른쪽입니다', arriveLeft: '도착했습니다. 목적지는 왼쪽입니다',
    straight: '직진{s}', slightRight: '오른쪽 방향{s}', right: '우회전{s}', sharpRight: '급우회전{s}', uturn: '유턴{s}',
    sharpLeft: '급좌회전{s}', left: '좌회전{s}', slightLeft: '왼쪽 방향{s}', ramp: '직진하여 램프 진입{s}',
    exitRight: '오른쪽 출구로 나가기{s}', exitLeft: '왼쪽 출구로 나가기{s}', keepStraight: '가운데 차로 유지{s}', keepRight: '오른쪽 차로 유지{s}',
    keepLeft: '왼쪽 차로 유지{s}', merge: '합류{s}', roundabout: '회전교차로 진입', roundaboutExitN: '회전교차로 진입 후 {n}번째 출구',
    roundaboutLeave: '회전교차로에서 나가기{s}', ferryOn: '페리 탑승{s}', ferryOff: '페리 하선{s}', continue: '계속 진행{s}',
  },
};

const PHRASE_OF: Record<number, Phrase> = {
  1: 'depart', 2: 'depart', 3: 'depart', 4: 'arrive', 5: 'arriveRight', 6: 'arriveLeft', 7: 'straight', 8: 'straight',
  9: 'slightRight', 10: 'right', 11: 'sharpRight', 12: 'uturn', 13: 'uturn', 14: 'sharpLeft', 15: 'left', 16: 'slightLeft',
  17: 'ramp', 18: 'exitRight', 20: 'exitRight', 19: 'exitLeft', 21: 'exitLeft', 22: 'keepStraight', 23: 'keepRight', 24: 'keepLeft',
  25: 'merge', 37: 'merge', 38: 'merge', 27: 'roundaboutLeave', 28: 'ferryOn', 29: 'ferryOff',
};

/** Câu hướng dẫn theo ngôn ngữ từ maneuver của Valhalla. */
export function routeInstruction(m: ValhallaManeuver, lang: RouteLang = 'vi'): string {
  const P = PHRASES[lang] ?? PHRASES.vi;
  const name = m.street_names?.[0] ?? m.begin_street_names?.[0];
  const s = name ? P.onto(name) : '';
  if (m.type === 26) return m.roundabout_exit_count ? P.roundaboutExitN.replace('{n}', String(m.roundabout_exit_count)) : P.roundabout;
  const key = PHRASE_OF[m.type];
  if (!key) return lang === 'en' && m.instruction ? m.instruction : P.continue.replace('{s}', s);
  return P[key].replace('{s}', s);
}

/** Câu hướng dẫn tiếng Việt (giữ để tương thích). */
export function viInstruction(m: ValhallaManeuver): string {
  return routeInstruction(m, 'vi');
}

export const TRAVEL_MODE_LABEL: Record<RouteLang, Record<TravelMode, string>> = {
  vi: { car: 'Ô tô', motorbike: 'Xe máy', bike: 'Xe đạp', foot: 'Đi bộ' },
  en: { car: 'Car', motorbike: 'Motorbike', bike: 'Bicycle', foot: 'Walk' },
  zh: { car: '汽车', motorbike: '摩托车', bike: '自行车', foot: '步行' },
  ja: { car: '車', motorbike: 'バイク', bike: '自転車', foot: '徒歩' },
  ko: { car: '자동차', motorbike: '오토바이', bike: '자전거', foot: '도보' },
};

export function formatDistance(km: number, lang: RouteLang = 'vi'): string {
  if (km < 1) return `${Math.round(km * 1000 / 10) * 10} m`;
  const v = km < 10 ? km.toFixed(1) : String(Math.round(km));
  return `${lang === 'vi' ? v.replace('.', ',') : v} km`;
}

const DURATION: Record<RouteLang, { min: (n: number) => string; h: (n: number) => string; join: string }> = {
  vi: { min: (n) => `${n} phút`, h: (n) => `${n} giờ`, join: ' ' },
  en: { min: (n) => `${n} min`, h: (n) => `${n} h`, join: ' ' },
  zh: { min: (n) => `${n} 分钟`, h: (n) => `${n} 小时`, join: ' ' },
  ja: { min: (n) => `${n} 分`, h: (n) => `${n} 時間`, join: ' ' },
  ko: { min: (n) => `${n}분`, h: (n) => `${n}시간`, join: ' ' },
};

export function formatDuration(seconds: number, lang: RouteLang = 'vi'): string {
  const D = DURATION[lang] ?? DURATION.vi;
  const min = Math.max(1, Math.round(seconds / 60));
  if (min < 60) return D.min(min);
  const h = Math.floor(min / 60);
  const rest = min % 60;
  return rest ? `${D.h(h)}${D.join}${D.min(rest)}` : D.h(h);
}
