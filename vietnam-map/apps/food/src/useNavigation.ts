import { useCallback, useEffect, useRef, useState } from 'react';
import { formatDistance } from '@vnmap/core';
import { distM, nearestOnLine, type LL, type Route } from './lib/graph';

export interface Nav { on: boolean; now: { text: string; dist: string } | null; leftKm: number | null; muted: boolean; start: () => void; stop: () => void; toggleMute: () => void }

/** Dẫn đường theo GPS: câu chỉ dẫn kế tiếp, đọc thành tiếng, tính lại khi đi lệch. Không cần mạng. */
export function useNavigation(route: Route | null, me: LL | null, onOffRoute: () => void): Nav {
  const [on, setOn] = useState(false), [muted, setMuted] = useState(false);
  const [now, setNow] = useState<Nav['now']>(null), [leftKm, setLeft] = useState<number | null>(null);
  const spoken = useRef(new Set<string>()), off = useRef(0), lock = useRef<WakeLockSentinel | null>(null);
  const cum = useRef<number[]>([]);

  useEffect(() => { // độ dài cộng dồn tới từng điểm của tuyến
    const c = [0];
    route?.geometry.forEach((p, i, g) => { if (i) c.push(c[i - 1]! + distM(g[i - 1]![0], g[i - 1]![1], p[0], p[1])); });
    cum.current = c; spoken.current.clear(); off.current = 0;
  }, [route]);

  const say = useCallback((t: string) => {
    if (muted || !('speechSynthesis' in window)) return;
    const u = new SpeechSynthesisUtterance(t);
    u.lang = 'vi-VN';
    const v = speechSynthesis.getVoices().find((x) => x.lang.startsWith('vi'));
    if (v) u.voice = v;
    speechSynthesis.cancel(); speechSynthesis.speak(u);
  }, [muted]);

  useEffect(() => {
    if (!on || !route || !me) return;
    const r = nearestOnLine(me, route.geometry), total = cum.current[cum.current.length - 1]!;
    if (r.d > 60) { // lệch đường 3 lần liên tiếp mới tính lại, tránh GPS nhảy
      if (++off.current >= 3) { off.current = 0; onOffRoute(); }
    } else off.current = 0;
    setLeft((total - r.along) / 1000);
    const i = route.steps.findIndex((s, k) => k > 0 && cum.current[s.at]! > r.along + 5);
    const k = i < 0 ? route.steps.length - 1 : i, s = route.steps[k]!, d = Math.max(0, cum.current[s.at]! - r.along);
    setNow({ text: s.text, dist: d < 15 ? 'Ngay bây giờ' : `Còn ${formatDistance(d / 1000)}` });
    const say1 = (tag: string, t: string) => { const key = `${k}${tag}`; if (!spoken.current.has(key)) { spoken.current.add(key); say(t); } };
    if (d < 40) { spoken.current.add(`${k}xa`); say1('gan', s.text); }
    else if (d < 250) say1('xa', `Còn ${Math.round(d / 10) * 10} mét, ${s.text}`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [me, on, route]);

  const start = useCallback(() => {
    setOn(true); spoken.current.clear();
    if (route) { setNow({ text: route.steps[0]!.text, dist: 'Đang chờ GPS' }); say(route.steps[0]!.text); }
    navigator.wakeLock?.request('screen').then((l) => { lock.current = l; }).catch(() => {}); // giữ màn hình sáng
  }, [route, say]);
  const stop = useCallback(() => {
    setOn(false); setNow(null); setLeft(null);
    lock.current?.release(); lock.current = null;
    if ('speechSynthesis' in window) speechSynthesis.cancel();
  }, []);
  return { on, now, leftKm, muted, start, stop, toggleMute: () => setMuted((m) => !m) };
}
