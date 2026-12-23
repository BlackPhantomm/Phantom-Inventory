// Phantom Inventory with the Onyx framework: characters, cash and the functions
// scripts have in Onyx. Besides what inventory.test.mjs needs:
//   ONYX=<path to the onyx repo>
import { cpSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { E, AT, arr, count, finish, here, Server, sleep, test, until } from './shared.mjs';

const { ONYX } = process.env;
if (!ONYX) { console.error('Set ONYX to a checkout of the Onyx repository.'); process.exit(2); }
const eq = (a, b, what) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${what}: ${JSON.stringify(a)} instead of ${JSON.stringify(b)}`); };
const yes = (v, what) => { if (!v) throw new Error(what); };
const clean = (s) => { const e = s.errors().filter((l) => /phantom|onyx|shop|sneak/.test(l)); if (e.length) throw new Error(e.join('\n')); };

// `on <function of Onyx> ...` and `inv <function of ours> ...` in the console. `ann` is a player's number.
const SHOP = `
local function value(a)
    if a:match("^[{%[]") then return json.decode(a) end
    if a == "nil" then return nil end
    return tonumber(a) or a
end
local function ask(tag, to)
    register_command(tag .. NAME, function(_, args)
        local fn, n = table.remove(args, 1), #args
        local vals = {}
        for i, a in ipairs(args) do vals[i] = value(a) end
        local out = table.pack(call(to, fn, table.unpack(vals, 1, n)))
        print("RESULT " .. json.encode({ out[1] == nil and "nil" or out[1], out[2] == nil and "" or out[2] }))
    end)
end
ask("on", "onyx")
ask("inv", "phantominventory")
local function later(text) print("CHAR " .. text) end
register_command("make" .. NAME, function(_, args)
    local ok, why = call("onyx", "CreateCharacter", tonumber(args[1]), { first = args[2], last = "Test", birth = "1990-01-31" },
        function(c, no) later(c and c.id or no) end)
    if not ok then later(why) end
end)
register_command("pick" .. NAME, function(_, args)
    local ok, why = call("onyx", "PickCharacter", tonumber(args[1]), tonumber(args[2]), function(done, no) later(done and "playing" or no) end)
    if not ok then later(why) end
end)
register_command("drop" .. NAME, function(_, args)
    call("onyx", "DeleteCharacter", tonumber(args[1]), tonumber(args[2]), function(done, no) later(done and "deleted" or no) end)
end)
-- Both in one moment, as trades go on.
register_command("worth" .. NAME, function(_, args)
    local id = tonumber(args[1])
    print("WORTH " .. call("onyx", "GetMoney", id, "cash") + 5 * call("onyx", "CountItem", id, "water"))
end)
register_command("race" .. NAME, function(_, args)
    -- Trades as fast as they go: 5 dollars for each water, both ways.
    local id = tonumber(args[1])
    set_interval(20, function()
        if math.random() < 0.5 then call("onyx", "BuyItem", id, "water", 1, "cash", 5, "race")
        else call("onyx", "SellItem", id, "water", 1, "cash", 5, "race") end
    end)
end)
`;

async function serve({ onyx = true, old = false, config = '' } = {}) {
  const s = new Server({ ours: ['xel_core'] });
  const to = join(s.dir, 'resources');
  rmSync(join(to, 'xel_core'), { recursive: true });
  cpSync(join(here, '..', 'phantominventory'), join(to, 'phantominventory'), { recursive: true });
  for (const [name, access] of [['shop', true], ['sneak', false]]) {
    mkdirSync(join(to, name));
    writeFileSync(join(to, name, 'resource.toml'), 'description = "test"\nserver_scripts = ["server.luau"]\n');
    writeFileSync(join(to, name, 'server.luau'), `local NAME = "${access ? '' : '_sneak'}"\n` + SHOP);
  }
  s.addOnyx = () => {
    cpSync(join(ONYX, 'resources/onyx'), join(to, 'onyx'), { recursive: true });
    s.append('onyx/config/access.luau', 'Config.access.scripts.shop = { money = true, items = true, jobs = true, characters = true }');
    s.append('onyx/config/settings.luau', 'Config.save_seconds = 0.2');
  };
  s.append = (file, text) => writeFileSync(join(to, file), '\n' + text + '\n', { flag: 'a' });
  if (onyx) s.addOnyx();
  s.append('phantominventory/config.luau', 'Config.items.burger.use.seconds = 1\n' + config);
  writeFileSync(join(s.dir, 'server.toml'), 'empty_world = true\n');
  s.up = async () => {
    await s.start();
    await s.line(/Phantom Inventory v[\d.]+ ready/);
    if (onyx) await s.line(/Onyx [\d.]+ is ready/);
    return s;
  };
  const ask = (tag) => async (fn, ...args) => JSON.parse((await s.run([tag, fn, ...args].join(' '), /RESULT (.*)/))[1]);
  s.on = ask('on'); s.inv = ask('inv'); s.sneakOn = ask('on_sneak'); s.sneak = ask('inv_sneak');
  s.char = async (line) => { const m = await s.run(line, /CHAR (.*)/); return m[1]; };
  s.make = async (p, name) => { const id = Number(await s.char(`make ${p.id} ${name}`)); yes(id > 0, 'made ' + name); return id; };
  s.pick = async (p, id) => { eq(await s.char(`pick ${p.id} ${id}`), 'playing', 'picked'); await sleep(150); };
  s.leave = async (p) => { eq((await s.on('LeaveCharacter', p.id))[0], true, 'left'); await sleep(150); };
  return s.up();
}
async function enter(s, name, at = AT) {
  const p = await s.join(name, at);
  await sleep(400);
  p.emit(E + 'hello');
  await p.next(E + 'recipes', () => true, 8000, 0);
  p.look = async () => { const from = p.events.length; p.emit(E + 'open'); return (await p.next(E + 'state', () => true, 8000, from)).args[0]; };
  p.act = async (...args) => {
    const from = p.events.length;
    p.emit(E + 'act', ...args);
    await sleep(160);
    const got = p.events.slice(from);
    const toast = got.filter((e) => e.name === E + 'toast').at(-1);
    return { state: got.filter((e) => e.name === E + 'state').at(-1)?.args[0], kind: toast?.args[0], text: toast?.args[1], got };
  };
  return p;
}
const has = async (s, p, name) => (await s.on('CountItem', p.id, name))[0];
const cash = async (s, p) => (await s.on('GetMoney', p.id, 'cash'))[0];
const slotOf = (st, name) => arr(st.me.items).find((i) => i.n === name)?.s;

await test('each character has things, a bag and a stash of their own', async () => {
  const s = await serve();
  try {
    const ann = await enter(s, 'Ann');
    // Nothing opens and no key works while they choose.
    const from = ann.events.length;
    ann.emit(E + 'open'); ann.emit(E + 'act', 'hot', 1);
    await sleep(300);
    yes(!ann.events.slice(from).some((e) => [E + 'state', E + 'toast'].includes(e.name)), 'opened while choosing');
    eq(await s.on('AddItem', ann.id, 'scrap', 1), ['nil', 'loading'], 'while choosing');
    eq(await s.inv('countItem', ann.id, 'water'), ['nil', 'loading'], 'asked directly while choosing');

    const a = await s.make(ann, 'Marcus'), b = await s.make(ann, 'Elena');
    await s.pick(ann, a);
    let st = await ann.look();
    eq([count(st.me, 'water'), count(st.me, 'cash'), st.cash], [2, 0, 500], 'start, with cash as Onyx money');
    if (JSON.stringify(ann.events).match(/"[pbs]:/)) throw new Error('a box id or key reached the game');
    eq(await s.on('AddItem', ann.id, 'duffel'), [true, ''], 'duffel');
    st = await ann.look();
    await ann.act('move', 'me', slotOf(st, 'duffel'), 'me', 'backpack');
    await s.on('AddItem', ann.id, 'scrap', 3, 'found');
    await s.inv('registerStash', JSON.stringify({ id: 'locker', label: 'Locker', slots: 5, weight: 50000, personal: true }));
    await s.inv('openStash', ann.id, 'locker');
    st = (await ann.act('quick', 'me', slotOf(await (async () => (await s.inv('openStash', ann.id, 'locker'), ann.events.filter((e) => e.name === E + 'state').at(-1).args[0]))(), 'scrap'))).state;
    eq(count(st.other, 'scrap'), 3, 'in the locker');
    await s.inv('injure', ann.id, 'left_arm', 40);

    // An open inventory and a burger half eaten: neither goes along.
    const eating = await ann.act('use', 'me', slotOf(st, 'burger'));
    yes(eating.got.some((e) => e.name === E + 'progress'), 'eating');
    const mark = ann.events.length;
    await s.leave(ann);
    yes(ann.events.slice(mark).some((e) => e.name === E + 'close'), 'closed on leaving');
    await s.pick(ann, b);
    await sleep(1100);
    st = await ann.look();
    eq([count(st.me, 'burger'), count(st.me, 'scrap'), st.bag ?? null, st.body.left_arm], [1, 0, null, 100], 'Elena has her own');
    await s.inv('openStash', ann.id, 'locker');
    await sleep(100);
    eq(count(ann.events.filter((e) => e.name === E + 'state').at(-1).args[0].other, 'scrap'), 0, 'her own locker');
    await s.leave(ann); await s.pick(ann, a);
    st = await ann.look();
    eq([count(st.me, 'burger'), st.bag?.label, st.body.left_arm], [1, 'Duffel bag', 60], 'Marcus as he was');

    // Onyx restarts: the same character goes on, with the same things.
    await s.run('restart onyx', /Onyx [\d.]+ is ready/);
    await sleep(500);
    eq(await has(s, ann, 'burger'), 1, 'after a restart of Onyx');
    // And while it is away nobody gets things as a player.
    await s.run('stop onyx', /onyx stopped/);
    eq(await s.inv('countItem', ann.id, 'water'), ['nil', 'loading'], 'without Onyx');
    await s.run('restart phantominventory', /Phantom Inventory v[\d.]+ ready/);
    eq(await s.inv('countItem', ann.id, 'water'), ['nil', 'loading'], 'started without Onyx');
    await s.run('start onyx', /Onyx [\d.]+ is ready/);
    await sleep(500);
    eq(await has(s, ann, 'water'), 2, 'when it is back');
    clean(s);
  } finally { await s.remove(); }
});

await test('things from before Onyx go to the first character, once, and old cash becomes money', async () => {
  const s = await serve({ onyx: false });
  try {
    let ann = await enter(s, 'Ann');
    await s.run(`giveitem ${ann.id} scrap 7`, /Gave/);
    await s.inv('registerStash', JSON.stringify({ id: 'locker', slots: 5, weight: 50000, personal: true }));
    const last = () => ann.events.filter((e) => e.name === E + 'state').at(-1).args[0];
    await s.inv('openStash', ann.id, 'locker');
    await sleep(100);
    await ann.act('move', 'me', slotOf(last(), 'scrap'), 'other', '1', 4);
    // 50 of the 250 lie on the ground.
    const st = await ann.look();
    await ann.act('move', 'me', slotOf(st, 'cash'), 'other', '1', 50);
    await sleep(1300);
    await s.crash();
    s.addOnyx();
    await s.up();
    ann = await enter(s, 'Ann');
    const a = await s.make(ann, 'Marcus'), b = await s.make(ann, 'Elena');
    await s.pick(ann, a);
    await sleep(200);
    eq([await has(s, ann, 'scrap'), await cash(s, ann)], [3, 700], 'the old things, and 200 on top of 500');
    eq(arr((await ann.look()).me.items).some((i) => i.n === 'cash'), false, 'cash as a thing');
    await s.inv('registerStash', JSON.stringify({ id: 'locker', slots: 5, weight: 50000, personal: true }));
    await s.inv('openStash', ann.id, 'locker');
    await sleep(100);
    eq(count(last().other, 'scrap'), 4, 'the old locker');
    const there = await ann.look();
    eq(count(there.other, 'cash'), 50, 'still on the ground');
    await ann.act('quick', 'other', '1');
    eq([await cash(s, ann), count((await ann.look()).me, 'cash')], [750, 0], 'picked up');
    await s.leave(ann); await s.pick(ann, b);
    eq([await has(s, ann, 'scrap'), await cash(s, ann), await has(s, ann, 'water')], [0, 500, 2], 'the second one');
    clean(s);
  } finally { await s.remove(); }
});

await test('making and deleting characters brings no endless starting things; a deleted one keeps theirs', async () => {
  const s = await serve();
  try {
    const ann = await enter(s, 'Ann');
    const got = [], ids = [];
    for (const name of ['One', 'Two', 'Three', 'Four']) {
      const id = await s.make(ann, name);
      ids.push(id);
      await s.pick(ann, id);
      got.push(await has(s, ann, 'water'));
      await s.leave(ann);
      eq(await s.char(`drop ${ann.id} ${id}`), 'deleted', 'deleted');
    }
    eq(got, [2, 2, 2, 0], 'water of each');
    await s.run(`onyx restore ${ids[0]}`, /is back/);
    await s.pick(ann, ids[0]);
    eq(await has(s, ann, 'water'), 2, 'brought back');
    clean(s);
  } finally { await s.remove(); }
});

await test('a weapon in the hand of one character is not in the hand of the next', async () => {
  const s = await serve();
  try {
    const ann = await enter(s, 'Ann');
    const a = await s.make(ann, 'Marcus'), b = await s.make(ann, 'Elena');
    await s.pick(ann, a);
    await s.on('AddItem', ann.id, 'pistol');
    let from = ann.events.length;
    await ann.act('use', 'me', slotOf(await ann.look(), 'pistol'));
    eq((await ann.next('weapons:apply', () => true, 4000, from)).args[0], '362c337e', 'drawn');
    from = ann.events.length;
    await s.leave(ann);
    await s.pick(ann, b);
    eq((await ann.next('weapons:remove', () => true, 6000, from)).args[0], '362c337e', 'taken back');
    eq(await has(s, ann, 'pistol'), 0, 'Elena has none');
    await s.leave(ann); await s.pick(ann, a);
    eq(await has(s, ann, 'pistol'), 1, 'Marcus still has it');
    clean(s);
  } finally { await s.remove(); }
});

await test('cash: one number, handed over, and only for scripts that may', async () => {
  const s = await serve();
  try {
    const ann = await enter(s, 'Ann'), bob = await enter(s, 'Bob', [101, 200, 30]), far = await enter(s, 'Far', [150, 200, 30]);
    for (const p of [ann, bob, far]) await s.pick(p, await s.make(p, p.name));
    await ann.look(); await bob.look();
    let r = await ann.act('cash', 120, bob.id);
    eq([r.kind, r.state?.cash], ['ok', 380], 'given');
    eq([await cash(s, ann), await cash(s, bob)], [380, 620], 'both');
    for (const [what, args] of Object.entries({ 'too much': [381, bob.id], negative: [-5, bob.id], half: [0.5, bob.id], text: ['1e99', bob.id], 'to nobody': [5, 99], 'to oneself': [5, ann.id], 'too far': [5, far.id], nothing: [] })) {
      r = await ann.act('cash', ...args);
      eq(r.kind, 'error', what);
    }
    eq([await cash(s, ann), await cash(s, bob), await cash(s, far)], [380, 620, 500], 'nothing moved');
    // The old way for shops still works, with Onyx's money.
    eq(await s.inv('exchange', ann.id, '[{"name":"cash","count":25}]', '[{"name":"water","count":2}]'), [true, ''], 'a shop');
    eq([await cash(s, ann), await has(s, ann, 'water'), (await s.inv('countItem', ann.id, 'cash'))[0], (await s.inv('hasItem', ann.id, 'cash', 356))[0]], [355, 4, 355, false], 'paid');
    eq(await s.inv('exchange', ann.id, '[{"name":"cash","count":25}]', '[{"name":"scrap","count":40}]'), ['nil', 'no_room'], 'too heavy');
    eq(await s.inv('exchange', ann.id, '[{"name":"cash","count":300},{"name":"cash","count":300}]', '[{"name":"water","count":1}]'), ['nil', 'missing'], 'too dear');
    eq(await cash(s, ann), 355, 'not paid');
    // A script without the right gets no money through us.
    eq(await s.sneak('addItem', ann.id, 'cash', 1000), ['nil', 'not_allowed'], 'sneak adds');
    eq(await s.sneak('exchange', ann.id, '[]', '[{"name":"cash","count":5}]'), ['nil', 'not_allowed'], 'sneak exchanges');
    // Nor by a recipe that makes it.
    eq(await s.sneak('registerRecipe', '{"makes":"cash","count":900,"seconds":0.1,"needs":{"water":1}}'), [true, ''], 'a recipe');
    await ann.act('craft', 4);
    await sleep(400);
    eq([await cash(s, ann), await has(s, ann, 'water')], [355, 4], 'made cash');
    eq(await s.sneakOn('IsAllowed', 'money', 'shop'), ['nil', 'not_allowed'], 'sneak asks about others');
    yes(s.lines.some((l) => /onyx allow sneak money/.test(l)), 'the owner is told');
    eq(await s.sneak('addItem', ann.id, 'scrap', 1), [true, ''], 'things as always');
    await s.run(`giveitem ${ann.id} cash 45`, /Gave 45x Cash/);
    eq(await cash(s, ann), 400, 'staff');
    clean(s);
  } finally { await s.remove(); }
});

await test("Onyx's functions: allowed, checked, one step, logged", async () => {
  const s = await serve();
  try {
    const ann = await enter(s, 'Ann');
    await s.pick(ann, await s.make(ann, 'Ann'));
    const id = ann.id;
    for (const [fn, ...args] of [['AddItem', id, 'scrap', 1], ['RemoveItem', id, 'water', 1], ['BuyItem', id, 'water', 1, 'cash', 1], ['SellItem', id, 'water', 1, 'cash', 1]]) {
      eq(await s.sneakOn(fn, ...args), ['nil', 'not_allowed'], fn);
    }
    yes(s.lines.some((l) => /onyx allow sneak items/.test(l)), 'the owner is told');
    // Items alone aren't enough to trade.
    await s.run('onyx allow sneak items', /sneak may now change items/);
    eq(await s.sneakOn('AddItem', id, 'scrap', 1), [true, ''], 'may now');
    eq(await s.sneakOn('SellItem', id, 'scrap', 1, 'cash', 1000), ['nil', 'not_allowed'], 'trades without money');
    eq(await s.on('AddItem', id, 'cash', 5), ['nil', 'use_money'], 'cash as an item');
    for (const [n, why] of [[0, 'bad_count'], [-1, 'bad_count'], [1.5, 'bad_count'], [1e13, 'bad_count']]) eq(await s.on('AddItem', id, 'water', n), ['nil', why], 'count ' + n);
    eq(await s.on('AddItem', id, 'unicorn', 1), ['nil', 'no_such_item'], 'no such');
    eq(await s.on('RemoveItem', id, 'water', 3), ['nil', 'missing'], 'more than there is');
    eq(await s.on('BuyItem', id, 'water', 2, 'cash', 30, 'Drinks'), [470, ''], 'bought');
    eq(await s.on('BuyItem', id, 'water', 2, 'cash', 471), ['nil', 'not_enough'], 'too dear');
    eq(await s.on('BuyItem', id, 'scrap', 40, 'cash', 1), ['nil', 'no_room'], 'too heavy');
    eq(await s.on('BuyItem', id, 'water', 1, 'gold', 1), ['nil', 'no_such_account'], 'account');
    for (const price of [0, -5, 1.5, 'free', 'nil']) eq(await s.on('BuyItem', id, 'water', 1, 'cash', price), ['nil', 'bad_amount'], 'price ' + price);
    eq(await s.on('SellItem', id, 'water', 3, 'bank', 60, 'Back'), [2560, ''], 'sold');
    eq(await s.on('SellItem', id, 'water', 3, 'bank', 60), ['nil', 'missing'], 'sold twice');
    eq([await has(s, ann, 'water'), await cash(s, ann)], [1, 470], 'after all');
    eq([(await s.on('HasItem', id, 'water', 2))[0], (await s.on('CanCarry', id, 'water', 2))[0], (await s.on('CanCarry', id, 'scrap', 99))[0]], [false, true, false], 'has and can');
    eq((await s.on('GetItem', 'water'))[0].label, 'Water', 'an item');
    eq(await s.on('GetItem', 'unicorn'), ['nil', 'no_such_item'], 'no item');
    eq((await s.on('GetItemList'))[0].scrap, 'Scrap', 'all');
    await s.run('onyx logs 30', /\[items\] Ann \(.*\): \+2 Water: Drinks/);
    await s.run(`giveitem ${id} lockpick 2`, /Gave/);
    await sleep(500);
    await s.run('onyx logs 5', /\+2 Lockpick: staff, the console/);
    // Without the inventory Onyx goes on.
    await s.run('stop phantominventory', /phantominventory stopped/);
    eq(await s.on('AddItem', id, 'water', 1), ['nil', 'no_inventory'], 'no inventory');
    eq(await s.on('BuyItem', id, 'water', 1, 'cash', 5), ['nil', 'no_inventory'], 'nothing to buy');
    eq(await cash(s, ann), 470, 'nothing paid');
    clean(s);
  } finally { await s.remove(); }
});

await test('trades while either script restarts: money and things still add up', async () => {
  const s = await serve({ config: 'Config.start = { { "water", 10 } }' });
  try {
    const ann = await enter(s, 'Ann');
    await s.pick(ann, await s.make(ann, 'Ann'));
    const worth = async () => Number((await s.run(`worth ${ann.id}`, /WORTH (\d+)/))[1]);
    eq(await worth(), 550, 'at the start');
    await s.run(`race ${ann.id}`);
    const seen = new Set();
    for (const step of ['restart phantominventory', 'restart onyx', 'restart phantominventory', 'restart onyx']) {
      await sleep(600);
      const from = s.lines.length;
      await s.run(step);
      await s.line(step.endsWith('onyx') ? /Onyx [\d.]+ is ready/ : /Phantom Inventory v[\d.]+ ready/, 8000, from);
      await sleep(300);
      eq(await worth(), 550, 'after ' + step);
      seen.add(await cash(s, ann));
    }
    yes(seen.size > 1, 'nothing was traded');
    clean(s);
  } finally { await s.remove(); }
});

finish();
