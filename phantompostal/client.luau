-- Phantom Postal client: small postal dial, marker, arrival clear.
-- Created by BlckPhantom
-- Concept ported from DevBlocky's nearest-postal (FiveM, MIT).

local postals = {}        -- list of {code,x,y,z}
local grid = {}           -- "gx,gy" -> list of postal entries
local CELL = 500
local dial_on = true
local update_ms = 500
local arrive_radius = 100
local marker_kind = "next"
local map_numbers = true
local map_numbers_label = "Postal"
local map_numbers_spread = 300
local gps_route = true
local route_active = false
local target = nil        -- {code,x,y,z}
local last_text = nil
local ui_style = "phantom"
local nui_shown = false
local last_nui_key = nil
local chunks = {}

-- Build 196 map numbers + GPS route. Feature-detected and
-- pcall-wrapped so older builds just skip them.
local function clear_map_numbers()
    if type(map) == "table" and type(map.numbers) == "function" then
        pcall(map.numbers, nil)
    end
end

local function apply_map_numbers()
    if not map_numbers then
        clear_map_numbers()
        return
    end
    if type(map) ~= "table" or type(map.numbers) ~= "function" then
        return
    end
    if #postals == 0 then
        clear_map_numbers()
        return
    end
    local list = {}
    for _, p in ipairs(postals) do
        list[#list + 1] = {
            x = p.x, y = p.y, number = tostring(p.code),
        }
    end
    pcall(map.numbers, list, {
        label = map_numbers_label,
        spread = map_numbers_spread,
    })
end

local function release_route()
    if route_active and type(map) == "table"
        and type(map.waypoint_release) == "function" then
        pcall(map.waypoint_release)
    end
    route_active = false
end

local function clear_target_visuals()
    release_route()
    if type(map) == "table" and type(map.marks) == "function" then
        pcall(map.marks, nil)
    end
end

local function rebuild_grid()
    grid = {}
    for _, p in ipairs(postals) do
        local key = math.floor(p.x / CELL) .. "," .. math.floor(p.y / CELL)
        grid[key] = grid[key] or {}
        table.insert(grid[key], p)
    end
end

-- Nearest via expanding grid rings; falls back to full scan when
-- the map is small. Handles 1000+ code maps without scanning all.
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
                    local cell = grid[gx .. "," .. gy]
                    if cell then
                        for _, p in ipairs(cell) do check(p) end
                    end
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

local function own_pos()
    local ok, m = pcall(me)
    if not ok or not m then return nil end
    local ok2, rec = pcall(player, m.id)
    if not ok2 or not rec or type(rec.pos) ~= "table" then return nil end
    local x = rec.pos.x or rec.pos[1]
    local y = rec.pos.y or rec.pos[2]
    if type(x) ~= "number" or type(y) ~= "number" then return nil end
    return x, y
end

-- Phantom HUD: smoked-glass pill under the fuel pill, teal pin
-- ring, big code, small distance. Falls back to the text dial
-- automatically if the web page can't run on this build.
local function nui_ready()
    if type(SendNUIMessage) ~= "function" then return false end
    if type(IsNuiReady) == "function" then
        local ok, ready = pcall(IsNuiReady)
        if not ok or not ready then return false end
    end
    return true
end

local function hide_nui()
    if nui_shown then
        if type(SendNUIMessage) == "function" then
            pcall(SendNUIMessage, { action = "postal", visible = false })
        end
        if type(SetNuiVisible) == "function" then
            pcall(SetNuiVisible, false)
        end
        nui_shown = false
        last_nui_key = nil
    end
end

local function show_nui(best, d)
    local dist = best and math.floor(d + 0.5) or nil
    local is_target = target ~= nil and best ~= nil
        and target.code == best.code
    local key = tostring(best and best.code) .. "/"
        .. tostring(dist) .. "/" .. tostring(is_target)
    if nui_shown and key == last_nui_key then return true end
    if type(SetNuiRect) == "function" then
        pcall(SetNuiRect, 0.855, 0.11, 0.13, 0.085, true)
    end
    if type(SetNuiPersistent) == "function" then
        pcall(SetNuiPersistent, true)
    end
    if type(SetNuiVisible) == "function" then
        pcall(SetNuiVisible, true)
    end
    local ok = pcall(SendNUIMessage, {
        action = "postal", visible = true,
        code = best and best.code or nil,
        distance = dist, target = is_target,
    })
    if ok then
        nui_shown = true
        last_nui_key = key
        pcall(ui.hide, "hud")
    end
    return ok
end

local function draw()
    if not dial_on then return end
    local x, y = own_pos()
    if not x then return end
    local best, d = nearest(x, y)
    if ui_style == "phantom" and nui_ready() and show_nui(best, d) then
        return
    end
    hide_nui()
    local text, color
    if not best then
        text, color = "Postal --", "dim"
    else
        local dist = math.floor(d + 0.5)
        text = "Postal " .. best.code .. " \194\183 " .. dist .. "m"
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
    pcall(ui.show, "hud", 21, {
        { spans = { { 0, text, color } } },
    })
end

local function tick()
    draw()
    if target then
        local x, y = own_pos()
        if x then
            local dx, dy = target.x - x, target.y - y
            if math.sqrt(dx * dx + dy * dy) <= arrive_radius then
                local code = target.code
                target = nil
                last_text = nil
                clear_target_visuals()
                pcall(ui.notify, "Arrived at postal " .. code .. ".", 3000)
            end
        end
    end
end

local timer = nil
local function start_timer()
    if timer then pcall(clear_timer, timer) end
    timer = set_interval(update_ms, tick)
end
start_timer()

net.on("phantompostal:map", function(data)
    if type(data) ~= "table" then return end
    dial_on = data.dial_default ~= false
    ui_style = data.ui_style or "phantom"
    update_ms = data.update_ms or 500
    arrive_radius = data.arrive_radius or 100
    marker_kind = data.marker_kind or "next"
    map_numbers = data.map_numbers ~= false
    map_numbers_label = data.map_numbers_label or "Postal"
    map_numbers_spread = data.map_numbers_spread or 300
    gps_route = data.gps_route ~= false
    chunks[data.chunk or 1] = data.items or {}
    local got = 0
    for _ in pairs(chunks) do got = got + 1 end
    if got >= (data.total or 1) then
        postals = {}
        for c = 1, data.total or 1 do
            for _, it in ipairs(chunks[c] or {}) do
                postals[#postals + 1] = {
                    code = it[1], x = it[2], y = it[3], z = it[4] or 0,
                }
            end
        end
        chunks = {}
        rebuild_grid()
        apply_map_numbers()
        last_text = nil
        start_timer()
        draw()
    end
end)

net.on("phantompostal:goto", function(dest)
    if type(dest) ~= "table" then
        target = nil
        last_text = nil
        clear_target_visuals()
        return
    end
    target = dest
    last_text = nil
    clear_target_visuals()
    -- Real GPS route on build 196+; checkpoint marker otherwise.
    if gps_route and type(map) == "table"
        and type(map.route) == "function" then
        -- map.route returns false (no error) when the game refuses
        -- the waypoint: fall back to the marker then.
        local ok, set = pcall(map.route, dest.x, dest.y, dest.z or 0)
        if ok and set == true then
            route_active = true
            return
        end
    end
    if type(map) == "table" and type(map.marks) == "function" then
        pcall(map.marks, { {
            x = dest.x, y = dest.y, z = dest.z or 0,
            kind = marker_kind,
            label = ("Postal " .. dest.code):sub(1, 32),
        } })
    end
end)

net.on("phantompostal:dial", function(on)
    dial_on = on == true
    last_text = nil
    if dial_on then draw()
    else hide_nui() pcall(ui.hide, "hud") end
end)

on("nui_ready", function()
    last_nui_key = nil
    last_text = nil
    draw()
end)

net.on("phantompostal:panel", function(title, lines, seconds)
    local rows = { { band = "title", spans = { { 0, title } } } }
    for _, line in ipairs(lines or {}) do
        rows[#rows + 1] = { spans = { { 0, line } } }
        print("[phantompostal] " .. line)
    end
    pcall(ui.show, "left", 44, rows)
    if seconds then
        set_timeout(seconds * 1000, function()
            pcall(ui.hide, "left")
        end)
    end
end)

on("resource_stopping", function()
    hide_nui()
    pcall(ui.hide, "hud")
    pcall(ui.hide, "left")
    clear_target_visuals()
    clear_map_numbers()
end)
