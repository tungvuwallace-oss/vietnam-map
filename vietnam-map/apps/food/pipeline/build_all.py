"""Build mọi gói trong areas.json (hoặc các id truyền vào) rồi ghi public/packs/index.json.

  python build_all.py <thư mục overture> [id ...]      # không có id: build tất cả
  python build_all.py <thư mục overture> --index-only
"""
import datetime, json, subprocess, sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
here = Path(__file__).parent; out = here.parent / 'public/packs'
areas = json.loads((here / 'areas.json').read_text())
args = sys.argv[2:]
todo = [] if '--index-only' in args else (args or list(areas))
def run(i):
    a = areas[i]
    cmd = [sys.executable, str(here / 'build_pack.py'), sys.argv[1], str(out), i, ','.join(map(str, a['bbox']))]
    subprocess.run(cmd + (['--national'] if a.get('national') else []), check=True)
with ThreadPoolExecutor(3) as ex: list(ex.map(run, todo))
packs = []
for i, a in areas.items():
    files = {k: out / f'{i}.{k}' for k in ['pmtiles', 'graph.gz'] + ([] if a.get('national') else ['food.json.gz'])}
    if not all(f.exists() for f in files.values()): print('bỏ qua (chưa build):', i); continue
    packs.append({'id': i, **a, 'files': [{'name': f.name, 'size': f.stat().st_size} for f in files.values()]})
(out / 'index.json').write_text(json.dumps({'version': '2026-12-16', 'packs': packs}, ensure_ascii=False, indent=1) + '\n')
print('index:', len(packs), 'gói', sum(f['size'] for p in packs for f in p['files']) // 1_000_000, 'MB')
