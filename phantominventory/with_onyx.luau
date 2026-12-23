-- Phantom Inventory with the Onyx framework.
-- Each of Onyx's characters has things of their own here, and cash is Onyx's
-- money instead of an item, so there is one number for it. Everything is
-- asked of Onyx when it is needed: its events only say when to look, as any
-- script on the server can send one that looks the same.
-- Created by BlckPhantom

Ox = { on = false, CASH = "cash" }

local X = (Config or {}).onyx or {}
local MOST = 1e12         -- what an account of Onyx holds

local function ask(name, ...) return call("onyx", name, ...) end

-- Whether Onyx is here. `before`: it was, on this server. Then things belong
-- to characters, and without Onyx nobody can say whose they are: nobody gets
-- at them until it runs again.
function Ox.look(before)
    if Ox.on or X.on == false then return false end
    Ox.on = before == true or ask("IsReady") ~= nil
    return Ox.on
end

function Ox.running() return ask("IsReady") ~= nil end

-- The box of who they play. false: they have no characters, so it is the
-- player's own. nil: they are choosing one, or Onyx is still loading.
function Ox.box(source)
    local c, why = ask("GetData", source, "character")
    if type(c) == "table" and c.id then return "p:char:" .. c.id end
    if why then return nil end
    return false
end

-- How many characters of a player get the starting things. Otherwise they
-- could make one, hand it all over, delete it, and do that again.
function Ox.starts()
    local rules = ask("GetCharacterRules")
    return type(rules) == "table" and tonumber(rules.slots) or 3
end

function Ox.cash(source)
    return ask("GetMoney", source, Ox.CASH)
end

-- Whether `script` may change money in Onyx, and so take or give cash here.
-- No script: this one, for what the owner wrote in the config.
function Ox.may(script)
    if ask("IsAllowed", "money") ~= true then return false end
    return script == nil or ask("IsAllowed", "money", script) == true
end

-- Whether `take` and then `give` would work. nil and why if not.
function Ox.can(source, take, give, script)
    local have = Ox.cash(source)
    if type(have) ~= "number" then return nil, "loading" end
    if not Ox.may(script) then return nil, "not_allowed" end
    if have < take then return nil, "missing" end
    if have - take + give > MOST then return nil, "no_room" end
    return true
end

function Ox.change(source, by, reason)
    if by == 0 then return true end
    return ask(by > 0 and "AddMoney" or "RemoveMoney", source, Ox.CASH, math.abs(by), reason)
end

function Ox.hand(source, target, count)
    return ask("TransferMoney", source, target, Ox.CASH, count, "handed over")
end

function Ox.staff(source)
    return Ox.on and ask("IsStaff", source, X.staff or "admin") == true
end

function Ox.log(source, text)
    if Ox.on then ask("Log", "items", text, { source = source ~= 0 and source or nil }) end
end
