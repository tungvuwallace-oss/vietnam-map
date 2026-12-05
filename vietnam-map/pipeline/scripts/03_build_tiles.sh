#!/usr/bin/env bash
# Build bản đồ nền toàn Việt Nam thành 1 file PMTiles (schema OpenMapTiles) bằng Planetiler.
# Cần Docker, ~4 GB RAM. Lần đầu Planetiler tự tải thêm đường bờ biển và Natural Earth.
set -euo pipefail
cd "$(dirname "$0")/../.."

mkdir -p data/output data/planetiler
docker run --rm -e JAVA_TOOL_OPTIONS="-Xmx4g" \
  -v "$PWD/data:/data" \
  ghcr.io/onthegomap/planetiler:latest \
  --osm-path=/data/sources/vietnam-latest.osm.pbf \
  --download --download-dir=/data/planetiler \
  --languages=vi,en \
  --maxzoom=14 \
  --output=/data/output/vietnam.pmtiles \
  --force

ls -lh data/output/vietnam.pmtiles
echo "✓ Xong. Bản đồ được phát tại http://localhost:8080/tiles/vietnam.pmtiles (docker compose up -d tiles)"
