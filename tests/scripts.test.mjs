// Phantom Inventory with the scripts that use it, and with XEL. Besides what
// inventory.test.mjs needs:
//   DOORLOCK=<folder phantomdoorlock> POSTAL=<folder phantompostal>
import { E, count, finish, player, server, sleep, test, until } from './shared.mjs';

const { DOORLOCK, POSTAL } = process.env;
if (!DOORLOCK || !POSTAL) { console.error('Set DOORLOCK and POSTAL to those resources\' folders.'); process.exit(2); }
const D = 'phantomdoorlock:', P = 'phantompostal:';
const AT = [100, 200, 30];
const eq = (a, b, what) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${what}: ${JSON.stringify(a)} instead of ${JSON.stringify(b)}`); };
const yes = (v, what) => { if (!v) throw new Error(what); };
const clean = (s) => { const e = s.errors().filter((l) => /phantom|invhelper/.test(l)); if (e.length) throw new Error(e.join('\n')); };
const last = (p, name) => [...p.events].reverse().find((e) => e.name === name)?.args;

const door = (extra) => ({ name: 'Back door', group: 'club', parts: [{ hash: '6812ab5a722ab8ad', x: AT[0] + 1, y: AT[1], z: AT[2] }],
  start_locked: true, reach: 2, auto_lock: 0, access: {}, ...extra });
async function save(a, d) {
  const from = a.events.length;
  a.emit(D + 'editor', 'save', d);
  const e = await a.next(D + 'editor', (x) => x[1] === 'ok' || x[1] === 'error', 8000, from);
  if (e.args[1] !== 'ok') throw new Error('save: ' + e.args[2]);
  return e.args[0];
}
const result = async (p, from) => (await p.next(D + 'result', () => true, 8000, from)).args;
const use = async (p, id) => { const from = p.events.length; p.emit(D + 'use', id); return (await result(p, from))[0]; };

// The same evening, whoever keeps the things.
async function evening(s, ann, bob, give) {
  ann.emit(D + 'hello'); bob.emit(D + 'hello');
  const locked = await save(ann, door({ access: { items: [{ name: 'keycard' }] }, pick: true, pick_level: 'easy' }));
  yes(locked.catalogue.items.some((i) => i.name === 'keycard') && locked.catalogue.items.some((i) => i.name === 'lockpick'), 'the editor lists the items: ' + JSON.stringify(locked.catalogue.items).slice(0, 200));
  const id = locked.doors[0].id;
  yes(await use(bob, id) === 'error', 'in without a card');
  await give(bob, 'keycard', 1);
  await until('bob to have access', () => (last(bob, D + 'access')?.[0] || []).includes?.(id));
  eq(await use(bob, id), 'unlocked', 'with a card');
  eq(await use(bob, id), 'locked', 'and back');
  eq((await s.call('removeItem', bob.id, 'keycard', 1))[0], true, 'card taken');
  await until('bob to lose access', () => !(last(bob, D + 'access')?.[0] || []).includes?.(id));
  yes(await use(bob, id) === 'error', 'in without a card again');
  // Picking wants the item, and one that breaks is gone.
  let from = bob.events.length;
  bob.emit(D + 'pick_start', id);
  let r = await result(bob, from);
  yes(r[0] === 'denied' && /Lockpick/i.test(r[1]), 'picked with nothing: ' + r);
  await give(bob, 'lockpick', 2);
  from = bob.events.length;
  bob.emit(D + 'pick_start', id);
  const go = (await bob.next(D + 'pick_go', () => true, 8000, from)).args;
  await sleep(go[2].pins * 600);
  bob.emit(D + 'pick_done', go[1], false);
  r = await result(bob, from);
  eq((await s.call('countItem', bob.id, 'lockpick'))[0], 1, 'one broke: ' + r);
  return id;
}

const doorlock = { [DOORLOCK]: 'Config.lockpick.break_chance = 1' };

await test('doors and postals with Phantom Inventory alone', async () => {
  const s = await server('', { add: { ...doorlock, [POSTAL]: 'Config.gps.needed = true' } });
  try {
    const ann = await player(s, 'Ann'), bob = await player(s, 'Bob');
    await s.run(`admin add #${ann.id}`, /admin/i);
    await sleep(300);
    const give = (p, n, c) => s.run(`giveitem ${p.id} ${n} ${c}`, /Gave/);
    const id = await evening(s, ann, bob, give);

    // From the inventory: the card, then the pick, each at the door.
    await give(bob, 'keycard', 1);
    let st = await bob.look();
    const slot = (n) => st.me.items.find((i) => i.n === n).s;
    let from = bob.events.length;
    bob.emit(E + 'act', 'use', 'me', slot('keycard'));
    eq((await result(bob, from))[0], 'unlocked', 'card used from the inventory');
    eq(await use(bob, id), 'locked', 'locked again');
    await sleep(20500); // the cooldown of the last try
    from = bob.events.length;
    bob.emit(E + 'act', 'use', 'me', slot('lockpick'));
    await bob.next(D + 'pick_go', () => true, 8000, from);
    await bob.next(E + 'close', () => true, 8000, from);
    eq(await s.call('countItem', bob.id, 'lockpick'), [1, ''], 'using it takes none');

    // The GPS.
    eq(last(bob, P + 'gps'), [false], 'no gps yet');
    from = bob.events.length;
    bob.say('/nearestpostal');
    await bob.told(/GPS/, from);
    await give(bob, 'gps', 1);
    await until('told of the gps', () => last(bob, P + 'gps')?.[0] === true);
    st = await bob.look();
    st = (await bob.act('move', 'me', slot('gps'), 'me', 'gadget')).state;
    eq(st.me.items.find((i) => i.n === 'gps').s, 'gadget', 'worn');
    await s.run('stop phantominventory', /phantominventory stopped/);
    await sleep(5500);
    eq(await use(bob, id), 'error', 'no inventory, no card');
    clean(s);
  } finally { await s.remove(); }
});

// Each script by itself, then all three with everything switched off.
await test('each works alone, and side by side with a no for each other', async () => {
  const solo = [
    [{}, /Phantom Inventory v/],
    [{ [DOORLOCK]: '' }, /doors loaded/],
    [{ [POSTAL]: 'Config.gps.needed = true' }, /Phantom Postal v/],
  ];
  for (const [add, ready] of solo) {
    const s = await server('', { add });
    try {
      await s.line(ready);
      if (Object.keys(add).length) await s.run('stop phantominventory', /phantominventory stopped/);
      const ann = await s.join('Ann', AT);
      await s.run(`admin add #${ann.id}`, /admin/i);
      await sleep(400);
      if (add[DOORLOCK] !== undefined) {
        ann.emit(D + 'hello');
        const id = (await save(ann, door({ pick: true, pick_level: 'easy' }))).doors[0].id;
        const from = ann.events.length;
        ann.emit(D + 'pick_start', id);
        await ann.next(D + 'pick_go', () => true, 8000, from); // no items around: none needed
      }
      if (add[POSTAL] !== undefined) {
        ann.emit(P + 'hello');
        const from = ann.events.length;
        ann.say('/nearestpostal');
        await sleep(500);
        yes(!ann.notices(from).some((t) => /GPS/.test(t)), 'a GPS wanted with no inventory');
      }
      clean(s);
    } finally { await s.remove(); }
  }
  // A no on either side is enough.
  for (const side of ['theirs', 'ours']) {
    const no = 'Config.phantom_scripts = { inventory = false, doorlock = false, postal = false }';
    const s = await server(side === 'ours' ? no : '', { add: { [DOORLOCK]: side === 'theirs' ? no : '', [POSTAL]: 'Config.gps.needed = true\n' + (side === 'theirs' ? no : '') } });
    try {
      await sleep(500);
      for (const n of ['gps', 'keycard']) eq((await s.call('getItem', n))[0], 'nil', side + ' ' + n);
      eq((await s.call('getItem', 'ticket'))[0].name, 'ticket', 'other scripts still work');
      const ann = await player(s, 'Ann');
      await s.run(`admin add #${ann.id}`, /admin/i);
      await sleep(300);
      ann.emit(D + 'hello');
      const id = (await save(ann, door({ pick: true, pick_level: 'easy' }))).doors[0].id;
      const from = ann.events.length;
      ann.emit(D + 'pick_start', id);
      await ann.next(D + 'pick_go', () => true, 8000, from);
      ann.say('/nearestpostal');
      await sleep(500);
      yes(!ann.notices(from).some((t) => /GPS/.test(t)), side + ': a GPS wanted');
      clean(s);
    } finally { await s.remove(); }
  }
});

await test('the inventory starts after the scripts: they join it', async () => {
  const s = await server('', { add: { ...doorlock, [POSTAL]: '' } });
  try {
    await s.run('stop phantominventory', /phantominventory stopped/);
    await s.run('start phantominventory', /Phantom Inventory v[\d.]+ ready/);
    await sleep(500);
    for (const n of ['gps', 'keycard', 'lockpick', 'hiker']) yes((await s.call('getItem', n))[0].name === n, n);
    clean(s);
  } finally { await s.remove(); }
});

await test('with XEL there is one inventory, XEL\'s: every call and both scripts work on it', async () => {
  const s = await server('', { core: true, add: { ...doorlock, [POSTAL]: 'Config.gps.needed = true' } });
  try {
    const person = async (name) => {
      const p = await s.join(name, AT);
      await sleep(500);
      await p.hello();
      await p.create(name, 'Test');
      p.emit(E + 'hello');
      return p;
    };
    const ann = await person('Ann'), bob = await person('Bob');
    yes((await ann.next(E + 'config', (a) => a[0].xel === true, 8000, 0)).args[0].xel_key === 'i', 'told the game');
    await s.run(`setgroup ${ann.id} admin`, /admin/);
    await until('ann to be admin', () => ann.data.group === 'admin');
    eq(await s.call('mode'), ['xel', ''], 'mode');
    const has = (p, n) => p.data.items[n] || 0;

    // An XEL that can't answer at once: seen, not changed.
    if (/xel_core.*older than|older than 1\.1\.0/.test(s.lines.join('\n'))) {
      const water = has(bob, 'water');
      eq(await s.call('addItem', bob.id, 'water', 1), ['nil', 'old_xel'], 'old XEL');
      eq((await s.call('countItem', bob.id, 'water'))[0], water, 'count');
      await sleep(500);
      eq(has(bob, 'water'), water, 'given after all');
      return clean(s);
    }
    // Calls here change XEL's pockets, and XEL's own changes are seen here.
    eq((await s.call('addItem', bob.id, 'water', 3))[0], true, 'add');
    await until('XEL to say so', () => has(bob, 'water') >= 3);
    const had = has(bob, 'water');
    eq((await s.call('countItem', bob.id, 'water'))[0], had, 'count');
    await s.run(`giveitem ${bob.id} water 2`, /Gave 2x Water/);
    await until('XEL to give two', () => has(bob, 'water') === had + 2);
    eq((await s.call('hasItem', bob.id, 'water', had + 2))[0], true, 'has');
    eq((await s.call('removeItem', bob.id, 'water', 999))[0], 'nil', 'more than there is');
    eq((await s.call('addItem', bob.id, 'nothing_such', 1))[0], 'nil', 'no such item');
    eq((await s.call('addItem', bob.id, 'repairkit', 40))[0], 'nil', 'too heavy');
    eq((await s.call('canCarry', bob.id, 'repairkit', 40))[0], false, 'can carry 100 kg');
    eq((await s.call('canCarry', bob.id, 'repairkit', 1))[0], true, 'can carry one');
    // All or nothing.
    eq((await s.call('exchange', bob.id, '[{"name":"water","count":1}]', '[{"name":"repairkit","count":40}]'))[0], 'nil', 'exchange');
    eq((await s.call('countItem', bob.id, 'water'))[0], had + 2, 'nothing taken');
    // XEL's staff, who aren't the platform's admins, keep /giveitem; nobody else gets it.
    ann.say(`/giveitem ${bob.id} rope 1`); bob.say(`/giveitem ${bob.id} rope 5`);
    await until('the rope', () => has(bob, 'rope') === 1);
    await sleep(500);
    eq(has(bob, 'rope'), 1, 'bob gave himself rope');
    // XEL's item of a name stays XEL's; ours come beside them.
    eq((await s.call('getItem', 'lockpick'))[0].weight, 60, 'lockpick');
    eq((await s.call('getItem', 'hiker'))[0].bag, { slots: 25, weight: 35000 }, 'a bag of another script');
    eq((await s.call('addItem', bob.id, 'hiker', 1))[0], true, 'the bag');
    // It opens beside the pockets as XEL's own bags do.
    bob.emit('xel:inv:open');
    await until('bag beside the pockets', () => bob.inventory?.other?.slots === 25);
    if (/xel-hook/.test(process.env.XEL)) eq(bob.inventory.carried, true, 'said to be theirs');
    const at = (box, n) => box.items.find((i) => i.name === n).slot;
    bob.emit('xel:inv:move', 'player', at(bob.inventory.player, 'water'), 'other', 4, 2);
    await until('two in the bag', () => bob.inventory.other.items.length && bob.inventory.other.items[0].count === 2);
    // Metadata.
    const list = (await s.call('getItems', bob.id))[0];
    const phone = list.find((i) => i.name === 'hiker');
    eq((await s.call('setMetadata', bob.id, phone.slot, false, '{"tag":"red"}'))[0], true, 'metadata');
    eq((await s.call('getItems', bob.id))[0].find((i) => i.name === 'hiker').metadata.tag, 'red', 'metadata kept');
    // An item of a script, used in XEL's pockets.
    eq((await s.call('addItem', bob.id, 'ticket', 2))[0], true, 'ticket');
    await sleep(400); // XEL opens it once in 0.3 s
    bob.inventory = null; bob.emit('xel:inv:open');
    await until('the ticket', () => bob.inventory?.player.items.some((i) => i.name === 'ticket' && i.usable));
    bob.emit('xel:inv:use', at(bob.inventory.player, 'ticket'));
    await s.line(/ticket used by \d+ of 2/);
    await until('one used up', () => has(bob, 'ticket') === 1);
    // A stash.
    bob.inventory = null;
    eq((await s.call('openStash', bob.id, 'vault'))[0], true, 'stash');
    await until('the vault', () => bob.inventory?.other?.label === 'Vault' && bob.inventory.other.slots === 10);
    // Nothing can be asked of the inventory that sleeps.
    const from = bob.events.length;
    bob.emit(E + 'act', 'drop', 'me', '1'); bob.emit(E + 'act', 'craft', 1);
    bob.emit(E + 'open');
    await bob.next(E + 'pockets', () => true, 8000, from);
    yes(!bob.events.slice(from).some((e) => e.name === E + 'state'), 'two inventories');

    await evening(s, ann, bob, async (p, n, c) => eq((await s.call('addItem', p.id, n, c))[0], true, 'give ' + n));
    eq(last(bob, P + 'gps'), [false], 'no gps yet');
    eq((await s.call('addItem', bob.id, 'gps', 1))[0], true, 'gps');
    await until('told of the gps', () => last(bob, P + 'gps')?.[0] === true);

    // The alert to the police says the nearest postal.
    await sleep(500);
    await s.run(`admin add #${ann.id}`, /admin/i);
    await sleep(300);
    const asked = ann.events.length;
    ann.emit(P + 'editor', 'add', { x: AT[0], y: AT[1], z: 30, code: 1042 });
    eq((await ann.next(P + 'editor', (x) => x[1] === 'ok' || x[1] === 'error', 8000, asked)).args[1], 'ok', 'a postal');
    await s.run(`setjob ${ann.id} police 0`, /police/);
    await until('a job', () => ann.data.job.name === 'police');
    await s.run(`onduty ${ann.id}`, /DUTY/);
    await until('duty', () => ann.data.job.onDuty);
    const alarmed = (await save(ann, door({ name: 'Bank', parts: [{ hash: '6812ab5a722ab8ac', x: AT[0], y: AT[1] + 1, z: AT[2] }], pick: true, pick_level: 'easy', alert: true }))).doors.find((d) => d.name === 'Bank').id;
    const mark = ann.events.length;
    bob.emit(D + 'pick_start', alarmed);
    const heard = (await ann.next(D + 'alert', () => true, 8000, mark)).args[0];
    yes(/Bank/.test(heard) && /1042/.test(heard), 'alert: ' + heard);

    // XEL restarts under it.
    await s.run('restart xel_core', /XEL [\d.]+ ready/);
    await sleep(1500);
    eq((await s.call('getItem', 'hiker'))[0].bag, { slots: 25, weight: 35000 }, 'registered again');
    clean(s);
  } finally { await s.remove(); }
});

finish();
