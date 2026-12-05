-- osm2pgsql flex config cho Vietnam Map (cần osm2pgsql >= 1.9)
-- Chỉ nhập những gì app cần: địa điểm (POI), địa chỉ, đơn vị hành chính.
-- Đường xá và nền bản đồ đã do Planetiler (tile) và Valhalla (chỉ đường) xử lý.

local tables = {}

tables.pois = osm2pgsql.define_table({
    name = 'pois',
    schema = 'osm',
    ids = { type = 'any', id_column = 'osm_id', type_column = 'osm_type' },
    columns = {
        { column = 'name', type = 'text' },
        { column = 'name_vi', type = 'text' },
        { column = 'name_en', type = 'text' },
        { column = 'category', type = 'text', not_null = true },
        { column = 'subcategory', type = 'text' },
        { column = 'housenumber', type = 'text' },
        { column = 'street', type = 'text' },
        { column = 'phone', type = 'text' },
        { column = 'website', type = 'text' },
        { column = 'opening_hours', type = 'text' },
        { column = 'tags', type = 'jsonb' },
        { column = 'geom', type = 'point', projection = 4326, not_null = true },
    },
    indexes = {
        { column = 'geom', method = 'gist' },
        { column = 'category', method = 'btree' },
    },
})

tables.addresses = osm2pgsql.define_table({
    name = 'addresses',
    schema = 'osm',
    ids = { type = 'any', id_column = 'osm_id', type_column = 'osm_type' },
    columns = {
        { column = 'housenumber', type = 'text', not_null = true },
        { column = 'street', type = 'text' },
        { column = 'subdistrict', type = 'text' },
        { column = 'city', type = 'text' },
        { column = 'geom', type = 'point', projection = 4326, not_null = true },
    },
    indexes = {
        { column = 'geom', method = 'gist' },
    },
})

tables.admin = osm2pgsql.define_table({
    name = 'admin_areas',
    schema = 'osm',
    ids = { type = 'relation', id_column = 'osm_id' },
    columns = {
        { column = 'name', type = 'text', not_null = true },
        { column = 'name_en', type = 'text' },
        { column = 'admin_level', type = 'int', not_null = true },
        { column = 'ref', type = 'text' },
        { column = 'geom', type = 'multipolygon', projection = 4326, not_null = true },
    },
    indexes = {
        { column = 'geom', method = 'gist' },
        { column = 'admin_level', method = 'btree' },
    },
})

-- Thứ tự ưu tiên khoá tag để xếp loại địa điểm.
-- craft = làng nghề / thủ công; industrial = khu, cụm công nghiệp.
local CATEGORY_KEYS = {
    'amenity', 'shop', 'tourism', 'historic', 'craft', 'office',
    'leisure', 'healthcare', 'industrial', 'man_made', 'place_of_worship',
}

-- Bỏ các giá trị không có ích cho người dùng tìm kiếm.
local IGNORED = {
    amenity = { parking_space = true, bench = true, waste_basket = true, vending_machine = true,
                bicycle_parking = true, waste_disposal = true, recycling = true },
    man_made = { pipeline = true, tower = true, mast = true, survey_point = true, pole = true },
}

local function classify(tags)
    for _, key in ipairs(CATEGORY_KEYS) do
        local value = tags[key]
        if value and value ~= 'no' and value ~= 'yes' then
            if not (IGNORED[key] and IGNORED[key][value]) then
                return key, value
            end
        elseif value == 'yes' then
            return key, nil
        end
    end
    if tags.landuse == 'industrial' and tags.name then
        return 'industrial', 'estate'
    end
    if tags.place == 'village' or tags.place == 'hamlet' then
        return 'place', tags.place
    end
    return nil, nil
end

local function poi_row(object, category, sub)
    local t = object.tags
    return {
        name = t.name,
        name_vi = t['name:vi'],
        name_en = t['name:en'],
        category = category,
        subcategory = sub,
        housenumber = t['addr:housenumber'],
        street = t['addr:street'],
        phone = t.phone or t['contact:phone'],
        website = t.website or t['contact:website'],
        opening_hours = t.opening_hours,
        tags = t,
    }
end

local function maybe_address(object, geom)
    local t = object.tags
    if t['addr:housenumber'] then
        tables.addresses:insert({
            housenumber = t['addr:housenumber'],
            street = t['addr:street'],
            subdistrict = t['addr:subdistrict'] or t['addr:quarter'],
            city = t['addr:city'] or t['addr:province'],
            geom = geom,
        })
    end
end

function osm2pgsql.process_node(object)
    local category, sub = classify(object.tags)
    local geom = object:as_point()
    if category and object.tags.name then
        local row = poi_row(object, category, sub)
        row.geom = geom
        tables.pois:insert(row)
    end
    maybe_address(object, geom)
end

function osm2pgsql.process_way(object)
    if not object.is_closed then return end
    local category, sub = classify(object.tags)
    local has_addr = object.tags['addr:housenumber'] ~= nil
    if not ((category and object.tags.name) or has_addr) then return end

    local geom = object:as_polygon():centroid()
    if category and object.tags.name then
        local row = poi_row(object, category, sub)
        row.geom = geom
        tables.pois:insert(row)
    end
    maybe_address(object, geom)
end

function osm2pgsql.process_relation(object)
    local t = object.tags
    if t.type == 'boundary' and t.boundary == 'administrative' and t.name and t.admin_level then
        local level = tonumber(t.admin_level)
        -- 2 = quốc gia, 4 = tỉnh/thành, 6 = quận/huyện (cũ), 8 = phường/xã
        if level and level >= 2 and level <= 8 then
            tables.admin:insert({
                name = t.name,
                name_en = t['name:en'],
                admin_level = level,
                ref = t.ref or t['ref:VN'],
                geom = object:as_multipolygon(),
            })
        end
        return
    end

    if t.type == 'multipolygon' and t.name then
        local category, sub = classify(t)
        if category then
            local row = poi_row(object, category, sub)
            row.geom = object:as_multipolygon():centroid()
            tables.pois:insert(row)
        end
    end
end
