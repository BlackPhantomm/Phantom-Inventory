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

-- With XEL running its server keeps the things, and its client hands us
-- what to show and takes what the player does (`inventoryScreen` and
-- `inventoryAct`). An XEL without those shows its own inventory: then
-- `drawing` stays false, and our key opens this page for health and
-- crafting alone (`solo`).
local NAME = "phantominventory"
local drawing = false
local seen = nil          -- XEL's last view
local solo = false
local wounds, here = nil, {}

local function xel(name, ...)
    local ok, out = pcall(call, "xel_core", name, NAME, ...)
    return ok and out == true
end

local function claim()
    drawing = conf.xel == true and page_ok and xel("inventoryScreen")
end

local function shut(tell)
    if open and tell then
        if not conf.xel then net.emit(EVENT .. "closed")
        elseif not solo then xel("inventoryAct", "close") end
    end
    if solo then xel("clearScreen", false) end
    open, solo = false, false
    seen = nil
    release_focus()
    page({ type = "close" })
end

-- What a page needs before anything is shown.
local function prime()
    page({ type = "config", colours = conf.colours, open_key = conf.open_key, hotkeys = conf.hotkeys,
        xel = conf.xel, xel_key = conf.xel_key, health = conf.xel_health, crafting = conf.xel_crafting, look = conf.text.xel_look })
    for i, part in ipairs(defs) do page({ type = "items", list = part, first = i == 1 }) end
    page({ type = "recipes", list = recipes })
end

net.on(EVENT .. "config", function(c)
    if type(c) ~= "table" then return end
    conf = c
    conf.hotkeys, conf.text, conf.colours = list_of(c.hotkeys), list_of(c.text), list_of(c.colours)
    got_config = true
    if open then shut(true) end
    page({ type = "config", colours = conf.colours, open_key = conf.open_key, hotkeys = conf.hotkeys,
        xel = conf.xel, xel_key = conf.xel_key, health = conf.xel_health, crafting = conf.xel_crafting, look = conf.text.xel_look })
    claim()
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

-- Our own body's numbers go with whatever is shown.
local function show(s)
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
end

net.on(EVENT .. "state", function(s)
    if type(s) ~= "table" or conf.xel then return end
    if s.open then
        open = true
        take_focus()
    elseif not open then
        return
    end
    show(s)
end)

----------------------------------------------------------------------
-- XEL's things on our page
----------------------------------------------------------------------

-- The first five of XEL's slots are the quick slots.
local HOT = 5
local MARKS = { serial = "Serial", plate = "Plate", purity = "Purity", name = "Name" }

local function box_of(view, pockets)
    local shift = pockets and HOT or 0
    local items = {}
    for i, it in ipairs(list_of(view.items)) do
        local info
        for key, word in pairs(MARKS) do
            local v = list_of(it.metadata)[key]
            if v ~= nil then info = (info and info .. " · " or "") .. word .. " " .. tostring(v) end
        end
        items[i] = { s = it.slot <= shift and "h" .. it.slot or tostring(it.slot - shift), n = it.name, c = it.count,
            l = it.label, i = info and ((it.description or "") .. " " .. info):sub(1, 200) or it.description,
            on = (it.drawn or it.held) and true or nil }
    end
    return { label = view.label, slots = math.max(0, (view.slots or 0) - shift), most = view.maxWeight or 0,
        weight = view.weight or 0, items = items }
end

local function facts()
    local p = XEL and XEL.player
    if not p then return nil end
    local money, meta, job = list_of(p.money), list_of(p.metadata), list_of(p.job)
    return { cash = money.cash and XEL.money(money.cash), bank = money.bank and XEL.money(money.bank),
        job = job.label, grade = list_of(job.grade).label, hunger = tonumber(meta.hunger), thirst = tonumber(meta.thirst) }
end

local function show_xel(first)
    local v = seen
    local s = { open = first or nil, name = XEL and XEL.player and XEL.player.fullname or "", xel = true,
        me = box_of(v.player, true), facts = facts(), tabs = {}, here = here, body = wounds }
    if v.other and v.carried then s.bag = box_of(v.other)
    elseif v.other then s.other = box_of(v.other) end
    if not s.other then
        s.other = { kind = "ground", label = conf.text.xel_drop or "Drop things here", slots = v.drop and 15 or 0,
            most = 0, weight = 0, items = {}, ground = true }
    end
    show(s)
end

-- Without XEL's things on our page: what they carry, to look at only.
local function show_solo(first)
    local p = XEL and XEL.player
    if not p then return shut(false) end
    local items = {}
    for name, c in pairs(list_of(p.items)) do
        if type(c) == "number" and c > 0 then items[#items + 1] = { n = name, c = c } end
    end
    table.sort(items, function(a, b) return a.n < b.n end)
    for i, it in ipairs(items) do it.s = tostring(i) end
    local s = { open = first or nil, solo = true, xel = true, name = p.fullname or "", tabs = {}, here = here, body = wounds,
        me = { label = conf.text.pockets or "Pockets", slots = math.max(15, #items), most = 0, weight = 0, items = items, ground = true } }
    show(s)
end

local function open_solo()
    if open or not page_ok or not (conf.xel_health or conf.xel_crafting) or not (XEL and XEL.player) then return end
    -- Something of XEL's is up, or another script has the screen.
    if xel("menuOpen") or not xel("clearScreen", true) then return end
    open, solo = true, true
    take_focus()
    show_solo(true)
    net.emit(EVENT .. "body")
end

net.on(EVENT .. "body", function(body, places)
    if type(body) ~= "table" then return end
    wounds, here = body, list_of(places)
    if not open or not conf.xel then return end
    if solo then show_solo() elseif seen then show_xel() end
end)

local function hurt()
    if not wounds then return false end
    if next(list_of(wounds.bleeding)) then return true end
    for part, v in pairs(wounds) do
        if type(v) == "number" and v < 100 then return true end
    end
    return false
end

-- Full health again after less of it, whoever gave it: the wounds are gone.
local low, carried = false, nil
set_interval(1000, function()
    if solo then
        if xel("menuOpen") then return shut(false) end
        xel("clearScreen", true) -- it forgets after a while
        local n = json and XEL and XEL.player and json.encode(XEL.player.items) or nil
        if n ~= carried then show_solo() end
        carried = n
    end
    if not conf.xel or not conf.xel_health or not hurt() or not (ped and ped.health and ped.max_health) then
        low = false
        return
    end
    local ok, h, most = pcall(function() return ped.health(), ped.max_health() end)
    if not ok or type(h) ~= "number" or type(most) ~= "number" or most <= 0 then return end
    if h < most then low = true
    elseif low then
        low = false
        net.emit(EVENT .. "mended")
    end
end)

if provide then
    pcall(provide, "showInventory", function(view)
        if not drawing or type(view) ~= "table" or type(view.player) ~= "table" then return false end
        if solo then shut(false) end
        local first = not open
        seen, open = view, true
        if first then
            take_focus()
            net.emit(EVENT .. "body")
        end
        show_xel(first)
        return true
    end)
    pcall(provide, "closeInventory", function()
        if conf.xel and open then shut(false) end
        return true
    end)
end

-- Which of XEL's inventories and slots a slot of the page is.
local function xel_slot(side, slot)
    if type(slot) ~= "string" then return nil end
    local hot = slot:match("^h([1-5])$")
    local n = tonumber(hot or slot:match("^%d+$"))
    if side == "me" and n then return "player", hot and n or n + HOT end
    if hot or not n or not seen or not seen.other then return nil end
    if side == "bag" and seen.carried or side == "other" and not seen.carried then return "other", n end
    return nil
end

local function xel_item(side, n)
    local view = seen and (side == "player" and seen.player or side == "other" and seen.other) or nil
    for _, it in ipairs(list_of(view and view.items)) do
        if it.slot == n then return it, view end
    end
    return nil, view
end

local function xel_act(action, a1, a2, a3, a4, a5)
    if action == "craft" then return net.emit(EVENT .. "act", "craft", a1) end
    if not seen then return end
    if action == "people" then
        return page({ type = "people", list = list_of(seen.nearby) })
    end
    local from, slot = xel_slot(a1, a2)
    local it, view = xel_item(from, slot)
    if not it then return end
    local function send(what, ...) xel("inventoryAct", what, ...) end
    -- Dropping, using and giving start from the pockets.
    local function pockets()
        if from == "player" then return true end
        page({ type = "toast", text = conf.text.xel_bag or "Put it in your pockets first." })
        return false
    end
    local function amount(n) return type(n) == "number" and math.clamp(math.floor(n), 1, it.count) or it.count end
    if action == "move" then
        if a3 == "other" and (not seen.other or seen.carried) then
            if seen.drop and pockets() then send("drop", slot, amount(a5)) end
            return
        end
        local to, there = xel_slot(a3, a4)
        if to then send("move", from, slot, to, there, amount(a5)) end
    elseif action == "quick" then
        if from == "other" then send("move", from, slot, "player", 0, it.count)
        elseif seen.other then send("move", from, slot, "other", 0, it.count) end
    elseif action == "split" then
        local used = {}
        for _, i in ipairs(view.items) do used[i.slot] = true end
        for n = from == "player" and HOT + 1 or 1, view.slots do
            if not used[n] then return send("move", from, slot, from, n, math.min(amount(a3), it.count - 1)) end
        end
    elseif action == "use" then
        if pockets() then send("use", slot) end
    elseif action == "drop" then
        if seen.drop and pockets() then send("drop", slot, amount(a3)) end
    elseif action == "give" then
        if pockets() and type(a4) == "number" then send("give", slot, amount(a3), a4) end
    end
end

net.on(EVENT .. "pockets", function()
    if open then return end
    if drawing then xel("inventoryAct", "open") elseif conf.xel then open_solo() end
end)
net.on(EVENT .. "leave", function() if conf.xel and open then shut(true) end end)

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
    if conf.xel then return xel_act(data.action, a[1], a[2], a[3], a[4], a[5]) end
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
set_interval(1000, claim)

----------------------------------------------------------------------
-- Keys
----------------------------------------------------------------------

local function busy_elsewhere()
    -- The game's own map or pause menu: nothing opens behind it.
    if type(IsTitleOverlayOpen) == "function" and IsTitleOverlayOpen() == true then return true end
    if input and input.overlay_busy then
        local ok, busy = pcall(input.overlay_busy)
        if ok and busy then return true end
    end
    return false
end

-- FasterMP can take the mouse and keys back from an open page (Esc held for a
-- second, the server browser). The page would stay up with nothing left that
-- closes it, so it closes as well.
local lost = nil
local function keys_lost()
    if not open or type(IsNuiFocused) ~= "function" or IsNuiFocused() then
        lost = nil
        return false
    end
    lost = lost or now()
    return now() - lost > 0.5
end

on("tick", function()
    if keys_lost() then
        lost = nil
        return shut(true)
    end
    if not page_ok or open or not got_config or busy_elsewhere() then return end
    if pressed(conf.open_key or "f2") then
        if now() - asked > 0.4 then
            asked = now()
            net.emit(EVENT .. "open")
        end
        return
    end
    -- XEL's own screen has no quick slots, so without ours the keys do nothing.
    if conf.xel and not drawing then return end
    for i, key in ipairs(conf.hotkeys) do
        if i > 5 then break end
        if conf.xel and pressed(key) then
            xel("inventoryAct", "use", i)
            return
        end
        if pressed(key) then net.emit(EVENT .. "act", "hot", i) end
    end
end)

-- For other scripts' games: call("phantominventory", "isOpen"), to hide
-- what they draw while the inventory is up.
if provide then pcall(provide, "isOpen", function() return open end) end

on("own_died", function() if open then shut(true) end end)

----------------------------------------------------------------------
-- Start and stop
----------------------------------------------------------------------

on("nui_ready", function()
    prime()
    if open then shut(true) end
end)

on("resource_stopping", function()
    if open and conf.xel then shut(true) end
    release_focus()
    for id in pairs(labels) do pcall(label.clear, id) end
end)

if type(SetNuiPersistent) == "function" then pcall(SetNuiPersistent, true) end
net.emit(EVENT .. "hello")
