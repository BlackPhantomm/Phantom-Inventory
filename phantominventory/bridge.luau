-- Phantom Inventory next to the XEL framework.
-- XEL has an inventory of its own that its jobs, shops, trunks and guns
-- work with. Two at once would mean two places to look, so with XEL
-- running there is one: XEL keeps the things, Phantom Inventory shows
-- them, and every call other scripts make here goes to XEL's.
-- Made with XEL's public SDK (xel.luau, unchanged).
-- Created by BlckPhantom

Xel = { on = false }

local cfg = Config or {}
local X = cfg.xel or {}
local brought = {}        -- items other scripts registered here: name -> what they said
local uses = {}           -- name -> their function
local told = {}           -- names given to XEL as usable
local bridge = {}         -- what server.luau hands over

local function player_of(source)
    return type(source) == "number" and XEL.isReady and XEL.getPlayer(source) or nil
end

-- XEL 1.1.0 and later answer at once, so a call here can too. An older
-- one answers after the call is over: nothing is asked of it, as the
-- script would be told no and the thing would be given all the same.
local function direct()
    local ok, out = pcall(call, "xel_core", "rpc.resend", "phantominventory", "")
    return ok and out ~= nil
end

local function at_once(start)
    if not direct() then return nil, "old_xel" end
    local out
    local ok, why = pcall(start, function(...)
        if not out then out = table.pack(...) end
    end)
    if not ok then return nil, tostring(why) end
    if not out then return nil, "timeout" end
    return table.unpack(out, 1, out.n)
end

local function known(name)
    return type(name) == "string" and XEL.shared.items[name] or nil
end

local function need(source)
    if not XEL.isReady then return nil, "loading" end
    local p = player_of(source)
    if not p then return nil, "no_player" end
    return p
end

-- XEL's own item of a name wins: its jobs and shops count on it.
local function bring(name, d)
    if known(name) then return true end
    XEL.registerItem(name, { label = d.label or name, weight = d.weight or 0, description = d.info,
        stack = (d.stack or 1) > 1, holds = d.bag and { slots = d.bag.slots, maxWeight = d.bag.weight } or nil })
    return true
end

local function make_usable(name)
    if told[name] then return end
    told[name] = true
    XEL.registerUsableItem(name, function(p, item)
        local fn = uses[name]
        if not fn or not p.source then return end
        local ok, out = pcall(fn, p.source, { name = name, count = item.count, metadata = item.metadata })
        if not ok then
            uses[name] = nil
            print("[phantominventory] using \"" .. name .. "\": " .. tostring(out))
        elseif out == true then
            -- The script says true when one is used up.
            p:removeItem(name, 1, item.slot)
        end
    end)
end

-- Who they are to XEL, or nil before they chose a character.
function Xel.who(source)
    local p = player_of(source)
    return p and p.citizenid or nil
end

-- Why XEL's player can't do anything: "dead", "tied" or nil.
function Xel.held(source)
    local p = player_of(source)
    local meta = p and p.metadata or {}
    return meta.isDead and "dead" or meta.cuffed and "tied" or nil
end

Xel.injuries = X.injuries ~= false

function Xel.crafting()
    return Xel.on and X.crafting ~= false and direct() or nil
end

-- Whether XEL knows all that a recipe is about.
function Xel.makes(r)
    if not Xel.crafting() or not known(r.makes) then return false end
    for name in pairs(r.needs) do
        if not known(name) then return false end
    end
    return true
end

-- An item of our own config that XEL lacks.
function Xel.lend(name, d)
    if not known(name) and not brought[name] then Xel.register(name, d) end
end

function Xel.register(name, d)
    brought[name] = d
    if Xel.on then bring(name, d) end
    return true
end

function Xel.use(name, fn)
    if not uses[name] then told[name] = nil end
    uses[name] = fn
    if Xel.on then make_usable(name) end
end

function Xel.count(source, name)
    local p, why = need(source)
    if not p then return nil, why end
    return p.items[name] or 0
end

function Xel.can_carry(source, name, count)
    local p = need(source)
    if not p or not known(name) then return false end
    return (at_once(function(cb) p:canCarry(name, count or 1, cb) end)) == true
end

local function lines(list)
    local out = {}
    for i, l in ipairs(type(list) == "table" and list or {}) do
        if type(l) ~= "table" or type(l.name) ~= "string" then return nil end
        out[i] = { name = l.name, count = l.count or 1, metadata = l.metadata }
    end
    return out
end

function Xel.exchange(source, take, give)
    local p, why = need(source)
    if not p then return nil, why end
    local a, b = lines(take), lines(give)
    if not a or not b then return nil, "bad_item" end
    for _, l in ipairs(a) do
        if l.metadata then return nil, "xel" end -- XEL takes by name or slot
    end
    local ok, reason = at_once(function(cb) p:exchange({ take = a, give = b }, "phantominventory", cb) end)
    if not ok then return nil, reason end
    return true
end

function Xel.clear(source)
    local p, why = need(source)
    if not p then return nil, why end
    return at_once(function(cb) XEL.call("inventory.clear", "player:" .. p.citizenid, cb) end)
end

-- Whether XEL's permissions let them use a command: its own of the same
-- kind decides.
local SAME = { giveitem = "giveitem", items = "giveitem", takeitem = "removeitem", clearinv = "clearinventory" }
function Xel.may(source, command)
    local p = SAME[command] and player_of(source)
    return p ~= nil and p:can("command." .. SAME[command]) == true
end

function Xel.items(source)
    local p, why = need(source)
    if not p then return nil, why end
    local inv, reason = at_once(function(cb) p:getInventory(cb) end)
    if not inv then return nil, reason end
    local out = {}
    for i, it in ipairs(inv.items or {}) do
        out[i] = { slot = tostring(it.slot), inBag = false, name = it.name, count = it.count, metadata = it.metadata }
    end
    return out
end

function Xel.metadata(source, slot, values)
    local p, why = need(source)
    if not p then return nil, why end
    slot = tonumber(slot)
    local inv, reason = at_once(function(cb) p:getInventory(cb) end)
    if not inv then return nil, reason end
    local m
    for _, it in ipairs(inv.items or {}) do
        if it.slot == slot then m = table.clone(it.metadata or {}) end
    end
    if not m or type(values) ~= "table" then return nil, "gone" end
    for k, v in pairs(values) do m[k] = v ~= false and v or nil end
    local ok, bad = at_once(function(cb) XEL.call("inventory.setMetadata", "player:" .. p.citizenid, slot, m, cb) end)
    if not ok then return nil, bad end
    return true
end

function Xel.item(name)
    local d = known(name)
    if not d then return nil end
    local ours = brought[name] or {}
    return { name = name, label = d.label, weight = d.weight, stack = d.stack and 1000000 or 1,
        rarity = ours.rarity or (X.rarity or {})[name] or "common", info = d.description,
        bag = d.holds and { slots = d.holds.slots, weight = d.holds.maxWeight } or nil }
end

function Xel.list()
    local out = {}
    for name, d in pairs(XEL.shared.items) do out[name] = d.label end
    return out
end

-- As the page wants them.
function Xel.defs(ours)
    local out = {}
    for name, d in pairs(XEL.shared.items) do
        local o = ours[name] or {}
        out[#out + 1] = { n = name, l = d.label, w = d.weight, s = d.stack and 1000000 or 1,
            a = (X.art or {})[name] or (ours[name] and o.art) or nil,
            r = (X.rarity or {})[name] or o.rarity or "common", i = d.description, b = d.holds and true or nil,
            u = d.usable and true or nil, x = d.usable and true or nil }
    end
    return out
end

function Xel.stash(source, s)
    local p, why = need(source)
    if not p then return nil, why end
    -- A personal one is told apart by whose character it is.
    local id = "phantom:" .. s.id .. (s.personal and ":" .. p.citizenid or "")
    XEL.thread(function()
        local ok, reason = p:openStash(id, { label = s.label, slots = s.slots, maxWeight = s.weight })
        if not ok and p.source then p:notify(tostring(reason), "error") end
    end)
    return true
end

function Xel.key()
    local keys = XEL.shared.config and XEL.shared.config.keys
    return type(keys) == "table" and type(keys.inventory) == "string" and keys.inventory or nil
end

-- `hooks`: { started(), changed(source), used(source, name, metadata), items(),
--   treat(source, name, what), loaded(source), revived(source) }
function Xel.start(hooks)
    bridge = hooks
    if X.on == false or type(XEL) ~= "table" then return end
    local function begin()
        Xel.on = true
        for name, d in pairs(brought) do bring(name, d) end
        for name in pairs(uses) do make_usable(name) end
        if Xel.injuries then
            for name, t in pairs(X.treats or {}) do
                if t.use and known(name) and not uses[name] then
                    told[name] = true
                    XEL.registerUsableItem(name, function() end) -- itemUsed below does it
                end
            end
        end
        if not direct() then
            print("[phantominventory] this XEL is older than 1.1.0: other scripts can see items through "
                .. "Phantom Inventory but not give or take them. Update XEL.")
        end
        bridge.started()
    end
    XEL.on("ready", begin)
    -- Restarted beside an XEL that runs, it was ready before we were.
    if XEL.isReady then begin() end
    XEL.on("playerUpdated", function(p, key)
        if key == "items" and p.source then bridge.changed(p.source) end
    end)
    XEL.on("itemUsed", function(p, item)
        local source, t = p.source, (X.treats or {})[item.name]
        if t and not uses[item.name] then bridge.treat(source, item.name, t) end
        bridge.used(source, item.name, item.metadata)
    end)
    XEL.on("playerLoaded", function(p) if p.source then bridge.loaded(p.source) end end)
    XEL.on("playerRevived", function(p) if p.source then bridge.revived(p.source) end end)
    on("xel:sharedUpdated", function(key)
        if key == "items" then bridge.items() end
    end)
end
