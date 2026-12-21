// Phantom Postal against a real FasterMP server, with players who send what
// their games would. Uses XEL's test harness (only for starting the server and
// the test players; Phantom Postal itself doesn't need XEL):
//   XEL=<path to the xel repo> SIXM_SERVER=... SIXM_RESOURCES=... TESTCLIENT=... node tests/postal.test.mjs
// The server and the test player must be the same FasterMP build.
import { cpSync, readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const xel = process.env.XEL;
if (!xel) { console.error('Set XEL to a checkout of the XEL repository (its tests/harness.mjs is used).'); process.exit(2); }
const { Server, test, finish, until, sleep } = await import(join(xel, 'tests/harness.mjs'));
const here = dirname(fileURLToPath(import.meta.url));
const only = process.argv[2];

const E = 'phantompostal:';

async function server(extra = '') {
  const s = new Server({ ours: ['xel_core'] });
  const to = join(s.dir, 'resources', 'phantompostal');
  cpSync(join(here, '..', 'phantompostal'), to, { recursive: true });
  if (extra) writeFileSync(join(to, 'config.luau'), readFileSync(join(to, 'config.luau'), 'utf8') + '\n' + extra + '\n');
  writeFileSync(join(s.dir, 'server.toml'), 'empty_world = true\n');
  await s.start();
  await s.line(/Phantom Postal v2\.0\.0 ready/);
  return s;
}

const script = (p, name, from = 0) => p.events.slice(from).filter((e) => e.name === name);

async function player(s, name, at = [0, 0, 30]) {
  const p = await s.join(name, at);
  await p.next(E + 'map', () => true, 8000, 0);
  return p;
}

async function admin(s, name = 'Ann', at) {
  const a = await player(s, name, at);
  await s.run(`admin add #${a.id}`, /admin/i);
  await sleep(300);
  return a;
}

// One editor action and its answer.
async function act(a, action, ...args) {
  const from = a.events.length;
  a.emit(E + 'editor', action, ...args);
  const e = await a.next(E + 'editor', (x) => x[1] === 'ok' || x[1] === 'error' || x[1] === 'open', 8000, from);
  return { status: e.args[1], text: e.args[2], data: e.args[0], extra: e.args[3] };
}

// The game sends an empty list as {}.
const arr = (v) => (Array.isArray(v) ? v : []);
const codes = (data) => arr(data.postals).map((p) => p[0]).sort((a, b) => a - b);

function run(name, fn) {
  if (only && !name.includes(only)) return;
  return test(name, fn);
}

await run('only editors can change the map', async () => {
  const s = await server();
  try {
    const bob = await player(s, 'Bob');
    const from = bob.events.length;
    bob.emit(E + 'editor', 'add', { x: 10, y: 10, z: 30 });
    await bob.told(/Only admins/, from);
    const ann = await admin(s);
    const open = await act(ann, 'open');
    if (open.status !== 'open' || arr(open.data.postals).length !== 0) throw new Error('Bob changed the map: ' + JSON.stringify(open.data.postals));
    const r = await act(ann, 'add', { x: 10, y: 10, z: 30, code: 500 });
    if (r.status !== 'ok' || codes(r.data)[0] !== 500) throw new Error(r.text);
    // Everyone gets the new map.
    await bob.next(E + 'map', (x) => x[0].items.some((i) => i[0] === 500), 8000, from);
  } finally { await s.remove(); }
});

await run('/nearestpostal gives the code, distance and the right direction', async () => {
  const s = await server();
  try {
    const ann = await admin(s);
    // Postal 300 is 100 m north-east of where Bob will stand; 301 is far west.
    await act(ann, 'add', { x: 1070.7, y: 1070.7, z: 30, code: 300 });
    await act(ann, 'add', { x: -3000, y: 1000, z: 30, code: 301 });
    const bob = await player(s, 'Bob', [1000, 1000, 30]);
    await sleep(400);
    let from = bob.events.length;
    bob.say('/nearestpostal');
    let n = (await bob.next(E + 'nearest', () => true, 8000, from)).args[0];
    if (n.code !== 300 || Math.abs(n.distance - 100) > 2 || n.dir !== 'northeast') throw new Error(JSON.stringify(n));
    // South-west of it now: the direction turns round.
    bob.move([1141.4, 1141.4, 30]);
    await sleep(600);
    from = bob.events.length;
    bob.say('/nearestpostal');
    n = (await bob.next(E + 'nearest', () => true, 8000, from)).args[0];
    if (n.code !== 300 || n.dir !== 'southwest') throw new Error(JSON.stringify(n));
    // Due east, to check the axes aren't swapped.
    bob.move([900, 1070.7, 30]);
    await sleep(600);
    from = bob.events.length;
    bob.say('/nearestpostal');
    n = (await bob.next(E + 'nearest', () => true, 8000, from)).args[0];
    if (n.dir !== 'east') throw new Error(JSON.stringify(n));
  } finally { await s.remove(); }
});

await run('drive mode drops a postal each block and asks for its street; undo takes them back', async () => {
  const s = await server();
  try {
    const ann = await admin(s, 'Ann', [0, 0, 30]);
    let r = await act(ann, 'drive', true, 100);
    if (r.status !== 'ok' || !r.extra?.drive) throw new Error(r.text);
    const from = ann.events.length;
    for (const x of [0, 50, 120, 180, 260, 330]) {
      ann.move([x, 0, 30]);
      await sleep(1300);
    }
    const dropped = script(ann, E + 'dropped', from).map((e) => e.args[0]);
    // 0, 120 (>=100 from 0), 260 (>=100 from 120). 50, 180 and 330 are too close.
    if (dropped.length !== 3) throw new Error('dropped ' + JSON.stringify(dropped));
    const asks = script(ann, E + 'street', from);
    if (asks.length !== 3) throw new Error('street asked ' + asks.length + ' times');
    ann.emit(E + 'street', asks[0].args[0], 'Harbor Way');
    // Someone else can't name it.
    const bob = await player(s, 'Bob');
    bob.emit(E + 'street', asks[1].args[0], 'Fake St');
    await sleep(500);
    r = await act(ann, 'drive', false);
    if (!/3 postals made/.test(r.text)) throw new Error(r.text);
    const byCode = new Map(r.data.postals.map((p) => [p[0], p]));
    if (byCode.get(asks[0].args[0])[5] !== 'Harbor Way') throw new Error('street not kept');
    if (byCode.get(asks[1].args[0])[5]) throw new Error('Bob named a street');
    r = await act(ann, 'undo');
    if (r.status !== 'ok' || arr(r.data.postals).length !== 0) throw new Error(r.text);
  } finally { await s.remove(); }
});

await run('traffic: /postalgenerate on a new server says how to get traffic', async () => {
  const s = await server();
  try {
    const ann = await admin(s);
    const from = ann.events.length;
    ann.say('/postalgenerate');
    await ann.told(/No traffic learned yet/, from);
  } finally { await s.remove(); }
});

await run('postals from player traffic land on the roads people use', async () => {
  const s = await server('Config.auto.learn_every = 1');
  try {
    const bob = await player(s, 'Bob', [0, 0, 30]);
    // Bob drives one road (y = 0) twice. At y = 900 he only idles in one
    // spot, moving a little: that is one pass, not two.
    for (let lap = 0; lap < 2; lap++) {
      for (let x = 0; x <= 600; x += 60) { bob.move([x, 0, 30]); await sleep(1100); }
    }
    bob.move([300, 900, 30]); await sleep(1200);
    bob.move([310, 905, 30]); await sleep(1200);
    const ann = await admin(s);
    const r = await act(ann, 'generate', 150, 2);
    if (r.status !== 'ok') throw new Error(r.text);
    if (r.data.postals.length < 3) throw new Error('made ' + r.data.postals.length);
    for (const p of r.data.postals) if (Math.abs(p[2]) > 50) throw new Error('postal off the road: ' + JSON.stringify(p));
    // Spaced apart.
    const xs = r.data.postals.map((p) => p[1]).sort((a, b) => a - b);
    for (let i = 1; i < xs.length; i++) if (xs[i] - xs[i - 1] < 150 - 1) throw new Error('too close: ' + xs);
    if (!r.extra?.made?.length) throw new Error('editor not told which were made');
  } finally { await s.remove(); }
});

await run('zones made for you, renumbered a hundred per zone, and a zone a player is in', async () => {
  const s = await server();
  try {
    const ann = await admin(s);
    // Two far-apart towns of six postals each.
    let code = 10;
    for (const [ox, oy] of [[0, 0], [6000, 6000]]) {
      for (let i = 0; i < 6; i++) await act(ann, 'add', { x: ox + (i % 3) * 200, y: oy + Math.floor(i / 3) * 200, z: 30, code: code++ });
    }
    let r = await act(ann, 'auto_zones', 1500);
    if (r.status !== 'ok' || r.data.zones.length !== 2) throw new Error(r.text + ' ' + JSON.stringify(r.data.zones));
    r = await act(ann, 'renumber', 'zones', 100);
    if (r.status !== 'ok') throw new Error(r.text);
    const hundreds = new Set(r.data.postals.map((p) => Math.floor(p[0] / 100)));
    if (hundreds.size !== 2) throw new Error('codes ' + codes(r.data));
    // Rename one, and a player there hears its name.
    const z = r.data.zones[0];
    r = await act(ann, 'zone_edit', z[0], { name: 'Coral Point', color: 4 });
    if (r.status !== 'ok') throw new Error(r.text);
    const inside = r.data.postals.find((p) => p[4] === z[0]);
    const bob = await player(s, 'Bob', [inside[1] + 5, inside[2] + 5, 30]);
    await sleep(400);
    const from = bob.events.length;
    bob.say('/nearestpostal');
    const n = (await bob.next(E + 'nearest', () => true, 8000, from)).args[0];
    if (n.zone !== 'Coral Point' || n.color !== 4) throw new Error(JSON.stringify(n));
  } finally { await s.remove(); }
});

await run('blips: the game\'s icons only, and at most 99', async () => {
  const s = await server();
  try {
    const ann = await admin(s);
    let r = await act(ann, 'blip_save', { x: 5, y: 5, z: 30, label: 'Burger', icon: 'blip_store_food', colour: 'red', listed: true });
    if (r.status !== 'ok' || arr(r.data.blips).length !== 1) throw new Error(r.text);
    r = await act(ann, 'blip_save', { x: 5, y: 5, z: 30, label: 'Bad', icon: 'blip_made_up' });
    if (r.status !== 'error') throw new Error('made-up icon taken');
    for (let i = 1; i < 99; i++) {
      ann.emit(E + 'editor', 'blip_save', { x: i * 10, y: 0, z: 30, label: 'B' + i });
      if (i % 30 === 0) await sleep(10500); // the editor's rate limit is 40 in 10 s
    }
    await sleep(1500);
    r = await act(ann, 'blip_save', { x: 1, y: 1, z: 30, label: 'One too many' });
    if (r.status !== 'error' || arr(r.data.blips).length !== 99) throw new Error(r.status + ' ' + arr(r.data.blips).length);
  } finally { await s.remove(); }
});

await run('the map picture lines up, refuses nonsense, unpins, and stays after a restart', async () => {
  const s = await server();
  try {
    const ann = await admin(s);
    let r = await act(ann, 'map_image', { x0: -2000, y0: 1500, m: 4 });
    if (r.status !== 'ok') throw new Error(r.text);
    const bob = await player(s, 'Bob');
    const from = bob.events.length;
    bob.emit(E + 'editor', 'map_image', { x0: 0, y0: 0, m: 1 });
    await bob.told(/Only admins/, from);
    for (const bad of [{ x0: 'x', y0: 0, m: 1 }, { x0: 0, y0: 0, m: 0 }, { x0: 1e9, y0: 0, m: 1 }]) {
      r = await act(ann, 'map_image', bad);
      if (r.status !== 'error') throw new Error('took ' + JSON.stringify(bad));
    }
    const lines = s.lines.length;
    await s.run('restart phantompostal');
    await s.line(/Phantom Postal v2\.0\.0 ready/, 10000, lines);
    r = await act(ann, 'open');
    const mi = r.data.settings.map_image;
    if (!mi || mi.x0 !== -2000 || mi.y0 !== 1500 || mi.m !== 4) throw new Error(JSON.stringify(mi));
    r = await act(ann, 'map_image', false);
    if (r.status !== 'ok' || r.data.settings.map_image) throw new Error('still pinned: ' + JSON.stringify(r.data.settings));
  } finally { await s.remove(); }
});

await run('postals, zones, blips and settings stay after a restart', async () => {
  const s = await server();
  try {
    const ann = await admin(s);
    for (let i = 0; i < 5; i++) await act(ann, 'add', { x: i * 200, y: 0, z: 30 });
    await act(ann, 'auto_zones', 1500);
    await act(ann, 'blip_save', { x: 5, y: 5, z: 30, label: 'Gas', icon: 'blip_store_gas_station', colour: 'teal' });
    await act(ann, 'settings', { map_mode: 'near', spread: 500 });
    const from = s.lines.length;
    await s.run('restart phantompostal');
    await s.line(/Phantom Postal v2\.0\.0 ready.*5 postal code\(s\), 1 zone\(s\), 1 blip\(s\)/, 10000, from);
    const r = await act(ann, 'open');
    if (r.data.settings.map_mode !== 'near' || r.data.settings.spread !== 500) throw new Error(JSON.stringify(r.data.settings));
  } finally { await s.remove(); }
});

finish();
