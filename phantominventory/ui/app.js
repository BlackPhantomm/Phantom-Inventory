/* Phantom Inventory page: draws what the server says and asks it for changes.
 * Created by BlckPhantom */
(() => {
  'use strict';
  const $ = (s, r = document) => r.querySelector(s);
  const DEMO = new URLSearchParams(location.search).get('demo');
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  // The game sends an empty list as {}, so anything that should be a list goes through this.
  const arr = (v) => (Array.isArray(v) ? v : []);
  const RARE = ['common', 'uncommon', 'rare', 'epic', 'legendary'];
  const PARTS = { head: 'Head', torso: 'Torso', left_arm: 'Left arm', right_arm: 'Right arm', left_leg: 'Left leg', right_leg: 'Right leg' };
  const GEAR = [['phone', 'Phone', 0, 8], ['radio', 'Radio', 0, 150], ['backpack', 'Backpack', 0, 292], ['mask', 'Mask', 392, 8], ['armor', 'Armor', 392, 150], ['gadget', 'Gadget', 392, 292]];

  const defs = new Map();
  let recipes = [];
  let st = null;               // the last state from the server
  let shown = false;
  let page = 'inventory';
  let sel = null;              // { side, slot, n }
  let amount = null;           // null: all of it
  let people = null;           // the list to give to, while choosing
  let drag = null;
  let hover = null;
  let conf = { open_key: 'f2' };
  const before = new Map();    // what each slot held, to animate what changed

  async function post(name, data = {}) {
    if (DEMO) return demoPost(name, data);
    try {
      const r = await fetch('/' + name, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
      return await r.json().catch(() => ({}));
    } catch (e) { return {}; }
  }
  // false stands for "nothing": the game may cut a list at a null.
  const act = (action, ...args) => post('act', { action, args: args.map((a) => (a == null ? false : a)) });

  /* ------------------------------------------------------------ sound */
  const Sound = {
    ctx: null,
    tone(f, dur, vol = 0.05, to = null, at = 0) {
      try {
        this.ctx = this.ctx || new (window.AudioContext || window.webkitAudioContext)();
        const c = this.ctx, t = c.currentTime + at;
        const o = c.createOscillator(), g = c.createGain();
        o.type = 'sine'; o.frequency.setValueAtTime(f, t);
        if (to) o.frequency.exponentialRampToValueAtTime(to, t + dur);
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(vol, t + 0.008);
        g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
        o.connect(g).connect(c.destination); o.start(t); o.stop(t + dur + 0.02);
      } catch (e) { /* no sound, no problem */ }
    },
    play(k) {
      if (k === 'open') { this.tone(420, 0.09, 0.04, 760); }
      else if (k === 'close') this.tone(700, 0.08, 0.035, 380);
      else if (k === 'pick') this.tone(1500, 0.035, 0.03);
      else if (k === 'put') { this.tone(520, 0.06, 0.05, 820); }
      else if (k === 'err') this.tone(220, 0.18, 0.06, 150);
      else if (k === 'ok') { this.tone(880, 0.09, 0.05); this.tone(1320, 0.12, 0.04, null, 0.07); }
    },
  };

  /* --------------------------------------------------------- numbers */
  const kg = (g) => (g / 1000).toFixed(g % 1000 && g < 100000 ? 2 : 1).replace(/\.?0+$/, '') || '0';
  const wt = (g) => (g <= 0 ? '' : g < 1000 ? Math.round(g) + ' g' : (g / 1000).toFixed(1) + ' kg');
  const def = (n) => defs.get(n) || { n, l: n, w: 0, s: 1, a: '', r: 'common' };
  const label = (it) => it.l || def(it.n).l;
  const weight = (it) => def(it.n).w * it.c + (it.w || 0);
  const qty = (it) => (def(it.n).m ? '$' + it.c.toLocaleString('en-US') : def(it.n).s > 1 ? 'x' + it.c : '');
  const rar = (n) => (RARE.includes(def(n).r) ? def(n).r : 'common');

  function sideBox(side) { return st && (side === 'me' ? st.me : side === 'bag' ? st.bag : st.other); }
  function itemAt(side, slot) { if (side === 'cash') return cash();
    const b = sideBox(side); return b ? arr(b.items).find((i) => i.s === slot) : null; }

  // With Onyx cash is a number and no item. It stands over the pockets, and
  // picking it (side "cash") is for handing some over.
  const money = (n) => '$' + Number(n).toLocaleString('en-US');
  const cash = () => (st && st.cash > 0 ? { n: 'cash', c: st.cash, l: 'Cash', i: 'Give it to somebody next to you.' } : null);

  /* ------------------------------------------------------------ slots */
  function pic(n) {
    const d = def(n);
    return d.a ? `<img src="art/${esc(d.a)}.webp" alt="" draggable="false" data-n="${esc(d.l)}">` : `<div class="noart">${esc(d.l[0] || '?').toUpperCase()}</div>`;
  }
  // A picture that isn't there becomes the item's first letter.
  document.addEventListener('error', (e) => {
    if (e.target.tagName !== 'IMG' || !e.target.dataset.n) return;
    const x = document.createElement('div'); x.className = 'noart'; x.textContent = e.target.dataset.n[0].toUpperCase();
    e.target.replaceWith(x);
  }, true);

  const inner = (it) => `${pic(it.n)}<span class="q">${qty(it)}</span><span class="w">${it.d != null ? Math.round(it.d) + '%' : wt(weight(it))}</span><span class="n">${esc(label(it))}</span>` +
    (it.d != null ? `<span class="d"><i class="${it.d < 25 ? 'low' : ''}" style="width:${clamp(it.d, 0, 100)}%"></i></span>` : '<span class="u"></span>');

  function matches(it) {
    const q = $('#find').value.trim().toLowerCase();
    return !q || label(it).toLowerCase().includes(q) || it.n.toLowerCase().includes(q);
  }
  function slot(side, s, it) {
    const key = side + '/' + s;
    const now = it ? it.n + it.c : '';
    const was = before.get(key);
    before.set(key, now);
    if (!it) return `<div class="slot" data-side="${side}" data-slot="${s}"></div>`;
    const c = ['slot', 'item'];
    if (it.on) c.push('out');
    if (sel && sel.side === side && sel.slot === s) c.push('sel');
    if (!matches(it)) c.push('dim');
    if (was !== undefined && was !== now && shown) c.push('in');
    return `<div class="${c.join(' ')}" data-side="${side}" data-slot="${s}" style="--r:var(--${rar(it.n)})">${inner(it)}</div>`;
  }

  function box(el, side, b, small, title) {
    if (!b) { el.innerHTML = ''; return; }
    const old = $('.grid', el), top = old ? old.scrollTop : 0;
    const p = b.most ? clamp(b.weight / b.most * 100, 0, 100) : 0;
    const by = new Map(arr(b.items).map((i) => [i.s, i]));
    let cells = '';
    const bare = st.xel;
    for (let i = 1; i <= b.slots; i++) cells += slot(side, String(i), by.get(String(i)));
    const full = b.weight >= b.most * 0.95 && b.weight > 0 ? 'full' : '';
    el.innerHTML = `<div class="head"><div><div class="t"><small>// ${esc(small)}</small><h2>${esc(title)}</h2></div>` +
      (side === 'me' && st.cash != null ? `<button type="button" class="cash ${sel && sel.side === 'cash' ? 'on' : ''}" data-cash="1" aria-label="Cash" ${st.cash > 0 ? '' : 'disabled'}>${money(st.cash)}</button>` : '') +
      (b.why || b.ground ? '' : (bare ? '<span></span>' : `<button type="button" class="sort" data-sort="${side}">SORT</button>`) + `<div class="kg ${full}">${kg(b.weight)} / ${kg(b.most)} KG</div>`) +
      `</div><div class="bar ${full}"><i style="width:${p}%"></i></div></div>` +
      (b.why ? `<div class="shut">${esc(b.why)}</div>` : `<div class="scroll"><div class="grid">${cells}</div><div class="thumb"></div></div>`);
    const g = $('.grid', el);
    if (g) { g.scrollTop = top; g.onscroll = () => thumb(el); thumb(el); }
  }
  function thumb(el) {
    const g = $('.grid', el), t = $('.thumb', el);
    if (!g || !t) return;
    const more = g.scrollHeight > g.clientHeight + 1;
    t.hidden = !more;
    if (more) { t.style.height = g.clientHeight / g.scrollHeight * g.clientHeight + 'px'; t.style.top = g.scrollTop / g.scrollHeight * g.clientHeight + 'px'; }
  }

  /* ------------------------------------------------------------- draw */
  function drawBody() {
    const b = st.body || {}, bl = b.bleeding && !Array.isArray(b.bleeding) ? b.bleeding : {};
    let imgs = '<img src="art/body/body.webp" alt="" draggable="false">';
    const hurt = [];
    for (const p of Object.keys(PARTS)) {
      const v = b[p] == null ? 100 : b[p];
      if (v < 75 || bl[p]) imgs += `<img src="art/body/${p}.webp" alt="" draggable="false" class="${bl[p] ? 'bleeds' : ''}" style="opacity:${bl[p] ? 1 : 0.85}">`;
      if (v < 70 || bl[p]) hurt.push([p, v, bl[p]]);
    }
    $('#body').innerHTML = imgs;
    const AT = { head: [282, 14], torso: [196, 168], left_arm: [286, 279], right_arm: [96, 279], left_leg: [298, 408], right_leg: [96, 408] };
    hurt.sort((x, y) => (y[2] ? 1 : 0) - (x[2] ? 1 : 0) || x[1] - y[1]);
    $('#marks').innerHTML = page !== 'inventory' ? '' : hurt.slice(0, 3).map(([p, v, x]) =>
      `<div class="mark" style="left:${AT[p][0]}px;top:${AT[p][1]}px">${PARTS[p]}<em>${x ? 'Bleeding' : v + '%'}</em></div>`).join('');
    $('#hurtdot').hidden = !hurt.length;
  }

  function drawVitals() {
    const b = st.body || {}, bl = b.bleeding && !Array.isArray(b.bleeding) ? b.bleeding : {};
    const AT = { head: [348, 10], torso: [0, 120], right_arm: [0, 240], left_arm: [348, 240], right_leg: [0, 400], left_leg: [348, 400] };
    let h = '';
    for (const p of Object.keys(PARTS)) {
      const v = b[p] == null ? 100 : b[p];
      h += `<div class="part ${v < 40 || bl[p] ? 'bad' : v < 75 ? 'mid' : ''}" style="left:${AT[p][0]}px;top:${AT[p][1]}px"><b><span>${PARTS[p]}</span><span>${v}%</span></b><div class="bar"><i style="width:${v}%"></i></div><em>${bl[p] ? 'Bleeding' : v < 40 ? 'Badly hurt' : v < 75 ? 'Hurt' : v < 100 ? 'Bruised' : 'Fine'}</em></div>`;
    }
    const v = (t, n, c) => `<div class="v" style="--a:var(--${c})"><b><span>${t}</span><span>${n == null ? '-' : n + '%'}</span></b><div class="bar"><i style="width:${n || 0}%"></i></div></div>`;
    h += `<div class="whole">${v('HEALTH', st.health, st.health != null && st.health < 35 ? 'rose' : 'teal')}${v('ARMOR', st.armour, 'rare')}</div>`;
    const any = Object.keys(PARTS).some((p) => bl[p]);
    h += `<div class="tip">${any ? 'You are bleeding. Stop it before it drains you.' : ''}</div>`;
    $('#vitals').innerHTML = h;
  }

  function have(n) {
    if (n === 'cash' && st.cash != null) return st.cash;
    let c = 0;
    for (const b of [st.me, st.bag]) if (b) for (const i of arr(b.items)) if (i.n === n) c += i.c;
    return c;
  }
  function drawCraft() {
    const top = $('#craft').scrollTop;
    const here = arr(st.here);
    $('#craft').innerHTML = recipes.map((r, i) => {
      const needs = Object.entries(r.n || {});
      const no = r.i || i + 1; // its number on the server
      const near = !r.at || here.includes(no);
      const ok = near && !job && needs.every(([n, c]) => have(n) >= c);
      return `<div class="rec"><div class="slot item" style="--r:var(--${rar(r.m)})">${inner({ n: r.m, c: r.c })}</div><div class="mk"><h3>${esc(def(r.m).l)}<small>${r.s} s${r.at ? ' · ' + esc(r.at === true ? 'at its place' : r.at) : ''}</small></h3><div class="needs">` +
        needs.map(([n, c]) => `<span class="${have(n) >= c ? '' : 'no'}">${esc(def(n).l)} ${have(n)}/${c}</span>`).join('') +
        `</div></div><button type="button" class="btn main" data-craft="${no}" ${ok ? '' : 'disabled'}>MAKE</button></div>`;
    }).join('') || '<div class="shut">Nothing to make on this server.</div>';
    $('#craft').scrollTop = top;
  }

  function drawCard() {
    const el = $('#card');
    const it = sel && itemAt(sel.side, sel.slot);
    if (!it || (sel.n && sel.n !== it.n)) { sel = null; people = null; el.innerHTML = '<div class="none">Pick something to look at it.</div>'; return; }
    const d = def(it.n);
    const most = it.c;
    const n = clamp(amount == null ? most : amount, 1, most);
    const other = sel.side === 'other', isCash = sel.side === 'cash';
    const worn = d.g && sel.slot === d.g;
    const use = it.on ? 'Put away' : d.x || !d.g ? 'Use' : worn ? 'Take off' : 'Wear';
    const each = d.w ? (it.c > 1 ? wt(d.w) + ' each' : wt(weight(it))) : 'nothing';
    el.innerHTML = `<div class="top" style="--r:var(--${rar(it.n)})"><div class="pic">${pic(it.n)}</div><div class="facts"><small>${rar(it.n)}</small><h2>${esc(label(it))}</h2><p>${esc(it.i || d.i || '')}</p>` +
      `<div class="stat"><span>WEIGHT</span>${each}</div>${it.d != null ? `<div class="stat"><span>CONDITION</span>${Math.round(it.d)}%</div>` : `<div class="stat"><span>AMOUNT</span>${isCash ? money(it.c) : d.m ? qty(it) : 'x' + it.c}</div>`}</div></div>` +
      `<div class="amount" ${most < 2 ? 'style="visibility:hidden"' : ''}><span>HOW MANY</span><input type="range" min="1" max="${most}" value="${n}" aria-label="How many" style="--p:${most > 1 ? (n - 1) / (most - 1) * 100 : 100}%"><input type="number" min="1" max="${most}" value="${n}" aria-label="How many"></div>` +
      `<div class="btns">` + (isCash ? '<button type="button" class="btn main" data-do="give">Give</button>' : other
        ? `<button type="button" class="btn main" data-do="take">Take</button><button type="button" class="btn" data-do="split" ${most < 2 ? 'disabled' : ''}>Split</button>`
        : `<button type="button" class="btn main" data-do="use" ${d.u ? '' : 'disabled'}>${use}</button><button type="button" class="btn" data-do="give">Give</button><button type="button" class="btn" data-do="split" ${most < 2 ? 'disabled' : ''}>Split</button><button type="button" class="btn" data-do="drop">Drop</button>`) + '</div>' +
      (people ? `<div class="pick"><small>GIVE ${isCash ? money(n) + ' ' : n > 1 ? n + 'x ' : ''}${esc(label(it).toUpperCase())} TO</small><div class="list">${people.length ? people.map((p) => `<button type="button" class="btn" data-give="${p.id}">${esc(p.name)}</button>`).join('') : '<span class="none">Nobody is close enough.</span>'}</div><div class="btns"><button type="button" class="btn" data-do="back">Back</button></div></div>` : '');
  }
  // XEL keeps no worn things: who they are stands there instead.
  function drawFacts(f) {
    const at = [[0, 8], [0, 150], [0, 292], [392, 8], [392, 150], [392, 292]];
    return [['Cash', f.cash], ['Bank', f.bank], ['Job', f.job, f.grade], ['Hunger', f.hunger, null, 1], ['Thirst', f.thirst, null, 1], ['Armor', st.armour, null, 1]]
      .map(([t, v, sub, bar], i) => (v == null ? '' : `<div class="gear fact" style="left:${at[i][0]}px;top:${at[i][1]}px"><b>${t}</b><strong>${esc(bar ? Math.round(v) + '%' : v)}</strong>${sub ? `<em>${esc(sub)}</em>` : ''}${bar ? `<div class="bar"><i style="width:${clamp(v, 0, 100)}%"></i></div>` : ''}</div>`)).join('');
  }
  function draw() {
    if (!st) return;
    $('#left').classList.toggle('nobag', !st.bag);
    box($('#me'), 'me', st.me, st.me.label, st.name);
    if (st.bag) box($('#bag'), 'bag', st.bag, 'Wearing', st.bag.label);
    else $('#bag').innerHTML = `<div class="nobagtext">${st.solo ? esc(String(conf.look || 'Press %s to use your items. The full inventory needs a newer XEL.').replace('%s', () => String(conf.xel_key || 'i').toUpperCase())) : st.xel ? 'A bag shows here when you open your own pockets.' : 'No bag on. Wear one to carry more.'}</div>`;
    box($('#other'), 'other', st.other, 'Near you', st.other ? st.other.label : '');
    const by = new Map(arr(st.me.items).map((i) => [i.s, i]));
    document.body.classList.toggle('xel', !!st.xel);
    document.body.classList.toggle('solo', !!st.solo);
    const all = pages();
    if (!all.includes(page)) page = all[0] || 'inventory';
    document.querySelectorAll('.tabs button').forEach((b) => { b.hidden = !all.includes(b.dataset.page); b.classList.toggle('on', b.dataset.page === page); });
    $('#nav').hidden = all.length < 2 && page === 'inventory';
    $('#gear').innerHTML = st.xel ? drawFacts(st.facts || {}) : GEAR.map(([k, t, x, y]) => {
      const it = by.get(k);
      const p = k === 'backpack' && st.bag ? `<div class="bar" style="--a:var(--amber)"><i style="width:${clamp(st.bag.weight / st.bag.most * 100, 0, 100)}%"></i></div>`
        : k === 'armor' && st.armour ? `<div class="bar"><i style="width:${st.armour}%"></i></div>` : '';
      return `<div class="gear" style="left:${x}px;top:${y}px"><b>${t}</b>${slot('me', k, it)}${p}</div>`;
    }).join('');
    const keys = arr(conf.hotkeys);
    $('#hot').innerHTML = [1, 2, 3, 4, 5].map((i) => `<div><div class="key ${by.get('h' + i) ? 'on' : ''}"><b>${esc((keys[i - 1] || i).toString().toUpperCase())}</b>HOTKEY</div>${slot('me', 'h' + i, by.get('h' + i))}</div>`).join('');
    const tabs = st.tabs || {}, kind = st.other && st.other.kind;
    const list = st.xel ? [] : tabs.glovebox ? [['glovebox', 'Glovebox']] : [['ground', 'Ground'], ['trunk', 'Trunk'], ['stash', 'Stash']];
    $('#where').innerHTML = list.map(([k, t]) => `<button type="button" data-look="${k}" class="${kind === k ? 'on' : ''}" ${tabs[k] || kind === k ? '' : 'disabled'}>${esc(t)}</button>`).join('');
    const inv = page === 'inventory';
    $('#gear').hidden = $('#hot').hidden = !inv;
    $('#scan').hidden = page === 'crafting';
    $('#vitals').hidden = page !== 'health';
    $('#craft').hidden = page !== 'crafting';
    drawBody();
    if (conf.xel_key && !conf.health) { $('#marks').innerHTML = ''; $('#hurtdot').hidden = true; }
    if (page === 'health') drawVitals();
    if (page === 'crafting') drawCraft();
    drawCard();
    if (drag && drag.on) mark();
  }

  function go(p) {
    page = p;
    document.querySelectorAll('.tabs button').forEach((b) => b.classList.toggle('on', b.dataset.page === p));
    Sound.play('pick');
    draw();
  }
  // With XEL the server can switch two of them off, and without XEL's leave
  // to draw the inventory (`solo`) that one is XEL's.
  function pages() {
    if (!st || !st.xel) return ['inventory', 'health', 'crafting'];
    return [!st.solo && 'inventory', conf.health && 'health', conf.crafting && 'crafting'].filter(Boolean);
  }
  function turn(by) {
    const all = pages();
    if (all.length > 1) go(all[(all.indexOf(page) + by + all.length) % all.length]);
  }

  /* ------------------------------------------------------ open, close */
  function fit() { document.documentElement.style.setProperty('--fit', Math.min(innerWidth / 1600, innerHeight / 900)); }
  addEventListener('resize', fit); fit();
  function open() {
    if (shown) return;
    before.clear();
    shown = true;
    document.body.classList.add('open');
    $('#stage').hidden = false;
    Sound.play('open');
  }
  function shut(tell) {
    if (!shown) return;
    shown = false;
    endDrag();
    sel = null; people = null; amount = null; hover = null; click = null; page = 'inventory';
    $('#find').value = '';
    document.querySelectorAll('.tabs button').forEach((b) => b.classList.toggle('on', b.dataset.page === page));
    if (document.activeElement) document.activeElement.blur();
    document.body.classList.remove('open');
    $('#stage').hidden = true;
    Sound.play('close');
    if (tell) post('close');
  }

  /* ------------------------------------------------------------- drag */
  const at = (x, y) => { const e = document.elementFromPoint(x, y); return e && e.closest('.slot[data-side]'); };
  function allowed(it, from, side, s) {
    const d = def(it.n);
    if (side === 'bag') return !d.b && !(from.side === 'me' && from.slot === 'backpack');
    if (side !== 'me' || /^\d/.test(s)) return true;
    if (s[0] === 'h' && s.length === 2) return !d.b;
    return d.g === s;
  }
  function mark() {
    document.querySelectorAll('.slot[data-side]').forEach((el) => {
      const same = el.dataset.side === drag.side && el.dataset.slot === drag.slot;
      el.classList.toggle('moving', same);
      el.classList.toggle('can', !same && !el.classList.contains('item') && el.dataset.side === 'me' && !/^\d/.test(el.dataset.slot) && allowed(drag.it, drag, 'me', el.dataset.slot));
    });
  }
  function endDrag() {
    if (!drag) return;
    drag = null;
    $('#ghost').hidden = true;
    document.querySelectorAll('.moving,.over,.no,.can').forEach((e) => e.classList.remove('moving', 'over', 'no', 'can'));
  }
  document.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || !shown) return;
    const el = e.target.closest('.slot.item[data-side]');
    if (!el) return;
    const it = itemAt(el.dataset.side, el.dataset.slot);
    if (!it || st.solo) return;
    e.preventDefault();
    if (document.activeElement) document.activeElement.blur();
    drag = { side: el.dataset.side, slot: el.dataset.slot, it, x: e.clientX, y: e.clientY, half: e.ctrlKey, shift: e.shiftKey, on: false };
  });
  document.addEventListener('pointermove', (e) => {
    if (!drag) { const el = shown && e.target.closest ? e.target.closest('.slot.item[data-side]') : null; hover = el ? { side: el.dataset.side, slot: el.dataset.slot } : null; return; }
    const g = $('#ghost');
    if (!drag.on) {
      if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 6) return;
      drag.on = true;
      drag.half = e.ctrlKey || drag.half;
      const c = drag.half ? Math.max(1, Math.floor(drag.it.c / 2)) : drag.it.c;
      drag.count = c;
      g.innerHTML = `<div class="slot item sel" style="--r:var(--${rar(drag.it.n)})">${inner({ ...drag.it, c })}</div>`;
      g.hidden = false;
      mark();
      Sound.play('pick');
    }
    const f = Math.min(innerWidth / 1600, innerHeight / 900);
    g.style.transform = `translate(${e.clientX - 44 * f}px,${e.clientY - 44 * f}px) scale(${f}) rotate(-3deg)`;
    document.querySelectorAll('.over,.no').forEach((x) => x.classList.remove('over', 'no'));
    const el = at(e.clientX, e.clientY);
    if (el && !(el.dataset.side === drag.side && el.dataset.slot === drag.slot)) el.classList.add(allowed(drag.it, drag, el.dataset.side, el.dataset.slot) ? 'over' : 'no');
  });
  document.addEventListener('pointerup', (e) => {
    if (!drag) return;
    const d = drag, el = d.on ? at(e.clientX, e.clientY) : null;
    endDrag();
    if (!d.on) {
      if (d.shift) { act('quick', d.side, d.slot); Sound.play('put'); return; }
      const again = sel && sel.side === d.side && sel.slot === d.slot;
      sel = { side: d.side, slot: d.slot, n: d.it.n };
      if (!again) { amount = null; people = null; }
      Sound.play('pick');
      draw();
      twice(d);
      return;
    }
    if (el) {
      if (el.dataset.side === d.side && el.dataset.slot === d.slot) return;
      if (!allowed(d.it, d, el.dataset.side, el.dataset.slot)) return Sound.play('err');
      act('move', d.side, d.slot, el.dataset.side, el.dataset.slot, d.count);
      if (d.count === d.it.c) sel = { side: el.dataset.side, slot: el.dataset.slot, n: d.it.n };
      amount = null;
      Sound.play('put');
    }
  });
  addEventListener('blur', endDrag);
  // Two quick clicks on one item, counted here: the first one draws the slot
  // anew, so the browser never sees two clicks on the same thing.
  let click = null;
  function twice(d) {
    const t = performance.now(), key = d.side + '/' + d.slot + '/' + d.it.n;
    if (!click || click.key !== key || t - click.at > 450) { click = { key, at: t }; return; }
    click = null;
    if (d.side === 'other') act('quick', 'other', d.slot);
    else act('use', d.side, d.slot);
  }
  document.addEventListener('contextmenu', (e) => e.preventDefault());

  /* ----------------------------------------------------------- clicks */
  document.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    const d = b.dataset;
    if (d.shut) return shut(true);
    if (d.page) return go(d.page);
    if (d.sort) { Sound.play('put'); return act('sort', d.sort); }
    if (d.look) { Sound.play('pick'); if (sel && sel.side === 'other') sel = null; return act('look', d.look); }
    if (d.craft) return act('craft', Number(d.craft));
    if (d.cash) { sel = { side: 'cash', slot: 'cash', n: 'cash' }; amount = Math.min(100, st.cash); people = null; Sound.play('pick'); return draw(); }
    const it = sel && itemAt(sel.side, sel.slot);
    if (!it) return;
    const n = clamp(amount == null ? it.c : amount, 1, it.c);
    if (d.give) { if (sel.side === 'cash') act('cash', n, Number(d.give)); else act('give', sel.side, sel.slot, n, Number(d.give)); people = null; amount = null; return drawCard(); }
    if (d.do === 'use') act('use', sel.side, sel.slot);
    else if (d.do === 'take') { act('quick', sel.side, sel.slot); Sound.play('put'); }
    else if (d.do === 'drop') { act('drop', sel.side, sel.slot, n); amount = null; Sound.play('put'); }
    else if (d.do === 'split') { act('split', sel.side, sel.slot, n >= it.c ? Math.floor(it.c / 2) : n); amount = null; Sound.play('put'); }
    else if (d.do === 'give') act('people');
    else if (d.do === 'back') { people = null; drawCard(); }
  });
  $('#card').addEventListener('input', (e) => {
    const it = sel && itemAt(sel.side, sel.slot);
    if (!it) return;
    const n = clamp(Math.floor(Number(e.target.value) || 1), 1, it.c);
    amount = n;
    const [r, t] = $('#card').querySelectorAll('.amount input');
    if (e.target !== r) r.value = n;
    if (e.target !== t) t.value = n;
    r.style.setProperty('--p', (it.c > 1 ? (n - 1) / (it.c - 1) * 100 : 100) + '%');
  });
  $('#find').addEventListener('input', draw);

  document.addEventListener('keydown', (e) => {
    if (!shown) return;
    const k = e.key.toLowerCase();
    if (k === 'escape' || k === conf.open_key || (k === conf.xel_key && e.target.type !== 'text' && e.target.type !== 'number')) { e.preventDefault(); return shut(true); }
    if (e.target.tagName === 'INPUT' && e.target.type !== 'range') return;
    if (k === 'tab') { e.preventDefault(); return shut(true); }
    if (k === 'q') return turn(-1);
    if (k === 'e') return turn(1);
    const spot = hover || sel;
    if (/^[1-5]$/.test(k) && !st.solo && spot && spot.side !== 'cash' && !drag && itemAt(spot.side, spot.slot)) { act('move', spot.side, spot.slot, 'me', 'h' + k); Sound.play('put'); }
  });

  /* ------------------------------------------------ over the game */
  function toast(kind, text) {
    if (!text) return;
    const el = document.createElement('div');
    el.className = 'toast ' + (kind === 'ok' ? 'ok' : '');
    el.textContent = text;
    $('#toasts').append(el);
    while ($('#toasts').children.length > 4) $('#toasts').firstChild.remove();
    Sound.play(kind === 'ok' ? 'ok' : 'err');
    setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 320); }, 2800);
  }
  let job = null;
  function progress(text, ms) {
    const el = $('#job');
    clearTimeout(job);
    job = null;
    el.hidden = !ms;
    if (ms) {
      $('span', el).textContent = text || '';
      $('i', el).animate([{ width: '0%' }, { width: '100%' }], { duration: ms, fill: 'forwards' });
      job = setTimeout(() => progress(), ms + 1500);
    }
    if (shown && page === 'crafting') drawCraft();
  }
  let peekT = 0;
  function peek(index, list) {
    if (shown) return;
    const el = $('#peek');
    el.innerHTML = arr(list).map((it, i) => (it ? `<div class="slot item ${i + 1 === index ? 'sel' : ''}" style="--r:var(--${rar(it.n)})">${inner(it)}</div>` : '<div class="slot"></div>')).join('');
    el.classList.add('on');
    clearTimeout(peekT);
    peekT = setTimeout(() => el.classList.remove('on'), 1600);
  }

  /* --------------------------------------------------------- messages */
  const VARS = { main: '--teal', bag: '--amber', hurt: '--rose', common: '--common', uncommon: '--uncommon', rare: '--rare', epic: '--epic', legendary: '--legendary' };
  function take(m) {
    if (!m || typeof m !== 'object') return;
    if (m.type === 'config') {
      conf = { open_key: String(m.open_key || 'f2').toLowerCase(), hotkeys: arr(m.hotkeys), health: !!m.health, crafting: !!m.crafting, look: m.look, xel_key: m.xel ? String(m.xel_key || 'i').toLowerCase() : null };
      for (const [k, v] of Object.entries(m.colours || {})) if (VARS[k] && /^#[0-9a-f]{3,8}$/i.test(v)) document.documentElement.style.setProperty(VARS[k], v);
    } else if (m.type === 'items') {
      if (m.first) defs.clear();
      for (const d of arr(m.list)) defs.set(d.n, d);
      if (shown) draw();
    } else if (m.type === 'recipes') {
      recipes = arr(m.list);
      if (shown) draw();
    } else if (m.type === 'state') {
      st = m;
      if (m.open) open();
      if (shown) draw();
    } else if (m.type === 'close') shut(false);
    else if (m.type === 'toast') toast(m.kind, m.text);
    else if (m.type === 'people') { people = arr(m.list); if (shown) drawCard(); }
    else if (m.type === 'hot') peek(m.index, m.list);
    else if (m.type === 'progress') progress(m.label, m.ms);
    else if (m.type === 'bleed') { const b = $('#blood'); b.classList.remove('on'); void b.offsetWidth; b.classList.add('on'); }
  }
  addEventListener('message', (e) => take(e.data));

  /* ------------------------------------------------------------- demo
   * index.html?demo=1 opens the page in a browser with made-up things,
   * for trying colours and pictures without the game. */
  function demoPost(name, data) {
    if (name === 'close') { setTimeout(demo, 900); return {}; }
    const [a, b, c, d, n] = data.args || [];
    const cut = (s, k) => { const x = sideBox(s); x.items = arr(x.items).filter((i) => i.s !== k); };
    const redo = () => {
      for (const x of [st.me, st.bag, st.other]) if (x) x.weight = x.items.reduce((t, i) => t + def(i.n).w * i.c, 0);
      take({ ...st, type: 'state' });
    };
    if (data.action === 'move') {
      const it = itemAt(a, b), to = itemAt(c, d);
      if (!it) return {};
      const m = n || it.c;
      if (to && to.n === it.n && def(it.n).s > 1) { to.c += m; it.c -= m; if (!it.c) cut(a, b); }
      else if (to) { cut(a, b); cut(c, d); sideBox(c).items.push({ ...it, s: d }); sideBox(a).items.push({ ...to, s: b }); }
      else { if (m < it.c) it.c -= m; else cut(a, b); sideBox(c).items.push({ ...it, s: d, c: m }); }
      redo();
    } else if (data.action === 'people') take({ type: 'people', list: [{ id: 2, name: 'Vex' }, { id: 3, name: 'Marlow' }] });
    else if (data.action === 'use') take({ type: 'progress', label: 'Bandaging', ms: 3000 });
    else if (data.action === 'look') { st.other.kind = a; st.other.label = a; redo(); }
    else toast('ok', data.action);
    return {};
  }
  function demo() {
    document.body.classList.add('demo');
    const I = (n, l, w, s, r, x) => ({ n, l, w, s, a: n, r, ...x });
    take({ type: 'items', first: true, list: [
      I('cash', 'Cash', 0, 1e6, 'common', { m: true }), I('id', 'ID card', 10, 1, 'common'), I('bandage', 'Bandage', 80, 10, 'uncommon', { u: true, x: true, i: 'Stops bleeding.' }),
      I('water', 'Water', 500, 10, 'common', { u: true, x: true }), I('burger', 'Burger', 350, 10, 'common', { u: true, x: true }), I('key', 'Car keys', 60, 1, 'common'),
      I('lockpick', 'Lockpick', 60, 10, 'uncommon', { a: 'pick' }), I('pistol_ammo', 'Pistol ammo', 200, 20, 'uncommon', { a: 'ammo', u: true, x: true }), I('repairkit', 'Repair kit', 2500, 1, 'rare', { a: 'kit' }),
      I('scrap', 'Scrap', 1000, 20, 'common'), I('rifle', 'Rifle', 3800, 1, 'epic', { u: true, x: true }), I('radio', 'Radio', 400, 1, 'rare', { g: 'radio', u: true }), I('phone', 'Phone', 190, 1, 'common', { g: 'phone', u: true }),
      I('duffel', 'Duffel bag', 900, 1, 'uncommon', { g: 'backpack', b: true, u: true }), I('mask', 'Mask', 80, 1, 'common', { g: 'mask', u: true }), I('vest', 'Armor', 5000, 1, 'rare', { g: 'armor', u: true, x: true }),
      I('pistol', 'Pistol', 1000, 1, 'uncommon', { u: true, x: true }), I('knife', 'Knife', 300, 1, 'common', { u: true, x: true })] });
    take({ type: 'recipes', list: [{ m: 'bandage', c: 2, s: 5, n: { water: 1, scrap: 1 } }, { m: 'lockpick', c: 2, s: 6, n: { scrap: 2 } }, { m: 'repairkit', c: 1, s: 12, n: { scrap: 5, lockpick: 1 } }] });
    const L = (...x) => x.map(([s, n, c = 1, o]) => ({ s, n, c, ...o }));
    take({ type: 'config', open_key: 'f2', hotkeys: ['1', '2', '3', '4', '5'] });
    take({ type: 'state', open: true, name: 'BlckPhantom', health: 74, armour: 72, tabs: { ground: true, trunk: true, stash: 'Lockup' },
      me: { label: 'Pockets', slots: 15, most: 30000, weight: 10320, items: L(['1', 'cash', 1240], ['2', 'id'], ['3', 'bandage', 5], ['4', 'water', 3], ['5', 'burger', 2], ['6', 'key'], ['7', 'lockpick', 4], ['phone', 'phone'], ['backpack', 'duffel'], ['mask', 'mask'], ['armor', 'vest', 1, { d: 72 }], ['h1', 'pistol'], ['h2', 'knife'], ['h3', 'bandage', 2]) },
      bag: { label: 'Duffel bag', slots: 15, most: 20000, weight: 9900, items: L(['1', 'pistol_ammo', 8], ['2', 'repairkit'], ['3', 'scrap', 2], ['4', 'rifle']) },
      other: { kind: 'ground', label: 'Ground', slots: 15, most: 50000, weight: 2900, items: L(['1', 'scrap', 2], ['2', 'radio'], ['3', 'water']) },
      body: { head: 100, torso: 88, left_arm: 42, right_arm: 100, left_leg: 71, right_leg: 100, bleeding: { left_arm: true } } });
    sel = { side: 'me', slot: '3', n: 'bandage' };
    draw();
  }
  if (DEMO) demo();
})();
