-- Phantom Postal server: postal map, commands, map building.
-- Created by BlckPhantom
-- Concept ported from DevBlocky's nearest-postal (FiveM, MIT).
-- Code rewritten for the FasterMP API.
-- The server owns the postal map. Clients get a copy to draw the
-- dial and marker; admin edits happen here and push to everyone.

local cfg = Config or {}
local postals = store.get("postals")  -- list of {code,x,y,z}

local function save() pcall(store.set, "postals", postals) end

local function seed()
    postals = {}
    if cfg.use_default_postals ~= false then
        for _, p in ipairs(cfg.default_postals or {}) do
            if type(p) == "table" and tonumber(p.code)
                and tonumber(p.x) and tonumber(p.y) then
                postals[#postals + 1] = {
                    code = math.floor(tonumber(p.code)),
                    x = tonumber(p.x), y = tonumber(p.y),
                    z = tonumber(p.z) or 0,
                }
            end
        end
    end
    save()
end

if type(postals) ~= "table" then seed() end

local function reply(id, text)
    if id == 0 then
        print("[phantompostal] " .. text)
    else
        notice(id, text)
    end
end

local function panel(id, title, lines)
    if id == 0 then
        print("[phantompostal] " .. title)
        for _, line in ipairs(lines) do
            print("[phantompostal] " .. line)
        end
    else
        net.emit(id, "phantompostal:panel", title, lines, 25)
    end
end

local function xyz(pos)
    if type(pos) ~= "table" then return nil end
    local x = pos.x or pos[1]
    local y = pos.y or pos[2]
    local z = pos.z or pos[3] or 0
    if type(x) ~= "number" or type(y) ~= "number" then return nil end
    return x, y, z
end

local function find(code)
    for i, p in ipairs(postals) do
        if p.code == code then return p, i end
    end
    return nil
end

local function valid_code(code)
    return code and code == math.floor(code)
        and code >= (cfg.code_min or 1)
        and code <= (cfg.code_max or 99999)
end

-- Push the map to one client in chunks (net cap is 1 MiB).
local CHUNK = 400
local function push_map(id)
    local total = math.max(1, math.ceil(#postals / CHUNK))
    for c = 1, total do
        local items = {}
        for i = (c - 1) * CHUNK + 1, math.min(c * CHUNK, #postals) do
            local p = postals[i]
            items[#items + 1] = { p.code, p.x, p.y, p.z }
        end
        net.emit(id, "phantompostal:map", {
            chunk = c, total = total, items = items,
            dial_default = cfg.dial_default ~= false,
            ui_style = cfg.ui_style or "phantom",
            update_ms = cfg.update_ms or 500,
            arrive_radius = cfg.arrive_radius or 100,
            marker_kind = cfg.marker_kind or "next",
            map_numbers = cfg.map_numbers ~= false,
            map_numbers_label = cfg.map_numbers_label or "Postal",
            map_numbers_spread = cfg.map_numbers_spread or 300,
            gps_route = cfg.gps_route ~= false,
        })
    end
end

local function push_all()
    for _, p in ipairs(players()) do push_map(p.id) end
end

on("player_joined", function(p) push_map(p.id) end)

local function nearest(x, y)
    local best, best_d = nil, nil
    for _, p in ipairs(postals) do
        local dx, dy = p.x - x, p.y - y
        local d = math.sqrt(dx * dx + dy * dy)
        if not best_d or d < best_d then best, best_d = p, d end
    end
    return best, best_d
end

local function compass(dx, dy)
    -- GTA heading: 0 = north (+y), clockwise.
    local dirs = { "north", "northeast", "east", "southeast",
        "south", "southwest", "west", "northwest" }
    local ang = math.deg(math.atan(dx, dy)) % 360
    return dirs[math.floor((ang + 22.5) / 45) % 8 + 1]
end

----------------------------------------------------------------------
-- Player commands
----------------------------------------------------------------------

register_command("postal", function(source, args)
    local arg = string.lower(args[1] or "")
    if arg == "" or arg == "clear" then
        if source ~= 0 then net.emit(source, "phantompostal:goto", nil) end
        reply(source, "Postal route cleared.")
        return
    end
    if arg == "nearest" then
        local p = player(source)
        local x, y = nil, nil
        if p then x, y = xyz(p.pos) end
        if not x then reply(source, "Could not read your position.") return end
        local best, d = nearest(x, y)
        if not best then
            reply(source, "No postal codes on this server yet.")
            return
        end
        reply(source, "Nearest postal " .. best.code .. ", "
            .. math.floor(d + 0.5) .. "m "
            .. compass(best.x - x, best.y - y) .. ".")
        return
    end
    local code = tonumber(arg)
    if not valid_code(code) then
        reply(source, "Usage: /postal <code> | /postal nearest | /postal clear")
        return
    end
    local p = find(code)
    if not p then
        reply(source, "Postal " .. code .. " is not on the map yet.")
        return
    end
    if source ~= 0 then
        net.emit(source, "phantompostal:goto",
            { code = p.code, x = p.x, y = p.y, z = p.z })
    end
    if cfg.gps_route ~= false then
        reply(source, "Route set: postal " .. code .. ".")
    else
        reply(source, "Marker set: postal " .. code .. ".")
    end
end, { help = "GPS route to a postal code, or nearest/clear",
       usage = "/postal <code> | nearest | clear" })

register_command("whereami", function(source)
    local p = player(source)
    local x, y = nil, nil
    if p then x, y = xyz(p.pos) end
    if not x then reply(source, "Could not read your position.") return end
    local best, d = nearest(x, y)
    if not best then
        reply(source, "No postal codes on this server yet.")
        return
    end
    reply(source, "Nearest postal " .. best.code .. ", "
        .. math.floor(d + 0.5) .. "m "
        .. compass(best.x - x, best.y - y) .. ".")
end, { help = "Nearest postal code and distance" })

register_command("postalhide", function(source)
    if source ~= 0 then net.emit(source, "phantompostal:dial", false) end
    reply(source, "Postal HUD hidden. /postalshow brings it back.")
end, { help = "Hide the postal HUD" })

register_command("postalshow", function(source)
    if source ~= 0 then net.emit(source, "phantompostal:dial", true) end
    reply(source, "Postal HUD shown.")
end, { help = "Show the postal HUD" })

register_command("postallist", function(source)
    if #postals == 0 then
        reply(source, "No postal codes yet. Admins build the map"
            .. " with /postaladd <code> standing at each spot.")
        return
    end
    local p = player(source)
    local x, y = nil, nil
    if p then x, y = xyz(p.pos) end
    local sorted = {}
    for _, e in ipairs(postals) do
        local d = nil
        if x then
            local dx, dy = e.x - x, e.y - y
            d = math.sqrt(dx * dx + dy * dy)
        end
        sorted[#sorted + 1] = { code = e.code, d = d }
    end
    table.sort(sorted, function(a, b)
        if a.d and b.d then return a.d < b.d end
        return a.code < b.code
    end)
    local lines = {}
    for i = 1, math.min(15, #sorted) do
        local s = sorted[i]
        lines[#lines + 1] = "Postal " .. s.code
            .. (s.d and (" - " .. math.floor(s.d + 0.5) .. "m") or "")
    end
    if #sorted > 15 then
        lines[#lines + 1] = "...and " .. (#sorted - 15) .. " more"
    end
    panel(source, "Postal codes (" .. #postals .. " total)", lines)
end, { help = "List postal codes (nearest first)" })

----------------------------------------------------------------------
-- Admin map building
----------------------------------------------------------------------

register_command("postaladd", function(source, args)
    local code = tonumber(args[1])
    if not valid_code(code) then
        reply(source, "Usage: /postaladd <code> ("
            .. (cfg.code_min or 1) .. "-" .. (cfg.code_max or 99999) .. ")")
        return
    end
    local p = player(source)
    local x, y, z = nil, nil, nil
    if p then x, y, z = xyz(p.pos) end
    if not x then reply(source, "Could not read your position.") return end
    local existing = find(code)
    if existing then
        existing.x, existing.y, existing.z = x, y, z
        save(); push_all()
        reply(source, "Postal " .. code .. " moved to your position.")
    else
        postals[#postals + 1] = { code = code, x = x, y = y, z = z }
        save(); push_all()
        reply(source, "Postal " .. code .. " added. Map now has "
            .. #postals .. " codes.")
    end
end, { help = "Add/move a postal code here (admin)",
       restricted = true, usage = "/postaladd <code>" })

register_command("postalremove", function(source, args)
    local code = tonumber(args[1])
    local _, i = find(code or -1)
    if not i then
        reply(source, "Postal " .. tostring(args[1]) .. " not found.")
        return
    end
    table.remove(postals, i)
    save(); push_all()
    reply(source, "Postal " .. code .. " removed. Map now has "
        .. #postals .. " codes.")
end, { help = "Remove a postal code (admin)",
       restricted = true, usage = "/postalremove <code>" })

register_command("postalexport", function(source)
    local sorted = {}
    for _, p in ipairs(postals) do sorted[#sorted + 1] = p end
    table.sort(sorted, function(a, b) return a.code < b.code end)
    local lines = { "-- Phantom Postal export: " .. #sorted .. " codes" }
    for _, p in ipairs(sorted) do
        lines[#lines + 1] = string.format(
            "{ code = %d, x = %.1f, y = %.1f, z = %.1f },",
            p.code, p.x, p.y, p.z or 0)
    end
    for _, line in ipairs(lines) do
        print("[phantompostal] " .. line)
    end
    if source ~= 0 then
        panel(source, "Postal export (" .. #sorted .. " codes)", lines)
        reply(source, "Export printed to server console and your F9.")
    end
end, { help = "Print the postal map for sharing (admin)",
       restricted = true })

register_command("postalreset", function(source)
    seed(); push_all()
    reply(source, "Postal map reset to config defaults: "
        .. #postals .. " codes.")
end, { help = "Reset postal map to config defaults (admin)",
       restricted = true })

register_command("postalhelp", function(source)
    panel(source, "Phantom Postal commands", {
        "/postal <code> - GPS route to that code",
        "/postal nearest - nearest code + distance",
        "/postal clear - remove route/marker",
        "/whereami - nearest code + distance",
        "/postallist - codes near you",
        "/postalhide /postalshow - HUD on/off",
        "/postaladd <code> - stamp code here (admin)",
        "/postalremove <code> - remove code (admin)",
        "/postalexport - print map to share (admin)",
        "/postalreset - back to config defaults (admin)",
        "Created by BlckPhantom",
    })
end, { help = "Phantom Postal commands" })

----------------------------------------------------------------------
-- Exports for other resources
----------------------------------------------------------------------

provide("postal_coords", function(code)
    local p = find(tonumber(code) or -1)
    if not p then return nil end
    return { code = p.code, x = p.x, y = p.y, z = p.z }
end)

provide("nearest_postal", function(x, y)
    x, y = tonumber(x), tonumber(y)
    if not x or not y then return nil end
    local best, d = nearest(x, y)
    if not best then return nil end
    return { code = best.code, distance = d,
             x = best.x, y = best.y, z = best.z }
end)

print("Phantom Postal v1.2.0 ready. Created by BlckPhantom. "
    .. #postals .. " postal code(s) on the map")
