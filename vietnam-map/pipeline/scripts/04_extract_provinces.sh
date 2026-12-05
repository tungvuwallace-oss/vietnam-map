#!/usr/bin/env bash
# Cắt file PMTiles toàn quốc thành gói offline theo từng tỉnh/thành (dùng cho mobile app ở GĐ2).
# Khung bao (bbox) lấy từ ranh giới admin_level=4 trong PostGIS.
# Cần: pmtiles CLI (https://github.com/protomaps/go-pmtiles/releases) và psql.
set -euo pipefail
cd "$(dirname "$0")/../.."
set -a; [ -f .env ] && . ./.env; set +a
: "${PGHOST:=localhost}" "${PGPORT:=5432}" "${PGDATABASE:=vnmap}" "${PGUSER:=vnmap}" "${PGPASSWORD:=vnmap_dev}"
export PGPASSWORD

SRC="data/output/vietnam.pmtiles"
OUT="data/output/provinces"
mkdir -p "$OUT"
command -v pmtiles >/dev/null || { echo "Cần cài pmtiles CLI"; exit 1; }

psql -h "$PGHOST" -p "$PGPORT" -U "$PGUSER" -d "$PGDATABASE" -At -F '|' -c "
  SELECT app.vn_ascii(name),
         round(ST_XMin(geom)::numeric, 4), round(ST_YMin(geom)::numeric, 4),
         round(ST_XMax(geom)::numeric, 4), round(ST_YMax(geom)::numeric, 4)
  FROM (SELECT name, ST_Envelope(geom) AS geom FROM osm.admin_areas WHERE admin_level = 4) s
  ORDER BY 1;" |
while IFS='|' read -r name minx miny maxx maxy; do
  slug=$(echo "$name" | tr ' ' '-' | tr -cd 'a-z0-9-')
  echo "→ $slug"
  pmtiles extract "$SRC" "$OUT/$slug.pmtiles" --bbox="$minx,$miny,$maxx,$maxy" --maxzoom=14
done

du -sh "$OUT"/* | sort -h
