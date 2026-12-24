-- Phantom Inventory configuration. Edit, then `restart phantominventory`
-- in the server console. This is the one file you need for items, bags,
-- sizes, recipes, stashes, keys and colours.
-- Weights are in grams (1000 = 1 kg).
-- Created by BlckPhantom
Config = {
    -- Other Phantom scripts. None is needed, this one works on its own.
    -- true: work with it when it's on the server. false: ignore it, as if
    -- this inventory wasn't there for it.
    phantom_scripts = {
        doorlock = true,     -- keycards and lockpicks
        postal = true,       -- the GPS item
    },

    -- Keys. Any key name FasterMP recognises ("tab", "f2", "i"...).
    open_key = "f2",
    -- The five quick slots, in order. {} turns the keys off.
    hotkeys = { "1", "2", "3", "4", "5" },

    -- What every player carries without a bag. Slots: 5 to 50.
    pockets = { slots = 15, weight = 30000 },

    -- Things lying on the ground.
    ground = {
        slots = 15,
        weight = 50000,
        reach = 2.5,        -- metres: how close to see and take them
        minutes = 30,       -- then they are gone. 0 = never
        most = 300,         -- piles on the whole map at once
        -- An object to show for a pile, "0x" and 16 hex digits. nil: a
        -- floating label only.
        prop = nil,
    },

    -- Every shared car has a trunk and a glovebox. Cars with a plate set
    -- by a script (a garage, a dealer) keep theirs through restarts. For
    -- any other car it lasts as long as the car, then falls on the ground.
    trunk = { slots = 30, weight = 80000, reach = 4.5 },
    glovebox = { slots = 5, weight = 5000 },

    -- How close two players must be to hand something over, metres.
    give_reach = 3,

    -- What a player loses when they die: "nothing", "bag" (the bag they
    -- wear falls) or "all" (everything falls in one pile).
    on_death = "nothing",

    -- What a new player starts with.
    start = { { "phone", 1 }, { "id", 1 }, { "water", 2 }, { "burger", 1 }, { "cash", 250 } },

    -- Hits lower a body part on the Health page and can start a bleed.
    -- A bleed takes `bleed_damage` health every `bleed_every` seconds.
    injuries = {
        on = true,
        bleed_chance = 0.35,
        bleed_every = 15,
        bleed_damage = 2,
    },

    -- true: hits with a weapon from the list below that isn't in the
    -- attacker's inventory do nothing.
    only_carried_weapons = false,

    -- Who may use /giveitem, /takeitem, /clearinv and /stash. Server
    -- admins always, plus anyone permissions.txt allows this.
    admin_ace = "phantominventory.admin",

    ------------------------------------------------------------------
    -- Items. The name on the left is what scripts and commands use.
    --
    --   label, weight          what it's called, grams each
    --   stack                  most in one slot (1 = one per slot)
    --   art                    picture: ui/art/<art>.webp. Left out: the
    --                          item's name. To change a picture, replace
    --                          the file. For a new one, also add it to
    --                          `files` in resource.toml
    --   rarity                 "common" "uncommon" "rare" "epic" "legendary"
    --   gear                   slot it can be worn in: "phone" "radio"
    --                          "backpack" "mask" "armor" "gadget"
    --   bag = {slots, weight}  makes it a bag (worn in "backpack")
    --   info                   one line on the item card
    --   use = {...}            what using it does, any of:
    --       consume            how many are used up (left out: none)
    --       seconds            how long it takes
    --       doing              the words on the progress bar
    --       heal               health given
    --       armour             armour set to this many points
    --       stops_bleeding     true: ends every bleed
    --       treats             body condition given back, 0 to 100
    --       weapon             a name from the server's weapon list
    --       hash               that weapon's code (8 hex digits)
    --       ammo_for, ammo     a weapon code, and rounds per item
    ------------------------------------------------------------------
    items = {
        cash = { label = "Cash", weight = 0, stack = 1000000, money = true, info = "Paper money." },
        id = { label = "ID card", weight = 10, stack = 1, info = "Says who you are." },
        phone = { label = "Phone", weight = 190, stack = 1, gear = "phone" },
        radio = { label = "Radio", weight = 400, stack = 1, gear = "radio", rarity = "rare" },
        key = { label = "Car keys", weight = 60, stack = 1 },
        mask = { label = "Mask", weight = 80, stack = 1, gear = "mask" },

        water = { label = "Water", weight = 500, stack = 10, info = "Cold.",
            use = { consume = 1, seconds = 3, doing = "Drinking", heal = 5 } },
        burger = { label = "Burger", weight = 350, stack = 10, info = "Still warm.",
            use = { consume = 1, seconds = 4, doing = "Eating", heal = 10 } },
        bandage = { label = "Bandage", weight = 80, stack = 10, rarity = "uncommon", info = "Stops bleeding.",
            use = { consume = 1, seconds = 4, doing = "Bandaging", stops_bleeding = true, treats = 25 } },

        vest = { label = "Armor", weight = 5000, stack = 1, gear = "armor", rarity = "rare",
            info = "Use it to put the plates in.",
            use = { consume = 1, seconds = 5, doing = "Putting on armor", armour = 100 } },

        scrap = { label = "Scrap", weight = 1000, stack = 20, info = "Good for parts." },
        lockpick = { label = "Lockpick", weight = 60, stack = 10, art = "pick", rarity = "uncommon" },
        repairkit = { label = "Repair kit", weight = 2500, stack = 1, art = "kit", rarity = "rare" },

        pistol = { label = "Pistol", weight = 1000, stack = 1, rarity = "uncommon",
            use = { weapon = "pistol", hash = "362c337e" } },
        rifle = { label = "Rifle", weight = 3800, stack = 1, rarity = "epic",
            use = { weapon = "rifle", hash = "13a8dc79" } },
        knife = { label = "Knife", weight = 300, stack = 1,
            use = { weapon = "hunting-knife", hash = "6b992eee" } },
        pistol_ammo = { label = "Pistol ammo", weight = 200, stack = 20, art = "ammo", rarity = "uncommon",
            info = "A box of 12.",
            use = { consume = 1, seconds = 2, doing = "Loading", ammo_for = "362c337e", ammo = 12 } },
        rifle_ammo = { label = "Rifle ammo", weight = 400, stack = 20, art = "ammo", rarity = "rare",
            info = "A box of 30.",
            use = { consume = 1, seconds = 2, doing = "Loading", ammo_for = "13a8dc79", ammo = 30 } },

        duffel = { label = "Duffel bag", weight = 900, stack = 1, rarity = "uncommon",
            bag = { slots = 15, weight = 20000 }, info = "Wear it to open it.",
            -- The bag other players see on your back. nil: none. The model
            -- is 16 hex digits; turn and shift it until it sits right.
            worn = nil, -- { model = "...", bone = "chest", offset = {x=0,y=0,z=0}, rotation = {x=0,y=0,z=0} },
        },
        sling = { label = "Sling bag", weight = 400, stack = 1, art = "duffel",
            bag = { slots = 5, weight = 8000 }, info = "Wear it to open it." },
    },

    ------------------------------------------------------------------
    -- Crafting. `needs` is used up. `at` keeps a recipe to a place.
    ------------------------------------------------------------------
    recipes = {
        { makes = "bandage", count = 2, seconds = 5, needs = { water = 1, scrap = 1 } },
        { makes = "lockpick", count = 2, seconds = 6, needs = { scrap = 2 } },
        { makes = "repairkit", count = 1, seconds = 12, needs = { scrap = 5, lockpick = 1 } },
        -- { makes = "rifle_ammo", count = 1, seconds = 8, needs = { scrap = 2 },
        --   at = { x = 0, y = 0, z = 0, radius = 3, label = "Workbench" } },
    },

    ------------------------------------------------------------------
    -- Stashes. The easy way: stand there and type
    --   /stash add <name> [slots] [kg]
    -- Or list them here:
    --   { id = "gang", label = "Lockup", x = 0, y = 0, z = 0,
    --     slots = 50, weight = 200000,
    --     personal = true,           -- everyone has their own inside
    --     ace = "gang.lockup" },     -- only who permissions.txt allows
    ------------------------------------------------------------------
    stashes = {},
    stash = { slots = 50, weight = 200000, reach = 2 },

    -- With the Onyx framework on the server each character has things of
    -- their own, and cash is Onyx's money: it shows here and can be handed
    -- over, but it is no item any more. What players had before goes to the
    -- first character they play, and old cash turns into money.
    onyx = {
        on = true,          -- false: things belong to players, as without it
        staff = "admin",    -- the lowest rank of Onyx for the commands
    },

    -- With the XEL framework on the server there is one inventory, XEL's,
    -- and this resource shows it: items, sizes and rules come from XEL,
    -- and `items`, `pockets`, `trunk` and `start` here are left alone.
    -- `recipes` and `injuries` count there too.
    xel = {
        on = true,          -- false: two separate inventories
        crafting = true,    -- false: no crafting with XEL
        injuries = true,    -- false: no wounds or bleeding with XEL
        -- XEL's items that are good for wounds. `use`: XEL has no use of
        -- its own for it, so Phantom Inventory makes it usable and takes
        -- one. Full health, however they get it, mends everything.
        treats = {
            bandage = { stops_bleeding = true, treats = 15, seconds = 4, use = true },
            medkit = { stops_bleeding = true, treats = 100 },
        },
        -- Pictures for XEL's items, from ui/art. An item with the same
        -- name in `items` above has its picture already, and one without
        -- any shows its first letter.
        art = {
            idcard = "id", duffelbag = "duffel", medkit = "bandage", cola = "water", coffee = "water",
            sandwich = "burger", bread = "burger", machete = "knife",
            phone_pro = "phone", phone_classic = "phone", phone_edge = "phone", phone_slim = "phone", phone_blue = "phone",
            ammo_pistol = "ammo", ammo_revolver = "ammo", ammo_smg = "ammo", ammo_rifle = "ammo", ammo_tactical = "ammo",
            ammo_smallgame = "ammo", ammo_shotgun = "ammo", ammo_sniper = "ammo", ammo_mg = "ammo",
        },
        rarity = { duffelbag = "uncommon", medkit = "rare", defib = "rare", goldwatch = "epic" },
    },

    -- Colours of the page.
    colours = {
        main = "#2ee6c8",
        bag = "#ffb547",
        hurt = "#ff5d7d",
        common = "#8fa3a0",
        uncommon = "#4fd08a",
        rare = "#4aa8ff",
        epic = "#b689f2",
        legendary = "#ffb547",
    },

    -- Texts players read. Translate freely. %s is filled in.
    text = {
        pockets = "Pockets",
        wearing = "Wearing",
        near = "Near you",
        ground = "Ground",
        trunk = "Trunk",
        glovebox = "Glovebox",
        stash = "Stash",
        too_heavy = "That's too heavy.",
        no_room = "There's no room for that.",
        cant_go = "That doesn't go there.",
        bag_in_bag = "A bag doesn't fit in a bag.",
        too_far = "You're too far away.",
        gone = "That's not there any more.",
        busy = "You're already doing something.",
        dead = "Not while you're down.",
        tied = "Not with your hands tied.",
        not_hurt = "You're not hurt.",
        in_car = "Not in a car.",
        locked = "It's locked.",
        no_use = "You can't use that.",
        nobody = "Nobody is close enough.",
        gave = "You gave %s to %s.",
        got = "%s gave you %s.",
        cant_carry = "They can't carry that.",
        need_weapon = "You don't have the weapon for that.",
        weapons_off = "Weapons are switched off on this server.",
        missing = "You don't have what it takes.",
        not_here = "You can't make that here.",
        made = "Made %s.",
        ground_full = "There's too much lying around already.",
        no_admin = "You can't do that.",
        loading = "Your things are still loading.",
        ground_label = "Dropped items",
        press = "[%s] %s",
        xel_bag = "Put it in your pockets first.",
        xel_drop = "Drop things here",
        -- On an XEL that shows its own inventory. %s: the key that opens it.
        xel_look = "Press %s to use your items. The full inventory needs a newer XEL.",
        no_player = "They have no character yet.",
        unknown_item = "No such item.",
        old_xel = "That needs XEL 1.1.0 or newer.",
        not_allowed = "Onyx doesn't let this script change money.",
        not_enough_items = "They don't have that many.",
    },
}
