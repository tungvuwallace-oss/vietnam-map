#!/usr/bin/env bash
# Tải bản OpenStreetMap Việt Nam mới nhất từ Geofabrik (~300 MB).
set -euo pipefail
cd "$(dirname "$0")/../.."

mkdir -p data/sources data/output data/valhalla
URL="https://download.geofabrik.de/asia/vietnam-latest.osm.pbf"
OUT="data/sources/vietnam-latest.osm.pbf"

echo "→ Tải $URL"
curl -fL --retry 3 -o "$OUT.tmp" "$URL"
curl -fsL "$URL.md5" -o "$OUT.md5" || true
mv "$OUT.tmp" "$OUT"

if [ -s "$OUT.md5" ] && command -v md5sum >/dev/null; then
  expected=$(cut -d' ' -f1 "$OUT.md5")
  actual=$(md5sum "$OUT" | cut -d' ' -f1)
  [ "$expected" = "$actual" ] || { echo "✗ MD5 không khớp"; exit 1; }
  echo "✓ MD5 khớp"
fi

# Valhalla đọc file .pbf trong thư mục của nó
cp "$OUT" data/valhalla/vietnam-latest.osm.pbf
ls -lh "$OUT"
