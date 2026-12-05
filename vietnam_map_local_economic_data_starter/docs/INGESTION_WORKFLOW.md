# Ingestion workflow

## Pipeline stages

1. Discover source
   - Create `source_id`.
   - Capture URL, owner, source title, data format, license/terms, access date and update frequency.
2. Acquire raw
   - Save original PDF/XLSX/CSV/HTML/GeoJSON under `data/raw/<source_id>/<YYYY-MM-DD>/`.
   - Save SHA-256 checksum and metadata sidecar.
3. Parse to staging
   - Preserve original row/page/cell reference.
   - Do not normalize away original names or addresses.
4. Normalize
   - Map fields to canonical schema.
   - Normalize whitespace, phone formatting and administrative units only in separate normalized columns.
5. Match and deduplicate
   - Strong keys: tax ID, official decision number + issuing authority, official registry ID.
   - Medium keys: normalized name + exact address + province.
   - Fuzzy name similarity only creates a review candidate; never auto-merge solely on fuzzy match.
6. Geocode
   - Prefer official coordinates/official GIS boundary.
   - Otherwise geocode address and save provider, timestamp, precision, confidence and review status.
   - Do not publish commune-centroid geocoding as a precise facility location.
7. Verify
   - Verify legal recognition and operating status separately.
   - Expired OCOP certificates must not be shown as currently valid.
   - Distinguish planned/established/under-construction/operating industrial assets.
8. Publish
   - Only records passing publication rules are included in public map API.
   - Keep unverified records in an internal review queue.
9. Monitor
   - Track source freshness, broken URLs, expired certificates, changed addresses and status changes.

## Suggested publication gates
- `official_verified`: eligible for official badge if legal basis is current.
- `cross_checked`: display with “đã đối chiếu nguồn”, not “đã xác minh chính thức”.
- `unverified`: internal only by default; optionally public with an explicit “chưa xác minh” label after product/legal review.
- `rejected`: never publish.

## Suggested refresh schedule
- OCOP recognition and products: monthly, plus event-driven updates from provincial decisions.
- Industrial parks/clusters: quarterly; legal decisions and operating status on event-driven basis.
- Aggregate indicators: at the source's reporting cadence.
- Geospatial boundaries: whenever a new/adjusted decision or official GIS dataset is issued.
