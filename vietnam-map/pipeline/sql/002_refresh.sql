-- Đồng bộ địa điểm từ osm.pois vào app.places.
-- Gọi sau mỗi lần nhập OSM:  SELECT app.refresh_places_from_osm();
-- Chỉ ghi đè bản ghi nguồn 'osm' chưa được xác minh — bản đã xác minh/biên tập được giữ nguyên.

CREATE OR REPLACE FUNCTION app.refresh_places_from_osm() RETURNS TABLE (upserted bigint, hidden bigint)
LANGUAGE plpgsql AS $$
DECLARE
  n_up bigint;
  n_hidden bigint;
BEGIN
  IF to_regclass('osm.pois') IS NULL THEN
    RAISE EXCEPTION 'Chưa có bảng osm.pois — hãy chạy pipeline/scripts/02_import_postgis.sh trước';
  END IF;

  WITH src AS (
    SELECT
      p.osm_type || p.osm_id::text                         AS source_ref,
      coalesce(p.name_vi, p.name)                          AS name,
      p.category, p.subcategory,
      nullif(concat_ws(' ', p.housenumber, p.street), '')  AS address,
      prov.name                                            AS province,
      p.phone, p.website, p.opening_hours,
      coalesce(p.tags, '{}'::jsonb)                        AS tags,
      p.geom
    FROM osm.pois p
    LEFT JOIN LATERAL (
      SELECT a.name FROM osm.admin_areas a
      WHERE a.admin_level = 4 AND ST_Intersects(a.geom, p.geom)
      LIMIT 1
    ) prov ON true
    WHERE coalesce(p.name_vi, p.name) IS NOT NULL
  ), up AS (
    INSERT INTO app.places AS t (source, source_ref, name, category, subcategory, address, province,
                                 phone, website, opening_hours, tags, geom, updated_at)
    SELECT 'osm', source_ref, name, category, subcategory, address, province,
           phone, website, opening_hours, tags, geom, now()
    FROM src
    ON CONFLICT (source, source_ref) DO UPDATE SET
      name = EXCLUDED.name, category = EXCLUDED.category, subcategory = EXCLUDED.subcategory,
      address = EXCLUDED.address, province = EXCLUDED.province, phone = EXCLUDED.phone,
      website = EXCLUDED.website, opening_hours = EXCLUDED.opening_hours, tags = EXCLUDED.tags,
      geom = EXCLUDED.geom, updated_at = now()
    WHERE t.verified = false
    RETURNING 1
  )
  SELECT count(*) INTO n_up FROM up;

  -- Địa điểm OSM đã biến mất khỏi bản mới → ẩn (không xoá).
  UPDATE app.places t SET hidden = true, updated_at = now()
  WHERE t.source = 'osm' AND t.verified = false AND t.hidden = false
    AND NOT EXISTS (SELECT 1 FROM osm.pois p WHERE p.osm_type || p.osm_id::text = t.source_ref);
  GET DIAGNOSTICS n_hidden = ROW_COUNT;

  RETURN QUERY SELECT n_up, n_hidden;
END;
$$;
