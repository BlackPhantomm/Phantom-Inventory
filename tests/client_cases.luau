-- client.luau with a stand-in for the game. Run by tests/client.test.mjs,
-- which puts client.luau where the line below says.
local sent, shown, heard, hooks, timers, pages, focus = {}, {}, {}, {}, {}, {}, false
local keys, clock, labels, hp = {}, 0, {}, 60
net = { on = function(n, f) heard[n] = f end, emit = function(...) table.insert(sent, { ... }) end }
on = function(n, f) hooks[n] = f end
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
SetNuiFocusKeepInput, SetNuiPersistent = function() end, function() end
RegisterNUICallback = function(n, f) pages[n] = f end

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
assert(focus and last(shown).health == 30 and last(shown).armour == 50, "open")
keys["1"] = true hooks.tick()
assert(#sent == 2, "a hotkey while open")
pages.act({ action = "move", args = { "me", "3", "bag", "1", false } }, function() end)
local m = last(sent)
assert(m[2] == "move" and m[5] == "bag" and m[7] == false, "act")
pages.close({}, function() end)
assert(not focus and last(sent)[1] == E .. "closed", "closed")
pages.act({ action = "move", args = {} }, function() end)
assert(last(sent)[1] == E .. "closed", "act while closed")
hooks.tick()
assert(last(sent)[2] == "hot" and last(sent)[3] == 1, "hotkey")
heard[E .. "piles"]({ { 1, 0, 0, 0 }, { 8, 0, 0, 0 }, { 400, 0, 0, 0 } })
heard[E .. "stashes"]({ { id = "a", label = "Lockup", x = 0, y = 5, z = 0, reach = 2 } })
timers[1]()
local n, near = 0, 0
for _, d in labels do n += 1 if d.text == "[F2] Dropped items" then near += 1 end end
assert(n == 3 and near == 1, "labels " .. n .. " " .. near)
heard[E .. "piles"]({})
timers[1]()
n = 0 for _ in labels do n += 1 end
assert(n == 1, "labels taken away")
heard[E .. "effect"]({ heal = 25 }) assert(hp == 85, "heal")
heard[E .. "effect"]({ bleed = 80 }) assert(hp == 10, "a bleed doesn't kill")
hp = 0 heard[E .. "effect"]({ heal = 50 }) assert(hp == 0, "healed the dead")
heard[E .. "state"]({ open = true, me = {} })
hooks.own_died() assert(not focus, "dead and still focused")
hooks.nui_ready() hooks.resource_stopping()
print("ok    client.luau: keys, page, labels, effects")
