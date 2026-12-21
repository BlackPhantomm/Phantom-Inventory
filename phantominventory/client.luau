-- Phantom Inventory client: keys, the page, labels on the ground.
-- Everything it sends is a request: the server checks it.
-- Created by BlckPhantom

local EVENT = "phantominventory:"

local conf = { open_key = "f2", hotkeys = {}, reach = 2.5, text = {}, colours = {} }
local got_config = false
local open = false
local piles = {}
local stashes = {}
local labels = {}
local asked = 0           -- when we last asked the server to open
local defs = {}           -- the item parts, kept for a page that loads again
local recipes = {}
local page_ok = type(SendNUIMessage) == "function"

local function page(msg)
    if page_ok then pcall(SendNUIMessage, msg) end
end

local function pressed(key)
    if not (input and input.pressed) then return false end
    if input.has_key then
        local ok, known = pcall(input.has_key, key)
        if not ok or not known then return false end
    end
    local ok, hit = pcall(input.pressed, key)
    return ok and hit == true
end

local function own_pos()
    local ok, who = pcall(me)
    if not ok or not who then return nil end
    local ok2, rec = pcall(player, who.id)
    if not ok2 or not rec or type(rec.pos) ~= "table" then return nil end
    return rec.pos
end

local function dist(a, b)
    local dx, dy, dz = a.x - b.x, a.y - b.y, (a.z or 0) - (b.z or 0)
    return math.sqrt(dx * dx + dy * dy + dz * dz)
end

local function list_of(v) return type(v) == "table" and v or {} end

----------------------------------------------------------------------
-- The page
----------------------------------------------------------------------

local function release_focus()
    if type(SetNuiFocus) == "function" then pcall(SetNuiFocus, false, false) end
    if input and input.capture then pcall(input.capture, false) end
end

local function take_focus()
    if type(SetNuiFocusKeepInput) == "function" then pcall(SetNuiFocusKeepInput, false) end
    if type(SetNuiFocus) == "function" then pcall(SetNuiFocus, true, true) end
end

local function shut(tell)
    if open and tell then net.emit(EVENT .. "closed") end
    open = false
    release_focus()
    page({ type = "close" })
end

-- What a page needs before anything is shown.
local function prime()
    page({ type = "config", colours = conf.colours, open_key = conf.open_key, hotkeys = conf.hotkeys })
    for i, part in ipairs(defs) do page({ type = "items", list = part, first = i == 1 }) end
    page({ type = "recipes", list = recipes })
end

net.on(EVENT .. "config", function(c)
    if type(c) ~= "table" then return end
    conf = c
    conf.hotkeys, conf.text, conf.colours = list_of(c.hotkeys), list_of(c.text), list_of(c.colours)
    got_config = true
    page({ type = "config", colours = conf.colours, open_key = conf.open_key, hotkeys = conf.hotkeys })
end)

net.on(EVENT .. "items", function(part, first)
    if first then table.clear(defs) end
    defs[#defs + 1] = list_of(part)
    page({ type = "items", list = part, first = first == true })
end)

net.on(EVENT .. "recipes", function(list)
    recipes = list_of(list)
    page({ type = "recipes", list = recipes })
end)

net.on(EVENT .. "state", function(s)
    if type(s) ~= "table" then return end
    if s.open then
        open = true
        take_focus()
    elseif not open then
        return
    end
    local health, most
    if ped and ped.health then
        local ok, n = pcall(ped.health)
        health = ok and n or nil
    end
    if ped and ped.max_health then
        local ok, n = pcall(ped.max_health)
        most = ok and n or nil
    end
    if health and most and most > 0 then s.health = math.max(0, math.min(100, math.floor(health / most * 100 + 0.5))) end
    if armour and armour.get then
        local ok, now_a, most_a = pcall(armour.get)
        if ok and now_a and most_a and most_a > 0 then s.armour = math.floor(now_a / most_a * 100 + 0.5) end
    end
    s.type = "state"
    page(s)
end)

net.on(EVENT .. "close", function() shut(false) end)
net.on(EVENT .. "toast", function(kind, text) page({ type = "toast", kind = kind, text = text }) end)
net.on(EVENT .. "people", function(list) page({ type = "people", list = list_of(list) }) end)
net.on(EVENT .. "hot", function(index, list) page({ type = "hot", index = index, list = list }) end)
net.on(EVENT .. "progress", function(label, ms) page({ type = "progress", label = label, ms = ms }) end)

local function on_page(name, fn)
    if type(RegisterNUICallback) ~= "function" then return end
    RegisterNUICallback(name, function(data, cb)
        local ok, out = pcall(fn, type(data) == "table" and data or {})
        cb(ok and (out or { ok = true }) or { ok = false, reason = tostring(out) })
    end)
end

on_page("close", function() shut(true) end)

on_page("act", function(data)
    if not open or type(data.action) ~= "string" then return end
    -- The page sends false for "nothing": a gap could end the list early.
    local a = list_of(data.args)
    net.emit(EVENT .. "act", data.action, a[1], a[2], a[3], a[4], a[5])
end)

----------------------------------------------------------------------
-- What the server wants done to our own player
----------------------------------------------------------------------

net.on(EVENT .. "effect", function(e)
    if type(e) ~= "table" then return end
    if (e.heal or e.bleed) and ped and ped.health and health and health.set then
        local ok, now_h = pcall(ped.health)
        if ok and type(now_h) == "number" and now_h > 0 then
            if e.heal then pcall(health.set, now_h + e.heal) end
            -- A bleed hurts, but it is a hit that kills.
            if e.bleed and now_h > 10 then pcall(health.set, math.max(10, now_h - e.bleed)) end
        end
    end
    if e.bleed then page({ type = "bleed" }) end
    if e.armour and armour and armour.set then pcall(armour.set, e.armour) end
end)

----------------------------------------------------------------------
-- Labels for piles and stashes
----------------------------------------------------------------------

net.on(EVENT .. "piles", function(list) piles = list_of(list) end)
net.on(EVENT .. "stashes", function(list) stashes = list_of(list) end)

local function words(what)
    local key = string.upper(conf.open_key or "f2")
    local ok, text = pcall(string.format, conf.text.press or "[%s] %s", key, what)
    return (ok and text or what):sub(1, 64)
end

local function label_on(id, x, y, z, text, close)
    local state = close and "near" or "far"
    if labels[id] == state then return end
    local ok = pcall(label.set, id, { x = x, y = y, z = z, height = 0.35, text = close and words(text) or text:sub(1, 64),
        range = 12, colour = close and { 46, 230, 200 } or { 190, 205, 202 }, size = close and 1.1 or 0.9 })
    if ok then labels[id] = state end
end

local function show_labels()
    if not (label and label.set) then return end
    local at = own_pos()
    local seen = {}
    if at and not open then
        local near = {}
        for _, p in ipairs(piles) do
            local spot = { x = p[1], y = p[2], z = p[3] }
            local d = dist(spot, at)
            if d <= 12 then near[#near + 1] = { d = d, at = spot, text = conf.text.ground_label or "Dropped items", reach = conf.reach or 2.5 } end
        end
        for _, s in ipairs(stashes) do
            local d = dist(s, at)
            if d <= 12 then near[#near + 1] = { d = d, at = s, text = s.label, reach = s.reach or 2 } end
        end
        table.sort(near, function(a, b) return a.d < b.d end)
        for i = 1, math.min(#near, 16) do
            local n = near[i]
            local id = string.format("%.2f,%.2f,%.2f", n.at.x, n.at.y, n.at.z)
            seen[id] = true
            label_on(id, n.at.x, n.at.y, n.at.z, n.text, n.d <= n.reach)
        end
    end
    for id in pairs(labels) do
        if not seen[id] then
            pcall(label.clear, id)
            labels[id] = nil
        end
    end
end

set_interval(250, show_labels)

----------------------------------------------------------------------
-- Keys
----------------------------------------------------------------------

local function busy_elsewhere()
    if input and input.overlay_busy then
        local ok, busy = pcall(input.overlay_busy)
        if ok and busy then return true end
    end
    return false
end

on("tick", function()
    if not page_ok or open or not got_config or busy_elsewhere() then return end
    if pressed(conf.open_key or "f2") then
        if now() - asked > 0.4 then
            asked = now()
            net.emit(EVENT .. "open")
        end
        return
    end
    for i, key in ipairs(conf.hotkeys) do
        if i > 5 then break end
        if pressed(key) then net.emit(EVENT .. "act", "hot", i) end
    end
end)

on("own_died", function() if open then shut(true) end end)

----------------------------------------------------------------------
-- Start and stop
----------------------------------------------------------------------

on("nui_ready", function()
    prime()
    if open then shut(true) end
end)

on("resource_stopping", function()
    release_focus()
    for id in pairs(labels) do pcall(label.clear, id) end
end)

if type(SetNuiPersistent) == "function" then pcall(SetNuiPersistent, true) end
net.emit(EVENT .. "hello")
