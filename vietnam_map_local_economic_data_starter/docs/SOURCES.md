# Source registry and acquisition plan

Access status is not guaranteed by this document. Re-check each URL, terms of use, availability, and update cadence before production ingestion.

## OCOP

| Source | URL | What it can support | Priority | Caution |
|---|---|---|---|---|
| National target program OCOP entity indicator | https://mtqg.gov.vn/chi-tieu/OCOP-06 | National and provincial aggregate counts of OCOP entities | P0 | Aggregate indicator, not row-level directory |
| National target program OCOP product indicator | https://mtqg.gov.vn/chi-tieu/OCOP-04 | Aggregate count of OCOP products still valid | P0 | Aggregate indicator, not row-level product list |
| National target program rural development domain | https://mtqg.gov.vn/linh-vuc/ntm | Related OCOP indicators and province breakdown | P0 | Verify definitions and reporting date |
| National New Rural Development portal | https://nongthonmoi.gov.vn/ | Official program information, documents and potentially product/subject directory | P0 | Inspect current search/export/API capability |
| OCOP portal | https://ocop.gov.vn/ | Program/product/subject information if accessible | P1 | Confirm whether records are current and reusable |
| Provincial OCOP portals | Each provincial portal | Subject lists, product certificates, decisions, local addresses | P0 | One adapter per province; preserve source and historical province labels |
| Provincial agriculture/environment departments | Provincial official portals | Recognition decisions, lists and annual reports | P0 | Prefer signed decisions and attachments |

### Baseline national OCOP figures (snapshot 2026-11-17)
- OCOP entities total: 9,324.
- OCOP products still valid: 17,638.
- Enterprise subjects: 1,924.
- Cooperative subjects: 2,574.
- Production establishments/household businesses: 4,548.
- Cooperative groups: 278.

Sources:
- https://mtqg.gov.vn/chi-tieu/OCOP-06
- https://mtqg.gov.vn/chi-tieu/OCOP-04
- https://mtqg.gov.vn/linh-vuc/ntm

These figures are a quality-control baseline only. Do not create 9,324 fake rows from these counts.

## Industrial clusters (CCN)

| Source | URL | What it can support | Priority | Caution |
|---|---|---|---|---|
| Ministry of Industry and Trade — Circular 14/2024 explainer | https://moit.gov.vn/tin-tuc/phat-trien-cong-nghiep/bo-cong-thuong-ban-hanh-quy-dinh-che-do-bao-cao-dinh-ky-ve-cum-cong-nghiep-co-so-du-lieu-cum-cong-nghiep-ca-nuoc-va-mot-.html | Legal basis for national CCN database and provincial reporting | P0 | The article describes governance, not a public bulk export |
| Government legal portal — Circular 14/2024 | https://vanban.chinhphu.vn/?classid=1&docid=210968&pageid=27160 | Official legal text and attachment | P0 | Download and parse annexes |
| MOIT consolidated text 137/2026/VBHN-TT-BCT | https://moit.gov.vn/upload/2005517/fck/files/13_11_VAN_BAN_HOP_NHAT_THONG_TU_8badd.pdf | Consolidated text of Circular 14/2024 and amendments | P0 | Confirm document number/date; legal text may have future-effective changes |
| Circular 69/2026/TT-BCT | https://congbao.chinhphu.vn/van-ban/thong-tu-so-69-2026-tt-bct-470895/70082.htm | Amendment to Circular 14/2024 | P0 | Effective 18/12/2026; package date 05/12/2026 means not yet effective |
| MOIT national industrial-cluster database governance | https://moit.gov.vn/tin-tuc/bo-cong-thuong-ban-hanh-quy-dinh-moi-ve-quan-ly-phat-trien-cum-cong-nghiep.html | Current policy and reporting direction | P0 | Request official data extract from competent authority |
| Provincial Departments of Industry and Trade | Provincial official portals | CCN lists, establishment decisions, investment infrastructure status, reports | P0 | Need provincial-by-provincial extraction and verification |

## Industrial parks (KCN), export-processing zones (KCX), economic zones (KKT)

| Source | URL | What it can support | Priority | Caution |
|---|---|---|---|---|
| Ministry of Planning and Investment data catalog (legacy ministry portal) | https://www.mpi.gov.vn/portal/Pages/2025-1-8/Sua-doi-bo-sung-Danh-muc-co-so-du-lieu-Danh-muc-duc645p2.aspx | Identifies a specialized database for industrial parks/economic zones | P0 | Verify current agency ownership and access route after government restructuring |
| Provincial KCN/KKT management boards | Provincial official portals | Established parks, developers, areas, status and decisions | P0 | Official source of record for each province |
| Provincial master plans and approved appendices | Government gazette / provincial portals | Planned KCN/KKT and planning boundaries | P0 | Planned is not established or operating |
| Government legal gazette | https://congbao.chinhphu.vn/ | Legal decisions and approved plans | P0 | Parse annex tables and preserve decision metadata |

## Source acquisition rules
1. Request machine-readable CSV/XLSX/GeoJSON/API from the data owner first.
2. If only PDF is available, preserve original PDF and extract tables with page references.
3. If a portal provides interactive maps, check for official export/API and terms before automated access.
4. Record every source snapshot with date and checksum.
5. Do not assume the prior name or boundary of a province is the current administrative name.
6. For a national coverage claim, report actual source coverage and unresolved provinces.
