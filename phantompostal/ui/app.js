/* Phantom Postal page: HUD, zone banner, nearest card and the map editor.
 * Created by BlckPhantom */
(() => {
  'use strict';
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const DEMO = new URLSearchParams(location.search).get('demo');
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  // The game sends an empty list as {}, so anything that should be a list goes through this.
  const arr = (v) => (Array.isArray(v) ? v : []);
  const ICON = (id) => `<svg><use href="#${id}"/></svg>`;
  const km = (m) => (m >= 1000 ? (m / 1000).toFixed(m % 1000 ? 1 : 0) + ' km' : Math.round(m) + ' m');

  const ZC = [null, '#2ee6c8', '#7dd8ff', '#8b7bff', '#ff7ac6', '#ffc25c', '#a6f06a', '#ff8a65', '#45c7ff', '#f5e05a', '#5ef0a8', '#ff5d7d', '#b58cff'];
  const zc = (i) => ZC[i] || '#9aa6ae';

  async function post(name, data = {}) {
    if (DEMO) return demoPost(name, data);
    try {
      const r = await fetch('/' + name, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
      return await r.json().catch(() => ({}));
    } catch (e) { return {}; }
  }
  const act = (action, ...args) => post('editor', { action, args });

  /* ------------------------------------------------------------ sound */
  const Sound = {
    ctx: null,
    tone(f, dur, vol = 0.07, to = null, at = 0) {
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
    play(kind) {
      if (kind === 'tick') this.tone(1800, 0.04, 0.03);
      else if (kind === 'ok') { this.tone(880, 0.09, 0.06); this.tone(1320, 0.12, 0.05, null, 0.07); }
      else if (kind === 'err') this.tone(220, 0.2, 0.07, 150);
      else if (kind === 'drop') { this.tone(600, 0.08, 0.06, 900); this.tone(1200, 0.1, 0.04, null, 0.06); }
      else if (kind === 'zone') { this.tone(523, 0.22, 0.05); this.tone(784, 0.3, 0.04, null, 0.1); }
    },
  };

  /* ------------------------------------------------------------ toasts */
  const recent = new Map();
  function toast(kind, text, ms = 3200) {
    if (!text) return;
    const k = kind + '|' + text;
    if (recent.has(k) && Date.now() - recent.get(k) < 1500) return;
    recent.set(k, Date.now());
    const el = document.createElement('div');
    el.className = 'toast ' + (kind === 'error' ? 'error' : '');
    el.textContent = text;
    $('#toasts').appendChild(el);
    while ($('#toasts').children.length > 4) $('#toasts').firstChild.remove();
    setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 380); }, ms);
  }

  /* ------------------------------------------------------------ layout */
  function layout(rect) {
    const r = Array.isArray(rect) ? rect : [0, 0, 1, 1];
    const s = document.documentElement.style;
    s.setProperty('--l', r[0]); s.setProperty('--t', r[1]); s.setProperty('--w', r[2]); s.setProperty('--h', r[3]);
  }

  /* ------------------------------------------------------------ HUD: radar and plate */
  let T = {};
  const hudState = { code: null, near: [], range: 350, accent: '#2ee6c8' };
  const radar = $('#radar');
  const rctx = radar.getContext('2d');

  // North-up: world x is east, world y is north, so a postal dy north is up the screen.
  function drawRadar() {
    const S = radar.width, c = S / 2, R = c - 4;
    const st = hudState, acc = st.accent;
    rctx.clearRect(0, 0, S, S);
    rctx.save();
    rctx.translate(c, c);
    // Range rings and the cross
    rctx.strokeStyle = acc; rctx.lineWidth = 1;
    for (const f of [1 / 3, 2 / 3, 1]) { rctx.globalAlpha = f === 1 ? 0.35 : 0.14; rctx.beginPath(); rctx.arc(0, 0, R * f, 0, Math.PI * 2); rctx.stroke(); }
    rctx.globalAlpha = 0.12;
    rctx.beginPath(); rctx.moveTo(-R, 0); rctx.lineTo(R, 0); rctx.moveTo(0, -R); rctx.lineTo(0, R); rctx.stroke();
    // Compass ticks on the rim
    rctx.globalAlpha = 0.5;
    for (let i = 0; i < 36; i++) {
      const a = i / 36 * Math.PI * 2, l = i % 9 === 0 ? 9 : 4;
      rctx.beginPath(); rctx.moveTo(Math.sin(a) * R, -Math.cos(a) * R); rctx.lineTo(Math.sin(a) * (R - l), -Math.cos(a) * (R - l)); rctx.stroke();
    }
    rctx.globalAlpha = 1;
    const k = R / (st.range || 350);
    let best = null;
    for (const n of st.near) {
      const d = Math.hypot(n[0], n[1]);
      if (!best || d < best.d) best = { n, d };
    }
    for (const n of st.near) {
      let x = n[0] * k, y = -n[1] * k;
      const d = Math.hypot(x, y);
      const edge = d > R - 6;
      if (edge) { x *= (R - 6) / d; y *= (R - 6) / d; }
      const col = n[3] ? zc(n[3]) : acc;
      const isBest = best && n === best.n;
      rctx.fillStyle = col;
      rctx.shadowColor = col; rctx.shadowBlur = isBest ? 12 : 5;
      rctx.globalAlpha = edge ? 0.45 : isBest ? 1 : 0.75;
      rctx.save(); rctx.translate(x, y); rctx.rotate(Math.PI / 4);
      const s = isBest ? 7 : 4.5;
      rctx.fillRect(-s / 2, -s / 2, s, s);
      rctx.restore();
      if (isBest) {
        rctx.shadowBlur = 0; rctx.globalAlpha = 1;
        rctx.strokeStyle = col; rctx.lineWidth = 1.5;
        rctx.beginPath(); rctx.arc(x, y, 9, 0, Math.PI * 2); rctx.stroke();
        rctx.setLineDash([3, 4]); rctx.globalAlpha = 0.5;
        rctx.beginPath(); rctx.moveTo(0, 0); rctx.lineTo(x, y); rctx.stroke(); rctx.setLineDash([]);
        rctx.globalAlpha = 1;
        rctx.font = '800 15px Consolas, monospace';
        rctx.fillStyle = '#fff'; rctx.textAlign = x > 30 ? 'right' : 'left'; rctx.textBaseline = 'middle';
        rctx.shadowColor = '#000'; rctx.shadowBlur = 4;
        rctx.fillText(n[2], x + (x > 30 ? -13 : 13), y);
      }
    }
    rctx.restore();
  }

  function hud(m) {
    const el = $('#hud');
    if (!m.visible) { el.classList.remove('on'); return; }
    if (m.text) T = Object.assign(T, m.text);
    const target = !!m.target;
    const zone = m.color ? zc(m.color) : null;
    const acc = target ? '#ffb547' : (zone || '#2ee6c8');
    hudState.accent = acc;
    el.classList.toggle('target', target);
    el.style.setProperty('--accent', acc);
    el.style.setProperty('--zone', zone || acc);
    $('#h-label').textContent = target ? (T.target || 'TARGET') : (T.postal || 'POSTAL');
    $('#h-zone').textContent = m.zone || '';
    const code = $('#h-code');
    const text = m.code != null ? String(m.code) : '---';
    if (code.dataset.code !== text) {
      code.textContent = text; code.dataset.code = text;
      if (hudState.code != null && m.code != null) { code.classList.remove('flip'); void code.offsetWidth; code.classList.add('flip'); }
      hudState.code = m.code;
    }
    const d = m.distance;
    $('#h-dist').textContent = m.code != null && d != null ? km(d) : (T.no_map || 'NO MAP YET');
    // A full bar is right on top of it; empty at the radar's edge.
    $('#h-bar').style.width = (m.code != null && d != null ? clamp(1 - d / (m.range || 350), 0.04, 1) * 100 : 0) + '%';
    const dir = $('#h-dir');
    dir.textContent = m.dir || '';
    dir.hidden = !m.dir;
    $('#h-me').style.transform = `rotate(${-(m.heading || 0)}deg)`;
    hudState.near = arr(m.near);
    hudState.range = m.range || 350;
    drawRadar();
    el.classList.add('on');
  }

  /* ------------------------------------------------------------ banner and card */
  function banner(m) {
    const el = $('#banner');
    el.style.setProperty('--zc', zc(m.color));
    $('#b-title').textContent = m.title || 'Entering';
    const name = String(m.name || '');
    const b = $('#b-name');
    b.dataset.t = name;
    el.classList.remove('show'); void el.offsetWidth; el.classList.add('show');
    // Decode the name in, letter by letter, from scrambled glyphs.
    const glyphs = '#%&@$/\\<>=+*0123456789';
    let i = 0;
    clearInterval(banner.t);
    banner.t = setInterval(() => {
      i += 0.6;
      b.textContent = name.split('').map((ch, j) => (j < i || ch === ' ' ? ch : glyphs[(Math.random() * glyphs.length) | 0])).join('');
      if (i >= name.length) { clearInterval(banner.t); b.textContent = name; }
    }, 28);
    Sound.play('zone');
  }

  const DIRS = { N: 0, NE: 45, E: 90, SE: 135, S: 180, SW: 225, W: 270, NW: 315 };
  let cardTimer = null;
  function card(m) {
    const el = $('#card');
    el.style.setProperty('--zc', m.color ? zc(m.color) : '#2ee6c8');
    $('#c-title').textContent = m.title || 'Nearest postal';
    $('#c-code').textContent = m.code;
    $('#c-dist').textContent = km(m.distance || 0);
    const dir = String(m.dir || 'N');
    const short = dir.length > 2 ? dir.replace(/north/g, 'N').replace(/south/g, 'S').replace(/east/g, 'E').replace(/west/g, 'W').toUpperCase() : dir;
    $('#c-dir').textContent = short;
    $('#c-arrow').style.transform = `rotate(${DIRS[short] || 0}deg)`;
    $('#c-zone').textContent = m.zone || '';
    $('#c-zone').hidden = !m.zone;
    $('#c-street').textContent = m.street ? m.street + (m.cross ? ' / ' + m.cross : '') : '';
    $('#c-street').hidden = !m.street;
    el.classList.remove('show'); void el.offsetWidth; el.classList.add('show');
    const inner = el.querySelector('.in'); inner.style.animation = 'none'; void inner.offsetWidth; inner.style.animation = '';
    clearTimeout(cardTimer);
    cardTimer = setTimeout(() => el.classList.remove('show'), 6000);
    Sound.play('ok');
  }

  /* ------------------------------------------------------------ editor state */
  const ed = {
    open: false, data: null, postals: [], byCode: new Map(), zones: new Map(), blips: [], heat: [],
    sel: new Set(), blipSel: null, zoneSel: null, tool: 'select', tab: 'postals',
    view: { cx: 0, cy: 0, s: 0.12 }, me: null, layers: { picture: true, zones: true, codes: true, blips: true, heat: false },
    drive: false, flash: new Map(), blipDraft: null, pickBlip: false, sweeping: false, fitted: false, caps: {},
  };
  const canvas = $('#map');
  const ctx = canvas.getContext('2d');
  let W = 0, H = 0, DPR = 1, dirty = true;

  function load(data) {
    ed.data = data;
    ed.postals = arr(data.postals).map((p) => ({ code: p[0], x: p[1], y: p[2], z: p[3], zone: p[4] || 0, street: p[5] || '' }));
    ed.byCode = new Map(ed.postals.map((p) => [p.code, p]));
    ed.zones = new Map(arr(data.zones).map((z) => [z[0], { id: z[0], name: z[1], color: z[2] }]));
    ed.blips = arr(data.blips);
    ed.heat = arr(data.heat);
    for (const c of [...ed.sel]) if (!ed.byCode.has(c)) ed.sel.delete(c);
    if (ed.zoneSel && !ed.zones.has(ed.zoneSel)) ed.zoneSel = null;
    if (ed.blipSel && !ed.blips.some((b) => b.id === ed.blipSel)) { ed.blipSel = null; ed.blipDraft = null; }
    hulls = null;
    const mi = data.settings && data.settings.map_image;
    pic.saved = mi && typeof mi === 'object' && isFinite(mi.x0) && isFinite(mi.y0) && mi.m > 0 ? { x0: mi.x0, y0: mi.y0, m: mi.m } : null;
    if (!pic.edit) pic.place = pic.saved ? Object.assign({}, pic.saved) : null;
    renderAll();
  }

  /* ------------------------------------------------------------ the owner's map picture */
  // Not shipped: an owner puts their own picture at ui/map.jpg. It sits in the world
  // by its top-left pixel (x0, y0) and metres per pixel (m), north up.
  const pic = { img: null, w: 0, h: 0, saved: null, place: null, edit: false, pins: [], awaiting: null, alpha: 0.6 };
  try { const a = parseFloat(localStorage.getItem('phantompostal.pic')); if (a >= 0.1 && a <= 1) pic.alpha = a; } catch (e) { /* no storage */ }
  function usePicture(img) {
    pic.img = img; pic.w = img.naturalWidth || img.width; pic.h = img.naturalHeight || img.height;
    $('#tool-pic').hidden = false; $('#layer-pic').hidden = false;
    renderPicture(); dirty = true;
  }
  function findPicture(names) {
    if (!names.length) return;
    const im = new Image();
    im.onload = () => usePicture(im);
    im.onerror = () => findPicture(names.slice(1));
    im.src = names[0];
  }
  // Until it's lined up: spread over the postals, or the view.
  function placement() {
    if (pic.place) return pic.place;
    let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
    for (const p of ed.postals) { a = Math.min(a, p.x); b = Math.min(b, p.y); c = Math.max(c, p.x); d = Math.max(d, p.y); }
    const cx = isFinite(a) ? (a + c) / 2 : ed.view.cx, cy = isFinite(a) ? (b + d) / 2 : ed.view.cy;
    const m = Math.max(isFinite(a) ? (c - a) * 1.3 : 0, 4000) / pic.w;
    return { x0: cx - pic.w * m / 2, y0: cy + pic.h * m / 2, m };
  }
  const toPixel = (P, x, y) => [(x - P.x0) / P.m, (P.y0 - y) / P.m];
  function renderPicture() {
    const has = !!pic.img;
    $('#pic-tools').hidden = !has;
    $('#pic-text').hidden = has;
    $('#pic-state').textContent = !has ? 'none' : pic.edit ? 'not saved' : pic.saved ? 'lined up' : 'not lined up';
    setRange($('#pic-a'), Math.round(pic.alpha * 100));
    $('#pic-save').disabled = !pic.edit;
    $('#pic-pin span').textContent = pic.awaiting ? 'Now click it on the picture' : pic.pins.length === 1 ? 'Pin the second spot' : 'Pin where I stand';
  }
  // A spot in the world and the same spot on the picture.
  function pinAt(sx, sy) {
    const P = placement();
    const [wx, wy] = toWorld(sx, sy);
    const [px, py] = toPixel(P, wx, wy);
    if (px < 0 || py < 0 || px > pic.w || py > pic.h) { toast('error', 'Click on the picture.'); Sound.play('err'); return; }
    pic.pins.push({ wx: pic.awaiting.wx, wy: pic.awaiting.wy, px, py });
    pic.awaiting = null;
    if (pic.pins.length === 1) {
      toast('ok', 'First spot pinned. Go to a second spot far from it (close the editor to walk), and pin that.', 6000);
      Sound.play('drop');
    } else {
      const [a, b] = pic.pins;
      const dp = Math.hypot(b.px - a.px, b.py - a.py), dw = Math.hypot(b.wx - a.wx, b.wy - a.wy);
      if (dp < 40 || dw < 150) {
        pic.pins.pop();
        toast('error', 'Those two spots are too close. Pick one further away.'); Sound.play('err');
      } else {
        const m = dw / dp;
        // The picture is north up, so the two lines should point the same way.
        const turn = Math.abs(((Math.atan2(b.wy - a.wy, b.wx - a.wx) - Math.atan2(a.py - b.py, b.px - a.px)) * 180 / Math.PI + 540) % 360 - 180);
        if (turn > 15) toast('error', 'The spots don\'t agree by ' + Math.round(turn) + '°: check they match, or that the picture has north up.', 6000);
        pic.place = { x0: (a.wx - a.px * m + b.wx - b.px * m) / 2, y0: (a.wy + a.py * m + b.wy + b.py * m) / 2, m };
        pic.pins = []; pic.edit = false;
        act('map_image', pic.place);
      }
    }
    renderPicture(); dirty = true;
  }

  /* ------------------------------------------------------------ the map */
  const toScreen = (x, y) => [(x - ed.view.cx) * ed.view.s + W / 2, H / 2 - (y - ed.view.cy) * ed.view.s];
  const toWorld = (sx, sy) => [(sx - W / 2) / ed.view.s + ed.view.cx, (H / 2 - sy) / ed.view.s + ed.view.cy];

  function resize() {
    const r = canvas.getBoundingClientRect();
    DPR = window.devicePixelRatio || 1;
    W = r.width; H = r.height;
    canvas.width = Math.max(1, W * DPR); canvas.height = Math.max(1, H * DPR);
    dirty = true;
  }

  function hull(pts) {
    if (pts.length < 3) return pts.slice();
    const p = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    const lo = [], up = [];
    for (const q of p) { while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
    for (const q of p.reverse()) { while (up.length >= 2 && cross(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q); }
    return lo.slice(0, -1).concat(up.slice(0, -1));
  }
  let hulls = null;
  function zoneHulls() {
    if (hulls) return hulls;
    const by = new Map();
    for (const p of ed.postals) if (p.zone && ed.zones.has(p.zone)) { if (!by.has(p.zone)) by.set(p.zone, []); by.get(p.zone).push([p.x, p.y]); }
    hulls = [...by].map(([id, pts]) => {
      const cx = pts.reduce((a, q) => a + q[0], 0) / pts.length, cy = pts.reduce((a, q) => a + q[1], 0) / pts.length;
      return { id, pts: hull(pts), cx, cy, n: pts.length };
    });
    return hulls;
  }

  function gridStep() {
    for (const st of [25, 50, 100, 250, 500, 1000, 2500, 5000, 10000]) if (st * ed.view.s >= 70) return st;
    return 20000;
  }

  function draw() {
    dirty = false;
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    const g = ctx.createRadialGradient(W * 0.5, H * 0.45, 0, W * 0.5, H * 0.5, Math.max(W, H) * 0.75);
    g.addColorStop(0, '#0e1a1f'); g.addColorStop(1, '#060a0d');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);

    // The owner's map picture
    if (pic.img && ed.layers.picture) {
      const P = placement();
      const [sx, sy] = toScreen(P.x0, P.y0);
      ctx.save();
      ctx.globalAlpha = pic.alpha;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(pic.img, sx, sy, pic.w * P.m * ed.view.s, pic.h * P.m * ed.view.s);
      ctx.restore();
      if (ed.tool === 'picture' || !pic.place) {
        ctx.setLineDash([6, 6]); ctx.strokeStyle = pic.place ? 'rgba(46,230,200,.6)' : 'rgba(255,181,71,.7)'; ctx.lineWidth = 1.5;
        ctx.strokeRect(sx, sy, pic.w * P.m * ed.view.s, pic.h * P.m * ed.view.s); ctx.setLineDash([]);
      }
      for (const [i, q] of pic.pins.entries()) {
        const [px, py] = toScreen(P.x0 + q.px * P.m, P.y0 - q.py * P.m);
        ctx.strokeStyle = '#ffb547'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(px, py, 9, 0, 7); ctx.moveTo(px - 14, py); ctx.lineTo(px + 14, py); ctx.moveTo(px, py - 14); ctx.lineTo(px, py + 14); ctx.stroke();
        ctx.font = '800 11px Consolas, monospace'; ctx.fillStyle = '#ffb547'; ctx.textAlign = 'left'; ctx.fillText(String(i + 1), px + 12, py - 10);
      }
    }

    // Grid
    const st = gridStep();
    const [x0, y1] = toWorld(0, 0), [x1, y0] = toWorld(W, H);
    ctx.lineWidth = 1;
    for (let x = Math.floor(x0 / st) * st; x <= x1; x += st) {
      const [sx] = toScreen(x, 0);
      ctx.strokeStyle = x % (st * 5) === 0 ? 'rgba(46,230,200,.09)' : 'rgba(255,255,255,.035)';
      ctx.beginPath(); ctx.moveTo(Math.round(sx) + 0.5, 0); ctx.lineTo(Math.round(sx) + 0.5, H); ctx.stroke();
    }
    for (let y = Math.floor(y0 / st) * st; y <= y1; y += st) {
      const [, sy] = toScreen(0, y);
      ctx.strokeStyle = y % (st * 5) === 0 ? 'rgba(46,230,200,.09)' : 'rgba(255,255,255,.035)';
      ctx.beginPath(); ctx.moveTo(0, Math.round(sy) + 0.5); ctx.lineTo(W, Math.round(sy) + 0.5); ctx.stroke();
    }
    $('#r-scale').textContent = km(st) + ' grid';

    // Traffic
    if (ed.layers.heat && ed.heat.length) {
      const top = ed.heat.reduce((a, h) => Math.max(a, h[2]), 1);
      // Small dots added together, so busy roads glow and quiet ones stay faint.
      const r = clamp(22 * ed.view.s, 1.5, 9);
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (const h of ed.heat) {
        const [sx, sy] = toScreen(h[0], h[1]);
        if (sx < -20 || sy < -20 || sx > W + 20 || sy > H + 20) continue;
        const a = 0.06 + 0.3 * Math.sqrt(h[2] / top);
        ctx.fillStyle = `rgba(255,150,50,${a.toFixed(3)})`;
        ctx.beginPath(); ctx.arc(sx, sy, r, 0, 7); ctx.fill();
      }
      ctx.restore();
    }

    // Zones
    if (ed.layers.zones) {
      const pad = Math.max(10, 90 * ed.view.s);
      for (const h of zoneHulls()) {
        const z = ed.zones.get(h.id); if (!z) continue;
        const col = zc(z.color);
        ctx.save();
        ctx.lineJoin = 'round'; ctx.lineCap = 'round';
        ctx.beginPath();
        h.pts.forEach((q, i) => { const [sx, sy] = toScreen(q[0], q[1]); i ? ctx.lineTo(sx, sy) : ctx.moveTo(sx, sy); });
        ctx.closePath();
        ctx.globalAlpha = ed.zoneSel === h.id ? 0.22 : 0.1;
        ctx.fillStyle = col; ctx.strokeStyle = col; ctx.lineWidth = pad * 2;
        ctx.stroke(); ctx.fill();
        ctx.restore();
      }
      for (const h of zoneHulls()) {
        const z = ed.zones.get(h.id); if (!z) continue;
        const [sx, sy] = toScreen(h.cx, h.cy);
        ctx.font = `800 ${clamp(11 + h.n * 0.15 * ed.view.s * 8, 11, 22)}px "Segoe UI", system-ui, sans-serif`;
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillStyle = zc(z.color); ctx.globalAlpha = 0.75;
        ctx.shadowColor = 'rgba(0,0,0,.8)'; ctx.shadowBlur = 8;
        ctx.fillText(z.name.toUpperCase(), sx, sy);
        ctx.shadowBlur = 0; ctx.globalAlpha = 1;
      }
    }

    // Postals
    const now = Date.now();
    // Zoomed out, a code only every so often; zoom in and they all show, as on the
    // game's own map. Cells are fixed in the world, so panning doesn't shuffle them.
    const codes = ed.layers.codes;
    const cw = 48 / ed.view.s, ch = 24 / ed.view.s, taken = new Set();
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (const p of ed.postals) {
      const [sx, sy] = toScreen(p.x, p.y);
      if (sx < -30 || sy < -30 || sx > W + 30 || sy > H + 30) continue;
      const z = ed.zones.get(p.zone);
      const col = z ? zc(z.color) : '#b9c3ca';
      const sel = ed.sel.has(p.code);
      const fl = ed.flash.get(p.code);
      if (fl && now - fl < 1600) {
        const k = (now - fl) / 1600;
        ctx.strokeStyle = col; ctx.globalAlpha = 1 - k; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(sx, sy, 6 + k * 22, 0, 7); ctx.stroke(); ctx.globalAlpha = 1;
        dirty = true;
      }
      if (sel) {
        ctx.fillStyle = 'rgba(255,255,255,.14)';
        ctx.beginPath(); ctx.arc(sx, sy, 11, 0, 7); ctx.fill();
        ctx.strokeStyle = '#fff'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(sx, sy, 8, 0, 7); ctx.stroke();
      }
      ctx.fillStyle = col;
      ctx.shadowColor = col; ctx.shadowBlur = sel ? 14 : 6;
      ctx.beginPath(); ctx.arc(sx, sy, sel ? 5 : 3.6, 0, 7); ctx.fill();
      ctx.shadowBlur = 0;
      let label = sel ? String(p.code) : null;
      if (!label && codes) {
        const k = Math.floor(p.x / cw) + ',' + Math.floor(p.y / ch);
        if (!taken.has(k)) { taken.add(k); label = String(p.code); }
      }
      if (label) {
        ctx.font = '700 11px "Cascadia Code", Consolas, monospace';
        const w = ctx.measureText(label).width + 10;
        ctx.fillStyle = sel ? '#fff' : 'rgba(8,12,15,.86)';
        roundRect(sx - w / 2, sy - 22, w, 15, 5); ctx.fill();
        ctx.fillStyle = sel ? '#04130f' : '#e6eef2';
        ctx.fillText(label, sx, sy - 14.5);
      }
    }

    // Blips
    if (ed.layers.blips) {
      for (const b of ed.blips) drawBlip(b, ed.blipSel === b.id);
      if (ed.blipDraft && ed.blipDraft.x != null && !ed.blipDraft.id) drawBlip(ed.blipDraft, true, true);
    }

    // Me
    if (ed.me) {
      const [sx, sy] = toScreen(ed.me.x, ed.me.y);
      const pulse = (now % 1600) / 1600;
      ctx.strokeStyle = ed.drive ? '#ffc25c' : '#2ee6c8';
      ctx.globalAlpha = 1 - pulse; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(sx, sy, 8 + pulse * 20, 0, 7); ctx.stroke(); ctx.globalAlpha = 1;
      ctx.save(); ctx.translate(sx, sy); ctx.rotate(-(ed.me.heading || 0) * Math.PI / 180);
      ctx.fillStyle = '#fff'; ctx.shadowColor = ed.drive ? '#ffc25c' : '#2ee6c8'; ctx.shadowBlur = 12;
      ctx.beginPath(); ctx.moveTo(0, -10); ctx.lineTo(7, 8); ctx.lineTo(0, 4); ctx.lineTo(-7, 8); ctx.closePath(); ctx.fill();
      ctx.restore();
      if (ed.drive && ed.data) {
        const sp = +$('#sp').value || 180;
        ctx.setLineDash([4, 6]); ctx.strokeStyle = 'rgba(255,194,92,.6)'; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.arc(sx, sy, sp * ed.view.s, 0, 7); ctx.stroke(); ctx.setLineDash([]);
      }
      dirty = true;
    }

    // Area being drawn
    if (drag && drag.kind === 'box') {
      const x = Math.min(drag.x0, drag.x), y = Math.min(drag.y0, drag.y), w = Math.abs(drag.x - drag.x0), h = Math.abs(drag.y - drag.y0);
      ctx.fillStyle = 'rgba(46,230,200,.08)'; ctx.fillRect(x, y, w, h);
      ctx.strokeStyle = '#2ee6c8'; ctx.setLineDash([5, 4]); ctx.lineWidth = 1.5; ctx.strokeRect(x + 0.5, y + 0.5, w, h); ctx.setLineDash([]);
    }
  }

  function roundRect(x, y, w, h, r) {
    ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }

  const BCOL = { white: '#f2f5f7', black: '#30363c', blue: '#7dc7ff', green: '#5fe08a', pink: '#ff8fc8', purple: '#a88bff', red: '#ff5d6c', teal: '#2ee6c8', yellow: '#ffd75c', grey: '#9aa6ae' };
  function drawBlip(b, sel, ghost) {
    const [sx, sy] = toScreen(b.x, b.y);
    if (sx < -30 || sy < -30 || sx > W + 30 || sy > H + 30) return;
    const col = BCOL[b.colour] || '#f2f5f7';
    ctx.save();
    ctx.globalAlpha = ghost ? 0.7 : 1;
    ctx.translate(sx, sy);
    ctx.shadowColor = sel ? '#2ee6c8' : 'rgba(0,0,0,.6)'; ctx.shadowBlur = sel ? 16 : 6;
    ctx.fillStyle = col;
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.bezierCurveTo(-9, -10, -9, -24, 0, -24); ctx.bezierCurveTo(9, -24, 9, -10, 0, 0); ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = b.colour === 'black' ? '#fff' : '#0a0e12';
    ctx.beginPath(); ctx.arc(0, -15.5, 3.2, 0, 7); ctx.fill();
    if (sel) { ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(0, -15.5, 12, 0, 7); ctx.stroke(); }
    if (ed.view.s >= 0.06 && b.label) {
      ctx.font = '700 11px "Segoe UI", system-ui, sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      ctx.fillStyle = 'rgba(0,0,0,.7)'; ctx.fillText(b.label, 10, -15); ctx.fillStyle = '#fff'; ctx.fillText(b.label, 9, -16);
    }
    ctx.restore();
  }

  function loop() {
    if (ed.open && dirty) draw();
    requestAnimationFrame(loop);
  }
  requestAnimationFrame(loop);

  function fitAll() {
    const pts = ed.postals.map((p) => [p.x, p.y]).concat(ed.blips.map((b) => [b.x, b.y]));
    if (ed.me) pts.push([ed.me.x, ed.me.y]);
    if (!pts.length) { ed.view = { cx: 0, cy: 0, s: 0.12 }; dirty = true; return; }
    let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
    for (const [x, y] of pts) { a = Math.min(a, x); b = Math.min(b, y); c = Math.max(c, x); d = Math.max(d, y); }
    const w = Math.max(400, c - a), h = Math.max(400, d - b);
    ed.view = { cx: (a + c) / 2, cy: (b + d) / 2, s: clamp(Math.min((W - 120) / w, (H - 160) / h), 0.004, 2) };
    dirty = true;
  }
  function centre(x, y, s) { ed.view.cx = x; ed.view.cy = y; if (s) ed.view.s = s; dirty = true; }

  /* ------------------------------------------------------------ map input */
  let drag = null;
  function hitPostal(sx, sy) {
    let best = null, bd = 10;
    for (const p of ed.postals) {
      const [x, y] = toScreen(p.x, p.y);
      const d = Math.hypot(x - sx, y - sy);
      if (d < bd) { bd = d; best = p; }
    }
    return best;
  }
  function hitBlip(sx, sy) {
    if (!ed.layers.blips) return null;
    for (const b of ed.blips) {
      const [x, y] = toScreen(b.x, b.y);
      if (Math.hypot(x - sx, y - 15 - sy) < 12) return b;
    }
    return null;
  }
  function zOf(x, y) {
    let best = null, bd = Infinity;
    for (const p of ed.postals) { const d = Math.hypot(p.x - x, p.y - y); if (d < bd) { bd = d; best = p; } }
    if (best && bd < 600) return best.z;
    return ed.me ? ed.me.z : 0;
  }

  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  canvas.addEventListener('pointerdown', (e) => {
    canvas.setPointerCapture(e.pointerId);
    const r = canvas.getBoundingClientRect();
    const sx = e.clientX - r.left, sy = e.clientY - r.top;
    const base = { x0: sx, y0: sy, x: sx, y: sy, moved: false, cx: ed.view.cx, cy: ed.view.cy, shift: e.shiftKey };
    if (e.button !== 0) { drag = Object.assign(base, { kind: 'pan' }); canvas.classList.add('dragging'); return; }
    if (pic.awaiting && pic.img) { pinAt(sx, sy); return; }
    if (ed.tool === 'picture' && pic.img) {
      pic.place = Object.assign({}, placement());
      drag = Object.assign(base, { kind: 'pic', px0: pic.place.x0, py0: pic.place.y0 });
      canvas.classList.add('dragging');
      return;
    }
    if (ed.pickBlip || ed.tool === 'blip') {
      const [x, y] = toWorld(sx, sy);
      ed.pickBlip = false;
      startBlip({ x, y, z: zOf(x, y) });
      return;
    }
    if (ed.tool === 'add') {
      const [x, y] = toWorld(sx, sy);
      act('add', { x, y, z: zOf(x, y) });
      Sound.play('drop');
      return;
    }
    if (ed.tool === 'box') { drag = Object.assign(base, { kind: 'box' }); return; }
    const b = hitBlip(sx, sy);
    if (b) { selectBlip(b.id); return; }
    const p = hitPostal(sx, sy);
    if (p) {
      drag = Object.assign(base, { kind: 'postal', p, px: p.x, py: p.y });
      return;
    }
    drag = Object.assign(base, { kind: 'pan' });
    canvas.classList.add('dragging');
  });
  canvas.addEventListener('pointermove', (e) => {
    const r = canvas.getBoundingClientRect();
    const sx = e.clientX - r.left, sy = e.clientY - r.top;
    const [wx, wy] = toWorld(sx, sy);
    $('#r-x').textContent = wx.toFixed(0); $('#r-y').textContent = wy.toFixed(0);
    if (!drag) return;
    drag.x = sx; drag.y = sy;
    if (Math.hypot(sx - drag.x0, sy - drag.y0) > 4) drag.moved = true;
    if (drag.kind === 'pan') {
      ed.view.cx = drag.cx - (sx - drag.x0) / ed.view.s;
      ed.view.cy = drag.cy + (sy - drag.y0) / ed.view.s;
    } else if (drag.kind === 'pic') {
      pic.place.x0 = drag.px0 + (sx - drag.x0) / ed.view.s;
      pic.place.y0 = drag.py0 - (sy - drag.y0) / ed.view.s;
      if (drag.moved && !pic.edit) { pic.edit = true; renderPicture(); }
    } else if (drag.kind === 'postal' && drag.moved) {
      drag.p.x = drag.px + (sx - drag.x0) / ed.view.s;
      drag.p.y = drag.py - (sy - drag.y0) / ed.view.s;
      hulls = null;
    }
    dirty = true;
  });
  canvas.addEventListener('pointerup', () => {
    canvas.classList.remove('dragging');
    const d = drag; drag = null;
    if (!d) return;
    if (d.kind === 'pan' && !d.moved) { ed.sel.clear(); ed.blipSel = null; renderPanels(); }
    if (d.kind === 'postal') {
      if (d.moved) {
        act('edit', d.p.code, { x: d.p.x, y: d.p.y, z: d.p.z });
        Sound.play('drop');
      } else {
        if (d.shift) { ed.sel.has(d.p.code) ? ed.sel.delete(d.p.code) : ed.sel.add(d.p.code); }
        else { ed.sel.clear(); ed.sel.add(d.p.code); }
        ed.blipSel = null;
        setTab('postals');
        Sound.play('tick');
      }
      renderPanels();
    }
    if (d.kind === 'box') {
      const [ax, ay] = toWorld(Math.min(d.x0, d.x), Math.max(d.y0, d.y));
      const [bx, by] = toWorld(Math.max(d.x0, d.x), Math.min(d.y0, d.y));
      if (!d.shift) ed.sel.clear();
      for (const p of ed.postals) if (p.x >= ax && p.x <= bx && p.y >= ay && p.y <= by) ed.sel.add(p.code);
      setTab('postals');
      renderPanels();
      if (ed.sel.size) Sound.play('tick');
    }
    dirty = true;
  });
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    const r = canvas.getBoundingClientRect();
    const sx = e.clientX - r.left, sy = e.clientY - r.top;
    const [wx, wy] = toWorld(sx, sy);
    if (ed.tool === 'picture' && pic.img) {
      // Size the picture round the point under the mouse.
      const P = pic.place = Object.assign({}, placement());
      const [px, py] = toPixel(P, wx, wy);
      P.m = clamp(P.m * Math.pow(1.0008, -e.deltaY), 0.01, 100);
      P.x0 = wx - px * P.m; P.y0 = wy + py * P.m;
      if (!pic.edit) { pic.edit = true; renderPicture(); }
      dirty = true;
      return;
    }
    ed.view.s = clamp(ed.view.s * Math.pow(1.0018, -e.deltaY), 0.003, 3);
    const [nx, ny] = toWorld(sx, sy);
    ed.view.cx += wx - nx; ed.view.cy += wy - ny;
    dirty = true;
  }, { passive: false });

  /* ------------------------------------------------------------ panels */
  const HEAD = {
    postals: ['The map', 'Postals', 'Click one on the map or in the list. Drag it to move it. Area selects many.'],
    zones: ['Areas', 'Zones', 'Players see "Entering ..." as they cross into one. Click one to edit it.'],
    blips: ['Your own', 'Blips', 'Places on everyone\'s map, with the game\'s own icons.'],
    generate: ['Auto-generate', 'Make postals for me', 'Three ways. Each keeps postals one space apart and never touches the ones you have.'],
    settings: ['Server', 'Settings', 'For every player\'s map and HUD.'],
  };
  function setTab(t) {
    ed.tab = t;
    $$('#nav button').forEach((b) => b.classList.toggle('on', b.dataset.tab === t));
    $$('.tab').forEach((s) => s.classList.toggle('on', s.dataset.tab === t));
    const h = HEAD[t];
    $('#ph-small').textContent = h[0]; $('#ph-title').textContent = h[1]; $('#ph-text').textContent = h[2];
    renderPanels();
  }
  function setTool(t) {
    ed.tool = t;
    ed.pickBlip = false;
    $('#stage').dataset.tool = t;
    $$('#tools [data-tool]').forEach((b) => b.classList.toggle('on', b.dataset.tool === t));
    const hints = {
      select: 'Drag to move the map · wheel to zoom · click a postal to edit it, drag it to move it',
      add: 'Click the map: a new postal there, with the next free code',
      blip: 'Click the map where the blip goes',
      box: 'Drag over postals to select them · shift adds',
      picture: 'Drag the map picture to move it · wheel to size it · then Save placement in Settings',
    };
    $('#hint').textContent = hints[t];
    if (t === 'blip') setTab('blips');
  }

  function zoneOptions(sel, withNone = true) {
    return (withNone ? `<option value="0">No zone</option>` : '') + [...ed.zones.values()].map((z) => `<option value="${z.id}" ${z.id === sel ? 'selected' : ''}>${esc(z.name)}</option>`).join('');
  }

  function renderAll() {
    const d = ed.data || {};
    const mp = d.max_postals || 2000, mb = d.max_blips || 99;
    $('#n-postals').textContent = ed.postals.length; $('#n-zones').textContent = ed.zones.size; $('#n-blips').textContent = ed.blips.length;
    $('#g-postals').textContent = `${ed.postals.length} / ${mp}`; $('#g-postals-bar').style.width = (ed.postals.length / mp * 100) + '%';
    $('#g-blips').textContent = `${ed.blips.length} / ${mb}`; $('#g-blips-bar').style.width = (ed.blips.length / mb * 100) + '%';
    $('#g-heat').textContent = (d.heat_cells || 0).toLocaleString() + ' places';
    $('#tr-n').textContent = (d.heat_cells || 0).toLocaleString() + ' places';
    $('#undo').disabled = !d.undo;
    $('#undo span').textContent = d.undo ? `Undo the last batch (${d.undo})` : 'Undo the last batch';
    const s = d.settings || {};
    if (!ed.settingsLoaded && d.settings) {
      ed.settingsLoaded = true;
      setRange($('#sp'), s.spacing || 180);
      $('#nb-start').value = s.start || 100;
      seg('#st-mode', s.map_mode || 'zone');
      setRange($('#st-spread'), s.spread != null ? s.spread : 300);
      setRange($('#st-near'), s.near_radius || 1500);
      $('#st-banner').checked = s.zone_banner !== false;
    }
    renderPanels();
    dirty = true;
  }

  function renderPanels() {
    // One postal, or many
    const sel = [...ed.sel].map((c) => ed.byCode.get(c)).filter(Boolean);
    $('#sel-one').hidden = sel.length !== 1;
    $('#sel-many').hidden = sel.length < 2;
    if (sel.length === 1) {
      const p = sel[0];
      if (document.activeElement !== $('#so-code')) $('#so-code').value = p.code;
      $('#so-zone').innerHTML = zoneOptions(p.zone);
      if (document.activeElement !== $('#so-street')) $('#so-street').value = p.street || '';
      $('#so-coords').textContent = `${p.x.toFixed(0)}, ${p.y.toFixed(0)}`;
    }
    if (sel.length > 1) {
      $('#sm-title').textContent = `${sel.length} postals`;
      $('#sm-zone').innerHTML = `<option value="">Pick a zone...</option>` + zoneOptions(null);
    }
    // List
    const q = $('#p-search').value.trim().toLowerCase();
    let list = ed.postals;
    if (q) list = list.filter((p) => String(p.code).startsWith(q) || (p.street || '').toLowerCase().includes(q) || ((ed.zones.get(p.zone) || {}).name || '').toLowerCase().includes(q));
    list = list.slice().sort((a, b) => a.code - b.code);
    const shown = list.slice(0, 250);
    $('#p-list').innerHTML = shown.length ? shown.map((p) => {
      const z = ed.zones.get(p.zone);
      return `<div class="item ${ed.sel.has(p.code) ? 'sel' : ''}" data-code="${p.code}" style="--zc:${z ? zc(z.color) : '#9aa6ae'}"><span class="dot"></span><span class="code">${p.code}</span><span class="sub">${esc(p.street || (z ? z.name : '') || '')}</span></div>`;
    }).join('') + (list.length > 250 ? `<div class="empty">...and ${list.length - 250} more. Search to narrow it down.</div>` : '')
      : `<div class="empty">${ICON('i-pin')}${ed.postals.length ? 'Nothing matches.' : 'No postals yet. Click <b>Postal</b> and then the map, or let <b>Auto-generate</b> do it.'}</div>`;

    // Zones
    const counts = new Map();
    for (const p of ed.postals) counts.set(p.zone, (counts.get(p.zone) || 0) + 1);
    $('#z-list').innerHTML = ed.zones.size ? [...ed.zones.values()].map((z) => `<div class="item ${ed.zoneSel === z.id ? 'sel' : ''}" data-zone="${z.id}" style="--zc:${zc(z.color)}"><span class="swatch"></span><span class="name">${esc(z.name)}</span><span class="n">${counts.get(z.id) || 0}</span></div>`).join('')
      : `<div class="empty">${ICON('i-zones')}No zones yet. Make them above, or select postals with <b>Area</b> and make one.</div>`;
    const z = ed.zones.get(ed.zoneSel);
    $('#zone-edit').hidden = !z;
    if (z) {
      if (document.activeElement !== $('#ze-name')) $('#ze-name').value = z.name;
      $('#ze-n').textContent = `${counts.get(z.id) || 0} postals`;
      ed.zoneColor = ed.zoneColor && ed.zoneColorFor === z.id ? ed.zoneColor : z.color;
      ed.zoneColorFor = z.id;
      $('#ze-pal').innerHTML = ZC.slice(1).map((c, i) => `<button data-c="${i + 1}" class="${ed.zoneColor === i + 1 ? 'on' : ''}" style="--zc:${c}"></button>`).join('');
    }

    // Blips
    $('#b-list').innerHTML = ed.blips.length ? ed.blips.map((b) => `<div class="item ${ed.blipSel === b.id ? 'sel' : ''}" data-blip="${b.id}" style="--zc:${BCOL[b.colour] || '#f2f5f7'}"><span class="dot"></span><span class="name">${esc(b.label)}</span><span class="n">${esc((ICONS.find((i) => i[0] === b.icon) || [0, 0, 'Point'])[2])}</span></div>`).join('')
      : `<div class="empty">${ICON('i-blips')}No blips yet. Click <b>Blip</b> and then the map.</div>`;
    renderBlipForm();
    dirty = true;
  }

  /* ------------------------------------------------------------ blips */
  const ICONS = [
    ['', 'i-target', 'Point'], ['blip_store_convenience', 'i-cart', 'Store'], ['blip_store_food', 'i-food', 'Food'],
    ['blip_store_gas_station', 'i-fuel', 'Gas'], ['blip_store_clothes', 'i-shirt', 'Clothes'], ['blip_store_barber', 'i-scissors', 'Barber'],
    ['blip_store_tattoo', 'i-pen', 'Tattoo'], ['blip_store_gun', 'i-target', 'Guns'], ['blip_store_pawn', 'i-tag', 'Pawn'],
    ['blip_store_electronics', 'i-chip', 'Electronics'], ['blip_store_bar', 'i-glass', 'Bar'], ['blip_car', 'i-car', 'Car'],
    ['blip_location_train_station', 'i-train', 'Train'], ['blip_ambient_atm', 'i-cash', 'ATM'], ['blip_ambient_bus_stop', 'i-bus', 'Bus stop'],
    ['blip_ambient_charge_station', 'i-bolt', 'Charging'], ['blip_ambient_bar', 'i-glass', 'Bar (small)'],
  ];
  const PIN = ['white', 'black', 'blue', 'green', 'pink', 'purple', 'red', 'teal', 'yellow'];
  const SMALL = ['white', 'blue', 'green', 'grey', 'pink', 'purple', 'red', 'teal', 'yellow'];

  function startBlip(at) {
    ed.blipSel = null;
    ed.blipDraft = { label: '', icon: 'blip_store_convenience', colour: 'teal', listed: false, x: at && at.x, y: at && at.y, z: at && at.z };
    setTab('blips'); setTool('select');
    renderPanels();
    setTimeout(() => $('#be-label').focus(), 50);
  }
  function selectBlip(id) {
    const b = ed.blips.find((x) => x.id === id);
    if (!b) return;
    ed.blipSel = id; ed.sel.clear();
    ed.blipDraft = Object.assign({}, b);
    setTab('blips');
    Sound.play('tick');
  }
  function renderBlipForm() {
    const d = ed.blipDraft;
    $('#be-title').textContent = d && d.id ? 'Blip' : 'New blip';
    $('#be-coords').textContent = d && d.x != null ? `${(+d.x).toFixed(0)}, ${(+d.y).toFixed(0)}` : 'pick a place';
    $('#be-del').hidden = !(d && d.id);
    if (!d) { ed.blipDraft = { label: '', icon: 'blip_store_convenience', colour: 'teal', listed: false }; return renderBlipForm(); }
    if (document.activeElement !== $('#be-label')) $('#be-label').value = d.label || '';
    $('#be-icons').innerHTML = ICONS.map((i) => `<button data-icon="${i[0]}" class="${(d.icon || '') === i[0] ? 'on' : ''}">${ICON(i[1])}${i[2]}</button>`).join('');
    const small = (d.icon || '').startsWith('blip_ambient_');
    const set = !d.icon ? [] : small ? SMALL : PIN;
    if (d.colour && !set.includes(d.colour)) d.colour = set.includes('teal') ? 'teal' : null;
    $('#be-pal').innerHTML = set.length ? set.map((c) => `<button data-colour="${c}" class="${d.colour === c ? 'on' : ''}" style="--zc:${BCOL[c]}" title="${c}"></button>`).join('') : `<span class="coords">A plain point takes no colour.</span>`;
    $('#be-listed').checked = !!d.listed;
  }

  /* ------------------------------------------------------------ hold buttons */
  function hold(el, fn) {
    let t = null;
    const stop = () => { clearTimeout(t); el.classList.remove('holding'); };
    el.addEventListener('pointerdown', () => { el.classList.add('holding'); t = setTimeout(() => { stop(); fn(); }, 1100); });
    ['pointerup', 'pointerleave'].forEach((ev) => el.addEventListener(ev, stop));
  }

  function setRange(el, v) {
    el.value = v;
    const p = (v - el.min) / (el.max - el.min) * 100;
    el.style.setProperty('--p', p + '%');
    const out = {
      sp: () => $('#sp-v').textContent = km(+v), mv: () => $('#mv-v').textContent = v + (v == 1 ? ' time' : ' times'),
      sw: () => $('#sw-v').textContent = km(+v), 'az-size': () => $('#az-v').textContent = km(+v),
      'st-spread': () => $('#st-spread-v').textContent = +v ? km(+v) : 'off', 'st-near': () => $('#st-near-v').textContent = km(+v),
      'pic-a': () => $('#pic-a-v').textContent = v + '%',
    }[el.id];
    if (out) out();
  }
  function seg(sel, v) { $$(sel + ' button').forEach((b) => b.classList.toggle('on', b.dataset.v === v)); }
  const segVal = (sel) => ($(sel + ' button.on') || {}).dataset?.v;

  /* ------------------------------------------------------------ wiring */
  function wire() {
    window.addEventListener('resize', resize);
    $('#nav').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { setTab(b.dataset.tab); Sound.play('tick'); } });
    $('#tools').addEventListener('click', (e) => { const b = e.target.closest('[data-tool]'); if (b) { setTool(b.dataset.tool); Sound.play('tick'); } });
    $('#layers').addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b) return;
      ed.layers[b.dataset.layer] = !ed.layers[b.dataset.layer];
      b.classList.toggle('on', ed.layers[b.dataset.layer]); dirty = true; Sound.play('tick');
    });
    $('#close').addEventListener('click', () => post('close'));
    $('#z-in').addEventListener('click', () => { ed.view.s = clamp(ed.view.s * 1.4, 0.003, 3); dirty = true; });
    $('#z-out').addEventListener('click', () => { ed.view.s = clamp(ed.view.s / 1.4, 0.003, 3); dirty = true; });
    $('#z-all').addEventListener('click', fitAll);
    $('#z-me').addEventListener('click', () => { if (ed.me) centre(ed.me.x, ed.me.y, Math.max(ed.view.s, 0.25)); });
    $('#add-here').addEventListener('click', async () => {
      const h = await post('here');
      if (!h || !h.ok) return toast('error', 'Could not read your position.');
      act('add', { x: h.x, y: h.y, z: h.z, street: h.street });
      Sound.play('drop');
    });

    // Postals
    $('#p-search').addEventListener('input', renderPanels);
    $('#p-list').addEventListener('click', (e) => {
      const it = e.target.closest('[data-code]'); if (!it) return;
      const p = ed.byCode.get(+it.dataset.code); if (!p) return;
      if (!e.shiftKey) ed.sel.clear();
      ed.sel.add(p.code);
      centre(p.x, p.y, Math.max(ed.view.s, 0.3));
      renderPanels(); Sound.play('tick');
    });
    $('#so-save').addEventListener('click', () => {
      const p = ed.byCode.get([...ed.sel][0]); if (!p) return;
      const code = parseInt($('#so-code').value, 10);
      act('edit', p.code, { code: isNaN(code) ? p.code : code, zone: +$('#so-zone').value, street: $('#so-street').value });
      if (!isNaN(code) && code !== p.code) { ed.sel.clear(); ed.sel.add(code); }
    });
    $('#so-here').addEventListener('click', async () => {
      const p = ed.byCode.get([...ed.sel][0]); const h = await post('here');
      if (p && h && h.ok) act('edit', p.code, { x: h.x, y: h.y, z: h.z, street: h.street || p.street });
    });
    $('#so-route').addEventListener('click', async () => {
      const p = ed.byCode.get([...ed.sel][0]); if (!p) return;
      const r = await post('route', { x: p.x, y: p.y, z: p.z });
      toast(r && r.ok ? 'ok' : 'error', r && r.ok ? `Route set to postal ${p.code}.` : 'This build can\'t set a route.');
    });
    hold($('#so-del'), () => { act('remove', [...ed.sel]); ed.sel.clear(); });
    hold($('#sm-del'), () => { act('remove', [...ed.sel]); ed.sel.clear(); });
    $('#sm-zone').addEventListener('change', (e) => { if (e.target.value !== '') act('assign', [...ed.sel], +e.target.value); });
    $('#sm-new').addEventListener('click', () => act('zone_new', $('#sm-name').value.trim() || null, [...ed.sel]));

    // Zones
    $('#z-list').addEventListener('click', (e) => {
      const it = e.target.closest('[data-zone]'); if (!it) return;
      ed.zoneSel = +it.dataset.zone; ed.zoneColor = null;
      const h = zoneHulls().find((x) => x.id === ed.zoneSel);
      if (h) centre(h.cx, h.cy);
      renderPanels(); Sound.play('tick');
    });
    $('#ze-pal').addEventListener('click', (e) => { const b = e.target.closest('[data-c]'); if (b) { ed.zoneColor = +b.dataset.c; renderPanels(); Sound.play('tick'); } });
    $('#ze-save').addEventListener('click', () => act('zone_edit', ed.zoneSel, { name: $('#ze-name').value, color: ed.zoneColor }));
    hold($('#ze-del'), () => act('zone_delete', ed.zoneSel));
    $('#az-size').addEventListener('input', (e) => setRange(e.target, e.target.value));
    hold($('#az-go'), () => act('auto_zones', +$('#az-size').value));

    // Blips
    $('#b-list').addEventListener('click', (e) => {
      const it = e.target.closest('[data-blip]'); if (!it) return;
      selectBlip(+it.dataset.blip);
      const b = ed.blips.find((x) => x.id === ed.blipSel); if (b) centre(b.x, b.y);
    });
    $('#be-label').addEventListener('input', (e) => { ed.blipDraft.label = e.target.value; dirty = true; });
    $('#be-icons').addEventListener('click', (e) => { const b = e.target.closest('[data-icon]'); if (b) { ed.blipDraft.icon = b.dataset.icon; renderBlipForm(); Sound.play('tick'); } });
    $('#be-pal').addEventListener('click', (e) => { const b = e.target.closest('[data-colour]'); if (b) { ed.blipDraft.colour = b.dataset.colour; renderBlipForm(); dirty = true; Sound.play('tick'); } });
    $('#be-listed').addEventListener('change', (e) => { ed.blipDraft.listed = e.target.checked; });
    $('#be-here').addEventListener('click', async () => {
      const h = await post('here'); if (!h || !h.ok) return;
      Object.assign(ed.blipDraft, { x: h.x, y: h.y, z: h.z }); renderBlipForm(); centre(h.x, h.y);
    });
    $('#be-pick').addEventListener('click', () => { ed.pickBlip = true; $('#hint').textContent = 'Click the map where the blip goes'; });
    $('#be-save').addEventListener('click', () => {
      const d = ed.blipDraft;
      if (!d.label || !d.label.trim()) { $('#be-label').focus(); Sound.play('err'); return toast('error', 'Give the blip a name.'); }
      if (d.x == null) { Sound.play('err'); return toast('error', 'Pick a place: At me, or Pick on map.'); }
      act('blip_save', { id: d.id, x: d.x, y: d.y, z: d.z || 0, label: d.label.trim(), icon: d.icon || null, colour: d.icon ? d.colour : null, listed: !!d.listed });
    });
    hold($('#be-del'), () => { if (ed.blipDraft && ed.blipDraft.id) act('blip_delete', ed.blipDraft.id); ed.blipDraft = null; ed.blipSel = null; });

    // Generate
    ['sp', 'mv', 'sw', 'st-spread', 'st-near'].forEach((id) => $('#' + id).addEventListener('input', (e) => { setRange(e.target, e.target.value); dirty = true; }));
    $('#tr-go').addEventListener('click', () => { act('generate', +$('#sp').value, +$('#mv').value); ed.layers.heat = true; $('[data-layer="heat"]').classList.add('on'); });
    $('#dr-go').addEventListener('click', () => act('drive', !ed.drive, +$('#sp').value));
    $('#sw-go').addEventListener('click', async () => {
      if (ed.sweeping) { post('sweep_stop'); ed.sweeping = false; return paintSweep(); }
      const r = await post('sweep', { radius: +$('#sw').value, spacing: +$('#sp').value });
      if (!r || !r.ok) {
        Sound.play('err');
        return toast('error', r && r.reason === 'old' ? 'This FasterMP build can\'t read street names. Use traffic or Drive mode.' : r && r.reason === 'busy' ? 'Already sweeping.' : 'Could not start the sweep.');
      }
      ed.sweeping = true; paintSweep(0, r.total, 0);
    });
    $$('#nb-style button').forEach((b) => b.addEventListener('click', () => { seg('#nb-style', b.dataset.v); Sound.play('tick'); }));
    hold($('#nb-go'), () => act('renumber', segVal('#nb-style'), parseInt($('#nb-start').value, 10) || 100));
    $('#undo').addEventListener('click', () => act('undo'));

    // Settings
    $$('#st-mode button').forEach((b) => b.addEventListener('click', () => { seg('#st-mode', b.dataset.v); Sound.play('tick'); }));
    $('#st-save').addEventListener('click', () => act('settings', {
      map_mode: segVal('#st-mode'), spread: +$('#st-spread').value, near_radius: +$('#st-near').value,
      zone_banner: $('#st-banner').checked, spacing: +$('#sp').value, start: parseInt($('#nb-start').value, 10) || undefined,
    }));
    hold($('#st-heat'), () => act('forget_traffic'));
    $('#pic-a').addEventListener('input', (e) => {
      pic.alpha = +e.target.value / 100; setRange(e.target, e.target.value); dirty = true;
      try { localStorage.setItem('phantompostal.pic', String(pic.alpha)); } catch (err) { /* no storage */ }
    });
    $('#pic-pin').addEventListener('click', () => {
      if (!ed.me) { toast('error', 'Your position isn\'t known yet.'); Sound.play('err'); return; }
      pic.awaiting = { wx: ed.me.x, wy: ed.me.y };
      setTool('select');
      $('#hint').textContent = 'Click the spot you stand on, on the picture';
      renderPicture(); Sound.play('tick');
    });
    $('#pic-move').addEventListener('click', () => { setTool('picture'); Sound.play('tick'); });
    $('#pic-save').addEventListener('click', () => { if (pic.place) { act('map_image', pic.place); pic.edit = false; renderPicture(); } });
    hold($('#pic-unpin'), () => { act('map_image', false); pic.edit = false; pic.place = null; pic.pins = []; renderPicture(); });
    hold($('#st-clear'), () => { act('clear'); ed.sel.clear(); });

    document.addEventListener('keydown', (e) => {
      if (!ed.open) return;
      const typing = /INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName);
      if (e.key === 'Escape') { if (typing) document.activeElement.blur(); else post('close'); return; }
      if (typing) return;
      const t = { 1: 'select', 2: 'add', 3: 'blip', 4: 'box' }[e.key];
      if (t) setTool(t);
    });
  }

  function paintSweep(done, total, found) {
    $('#sw-prog').hidden = !ed.sweeping;
    $('#sw-go span').textContent = ed.sweeping ? `Stop (${found || 0} street spots)` : 'Sweep the streets';
    if (total) $('#sw-prog i').style.width = (done / total * 100) + '%';
  }

  function openEditor() {
    ed.open = true;
    $('#editor').classList.add('on');
    requestAnimationFrame(() => { resize(); if (!ed.fitted) { ed.fitted = true; fitAll(); } dirty = true; });
  }
  function closeEditor() {
    ed.open = false; ed.sweeping = false;
    $('#editor').classList.remove('on');
  }

  function editorMessage(m) {
    if (m.caps) ed.caps = m.caps;
    if (m.data) load(m.data);
    if (m.status === 'open') { openEditor(); return; }
    const x = m.extra || {};
    if (m.text) { toast(m.status === 'error' ? 'error' : 'ok', m.text); Sound.play(m.status === 'error' ? 'err' : 'ok'); }
    if (x.select != null) { ed.sel.clear(); ed.sel.add(x.select); ed.flash.set(x.select, Date.now()); }
    if (x.zone != null) { ed.zoneSel = x.zone; }
    if (x.blip != null) { ed.blipSel = x.blip; const b = ed.blips.find((q) => q.id === x.blip); if (b) ed.blipDraft = Object.assign({}, b); }
    if (Array.isArray(x.made)) { const t = Date.now(); x.made.forEach((c) => ed.flash.set(c, t)); ed.sweeping = false; paintSweep(); }
    if (x.drive != null) {
      ed.drive = !!x.drive;
      $('#drive-badge').hidden = !ed.drive;
      $('#dr-go span').textContent = ed.drive ? 'Stop drive mode' : 'Start drive mode';
    }
    renderPanels();
  }

  /* ------------------------------------------------------------ messages */
  window.addEventListener('message', (e) => {
    const m = e.data || {};
    switch (m.type || m.action) {
      case 'layout': layout(m.rect); break;
      case 'postal': hud(m); break;
      case 'banner': banner(m); break;
      case 'card': card(m); break;
      case 'editor': editorMessage(m); break;
      case 'editor_close': closeEditor(); break;
      case 'me': ed.me = { x: m.x, y: m.y, z: m.z, heading: m.heading || 0 }; dirty = true; break;
      case 'sweep': paintSweep(m.done, m.total, m.found); break;
      case 'toast': if (ed.open) { toast(m.kind, m.text); Sound.play('drop'); } break;
    }
  });

  wire();
  resize();
  ['sp', 'mv', 'sw', 'az-size', 'st-spread', 'st-near'].forEach((id) => setRange($('#' + id), $('#' + id).value));
  renderPicture();
  if (!DEMO) findPicture(['map.jpg', 'map.png', 'map.webp']);

  /* ------------------------------------------------------------ demo (browser only) */
  function demoPost(name, data) {
    if (name === 'here') return { ok: true, x: 420, y: 160, z: 30, street: 'Harbor Way' };
    if (name === 'route') return { ok: true };
    if (name === 'sweep') {
      let i = 0;
      const t = setInterval(() => { i += 40; window.postMessage({ type: 'sweep', done: Math.min(i, 400), total: 400, found: Math.floor(i / 3) }, '*'); if (i >= 400) clearInterval(t); }, 80);
      return { ok: true, total: 400 };
    }
    if (name === 'editor' && data.action === 'drive') {
      setTimeout(() => window.postMessage({ type: 'editor', data: ed.data, status: 'ok', text: data.args[0] ? 'Drive mode on: a postal drops every 180 m you go.' : 'Drive mode off.', extra: { drive: !!data.args[0] } }, '*'), 150);
    }
    return { ok: true };
  }

  if (DEMO) {
    document.body.classList.add('demo');
    // A made-up town: a grid of streets, a ring road and a coast road.
    const streets = [];
    const names = ['Harbor Way', 'Palm Ave', 'Ocean Dr', 'Mercer St', 'Coral Blvd', 'Union St', 'Bayview Rd', 'Sunset Ave', 'King St', 'Delta Rd'];
    for (let i = 0; i < 9; i++) streets.push({ name: names[i % names.length], pts: [[-1800 + i * 450, -1400], [-1800 + i * 450, 1500]] });
    for (let j = 0; j < 7; j++) streets.push({ name: names[(j + 4) % names.length], pts: [[-1900, -1300 + j * 450], [1900, -1300 + j * 450]] });
    const ring = []; for (let a = 0; a <= 64; a++) ring.push([Math.cos(a / 64 * Math.PI * 2) * 2600, Math.sin(a / 64 * Math.PI * 2) * 2100]);
    streets.push({ name: 'Ring Rd', pts: ring });
    const heat = [], post = [];
    let code = 100;
    const seen = [];
    for (const s of streets) {
      for (let k = 0; k < s.pts.length - 1; k++) {
        const [a, b] = [s.pts[k], s.pts[k + 1]];
        const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
        for (let d = 0; d < len; d += 50) {
          const x = a[0] + (b[0] - a[0]) * d / len, y = a[1] + (b[1] - a[1]) * d / len;
          heat.push([x, y, 2 + Math.round(Math.abs(Math.sin(x * 0.002) * 20 + Math.cos(y * 0.003) * 10))]);
          if (!seen.some((q) => Math.hypot(q[0] - x, q[1] - y) < 230) && Math.abs(x) < 2000 && Math.abs(y) < 1600) { seen.push([x, y]); post.push([code++, x, y, 30, 0, s.name]); }
        }
      }
    }
    const zn = [[1, 'Harbor Way', 1], [2, 'Palm Heights', 3], [3, 'Ocean Dr', 2], [4, 'Mercer District', 5], [5, 'Coral Point', 4], [6, 'Union Yards', 6]];
    for (const p of post) {
      const col = p[1] < -650 ? 0 : p[1] < 650 ? 1 : 2, row = p[2] < 0 ? 0 : 1;
      p[4] = 1 + col + row * 3;
    }
    const data = {
      postals: post, zones: zn, heat: heat.filter((_, i) => i % 2 === 0), heat_cells: 4812, max_postals: 2000, max_blips: 99, undo: 0,
      blips: [
        { id: 1, x: -300, y: 420, z: 30, label: 'Burger Shot', icon: 'blip_store_food', colour: 'red', listed: true },
        { id: 2, x: 900, y: -820, z: 30, label: 'Gun Store', icon: 'blip_store_gun', colour: 'black' },
        { id: 3, x: -1240, y: -300, z: 30, label: 'Gas', icon: 'blip_store_gas_station', colour: 'teal' },
        { id: 4, x: 470, y: 980, z: 30, label: 'Train Station', icon: 'blip_location_train_station', colour: 'blue' },
        { id: 5, x: 1430, y: 60, z: 30, label: 'Barber', icon: 'blip_store_barber', colour: 'purple' },
      ],
      settings: { map_mode: 'zone', spread: 300, near_radius: 1500, zone_banner: true, spacing: 180, start: 100, map_image: { x0: -2860, y0: 2236, m: 5.2 } },
    };
    // A stand-in map picture of the made-up town, drawn here (an owner uses their own).
    {
      const P = data.settings.map_image, c = document.createElement('canvas');
      c.width = 1100; c.height = 860;
      const g = c.getContext('2d'), px = (x, y) => [(x - P.x0) / P.m, (P.y0 - y) / P.m];
      g.fillStyle = '#1d3a4c'; g.fillRect(0, 0, c.width, c.height);
      g.fillStyle = '#2b3b33'; g.beginPath();
      for (let a = 0; a <= 72; a++) {
        const t = a / 72 * Math.PI * 2, r = 1 + 0.07 * Math.sin(t * 5) + 0.04 * Math.cos(t * 9);
        const [x, y] = px(Math.cos(t) * 2780 * r, Math.sin(t) * 2240 * r); a ? g.lineTo(x, y) : g.moveTo(x, y);
      }
      g.fill();
      g.fillStyle = '#34503b';
      for (const [x, y, w, h] of [[-1700, 1300, 700, 500], [1100, -700, 600, 500], [-300, -1200, 500, 350]]) { const [a, b] = px(x, y); g.fillRect(a, b, w / P.m, h / P.m); }
      g.fillStyle = '#3a4245';
      for (let i = 0; i < 8; i++) for (let j = 0; j < 6; j++) { const [a, b] = px(-1800 + i * 450 + 40, -1300 + (j + 1) * 450 - 40); g.fillRect(a, b, 370 / P.m, 370 / P.m); }
      g.lineCap = 'round'; g.lineJoin = 'round';
      for (const st of streets) {
        g.strokeStyle = st.name === 'Ring Rd' ? '#b99a52' : '#8b949a'; g.lineWidth = st.name === 'Ring Rd' ? 6 : 4;
        g.beginPath(); st.pts.forEach((q, k) => { const [a, b] = px(q[0], q[1]); k ? g.lineTo(a, b) : g.moveTo(a, b); }); g.stroke();
      }
      usePicture(c);
    }
    layout([0, 0, 1, 1]);
    const mode = DEMO;
    if (mode === 'hud' || mode === 'all') {
      const near = [[60, 59, 214, 2], [-180, 120, 213, 2], [210, -90, 215, 2], [-40, -260, 188, 1], [300, 210, 241, 4], [-310, -40, 212, 2], [120, 330, 242, 4]];
      hud({ visible: true, code: 214, distance: 86, dir: 'NE', heading: 35, range: 350, near, zone: 'Ocean Dr', color: 2, text: { postal: 'POSTAL', target: 'TARGET' } });
      if (mode === 'all') setTimeout(() => hud({ visible: true, code: 241, distance: 372, dir: 'NE', heading: 35, range: 350, near, target: true, zone: 'Coral Point', color: 4, text: {} }), 1200);
      setTimeout(() => banner({ title: 'Entering', name: 'Coral Point', color: 4 }), 300);
      setTimeout(() => card({ code: 214, distance: 86, dir: 'northeast', zone: 'Ocean Dr', color: 2, street: 'Palm Ave', cross: 'Mercer St' }), 500);
    }
    if (['editor', 'zones', 'blips', 'generate', 'settings', 'select', 'many', 'picture'].includes(mode)) {
      window.postMessage({ type: 'editor', data, status: 'open', caps: { numbers: true, marks: true, location: true, route: true } }, '*');
      window.postMessage({ type: 'me', x: 420, y: 160, z: 30, heading: 35 }, '*');
      setTimeout(() => {
        if (mode === 'zones') { setTab('zones'); ed.zoneSel = 3; renderPanels(); }
        if (mode === 'blips') { selectBlip(1); }
        if (mode === 'generate') { setTab('generate'); ed.layers.heat = true; $('[data-layer="heat"]').classList.add('on'); dirty = true; }
        if (mode === 'settings') setTab('settings');
        if (mode === 'picture') { setTab('settings'); setTool('picture'); pic.pins = [{ wx: -900, wy: -1300, px: (-900 + 2860) / 5.2, py: (2236 + 1300) / 5.2 }]; renderPicture(); }
        if (mode === 'select') { const p = ed.postals[40]; ed.sel.add(p.code); centre(p.x, p.y, 0.32); renderPanels(); }
        if (mode === 'many') { ed.postals.filter((p) => p.zone === 2).forEach((p) => ed.sel.add(p.code)); renderPanels(); }
      }, 120);
    }
  }
})();
