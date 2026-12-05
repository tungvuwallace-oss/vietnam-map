# Vietnam Map — lệnh tắt. Chạy `make help` để xem danh sách.
.PHONY: help setup infra data tiles provinces routing index dev test econ-migrate econ-seed econ-import econ-report econ-export

help:
	@echo "make setup      Cài thư viện Node, tạo .env"
	@echo "make infra      Bật PostGIS, OpenSearch, tile server (Docker)"
	@echo "make data       Tải OSM Việt Nam + nhập vào PostGIS"
	@echo "make tiles      Build bản đồ nền vietnam.pmtiles (Planetiler)"
	@echo "make provinces  Cắt gói offline theo tỉnh (cần pmtiles CLI)"
	@echo "make routing    Bật Valhalla (lần đầu tự build đồ thị, 10–30 phút)"
	@echo "make index      Đổ địa điểm sang OpenSearch"
	@echo "make dev        Chạy API (3001) và web (5173)"
	@echo "make test       Chạy unit test"
	@echo "make econ-migrate  Tạo/cập nhật schema econ (OCOP, KCN, CCN)"
	@echo "make econ-seed     Nạp danh mục nguồn + 34 tỉnh/thành"
	@echo "make econ-import DIR=…  Nạp và xuất bản mọi CSV template trong thư mục"
	@echo "make econ-report   Báo cáo độ phủ dữ liệu kinh tế"
	@echo "make econ-export   Xuất GeoJSON/CSV ra data/output/econ"

setup:
	@[ -f .env ] || cp .env.example .env
	npm install

infra:
	docker compose up -d db search tiles

data:
	bash pipeline/scripts/01_download_osm.sh
	bash pipeline/scripts/02_import_postgis.sh

tiles:
	bash pipeline/scripts/03_build_tiles.sh

provinces:
	bash pipeline/scripts/04_extract_provinces.sh

routing:
	docker compose up -d routing

index:
	npm run index:search

dev:
	npx concurrently -n api,web "npm run dev:api" "npm run dev:web"

test:
	npm test

# ── Lớp dữ liệu kinh tế (docs/ECON_DATA_PLAN.md) ──
econ-migrate:
	npm run econ -w @vnmap/api -- migrate

econ-seed:
	npm run econ -w @vnmap/api -- seed-reference ../Vietnam_Map_Local_Data_CSV_PostGIS

econ-import:
	@[ -n "$(DIR)" ] || { echo "Dùng: make econ-import DIR=đường/dẫn/thư/mục"; exit 1; }
	npm run econ -w @vnmap/api -- import-dir "$(abspath $(DIR))" --publish

econ-report:
	npm run econ -w @vnmap/api -- report

econ-export:
	npm run econ -w @vnmap/api -- export "$(abspath data/output/econ)"
