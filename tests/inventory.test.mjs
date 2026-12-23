// Phantom Inventory against a real FasterMP server, with players who send what
// their games would (and what a cheater's would). Uses XEL's test harness only
// to start the server and the test players; Phantom Inventory doesn't need XEL:
//   XEL=<path to the xel repo> SERVER_PROGRAM=... SERVER_RESOURCES=... TESTCLIENT=... node tests/inventory.test.mjs
// The server and the test player must be the same FasterMP build.
import { E, arr, count, finish, items, player, server, sleep, test, until } from './shared.mjs';

const eq = (a, b, what) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${what}: ${JSON.stringify(a)} instead of ${JSON.stringify(b)}`); };
const yes = (v, what) => { if (!v) throw new Error(what); };
const clean = (s) => { const e = s.errors().filter((l) => /phantominventory|invhelper/.test(l)); if (e.length) throw new Error(e.join('\n')); };

await test('a new player gets the starting things, moves, stacks, splits and swaps them', async () => {
  const s = await server();
  try {
    const ann = await player(s, 'Ann');
    let st = await ann.look();
    yes(st.open && st.other.kind === 'ground', 'opens on the ground');
    eq([count(st.me, 'water'), count(st.me, 'cash'), count(st.me, 'phone')], [2, 250, 1], 'start');
    if (JSON.stringify(ann.events).match(/"p:|"b:/)) throw new Error('a box id or key reached the game');
    const at = (n) => arr(st.me.items).find((i) => i.n === n).s;
    st = (await ann.act('move', 'me', at('phone'), 'me', 'phone')).state;
    eq(items(st.me).phone.n, 'phone', 'phone worn');
    let r = await ann.act('move', 'me', at('water'), 'me', 'mask');
    eq(r.kind, 'error', 'water as a mask');
    const w = at('water');
    st = (await ann.act('split', 'me', w, 1)).state;
    eq(arr(st.me.items).filter((i) => i.n === 'water').map((i) => i.c), [1, 1], 'split');
    const [a, b] = arr(st.me.items).filter((i) => i.n === 'water').map((i) => i.s);
    st = (await ann.act('move', 'me', a, 'me', b)).state;
    eq(count(st.me, 'water'), 2, 'stacked again');
    const burger = at('burger');
    st = (await ann.act('move', 'me', b, 'me', burger)).state;
    eq(items(st.me)[burger].n, 'water', 'swapped');
    eq(items(st.me)[b].n, 'burger', 'swapped back');
    clean(s);
  } finally { await s.remove(); }
});

await test('bags: wear one, fill it, no bag in a bag, weight limits, and another script\'s bag', async () => {
  const s = await server();
  try {
    const ann = await player(s, 'Ann');
    await s.run(`giveitem ${ann.id} duffel`, /Gave/);
    await s.run(`giveitem ${ann.id} sling`, /Gave/);
    let st = await ann.look();
    yes(!st.bag, 'no bag worn yet');
    const slot = (n) => arr(st.me.items).find((i) => i.n === n).s;
    st = (await ann.act('use', 'me', slot('duffel'))).state;
    eq([st.bag.label, st.bag.slots, st.bag.most], ['Duffel bag', 15, 20000], 'worn');
    st = (await ann.act('move', 'me', slot('water'), 'bag', '7')).state;
    eq(items(st.bag)['7'].n, 'water', 'in the bag');
    let r = await ann.act('move', 'me', slot('sling'), 'bag', '1');
    yes(/bag/.test(r.text) && !items(r.state.bag)['1'], 'bag in bag');
    r = await ann.act('move', 'me', 'backpack', 'bag', '2');
    eq(r.kind, 'error', 'bag into itself');
    // Too heavy: 20 kg fit, not 21.
    eq((await s.call('addItem', ann.id, 'scrap', 20))[0], true, 'scrap');
    st = await ann.look();
    r = await ann.act('move', 'me', slot('scrap'), 'bag', '3', 20);
    yes(/heavy/.test(r.text), 'too heavy for the bag: ' + r.text);
    r = await ann.act('move', 'me', slot('scrap'), 'bag', '3', 19);
    st = r.state;
    eq(items(st.bag)['3'].c, 19, '19 fit');
    // Taking the bag off: what is in it now weighs on the pockets.
    r = await ann.act('move', 'me', 'backpack', 'me', '15');
    st = r.state;
    yes(!st.bag && st.me.weight > 20000, 'bag in the pockets weighs ' + st.me.weight);
    st = (await ann.act('use', 'me', '15')).state;
    eq(count(st.bag, 'scrap'), 19, 'still in it');
    // The other script's bag.
    eq((await s.call('addItem', ann.id, 'hiker', 1))[0], true, 'hiker');
    st = await ann.look();
    st = (await ann.act('move', 'me', slot('hiker'), 'me', 'backpack')).state;
    eq([st.bag.label, st.bag.slots, arr(st.bag.items).length], ['Hiking pack', 25, 0], 'changed bags');
    eq((await s.call('getBag', ann.id))[0].name, 'hiker', 'getBag');
    clean(s);
  } finally { await s.remove(); }
});

await test('other scripts: add, take, exchange, can carry, use, stash', async () => {
  const s = await server();
  try {
    const ann = await player(s, 'Ann');
    eq(await s.call('countItem', ann.id, 'cash'), [250, ''], 'count');
    eq(await s.call('removeItem', ann.id, 'cash', 251), ['nil', 'missing'], 'more than they have');
    eq((await s.call('countItem', ann.id, 'cash'))[0], 250, 'nothing taken');
    eq((await s.call('canCarry', ann.id, 'scrap', 28))[0], true, 'can carry 28');
    eq((await s.call('canCarry', ann.id, 'scrap', 29))[0], false, 'can\'t carry 29');
    eq((await s.call('addItem', ann.id, 'scrap', 29))[1], 'no_room', 'add 29');
    eq((await s.call('countItem', ann.id, 'scrap'))[0], 0, 'none added');
    eq((await s.call('addItem', ann.id, 'nothing', 1))[1], 'unknown_item', 'unknown');
    eq((await s.call('addItem', ann.id, 'scrap', -5))[1], 'bad_item', 'negative');
    eq((await s.call('addItem', 999, 'scrap', 1))[1], 'no_player', 'nobody');
    await s.call('addItem', ann.id, 'ticket', 3);
    let st = await ann.look();
    const slot = (n) => arr(st.me.items).find((i) => i.n === n).s;
    const used = s.line(/ticket used by \d+ of 3/, 8000, s.lines.length);
    ann.emit(E + 'act', 'use', 'me', slot('ticket'));
    await used;
    await until('one ticket gone', async () => (await s.call('countItem', ann.id, 'ticket'))[0] === 2);
    eq((await s.call('openStash', ann.id, 'vault'))[0], true, 'openStash');
    await sleep(200);
    st = (await ann.act('move', 'me', slot('water'), 'other', '1')).state;
    eq([st.other.label, count(st.other, 'water')], ['Vault', 2], 'in the vault');
    ann.move([140, 200, 30]);
    await ann.next(E + 'close', () => true, 5000, 0);
    clean(s);
  } finally { await s.remove(); }
});

await test('a shop: paid and given in one step, or nothing; items with their own label', async () => {
  const s = await server();
  try {
    const ann = await player(s, 'Ann');
    await s.call('injure', ann.id, 'head', 50);
    const out = JSON.parse((await s.run(`shop ${ann.id}`, /SHOP (.*)/))[1]);
    eq(out, [[true, ''], ['nil', 'no_room'], ['nil', 'missing'], ['nil', 'missing'], [true, ''], [true, ''], [true, ''], [true, ''], [false, ''], [true, '']], 'answers');
    let st = await ann.look();
    eq([count(st.me, 'cash'), count(st.me, 'water'), count(st.me, 'scrap'), st.body.head], [225, 4, 0, 100], 'what she has');
    const picks = arr(st.me.items).filter((i) => i.n === 'lockpick');
    eq(picks.length, 2, 'a bent one and a good one don\'t stack');
    const bent = picks.find((i) => i.l === 'Bent pick');
    eq(bent.d, 20, 'its condition');
    const good = picks.find((i) => i !== bent);
    st = (await ann.act('move', 'me', good.s, 'me', bent.s)).state;
    eq(arr(st.me.items).filter((i) => i.n === 'lockpick').length, 2, 'not by hand either');
    ann.emit(E + 'act', 'craft', 4);
    await until('tickets', async () => (await s.call('countItem', ann.id, 'ticket'))[0] === 5);
    clean(s);
  } finally { await s.remove(); }
});

await test('the ground: drop, others see it live, take it, and only from close by', async () => {
  const s = await server();
  try {
    const ann = await player(s, 'Ann');
    const bob = await player(s, 'Bob', [101, 200, 30]);
    const cat = await player(s, 'Cat', [160, 200, 30]);
    let st = await ann.look();
    await bob.look();
    await cat.look();
    const slot = (n) => arr(st.me.items).find((i) => i.n === n).s;
    st = (await ann.act('drop', 'me', slot('cash'), 100)).state;
    eq([count(st.me, 'cash'), count(st.other, 'cash')], [150, 100], 'dropped');
    const seen = await bob.next(E + 'state', (a) => count(a[0].other, 'cash') === 100, 4000, 0);
    const spot = arr(seen.args[0].other.items)[0].s;
    let r = await cat.act('move', 'other', '1', 'me', '9');
    eq(r.kind, 'error', 'from across the street');
    // Both grab it at once: one gets it.
    const from = ann.events.length;
    ann.emit(E + 'act', 'move', 'other', spot, 'me', '12');
    bob.emit(E + 'act', 'move', 'other', spot, 'me', '12');
    await sleep(400);
    const total = (await s.call('countItem', ann.id, 'cash'))[0] + (await s.call('countItem', bob.id, 'cash'))[0];
    eq(total, 500, 'cash of both');
    await ann.next(E + 'piles', (a) => arr(a[0]).length === 0, 4000, from);
    clean(s);
  } finally { await s.remove(); }
});

await test('giving: close enough, room for it, and not to yourself', async () => {
  const s = await server();
  try {
    const ann = await player(s, 'Ann');
    const bob = await player(s, 'Bob', [101, 200, 30]);
    let st = await ann.look();
    const slot = (n) => arr(st.me.items).find((i) => i.n === n).s;
    let r = await ann.act('people');
    eq(r.got.find((e) => e.name === E + 'people').args[0].map((p) => p.name), ['Bob'], 'who is near');
    r = await ann.act('give', 'me', slot('cash'), 50, bob.id);
    eq([(await s.call('countItem', ann.id, 'cash'))[0], (await s.call('countItem', bob.id, 'cash'))[0]], [200, 300], 'given');
    r = await ann.act('give', 'me', slot('cash'), 50, ann.id);
    eq(r.kind, 'error', 'to yourself');
    for (const bad of [-50, 0, 1.5, 9999, 'x', { a: 1 }]) {
      r = await ann.act('give', 'me', slot('cash'), bad, bob.id);
      eq(r.kind, 'error', 'giving ' + JSON.stringify(bad));
    }
    await s.call('addItem', bob.id, 'scrap', 28);
    await s.call('addItem', ann.id, 'scrap', 5);
    st = await ann.look();
    r = await ann.act('give', 'me', slot('scrap'), 5, bob.id);
    yes(/carry/.test(r.text), 'too much for Bob: ' + r.text);
    bob.move([130, 200, 30]);
    await sleep(300);
    r = await ann.act('give', 'me', slot('cash'), 50, bob.id);
    eq(r.kind, 'error', 'too far');
    eq((await s.call('countItem', bob.id, 'cash'))[0], 300, 'Bob\'s cash');
    clean(s);
  } finally { await s.remove(); }
});

await test('cars: trunk, locked, plate keeps it, a car that goes leaves its things', async () => {
  const s = await server();
  try {
    const ann = await player(s, 'Ann');
    const made = await s.run(`car ${ann.id}`, /CAR (\S+)/);
    const car = Number(made[1]);
    yes(car > 0, 'no car: ' + made[1]);
    const seen = await until('the car', () => ann.objects.get(car));
    const pos = Array.isArray(seen.pos) ? seen.pos : [seen.pos.x, seen.pos.y, seen.pos.z];
    ann.move([pos[0] + 1, pos[1] + 1, pos[2]]);
    await sleep(400);
    let st = await ann.look();
    if (st.other.kind !== 'trunk') st = (await ann.act('look', 'trunk')).state;
    eq([st.other.kind, st.other.slots], ['trunk', 30], 'trunk');
    const slot = (n) => arr(st.me.items).find((i) => i.n === n).s;
    st = (await ann.act('quick', 'me', slot('water'))).state;
    eq(count(st.other, 'water'), 2, 'in the trunk');
    await s.run(`lockcar ${car} on`, /lock set/);
    let r = await ann.act('quick', 'other', arr(st.other.items)[0].s);
    yes(/locked/.test(r.text), 'locked: ' + r.text);
    await s.run(`lockcar ${car} off`, /lock set/);
    // It gets a plate: the things stay in it.
    await s.run(`plate ${car} BLK123`, /plated/);
    st = await ann.look();
    if (st.other.kind !== 'trunk') st = (await ann.act('look', 'trunk')).state;
    eq(count(st.other, 'water'), 2, 'after the plate');
    // Another car, no plate: when it goes its things lie there.
    const c2 = Number((await s.run(`car ${ann.id}`, /CAR (\S+)/))[1]);
    const o2 = await until('car 2', () => ann.objects.get(c2));
    const p2 = Array.isArray(o2.pos) ? o2.pos : [o2.pos.x, o2.pos.y, o2.pos.z];
    ann.move(p2);
    await sleep(400);
    await ann.look();
    st = (await ann.act('look', 'trunk')).state;
    st = (await ann.act('quick', 'me', slot('burger'))).state;
    eq(count(st.other, 'burger'), 1, 'in car 2');
    await s.run(`uncar ${c2}`, /gone true/);
    await ann.next(E + 'piles', (a) => arr(a[0]).length === 1, 5000, 0);
    st = await ann.look();
    if (st.other.kind !== 'ground') st = (await ann.act('look', 'ground')).state;
    eq(count(st.other, 'burger'), 1, 'on the ground');
    clean(s);
  } finally { await s.remove(); }
});

await test('using: eating takes one, a bandage ends a bleed, weapons are drawn and taken back', async () => {
  const s = await server('Config.items.burger.use.seconds = 0.3\nConfig.items.bandage.use.seconds = 0.3');
  try {
    const ann = await player(s, 'Ann');
    let st = await ann.look();
    const slot = (n) => arr(st.me.items).find((i) => i.n === n).s;
    let from = ann.events.length;
    ann.emit(E + 'act', 'use', 'me', slot('burger'));
    ann.emit(E + 'act', 'use', 'me', slot('burger'));
    const e = await ann.next(E + 'effect', () => true, 4000, from);
    eq(e.args[0].heal, 10, 'heals');
    eq((await s.call('countItem', ann.id, 'burger'))[0], 0, 'eaten once');
    eq((await s.call('injure', ann.id, 'left_arm', 60, '{"x":1}'))[0], true, 'injure');
    await s.call('addItem', ann.id, 'bandage', 1);
    st = await ann.look();
    eq(st.body.left_arm, 40, 'hurt');
    ann.emit(E + 'act', 'use', 'me', slot('bandage'));
    await until('better', async () => (await s.call('getBody', ann.id))[0].left_arm === 65);
    await s.call('addItem', ann.id, 'pistol', 1);
    st = await ann.look();
    await ann.act('move', 'me', slot('pistol'), 'me', 'h1');
    from = ann.events.length;
    ann.emit(E + 'act', 'hot', 1);
    eq((await ann.next('weapons:apply', () => true, 4000, from)).args[0], '362c337e', 'drawn');
    from = ann.events.length;
    await s.call('removeItem', ann.id, 'pistol', 1);
    eq((await ann.next('weapons:remove', () => true, 6000, from)).args[0], '362c337e', 'taken back');
    clean(s);
  } finally { await s.remove(); }
});

await test('crafting: needs, waits, makes', async () => {
  const s = await server('Config.recipes[2].seconds = 0.4');
  try {
    const ann = await player(s, 'Ann');
    await ann.look();
    let r = await ann.act('craft', 2);
    eq(r.kind, 'error', 'without scrap');
    await s.call('addItem', ann.id, 'scrap', 2);
    ann.emit(E + 'act', 'craft', 2);
    ann.emit(E + 'act', 'craft', 2);
    await until('lockpicks', async () => (await s.call('countItem', ann.id, 'lockpick'))[0] === 2);
    await sleep(600);
    eq([(await s.call('countItem', ann.id, 'lockpick'))[0], (await s.call('countItem', ann.id, 'scrap'))[0]], [2, 0], 'once');
    clean(s);
  } finally { await s.remove(); }
});

await test('nonsense from a game changes nothing', async () => {
  const s = await server();
  try {
    const eve = await player(s, 'Eve');
    await s.run(`giveitem ${eve.id} duffel`, /Gave/);
    await eve.look();
    const was = JSON.stringify((await s.call('getItems', eve.id))[0].sort((a, b) => a.slot.localeCompare(b.slot)));
    const odd = [null, false, true, 0, -1, 1e99, 1.5, '', '01', '1e1', '0x1', ' 1', 'h9', 'h0', '16', '999', 'backpack', 'me', {}, [], { a: 1 }, 'x'.repeat(5000)];
    const names = ['move', 'quick', 'split', 'drop', 'give', 'use', 'hot', 'craft', 'look', 'sort', 'people', 'nope', '__index', 'constructor'];
    let n = 0;
    for (const a of names) for (const x of odd) {
      if (a === 'sort' || a === 'people') continue;
      eve.emit(E + 'act', a, x, x, x, x, x);
      eve.emit(E + 'act', a, 'other', x, 'me', '1', x);
      if (a === 'move') { eve.emit(E + 'act', a, 'me', '1', 'me', x, -1); eve.emit(E + 'act', a, 'me', '1', 'bag', x); }
      if (a === 'move' && !['16', '999', 'h9', 'h0', '01', '1e1', '0x1', ' 1'].includes(x)) continue;
      if (a === 'move') { eve.emit(E + 'act', a, 'me', '1', 'me', x); }
      if (++n % 8 === 0) await sleep(700);
    }
    await sleep(1200);
    const is = JSON.stringify((await s.call('getItems', eve.id))[0].sort((a, b) => a.slot.localeCompare(b.slot)));
    eq(is, was, 'Eve\'s things');
    clean(s);
  } finally { await s.remove(); }
});

await test('nothing appears or vanishes in 900 random moves by three players, a restart and a kill', async () => {
  const s = await server();
  try {
    const names = ['Ann', 'Bob', 'Cat'];
    let all = [];
    for (const n of names) all.push(await player(s, n, [100 + all.length, 200, 30]));
    for (const p of all) {
      await s.run(`giveitem ${p.id} duffel`, /Gave/);
      await s.run(`giveitem ${p.id} scrap 9`, /Gave/);
      const st = await p.look();
      await p.act('use', 'me', arr(st.me.items).find((i) => i.n === 'duffel').s);
      await p.act('look', 'ground');
    }
    const slots = [...Array(15)].map((_, i) => String(i + 1)).concat(['h1', 'h2', 'h3', 'phone', 'backpack']);
    const pick = (l) => l[Math.floor(Math.random() * l.length)];
    const sides = ['me', 'bag', 'other'];
    // Mostly a slot with something in it, as far as their game knows.
    const from = (p, side) => {
      const st = p.events.filter((e) => e.name === E + 'state').at(-1)?.args[0];
      const l = arr(st?.[side]?.items);
      return l.length && Math.random() < 0.8 ? pick(l).s : pick(slots);
    };
    for (let i = 0; i < 300; i++) {
      for (const p of all) {
        const a = Math.random();
        const n = Math.random() < 0.5 ? false : 1 + Math.floor(Math.random() * 5);
        const side = pick(sides), mine = pick(['me', 'bag']);
        if (a < 0.6) p.emit(E + 'act', 'move', side, from(p, side), pick(sides), pick(slots), n);
        else if (a < 0.7) p.emit(E + 'act', 'quick', side, from(p, side));
        else if (a < 0.75) p.emit(E + 'act', 'drop', mine, from(p, mine), n);
        else if (a < 0.95) p.emit(E + 'act', 'give', mine, from(p, mine), n, pick(all).id);
        else p.emit(E + 'act', pick(['sort', 'split']), side, from(p, side), n || 1);
      }
      await sleep(45);
    }
    await sleep(2500);
    // It has to have been a real shuffle, not 900 refusals.
    const told = all.flatMap((p) => p.events.filter((e) => e.name === E + 'state')).length;
    const gave = all.flatMap((p) => p.events.filter((e) => e.name === E + 'toast' && /gave you/.test(e.args[1]))).length;
    yes(told > 600 && gave > 5, `only ${told} states and ${gave} gifts`);
    // Counted on the disk, every box there is.
    const { DatabaseSync } = await import('node:sqlite');
    const disk = () => {
      const db = new DatabaseSync(s.dir + '/data/db/phantominventory.db', { readOnly: true });
      const sum = {};
      for (const row of db.prepare('SELECT id, body FROM boxes').all()) {
        for (const it of Object.values(JSON.parse(row.body).items ?? {})) sum[it.n] = (sum[it.n] || 0) + it.c;
      }
      db.close();
      return JSON.stringify(Object.entries(sum).sort());
    };
    const want = JSON.stringify(Object.entries({ water: 6, burger: 3, cash: 750, phone: 3, id: 3, duffel: 3, scrap: 27 }).sort());
    eq(disk(), want, 'after the moves');
    // A change and a restart straight after it.
    eq((await s.call('addItem', all[0].id, 'cash', 11))[0], true, 'cash');
    const line = s.lines.length;
    await s.run('restart phantominventory', /./);
    await s.line(/Phantom Inventory v[\d.]+ ready/, 15000, line);
    await sleep(500);
    eq(disk(), want.replace('"cash",750', '"cash",761'), 'after the restart');
    const inMemory = await s.call('countItem', all[0].id, 'cash');
    yes(inMemory[0] >= 11, 'cash after the restart ' + inMemory);
    clean(s);
    await s.crash();
    await s.start();
    await s.line(/Phantom Inventory v[\d.]+ ready/);
    await sleep(800);
    eq(disk(), want.replace('"cash",750', '"cash",761'), 'after the kill');
  } finally { await s.remove(); }
});

await test('stashes made in the game, for staff only, survive a restart; death drops', async () => {
  const s = await server('Config.on_death = "all"');
  try {
    const ann = await player(s, 'Ann');
    const bob = await player(s, 'Bob', [150, 200, 30]);
    let from = bob.events.length;
    bob.say('/stash add mine');
    bob.say(`/giveitem ${bob.id} rifle`);
    await sleep(500);
    eq((await s.call('countItem', bob.id, 'rifle'))[0], 0, 'Bob gave himself a rifle');
    yes(!bob.events.slice(from).some((e) => e.name === E + 'stashes'), 'Bob made a stash');
    await s.run(`admin add #${ann.id}`, /admin/i);
    await sleep(300);
    from = ann.events.length;
    ann.say('/stash add lockup 20 40');
    await ann.next(E + 'stashes', (a) => arr(a[0]).some((x) => x.id === 'lockup'), 5000, from);
    let st = await ann.look();
    eq([st.other.kind, st.other.label, st.other.slots, st.other.most], ['stash', 'lockup', 20, 40000], 'opens on it');
    const slot = (n) => arr(st.me.items).find((i) => i.n === n).s;
    st = (await ann.act('quick', 'me', slot('cash'))).state;
    eq(count(st.other, 'cash'), 250, 'in the lockup');
    from = s.lines.length;
    await s.run('restart phantominventory', /./);
    await s.line(/Phantom Inventory v[\d.]+ ready/, 15000, from);
    await sleep(400);
    st = await ann.look();
    eq([st.other.label, count(st.other, 'cash')], ['lockup', 250], 'after the restart');
    bob.order({ do: 'died' });
    await ann.next(E + 'piles', (a) => arr(a[0]).length === 1, 5000, 0);
    eq((await s.call('getItems', bob.id))[0].length ?? 0, 0, 'Bob lost his things');
    from = bob.events.length;
    bob.emit(E + 'open');
    yes(/down/.test((await bob.next(E + 'toast', () => true, 4000, from)).args[1]), 'opened while dead');
    clean(s);
  } finally { await s.remove(); }
});

finish();
