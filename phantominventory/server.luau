-- Phantom Inventory server: who has what, and where it lies.
-- Created by BlckPhantom
--
-- The server decides everything here. A player's game only says "move
-- slot 3 of my pockets to slot 5 of the trunk" and the server checks
-- that they have it, stand there, and that it fits.
--
-- Everything is in a box: a player (pockets, quick slots and worn gear
-- together), a bag, a trunk, a stash, a pile on the ground. A change
-- runs on every box it touches at once and is taken back whole if one
-- of them ends up too full, so nothing appears or gets lost half way.
-- Boxes changed together are saved together.
--
-- Player keys and box ids stay on the server: a game only ever sees
-- "me", "bag" and "other".

local cfg = Config or {}
local T = cfg.text or {}
local INJ = cfg.injuries or {}
local GROUND = cfg.ground or {}

local EVENT = "phantominventory:"
local GEAR = { phone = true, radio = true, backpack = true, mask = true, armor = true, gadget = true }
local PARTS = { "head", "torso", "left_arm", "right_arm", "left_leg", "right_leg" }
local HOT = 5
local MOST_SLOTS = 100
local BARE = "5595784f"

-- Functions for other scripts answer a Phantom script that is switched off
-- in the config as if this one wasn't running.
local OFF = {}
for name, on_ in pairs(type(cfg.phantom_scripts) == "table" and cfg.phantom_scripts or {}) do
    if on_ == false then OFF["phantom" .. tostring(name)] = true end
end
local provide_to_all = provide
local function provide(name, fn)
    provide_to_all(name, function(...)
        if invoking and OFF[invoking() or ""] then return nil, "off" end
        return fn(...)
    end)
end

local function say(key, ...)
    local s = T[key] or key
    if select("#", ...) > 0 then
        local ok, out = pcall(string.format, s, ...)
        return ok and out or s
    end
    return s
end

local function log(text) print("[phantominventory] " .. text) end

local function epoch()
    local ok, t = pcall(os.time)
    return ok and type(t) == "number" and math.floor(t) or 0
end

local function int(v, lo, hi)
    if type(v) ~= "number" and type(v) ~= "string" then return nil end
    local n = tonumber(v)
    if not n or n ~= n or n % 1 ~= 0 then return nil end
    if (lo and n < lo) or (hi and n > hi) then return nil end
    return n
end

local function num(v, lo, hi)
    local n = type(v) == "number" and v or nil
    if not n or n ~= n or n == math.huge or n == -math.huge then return nil end
    if (lo and n < lo) or (hi and n > hi) then return nil end
    return n
end

local function word(v, max)
    if type(v) ~= "string" or #v == 0 or #v > (max or 48) or not v:match("^[%w_%-%.]+$") then return nil end
    return v
end

local function dist(a, b)
    local dx, dy, dz = a.x - b.x, a.y - b.y, (a.z or 0) - (b.z or 0)
    return math.sqrt(dx * dx + dy * dy + dz * dz)
end

----------------------------------------------------------------------
-- Items
----------------------------------------------------------------------

local defs = {}
local handlers = {}       -- item name -> a script's function for using it

-- A definition from the config or a script, or nil and why.
local function define(name, d)
    if not word(name) then return nil, "bad_name" end
    if type(d) ~= "table" then return nil, "bad_item" end
    local out = {
        label = type(d.label) == "string" and d.label:sub(1, 40) or name,
        weight = num(d.weight, 0, 1e7) or 0,
        stack = int(d.stack, 1, 1e9) or 1,
        art = word(d.art) or name,
        rarity = word(d.rarity, 16) or "common",
        info = type(d.info) == "string" and d.info:sub(1, 160) or nil,
        gear = GEAR[d.gear] and d.gear or nil,
        money = d.money == true or nil,
        use = type(d.use) == "table" and d.use or nil,
        worn = type(d.worn) == "table" and d.worn or nil,
    }
    if type(d.bag) == "table" then
        local slots, weight = int(d.bag.slots, 1, MOST_SLOTS), num(d.bag.weight, 1, 1e9)
        if not slots or not weight then return nil, "bad_bag" end
        out.bag = { slots = slots, weight = weight }
        out.gear = "backpack"
    end
    if out.gear then out.stack = 1 end
    defs[name] = out
    return true
end

-- An item whose script is gone keeps its place under its own name.
local function def_of(name)
    return defs[name] or { label = name, weight = 0, stack = 1, art = "", rarity = "common", unknown = true }
end

for name, d in pairs(cfg.items or {}) do
    local ok, why = define(name, d)
    if not ok then log("config: item \"" .. tostring(name) .. "\" left out: " .. why) end
end

local recipes = {}
-- `script`: whose it is, nil for the config. Cash in it needs what that may.
local function add_recipe(r, script)
    if type(r) ~= "table" or not word(r.makes) or type(r.needs) ~= "table" then return nil, "bad_recipe" end
    local needs, any = {}, false
    for name, count in pairs(r.needs) do
        if not word(name) or not int(count, 1, 10000) then return nil, "bad_recipe" end
        needs[name] = int(count)
        any = true
    end
    if not any then return nil, "bad_recipe" end
    local at = type(r.at) == "table" and num(r.at.x) and num(r.at.y) and r.at or nil
    if r.at and not at then return nil, "bad_place" end
    recipes[#recipes + 1] = { makes = r.makes, count = int(r.count, 1, 1000) or 1,
        seconds = num(r.seconds, 0, 600) or 3, needs = needs, at = at, script = script }
    return #recipes
end
for i, r in ipairs(cfg.recipes or {}) do
    local ok, why = add_recipe(r)
    if not ok then log("config: recipe " .. i .. " left out: " .. tostring(why)) end
end

----------------------------------------------------------------------
-- Boxes
----------------------------------------------------------------------

-- box = { items = { ["3"] = {n, c, m?} }, at?, zone?, till?, body?,
--         slots?, weight?, label? }   (saved as they are)
local boxes = {}
local dirty = {}          -- box id -> true: to be saved
local ready = false
local drop_count = 0
local views = {}          -- source -> what their page shows beside their own things
local busy = {}           -- source -> what they are in the middle of
local dead = {}
local settings = {}       -- stashes made in the game
local changed_at_once = {} -- sources whose things changed, for other scripts

local function same_meta(a, b)
    if a == b then return true end
    if type(a) ~= "table" or type(b) ~= "table" then
        return (a == nil and type(b) == "table" and next(b) == nil)
            or (b == nil and type(a) == "table" and next(a) == nil)
    end
    for k, v in pairs(a) do
        if v ~= b[k] and not (type(v) == "table" and same_meta(v, b[k])) then return false end
    end
    for k in pairs(b) do
        if a[k] == nil then return false end
    end
    return true
end

local function token()
    if random and random.token then return random.token(12) end
    return string.format("%x%x%x", epoch(), math.random(1, 2 ^ 30), math.random(1, 2 ^ 30))
end

local function bag_id(item)
    return item and item.m and type(item.m.bag) == "string" and "b:" .. item.m.bag or nil
end

local function bag_box(item)
    local id = bag_id(item)
    if not id or not defs[item.n] or not defs[item.n].bag then return nil end
    if not boxes[id] then boxes[id] = { items = {} } end
    return boxes[id], id
end

local function weigh(items, worn_apart)
    local total = 0
    for slot, it in pairs(items) do
        total += def_of(it.n).weight * it.c
        -- What is in a bag weighs on whoever holds it, unless it is worn:
        -- then it is the bag that carries it.
        local id = bag_id(it)
        if id and boxes[id] and not (worn_apart and slot == "backpack") then
            total += weigh(boxes[id].items)
        end
    end
    return total
end

-- How much a box takes: slots, weight.
local function size_of(id, box)
    local kind = id:sub(1, 2)
    if kind == "p:" then
        local p = cfg.pockets or {}
        return int(p.slots, 5, 50) or 15, num(p.weight, 1) or 30000
    end
    if box.slots then return box.slots, box.weight end
    if kind == "g:" then return int(GROUND.slots, 1, MOST_SLOTS) or 15, num(GROUND.weight, 1) or 50000 end
    local c = kind == "v:" and cfg.glovebox or kind == "t:" and cfg.trunk or cfg.stash or {}
    return int(c.slots, 1, MOST_SLOTS) or 30, num(c.weight, 1) or 80000
end

-- Whether `item` may lie in `slot` of box `id`. True, or false and why.
local function fits_slot(id, box, slot, item, bag_slots)
    local def = def_of(item.n)
    local n = tonumber(slot)
    if id:sub(1, 2) == "b:" then
        if def.bag then return false, "bag_in_bag" end
        return n ~= nil and n >= 1 and n <= (bag_slots or 0) and n % 1 == 0, "cant_go"
    end
    if n then
        local slots = size_of(id, box)
        return n % 1 == 0 and n >= 1 and n <= slots, "cant_go"
    end
    if id:sub(1, 2) ~= "p:" then return false, "cant_go" end
    local hot = slot:match("^h([1-9])$")
    if hot then return tonumber(hot) <= HOT and not def.bag, "cant_go" end
    return GEAR[slot] == true and def.gear == slot, "cant_go"
end

local function touch(id) dirty[id] = true end

-- Runs `change` on boxes (a list of {id, box, most?, slots?}). When it
-- returns false, or a box ends up heavier than it takes, all of it is
-- taken back. Returns true, or nil and why.
local function attempt(list, change)
    local before = {}
    for i, e in ipairs(list) do
        local copy = {}
        for slot, it in pairs(e.box.items) do copy[slot] = { n = it.n, c = it.c, m = it.m } end
        before[i] = { items = e.box.items, weight = weigh(e.box.items, e.id:sub(1, 2) == "p:") }
        e.box.items = copy
    end
    local called, ok, why = pcall(change)
    if not called then
        log("a change failed: " .. tostring(ok))
        ok, why = false, "cant_go"
    end
    if ok ~= false then
        for i, e in ipairs(list) do
            local now_w = weigh(e.box.items, e.id:sub(1, 2) == "p:")
            local _, most = size_of(e.id, e.box)
            most = e.most or most
            -- A box that was too heavy already (a smaller limit since)
            -- can still be emptied.
            if now_w > most and now_w > before[i].weight then
                ok, why = false, "too_heavy"
                break
            end
        end
    end
    if ok == false then
        for i, e in ipairs(list) do e.box.items = before[i].items end
        return nil, why
    end
    for _, e in ipairs(list) do touch(e.id) end
    return true
end

-- Puts items in a box: first on stacks of the same, then in free slots.
-- Returns how many didn't find room.
local function pour(e, name, count, meta)
    local def = def_of(name)
    local items = e.box.items
    local slots = e.slots or size_of(e.id, e.box)
    if def.stack > 1 then
        local order = {}
        if e.id:sub(1, 2) == "p:" then
            for i = 1, HOT do order[i] = "h" .. i end
        end
        for i = 1, slots do order[#order + 1] = tostring(i) end
        for _, slot in ipairs(order) do
            if count <= 0 then return 0 end
            local it = items[slot]
            if it and it.n == name and it.c < def.stack and same_meta(it.m, meta) then
                local n = math.min(count, def.stack - it.c)
                it.c += n
                count -= n
            end
        end
    end
    for i = 1, slots do
        if count <= 0 then return 0 end
        local slot = tostring(i)
        if not items[slot] then
            local n = math.min(count, def.stack)
            local m = meta
            if def.bag then
                if e.id:sub(1, 2) == "b:" then return count end
                -- Each new bag gets its own inside.
                if not (m and m.bag) then
                    m = m and table.clone(m) or {}
                    m.bag = token()
                end
            end
            items[slot] = { n = name, c = n, m = m }
            count -= n
        end
    end
    return count
end

----------------------------------------------------------------------
-- Saving
----------------------------------------------------------------------

local function saved_kind(id) return id:sub(1, 6) ~= "guest:" and id:sub(1, 2) ~= "x:" end

local function flush()
    if not ready or not next(dirty) then return end
    local statements, gone, put, wrote = {}, {}, {}, dirty
    dirty = {}
    local function close(list, sql, tail, width)
        if #list == 0 then return end
        local marks = {}
        for i = 1, #list / width do marks[i] = width == 2 and "(?,?)" or "?" end
        statements[#statements + 1] = { query = sql .. table.concat(marks, ",") .. tail, values = table.clone(list) }
        table.clear(list)
    end
    local function close_put()
        close(put, "INSERT INTO boxes(id,body) VALUES", " ON CONFLICT(id) DO UPDATE SET body=excluded.body", 2)
    end
    local function close_gone() close(gone, "DELETE FROM boxes WHERE id IN (", ")", 1) end
    for id in pairs(wrote) do
        if saved_kind(id) then
            local box = id == "settings" and settings or boxes[id]
            if box and (next(box.items or {}) or box.known or id == "settings") then
                put[#put + 1] = id
                put[#put + 1] = json.encode(box)
                if #put >= 200 then close_put() end
            else
                gone[#gone + 1] = id
                if #gone >= 200 then close_gone() end
            end
        end
    end
    close_put()
    close_gone()
    if #statements == 0 then return end
    db.transaction(statements, function(ok, err)
        if ok then return end
        log("couldn't save, trying again: " .. tostring(err))
        for id in pairs(wrote) do dirty[id] = true end
    end)
end

----------------------------------------------------------------------
-- Players
----------------------------------------------------------------------

-- With Onyx cash is a number that Onyx keeps. (XEL keeps everything.)
local function onyx_cash() return Ox.on and not Xel.on end

local function my_id(source)
    local rec = player(source)
    if not rec then return nil end
    if Ox.on then
        local id = Ox.box(source)
        if id ~= false then return id end
    end
    -- A guest has no key: theirs last as long as the visit.
    return rec.key and "p:" .. rec.key or "p:guest:" .. source
end

local function healthy()
    local body = { bleeding = {} }
    for _, part in ipairs(PARTS) do body[part] = 100 end
    return body
end

-- What a player had before there were characters goes to the first one they
-- play, as their money does in Onyx: pockets, wounds and their own stashes.
local function adopt(key, id)
    local old = "p:" .. key
    if not boxes[old] then return nil end
    local function move(from, to)
        boxes[to], boxes[from] = boxes[from], nil
        touch(to)
        touch(from)
    end
    move(old, id)
    local tail = ":" .. old
    for from in pairs(table.clone(boxes)) do
        if from:sub(1, 2) == "s:" and from:sub(-#tail) == tail then move(from, from:sub(1, -#tail) .. id) end
    end
    return boxes[id]
end

-- Whether a new character still gets the starting things, and counts them.
local function gets_start(key)
    local id = "n:" .. key
    local seen = boxes[id] or { items = {}, known = true, count = 0 }
    if seen.count >= Ox.starts() then return false end
    seen.count += 1
    boxes[id] = seen
    touch(id)
    return true
end

local function mine(source)
    -- With XEL running nobody has anything here: XEL keeps it all.
    if not ready or Xel.on then return nil end
    local id = my_id(source)
    if not id then return nil end
    local box = boxes[id]
    local key = not box and id:sub(1, 7) == "p:char:" and player(source).key
    local first = not key or gets_start(key)
    if key then box = adopt(key, id) end
    if not box then
        box = { items = {}, known = true }
        boxes[id] = box
        local e = { id = id, box = box }
        for _, s in ipairs(first and cfg.start or {}) do
            if defs[s[1]] and not (s[1] == Ox.CASH and onyx_cash()) then pour(e, s[1], int(s[2], 1) or 1) end
        end
        touch(id)
    end
    if type(box.body) ~= "table" then box.body = healthy() end
    if type(box.body.bleeding) ~= "table" then box.body.bleeding = {} end
    return { id = id, box = box }
end

-- Whose wounds: with XEL they are the character's, and only someone hurt
-- has a box for them.
local function wounds(source)
    if not Xel.on then return mine(source) end
    local who = ready and Xel.who(source)
    if not who then return nil end
    local id = "hurt:" .. who
    local box = boxes[id] or { items = {}, known = true }
    if type(box.body) ~= "table" then box.body = healthy() end
    if type(box.body.bleeding) ~= "table" then box.body.bleeding = {} end
    return { id = id, box = box }
end

local function hurt(body)
    if next(body.bleeding) then return true end
    for _, part in ipairs(PARTS) do
        if (body[part] or 100) < 100 then return true end
    end
    return false
end

local function injuries_on()
    return INJ.on and (not Xel.on or Xel.injuries)
end

local function worn_bag(me)
    local it = me.box.items.backpack
    local box, id = bag_box(it)
    if not box then return nil end
    local bag = defs[it.n].bag
    return { id = id, box = box, slots = bag.slots, most = bag.weight, item = it }
end

local function guest(id) return id:sub(1, 8) == "p:guest:" end
do
    local base = saved_kind
    saved_kind = function(id) return base(id) and not guest(id) end
end

local function place(source)
    local rec = player(source)
    if not rec or type(rec.pos) ~= "table" then return nil end
    return { x = rec.pos.x, y = rec.pos.y, z = rec.pos.z, zone = rec.zone or 0, car = type(rec.car) == "table" and rec.car or nil,
        heading = rec.heading or 0 }
end

local function tell(source, text, kind)
    if source == 0 then return log(text) end
    net.emit(source, EVENT .. "toast", kind or "error", text)
end

local function down(source)
    if dead[source] then return true end
    if is_down then
        local ok, yes = pcall(is_down, source)
        return ok and yes == true
    end
    return false
end

local function name_of(source)
    local rec = player(source)
    return rec and rec.name or ("#" .. tostring(source))
end

----------------------------------------------------------------------
-- Weapons
----------------------------------------------------------------------

local drawn = {}          -- source -> { weapon code = true }
local taking = {}         -- source -> codes still to be taken back

local function weapons_on()
    for _, c in ipairs(commands and commands() or {}) do
        if c.resource == "weapons" then return true end
    end
    return false
end

local function carried(me, hash)
    local bag = worn_bag(me)
    for _, items in ipairs({ me.box.items, bag and bag.box.items or {} }) do
        for _, it in pairs(items) do
            local use = def_of(it.n).use
            if use and use.hash == hash then return true end
        end
    end
    return false
end

local function take_next(source)
    local list = taking[source]
    if not list or list.asked or #list == 0 then return end
    list.asked = table.remove(list, 1)
    take_weapon(source, list.asked)
end

on("weapons:taken", function(id, hash)
    local list = taking[id]
    if not list or list.asked ~= hash then return end
    list.asked = nil
    if #list == 0 then taking[id] = nil else take_next(id) end
end)

-- A weapon that left their things leaves their hands.
local function check_weapons(source, me)
    local held = drawn[source]
    if not held or not take_weapon then return end
    for hash in pairs(held) do
        if not carried(me, hash) then
            held[hash] = nil
            local rec = player(source)
            -- The game only puts a pistol away when it is asked to take
            -- it, so the hand is emptied first.
            if rec and tonumber(rec.weapon or "0", 16) == tonumber(hash, 16) then
                net.emit(source, "weapons:apply", BARE, nil, "select")
            end
            local list = taking[source] or {}
            taking[source] = list
            list[#list + 1] = hash
            set_timeout(1200, function() take_next(source) end)
        end
    end
end

local lethal = {}
for _, d in pairs(defs) do
    if d.use and d.use.hash then lethal[tonumber(d.use.hash, 16) or 0] = d.use.hash end
end

----------------------------------------------------------------------
-- The bag on their back
----------------------------------------------------------------------

local backs = {}          -- source -> { name, prop }

local function dress(source, me)
    if not (props and props.attach) then return end
    local it = me.box.items.backpack
    local worn = it and def_of(it.n).worn
    local have = backs[source]
    if have and (not worn or have.name ~= it.n) then
        pcall(props.detach, have.prop)
        backs[source] = nil
        have = nil
    end
    if worn and not have then
        local ok, prop, why = pcall(props.attach, source, worn.model, worn.bone or "chest", worn.offset, worn.rotation)
        if ok and prop then
            backs[source] = { name = it.n, prop = prop }
        else
            backs[source] = nil
            log("the bag \"" .. it.n .. "\" doesn't show on a player: " .. tostring(ok and why or prop))
        end
    end
end

----------------------------------------------------------------------
-- The ground
----------------------------------------------------------------------

local piles = {}          -- box id -> its prop, or false: every pile there is
local piles_changed = false

local function pile_near(at, reach)
    local best, best_d = nil, reach or GROUND.reach or 2.5
    for id in pairs(piles) do
        local box = boxes[id]
        if box and (box.zone or 0) == at.zone then
            local d = dist(box.at, at)
            if d <= best_d then best, best_d = id, d end
        end
    end
    return best
end

local function show_pile(id)
    local box = boxes[id]
    local shown = false
    if GROUND.prop and prop and prop.place then
        local ok, n = pcall(prop.place, { model = GROUND.prop, x = box.at.x, y = box.at.y, z = box.at.z,
            solid = false, zone = box.zone, distance = 60 })
        if ok and n then shown = n else log("the ground prop doesn't work: " .. tostring(n)) end
    end
    piles[id] = shown
    piles_changed = true
end

local function pile_count()
    local n = 0
    for _ in pairs(piles) do n += 1 end
    return n
end

local function new_pile(at, forced)
    if not forced and pile_count() >= (int(GROUND.most, 1, 5000) or 300) then return nil, "ground_full" end
    drop_count += 1
    local id = "g:" .. epoch() .. "-" .. drop_count
    local minutes = num(GROUND.minutes, 0) or 30
    boxes[id] = { items = {}, at = { x = at.x, y = at.y, z = at.z }, zone = at.zone or 0,
        till = minutes > 0 and epoch() + minutes * 60 or nil }
    show_pile(id)
    return id
end

local function remove_pile(id)
    if piles[id] == nil then return end
    if piles[id] and prop then pcall(prop.remove, piles[id]) end
    piles[id] = nil
    piles_changed = true
    boxes[id] = nil
    touch(id)
end

-- Everything in `items` onto the ground, in as many piles as it takes.
local function spill(items, at)
    local id, n = nil, 0
    local slots = size_of("g:", {})
    for _, it in pairs(items) do
        if not id or n >= slots then
            id, n = new_pile(at, true), 0
        end
        n += 1
        boxes[id].items[tostring(n)] = it
        touch(id)
    end
end

local function send_piles(target)
    local list = {}
    for id in pairs(Xel.on and {} or piles) do
        local box = boxes[id]
        list[#list + 1] = { math.floor(box.at.x * 100) / 100, math.floor(box.at.y * 100) / 100,
            math.floor(box.at.z * 100) / 100, box.zone or 0 }
    end
    net.emit(target, EVENT .. "piles", list)
end

----------------------------------------------------------------------
-- Cars
----------------------------------------------------------------------

local function plate_of(car)
    if not (entity_data and entity_data.get) then return nil end
    local ok, plate = pcall(entity_data.get, car, "plate")
    if ok and type(plate) == "string" and plate:match("%S") then
        return plate:upper():gsub("%s+", " "):sub(1, 16)
    end
    return nil
end

local function car_box(car, kind)
    local o = object and object(car)
    if not o or o.kind ~= "vehicle" then return nil, "gone" end
    local plate = plate_of(car)
    local loose = kind .. "o:" .. car
    local id = plate and kind .. "p:" .. plate or loose
    -- A car that got its plate later takes its things along.
    if plate and boxes[loose] and not boxes[id] then
        boxes[id] = boxes[loose]
        boxes[id].at, boxes[id].model = nil, nil
        boxes[loose] = nil
        touch(id)
        touch(loose)
    end
    if not boxes[id] then boxes[id] = { items = {} } end
    if id == loose then
        boxes[id].at = o.pos and { x = o.pos.x, y = o.pos.y, z = o.pos.z } or boxes[id].at
        boxes[id].zone = o.zone
        boxes[id].model = tostring(o.model)
    end
    return id, nil, o
end

local function car_near(at)
    if not objects then return nil end
    local best, best_d = nil, num(cfg.trunk and cfg.trunk.reach, 0.5, 20) or 4.5
    for _, o in ipairs(objects()) do
        if o.kind == "vehicle" and (o.zone or 0) == at.zone and o.pos and not o.ambient then
            local d = dist(o.pos, at)
            if d <= best_d then best, best_d = o.id, d end
        end
    end
    return best
end

on("object_removed", function(car, kind, parked)
    if kind ~= "vehicle" or parked then return end
    for _, k in ipairs({ "t:", "v:" }) do
        local id = k .. "o:" .. car
        local box = boxes[id]
        if box then
            boxes[id] = nil
            touch(id)
            if box.at and next(box.items) then
                spill(box.items, { x = box.at.x, y = box.at.y, z = box.at.z, zone = box.zone or 0 })
            end
        end
    end
end)

----------------------------------------------------------------------
-- Stashes
----------------------------------------------------------------------

local stashes = {}

local function add_stash(s)
    local id = type(s) == "table" and word(s.id)
    if not id then return nil, "bad_name" end
    local at = s.at or s
    local x, y, z = num(at.x), num(at.y), num(at.z)
    local base = cfg.stash or {}
    stashes[id] = {
        id = id, label = type(s.label) == "string" and s.label:sub(1, 40) or id,
        at = x and y and { x = x, y = y, z = z or 0 } or nil, zone = int(s.zone, 0),
        slots = int(s.slots, 1, MOST_SLOTS) or int(base.slots, 1, MOST_SLOTS) or 50,
        weight = num(s.weight, 1, 1e9) or num(base.weight, 1) or 200000,
        reach = num(s.reach, 0.5, 20) or num(base.reach, 0.5, 20) or 2,
        personal = s.personal == true, ace = word(s.ace, 128), made = s.made,
    }
    return true
end

local function stash_box(source, s)
    local id = "s:" .. s.id
    if s.personal then
        local me = my_id(source)
        if not me then return nil end
        id = guest(me) and "x:" .. s.id .. ":" .. source or id .. ":" .. me
    end
    local box = boxes[id]
    if not box then
        box = { items = {} }
        boxes[id] = box
    end
    box.slots, box.weight = s.slots, s.weight
    return id
end

local function stash_allowed(source, s)
    if not s.ace or is_admin(source) then return true end
    return permission ~= nil and permission.allowed(source, s.ace) == true
end

local function stash_near(at)
    for _, s in pairs(stashes) do
        if s.at and dist(s.at, at) <= s.reach and (not s.zone or s.zone == at.zone) then return s end
    end
    return nil
end

local function send_stashes(target)
    local list = {}
    for _, s in pairs(stashes) do
        if s.at then list[#list + 1] = { id = s.id, label = s.label, x = s.at.x, y = s.at.y, z = s.at.z, reach = s.reach } end
    end
    net.emit(target, EVENT .. "stashes", list)
end

----------------------------------------------------------------------
-- What a player looks into beside their own things
----------------------------------------------------------------------

-- The box behind "other": {id, box}, or nil and why. An empty piece of
-- ground is no box yet: nil and "ground".
local function other_of(source)
    local v = views[source]
    if not v then return nil, "gone" end
    local at = place(source)
    if not at then return nil, "gone" end
    if v.kind == "ground" then
        if at.car then return nil, "in_car" end
        if v.pile and piles[v.pile] ~= nil and (boxes[v.pile].zone or 0) == at.zone
            and dist(boxes[v.pile].at, at) <= (GROUND.reach or 2.5) then
            return { id = v.pile, box = boxes[v.pile] }
        end
        v.pile = pile_near(at)
        if v.pile then return { id = v.pile, box = boxes[v.pile] } end
        return nil, "ground"
    elseif v.kind == "trunk" or v.kind == "glovebox" then
        local id, why, o = car_box(v.car, v.kind == "trunk" and "t:" or "v:")
        if not id then return nil, why end
        if v.kind == "glovebox" then
            if not at.car or at.car.object ~= v.car then return nil, "too_far" end
        else
            if at.car then return nil, "in_car" end
            if (o.zone or 0) ~= at.zone or not o.pos
                or dist(o.pos, at) > (num(cfg.trunk and cfg.trunk.reach, 0.5, 20) or 4.5) + 1 then
                return nil, "too_far"
            end
            if car_locked and car_locked(v.car) then return nil, "locked" end
        end
        return { id = id, box = boxes[id] }
    elseif v.kind == "stash" then
        local s = v.stash
        if stashes[s.id] ~= s then return nil, "gone" end
        local from = v.at or s.at
        if from and (dist(from, at) > s.reach + 1.5 or (from.zone and from.zone ~= at.zone)) then return nil, "too_far" end
        if not v.granted and not stash_allowed(source, s) then return nil, "locked" end
        local id = stash_box(source, s)
        if not id then return nil, "gone" end
        return { id = id, box = boxes[id] }
    end
    return nil, "gone"
end

local function places_near(source)
    local at = place(source)
    local out = {}
    if not at then return out end
    if at.car then
        out.glovebox = at.car.object
        return out
    end
    out.ground = true
    out.pile = pile_near(at)
    out.trunk = car_near(at)
    out.stash = stash_near(at)
    return out
end

local function look(source, kind, near)
    near = near or places_near(source)
    if kind == "trunk" and near.trunk then
        views[source] = { kind = "trunk", car = near.trunk }
    elseif kind == "glovebox" and near.glovebox then
        views[source] = { kind = "glovebox", car = near.glovebox }
    elseif kind == "stash" and near.stash then
        views[source] = { kind = "stash", stash = near.stash }
    elseif kind == "ground" and near.ground then
        views[source] = { kind = "ground" }
    else
        return false
    end
    return true
end

----------------------------------------------------------------------
-- What the page gets
----------------------------------------------------------------------

local function public_items(items)
    local out = {}
    for slot, it in pairs(items) do
        local p = { s = slot, n = it.n, c = it.c }
        if it.m then
            p.l = type(it.m.label) == "string" and it.m.label:sub(1, 40) or nil
            p.i = type(it.m.info) == "string" and it.m.info:sub(1, 160) or nil
            p.d = num(it.m.durability, 0, 100)
        end
        local id = bag_id(it)
        if id and boxes[id] then p.w = weigh(boxes[id].items) end
        out[#out + 1] = p
    end
    return out
end

local function public_box(e, label)
    local slots, most = size_of(e.id, e.box)
    return { label = label, slots = e.slots or slots, most = e.most or most,
        weight = weigh(e.box.items, e.id:sub(1, 2) == "p:"), items = public_items(e.box.items) }
end

local function recipe_place(source, r)
    if not r.at then return true end
    local at = place(source)
    return at ~= nil and dist({ x = r.at.x, y = r.at.y, z = r.at.z or at.z }, at) <= (r.at.radius or 3)
end

-- The recipes with a place of their own that can be made where they stand.
local function here_for(source)
    local here = {}
    for i, r in ipairs(recipes) do
        if r.at and recipe_place(source, r) then here[#here + 1] = i end
    end
    return here
end

local function state(source)
    local me = mine(source)
    if not me then return nil end
    local bag = worn_bag(me)
    local v = views[source]
    local out = {
        name = name_of(source),
        cash = onyx_cash() and Ox.cash(source) or nil,
        me = public_box(me, say("pockets")),
        bag = bag and public_box(bag, def_of(bag.item.n).label) or nil,
        body = me.box.body,
        busy = busy[source] and true or nil,
        here = {},
    }
    if v then
        local other, why = other_of(source)
        local label = v.kind == "stash" and v.stash.label or say(v.kind)
        if other then
            out.other = public_box(other, label)
        elseif why == "ground" then
            local slots, most = size_of("g:", {})
            out.other = { label = label, slots = slots, most = most, weight = 0, items = {} }
        else
            out.other = { label = label, slots = 0, most = 0, weight = 0, items = {}, why = say(why) }
        end
        out.other.kind = v.kind
        out.tabs = v.tabs
    end
    out.here = here_for(source)
    return out
end

-- With XEL the page gets the things from XEL's client, and this from here.
local function send_body(source)
    local me = wounds(source)
    if me then net.emit(source, EVENT .. "body", me.box.body, here_for(source)) end
end

local function show(source, open)
    if not views[source] then return end
    local s = state(source)
    if not s then return end
    s.open = open
    net.emit(source, EVENT .. "state", s)
end

local function open_for(source, kind)
    if not ready then return tell(source, say("loading")) end
    if down(source) then return tell(source, say("dead")) end
    -- Choosing a character. That screen says so, and typing on it is no key.
    if not mine(source) then return end
    local near = places_near(source)
    if not kind then
        kind = near.glovebox and "glovebox" or near.stash and "stash" or near.pile and "ground"
            or near.trunk and "trunk" or "ground"
    end
    if not look(source, kind, near) and not look(source, near.glovebox and "glovebox" or "ground", near) then
        return tell(source, say("gone"))
    end
    views[source].tabs = { ground = near.ground, trunk = near.trunk and true or nil,
        glovebox = near.glovebox and true or nil, stash = near.stash and near.stash.label or nil }
    show(source, true)
end

local function close_for(source, told)
    if not views[source] then return end
    views[source] = nil
    if not told then net.emit(source, EVENT .. "close") end
end

-- Cash that was an item from before Onyx turns into money as soon as somebody
-- holds it, wherever they found it.
local function cash_in(source, me)
    local found, sum = {}, 0
    for _, e in ipairs({ me, worn_bag(me) }) do
        for slot, it in pairs(e.box.items) do
            if it.n == Ox.CASH then
                found[#found + 1] = { e = e, slot = slot, it = it }
                sum += it.c
            end
        end
    end
    if sum == 0 or not Ox.can(source, 0, sum) then return end
    if not Ox.change(source, sum, "cash that was in the inventory") then return end
    for _, f in ipairs(found) do
        f.e.box.items[f.slot] = nil
        touch(f.e.id)
    end
end

-- After a change: everyone who sees one of these boxes gets it anew.
local function publish(ids)
    local set = {}
    for _, id in ipairs(ids) do set[id] = true end
    -- Piles that were emptied are gone.
    for id in pairs(set) do
        if piles[id] ~= nil and not next(boxes[id].items) then remove_pile(id) end
    end
    for _, p in ipairs(players()) do
        local source = p.id
        local me = mine(source)
        if me then
            local bag = me.box.items.backpack and bag_id(me.box.items.backpack)
            local own = set[me.id] or (bag and set[bag])
            if own then
                if onyx_cash() then cash_in(source, me) end
                changed_at_once[source] = true
                check_weapons(source, me)
                dress(source, me)
            end
            local v = views[source]
            if v then
                local seen = own
                if not seen then
                    if v.kind == "ground" then
                        for id in pairs(set) do
                            if id:sub(1, 2) == "g:" then seen = true end
                        end
                    else
                        local other = other_of(source)
                        seen = other and set[other.id]
                    end
                end
                if seen then show(source) end
            end
        end
    end
end

----------------------------------------------------------------------
-- Changes a player asks for
----------------------------------------------------------------------

-- "me", "bag" or "other" to its box. `make`: a pile is started when they
-- put something on empty ground.
local function side(source, me, which, make)
    if which == "me" then return me end
    if which == "bag" then
        local bag = worn_bag(me)
        if bag then return bag end
        return nil, "gone"
    end
    if which == "other" then
        local other, why = other_of(source)
        if other then return other end
        if why == "ground" and make then
            local id, full = new_pile(place(source))
            if not id then return nil, full end
            views[source].pile = id
            return { id = id, box = boxes[id], fresh = true }
        end
        return nil, why == "ground" and "gone" or why
    end
    return nil, "gone"
end

local function forget_fresh(e)
    if e and e.fresh and piles[e.id] ~= nil and not next(e.box.items) then
        remove_pile(e.id)
        if e.box then dirty[e.id] = nil end
    end
end

local function slot_name(v)
    if type(v) == "number" then v = tostring(v) end
    if type(v) ~= "string" or #v > 8 then return nil end
    -- One way to write each number: "01" or "1e1" would be a slot of its
    -- own that nothing counts.
    if tonumber(v) and not v:match("^[1-9]%d*$") then return nil end
    return v
end

local acts = {}

-- Moves `count` of what lies in one slot to another. What is there
-- already is stacked on, or changes places.
function acts.move(source, me, from_side, from_slot, to_side, to_slot, count)
    from_slot, to_slot = slot_name(from_slot), slot_name(to_slot)
    if not from_slot or not to_slot then return nil, "cant_go" end
    local from, why = side(source, me, from_side)
    if not from then return nil, why end
    local it = from.box.items[from_slot]
    if not it then return nil, "gone" end
    if from_side == to_side and from_slot == to_slot then return true end
    count = count == nil and it.c or int(count, 1, it.c)
    if not count then return nil, "cant_go" end
    local to, why2 = side(source, me, to_side, true)
    if not to then return nil, why2 end
    -- Out of a bag into the slot the bag is worn in, or the bag into
    -- itself: neither is a place for it.
    if bag_id(it) == to.id then return nil, "bag_in_bag" end
    local ok, reason = fits_slot(to.id, to.box, to_slot, it, to.slots)
    if not ok then
        forget_fresh(to)
        return nil, reason
    end
    local list = from.id == to.id and { from } or { from, to }
    if from.id == to.id then to = from end
    local done, no = attempt(list, function()
        local a, b = from.box.items[from_slot], to.box.items[to_slot]
        if b and b.n == a.n and def_of(a.n).stack > 1 and same_meta(a.m, b.m) then
            local n = math.min(count, def_of(a.n).stack - b.c)
            if n <= 0 then return false, "no_room" end
            b.c += n
            a.c -= n
            if a.c <= 0 then from.box.items[from_slot] = nil end
            return true
        end
        if not b then
            if count == a.c then
                from.box.items[from_slot] = nil
                to.box.items[to_slot] = a
            else
                a.c -= count
                to.box.items[to_slot] = { n = a.n, c = count, m = a.m }
            end
            return true
        end
        if count ~= a.c then return false, "no_room" end
        if bag_id(b) == from.id then return false, "bag_in_bag" end
        local back, no_back = fits_slot(from.id, from.box, from_slot, b, from.slots)
        if not back then return false, no_back end
        from.box.items[from_slot], to.box.items[to_slot] = b, a
        return true
    end)
    if not done then
        forget_fresh(to)
        return nil, no
    end
    publish({ from.id, to.id })
    return true
end

-- Shift+click: to wherever makes sense from here.
function acts.quick(source, me, from_side, from_slot)
    from_slot = slot_name(from_slot)
    local from, why = side(source, me, from_side)
    if not from then return nil, why end
    local it = from_slot and from.box.items[from_slot]
    if not it then return nil, "gone" end
    local bag = worn_bag(me)
    local goals = {}
    if from_side == "other" then
        goals = { me, bag }
    else
        local other, no = side(source, me, "other")
        -- Bare ground isn't somewhere you mean to throw things by a click.
        if other then
            goals = { other }
        elseif no == "locked" or no == "too_far" then
            return nil, no
        elseif from_side == "me" and tonumber(from_slot) then
            goals = { bag }
        else
            goals = { me }
        end
        if not next(goals) then
            local gear = def_of(it.n).gear
            if gear then return acts.move(source, me, from_side, from_slot, "me", gear) end
            return true
        end
    end
    local reason = "no_room"
    for _, to in pairs(goals) do
        if to.id ~= from.id or not tonumber(from_slot) then
            if bag_id(it) == to.id then return nil, "bag_in_bag" end
            if not (def_of(it.n).bag and to.id:sub(1, 2) == "b:") then
                if to.id == from.id then to = from end
                local ok, no = attempt(to == from and { from } or { from, to }, function()
                    local a = from.box.items[from_slot]
                    from.box.items[from_slot] = nil
                    local left = pour(to, a.n, a.c, a.m)
                    if left >= a.c then return false, "no_room" end
                    if left > 0 then
                        a.c = left
                        from.box.items[from_slot] = a
                    end
                    return true
                end)
                if ok then
                    publish({ from.id, to.id })
                    return true
                end
                reason = no
            else
                reason = "bag_in_bag"
            end
        end
    end
    return nil, reason
end

function acts.split(source, me, which, slot, count)
    slot = slot_name(slot)
    local e, why = side(source, me, which)
    if not e then return nil, why end
    local it = slot and e.box.items[slot]
    if not it then return nil, "gone" end
    count = int(count, 1, it.c - 1)
    if not count then return nil, "cant_go" end
    local slots = e.slots or size_of(e.id, e.box)
    for i = 1, slots do
        if not e.box.items[tostring(i)] then return acts.move(source, me, which, slot, which, tostring(i), count) end
    end
    return nil, "no_room"
end

function acts.drop(source, me, which, slot, count)
    slot = slot_name(slot)
    if which == "other" then return nil, "cant_go" end
    local at = place(source)
    if not at then return nil, "gone" end
    if at.car then return nil, "in_car" end
    local from, why = side(source, me, which)
    if not from then return nil, why end
    local it = slot and from.box.items[slot]
    if not it then return nil, "gone" end
    count = count == nil and it.c or int(count, 1, it.c)
    if not count then return nil, "cant_go" end
    -- On the pile at their feet if it has room, or a new one.
    local reason
    for try = 1, 2 do
        local id = try == 1 and pile_near(at) or nil
        local to
        if try == 1 and id then
            to = { id = id, box = boxes[id] }
        elseif try == 2 then
            local new_id, full = new_pile(at)
            if not new_id then return nil, full end
            to = { id = new_id, box = boxes[new_id], fresh = true }
        end
        if to then
            local ok, no = attempt({ from, to }, function()
                local a = from.box.items[slot]
                if pour(to, a.n, count, a.m) > 0 then return false, "no_room" end
                a.c -= count
                if a.c <= 0 then from.box.items[slot] = nil end
                return true
            end)
            if ok then
                if views[source] and views[source].kind == "ground" then views[source].pile = to.id end
                publish({ from.id, to.id })
                return true
            end
            forget_fresh(to)
            reason = no
        end
    end
    return nil, reason
end

local RANK = { legendary = 1, epic = 2, rare = 3, uncommon = 4, common = 5 }

function acts.sort(source, me, which)
    local e, why = side(source, me, which)
    if not e then return nil, why end
    local ok, no = attempt({ e }, function()
        local list, keep = {}, {}
        for slot, it in pairs(e.box.items) do
            if tonumber(slot) then list[#list + 1] = it else keep[slot] = it end
        end
        table.sort(list, function(a, b)
            local da, db_ = def_of(a.n), def_of(b.n)
            local ra, rb = RANK[da.rarity] or 9, RANK[db_.rarity] or 9
            if ra ~= rb then return ra < rb end
            if a.n ~= b.n then return a.n < b.n end
            return a.c > b.c
        end)
        local hot = {}
        for slot, it in pairs(keep) do hot[slot] = it end
        -- Without the quick slots there: sorting must not fill them up.
        e.box.items = {}
        for _, it in ipairs(list) do
            if pour(e, it.n, it.c, it.m) > 0 then return false, "no_room" end
        end
        for slot, it in pairs(hot) do e.box.items[slot] = it end
        return true
    end)
    if ok then publish({ e.id }) end
    return ok, no
end

function acts.look(source, me, kind)
    local near = places_near(source)
    if not look(source, kind, near) then return nil, "too_far" end
    views[source].tabs = { ground = near.ground, trunk = near.trunk and true or nil,
        glovebox = near.glovebox and true or nil, stash = near.stash and near.stash.label or nil }
    show(source)
    return true
end

function acts.people(source)
    local at = place(source)
    local list = {}
    if at then
        for _, p in ipairs(players()) do
            local there = p.id ~= source and place(p.id)
            if there and there.zone == at.zone and dist(there, at) <= (cfg.give_reach or 3) and #list < 12 then
                list[#list + 1] = { id = p.id, name = p.name }
            end
        end
    end
    net.emit(source, EVENT .. "people", list)
    return true
end

-- The things of a player close enough to hand something to, or nil.
local function within_reach(source, target)
    local a, b = place(source), target and target ~= source and place(target) or nil
    if not a or not b or a.zone ~= b.zone or dist(a, b) > (cfg.give_reach or 3) + 1 or down(target) then return nil end
    return mine(target)
end

-- Hands over cash, which is Onyx's money: it moves it in one step.
function acts.cash(source, me, count, target)
    count, target = int(count, 1, 1e12), int(target, 1)
    if not onyx_cash() or not count then return nil, "cant_go" end
    if not within_reach(source, target) then return nil, "nobody" end
    local left, why = Ox.hand(source, target, count)
    if not left then return nil, why == "not_enough" and "missing" or "cant_go" end
    local what = "$" .. string.format("%d", count)
    show(source)
    show(target)
    tell(source, say("gave", what, name_of(target)), "ok")
    tell(target, say("got", name_of(source), what), "ok")
    return true
end

function acts.give(source, me, which, slot, count, target)
    slot = slot_name(slot)
    target = int(target, 1)
    if which ~= "me" and which ~= "bag" then return nil, "cant_go" end
    local from, why = side(source, me, which)
    if not from then return nil, why end
    local it = slot and from.box.items[slot]
    if not it then return nil, "gone" end
    count = count == nil and it.c or int(count, 1, it.c)
    if not count then return nil, "cant_go" end
    local them = within_reach(source, target)
    if not them then return nil, "nobody" end
    local label = def_of(it.n).label
    for _, to in ipairs({ them, worn_bag(them) }) do
        if not (def_of(it.n).bag and to.id:sub(1, 2) == "b:") then
            local ok = attempt({ from, to }, function()
                local x = from.box.items[slot]
                if pour(to, x.n, count, x.m) > 0 then return false, "no_room" end
                x.c -= count
                if x.c <= 0 then from.box.items[slot] = nil end
                return true
            end)
            if ok then
                publish({ from.id, to.id })
                local what = count > 1 and count .. "x " .. label or label
                tell(source, say("gave", what, name_of(target)), "ok")
                tell(target, say("got", name_of(source), what), "ok")
                return true
            end
        end
    end
    return nil, "cant_carry"
end

----------------------------------------------------------------------
-- Counting, adding and taking (also for other scripts)
----------------------------------------------------------------------

local function own_boxes(me)
    local list = { me }
    local bag = worn_bag(me)
    if bag then list[2] = bag end
    return list
end

local function count_of(me, name, meta)
    local n = 0
    for _, e in ipairs(own_boxes(me)) do
        for _, it in pairs(e.box.items) do
            if it.n == name and (meta == nil or same_meta(it.m, meta)) then n += it.c end
        end
    end
    return n
end

local function ids_of(list)
    local ids = {}
    for i, e in ipairs(list) do ids[i] = e.id end
    return ids
end

-- Pockets first, then the bag; worn things and quick slots last.
local function take_from(list, name, count, meta)
    for pass = 1, 2 do
        for _, e in ipairs(list) do
            for slot, it in pairs(table.clone(e.box.items)) do
                local loose = tonumber(slot) ~= nil
                if count > 0 and it.n == name and loose == (pass == 1) and (meta == nil or same_meta(it.m, meta)) then
                    local id = bag_id(it)
                    -- A bag with things in it isn't taken with them inside.
                    if not (id and boxes[id] and next(boxes[id].items)) then
                        local n = math.min(count, it.c)
                        it.c -= n
                        count -= n
                        if it.c <= 0 then
                            e.box.items[slot] = nil
                        else
                            e.box.items[slot] = it
                        end
                    end
                end
            end
        end
    end
    return count
end

local function clean_meta(meta)
    if type(meta) ~= "table" or next(meta) == nil then return nil end
    local ok, text = pcall(json.encode, meta)
    if not ok or #text > 2048 then return nil end
    local copy = json.decode(text)
    copy.bag = nil
    return next(copy) and copy or nil
end

-- The list without the cash in it, and how much that is.
local function without_cash(list)
    local rest, sum = {}, 0
    for _, x in ipairs(list or {}) do
        if x.name == Ox.CASH then sum += int(x.count) else rest[#rest + 1] = x end
    end
    return rest, sum
end

-- Takes and gives in one step: all of it, or nothing. `script`: who asks, for
-- cash with Onyx, which has to let that script change money.
local function exchange(source, take, give, script)
    if Xel.on then return Xel.exchange(source, take, give) end
    if not ready then return nil, "loading" end
    local me = mine(source)
    if not me then return nil, Ox.on and player(source) and "loading" or "no_player" end
    for _, side_list in ipairs({ take or {}, give or {} }) do
        for _, x in ipairs(side_list) do
            if type(x) ~= "table" or not word(x.name) or not int(x.count, 1, 1e9) then return nil, "bad_item" end
        end
    end
    for _, x in ipairs(give or {}) do
        if not defs[x.name] then return nil, "unknown_item" end
    end
    local paid, got = 0, 0
    if onyx_cash() then
        take, paid = without_cash(take)
        give, got = without_cash(give)
        if paid + got > 0 then
            local can, no = Ox.can(source, paid, got, script)
            if not can then return nil, no end
        end
    end
    local list = own_boxes(me)
    local ok, why = attempt(list, function()
        for _, x in ipairs(take or {}) do
            if take_from(list, x.name, int(x.count), x.metadata) > 0 then return false, "missing" end
        end
        for _, x in ipairs(give or {}) do
            local left = int(x.count)
            local meta = clean_meta(x.metadata)
            for _, e in ipairs(list) do
                if left > 0 and not (defs[x.name].bag and e.id:sub(1, 2) == "b:") then
                    -- As many as this one can still carry.
                    local _, most = size_of(e.id, e.box)
                    local w = defs[x.name].weight
                    local room = (e.most or most) - weigh(e.box.items, e.id:sub(1, 2) == "p:")
                    local fit = w > 0 and math.max(0, math.min(left, math.floor(room / w + 1e-6))) or left
                    if fit > 0 then left -= fit - pour(e, x.name, fit, meta) end
                end
            end
            if left > 0 then return false, "no_room" end
        end
        return true
    end)
    if not ok then return nil, why end
    -- Looked at above, and nothing runs in between: this can't fail.
    if paid ~= got then Ox.change(source, got - paid, "items" .. (script and ": " .. script or "")) end
    publish(ids_of(list))
    return true
end

-- How many of an item they have, with Onyx's cash.
local function owned(source, me, name)
    if name == Ox.CASH and onyx_cash() then return Ox.cash(source) or 0 end
    return count_of(me, name)
end

----------------------------------------------------------------------
-- Health
----------------------------------------------------------------------

-- The game's number for a bone, from its name (FasterMP's bones.rs says
-- how; the same sum the title does).
local function bone_tag(name)
    local h = 0
    for i = 1, #name do
        h = bit32.band(h * 16 + name:upper():byte(i), 0xFFFFFFFF)
        local high = bit32.band(h, 0xF0000000)
        h = bit32.band(bit32.bxor(h, bit32.rshift(high, 24)), 0x0FFFFFFF)
    end
    return h % 0xFE8F + 0x170
end

-- Why someone can't do anything now, or nil. `lying`: only whether they are down.
local function hindered(source, lying)
    if down(source) then return "dead" end
    local why = Xel.on and Xel.held(source)
    if why == "tied" and lying then return nil end
    return why or nil
end

local bones = {}
for part, names in pairs({
    head = { "SKEL_Head", "SKEL_Neck0", "SKEL_Neck1" },
    torso = { "SKEL_Spine0", "SKEL_Spine1", "SKEL_Spine2", "SKEL_Spine3", "SKEL_Spine4", "SKEL_Pelvis",
        "SKEL_L_Clavicle", "SKEL_R_Clavicle" },
    left_arm = { "SKEL_L_UpperArm", "SKEL_L_Forearm", "SKEL_L_Hand" },
    right_arm = { "SKEL_R_UpperArm", "SKEL_R_Forearm", "SKEL_R_Hand" },
    left_leg = { "SKEL_L_Thigh", "SKEL_L_Calf", "SKEL_L_Foot" },
    right_leg = { "SKEL_R_Thigh", "SKEL_R_Calf", "SKEL_R_Foot" },
}) do
    for _, name in ipairs(names) do bones[bone_tag(name)] = part end
end

local function body_changed(source, me)
    touch(me.id)
    if not Xel.on then return show(source) end
    boxes[me.id] = hurt(me.box.body) and me.box or nil
    send_body(source)
end

local function injure(source, part, amount, bleeds)
    local me = wounds(source)
    if not me then return nil, "no_player" end
    local body = me.box.body
    if body[part] == nil or part == "bleeding" then return nil, "bad_part" end
    amount = num(amount, -100, 100) or 0
    body[part] = math.max(0, math.min(100, math.floor(body[part] - amount)))
    if bleeds == true then body.bleeding[part] = true
    elseif bleeds == false then body.bleeding[part] = nil end
    body_changed(source, me)
    return true
end

on("impact", function(from, hit)
    local target = type(hit.target) == "table" and hit.target.player
    if cfg.only_carried_weapons and type(from) == "number" and lethal[hit.weapon] and ready then
        local me = mine(from)
        if me and not carried(me, lethal[hit.weapon]) then return false end
    end
    if injuries_on() and target and hit.kind ~= "push" and player(target) then
        local damage = num(hit.damage, 0) or 0
        if damage > 0 then
            -- A hit whose place the game didn't say counts for the body.
            local part = bones[hit.bone] or "torso"
            local bleeds = hit.kind ~= "vehicle" and math.random() < (INJ.bleed_chance or 0) or nil
            injure(target, part, math.min(60, math.max(3, damage / 2)), bleeds)
        end
    end
    return nil
end)

set_interval(math.max(1, INJ.bleed_every or 15) * 1000, function()
    if not injuries_on() or not ready then return end
    for _, p in ipairs(players()) do
        local me = wounds(p.id)
        if me and next(me.box.body.bleeding) and not hindered(p.id, true) then
            net.emit(p.id, EVENT .. "effect", { bleed = num(INJ.bleed_damage, 0, 100) or 2 })
        end
    end
end)

----------------------------------------------------------------------
-- Using
----------------------------------------------------------------------

local function free(source, job)
    if busy[source] ~= job then return end
    busy[source] = nil
    net.emit(source, EVENT .. "progress")
end

-- Runs `done` after `seconds`, with a bar on their screen. Dying or
-- leaving ends it.
local function wait_for(source, seconds, label, done)
    local job = {}
    if not seconds or seconds <= 0 then
        done()
        return true
    end
    busy[source] = job
    local who = not Xel.on and my_id(source)
    net.emit(source, EVENT .. "progress", label, math.floor(seconds * 1000))
    set_timeout(math.floor(seconds * 1000), function()
        if busy[source] ~= job then return end
        free(source, job)
        if not player(source) or down(source) then return end
        if who and my_id(source) ~= who then return end -- another character by now
        done()
    end)
    return true
end

-- Where this item is now: the slot it was in, or another with the same.
local function find_again(me, id, slot, name)
    for _, e in ipairs(own_boxes(me)) do
        if e.id == id and e.box.items[slot] and e.box.items[slot].n == name then return e, slot end
    end
    for _, e in ipairs(own_boxes(me)) do
        for s, it in pairs(e.box.items) do
            if it.n == name then return e, s end
        end
    end
    return nil
end

local function use_up(source, e, slot, count)
    local ok = attempt({ e }, function()
        local it = e.box.items[slot]
        if not it or it.c < count then return false end
        it.c -= count
        if it.c <= 0 then e.box.items[slot] = nil end
        return true
    end)
    if ok then publish({ e.id }) end
    return ok
end

local ammo_owed = {}      -- source -> what to give back if the game refuses it

on("weapons:ammo", function(id, hash, ok)
    local owed = ammo_owed[id]
    if not owed or owed.hash ~= hash then return end
    ammo_owed[id] = nil
    if not ok then
        if my_id(id) ~= owed.who then -- another character by now
            local box = boxes[owed.who]
            if box and pour({ id = owed.who, box = box }, owed.name, owed.count) < owed.count then touch(owed.who) end
            return
        end
        exchange(id, nil, { { name = owed.name, count = owed.count } })
        tell(id, say("need_weapon"))
    end
end)

local function treat(source, me, use)
    if not use.stops_bleeding and not num(use.treats, 0) then return end
    local body = me.box.body
    if use.stops_bleeding then body.bleeding = {} end
    for _, part in ipairs(PARTS) do body[part] = math.min(100, body[part] + (num(use.treats, 0) or 0)) end
    body_changed(source, me)
end

-- One of XEL's items that is good for wounds, used. XEL has taken those it
-- can use by itself; the others are taken here, once it is done.
local function xel_treat(source, name, t)
    local me = wounds(source)
    if not me or not injuries_on() then return end
    if not t.use then return treat(source, me, t) end
    local who = Xel.who(source)
    if not hurt(me.box.body) then return tell(source, say("not_hurt")) end
    if busy[source] then return tell(source, say("busy")) end
    local why = hindered(source)
    if why then return tell(source, say(why)) end
    wait_for(source, num(t.seconds, 0, 600) or 0, Xel.item(name).label, function()
        local now_me = Xel.who(source) == who and wounds(source)
        if not now_me or hindered(source) or not hurt(now_me.box.body) then return end
        local ok, bad = Xel.exchange(source, { { name = name, count = 1 } }, {})
        if not ok then return tell(source, say(bad == "not_enough_items" and "missing" or bad)) end
        treat(source, now_me, t)
    end)
end

local function effects(source, me, e, slot, name)
    local use = def_of(name).use or {}
    local consume = int(use.consume, 0, 1000) or 0
    if not e.box.items[slot] or e.box.items[slot].c < consume then return tell(source, say("missing")) end
    if use.ammo_for then
        if not carried(me, use.ammo_for) then return tell(source, say("need_weapon")) end
        if not add_ammo or not weapons_on() then return tell(source, say("weapons_off")) end
        if ammo_owed[source] then return tell(source, say("busy")) end
        if not use_up(source, e, slot, math.max(1, consume)) then return end
        ammo_owed[source] = { hash = use.ammo_for, name = name, count = math.max(1, consume), who = me.id }
        add_ammo(source, use.ammo_for, int(use.ammo, 1, 9999) or 1)
        return
    end
    if consume > 0 and not use_up(source, e, slot, consume) then return end
    treat(source, me, use)
    if use.heal or use.armour then
        if use.heal and anticheat and anticheat.note_heal then pcall(anticheat.note_heal, source) end
        net.emit(source, EVENT .. "effect", { heal = num(use.heal, 0), armour = num(use.armour, 0) })
    end
end

function acts.use(source, me, which, slot)
    slot = slot_name(slot)
    if which ~= "me" and which ~= "bag" then return nil, "cant_go" end
    local e, why = side(source, me, which)
    if not e then return nil, why end
    local it = slot and e.box.items[slot]
    if not it then return nil, "gone" end
    if busy[source] then return nil, "busy" end
    local def, name = def_of(it.n), it.n
    local use = def.use

    if use and use.hash then
        if not weapons_on() then return nil, "weapons_off" end
        local rec = player(source)
        if type(rec.car) == "table" then return nil, "in_car" end
        local held = rec.weapon and tonumber(rec.weapon, 16) == tonumber(use.hash, 16)
        drawn[source] = drawn[source] or {}
        if held then
            net.emit(source, "weapons:apply", BARE, nil, "select")
        elseif drawn[source][use.hash] then
            net.emit(source, "weapons:apply", use.hash, nil, "select")
        else
            -- As the stock weapons resource does it for /weapon. Its own
            -- `access` setting is about who may ask for a weapon out of
            -- nowhere; this one they already have.
            drawn[source][use.hash] = true
            net.emit(source, "weapons:apply", use.hash)
        end
        return true
    end

    local fn = handlers[name]
    if not use and not fn then
        -- Wearing is what using a bag or a mask means.
        if def.gear then
            if which == "me" and slot == def.gear then
                for i = 1, (size_of(me.id, me.box)) do
                    if not me.box.items[tostring(i)] then
                        return acts.move(source, me, "me", slot, "me", tostring(i))
                    end
                end
                return nil, "no_room"
            end
            return acts.move(source, me, which, slot, "me", def.gear)
        end
        return nil, "no_use"
    end

    local id = e.id
    return wait_for(source, use and num(use.seconds, 0, 600), use and use.doing or def.label, function()
        local me2 = mine(source)
        if not me2 then return end
        local e2, slot2 = find_again(me2, id, slot, name)
        if not e2 then return tell(source, say("gone")) end
        local got = e2.box.items[slot2]
        local meta = got.m
        if fn then
            local ok, out = pcall(fn, source, { name = name, count = got.c, metadata = meta })
            if not ok then
                if handlers[name] == fn then handlers[name] = nil end
                log("using \"" .. name .. "\": " .. tostring(out))
                return
            end
            -- The script says true when one is used up.
            if out == true then
                local me3 = mine(source)
                local e3, slot3 = find_again(me3, id, slot2, name)
                if e3 then use_up(source, e3, slot3, 1) end
            end
        end
        if use then effects(source, me2, e2, slot2, name) end
        emit(EVENT .. "used", source, name, meta)
    end)
end

function acts.hot(source, me, index)
    index = int(index, 1, HOT)
    if not index then return nil, "cant_go" end
    if not me.box.items["h" .. index] then return true end
    local list = {}
    for i = 1, HOT do
        local it = me.box.items["h" .. i]
        list[i] = it and public_items({ ["h" .. i] = it })[1] or false
    end
    net.emit(source, EVENT .. "hot", index, list)
    return acts.use(source, me, "me", "h" .. index)
end

function acts.craft(source, me, index)
    index = int(index, 1, #recipes)
    local r = index and recipes[index]
    if not r or Xel.on and not Xel.makes(r) then return nil, "gone" end
    if busy[source] then return nil, "busy" end
    if not recipe_place(source, r) then return nil, "not_here" end
    local who = Xel.on and Xel.who(source)
    local take = {}
    for name, count in pairs(r.needs) do
        if (Xel.on and Xel.count(source, name) or me and owned(source, me, name) or 0) < count then return nil, "missing" end
        take[#take + 1] = { name = name, count = count }
    end
    local label = Xel.on and Xel.item(r.makes).label or def_of(r.makes).label
    return wait_for(source, r.seconds, label, function()
        -- With XEL they may be tied up by now, or someone else.
        if Xel.on and Xel.who(source) ~= who then return end
        local held = hindered(source)
        if held then return tell(source, say(held)) end
        if not recipe_place(source, r) then return tell(source, say("not_here")) end
        local ok, why = exchange(source, take, { { name = r.makes, count = r.count } }, r.script)
        if not ok then return tell(source, say(why == "not_enough_items" and "missing" or why)) end
        tell(source, say("made", r.count > 1 and r.count .. "x " .. label or label), "ok")
        emit(EVENT .. "crafted", source, r.makes, r.count)
    end)
end

----------------------------------------------------------------------
-- What their games say
----------------------------------------------------------------------

if net.limit then net.limit(EVENT .. "act", 25, 1000) end

local ALWAYS = { hot = true, use = true, people = true }

net.on(EVENT .. "act", function(source, action, ...)
    if type(action) ~= "string" then return end
    local fn = acts[action]
    if not fn then return end
    if Xel.on then
        -- XEL does the rest.
        if action ~= "craft" then return end
        if not Xel.who(source) then return tell(source, say("loading")) end
        local why = hindered(source)
        local ok = false
        if not why then ok, why = acts.craft(source, nil, (...)) end
        if not ok then tell(source, say(why or "cant_go")) end
        return
    end
    local me = mine(source)
    -- With Onyx they are choosing a character: a 1 typed there is no hotkey.
    if not me then return not Ox.on and tell(source, say("loading")) or nil end
    if not views[source] and not ALWAYS[action] then return end
    local ok, why
    if down(source) then
        ok, why = nil, "dead"
    else
        local a = { ... }
        for i = 1, 6 do
            if a[i] == false then a[i] = nil end
        end
        ok, why = fn(source, me, a[1], a[2], a[3], a[4], a[5], a[6])
    end
    if not ok then
        tell(source, say(why or "cant_go"))
        -- Their page waits for an answer.
        show(source)
    end
end)

if net.limit then net.limit(EVENT .. "open", 5, 2000) end
net.on(EVENT .. "open", function(source)
    if not Xel.on then return open_for(source) end
    -- A stash of ours they stand at, else their pockets, which their own
    -- game asks XEL for.
    local at = place(source)
    local s = at and not at.car and not down(source) and stash_near(at)
    if s and stash_allowed(source, s) then return Xel.stash(source, s) end
    net.emit(source, EVENT .. "pockets")
end)
-- Their page opens, with XEL.
if net.limit then net.limit(EVENT .. "body", 5, 2000) end
net.on(EVENT .. "body", function(source) if Xel.on then send_body(source) end end)
-- Their health is full again: a medic, a hospital or a first aid kit of
-- XEL's. Only their own wounds hang on it.
if net.limit then net.limit(EVENT .. "mended", 2, 5000) end
net.on(EVENT .. "mended", function(source)
    local me = Xel.on and wounds(source)
    if not me or hindered(source, true) or not hurt(me.box.body) then return end
    me.box.body = healthy()
    body_changed(source, me)
end)
net.on(EVENT .. "closed", function(source) close_for(source, true) end)

-- Items go to the page in parts: one message holds 32 KB.
local function send_defs(target)
    local part, first = {}, true
    local function send()
        net.emit(target, EVENT .. "items", part, first)
        part, first = {}, false
    end
    for _, d in ipairs(Xel.on and Xel.defs(defs) or {}) do
        part[#part + 1] = d
        if #part >= 50 then send() end
    end
    for name, d in pairs(Xel.on and {} or defs) do
        part[#part + 1] = { n = name, l = d.label, w = d.weight, s = d.stack, a = d.art, r = d.rarity, i = d.info,
            g = d.gear, m = d.money, b = d.bag and true or nil,
            u = (d.use or handlers[name] or d.gear) and true or nil,
            x = (d.use or handlers[name]) and true or nil }
        if #part >= 50 then send() end
    end
    send()
    local list = {}
    for i, r in ipairs(recipes) do
        if not Xel.on or Xel.makes(r) then list[#list + 1] = { i = i, m = r.makes, c = r.count, s = r.seconds, n = r.needs, at = r.at and (r.at.label or true) or nil } end
    end
    net.emit(target, EVENT .. "recipes", list)
end

local defs_changed = false

local function hello(source)
    if not ready then return end
    net.emit(source, EVENT .. "config", {
        open_key = cfg.open_key or "f2", hotkeys = cfg.hotkeys or {}, reach = GROUND.reach or 2.5,
        text = { ground_label = T.ground_label, press = T.press, xel_bag = T.xel_bag, xel_drop = T.xel_drop, xel_look = T.xel_look, pockets = T.pockets },
        colours = cfg.colours or {}, xel = Xel.on or nil, xel_key = Xel.on and Xel.key() or nil,
        xel_health = Xel.on and injuries_on() and true or nil, xel_crafting = Xel.on and Xel.crafting() or nil,
    })
    send_defs(source)
    send_piles(source)
    send_stashes(source)
    local me = mine(source)
    if me then dress(source, me) end
    if Xel.on then send_body(source) end
end

if net.limit then net.limit(EVENT .. "hello", 4, 10000) end
net.on(EVENT .. "hello", hello)

on("player_died", function(p)
    local source = p.id
    dead[source] = true
    busy[source] = nil
    net.emit(source, EVENT .. "progress")
    close_for(source)
    local me = mine(source)
    local at = place(source)
    if not me or not at or (cfg.on_death ~= "bag" and cfg.on_death ~= "all") then return end
    local fall = {}
    for slot, it in pairs(me.box.items) do
        if cfg.on_death == "all" or slot == "backpack" then fall[slot] = it end
    end
    if not next(fall) then return end
    for slot in pairs(fall) do me.box.items[slot] = nil end
    touch(me.id)
    spill(fall, at)
    publish({ me.id })
end)

on("player_respawned", function(p)
    dead[p.id] = nil
    -- XEL can lift someone who is still down: playerRevived says when not.
    local me = not (Xel.on and Xel.held(p.id) == "dead") and wounds(p.id)
    if me then
        me.box.body = healthy()
        body_changed(p.id, me)
    end
end)

----------------------------------------------------------------------
-- Characters, with Onyx
----------------------------------------------------------------------

local playing = {}        -- source -> the box of who they played when last seen
local NOTHING = { id = "", box = { items = {} } }

-- They play somebody else now, or nobody: nothing of the one before stays in
-- their hands or on their screen.
local function settle(source)
    if not ready or not Ox.on or Xel.on or type(source) ~= "number" or not player(source) then return end
    local id = my_id(source)
    if playing[source] ~= id then
        if playing[source] then
            close_for(source)
            busy[source], dead[source] = nil, nil
            net.emit(source, EVENT .. "progress")
            check_weapons(source, NOTHING)
            dress(source, NOTHING)
        end
        playing[source] = id
    end
    local me = id and mine(source)
    if not me then return end
    cash_in(source, me)
    dress(source, me)
    changed_at_once[source] = true
end

on("onyx:playerLoaded", settle)
on("onyx:playerLeft", settle)
on("onyx:moneyChanged", function(source) if Ox.on and views[source] then show(source) end end)

on("player_left", function(p)
    local source = p.id
    views[source], busy[source], dead[source], drawn[source] = nil, nil, nil, nil
    playing[source] = nil
    taking[source], ammo_owed[source], backs[source], changed_at_once[source] = nil, nil, nil, nil
    local visit = boxes["p:guest:" .. source]
    if visit then
        for _, it in pairs(visit.items) do
            local inside = bag_id(it)
            if inside then
                boxes[inside] = nil
                touch(inside)
            end
        end
        boxes["p:guest:" .. source] = nil
    end
end)

----------------------------------------------------------------------
-- Every second
----------------------------------------------------------------------

set_interval(1000, function()
    if not ready then return end
    -- Someone who was driven or carried away doesn't keep looking.
    for source in pairs(table.clone(views)) do
        local other, why = other_of(source)
        if not other and why ~= "ground" then close_for(source) end
    end
    local t = epoch()
    for id in pairs(table.clone(piles)) do
        if boxes[id].till and boxes[id].till <= t then
            local watched = false
            for source, v in pairs(views) do
                if v.kind == "ground" and v.pile == id then watched = true end
            end
            if not watched then
                for _, it in pairs(boxes[id].items) do
                    local inside = bag_id(it)
                    if inside then
                        boxes[inside] = nil
                        touch(inside)
                    end
                end
                remove_pile(id)
            end
        end
    end
    if piles_changed then
        piles_changed = false
        send_piles(-1)
    end
    if defs_changed then
        defs_changed = false
        send_defs(-1)
    end
    for source in pairs(changed_at_once) do emit(EVENT .. "changed", source) end
    table.clear(changed_at_once)
    flush()
end)

on("resource_stopping", function()
    for _, have in pairs(backs) do
        if have.prop then pcall(props.detach, have.prop) end
    end
    flush()
end)

----------------------------------------------------------------------
-- For other scripts: call("phantominventory", name, ...)
----------------------------------------------------------------------

local function need_body(source)
    if not ready then return nil, "loading" end
    local me = type(source) == "number" and wounds(source)
    if not me then return nil, "no_player" end
    return me
end

local function need(source)
    if not ready then return nil, "loading" end
    local me = type(source) == "number" and mine(source)
    if not me then return nil, Ox.on and type(source) == "number" and player(source) and "loading" or "no_player" end
    return me
end

provide("isReady", function() return ready and (not Xel.on or XEL.isReady == true) end)

-- "xel": the things are XEL's and Phantom Inventory shows them. "own"
-- otherwise.
provide("mode", function() return Xel.on and "xel" or "own" end)

-- Which script is calling. FasterMP says so, a script can't give another name.
local function caller() return invoking and invoking() or "unknown" end

provide("addItem", function(source, name, count, metadata)
    return exchange(source, nil, { { name = name, count = count or 1, metadata = metadata } }, caller())
end)

provide("removeItem", function(source, name, count, metadata)
    return exchange(source, { { name = name, count = count or 1, metadata = metadata } }, nil, caller())
end)

provide("exchange", function(source, take, give) return exchange(source, take, give, caller()) end)

provide("countItem", function(source, name)
    if Xel.on then return Xel.count(source, name) end
    local me, why = need(source)
    if not me then return nil, why end
    return owned(source, me, name)
end)

provide("hasItem", function(source, name, count)
    if Xel.on then return (Xel.count(source, name) or 0) >= (int(count, 1) or 1) end
    local me = need(source)
    return me ~= nil and owned(source, me, name) >= (int(count, 1) or 1)
end)

provide("canCarry", function(source, name, count)
    if Xel.on then return Xel.can_carry(source, name, count) end
    local me = need(source)
    if not me or not defs[name] then return false end
    if name == Ox.CASH and onyx_cash() then return true end
    local list = own_boxes(me)
    local yes = false
    local kept = {}
    for i, e in ipairs(list) do
        local copy = {}
        for slot, it in pairs(e.box.items) do copy[slot] = { n = it.n, c = it.c, m = it.m } end
        kept[i] = e.box.items
        e.box.items = copy
    end
    local left = int(count, 1) or 1
    for _, e in ipairs(list) do
        if left > 0 and not (defs[name].bag and e.id:sub(1, 2) == "b:") then
            local _, most = size_of(e.id, e.box)
            local w = defs[name].weight
            local room = (e.most or most) - weigh(e.box.items, e.id:sub(1, 2) == "p:")
            local fit = w > 0 and math.max(0, math.min(left, math.floor(room / w + 1e-6))) or left
            if fit > 0 then left -= fit - pour(e, name, fit) end
        end
    end
    yes = left <= 0
    for i, e in ipairs(list) do e.box.items = kept[i] end
    return yes
end)

provide("getItems", function(source)
    if Xel.on then return Xel.items(source) end
    local me, why = need(source)
    if not me then return nil, why end
    local out = {}
    for i, e in ipairs(own_boxes(me)) do
        for slot, it in pairs(e.box.items) do
            out[#out + 1] = { slot = slot, inBag = i == 2, name = it.n, count = it.c, metadata = it.m }
        end
    end
    return out
end)

-- Changes what is written on one item: label, info, durability (0-100),
-- or anything of your own. nil in `metadata` can't be told from "leave
-- it", so false takes a value away.
provide("setMetadata", function(source, slot, in_bag, metadata)
    if Xel.on then return Xel.metadata(source, slot, metadata) end
    local me, why = need(source)
    if not me then return nil, why end
    local e = in_bag and worn_bag(me) or me
    local it = e.box.items[tostring(slot)]
    if not it or type(metadata) ~= "table" then return nil, "gone" end
    local m = it.m and table.clone(it.m) or {}
    for k, v in pairs(metadata) do
        if k ~= "bag" then m[k] = v ~= false and v or nil end
    end
    if #json.encode(m) > 2048 then return nil, "too_big" end
    it.m = next(m) and m or nil
    touch(e.id)
    publish({ e.id })
    return true
end)

-- `fallback = true`: only if config.luau has no item of that name, so a
-- script can bring its items without undoing what the owner wrote.
provide("registerItem", function(name, def)
    if type(def) == "table" and def.fallback and cfg.items and cfg.items[name] and defs[name] then return true end
    local ok, why = define(name, def)
    if ok then
        local use = defs[name].use
        if use and use.hash then lethal[tonumber(use.hash, 16) or 0] = use.hash end
        defs_changed = true
        Xel.register(name, defs[name])
    end
    return ok, why
end)

-- One item's label, weight and so on, or nil for a name nobody registered.
provide("getItem", function(name)
    if Xel.on then return Xel.item(name) end
    local d = type(name) == "string" and defs[name]
    if not d then return nil end
    return { name = name, label = d.label, weight = d.weight, stack = d.stack, rarity = d.rarity,
        gear = d.gear, info = d.info, bag = d.bag }
end)

-- Every item, name -> label.
provide("listItems", function()
    if Xel.on then return Xel.list() end
    local out = {}
    for name, d in pairs(defs) do out[name] = d.label end
    return out
end)

provide("registerBag", function(name, def)
    if type(def) ~= "table" then return nil, "bad_bag" end
    local d = table.clone(def)
    d.bag = d.bag or { slots = d.slots, weight = d.carries }
    if type(d.bag) ~= "table" or not d.bag.slots or not d.bag.weight then return nil, "bad_bag" end
    local ok, why = define(name, d)
    if ok then
        defs_changed = true
        Xel.register(name, defs[name])
    end
    return ok, why
end)

-- What recipes name and XEL doesn't have goes to XEL as it is here.
local function bring_recipes()
    if not Xel.crafting() then return end
    for _, r in ipairs(recipes) do
        if defs[r.makes] then Xel.lend(r.makes, defs[r.makes]) end
        for name in pairs(r.needs) do
            if defs[name] then Xel.lend(name, defs[name]) end
        end
    end
end

provide("registerRecipe", function(r)
    local ok, why = add_recipe(r, caller())
    if not ok then return nil, why end
    if Xel.on then bring_recipes() end
    defs_changed = true
    return true
end)

provide("onUse", function(name, fn)
    if not word(name) or type(fn) ~= "function" then return nil, "bad_item" end
    handlers[name] = fn
    defs_changed = true
    Xel.use(name, fn)
    return true
end)

provide("registerStash", function(s)
    local ok, why = add_stash(s)
    if ok and stashes[s.id].at then send_stashes(-1) end
    return ok, why
end)

-- Opens a stash for a player wherever the calling script says they may.
provide("openStash", function(source, id)
    if Xel.on then
        if not stashes[id] then return nil, "no_stash" end
        return Xel.stash(source, stashes[id])
    end
    local me, why = need(source)
    if not me then return nil, why end
    local s = stashes[id]
    if not s then return nil, "no_stash" end
    if down(source) then return nil, "dead" end
    local at = place(source)
    if not at then return nil, "no_player" end
    views[source] = { kind = "stash", stash = s, granted = true, at = at, tabs = { stash = s.label } }
    show(source, true)
    return true
end)

provide("open", function(source)
    if Xel.on then net.emit(source, EVENT .. "pockets") return true end
    if not need(source) then return nil, "loading" end
    open_for(source)
    return views[source] ~= nil
end)

provide("close", function(source)
    if Xel.on then net.emit(source, EVENT .. "leave") return true end
    close_for(source)
    return true
end)

provide("getBag", function(source)
    if Xel.on then return nil, "xel" end
    local me = need(source)
    local bag = me and worn_bag(me)
    if not bag then return nil end
    return { name = bag.item.n, slots = bag.slots, carries = bag.most, weight = weigh(bag.box.items) }
end)

provide("getBody", function(source)
    local me = need_body(source)
    return me and me.box.body or nil
end)

provide("injure", function(source, part, amount, bleeding)
    return injure(source, part, amount, bleeding)
end)

provide("treat", function(source)
    local me, why = need_body(source)
    if not me then return nil, why end
    me.box.body = healthy()
    body_changed(source, me)
    return true
end)

----------------------------------------------------------------------
-- Commands
----------------------------------------------------------------------

local function staff(source, command)
    if source == 0 or is_admin(source) then return true end
    -- Our /giveitem stands before XEL's, so XEL's staff may use it too.
    if Xel.on and Xel.may(source, command) then return true end
    if Ox.staff(source) then return true end
    if permission and cfg.admin_ace and permission.allowed(source, cfg.admin_ace) then return true end
    return false
end

local function answer(source, text)
    if source == 0 then log(text) else notice(source, text) end
end

local function for_staff(name, help, usage, fn)
    register_command(name, function(source, args)
        if not staff(source, name) then return answer(source, say("no_admin")) end
        if not ready then return answer(source, say("loading")) end
        fn(source, args)
    end, { help = help, usage = usage })
end

local function label_of(name)
    local d = Xel.on and Xel.item(name) or def_of(name)
    return d.label
end

local function by(source) return ": staff, " .. (source == 0 and "the console" or name_of(source)) end

local function target_of(v)
    local id = int((tostring(v or ""):gsub("^#", "")), 1)
    return id and player(id) and id or nil
end

for_staff("giveitem", "Give a player an item", "/giveitem <id> <item> [count]", function(source, args)
    local id, name, count = target_of(args[1]), args[2], int(args[3] or 1, 1, 1e6)
    if not id then return answer(source, "No such player.") end
    if not name or not (Xel.on and Xel.item(name) or not Xel.on and defs[name]) then return answer(source, "No such item. /items lists them.") end
    if not count then return answer(source, "Usage: /giveitem <id> <item> [count]") end
    local ok, why = exchange(id, nil, { { name = name, count = count } })
    if ok then Ox.log(id, "+" .. count .. " " .. label_of(name) .. by(source)) end
    answer(source, ok and ("Gave " .. count .. "x " .. label_of(name) .. " to " .. name_of(id) .. ".") or say(why))
end)

for_staff("takeitem", "Take an item from a player", "/takeitem <id> <item> [count]", function(source, args)
    local id, name, count = target_of(args[1]), args[2], int(args[3] or 1, 1, 1e6)
    if not id then return answer(source, "No such player.") end
    if not name or not count then return answer(source, "Usage: /takeitem <id> <item> [count]") end
    local ok, why = exchange(id, { { name = name, count = count } })
    if ok then Ox.log(id, "-" .. count .. " " .. label_of(name) .. by(source)) end
    answer(source, ok and ("Took " .. count .. "x " .. label_of(name) .. " from " .. name_of(id) .. ".") or say(why))
end)

for_staff("clearinv", "Empty a player's inventory, the worn bag included", "/clearinv <id>", function(source, args)
    local id = target_of(args[1])
    if not id then return answer(source, "No such player.") end
    if Xel.on then
        local ok, why = Xel.clear(id)
        return answer(source, ok and "Emptied " .. name_of(id) .. "'s pockets." or say(why))
    end
    local me = mine(id)
    if not me then return answer(source, say("no_player")) end
    for _, it in pairs(me.box.items) do
        local inside = bag_id(it)
        if inside then
            boxes[inside] = nil
            touch(inside)
        end
    end
    me.box.items = {}
    touch(me.id)
    publish({ me.id })
    Ox.log(id, "emptied" .. by(source))
    answer(source, "Emptied " .. name_of(id) .. "'s inventory.")
end)

for_staff("items", "List the items", "/items [part of a name]", function(source, args)
    local list = {}
    for name in pairs(Xel.on and Xel.list() or defs) do
        if not args[1] or name:find(args[1]:lower(), 1, true) then list[#list + 1] = name end
    end
    table.sort(list)
    answer(source, #list > 0 and table.concat(list, ", ") or "None.")
end)

for_staff("stash", "Make or remove a stash where you stand", "/stash add <name> [slots] [kg] | remove <name> | list",
    function(source, args)
        settings.stashes = settings.stashes or {}
        local name = word(args[2], 32)
        if args[1] == "list" then
            local list = {}
            for id in pairs(stashes) do list[#list + 1] = id end
            table.sort(list)
            return answer(source, #list > 0 and table.concat(list, ", ") or "No stashes.")
        elseif args[1] == "add" and name then
            local at = source ~= 0 and place(source)
            if not at then return answer(source, "Stand where it should be, in the game.") end
            if stashes[name] then return answer(source, "There is a stash with that name.") end
            local kg = int(args[4], 1, 100000)
            local s = { id = name, label = (name:gsub("[_%-]", " ")), x = at.x, y = at.y, z = at.z, zone = at.zone,
                slots = int(args[3], 1, MOST_SLOTS), weight = kg and kg * 1000 or nil, made = true }
            add_stash(s)
            settings.stashes[name] = s
            touch("settings")
            send_stashes(-1)
            Ox.log(source, "made the stash \"" .. name .. "\"")
            return answer(source, "Made the stash \"" .. name .. "\" here.")
        elseif args[1] == "remove" and name then
            if not settings.stashes[name] then
                return answer(source, stashes[name] and "That one is in the config or another script." or "No such stash.")
            end
            settings.stashes[name] = nil
            stashes[name] = nil
            touch("settings")
            send_stashes(-1)
            Ox.log(source, "removed the stash \"" .. name .. "\"")
            -- What was in it stays saved: made again, it is all there.
            return answer(source, "Removed the stash \"" .. name .. "\". Its things come back if you make it again.")
        end
        answer(source, "Usage: /stash add <name> [slots] [kg] | remove <name> | list")
    end)

----------------------------------------------------------------------
-- Start
----------------------------------------------------------------------

-- Onyx is here, now or before (`before`).
local function meet_onyx(before)
    if not Ox.look(before) then return end
    log("Onyx is here: each character has things of their own, and cash is Onyx's money")
    if not settings.onyx then
        settings.onyx = true
        touch("settings")
    end
    set_timeout(15000, function()
        if not Ox.running() then
            log("Onyx isn't running, and until it does nobody can open their inventory. "
                .. "To go on without it for good: onyx = { on = false } in the config")
        end
    end)
    for _, p in ipairs(players()) do settle(p.id) end
end
on("onyx:ready", function()
    if not ready then return end
    meet_onyx()
    for _, p in ipairs(players()) do settle(p.id) end
end)

local function start()
    for id, box in pairs(table.clone(boxes)) do
        local kind = id:sub(1, 2)
        if kind == "g:" then
            show_pile(id)
        elseif (kind == "t:" or kind == "v:") and id:sub(3, 4) == "o:" then
            -- Cars without a plate don't outlive the server. What was in
            -- one that is gone lies where it stood.
            local o = object and object(tonumber(id:sub(5)) or 0)
            if not o or tostring(o.model) ~= box.model then
                boxes[id] = nil
                touch(id)
                if box.at and next(box.items) then
                    spill(box.items, { x = box.at.x, y = box.at.y, z = box.at.z, zone = box.zone or 0 })
                end
            end
        end
    end
    for _, s in ipairs(cfg.stashes or {}) do
        local ok, why = add_stash(s)
        if not ok then log("config: a stash was left out: " .. tostring(why)) end
    end
    for _, s in pairs(settings.stashes or {}) do add_stash(s) end
    ready = true
    meet_onyx(settings.onyx)
    local n = 0
    for _ in pairs(defs) do n += 1 end
    log("Phantom Inventory v0.12.1 ready: " .. n .. " items")
    emit(EVENT .. "ready")
    for _, p in ipairs(players()) do hello(p.id) end
    Xel.start({
        started = function()
            for source in pairs(table.clone(views)) do close_for(source) end
            for source, have in pairs(table.clone(backs)) do
                pcall(props.detach, have.prop)
                backs[source] = nil
            end
            bring_recipes()
            log("XEL is running: its inventory and this one are one now, with XEL's items")
            emit(EVENT .. "ready")
            for _, p in ipairs(players()) do hello(p.id) end
        end,
        changed = function(source) changed_at_once[source] = true end,
        used = function(source, name, metadata) emit(EVENT .. "used", source, name, metadata) end,
        items = function() defs_changed = true end,
        treat = xel_treat,
        loaded = send_body,
        revived = function(source)
            dead[source] = nil
            local me = wounds(source)
            if not me or not hurt(me.box.body) then return end
            me.box.body = healthy()
            body_changed(source, me)
        end,
    })
end

local function load(after, page)
    db.all("SELECT id, body FROM boxes WHERE id > ? ORDER BY id LIMIT " .. page, { after }, function(rows, err)
        if not rows then
            -- One answer holds 1 MB: ask for fewer at a time.
            if page > 1 then return load(after, math.max(1, page // 4)) end
            return log("can't read what is saved, so nothing is opened: " .. tostring(err))
        end
        for _, row in ipairs(rows) do
            local ok, box = pcall(json.decode, row.body)
            if ok and type(box) == "table" then
                if row.id == "settings" then
                    settings = box
                else
                    if type(box.items) ~= "table" then box.items = {} end
                    boxes[row.id] = box
                end
            else
                -- Set aside, so that nothing is written over it.
                if row.id:sub(1, 4) ~= "bad:" then
                    log("a saved box can't be read. It is kept in the database as \"bad:...\"")
                    db.run("UPDATE boxes SET id = ? WHERE id = ?", { "bad:" .. epoch() .. ":" .. row.id, row.id }, function() end)
                end
            end
        end
        if #rows < page then return start() end
        load(rows[#rows].id, page)
    end)
end

if not db then
    log("needs a FasterMP server with a database ([database] in server.toml)")
else
    db.run("CREATE TABLE IF NOT EXISTS boxes(id TEXT PRIMARY KEY, body TEXT NOT NULL)", function(_, err)
        if err then return log("the database doesn't open: " .. tostring(err)) end
        load("", 100)
    end)
end
