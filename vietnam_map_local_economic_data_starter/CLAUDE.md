# CLAUDE.md — Vietnam Map Local Economic Data

## Project goal
Build an auditable, source-traceable national geospatial dataset for:
1. OCOP entities and products.
2. Industrial parks (KCN) and industrial clusters (CCN).

This repository is a data engineering starter kit. It does not contain a complete national dataset.

## Non-negotiable data rules
1. Never fabricate entity names, addresses, tax IDs, coordinates, legal decisions, area, occupancy rates, contact details, or operating status.
2. Every imported record must preserve source provenance: `source_id`, `source_url`, `source_title`, `collected_at`, and where possible `source_document_number`.
3. Keep raw source files immutable under `data/raw/<source_key>/<date>/`.
4. Normalize into `data/processed/`; never overwrite raw data.
5. Keep separate fields for legal status, operating status, and verification status.
6. Distinguish planned, established, under-construction, operating, suspended, and dissolved/terminated.
7. A planned KCN/CCN must never be displayed as an operating location.
8. Use WGS84 / EPSG:4326 for latitude-longitude input. Store geometry in PostGIS with SRID 4326.
9. Never invent coordinates from commune-level addresses. Record geocoding precision.
10. Keep historical address and current administrative address separately; retain the original source string.
11. Deduplicate entities conservatively using tax ID, official decision number, exact name + address, and manual review. Do not merge records based on name similarity alone.
12. Do not scrape sites in violation of their terms, robots rules, authentication controls, or rate limits. Prefer official downloads, open APIs, and written data-sharing agreements.
13. Treat statistics pages as aggregate indicators, not row-level records.
14. Preserve source license, attribution, access date, and permitted reuse conditions.
15. Minimize personal data, especially phone numbers and names of individual household producers.

## Current legal/data context snapshot
- Official national OCOP indicator pages show aggregate 2026 figures updated 17/11/2026. They do not constitute a downloadable complete record-level dataset.
- Circular 14/2024/TT-BCT establishes reporting and national industrial-cluster database provisions.
- Circular 69/2026/TT-BCT amends Circular 14/2024 and is stated to take effect on 18/12/2026. As of package date 05/12/2026, it has been issued but is not yet effective. Model this with effective dates; do not prematurely apply future provisions.

## Deliverables to implement
1. Import pipeline for CSV/XLSX/PDF/HTML sources with source metadata.
2. Raw-to-staging-to-published data workflow.
3. Validation and deduplication reports.
4. Geocoding queue with precision and confidence fields.
5. PostGIS migrations using `sql/001_init.sql`.
6. API-ready views for map layers and detail cards.
7. Admin review queue for unverified/ambiguous records.
8. Data freshness dashboard and per-record provenance.
9. Unit tests for schema validation and status transitions.
10. Export GeoJSON/CSV for map frontend.

## Before coding
- Inspect existing application architecture and repository conventions.
- Do not replace existing code or database models without proposing a migration plan.
- Report which official sources are reachable and what file formats/fields they expose.
- If a source has only aggregate counts, record the aggregate only in a separate statistics table.
- Create a source adapter per source; avoid a monolithic scraper.

## Expected first response
Produce:
- repository inventory,
- data model proposal,
- source acquisition matrix,
- list of missing access/data-sharing requirements,
- phased implementation plan.
Then implement only after checking existing project structure.
