#!/usr/bin/env bash
# Nhập POI, địa chỉ, đơn vị hành chính từ OSM vào PostGIS (schema osm),
# rồi đồng bộ sang app.places.
# Cần: osm2pgsql >= 1.9 (apt/brew install osm2pgsql) HOẶC Docker.
set -euo pipefail
cd "$(dirname "$0")/../.."
set -a; [ -f .env ] && . ./.env; set +a

PBF="data/sources/vietnam-latest.osm.pbf"
[ -f "$PBF" ] || { echo "Chưa có $PBF — chạy 01_download_osm.sh trước"; exit 1; }

: "${PGHOST:=localhost}" "${PGPORT:=5432}" "${PGDATABASE:=vnmap}" "${PGUSER:=vnmap}" "${PGPASSWORD:=vnmap_dev}"
export PGPASSWORD

if command -v osm2pgsql >/dev/null; then
  osm2pgsql --create --slim --drop --output=flex \
    --style=pipeline/osm2pgsql/vietnam.lua \
    -H "$PGHOST" -P "$PGPORT" -d "$PGDATABASE" -U "$PGUSER" \
    "$PBF"
else
  echo "→ Không thấy osm2pgsql, dùng Docker"
  docker run --rm --network host \
    -e PGPASSWORD="$PGPASSWORD" \
    -v "$PWD:/work" -w /work \
    iboates/osm2pgsql:latest \
    osm2pgsql --create --slim --drop --output=flex \
      --style=pipeline/osm2pgsql/vietnam.lua \
      -H "$PGHOST" -P "$PGPORT" -d "$PGDATABASE" -U "$PGUSER" \
      "$PBF"
fi

echo "→ Đồng bộ osm.pois → app.places"
psql -h "$PGHOST" -p "$PGPORT" -U "$PGUSER" -d "$PGDATABASE" -v ON_ERROR_STOP=1 \
  -c "SELECT * FROM app.refresh_places_from_osm();"
