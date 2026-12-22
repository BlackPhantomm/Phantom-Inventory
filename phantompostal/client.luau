-- Phantom Postal client: the HUD, zone banners, map numbers, blips,
-- the /postal route, and the editor's half that needs the game.
-- Created by BlckPhantom
-- Concept ported from DevBlocky's nearest-postal (FiveM, MIT).

local EVENT = "phantompostal:"

local postals = {}        -- list of {code,x,y,z,zone}
local grid = {}           -- "gx,gy" -> list of postal entries
local CELL = 500
local zones = {}          -- id -> {id,name,color}
local blips = {}
local conf = {
    dial_default = true, ui_style = "phantom", update_ms = 500,
    arrive_radius = 100, marker_kind = "next", map_numbers = true,
    map_numbers_label = "Postal", map_mode = "all", spread = 300,
    near_radius = 1500, zone_banner = true, gps_route = true, text = {},
}
local dial_on = true
local my_mode = nil       -- this player's /postalmap choice
local route_active = false
local target = nil        -- {code,x,y,z}
local last_text = nil
local chunks = {}
local here_zone = nil     -- zone id the player is in
local maybe_zone, maybe_n = nil, 0
local numbers_key = nil
local near_center = nil
local editor_open = false
local sweeping = false
local has_gps = nil       -- what the server said, when a GPS is needed
local covered = false     -- the inventory is up: nothing over it

local function gps_ok() return not conf.need_gps or has_gps == true end

local function say(key, ...)
    local s = (conf.text and conf.text[key]) or key
    if select("#", ...) > 0 then return string.format(s, ...) end
    return s
end

----------------------------------------------------------------------
-- Where am I
----------------------------------------------------------------------

local function own_pos()
    local ok, m = pcall(me)
    if not ok or not m then return nil end
    local ok2, rec = pcall(player, m.id)
    if not ok2 or not rec or type(rec.pos) ~= "table" then return nil end
    local x = rec.pos.x or rec.pos[1]
    local y = rec.pos.y or rec.pos[2]
    local z = rec.pos.z or rec.pos[3] or 0
    if type(x) ~= "number" or type(y) ~= "number" then return nil end
    return x, y, z, rec.heading
end

local function rebuild_grid()
    grid = {}
    for _, p in ipairs(postals) do
        local key = math.floor(p.x / CELL) .. "," .. math.floor(p.y / CELL)
        grid[key] = grid[key] or {}
        table.insert(grid[key], p)
    end
end

-- Nearest via expanding grid rings; a full scan for small maps.
local function nearest(x, y)
    if #postals == 0 then return nil, nil end
    local best, best_d = nil, nil
    local function check(p)
        local dx, dy = p.x - x, p.y - y
        local d = math.sqrt(dx * dx + dy * dy)
        if not best_d or d < best_d then best, best_d = p, d end
    end
    if #postals <= 200 then
        for _, p in ipairs(postals) do check(p) end
        return best, best_d
    end
    local cx, cy = math.floor(x / CELL), math.floor(y / CELL)
    for ring = 0, 40 do
        for gx = cx - ring, cx + ring do
            for gy = cy - ring, cy + ring do
                if ring == 0 or gx == cx - ring or gx == cx + ring
                    or gy == cy - ring or gy == cy + ring then
                    for _, p in ipairs(grid[gx .. "," .. gy] or {}) do check(p) end
                end
            end
        end
        -- Once best is closer than the next ring's nearest edge, done.
        if best_d and best_d < ring * CELL then break end
        if ring * CELL > 20000 then break end
    end
    if not best then
        for _, p in ipairs(postals) do check(p) end
    end
    return best, best_d
end

-- Postals within `r` metres, for the HUD's radar.
local RADAR = 350
local function around(x, y, r, most)
    local out = {}
    local cx, cy = math.floor(x / CELL), math.floor(y / CELL)
    local reach = math.ceil(r / CELL)
    local function check(p)
        local dx, dy = p.x - x, p.y - y
        if dx * dx + dy * dy <= r * r then out[#out + 1] = { p, dx, dy } end
    end
    if #postals <= 200 then
        for _, p in ipairs(postals) do check(p) end
    else
        for gx = cx - reach, cx + reach do
            for gy = cy - reach, cy + reach do
                for _, p in ipairs(grid[gx .. "," .. gy] or {}) do check(p) end
            end
        end
    end
    table.sort(out, function(a, b) return a[2] * a[2] + a[3] * a[3] < b[2] * b[2] + b[3] * b[3] end)
    while #out > most do table.remove(out) end
    return out
end

local function compass(dx, dy)
    local dirs = { "N", "NE", "E", "SE", "S", "SW", "W", "NW" }
    local ang = math.deg(math.atan2(dx, dy)) % 360
    return dirs[math.floor((ang + 22.5) / 45) % 8 + 1]
end

local function street_at(x, y, z)
    if not (map and map.location) then return nil end
    local ok, l
    if x then ok, l = pcall(map.location, x, y, z or 0) else ok, l = pcall(map.location) end
    if ok and type(l) == "table" then return l.street, l.cross end
    return nil
end

----------------------------------------------------------------------
-- The page: HUD pill, banner, card, editor
----------------------------------------------------------------------

-- The page sits in a small part of the window most of the time, so
-- it never covers anything else. It grows while a banner or card
-- shows, and fills the window for the editor.
local RECTS = {
    hud = { 0.795, 0.10, 0.19, 0.13 },
    wide = { 0.30, 0.02, 0.69, 0.40 },
    full = { 0, 0, 1, 1 },
}
local rect_now = nil
local wide_until = 0
local nui_shown = false
local last_nui_key = nil

local function nui_ok()
    if type(SendNUIMessage) ~= "function" then return false end
    if type(IsNuiReady) == "function" then
        local ok, ready = pcall(IsNuiReady)
        if not ok or not ready then return false end
    end
    return true
end

local function page(msg)
    if type(SendNUIMessage) == "function" then pcall(SendNUIMessage, msg) end
end

local function set_rect(name)
    if rect_now == name then return end
    rect_now = name
    local r = RECTS[name]
    if type(SetNuiRect) == "function" then pcall(SetNuiRect, r[1], r[2], r[3], r[4], true) end
    page({ type = "layout", rect = r, mode = name })
end

local function fit_rect()
    if editor_open then return set_rect("full") end
    if now and now() < wide_until then return set_rect("wide") end
    set_rect("hud")
end

local function grow_for(seconds)
    if now then wide_until = math.max(wide_until, now() + seconds) end
    fit_rect()
    set_timeout(math.floor(seconds * 1000) + 50, fit_rect)
end

local function hide_nui()
    if nui_shown then
        page({ type = "postal", visible = false })
        nui_shown = false
        last_nui_key = nil
    end
end

local function zone_of(p)
    return p and p.zone and zones[p.zone] or nil
end

-- Sent every tick while shown: the radar moves with the player.
local function show_nui(best, d, x, y, heading)
    local dist = best and math.floor(d + 0.5) or nil
    local is_target = target ~= nil and best ~= nil and target.code == best.code
    local z = zone_of(best)
    local near = {}
    if x then
        for _, a in ipairs(around(x, y, RADAR, 14)) do
            local pz = zone_of(a[1])
            near[#near + 1] = { math.floor(a[2]), math.floor(a[3]), a[1].code, pz and pz.color or 0 }
        end
    end
    if not nui_shown then
        if type(SetNuiPersistent) == "function" then pcall(SetNuiPersistent, true) end
        if type(SetNuiVisible) == "function" then pcall(SetNuiVisible, true) end
    end
    fit_rect()
    local ok = pcall(SendNUIMessage, {
        type = "postal", visible = true,
        code = best and best.code or nil, distance = dist, target = is_target,
        zone = z and z.name or nil, color = z and z.color or nil,
        dir = best and x and compass(best.x - x, best.y - y) or nil,
        heading = heading or 0, range = RADAR, near = near,
        text = { postal = say("postal"), no_map = say("no_map"), target = say("target") },
    })
    if ok then
        if not nui_shown then pcall(ui.hide, "hud") end
        nui_shown = true
    end
    return ok
end

local function draw_dial(best, d)
    hide_nui()
    local text, color
    if not best then
        text, color = "Postal --", "dim"
    else
        local dist = math.floor(d + 0.5)
        local z = zone_of(best)
        text = "Postal " .. best.code .. " \194\183 " .. dist .. "m" .. (z and (" \194\183 " .. z.name) or "")
        if target and target.code == best.code then
            color = "accent"
        elseif dist <= 100 then
            color = "good"
        else
            color = "value"
        end
    end
    if text == last_text then return end
    last_text = text
    pcall(ui.show, "hud", 30, { { spans = { { 0, text, color } } } })
end

----------------------------------------------------------------------
-- Map numbers and blips
----------------------------------------------------------------------

local function mode()
    return my_mode or conf.map_mode or "all"
end

local function clear_numbers()
    numbers_key = nil
    if type(map) == "table" and type(map.numbers) == "function" then pcall(map.numbers, nil) end
end

-- Which postals this player's map shows: all, their zone's, or the
-- ones near them. Called when that set can have changed, not each tick.
local function apply_numbers(force)
    if not conf.map_numbers or not gps_ok() or mode() == "off" or #postals == 0 then return clear_numbers() end
    if type(map) ~= "table" or type(map.numbers) ~= "function" then return end
    local m = mode()
    -- Zone mode outside every zone (or with none made yet) shows what is
    -- near, so the map never fills up with every postal.
    local region = here_zone and zones[here_zone] or nil
    if m == "zone" and not region then m = "near" end
    local key = m
    local x, y = own_pos()
    local label = conf.map_numbers_label
    if m == "zone" then
        key = m .. ":" .. tostring(here_zone)
        -- Pointing at a number on the map says "Coral Point · Postal 214".
        label = region.name .. " \194\183 " .. (label or "Postal")
    elseif m == "near" then
        if not x then return end
        local r = conf.near_radius or 1500
        if not force and near_center and numbers_key and numbers_key:sub(1, 5) == "near:" then
            local dx, dy = x - near_center[1], y - near_center[2]
            if math.sqrt(dx * dx + dy * dy) < r / 4 then return end
        end
        near_center = { x, y }
        key = "near:" .. math.floor(x) .. "," .. math.floor(y)
    end
    if not force and key == numbers_key then return end
    numbers_key = key
    local list = {}
    for _, p in ipairs(postals) do
        local show = true
        if m == "zone" then
            show = p.zone == here_zone
        elseif m == "near" then
            local dx, dy = p.x - x, p.y - y
            show = math.sqrt(dx * dx + dy * dy) <= (conf.near_radius or 1500)
        end
        if show then list[#list + 1] = { x = p.x, y = p.y, number = tostring(p.code) } end
        if #list >= 2000 then break end
    end
    if #list == 0 then return clear_numbers() end
    pcall(map.numbers, list, { label = label, spread = conf.spread or 300 })
end

local function apply_marks()
    if type(map) ~= "table" or type(map.marks) ~= "function" then return end
    local list = {}
    for _, b in ipairs(blips) do
        local m = { x = b.x, y = b.y, z = b.z or 0, kind = "place", label = b.label, listed = b.listed or nil }
        if b.icon then
            m.icon = b.icon
            if b.colour then
                if b.icon:find("^blip_ambient_") then m.icon_colour = b.colour else m.colour = b.colour end
            end
        end
        list[#list + 1] = m
    end
    if target and not route_active then
        list[#list + 1] = {
            x = target.x, y = target.y, z = target.z or 0,
            kind = conf.marker_kind or "next", label = ("Postal " .. target.code):sub(1, 32),
        }
    end
    if #list == 0 then pcall(map.marks, nil) else pcall(map.marks, list) end
end

local function release_route()
    if route_active and type(map) == "table" and type(map.waypoint_release) == "function" then
        pcall(map.waypoint_release)
    end
    route_active = false
end

----------------------------------------------------------------------
-- Zones as you drive
----------------------------------------------------------------------

local zone_known = false

local function zone_tick(best)
    if not best then return end
    local z = best.zone or false   -- false: a postal with no zone
    if not zone_known then
        -- Where they spawn: no banner.
        zone_known = true
        here_zone = z
        if mode() == "zone" then apply_numbers() end
        return
    end
    if z == here_zone then
        maybe_zone, maybe_n = nil, 0
        return
    end
    -- Two ticks in a row in the new zone, so a postal on the border
    -- doesn't flicker the banner.
    if z == maybe_zone then maybe_n += 1 else maybe_zone, maybe_n = z, 1 end
    if maybe_n < 2 then return end
    here_zone = z
    maybe_zone, maybe_n = nil, 0
    if mode() == "zone" then apply_numbers() end
    local zone = z and zones[z]
    if zone and conf.zone_banner and not editor_open and not covered then
        if nui_ok() then
            grow_for(4)
            page({ type = "banner", title = say("entering"), name = zone.name, color = zone.color })
        else
            pcall(ui.notify, say("entering") .. " " .. zone.name, 3000)
        end
    end
end

local function tick()
    local x, y, _, heading = own_pos()
    if not x then return end
    local best, d = nearest(x, y)
    zone_tick(best)
    -- "near", and "zone" outside every zone (which shows what is near), follow
    -- the player; apply_numbers only redraws once they've moved a way.
    if mode() == "near" or (mode() == "zone" and not (here_zone and zones[here_zone])) then apply_numbers() end
    if dial_on and gps_ok() and not covered then
        if conf.ui_style == "phantom" and nui_ok() and show_nui(best, d, x, y, heading) then
            -- shown
        else
            draw_dial(best, d)
        end
    end
    if target then
        local dx, dy = target.x - x, target.y - y
        if math.sqrt(dx * dx + dy * dy) <= (conf.arrive_radius or 100) then
            local code = target.code
            target = nil
            last_text = nil
            last_nui_key = nil
            release_route()
            apply_marks()
            pcall(ui.notify, say("arrived", code), 3000)
        end
    end
end

local function hide_hud()
    hide_nui()
    last_text = nil
    pcall(ui.hide, "hud")
end

-- Phantom Inventory fills the screen: the HUD steps aside for it.
set_interval(100, function()
    if not call then return end
    local up = call("phantominventory", "isOpen") == true
    if up == covered then return end
    covered = up
    if up then hide_hud() else tick() end
end)

local timer = nil
local function start_timer()
    if timer then pcall(clear_timer, timer) end
    timer = set_interval(math.max(100, conf.update_ms or 500), tick)
end
start_timer()

----------------------------------------------------------------------
-- From the server
----------------------------------------------------------------------

net.on(EVENT .. "map", function(data)
    if type(data) ~= "table" then return end
    if type(data.settings) == "table" then
        for k, v in pairs(data.settings) do conf[k] = v end
        if dial_on ~= false then dial_on = conf.dial_default ~= false end
    end
    if type(data.zones) == "table" then
        zones = {}
        for _, z in ipairs(data.zones) do zones[z[1]] = { id = z[1], name = z[2], color = z[3] } end
    end
    if type(data.blips) == "table" then blips = data.blips end
    chunks[data.chunk or 1] = data.items or {}
    local got = 0
    for _ in pairs(chunks) do got += 1 end
    if got >= (data.total or 1) then
        postals = {}
        for c = 1, data.total or 1 do
            for _, it in ipairs(chunks[c] or {}) do
                postals[#postals + 1] = { code = it[1], x = it[2], y = it[3], z = it[4] or 0, zone = (it[5] or 0) ~= 0 and it[5] or nil }
            end
        end
        chunks = {}
        rebuild_grid()
        apply_numbers(true)
        apply_marks()
        last_text = nil
        last_nui_key = nil
        start_timer()
        tick()
    end
end)

net.on(EVENT .. "goto", function(dest)
    release_route()
    if type(dest) ~= "table" then
        target = nil
    else
        target = dest
        -- A real GPS route on build 196+; a checkpoint marker otherwise.
        if conf.gps_route and type(map) == "table" and type(map.route) == "function" then
            local ok, set = pcall(map.route, dest.x, dest.y, dest.z or 0)
            route_active = ok and set == true
        end
    end
    last_text = nil
    last_nui_key = nil
    apply_marks()
    tick()
end)

net.on(EVENT .. "dial", function(on)
    dial_on = on == true
    last_text = nil
    last_nui_key = nil
    if dial_on then tick() else hide_nui() pcall(ui.hide, "hud") end
end)

net.on(EVENT .. "gps", function(has)
    if has_gps == has then return end
    has_gps = has == true
    if not gps_ok() then
        hide_hud()
        if target then
            target = nil
            release_route()
            apply_marks()
        end
    else
        tick()
    end
    apply_numbers(true)
end)

net.on(EVENT .. "mapmode", function(m)
    my_mode = m
    apply_numbers(true)
end)

-- /nearestpostal: a card under the HUD. The game adds the street.
net.on(EVENT .. "nearest", function(info)
    if type(info) ~= "table" then return end
    local street, cross = street_at()
    if nui_ok() then
        grow_for(6)
        page({
            type = "card", code = info.code, distance = info.distance, dir = info.dir,
            zone = info.zone, color = info.color, street = street, cross = cross,
            title = say("nearest"),
        })
    else
        pcall(ui.notify, say("nearest") .. " " .. info.code .. " · " .. info.distance .. "m " .. info.dir
            .. (info.zone and (" · " .. info.zone) or "") .. (street and (" · " .. street) or ""), 6000)
    end
end)

net.on(EVENT .. "panel", function(title, lines, seconds)
    local rows = { { band = "title", spans = { { 0, title } } } }
    for _, line in ipairs(lines or {}) do
        rows[#rows + 1] = { spans = { { 0, line } } }
        print("[phantompostal] " .. line)
    end
    pcall(ui.show, "left", 44, rows)
    if seconds then set_timeout(seconds * 1000, function() pcall(ui.hide, "left") end) end
end)

-- Drive mode dropped a postal here: name its street.
net.on(EVENT .. "street", function(code, x, y, z)
    local street = street_at(x, y, z)
    if street then net.emit(EVENT .. "street", code, street) end
end)

net.on(EVENT .. "dropped", function(code)
    page({ type = "toast", kind = "ok", text = "Postal " .. code .. " dropped." })
    if not editor_open then pcall(ui.notify, "Postal " .. tostring(code) .. " dropped.", 1500) end
end)

----------------------------------------------------------------------
-- The editor
----------------------------------------------------------------------

local function take_focus()
    if type(SetNuiFocusKeepInput) == "function" then pcall(SetNuiFocusKeepInput, false) end
    if type(SetNuiFocus) == "function" then pcall(SetNuiFocus, true, true) end
end

local function release_focus()
    if type(SetNuiFocus) == "function" then pcall(SetNuiFocus, false, false) end
    if input and input.capture then pcall(input.capture, false) end
end

local function close_editor()
    if not editor_open then return end
    editor_open = false
    sweeping = false
    release_focus()
    page({ type = "editor_close" })
    fit_rect()
end

net.on(EVENT .. "editor", function(data, status, message, extra)
    if status == "open" then
        editor_open = true
        if type(SetNuiVisible) == "function" then pcall(SetNuiVisible, true) end
        fit_rect()
        take_focus()
    end
    if not editor_open then return end
    page({ type = "editor", data = data, status = status, text = message, extra = extra,
        caps = { numbers = map ~= nil and map.numbers ~= nil, marks = map ~= nil and map.marks ~= nil,
                 location = map ~= nil and map.location ~= nil, route = map ~= nil and map.route ~= nil } })
end)

-- Where the player is, for the editor's map.
set_interval(300, function()
    if not editor_open then return end
    local x, y, z, h = own_pos()
    if x then page({ type = "me", x = x, y = y, z = z, heading = h }) end
end)

local function on_page(name, fn)
    if type(RegisterNUICallback) ~= "function" then return end
    RegisterNUICallback(name, function(data, cb)
        local ok, out = pcall(fn, type(data) == "table" and data or {})
        cb(ok and (out or { ok = true }) or { ok = false, reason = tostring(out) })
    end)
end

on_page("editor", function(d)
    if type(d.action) ~= "string" then return { ok = false } end
    local args = type(d.args) == "table" and d.args or {}
    net.emit(EVENT .. "editor", d.action, args[1], args[2], args[3])
    return { ok = true }
end)

on_page("close", function()
    close_editor()
    return { ok = true }
end)

on_page("here", function()
    local x, y, z = own_pos()
    if not x then return { ok = false } end
    local street = street_at()
    return { ok = true, x = x, y = y, z = z, street = street }
end)

on_page("route", function(d)
    if type(map) ~= "table" or type(map.route) ~= "function" then return { ok = false, reason = "old" } end
    local x, y, z = tonumber(d.x), tonumber(d.y), tonumber(d.z) or 0
    if not x or not y then return { ok = false } end
    release_route()
    local ok, set = pcall(map.route, x, y, z)
    route_active = ok and set == true
    return { ok = route_active }
end)

on_page("street", function(d)
    local street, cross = street_at(tonumber(d.x), tonumber(d.y), tonumber(d.z) or 0)
    return { ok = true, street = street, cross = cross }
end)

-- Street sweep: read the street name at points on a grid around the
-- player; the spots on a street go to the server, which spaces them.
-- A spot where two streets cross counts double: a good place for one.
on_page("sweep", function(d)
    if not (map and map.location) then return { ok = false, reason = "old" } end
    if sweeping then return { ok = false, reason = "busy" } end
    local cx, cy, cz = own_pos()
    if not cx then return { ok = false, reason = "nopos" } end
    local radius = math.clamp(tonumber(d.radius) or 800, 100, 3000)
    local spacing = math.clamp(tonumber(d.spacing) or 180, 25, 2000)
    local step = math.max(20, spacing / 3)
    local pts = {}
    for gx = -radius, radius, step do
        for gy = -radius, radius, step do
            if gx * gx + gy * gy <= radius * radius then pts[#pts + 1] = { cx + gx, cy + gy } end
        end
    end
    sweeping = true
    local i, found, sent = 0, {}, false
    local handle
    handle = set_interval(50, function()
        if not sweeping then
            pcall(clear_timer, handle)
            return
        end
        for _ = 1, 30 do
            i += 1
            local p = pts[i]
            if not p then break end
            local street, cross = street_at(p[1], p[2], cz)
            if street then found[#found + 1] = { x = p[1], y = p[2], z = cz, street = street, cross = cross ~= nil } end
        end
        page({ type = "sweep", done = math.min(i, #pts), total = #pts, found = #found })
        if i >= #pts and not sent then
            sent = true
            sweeping = false
            pcall(clear_timer, handle)
            net.emit(EVENT .. "editor", "sweep", found, spacing)
        end
    end)
    return { ok = true, total = #pts }
end)

on_page("sweep_stop", function()
    sweeping = false
    return { ok = true }
end)

----------------------------------------------------------------------
-- For other resources (an MDT, a dispatch script)
----------------------------------------------------------------------

if provide then
    pcall(provide, "nearest_postal", function()
        local x, y = own_pos()
        if not x then return nil end
        local best, d = nearest(x, y)
        if not best then return nil end
        local z = zone_of(best)
        return { code = best.code, distance = d, x = best.x, y = best.y, z = best.z, zone = z and z.name or nil }
    end)
    pcall(provide, "current_zone", function()
        local z = here_zone and zones[here_zone] or nil
        return z and z.name or nil
    end)
end

----------------------------------------------------------------------
-- Start and stop
----------------------------------------------------------------------

on("nui_ready", function()
    rect_now = nil
    last_nui_key = nil
    last_text = nil
    if editor_open then close_editor() end
    fit_rect()
    tick()
end)

on("resource_stopping", function()
    close_editor()
    hide_nui()
    pcall(ui.hide, "hud")
    pcall(ui.hide, "left")
    release_route()
    if type(map) == "table" and type(map.marks) == "function" then pcall(map.marks, nil) end
    clear_numbers()
end)
