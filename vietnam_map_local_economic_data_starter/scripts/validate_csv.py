#!/usr/bin/env python3
import csv
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
FILES = {
    "ocop_entities.csv": ["id", "entity_type", "display_name", "verification_status", "source_id", "source_url"],
    "ocop_products.csv": ["id", "entity_id", "product_name", "certification_status", "source_id", "source_url"],
    "ocop_locations.csv": ["id", "entity_id", "location_type", "verification_status", "source_id", "source_url"],
    "industrial_parks.csv": ["id", "name", "park_type", "legal_status", "operating_status", "source_id", "source_url"],
    "industrial_clusters.csv": ["id", "name", "cluster_type", "legal_status", "operating_status", "source_id", "source_url"],
    "industrial_boundaries.csv": ["id", "asset_type", "asset_id", "geometry_format", "geometry", "srid", "source_id"],
    "sources_registry.csv": ["source_id", "source_owner", "source_name", "source_url"],
}

def main():
    errors = []
    for filename, required in FILES.items():
        path = ROOT / "data" / "processed" / filename
        if not path.exists():
            errors.append(f"MISSING FILE: {path}")
            continue
        with path.open(encoding="utf-8-sig", newline="") as f:
            reader = csv.DictReader(f)
            headers = reader.fieldnames or []
            missing = [h for h in required if h not in headers]
            if missing:
                errors.append(f"{filename}: missing headers {missing}")
                continue
            for row_no, row in enumerate(reader, start=2):
                for field in required:
                    if not (row.get(field) or "").strip():
                        errors.append(f"{filename}:{row_no}: required field '{field}' is empty")
    if errors:
        print("VALIDATION FAILED")
        for err in errors:
            print("-", err)
        raise SystemExit(1)
    print("CSV structure OK. Empty templates are allowed; data rows must contain required fields.")

if __name__ == "__main__":
    main()
