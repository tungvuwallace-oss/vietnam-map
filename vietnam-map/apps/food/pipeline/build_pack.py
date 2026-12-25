"""Đóng gói một khu vực: bản đồ (PMTiles) + mạng đường (.graph.gz) + quán ăn (.food.json.gz).

  python build_pack.py <thư mục overture> <thư mục xuất> <id> <tây,nam,đông,bắc> [--national | --food-only]
"""
import gzip, json, os, re, struct, subprocess, sys, tempfile
from collections import Counter, defaultdict
from pathlib import Path
import numpy as np, pyarrow as pa, pyarrow.compute as pc, pyarrow.parquet as pq, shapely

SRC, OUT, PACK = Path(sys.argv[1]), Path(sys.argv[2]), sys.argv[3]
W, S, E, N = map(float, sys.argv[4].split(','))
NATIONAL = '--national' in sys.argv
MAJOR = ['motorway', 'trunk', 'primary', 'secondary']
# Thứ tự này là mã lớp đường trong file .graph — phải khớp với src/lib/graph.ts
CLASSES = MAJOR + ['tertiary', 'unclassified', 'residential', 'living_street', 'service', 'track',
                   'pedestrian', 'footway', 'path', 'steps', 'cycleway', 'unknown', 'ferry']
CI = {c: i for i, c in enumerate(CLASSES)}
CAR_F, CAR_B, MOTO_F, MOTO_B, BIKE_F, BIKE_B, FOOT = (1 << i for i in range(7))
FWD, BWD = CAR_F | MOTO_F | BIKE_F, CAR_B | MOTO_B | BIKE_B
CAR, MOTO, BIKE = CAR_F | CAR_B, MOTO_F | MOTO_B, BIKE_F | BIKE_B
MODE_BITS = {'vehicle': CAR | MOTO | BIKE, 'motor_vehicle': CAR | MOTO, 'car': CAR, 'motorcycle': MOTO,
             'foot': FOOT, 'bicycle': BIKE}


def load(name, columns, extra=None):
    f = pq.ParquetFile(SRC / f'{name}.parquet')
    parts = []
    for b in f.iter_batches(200_000, columns=columns + ['bbox']):
        bb = b.column('bbox')
        g = lambda k: pc.struct_field(bb, k)
        m = pc.and_(pc.and_(pc.less(g('xmin'), E), pc.greater(g('xmax'), W)),
                    pc.and_(pc.less(g('ymin'), N), pc.greater(g('ymax'), S)))
        t = pa.Table.from_batches([b]).filter(m)
        if extra is not None and t.num_rows:
            t = t.filter(extra(t))
        if t.num_rows:
            parts.append(t)
    return pa.concat_tables(parts) if parts else None


def default_access(cls, link):
    if cls == 'motorway': return CAR                       # xe máy, xe đạp, đi bộ không được vào cao tốc
    if cls in ('footway', 'steps', 'pedestrian'): return FOOT
    if cls == 'path': return FOOT | BIKE | MOTO            # đường mòn/hẻm nhỏ ở VN: xe máy đi được
    if cls == 'cycleway': return FOOT | BIKE
    return CAR | MOTO | BIKE | FOOT


def rule_bits(when):
    """Các bit phương tiện mà điều kiện áp dụng; None nếu điều kiện không diễn giải được (theo giờ, theo tải trọng...)."""
    when = when or {}
    if when.get('during') or when.get('vehicle') or when.get('recognized') or when.get('using'):
        return None
    modes = when.get('mode')
    bits = 0
    if modes:
        for m in modes: bits |= MODE_BITS.get(m, 0)
    else:
        bits = CAR | MOTO | BIKE | FOOT
    h = when.get('heading')
    if h == 'forward': bits &= FWD
    if h == 'backward': bits &= BWD
    return bits


def covers(between, a, b):
    if not between: return True
    mid = (a + b) / 2
    return between[0] <= mid <= between[1]


def access_for(cls, link, rules, a, b):
    acc = default_access(cls, link)
    for r in rules or []:
        if not covers(r.get('between'), a, b): continue
        when = r.get('when') or {}
        t = r['access_type']
        # "chỉ cho khách/riêng tư" — vẫn cho đi vì đó thường là hẻm vào quán
        if t == 'denied':
            bits = rule_bits(when)
            if bits is not None: acc &= ~bits
        else:
            bits = rule_bits({**when, 'using': None, 'recognized': None})
            if bits is not None and when.get('mode'): acc |= bits
    return acc


def haversine(c):
    r = np.radians(c)
    d = np.diff(r, axis=0)
    h = np.sin(d[:, 1] / 2) ** 2 + np.cos(r[:-1, 1]) * np.cos(r[1:, 1]) * np.sin(d[:, 0] / 2) ** 2
    return 12742000 * np.arcsin(np.sqrt(h))


def varint(out, v):
    v = (v << 1) ^ (v >> 63)
    while v > 127:
        out.append((v & 127) | 128); v >>= 7
    out.append(v)


def build_graph(t):
    segs = t.to_pylist()
    geoms = shapely.from_wkb(t.column('geometry').to_numpy(zero_copy_only=False))
    use = Counter(c['connector_id'] for s in segs for c in s['connectors'] or [])
    nodes, coords = {}, []
    names, name_list = {'': 0}, ['']
    ea, eb, ec, eacc, esp, en, el, eg = [], [], [], [], [], [], [], []
    blob = bytearray()
    at_node = defaultdict(list)      # (segment, connector) -> [(cạnh, chiều rời nút)]

    def node(cid, xy):
        if cid not in nodes:
            nodes[cid] = len(coords); coords.append((round(xy[0] * 1e6), round(xy[1] * 1e6)))
        return nodes[cid]

    for s, g in zip(segs, geoms):
        cls = 'ferry' if s['subtype'] == 'water' else (s['class'] if s['class'] in CI else 'unknown')
        if not s['connectors'] or g.geom_type != 'LineString': continue
        link = s['subclass'] == 'link'
        xy = shapely.get_coordinates(g)
        seg_len = haversine(xy); cum = np.concatenate([[0], np.cumsum(seg_len)]); total = cum[-1]
        if total <= 0: continue
        cs = sorted(s['connectors'], key=lambda c: c['at'])
        keep = [c for i, c in enumerate(cs) if i in (0, len(cs) - 1) or use[c['connector_id']] > 1]
        nm = (s['names'] or {}).get('primary') or ''
        if nm not in names: names[nm] = len(name_list); name_list.append(nm)
        for c0, c1 in zip(keep, keep[1:]):
            a, b = c0['at'], c1['at']
            if b <= a: continue
            acc = access_for(cls, link, s['access_restrictions'], a, b)
            if not acc: continue
            da, db = a * total, b * total
            pt = lambda d: [np.interp(d, cum, xy[:, 0]), np.interp(d, cum, xy[:, 1])]
            inner = xy[(cum > da + .3) & (cum < db - .3)]
            line = np.vstack([pt(da), inner, pt(db)])
            if len(line) > 2:
                line = shapely.get_coordinates(shapely.simplify(shapely.linestrings(line), 5e-5 if NATIONAL else 1e-5))
            speed = 0
            for r in s['speed_limits'] or []:
                m = r.get('max_speed')
                if m and not r.get('when') and covers(r.get('between'), a, b):
                    speed = round(m['value'] * (1.609 if m['unit'] == 'mph' else 1))
            rb = any('is_roundabout' in (f['values'] or []) for f in s['road_flags'] or [] if covers(f.get('between'), a, b))
            na, nb = node(c0['connector_id'], line[0]), node(c1['connector_id'], line[-1])
            i = len(ea)
            ea.append(na); eb.append(nb)
            ec.append(CI[cls] | (32 if link else 0) | (64 if rb else 0))
            eacc.append(acc); esp.append(min(speed, 255)); en.append(names[nm]); el.append(db - da); eg.append(len(blob))
            q = np.rint(line[1:-1] * 1e6).astype(np.int64); prev = coords[na]
            for x, y in q.tolist():
                varint(blob, x - prev[0]); varint(blob, y - prev[1]); prev = (x, y)
            at_node[s['id'], c0['connector_id']].append(i * 2)          # đi xuôi, rời c0
            at_node[s['id'], c1['connector_id']].append(i * 2 + 1)      # đi ngược, rời c1
    eg.append(len(blob))

    # Cấm rẽ (chỉ loại qua một nút giao, không theo giờ)
    bans = set()
    for s in segs:
        for r in s['prohibited_transitions'] or []:
            q = r['sequence'] or []
            when = r.get('when') or {}
            if len(q) != 1 or when.get('during') or when.get('vehicle') or when.get('using') or when.get('recognized'): continue
            modes = when.get('mode')
            if modes and not ({'vehicle', 'motor_vehicle', 'car', 'motorcycle'} & set(modes)): continue
            cid = q[0]['connector_id']
            for x in at_node.get((s['id'], cid), []):
                frm = x ^ 1                                            # đi TỚI nút giao
                if when.get('heading') == 'forward' and frm & 1: continue
                if when.get('heading') == 'backward' and not frm & 1: continue
                for to in at_node.get((q[0]['segment_id'], cid), []):
                    if r.get('final_heading') == 'forward' and to & 1: continue
                    if r.get('final_heading') == 'backward' and not to & 1: continue
                    if to != x: bans.add((frm, to))
    bans = sorted(bans)
    head = json.dumps({'v': 1, 'nodes': len(coords), 'edges': len(ea), 'bans': len(bans), 'geom': len(blob), 'names': name_list},
                      ensure_ascii=False, separators=(',', ':')).encode()
    head += b' ' * (-len(head) % 4)
    arr = lambda v, d: np.array(v, dtype=d).tobytes()
    body = [struct.pack('<I', len(head)), head, arr(coords, '<i4'), arr(ea, '<u4'), arr(eb, '<u4'), arr(en, '<u4'),
            arr(eg, '<u4'), arr(el, '<f4'), arr(bans, '<u4'), arr(ec, 'u1'), arr(eacc, 'u1'), arr(esp, 'u1'), bytes(blob)]
    p = OUT / f'{PACK}.graph.gz'
    p.write_bytes(gzip.compress(b''.join(body), 9, mtime=0))
    print(PACK, 'graph: nodes', len(coords), 'edges', len(ea), 'bans', len(bans), p.stat().st_size // 1024, 'KB', flush=True)


def write_features(path, table, props):
    geoms = shapely.from_wkb(table.column('geometry').to_numpy(zero_copy_only=False))
    geoms = shapely.clip_by_rect(shapely.make_valid(geoms), W, S, E, N)
    js = shapely.to_geojson(geoms)
    cols = table.drop(['geometry']).to_pylist()
    with open(path, 'w') as f:
        for g, r in zip(js, cols):
            if '"coordinates":[]' in g or '"geometries":[]' in g: continue
            p, mz = props(r)
            f.write('{"type":"Feature","tippecanoe":{"minzoom":%d},"properties":%s,"geometry":%s}\n' % (mz, json.dumps(p, ensure_ascii=False), g))


NOT_LATIN = re.compile(r'[^\u0000-\u024f\u0300-\u036f\u1e00-\u1eff\u2000-\u206f]')
def nm(r):
    n = (r.get('names') or {}).get('primary')
    return {'name': n} if n and not NOT_LATIN.search(n) else {}


ROAD_Z = {'motorway': 5, 'trunk': 6, 'primary': 8, 'secondary': 9, 'tertiary': 10, 'unclassified': 12, 'residential': 12,
          'living_street': 13, 'pedestrian': 13}


def build_tiles(roads):
    lo, hi = (4, 10) if NATIONAL else (10, 14)
    with tempfile.TemporaryDirectory(dir=os.environ.get('TMPDIR')) as d:
        f = lambda n: f'{d}/{n}.geojsonl'
        write_features(f('roads'), roads.select(['geometry', 'class', 'subtype', 'subclass', 'names']),
                       lambda r: ({'c': 'ferry' if r['subtype'] == 'water' else r['class'], **nm(r)}, ROAD_Z.get(r['class'], 13)))
        big = lambda t: pc.greater(pc.multiply(pc.subtract(pc.struct_field(t['bbox'], 'xmax'), pc.struct_field(t['bbox'], 'xmin')),
                                               pc.subtract(pc.struct_field(t['bbox'], 'ymax'), pc.struct_field(t['bbox'], 'ymin'))), 2e-4)
        poly = lambda t: pc.not_equal(pc.fill_null(t['subtype'], ''), 'physical')
        w = load('water', ['geometry', 'subtype', 'class', 'names'], (lambda t: pc.and_(poly(t), big(t))) if NATIONAL else poly)
        write_features(f('water'), w, lambda r: ({'c': r['subtype'], **nm(r)}, lo if r['subtype'] in ('ocean', 'river', 'lake', 'reservoir') else 12))
        kinds = pa.array(['park', 'recreation', 'golf', 'protected', 'cemetery', 'education', 'medical', 'airport', 'pedestrian'] if not NATIONAL else ['protected'])
        lu = load('land_use', ['geometry', 'subtype', 'class', 'names'], lambda t: pc.is_in(t['subtype'], kinds))
        args = []
        if lu is not None:
            write_features(f('landuse'), lu, lambda r: ({'c': r['subtype'], **nm(r)}, lo if NATIONAL else 11))
            args += ['-L', f'landuse:{f("landuse")}']
        dv = load('division', ['geometry', 'subtype', 'class', 'names', 'country', 'population'],
                  lambda t: pc.and_(pc.equal(t['country'], 'VN'), pc.is_in(t['subtype'], pa.array(['region', 'locality'] if NATIONAL else ['locality', 'macrohood', 'neighborhood', 'localadmin', 'county']))))
        if dv is not None:
            z = {'region': 5, 'county': 10, 'localadmin': 11, 'locality': 8 if NATIONAL else 11}
            write_features(f('labels'), dv, lambda r: ({'c': r['subtype'], 'cls': r['class'], **nm(r)}, z.get(r['subtype'], 13)))
            args += ['-L', f'labels:{f("labels")}']
        if NATIONAL:
            ba = load('division_area', ['geometry', 'subtype', 'class', 'names', 'country'],
                      lambda t: pc.and_(pc.equal(t['country'], 'VN'), pc.and_(pc.is_in(t['subtype'], pa.array(['region', 'country'])), pc.equal(t['class'], 'land'))))
            write_features(f('admin'), ba, lambda r: ({'c': r['subtype'], **nm(r)}, 4))
            args += ['-L', f'admin:{f("admin")}']
        o = OUT / f'{PACK}.pmtiles'
        subprocess.run([str(Path(sys.executable).parent / 'tippecanoe'), '-q', '-f', '-o', str(o), f'-Z{lo}', f'-z{hi}', '-S', '6' if NATIONAL else '4',
                        '--drop-densest-as-needed', '--coalesce', '--reorder', '-L', f'roads:{f("roads")}', '-L', f'water:{f("water")}', *args], check=True)
        print(PACK, 'tiles', o.stat().st_size // 1024, 'KB', flush=True)


# Nhóm món hiển thị trên bộ lọc. Lấy từ phân loại của Overture, không đoán theo tên quán.
GROUPS = {'vietnamese_restaurant': 'viet', 'seafood_restaurant': 'haisan', 'barbecue_restaurant': 'nuong', 'bar_and_grill_restaurant': 'nuong',
          'vegetarian_restaurant': 'chay', 'vegan_restaurant': 'chay', 'buddhist_restaurant': 'chay'}
FOREIGN = {f'{x}_restaurant' for x in 'chinese korean japanese thai indian italian pizza sushi ramen french american mexican burger turkish spanish german taiwanese malaysian singaporean indonesian mediterranean middle_eastern halal greek russian filipino cantonese dim_sum hot_pot european international udon korean_barbecue tapas kebab'.split()} | {'steakhouse', 'pizzeria'}
def group(h):
    for k in reversed(h):
        if k in GROUPS: return GROUPS[k]
    s = set(h)
    if s & {'coffee_shop', 'cafe', 'tea_room', 'bubble_tea_shop', 'smoothie_juice_bar'}: return 'cafe'
    if s & {'bakery', 'dessert_shop', 'ice_cream_shop', 'cupcake_shop', 'frozen_yogurt_shop', 'candy_store'}: return 'banh'
    if s & {'bar', 'pub', 'beer_bar', 'beer_garden', 'lounge', 'cocktail_bar', 'wine_bar', 'gastropub'}: return 'bar'
    if s & FOREIGN: return 'quocte'
    return 'quan'


def build_food():
    t = load('place', ['id', 'geometry', 'names', 'taxonomy', 'addresses', 'confidence', 'operating_status'])
    xy = shapely.get_coordinates(shapely.from_wkb(t.column('geometry').to_numpy(zero_copy_only=False)))
    rows, seen = [], set()
    for (x, y), r in zip(xy.tolist(), t.drop(['geometry']).to_pylist()):
        h = (r['taxonomy'] or {}).get('hierarchy') or []
        a = (r['addresses'] or [{}])[0]
        name = (r['names'] or {}).get('primary')
        if h[:1] != ['food_and_drink'] or a.get('country') != 'VN' or not name or not (W <= x <= E and S <= y <= N): continue
        if r['operating_status'] not in (None, 'open') or r['confidence'] < 0.6 or 'internet_cafe' in h: continue
        key = (name.lower(), round(x, 3), round(y, 3))
        if key in seen: continue
        seen.add(key)
        rows.append([r['id'], name.strip(), group(h), (a.get('freeform') or '').strip(), round(x, 5), round(y, 5), round(r['confidence'], 2)])
    rows.sort(key=lambda r: -r[6])
    p = OUT / f'{PACK}.food.json.gz'
    p.write_bytes(gzip.compress(json.dumps(rows, ensure_ascii=False, separators=(',', ':')).encode(), 9, mtime=0))
    print(PACK, 'food', len(rows), p.stat().st_size // 1024, 'KB', dict(Counter(r[2] for r in rows)), flush=True)


OUT.mkdir(parents=True, exist_ok=True)
if '--food-only' in sys.argv:
    build_food(); sys.exit()
def want(t):
    sub, cls = t['subtype'], pc.fill_null(t['class'], '')
    ferry = pc.equal(sub, 'water')
    if NATIONAL: return pc.or_(ferry, pc.and_(pc.equal(sub, 'road'), pc.is_in(cls, pa.array(MAJOR))))
    minor = pc.is_in(pc.fill_null(t['subclass'], ''), pa.array(['parking_aisle', 'driveway', 'sidewalk', 'crosswalk']))
    return pc.or_(ferry, pc.and_(pc.equal(sub, 'road'), pc.invert(minor)))
roads = load('segment', ['id', 'geometry', 'subtype', 'class', 'subclass', 'names', 'connectors', 'access_restrictions', 'road_flags', 'speed_limits', 'prohibited_transitions'], want)
if NATIONAL:   # chỉ giữ đường trong lãnh thổ (và sát biên giới)
    ba = load('division_area', ['geometry', 'country', 'subtype'], lambda t: pc.and_(pc.equal(t['country'], 'VN'), pc.equal(t['subtype'], 'country')))
    vn = shapely.union_all(shapely.simplify(shapely.from_wkb(ba.column('geometry').to_numpy(zero_copy_only=False)), .005)).buffer(.01)
    shapely.prepare(vn)
    roads = roads.filter(pa.array(shapely.intersects(vn, shapely.from_wkb(roads.column('geometry').to_numpy(zero_copy_only=False)))))
build_graph(roads)
build_tiles(roads)
if not NATIONAL: build_food()
