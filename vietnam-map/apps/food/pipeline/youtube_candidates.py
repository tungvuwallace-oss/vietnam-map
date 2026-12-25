"""Lấy tên quán từ mô tả video (nguồn RSS chính thức của kênh) và gợi ý địa điểm khớp để NGƯỜI duyệt.

  python youtube_candidates.py <mã kênh UC...> <thư mục packs> <file xuất .json>

Chỉ gợi ý, không tự ghi vào picks.json: trùng tên chưa chắc là cùng một quán.
"""
import gzip, html, json, re, sys, time, unicodedata, urllib.request
from pathlib import Path
import xml.etree.ElementTree as ET
NS = {'a': 'http://www.w3.org/2005/Atom', 'yt': 'http://www.youtube.com/xml/schemas/2015', 'm': 'http://search.yahoo.com/mrss/'}
SKIP = re.compile(r'^(intro|outro|giới thiệu|tổng (kết|hợp)|những chia sẻ|thông tin|trên đường|gặp gỡ|thói quen|làm việc|kết|lời)', re.I)

def fold(s):
    s = unicodedata.normalize('NFD', s.lower()).replace('đ', 'd')
    return ' '.join(re.sub(r'[^a-z0-9]+', ' ', ''.join(c for c in s if not unicodedata.combining(c))).split())

chan = sys.argv[1]
videos = {}
for kind in ['UU', 'UULF', 'UULP', 'UUSH', 'UUPS']:   # tất cả, video dài, dài phổ biến, shorts, shorts phổ biến
    try: x = ET.fromstring(urllib.request.urlopen(f'https://www.youtube.com/feeds/videos.xml?playlist_id={kind}{chan[2:]}', timeout=30).read())
    except Exception as e: print(kind, 'lỗi:', e); continue
    es = x.findall('a:entry', NS); print(kind, len(es))
    for e in es:
        videos[e.find('yt:videoId', NS).text] = {'title': html.unescape(e.find('a:title', NS).text), 'published': e.find('a:published', NS).text[:10],
                                                 'desc': e.find('m:group/m:description', NS).text or ''}
    time.sleep(1)
foods = []
for f in sorted(Path(sys.argv[2]).glob('*.food.json.gz')):
    foods += [(f.name.split('.')[0], *r, fold(r[1]), fold(r[3])) for r in json.loads(gzip.decompress(f.read_bytes()))]
STOP = set('quan an tiem nha hang cn com tam hu tieu mi pho bun bo banh ca phe cafe sai gon ngon gia truyen cua o tai va duong hem kho hue cuon'.split())
out = []
for vid, v in sorted(videos.items(), key=lambda kv: kv[1]['published'], reverse=True):
    ch = [((int(h or 0) * 60 + int(m)) * 60 + int(s), n.strip(' -–:|')) for h, m, s, n in re.findall(r'^\s*(?:(\d+):)?(\d{1,2}):(\d{2})\s*(.+?)\s*$', v['desc'], re.M)]
    ch = [(t, n) for t, n in ch if not SKIP.match(n)] or [(0, v['title'].split('|')[0].strip())]
    for t, n in ch:
        key = fold(n); words = key.split(); rare = [w for w in words if w not in STOP]
        cand = []
        for p in foods:
            pk, ak = p[8].split(), p[9]
            if not rare: ok = key == p[8]
            else: ok = all(w in pk or w in ak.split() for w in rare) and any(w in pk for w in rare)
            if ok: cand.append((sum(w in pk for w in words) / len(set(words) | set(pk)), p))
        cand.sort(key=lambda c: (-c[0], -c[1][7]))
        out.append({'videoId': vid, 'video': v['title'], 'published': v['published'], 'startS': t, 'name': n,
                    'candidates': [{'score': round(s, 2), 'pack': p[0], 'id': p[1], 'name': p[2], 'address': p[4], 'lng': p[5], 'lat': p[6]} for s, p in cand[:5]]})
Path(sys.argv[3]).write_text(json.dumps(out, ensure_ascii=False, indent=1))
print(len(videos), 'video,', len(out), 'mục')
