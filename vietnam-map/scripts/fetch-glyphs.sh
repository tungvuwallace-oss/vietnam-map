#!/usr/bin/env bash
# Tải glyph PBF (Noto Sans, SIL OFL 1.1) từ protomaps/basemaps-assets về apps/web/public/fonts để tự host.
# Lý do: nếu MapLibre không tải được glyph của một dải ký tự, cả tile GeoJSON chứa nhãn đó bị bỏ —
# tức là mọi điểm OCOP/KCN/CCN biến mất khi CDN font lỗi. Tự host loại bỏ phụ thuộc này.
# Chỉ tải dải 0–12287 (Latin, tiếng Việt, ký hiệu…). Chữ Hán/Kana/Hangul được MapLibre vẽ bằng font máy người dùng
# (localIdeographFontFamily), không cần glyph.
set -euo pipefail
BASE="https://raw.githubusercontent.com/protomaps/basemaps-assets/main/fonts"
OUT="$(cd "$(dirname "$0")/.." && pwd)/apps/web/public/fonts"
mkdir -p "$OUT"
[ -s "$OUT/OFL.txt" ] || curl -fsS --retry 3 -o "$OUT/OFL.txt" "$BASE/OFL.txt"
for font in "Noto Sans Regular" "Noto Sans Medium" "Noto Sans Italic"; do
  mkdir -p "$OUT/$font"
  enc="${font// /%20}"
  for ((start = 0; start < 12288; start += 256)); do
    f="$OUT/$font/$start-$((start + 255)).pbf"
    [ -s "$f" ] && continue
    curl -fsS --retry 3 -o "$f" "$BASE/$enc/$start-$((start + 255)).pbf" || { echo "lỗi: $font $start" >&2; rm -f "$f"; exit 1; }
    sleep 0.2
  done
done
du -sh "$OUT"
