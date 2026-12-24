// The page in a real browser, talking to a real server: this file stands where
// client.luau stands in the game. Needs Playwright besides what
// inventory.test.mjs needs. SHOTS=<folder> keeps pictures.
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { E, arr, finish, here, player, server, sleep, test, until } from './shared.mjs';
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT || 'playwright');

const ui = join(here, '../phantominventory/ui');
const TYPES = { html: 'text/html', css: 'text/css', js: 'text/javascript', webp: 'image/webp', jpg: 'image/jpeg' };

await test('drag, quick move, hotkey, split, give and health in the page', async () => {
  const s = await server('Config.items.burger.use.seconds = 0.3');
  const browser = await chromium.launch();
  let web;
  try {
    const ann = await player(s, 'Ann');
    const bob = await player(s, 'Bob', [101, 200, 30]);
    const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
    const problems = [];
    page.on('pageerror', (e) => problems.push(e.message));
    web = createServer((q, r) => {
      if (q.method === 'POST') {
        let body = '';
        q.on('data', (d) => { body += d; }).on('end', () => {
          const m = JSON.parse(body);
          if (q.url === '/act') ann.emit(E + 'act', m.action, ...m.args);
          if (q.url === '/close') ann.emit(E + 'closed');
          r.end('{}');
        });
        return;
      }
      try { r.setHeader('content-type', TYPES[q.url.split('.').pop()] || 'text/html'); r.end(readFileSync(join(ui, q.url === '/' ? 'index.html' : q.url))); }
      catch { r.statusCode = 404; problems.push('no file ' + q.url); r.end(); }
    });
    await new Promise((ok) => web.listen(0, '127.0.0.1', ok));
    await page.goto('http://127.0.0.1:' + web.address().port + '/');
    // What client.luau does with the server's events.
    let done = 0;
    const pump = setInterval(async () => {
      while (done < ann.events.length) {
        const e = ann.events[done++];
        if (!e.name?.startsWith(E)) continue;
        const [a, b] = e.args, k = e.name.slice(E.length);
        const m = { config: () => a, items: () => ({ list: a, first: b }), recipes: () => ({ list: a }), state: () => ({ ...a, health: 80, armour: 40 }),
          close: () => ({}), toast: () => ({ kind: a, text: b }), people: () => ({ list: a }), hot: () => ({ index: a, list: b }), progress: () => ({ label: a, ms: b }) }[k];
        if (m) await page.evaluate((x) => window.postMessage(x, '*'), { ...m(), type: k }).catch(() => {});
      }
    }, 20);

    await s.run(`giveitem ${ann.id} duffel`, /Gave/);
    await s.run(`giveitem ${ann.id} bandage 6`, /Gave/);
    ann.emit(E + 'open');
    await page.waitForSelector('#stage:not([hidden])');
    const slot = (side, k) => page.locator(`.slot[data-side="${side}"][data-slot="${k}"]`);
    const find = async (side, name) => page.locator(`.slot.item[data-side="${side}"]`, { hasText: name }).first();
    const drag = async (from, to, ctrl) => {
      const a = await from.boundingBox(), b = await to.boundingBox();
      if (ctrl) await page.keyboard.down('Control');
      await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
      await page.mouse.down();
      await page.mouse.move(a.x + a.width / 2 + 20, a.y + a.height / 2 + 9);
      await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 5 });
      await page.mouse.up();
      if (ctrl) await page.keyboard.up('Control');
      await sleep(250);
    };
    const text = async (l) => (await l.innerText()).replace(/\s+/g, ' ');

    await drag(await find('me', 'Duffel'), slot('me', 'backpack'));
    if (!/DUFFEL BAG/i.test(await text(page.locator('#bag')))) throw new Error('no bag shown');
    await drag(await find('me', 'Bandage'), slot('bag', '8'), true);
    if (!/x3/.test(await text(slot('bag', '8')))) throw new Error('half: ' + await text(slot('bag', '8')));
    await drag(slot('bag', '8'), slot('me', 'h3'));
    if (!/Bandage/.test(await text(slot('me', 'h3')))) throw new Error('hotkey by drag');
    await (await find('me', 'Burger')).hover();
    await page.keyboard.press('1');
    await sleep(250);
    if (!/Burger/.test(await text(slot('me', 'h1')))) throw new Error('hotkey by key');
    await (await find('me', 'Water')).click({ modifiers: ['Shift'] });
    await sleep(250);
    if (!/Water/.test(await text(page.locator('#bag')))) throw new Error('quick move to the bag');
    // Into a place it doesn't go: refused by the page, nothing is sent.
    await drag(await find('me', 'Cash'), slot('me', 'mask'));
    if (/Cash/.test(await text(slot('me', 'mask')))) throw new Error('cash worn as a mask');
    // Drop on the ground, by hand.
    await drag(await find('me', 'ID card'), slot('other', '7'));
    if (!/ID card/.test(await text(slot('other', '7')))) throw new Error('on the ground');
    // Give 40 of the cash.
    await (await find('me', 'Cash')).click();
    await page.locator('#card input[type=number]').fill('40');
    await page.locator('[data-do=give]').click();
    await page.locator('.pick .btn', { hasText: 'Bob' }).click();
    await until('Bob to have it', async () => (await s.call('countItem', bob.id, 'cash'))[0] === 290);
    await sleep(200);
    if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, 'live.png') });
    // Hurt, then the other pages with Q and E.
    await s.call('injure', ann.id, 'right_leg', 70, 'true');
    await sleep(200);
    await page.keyboard.press('e');
    if (!/RIGHT LEG 30%/i.test(await text(page.locator('#vitals')))) throw new Error('health page');
    await page.keyboard.press('e');
    if (!/Repair kit/.test(await text(page.locator('#craft')))) throw new Error('crafting page');
    // Search doesn't switch pages, and Escape closes and gives the game back.
    await page.locator('#find').fill('water');
    if (await page.locator('.slot.item:not(.dim)[data-side=me]').count() !== 0) throw new Error('search in the pockets');
    await page.locator('#find').blur();
    await page.keyboard.press('Escape');
    if (await page.locator('#stage').isVisible()) throw new Error('still open');
    ann.emit(E + 'act', 'hot', 1);
    await page.waitForSelector('#peek.on');
    await until('the burger to be eaten', async () => (await s.call('countItem', ann.id, 'burger'))[0] === 0);
    clearInterval(pump);
    if (problems.length) throw new Error(problems.join('\n'));
    if (s.errors().some((l) => /phantominventory/.test(l))) throw new Error(s.errors().join('\n'));
    if (arr(ann.events.filter((e) => e.event === 'gone')).length) throw new Error('kicked');
  } finally {
    await browser.close();
    if (web) web.close();
    await s.remove();
  }
});

// No server here: what the page sends is read as it leaves.
await test('two quick clicks use an item, two slow ones or two items do not', async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
    const sent = [];
    await page.route('**/*', (r) => {
      const q = r.request(), path = new URL(q.url()).pathname;
      if (q.method() === 'POST') { sent.push([path.slice(1), JSON.parse(q.postData() || '{}')]); return r.fulfill({ body: '{}' }); }
      try { return r.fulfill({ contentType: TYPES[path.split('.').pop()] || 'text/html', body: readFileSync(join(ui, path === '/' ? 'index.html' : path)) }); }
      catch { return r.fulfill({ status: 404, body: '' }); }
    });
    await page.goto('http://page.test/');
    const tell = (m) => page.evaluate((x) => window.postMessage(x, '*'), m);
    const me = { slots: 30, items: [{ s: '1', n: 'radio', c: 1 }, { s: '2', n: 'water', c: 2 }, { s: 'h1', n: 'radio', c: 1 }] };
    const state = { type: 'state', open: true, me, other: { kind: 'ground', slots: 30, items: [{ s: '1', n: 'water', c: 1 }] }, health: 80 };
    await tell({ type: 'config', open_key: 'f2', hotkeys: ['1', '2', '3', '4', '5'] });
    await tell({ type: 'items', first: true, list: [{ n: 'radio', l: 'Radio', u: true }, { n: 'water', l: 'Water', u: true }] });
    await tell(state);
    await page.waitForSelector('.slot.item[data-side=me]');
    const click = async (side, k) => {
      const b = await page.locator(`.slot[data-side="${side}"][data-slot="${k}"]`).boundingBox();
      await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2);
    };
    const acts = async () => { await sleep(80); return JSON.stringify(sent.splice(0).filter((e) => e[0] === 'act').map((e) => [e[1].action, ...e[1].args])); };
    const same = (what, got, want) => { if (got !== JSON.stringify(want)) throw new Error(`${what}: ${got}`); };
    for (const k of ['1', 'h1']) {
      await click('me', k); await sleep(120); await click('me', k);
      same('two quick clicks on ' + k, await acts(), [['use', 'me', k]]);
      await sleep(600);
    }
    await click('other', '1'); await click('other', '1');
    same('on the ground', await acts(), [['quick', 'other', '1']]);
    await sleep(600);
    await click('me', '1'); await sleep(700); await click('me', '1');
    same('two slow clicks', await acts(), []);
    await sleep(600);
    await click('me', '1'); await click('me', '2');
    same('two items', await acts(), []);
    await sleep(600);
    await click('me', '1'); await click('me', '1'); await click('me', '1');
    same('three clicks use it once', await acts(), [['use', 'me', '1']]);
    // The mouse alone can close it, for when the keys don't reach the page.
    if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, 'close.png') });
    await page.locator('#shut').click();
    await sleep(80);
    if (await page.locator('#stage').isVisible() || sent.at(-1)?.[0] !== 'close') throw new Error('the X does not close it');
    // An XEL that keeps the inventory for itself: the page says why nothing can be used here.
    await tell({ type: 'config', open_key: 'f2', hotkeys: [], xel: true, xel_key: 'i', health: true, crafting: true, look: 'Press %s to use your items. The full inventory needs a newer XEL.' });
    await tell({ type: 'state', open: true, solo: true, xel: true, name: 'Ann', me: { slots: 15, ground: true, items: [{ s: '1', n: 'radio', c: 1 }] } });
    const note = page.locator('#bag .nobagtext');
    if (!await note.isVisible() || await note.innerText() !== 'Press I to use your items. The full inventory needs a newer XEL.') throw new Error('no word on why it is only to look at');
    await sleep(600);
    if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, 'look.png') });
  } finally { await browser.close(); }
});

await test('with Onyx cash stands over the pockets, and can be handed over', async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: process.env.SHOTS ? 2 : 1 });
    const sent = [], problems = [];
    page.on('pageerror', (e) => problems.push(e.message));
    await page.route('**/*', (r) => {
      const q = r.request(), path = new URL(q.url()).pathname;
      if (q.method() === 'POST') { sent.push(JSON.parse(q.postData() || '{}')); return r.fulfill({ body: '{}' }); }
      try { return r.fulfill({ contentType: TYPES[path.split('.').pop()] || 'text/html', body: readFileSync(join(ui, path === '/' ? 'index.html' : path)) }); }
      catch { return r.fulfill({ status: 404, body: '' }); }
    });
    await page.goto('http://page.test/');
    const tell = (m) => page.evaluate((x) => window.postMessage(x, '*'), m);
    const acts = async () => { await sleep(80); return JSON.stringify(sent.splice(0).map((e) => [e.action, ...e.args])); };
    const same = (what, got, want) => { if (got !== JSON.stringify(want)) throw new Error(`${what}: ${got}`); };
    const state = (cash) => tell({ type: 'state', open: true, name: 'BlckPhantom', cash, health: 80, tabs: { ground: true },
      me: { label: 'Pockets', slots: 15, most: 30000, weight: 1000, items: [{ s: '1', n: 'water', c: 2 }] }, other: { kind: 'ground', label: 'Ground', slots: 15, most: 50000, weight: 0, items: [] } });
    await tell({ type: 'config', open_key: 'f2', hotkeys: ['1', '2', '3', '4', '5'] });
    await tell({ type: 'items', first: true, list: [{ n: 'cash', l: 'Cash', a: 'cash', m: true, s: 1e6 }, { n: 'water', l: 'Water', a: 'water', w: 500, s: 10, u: true }] });
    await state(12450);
    const cash = page.locator('.cash');
    await cash.waitFor();
    if (await cash.innerText() !== '$12,450') throw new Error('shows ' + await cash.innerText());
    await cash.click();
    if (await page.locator('#card [data-do=use], #card [data-do=drop], #card [data-do=split]').count()) throw new Error('cash can be more than given');
    if (await page.locator('#card input[type=number]').inputValue() !== '100') throw new Error('starts with everything');
    await page.locator('#card input[type=number]').fill('2500');
    if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, 'onyx-cash.png') });
    await page.keyboard.press('Tab');
    await page.locator('#card [data-do=give]').click();
    same('asks who', await acts(), [['people']]);
    await tell({ type: 'people', list: [{ id: 7, name: 'Bob' }] });
    await page.locator('.pick .btn', { hasText: 'Bob' }).click();
    same('given', await acts(), [['cash', 2500, 7]]);
    // A number key is for things. All of it gone: the button rests.
    await cash.click();
    await page.keyboard.press('1');
    same('no hotkey', await acts(), []);
    await state(0);
    await sleep(80);
    if (!await cash.isDisabled() || await page.locator('#card [data-do=give]').count()) throw new Error('nothing left to give');
    await tell({ type: 'state', me: { label: 'Pockets', slots: 15, most: 30000, weight: 0, items: [] }, tabs: {} });
    await sleep(80);
    if (await cash.count()) throw new Error('a cash button without Onyx');
    if (problems.length) throw new Error(problems.join('; '));
  } finally { await browser.close(); }
});

finish();
