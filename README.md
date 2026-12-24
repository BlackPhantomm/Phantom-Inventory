# Phantom Inventory

Created by BlckPhantom

![Phantom Inventory](docs/showcase.jpg)

An inventory for FasterMP servers: pockets, bags you wear, car trunks,
stashes, things on the ground, a health page and crafting. Everything is
decided by the server, everything is set in one file, and any other script
can add items, bags and recipes of its own.

Free (MIT). No framework needed, and it works with [Onyx](#with-onyx) and
[XEL](#with-xel).

**Status: 0.12, not yet tried in the game.** See [What is tested](#what-is-tested).

## What's in it

- **Drag and drop** with stacks, splitting, sorting, search, weights and
  rarity. Shift+click moves a thing to the other side, Ctrl+drag takes half,
  double-click uses it, 1 to 5 puts it on a hotkey.
- **Bags.** Wear one and it opens under your pockets, with its own slots and
  weight. Drop it, hand it over or lock it in a trunk, and what is in it goes
  along. A bag doesn't fit in a bag.
- **Gear slots:** phone, radio, backpack, mask, armor, gadget. Five hotkeys
  that also work with the inventory closed.
- **Trunks and gloveboxes** on every shared car. Locked cars stay shut. Cars
  with a plate set by a script keep their things through restarts.
- **The ground.** Everyone close by sees the same pile and takes from it live.
- **Stashes**, shared or one per player, made in the game with `/stash add`.
- **Health page.** Six body parts that get hurt where you are hit, and bleed.
- **Crafting**, anywhere or at a workbench.
- **Giving** to a player next to you.

## Install

1. Copy the `phantominventory` folder into your server's `resources/`.
2. In the server console: `refresh`, then `start phantominventory`.
3. In the game: **F2**.
4. Change `phantominventory/config.luau`, then `restart phantominventory`.

## Commands (staff)

| Command | What it does |
|---|---|
| `/giveitem <player id> <item> [count]` | Gives an item |
| `/takeitem <player id> <item> [count]` | Takes it |
| `/clearinv <player id>` | Empties their inventory |
| `/items` | Lists the item names |
| `/stash add <name> [slots] [kg]` | A stash where you stand |

Server admins can use them, and anyone with the `phantominventory.admin`
permission (`admin_ace` in the config). `giveitem` and the others work in the
server console too.

## Changing it

`config.luau` has the items, bags, recipes, sizes, keys, colours and texts, each
explained where it stands. A new item is one line:

```lua
donut = { label = "Donut", weight = 90, stack = 10, art = "burger",
    use = { consume = 1, seconds = 2, doing = "Eating", heal = 5 } },
```

Pictures are `ui/art/<name>.webp`, square, 256 pixels. Replace a file to change
a picture. For a new one, add it to `files` in `resource.toml` as well. An item
without a picture shows its first letter.

To see the page without the game, open `ui/index.html?demo=1` in a browser.

## With Onyx

With [Onyx](https://github.com/BlackPhantomm/Onyx) 0.8.0 or later on the server,
start order doesn't matter and there is nothing to set up.

- **Each character has things of their own**: pockets, bag, wounds and personal
  stashes. While somebody picks a character the inventory stays shut.
- **Cash is Onyx's money**, not an item. It stands over the pockets, and a click on
  it hands some to a player next to you. It can't be dropped or put away.
- **What players had before** goes to the first character they play, and cash that
  was an item turns into money when somebody holds it.
- **The starting things** are for a player's first characters only, as many as they
  have slots, so making and deleting them brings nothing.
- **Staff**: Onyx's admins and up can use the commands, and Onyx logs it. The rank
  is `onyx.staff` in the config.
- **Scripts** can use Onyx's functions (`player:AddItem`, `player:BuyItem` and so
  on, in Onyx's docs/api.md) or the ones below. `cash` in `exchange`, `addItem` and
  the others is Onyx's money, and the script must be allowed to change it:
  `onyx allow my_shop money`.

Once Onyx was here, nobody can open anything while it isn't running: nobody could
say whose things they are. `onyx = { on = false }` goes on without it, and things
belong to players again.

## With XEL

XEL has an inventory of its own, which its jobs, shops, trunks and guns work
with. Two at once would be a mess, so with XEL running there is one: XEL keeps
the things and Phantom Inventory works on top of it. Nothing to set up.

- **Other scripts** call Phantom Inventory as always. Items, bags, stashes and
  `onUse` land in XEL, and what XEL's jobs give is seen here. An item XEL has
  already stays XEL's.
- **The screen**: XEL 1.1.2 and older always show their own, with the same things
  in it. This one shows, bags, trunks and stashes too, on an XEL that lets another
  resource draw its inventory. XEL has that on its `dev-server` branch, but not in
  a release yet. To use it now, take that branch, or see below.
- **Crafting** uses XEL's items and the `recipes` of this config. XEL has scrap
  metal, but as released nothing hands it out: sell or give it somewhere, or
  change the recipes. `crafting = false` turns it off.
- **Health**: hits hurt the part they land on, and it can bleed. A bandage stops
  a bleed, and full health mends everything, from a first aid kit, a medic or a
  hospital. `treats` says what helps, `injuries = false` turns it off.
- On a released XEL, the open key (F2) shows health and crafting on a page of
  their own. Your things are there to look at only: use them in XEL's own
  inventory (I).
- The items, sizes and trunks of this config are off: XEL's own count. `xel` in
  the config holds these settings, and the pictures for XEL's items.
- XEL 1.1.0 or later. With an older one scripts can look but not give or take.

`xel = { on = false }` keeps the two apart.

### This screen on XEL 1.1.1 and 1.1.2

`xel/inventory-screen.patch` changes two files of `xel_core`:
`client/page.luau` and `server/inventory.luau`. Back up `xel_core`, then in the
folder that holds XEL's `resources`:

```
git apply inventory-screen.patch
```

Restart the server. Nothing to set in either config: XEL still keeps the things
and decides everything, and if Phantom Inventory stops, XEL's own screen is
back. The same change as a branch, with its tests:
https://github.com/BlackPhantomm/xel/tree/inventory-screen (LGPL-3.0-or-later,
as XEL).

## Other Phantom scripts

None of them is needed. This one works on its own, and works with the others
when they are on the same server. `phantom_scripts` at the top of the config has
a yes or no for each:

| Script | What you get together |
|---|---|
| `doorlock` | Keycards open doors. Lockpicks are needed, start from the inventory and can break |
| `postal` | A GPS item that shows the nearest postal |

`true` works with it when it runs, `false` ignores it. Start order doesn't matter.

## For other scripts

Everything goes through `call("phantominventory", name, ...)` on the server.
Changes return `true`, or `nil` and a reason. Look at it: a full bag is a
normal answer.

### A bag script

```lua
local INV = "phantominventory"

local function register()
    call(INV, "registerBag", "hiker", {
        label = "Hiking pack", weight = 1200, rarity = "rare", art = "duffel",
        bag = { slots = 25, weight = 35000 },   -- grams
    })
end

-- Both lines: one for when the inventory starts after you, one for before.
on("phantominventory:ready", register)
if call(INV, "isReady") then register() end
```

`/giveitem <id> hiker` gives one. Wearing, opening, saving and dropping it all
work by themselves.

### A shop

```lua
-- One step: they pay only if it fits, and get it only if they paid.
local ok, why = call(INV, "exchange", source,
    { { name = "cash", count = 25 } },      -- taken
    { { name = "water", count = 2 } })      -- given
if not ok then print(why) end               -- "missing", "no_room", ...
```

### Your own use for an item

```lua
call(INV, "onUse", "lockpick", function(source, item)
    -- open your minigame here
    return true   -- used one up. false: keep it
end)
```

### All of it

| Function | What it does |
|---|---|
| `isReady()` | `true` once saved things are loaded |
| `addItem(source, name, count?, metadata?)` | Gives. All of it or nothing |
| `removeItem(source, name, count?, metadata?)` | Takes. All of it or nothing |
| `exchange(source, take?, give?)` | Lists of `{name, count, metadata?}`, in one step |
| `countItem(source, name)`, `hasItem(source, name, count?)` | Pockets and worn bag |
| `canCarry(source, name, count?)` | Is there room and weight for it |
| `getItems(source)` | List of `{slot, inBag, name, count, metadata}` |
| `setMetadata(source, slot, inBag, metadata)` | Changes one item's own data. `false` takes a value away |
| `getItem(name)`, `listItems()` | One item's label, weight and so on, and every name with its label |
| `registerItem(name, item)` | Same fields as in the config. With `fallback = true`, an item the config has already stays as it is |
| `registerBag(name, item)` | An item with `bag = {slots, weight}` |
| `registerRecipe(recipe)` | Same fields as in the config |
| `onUse(name, function(source, item))` | What using it does |
| `registerStash(stash)`, `openStash(source, id)` | A stash, and opening it for a player |
| `open(source)`, `close(source)` | The inventory itself |
| `getBag(source)` | `{name, slots, carries, weight}` or `nil` |
| `getBody(source)`, `injure(source, part, amount, bleeding?)`, `treat(source)` | The health page |

With XEL, `getBag` and taking by
metadata give `nil`. `mode()` says who keeps the things: `"own"` or `"xel"`.

On the player's side there is one: `call("phantominventory", "isOpen")`, to hide
what your script draws meanwhile.

Metadata the page shows: `label`, `info`, and `durability` (0 to 100). Things
with different metadata don't stack.

Events, with `on(name, fn)`: `phantominventory:ready`,
`phantominventory:changed` (source), `phantominventory:used` (source, item name,
metadata), `phantominventory:crafted` (source, item name, count).

`openStash` doesn't check where the player is. Your script decides that.

## What is tested

On a real FasterMP server, with test players that send what a game sends:

- moving, stacking, splitting, swapping, weights, bags, trunks, locks, stashes,
  giving, using, crafting, dying, and every function in the examples above;
- made-up slots, counts and commands from a cheating game change nothing;
- 900 random moves by three players at once, then a restart and a killed
  server: nothing appeared and nothing vanished;
- the page in a real browser against that server;
- Doorlock and Postal with it, started before and after it;
- Onyx 0.8.0: switching characters, handing over cash, trades while either one
  restarts, and scripts that may not;
- XEL 1.1.0, 1.1.1 and the newest FasterMP (2026-12-22): one set of things, whoever
  gives or takes, with crafting, wounds and bleeding.

[TESTING.md](TESTING.md) is the list for trying it in the game.

**Not checked in the game yet:** the look over the running game, the 1 to 5 and
F2 keys next to the game's own, floating labels, health and armor effects, which
body part a hit lands on, and drawing weapons.

Known limits:

- With Onyx, money and things are saved by two scripts. A normal stop saves both. If
  the server crashes, one half of a trade from the last seconds can be missing.
- FasterMP can't yet take every weapon out of a player's hand (pistols stay).
  `only_carried_weapons = true` makes hits with a weapon they don't carry do
  nothing.
- No bag shows on a player's back, and no object for things on the ground, until
  somebody finds a model for it: `worn` and `prop` in the config are for that.
- The words on the page's buttons are English. What the server says can be
  translated in the config.

## Tests

`tests/` holds them. They start a real server and need a FasterMP build and a
checkout of XEL for its test tools. The
first lines of each file say how to run it.

## License

MIT. See [LICENSE](LICENSE). `phantominventory/xel.luau` is XEL's SDK, unchanged
(LGPL-3.0-or-later, © the XEL authors).
