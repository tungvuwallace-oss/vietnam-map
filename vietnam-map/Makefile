# Vietnam Map — lệnh tắt. Chạy `make help` để xem danh sách.
.PHONY: help setup infra data tiles provinces routing index dev test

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
