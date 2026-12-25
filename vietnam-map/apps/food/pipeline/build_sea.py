"""Hình biển đơn giản cho cả khu vực Biển Đông (nằm dưới gói toàn quốc): python build_sea.py <file xuất>"""
import os, sys, json
import pyarrow.dataset as ds, pyarrow.fs as fs, shapely
from urllib.parse import urlparse
opt = {}
if os.environ.get('HTTPS_PROXY'):
    u = urlparse(os.environ['HTTPS_PROXY']); opt['proxy_options'] = {'scheme': 'http', 'host': u.hostname, 'port': u.port}
if os.environ.get('SSL_CERT_FILE'): opt['tls_ca_file_path'] = os.environ['SSL_CERT_FILE']
s = fs.S3FileSystem(anonymous=True, region='us-west-2', **opt)
d = ds.dataset('overturemaps-us-west-2/release/2026-12-16.0/theme=base/type=water/', filesystem=s, format='parquet')
b = lambda k: ds.field('bbox', k)
t = d.to_table(columns=['geometry'], filter=(ds.field('subtype') == 'ocean') & (b('xmin') < 126) & (b('xmax') > 94) & (b('ymin') < 28) & (b('ymax') > 1))
g = shapely.from_wkb(t['geometry'].to_numpy())
g = g[shapely.get_dimensions(g) == 2]
sea = shapely.union_all(shapely.make_valid(shapely.simplify(shapely.clip_by_rect(shapely.make_valid(g), 94, 1, 126, 28), 0.004)), grid_size=0.001)
polys = [shapely.Polygon(p.exterior, [r for r in p.interiors if shapely.Polygon(r).area > 2e-5]) for p in shapely.get_parts(sea) if p.geom_type == 'Polygon' and p.area > 1e-3]
out = shapely.set_precision(shapely.MultiPolygon(polys), 0.001)
open(sys.argv[1], 'w').write(json.dumps(json.loads(shapely.to_geojson(out)), separators=(',', ':')))
print(len(t), 'ocean', os.path.getsize(sys.argv[1]) // 1024, 'KB')
