// What the tests share: a real server with Phantom Inventory on it, another
// script that uses it, and players.
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { basename, join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const xel = process.env.XEL;
if (!xel) { console.error('Set XEL to a checkout of the XEL repository (its tests/harness.mjs is used).'); process.exit(2); }
const { Server, test, finish, until, sleep } = await import(join(xel, 'tests/harness.mjs'));
export { Server, test, finish, until, sleep };
export const here = dirname(fileURLToPath(import.meta.url));
export const E = 'phantominventory:';
export const AT = [100, 200, 30];

// Another script on the server, as someone would write it.
const HELPER = `
local INV = "phantominventory"
local function register()
    call(INV, "registerBag", "hiker", { label = "Hiking pack", weight = 1200, bag = { slots = 25, weight = 35000 } })
    call(INV, "registerItem", "ticket", { label = "Ticket", weight = 1, stack = 50 })
    call(INV, "onUse", "ticket", function(source, item) print("ticket used by " .. source .. " of " .. item.count) return true end)
    call(INV, "registerStash", { id = "vault", label = "Vault", slots = 10, weight = 50000 })
    print("registered")
end
on("phantominventory:ready", register)
if call(INV, "isReady") then register() end
register_command("t", function(_, args)
    local fn = table.remove(args, 1)
    for i, a in ipairs(args) do
        if a:match("^[{%[]") then args[i] = json.decode(a) else args[i] = a == "true" or tonumber(a) or a end
    end
    local out = table.pack(call(INV, fn, table.unpack(args)))
    print("RESULT " .. json.encode({ out[1] == nil and "nil" or out[1], out[2] == nil and "" or out[2] }))
end)
register_command("shop", function(_, args)
    local me = tonumber(args[1])
    local out = {}
    local function note(name, ...) local r = table.pack(call(INV, name, ...)) out[#out + 1] = { r[1] == nil and "nil" or r[1], r[2] or "" } end
    note("exchange", me, { { name = "cash", count = 25 } }, { { name = "water", count = 2 } })
    note("exchange", me, { { name = "cash", count = 25 } }, { { name = "scrap", count = 40 } })   -- too heavy
    note("exchange", me, { { name = "cash", count = 9999 } }, { { name = "water", count = 1 } })  -- too dear
    note("exchange", me, { { name = "cash", count = 100 }, { name = "cash", count = 200 } }, {})  -- 300 of 225
    note("registerRecipe", { makes = "ticket", count = 5, seconds = 0.2, needs = { water = 1 } })
    note("addItem", me, "lockpick", 1, { durability = 20, label = "Bent pick" })
    note("addItem", me, "lockpick", 1)
    note("hasItem", me, "lockpick", 2)
    note("hasItem", me, "lockpick", 3)
    note("treat", me)
    print("SHOP " .. json.encode(out))
end)
register_command("onduty", function(_, args)
    local p = call("xel_core", "getPlayer", tonumber(args[1]))
    print("DUTY " .. tostring(call("xel_core", "rpc", "invhelper", "d1", "job.duty", p.citizenid, true)))
end)
register_command("car", function(_, args)
    print("CAR " .. tostring(spawn_car(tonumber(args[1]), "3d45e1e69ec09232")))
end)
register_command("plate", function(_, args) entity_data.set(tonumber(args[1]), "plate", args[2]) print("plated") end)
register_command("uncar", function(_, args) print("gone " .. tostring(remove_object(tonumber(args[1])))) end)
register_command("lockcar", function(_, args) car_lock(tonumber(args[1]), args[2] == "on") print("lock set") end)
`;

// `core`: with XEL. `add`: { folder of a resource: lines for its config }.
export async function server(extra = '', { core = false, add = {} } = {}) {
  // The harness wants XEL's core there; it goes before the start, as it would
  // keep players without a character in worlds of their own.
  const s = new Server({ ours: ['xel_core'] });
  if (!core) rmSync(join(s.dir, 'resources', 'xel_core'), { recursive: true });
  const to = join(s.dir, 'resources', 'phantominventory');
  cpSync(join(here, '..', 'phantominventory'), to, { recursive: true });
  if (extra) writeFileSync(join(to, 'config.luau'), readFileSync(join(to, 'config.luau'), 'utf8') + '\n' + extra + '\n');
  for (const [from, lines] of Object.entries(add)) {
    const dir = join(s.dir, 'resources', basename(from));
    cpSync(from, dir, { recursive: true });
    writeFileSync(join(dir, 'config.luau'), readFileSync(join(dir, 'config.luau'), 'utf8') + '\n' + lines + '\n');
  }
  const helper = join(s.dir, 'resources', 'invhelper');
  mkdirSync(helper);
  writeFileSync(join(helper, 'resource.toml'), 'description = "test"\nserver_scripts = ["server.luau"]\n');
  writeFileSync(join(helper, 'server.luau'), HELPER);
  writeFileSync(join(s.dir, 'server.toml'), 'empty_world = true\n');
  await s.start();
  await s.line(/Phantom Inventory v[\d.]+ ready/);
  await s.line(/invhelper\] registered/);
  if (core) await s.line(/this one are one now/, 20000);
  s.call = async (fn, ...args) => JSON.parse((await s.run(['t', fn, ...args].join(' '), /RESULT (.*)/))[1]);
  return s;
}

export const arr = (v) => (Array.isArray(v) ? v : []);
export const items = (box) => Object.fromEntries(arr(box?.items).map((i) => [i.s, i]));
export const count = (box, name) => arr(box?.items).filter((i) => i.n === name).reduce((t, i) => t + i.c, 0);

export async function player(s, name, at = AT) {
  const p = await s.join(name, at);
  await sleep(400);
  p.emit(E + 'hello');
  await p.next(E + 'recipes', () => true, 8000, 0);
  p.look = async () => {
    const from = p.events.length;
    p.emit(E + 'open');
    return (await p.next(E + 'state', () => true, 8000, from)).args[0];
  };
  // One request, and what came of it: the last state, and what they were told.
  p.act = async (...args) => {
    const from = p.events.length;
    p.emit(E + 'act', ...args);
    await sleep(160);
    const got = p.events.slice(from);
    const states = got.filter((e) => e.name === E + 'state');
    const toast = got.filter((e) => e.name === E + 'toast').at(-1);
    return { state: states.at(-1)?.args[0], kind: toast?.args[0], text: toast?.args[1], got };
  };
  return p;
}
