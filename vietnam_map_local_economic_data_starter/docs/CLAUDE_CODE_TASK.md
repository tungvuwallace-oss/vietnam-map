# Claude Code task brief — implement the Vietnam Map data ingestion foundation

You are working in the Vietnam Map repository. The user has supplied this starter package.

## Mission
Implement an auditable ingestion and publication pipeline for:
- OCOP entities/products/locations.
- Industrial parks and industrial clusters.

## Phase 0 — inspect before changing
1. Inspect the repository and identify frontend, backend, database, map stack, deployment and current data model.
2. Do not overwrite existing code.
3. Report conflicts between this package schema and existing application schema.
4. Propose migrations before executing destructive changes.

## Phase 1 — data foundation
1. Create source registry and provenance model.
2. Implement migrations equivalent to `sql/001_init.sql`, adapting to existing conventions.
3. Add CSV import endpoints/CLI for templates in `data/processed/`.
4. Add validation for required fields, enumerations, coordinates, star rating, date order and source provenance.
5. Implement duplicate candidate detection; fuzzy matching must go to manual review, not auto-merge.
6. Add GeoJSON import/export for industrial boundaries.
7. Add admin review queue for `unverified` and ambiguous records.

## Phase 2 — acquisition adapters
Build source adapters only after checking availability and terms:
- National OCOP indicators at mtqg.gov.vn (aggregate data only).
- nongthonmoi.gov.vn and provincial OCOP portals for record-level lists.
- MOIT and provincial Department of Industry and Trade sources for CCN.
- Provincial industrial-zone management boards and approved planning decisions for KCN/KKT.

Do not bypass access controls, authentication or anti-bot protections. Prefer official data sharing, APIs and bulk files.

## Phase 3 — map APIs
Provide:
- `/api/map/ocop/entities`
- `/api/map/ocop/products`
- `/api/map/industrial-parks`
- `/api/map/industrial-clusters`
- `/api/map/search`
- detail endpoints with source provenance and verification badge.

Add spatial filters: viewport bounding box, radius, province/commune, category, rating, legal status and operating status.

## Phase 4 — user interface
- Layer toggles for OCOP, KCN, CCN.
- Marker clustering at low zoom.
- Polygon rendering at high zoom.
- Detail panel with source, last verified date and status.
- Separate planned vs actual boundaries.
- Never show aggregate province totals as individual map markers.

## Phase 5 — tests and reporting
- Unit tests for schemas and status transitions.
- Import fixture tests.
- Duplicate review tests.
- Spatial query tests.
- Data coverage dashboard by province and source.
- Export report listing missing provinces and records without coordinates.

## Acceptance criteria
- Every public record has traceable source provenance.
- Every map feature has a valid geometry or is excluded from the point layer.
- No fabricated or inferred legal/operating status.
- Planned assets are visually distinct from operating assets.
- OCOP certificate expiry is reflected in the public status.
- Admin can correct, merge, reject and re-verify records with audit trail.
- The system can ingest additional provinces and source adapters without changing the core schema.
