-- client.luau with a stand-in for the game. Run by tests/client.test.mjs,
-- which puts client.luau where the line below says.
local sent, shown, heard, hooks, timers, pages, focus = {}, {}, {}, {}, {}, {}, false
local keys, clock, labels, hp = {}, 0, {}, 60
net = { on = function(n, f) heard[n] = f end, emit = function(...) table.insert(sent, { ... }) end }
on = function(n, f) hooks[n] = f end
local given = {}
provide = function(n, f) given[n] = f end
now = function() return clock end
set_interval = function(_, f) table.insert(timers, f) end
me = function() return { id = 1 } end
player = function() return { pos = { x = 0, y = 0, z = 0 } } end
input = { has_key = function(k) return k ~= "nokey" end, pressed = function(k) return keys[k] == true end,
    capture = function() end, overlay_busy = function() return false end }
label = { set = function(id, d) assert(#d.text <= 64) labels[id] = d end, clear = function(id) labels[id] = nil end }
ped = { health = function() return hp end, max_health = function() return 200 end }
health = { set = function(n) hp = n return n end }
armour = { get = function() return 50, 100 end, set = function() end }
SendNUIMessage = function(m) table.insert(shown, m) end
SetNuiFocus = function(on) focus = on end
IsNuiFocused = function() return focus end
SetNuiFocusKeepInput, SetNuiPersistent = function() end, function() end
RegisterNUICallback = function(n, f) pages[n] = f end

-- xel_core's client: takes our page when `core` is on.
local core, asked = false, {}
local menu, cleared = false, nil
json = { encode = function(t) local n = "" for k, v in t do n ..= k .. v end return n end }
call = function(to, name, who, ...)
    assert(to == "xel_core" and who == "phantominventory")
    if name == "inventoryScreen" then return core end
    if name == "menuOpen" then return menu end
    if name == "clearScreen" then cleared = ... return true end
    table.insert(asked, { ... })
    return true
end
XEL = { money = function(n) return "$" .. n end, player = { fullname = "Ann Bell", money = { cash = 20, bank = 300 },
    metadata = { hunger = 80, thirst = 55 }, job = { label = "Police", grade = { label = "Cadet" } } } }

--CLIENT--

local E = "phantominventory:"
local function last(list) return list[#list] end
assert(last(sent)[1] == E .. "hello")
keys.f2 = true hooks.tick()
assert(#sent == 1, "asked before the server said its settings")
heard[E .. "config"]({ open_key = "f2", hotkeys = { "1", "2" }, reach = 2.5, text = { press = "[%s] %s", ground_label = "Dropped items" }, colours = {} })
clock = 1 hooks.tick()
assert(last(sent)[1] == E .. "open")
hooks.tick()
assert(#sent == 2, "asked twice at once")
keys.f2 = false
heard[E .. "state"]({ me = {} })
assert(last(shown).type ~= "state", "a state shown while closed")
heard[E .. "state"]({ open = true, me = {} })
assert(given.isOpen() == true)
assert(focus and last(shown).health == 30 and last(shown).armour == 50, "open")
keys["1"] = true hooks.tick()
assert(#sent == 2, "a hotkey while open")
pages.act({ action = "move", args = { "me", "3", "bag", "1", false } }, function() end)
local m = last(sent)
assert(m[2] == "move" and m[5] == "bag" and m[7] == false, "act")
pages.close({}, function() end)
assert(not focus and last(sent)[1] == E .. "closed", "closed")
assert(given.isOpen() == false)
pages.act({ action = "move", args = {} }, function() end)
assert(last(sent)[1] == E .. "closed", "act while closed")
hooks.tick()
assert(last(sent)[2] == "hot" and last(sent)[3] == 1, "hotkey")
IsTitleOverlayOpen = function() return true end
local quiet = #sent hooks.tick() keys.f2 = true clock += 5 hooks.tick() keys.f2 = false
assert(#sent == quiet, "a key behind the map")
IsTitleOverlayOpen = nil
-- The keyboard and mouse taken back from outside (Esc held, the browser over
-- it): the page goes too, or nothing could close it any more.
heard[E .. "state"]({ open = true, me = {} })
clock += 5 hooks.tick() clock += 5 hooks.tick() assert(given.isOpen(), "closed with the keys still ours")
focus = false hooks.tick() clock += 0.1 hooks.tick() assert(given.isOpen(), "closed over one frame")
focus = true hooks.tick() clock += 5 hooks.tick() focus = false hooks.tick() clock += 0.1 hooks.tick()
assert(given.isOpen(), "the wait did not start over")
clock += 1 hooks.tick()
assert(not given.isOpen() and last(shown).type == "close" and last(sent)[1] == E .. "closed", "stuck without the keys")
heard[E .. "piles"]({ { 1, 0, 0, 0 }, { 8, 0, 0, 0 }, { 400, 0, 0, 0 } })
heard[E .. "stashes"]({ { id = "a", label = "Lockup", x = 0, y = 5, z = 0, reach = 2 } })
timers[2]()
local n, near = 0, 0
for _, d in labels do n += 1 if d.text == "[F2] Dropped items" then near += 1 end end
assert(n == 3 and near == 1, "labels " .. n .. " " .. near)
heard[E .. "piles"]({})
timers[2]()
n = 0 for _ in labels do n += 1 end
assert(n == 1, "labels taken away")
heard[E .. "effect"]({ heal = 25 }) assert(hp == 85, "heal")
heard[E .. "effect"]({ bleed = 80 }) assert(hp == 10, "a bleed doesn't kill")
hp = 0 heard[E .. "effect"]({ heal = 50 }) assert(hp == 0, "healed the dead")
heard[E .. "state"]({ open = true, me = {} })
hooks.own_died() assert(not focus, "dead and still focused")
hooks.nui_ready() hooks.resource_stopping()
print("ok    client.luau: keys, page, labels, effects")

-- With XEL. An older one: its own inventory shows, ours never opens.
local view = { drop = true, nearby = { { id = 4, name = "Bob" } },
    player = { label = "Pockets", slots = 30, weight = 900, maxWeight = 30000, items = {
        { slot = 2, name = "bat", label = "Bat", count = 1, held = true }, { slot = 6, name = "water", label = "Water", count = 4, metadata = { plate = "AB 12" } } } } }
local bag = { label = "Duffel bag", slots = 40, weight = 0, maxWeight = 50000, items = { { slot = 3, name = "rope", label = "Rope", count = 2 } } }
local n = #sent
heard[E .. "config"]({ open_key = "f2", hotkeys = { "1", "2" }, xel = true, xel_key = "i", text = {}, colours = {} })
assert(given.showInventory(view) == false and not focus, "drawn without XEL's word")
heard[E .. "pockets"]() keys["1"] = true hooks.tick() keys["1"] = false
assert(#asked == 0 and #sent == n, "acted with an older XEL")
-- One that lets us.
heard[E .. "config"]({ open_key = "f2", hotkeys = { "1", "2" }, xel = true, xel_key = "i", xel_health = true, xel_crafting = true, text = {}, colours = {} })
core = true timers[3]()
heard[E .. "pockets"]() assert(last(asked)[1] == "open")
keys["2"] = true hooks.tick() keys["2"] = false
assert(last(asked)[1] == "use" and last(asked)[2] == 2, "quick slot")
view.other, view.carried = bag, true
assert(given.showInventory(view) == true and focus and given.isOpen())
local s = last(shown)
assert(s.open and s.xel and s.name == "Ann Bell" and s.facts.cash == "$20" and s.facts.job == "Police")
assert(s.me.slots == 25 and s.me.items[1].s == "h2" and s.me.items[1].on and s.me.items[2].s == "1", "slots")
assert(s.me.items[2].i:find("AB 12") and s.bag.items[1].s == "3" and s.other.ground and s.other.slots == 15)
local function act(...) local k = #asked pages.act({ action = (...), args = { select(2, ...) } }, function() end) return #asked > k and table.concat(last(asked), " ") or nil end
assert(act("move", "me", "1", "me", "h1", 2) == "move player 6 player 1 2", "to a quick slot")
assert(act("move", "me", "1", "bag", "9", 99) == "move player 6 other 9 4", "to the bag, no more than there is")
assert(act("move", "me", "1", "other", "7", 1) == "drop 6 1", "on the ground")
assert(act("move", "bag", "3", "other", "7", 1) == nil and last(shown).type == "toast", "from the bag to the ground")
assert(act("quick", "bag", "3") == "move other 3 player 0 2" and act("quick", "me", "h2") == "move player 2 other 0 1")
assert(act("split", "me", "1", 2) == "move player 6 player 7 2" and act("split", "bag", "3", 2) == "move other 3 other 1 1")
assert(act("use", "me", "h2") == "use 2" and act("give", "me", "1", 3, 4) == "give 6 3 4")
assert(act("move", "me", "25", "me", "2") == nil and act("move", "me", "x", "me", "2") == nil and act("sort", "me") == nil and act("move") == nil)
assert(act("people") == nil and last(shown).list[1].name == "Bob")
-- A trunk beside the pockets.
view.other, view.carried = { label = "Trunk", slots = 20, weight = 0, maxWeight = 1, items = {} }, nil
given.showInventory(view) s = last(shown)
assert(not s.open and not s.bag and s.other.label == "Trunk" and act("move", "me", "1", "other", "7", 1) == "move player 6 other 7 1")
n = #sent
pages.close({}, function() end) assert(last(asked)[1] == "close" and not focus and #sent == n, "closed")
given.showInventory(view) n = #asked given.closeInventory() assert(not focus and #asked == n, "closed by XEL")
-- Crafting and wounds go with it.
heard[E .. "body"]({ head = 40, torso = 100, bleeding = { head = true } }, { 2 })
given.showInventory(view)
assert(last(sent)[1] == E .. "body", "asked for the wounds")
s = last(shown) assert(s.body.head == 40 and s.here[1] == 2, "wounds on the page")
n = #asked pages.act({ action = "craft", args = { 3 } }, function() end)
assert(last(sent)[2] == "craft" and last(sent)[3] == 3 and #asked == n, "craft goes to our server")
pages.close({}, function() end)
-- Full health after less of it mends; full health all along doesn't.
local second = timers[1]
hp = 200 n = #sent second() assert(#sent == n, "mended without a hit")
hp = 150 second() second() assert(#sent == n)
hp = 200 second() assert(last(sent)[1] == E .. "mended")
heard[E .. "body"]({ head = 100, torso = 100, bleeding = {} }, {})
n = #sent hp = 150 second() hp = 200 second() assert(#sent == n, "mended the healthy")
print("ok    client.luau: XEL's inventory on our page")

-- XEL as released: health and crafting on a page of their own.
core = false timers[3]()
heard[E .. "config"]({ open_key = "f2", hotkeys = {}, xel = true, xel_health = true, text = { xel_look = "Press %s" }, colours = {} })
assert(last(shown).look == "Press %s", "the page can't say why it is only to look at")
XEL.player.items = { water = 3, bat = 1, gone = 0 }
menu = true heard[E .. "pockets"]() assert(not focus, "over a menu of XEL's")
menu = false n = #asked heard[E .. "pockets"]() s = nil
for i = #shown, 1, -1 do if shown[i].type == "state" then s = shown[i] break end end
assert(focus and cleared == true and s.open and s.solo and #asked == n and not s.other)
assert(#s.me.items == 2 and s.me.items[1].n == "bat" and s.me.items[2].c == 3, "what they carry")
pages.act({ action = "move", args = { "me", "1", "me", "2", 1 } }, function() end) assert(#asked == n, "moved with nothing to move")
XEL.player.items.water = 1 second() assert(last(shown).me.items[2].c == 1, "kept up")
menu = true second() assert(not focus and cleared == false, "XEL needs the screen")
menu = false heard[E .. "pockets"]() pages.close({}, function() end) assert(not focus and cleared == false and #asked == n, "closed")
heard[E .. "config"]({ open_key = "f2", hotkeys = {}, xel = true, text = {}, colours = {} })
heard[E .. "pockets"]() assert(not focus, "nothing to show")
print("ok    client.luau: health and crafting beside XEL's own inventory")
