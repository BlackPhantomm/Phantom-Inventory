# How to test Phantom Inventory

A standalone resource, nothing else needed. About 10 minutes. Two players are
needed for steps 9 and 10 only.

## Set up

1. FasterMP: current `main` or the latest CI build, on your own local server.
2. Copy the `phantominventory` folder into the server's `resources/`.
3. In the server console: `refresh`, then `start phantominventory`. It says
   `Phantom Inventory v0.12.0 ready: 20 items`.
4. Join. The commands below go in the server console. `1` is your player number.

## Run through it

| # | Do this | This should happen |
|---|---|---|
| 1 | Press **F2** | The inventory opens with a phone, ID card, water, burger and cash. The mouse works, and you don't walk, shoot or turn the camera |
| 2 | Press **Esc**, then F2 twice | Closes, opens, closes. You can walk again each time |
| 3 | Drag the water to another slot. Ctrl+drag it, then Shift+click it | It moves. Half goes. It jumps to the ground side |
| 4 | Console: `giveitem 1 duffel`. Drag the bag to the **Backpack** slot | The bag opens under your pockets. Things can go in it |
| 5 | Drag the burger onto hotkey **1**, close, press **1** | You eat it: a short progress bar, and one is gone |
| 6 | Console: `giveitem 1 pistol`. Put it on hotkey **2**, close, press **2** | The pistol comes out |
| 7 | Drag something onto **Ground**, close, step back a few metres | A label "Dropped items" floats there. Walk up and press F2: take it back |
| 8 | Stand at the back of a car, F2, **Trunk**. Then sit in it and press F2 | The trunk opens, then the glovebox. What you put in stays |
| 9 | Second player next to you: pick an item, **Give**, their name | They get it, and both are told |
| 10 | Get shot in the arm or leg, open **Health** | That body part is hurt and may bleed. Console: `giveitem 1 bandage`, use it: the bleeding stops |
| 11 | Console: `giveitem 1 scrap 5`. Open **Crafting**, make a lockpick | A progress bar, then the lockpicks are in your pockets |
| 12 | Restart the server and join again | Everything is where you left it |

## With Onyx

Onyx 0.8.0 or later on the same server, with `onyx_characters`.

| # | Do this | This should happen |
|---|---|---|
| 1 | Join. Press **F2** and **1** on the screen where you pick a character | Nothing opens |
| 2 | Pick one, press **F2** | Your cash stands over the pockets, the same as `/money` says. It is no item |
| 3 | Second player next to you: click the cash, type an amount, **Give**, their name | Both are told, and both numbers change |
| 4 | Take something, draw the pistol, then `/characters` and pick another one | They have their own things, and no pistol in the hand |
| 5 | Go back to the first one | Everything is as you left it |

## Please look at these most

They can't be tested without the game:

- Do **F2** or **1 to 5** also do something in the game itself?
- Does the page look right over the game (size, sharpness, nothing cut off)?
- Does the hurt body part match where you were hit?
- Does the pistol come out in step 6?

## On Linux (PengVIn)

- FasterMP can't tell scripts there that the game's map or pause menu is open, so
  F2 opens the inventory over them. On Windows it stays closed.
- PengVIn uses F2 itself, to switch mouse look. Pick another `open_key` in
  `phantominventory/config.luau`.

## If something is off

Send the step number, a screenshot, and the lines with `phantominventory` from the
server console. The keys can be changed in `phantominventory/config.luau`
(`open_key`, `hotkeys`), then `restart phantominventory`.
