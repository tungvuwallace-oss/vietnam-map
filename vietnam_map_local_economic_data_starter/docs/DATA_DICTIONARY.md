# Data dictionary

## Common provenance fields
- `id`: stable internal UUID or generated stable ID.
- `source_id`: FK to `sources_registry`.
- `source_url`: exact URL where the record was found.
- `source_title`: source page/document title.
- `source_document_number`: decision/certificate/document number if available.
- `source_published_at`: source publication date.
- `collected_at`: ingestion timestamp (ISO 8601).
- `last_verified_at`: last manual/automated verification timestamp.
- `verification_status`: `official_verified`, `cross_checked`, `unverified`, `rejected`.
- `verification_notes`: concise review notes.
- `record_status`: domain-specific status, not the verification status.

## OCOP entity
- `entity_type`: `enterprise`, `cooperative`, `cooperative_group`, `household_business`, `production_establishment`, `other`.
- `legal_name`: legal/registered name where applicable.
- `display_name`: public display name.
- `tax_id`: tax code, nullable if not published/available.
- `address_source`: verbatim address from source.
- `address_current`: normalized current address.
- `province_code`, `commune_code`: official administrative codes when verified.
- `latitude`, `longitude`: WGS84 point, nullable until verified.
- `geocode_precision`: precision enum defined in README.
- `website`, `public_phone`: public business contact only.
- `record_status`: `active`, `inactive`, `unknown`.

## OCOP product
- `entity_id`: owner/producer subject.
- `product_name`, `product_group`, `product_description`.
- `star_rating`: 3, 4, 5 or null.
- `recognition_decision_no`, `recognition_date`, `valid_until`.
- `certification_status`: `valid`, `expired`, `revoked`, `unknown`.
- `product_image_url`: only if rights/terms permit.

## OCOP location
- `entity_id`: related subject.
- `location_type`: `production_site`, `store`, `showroom`, `office`, `experience_site`, `other`.
- `name`, `address_source`, `address_current`.
- `latitude`, `longitude`, `geocode_precision`.
- `is_publicly_visitible`: true/false/unknown.

## Industrial park
- `park_type`: `industrial_park`, `export_processing_zone`, `high_tech_park`, `economic_zone`, `other`.
- `legal_status`: `planned`, `established`, `expanded`, `terminated`, `unknown`.
- `operating_status`: `operating`, `under_construction`, `partially_operating`, `not_started`, `suspended`, `unknown`.
- `area_ha_planned`, `area_ha_established`, `area_ha_operating`.
- `occupancy_rate_pct`: nullable and date-stamped.
- `infrastructure_developer`, `investment_decision_no`, `decision_date`.
- `boundary_type`: `planned_boundary`, `actual_boundary`, `unknown`.

## Industrial cluster
- `cluster_type`: `general`, `craft_village`, `agro_processing`, `supporting_industry`, `specialized`, `other`.
- `legal_status`, `operating_status`.
- `area_ha_planned`, `area_ha_established`, `area_ha_operating`.
- `infrastructure_developer`, `establishment_decision_no`, `decision_date`.
- `boundary_type`: `planned_boundary`, `actual_boundary`, `unknown`.

## Spatial data
- Point: `latitude`, `longitude`, SRID 4326.
- Polygon: GeoJSON geometry or WKT in EPSG:4326.
- Store planned and actual boundaries separately; never conflate them.
