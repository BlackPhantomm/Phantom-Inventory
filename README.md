# Phantom Postal

Created by BlckPhantom

Postal codes for FasterMP servers. Postal numbers show right on
the game's own map, /postal sets a real GPS route to any code,
and a small Phantom HUD top-right (smoked-glass pill, teal pin
ring, ghost mark — matching Phantom Fuel) shows your nearest
postal code and distance. Admins build the map in game.

Map numbers and the GPS route need FasterMP build 196 or newer.
On older builds the script still works: /postal uses a checkpoint
marker instead of a route, and the HUD falls back to a text dial
automatically if the HUD page can't run.

Concept ported from DevBlocky's nearest-postal for FiveM (MIT).
Code rewritten for the FasterMP API.

Free (MIT).

## The map

No Leonida postal map exists yet, so this ships with the system and
the tools, not a finished map. Admins stamp codes where they belong
with /postaladd, export the map with /postalexport, and send the
export to BlckPhantom. Merged maps get baked into default_postals
in updates so every server shares one standard map.

## Install

1. Copy the `phantompostal` folder into your server's `resources/`.
2. In the server console: `refresh`, then `start phantompostal`.
3. Tune `phantompostal/config.luau`, then `restart phantompostal`.

## Commands

| Command | What it does |
|---|---|
| /postal <code> | GPS route to that code, clears when you arrive |
| /postal nearest | Nearest code + distance + direction |
| /postal clear | Remove the route/marker |
| /whereami | Nearest code + distance + direction |
| /postallist | Codes near you |
| /postalhide / /postalshow | HUD off/on |
| /postaladd <code> | Stamp code at your position (admin) |
| /postalremove <code> | Remove a code (admin) |
| /postalexport | Print the map to share/merge (admin) |
| /postalreset | Back to config defaults (admin) |
| /postalhelp | Command list |

Adding a code that already exists moves it to your position.

## Config

`phantompostal/config.luau`: HUD on/off by default, `ui_style`
(`phantom` glass pill by default, `dial` for the text dial),
update speed, arrival radius, marker kind, `map_numbers` on/off
with label and spread, `gps_route` on/off, valid code range, and
default_postals (the seeded community map).

## For other scripts

call("phantompostal", "postal_coords", 1042) --> {code,x,y,z} or nil
call("phantompostal", "nearest_postal", x, y) --> {code,distance,x,y,z} or nil

## Testing status

v1.2.1. Run on a real FasterMP build 197 server (loads, every
command, restart and saving verified, a test bot joined). The client
side was run in FasterMP 197's own script engine against its map
calls' real rules, with no errors. The HUD, map numbers and GPS route
on screen still need a human tester in game. Screenshot any
F9/console errors and they will get fixed.

## Changelog

- v1.2.1 — checked on build 197. If the game refuses the GPS
  route, /postal now falls back to the checkpoint marker instead
  of showing nothing.
- v1.2.0 — build 196 native map numbers (`map_numbers`, label and
  spread in config) and GPS route for /postal (`gps_route`).
  Older builds keep working with the checkpoint marker.
- v1.1.0 — Phantom HUD: smoked-glass pill with teal pin ring
  (`ui_style = "phantom"`, default), target ring pulses,
  automatic text-dial fallback. Matching look with Phantom Fuel.
- v1.0.0 — first release: nearest-postal dial, markers, in-game
  map building and export.

## Runner notes

Phantom Postal runs on FasterMP, and FasterMP is what players join your server
with. The runner a player uses to run the game on PC (Vodka, LarpCity,
or another one) sits under the game, not under this script, so this
script does not depend on it and needs no runner-specific setup.
The postal HUD is a web page overlay. If a player's setup can't show web pages, it falls back to the plain text dial on its own, so the postal still shows.
If something looks off for players on one runner but fine on another,
tell me which runner and version and what they saw, and I will look
into it.

Created by BlckPhantom

## License

Free under MIT. Created by BlckPhantom.
Original concept: DevBlocky's nearest-postal (MIT).
