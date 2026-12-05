#!/usr/bin/env python3
"""Trích bảng (theo đường kẻ) từ PDF có lớp chữ — dùng cho phụ lục quyết định công nhận OCOP.

Dùng:  python3 -I pdf_tables.py <file.pdf>   →  JSON {"pages": [{"page": 1, "tables": [[[cell, ...], ...]]}]}
Ô gộp (merged) trả về null để bên gọi điền xuống theo đúng cấu trúc bảng.
PDF scan (không có lớp chữ) → bảng rỗng; KHÔNG OCR để tránh sai sót tên/số quyết định.
Cần: pip install pdfplumber (xem services/api/scripts/requirements.txt).
"""
import json
import sys

try:
    import pdfplumber
except ImportError:  # pragma: no cover
    sys.stderr.write("pdfplumber chưa được cài: pip install -r services/api/scripts/requirements.txt\n")
    sys.exit(3)


def main(path: str) -> None:
    out = {"pages": []}
    with pdfplumber.open(path) as pdf:
        for i, page in enumerate(pdf.pages, start=1):
            tables = page.extract_tables({"vertical_strategy": "lines", "horizontal_strategy": "lines"})
            out["pages"].append({"page": i, "chars": len(page.chars), "tables": tables})
    json.dump(out, sys.stdout, ensure_ascii=False)


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.stderr.write("usage: pdf_tables.py <file.pdf>\n")
        sys.exit(2)
    main(sys.argv[1])
