-- Phantom Postal configuration. Edit, then `restart phantompostal`
-- in the server console.
-- Created by BlckPhantom
Config = {
    -- Small HUD top-right showing nearest postal + distance.
    dial_default = true,
    -- "phantom" = smoked-glass pill with teal pin ring
    -- (default, falls back to text dial if the web page
    -- can't run). "dial" = small colored text dial.
    ui_style = "phantom",
    -- How often the dial checks position (milliseconds).
    update_ms = 500,
    -- /postal marker clears itself within this many metres.
    arrive_radius = 100,
    -- Map marker kind for /postal. "next" gives a checkpoint beam.
    -- Used when the GPS route is off or not available.
    marker_kind = "next",
    -- Show postal numbers on the game's own map (build 196+).
    -- Older builds just skip this, everything else still works.
    map_numbers = true,
    -- Label shown with the map numbers.
    map_numbers_label = "Postal",
    -- How far apart numbers can be before the map thins them
    -- out when zoomed out. 0 shows all of them all the time.
    map_numbers_spread = 300,
    -- /postal sets a real GPS route to the code (build 196+).
    -- Off, or on an older build, /postal uses the marker above.
    gps_route = true,
    -- Valid postal code range.
    code_min = 1,
    code_max = 99999,
    -- Seed default_postals into the saved map on first run.
    use_default_postals = true,
    -- Community postal map goes here as it gets built.
    -- Format: { code = 1042, x = 123.4, y = -567.8, z = 10 }
    -- No Leonida postal map exists yet, so this starts empty.
    -- Admins build it in game with /postaladd, export with
    -- /postalexport, and merged maps land here in updates.
    default_postals = {
    },
}
