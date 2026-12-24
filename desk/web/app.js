'use strict';
// chibi: live on-chain activity for Remilia collections, served by the %chibi agent.

const API = '/apps/chibi/api';
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const IMG = {
  milady: (id) => `https://www.miladymaker.net/milady/${id}.png`,
  remilio: (id) => `https://remilio.org/remilio/${id}.png`,
  radbro: (id) => `https://radbro.xyz/api/tokens/images/${id}.png`,
  yayo: (id) => `https://yayo.fund/yayo_nft/${id}.png`,
};
// collections whose image URL isn't derivable from the id: read it from the token metadata once
const META = {
  schizo: (id) => `https://schizoposters.xyz/api/tokens/metadata/${id}`,
};
// one color per collection, in this fixed order: --c1 to --c5 in style.css (dataviz validator: all checks pass, dark and light)
const VENUE = {
  'OpenSea': { c: 'var(--c1)', label: 'OpenSea' },
  'OpenSea offer': { c: 'var(--c1)', label: 'OpenSea offer', ring: true },
  'Blur': { c: 'var(--c2)', label: 'Blur' },
  'Blend': { c: 'var(--c3)', label: 'Blend' },
};
const KNOWN = {
  '0x29469395eaf6f95920e59f858042f0e28d98a20b': 'Blend',
  '0x0000000000a39bb272e79075ade125fd351887ac': 'Blur Pool',
  '0xb2ecfe4e4d61f8790bbb9de2d1259b9e2410cea5': 'Blur',
  '0x0000000000000068f116a894984e2db1123eb395': 'Seaport',
  '0x000000000000000000000000000000000000dead': 'burn',
  '0x0000000000000000000000000000000000000000': 'null',
};
const plural = (n, a, b = a + 's') => `${n.toLocaleString()} ${n === 1 ? a : b}`;
const ICO = {
  side: '<svg viewBox="0 0 24 24"><rect x="4" y="5" width="16" height="14" rx="2"/><path d="M14.5 5v14"/></svg>',
  x: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg>',
};

// ---------------------------------------------------------------- vantage
//
// In a Vantage window we wear its colours and corners and move when it asks.
// Anywhere else none of this does anything.
const tell = (m) => { if (parent !== window) parent.postMessage(m, location.origin); };
addEventListener('message', (e) => {
  if (parent === window || e.source !== parent || e.origin !== location.origin || !e.data) return;
  const m = e.data, root = document.documentElement;
  if (m.vantage === 'go' && typeof m.path === 'string') location.hash = m.path.split('#')[1] || '#/';
  else if (m.vantage === 'theme' && m.vars) {
    root.classList.toggle('light', !!m.light);
    for (const k in m.vars) if (/^--[a-z0-9-]+$/.test(k)) root.style.setProperty(k, m.vars[k]);
    save('look', JSON.stringify({ light: !!m.light, vars: m.vars }));
  }
});

const KIND = { sale: 'sale', move: 'transfer', loan: 'loan', repay: 'repaid', seize: 'seized', mint: 'mint', burn: 'burn' };

// act arrays from the agent: [hash, coll, id, from, to, kind, venue, gwei, at, block, idx]
const A = (r) => ({ hash: r[0], coll: r[1], id: r[2], from: r[3], to: r[4], kind: r[5], venue: r[6], eth: r[7] / 1e9, at: r[8], block: r[9], idx: r[10] });

let S = null;               // last /state
let acts = [], sales = [];  // decoded
let coll = load('coll', 'all'), tab = load('tab', 'feed'), sideOn = load('side', '1') !== '0';
let range = +load('range', 7);
let kind = load('kind', 'all');
let settings = { watch: [], below: {} };
let lastSeen = +load('lastSeen', 0);

function load(k, d) { try { const v = localStorage.getItem('chibi.' + k); return v == null ? d : v; } catch { return d; } }
function save(k, v) { try { localStorage.setItem('chibi.' + k, v); } catch {} }

// ---------------------------------------------------------------- formatting

const collName = (c) => c === 'all' ? 'All collections' : (S?.allCollections.find((x) => x.key === c)?.name) || c;
// shorter names where space is tight (header pills, All-view tiles)
const SHORT = { schizo: 'Schizo' };
const shortName = (c) => SHORT[c] || collName(c);
const collAddr = (c) => S?.allCollections.find((x) => x.key === c)?.addr;
const fmtEth = (e) => e >= 100 ? e.toFixed(0) : e >= 10 ? e.toFixed(1) : e >= 1 ? e.toFixed(2) : e.toFixed(3);
const short = (a) => a.slice(0, 6) + '…' + a.slice(-4);
function ago(ms) {
  const s = Math.max(0, (Date.now() - ms) / 1000);
  if (s < 60) return Math.floor(s) + 's';
  if (s < 3600) return Math.floor(s / 60) + 'm';
  if (s < 86400) return Math.floor(s / 3600) + 'h';
  return Math.floor(s / 86400) + 'd';
}
const when = (ms) => new Date(ms).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

function sigil(p, size) {
  const n = p.replace(/[~-]/g, '').length / 3;
  if (typeof window.urbitSigil !== 'function' || ![1, 2, 4].includes(n)) return '';
  try { return `<span class="sig">${window.urbitSigil({ point: p, size, foreground: 'currentColor', background: 'transparent', space: 'none' }).replace('viewbox', 'viewBox')}</span>`; } catch { return ''; }
}
function who(addr) {
  const ships = S.names[addr];
  if (ships && ships.length) return `<span class="who ship" data-addr="${addr}" title="${addr}">${sigil(ships[0], 11)}${esc(ships[0])}${ships.length > 1 ? ` +${ships.length - 1}` : ''}</span>`;
  if (KNOWN[addr]) return `<span class="who" data-addr="${addr}" title="${addr}">${KNOWN[addr]}</span>`;
  return `<span class="who" data-addr="${addr}">${short(addr)}</span>`;
}
const imgCache = {}, imgPending = new Set();
function img(c, id) {
  if (IMG[c]) return IMG[c](id);
  const k = c + ':' + id;
  if (imgCache[k]) return imgCache[k];
  const v = load('img.' + k, null);
  if (v) return (imgCache[k] = v);
  resolveImg(c, id);
  return '';
}
const ipfs = (u) => {
  const m = u.match(/^https:\/\/([a-z0-9]+)\.ipfs\.[^/]+\/(.*)$/) || u.match(/^ipfs:\/\/(?:ipfs\/)?([^/]+)\/?(.*)$/);
  return m ? `https://ipfs.filebase.io/ipfs/${m[1]}/${m[2]}` : u;
};
async function resolveImg(c, id) {
  const k = c + ':' + id;
  if (!META[c] || imgPending.has(k) || imgPending.size > 40) return;
  imgPending.add(k);
  try {
    const j = await (await fetch(META[c](id))).json();
    const u = ipfs(j.image || '');
    if (u) { imgCache[k] = u; save('img.' + k, u); document.querySelectorAll(`img[data-img="${k}"]`).forEach((e) => { e.src = u; }); }
  } catch {}
  imgPending.delete(k);
}
const imgAttr = (c, id) => `src="${img(c, id)}" data-img="${c}:${id}"`;
// color follows the collection, so switching one off doesn't repaint the rest
const collColor = (c) => `var(--c${Math.max(0, (S?.allCollections || []).findIndex((x) => x.key === c)) % 5 + 1})`;

// ---------------------------------------------------------------- data

async function refresh() {
  try {
    const r = await fetch(API + '/state', { credentials: 'include' });
    if (!r.ok) throw new Error(r.status);
    S = await r.json();
    S.allCollections = S.collections;
    S.collections = S.collections.filter((c) => c.on !== false);
  } catch (e) {
    $('sync').innerHTML = `<i class="dot bad"></i>no answer`; $('sync').title = 'Can’t reach your ship';
    return;
  }
  // no pictures until the page counts as loaded: a slow image host would keep Vantage's loading cover up
  if (document.readyState !== 'complete') await new Promise((ok) => addEventListener('load', ok, { once: true }));
  acts = S.acts.map(A);
  sales = S.sales.map(A).sort((a, b) => a.at - b.at);
  if (S.settings && typeof S.settings === 'object') settings = { watch: [], below: {}, ...S.settings };
  if (coll !== 'all' && !S.collections.some((c) => c.key === coll)) coll = 'all';
  alerts();
  const first = !drawn; render(); if (first) { drawn = true; route(); }
}
let drawn = false;

async function saveSettings() {
  try { await fetch(API + '/settings', { method: 'POST', credentials: 'include', headers: { 'content-type': 'application/json' }, body: JSON.stringify(settings) }); } catch {}
}

// ---------------------------------------------------------------- watchlist & alerts

const watchHit = (w, a) => (w.t === 'token' && w.c === a.coll && w.id === a.id) ||
  (w.t === 'addr' && (w.a === a.from || w.a === a.to)) ||
  (w.t === 'ship' && [a.from, a.to].some((x) => (S.names[x] || []).includes(w.p)));
const watched = (a) => settings.watch.some((w) => watchHit(w, a));
function alertWorthy(a) {
  if (watched(a)) return true;
  const lim = +settings.below[a.coll];
  return a.kind === 'sale' && lim > 0 && a.eth > 0 && a.eth < lim;
}
function alerts() {
  const newest = acts.length ? acts[0].block : 0;
  if (!lastSeen) { lastSeen = newest; save('lastSeen', lastSeen); return; }
  const fresh = acts.filter((a) => a.block > lastSeen && alertWorthy(a));
  if (newest > lastSeen) { lastSeen = newest; save('lastSeen', lastSeen); }
  if (!fresh.length || !('Notification' in window) || Notification.permission !== 'granted') return;
  for (const a of fresh.slice(0, 5)) {
    const title = `${collName(a.coll)} #${a.id} ${KIND[a.kind] || a.kind}${a.eth ? ' · ' + fmtEth(a.eth) + ' ETH' : ''}`;
    try { new Notification(title, { body: a.venue || '', icon: img(a.coll, a.id), tag: a.hash + a.idx }); } catch {}
  }
}
// "milady 12", "#12" (in the open collection), an address or a ship. any: a number with no collection
function parseWatch(q) {
  q = q.trim();
  if (/^0x[0-9a-fA-F]{40}$/.test(q)) return { t: 'addr', a: q.toLowerCase() };
  if (/^~[a-z-]{3,}$/.test(q)) return { t: 'ship', p: q };
  const m = q.match(/^([a-z]+)?\s*#?(\d{1,5})$/i); if (!m) return null;
  const c = m[1] ? S.collections.find((x) => (x.name + ' ' + x.key).toLowerCase().includes(m[1].toLowerCase()))?.key : coll;
  return !c ? null : c === 'all' ? { t: 'any', id: +m[2] } : { t: 'token', c, id: +m[2] };
}
const pathOf = (w) => w.t === 'token' ? `#/${w.c}/${w.id}` : w.t === 'any' ? `#/id/${w.id}` : w.t === 'ship' ? `#/${w.p}` : `#/${w.a}`;
const watchKey = (w) => JSON.stringify(w);
const watchLabel = (w) => w.t === 'token' ? `${collName(w.c)} #${w.id}` : w.t === 'ship' ? w.p : short(w.a);
function toggleWatch(w) {
  const k = watchKey(w);
  const i = settings.watch.findIndex((x) => watchKey(x) === k);
  if (i >= 0) settings.watch.splice(i, 1); else settings.watch.push(w);
  saveSettings(); render();
}
const isWatched = (w) => settings.watch.some((x) => watchKey(x) === watchKey(w));

// ---------------------------------------------------------------- render

function render() {
  if (!S) return;
  renderSync(); renderColls(); renderStats(); renderChart(); renderLatest(); renderTabs(); renderFeed(); renderShips(); renderWatch();
}

function syncState() {
  const heads = Object.values(S.heads), start = S.latest - S.backfill;
  const behind = heads.length ? Math.max(...heads.map((h) => S.latest - 2 - h)) : 1;
  const pct = heads.length ? Math.max(0, Math.min(...heads.map((h) => (h - start) / S.backfill))) : 0;
  if (S.paused) return ['paused', 'off'];
  if (!S.collections.length) return ['all off', 'off'];
  if (S.error && !heads.length) return ['error', 'bad'];
  if (behind > 50) return [`${Math.floor(pct * 100)}%`, 'busy'];
  if (S.queue > 0) return [`${S.queue} to read`, 'busy'];
  return ['live', ''];
}
function renderSync() {
  const [txt, cls] = syncState();
  $('sync').innerHTML = `<i class="dot ${cls}"></i>${esc(txt)}`;
  $('sync').title = S.error || (cls ? 'Sync and storage' : `Block ${S.latest.toLocaleString()} · sync and storage`);
  if (panel === 'sync') renderControl();
}

function renderColls() {
  const at = $('colls').scrollLeft;
  $('colls').innerHTML = [{ key: 'all' }, ...S.collections].map((c) => `<a href="#/${c.key === 'all' ? '' : c.key}" class="${c.key === coll ? 'on' : ''}">${c.key === 'all' ? 'All' : esc(shortName(c.key))}</a>`).join('');
  $('colls').scrollLeft = at;
}

function median(xs) { if (!xs.length) return 0; const s = [...xs].sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; }

const vol = (xs) => xs.reduce((t, s) => t + s.eth, 0);
const eth = (n) => `${fmtEth(n)}<small> ETH</small>`;
function renderStats() {
  const now = Date.now(), D = 86400e3, all = coll === 'all';
  const cs = all ? sales : sales.filter((s) => s.coll === coll), since = (xs, d) => xs.filter((s) => s.at > now - d * D);
  const in1 = since(cs, 1), inR = since(cs, range);
  $('title').textContent = all ? 'All collections' : collName(coll);
  $('sub').innerHTML = !cs.length ? '' : `${plural(inR.length, 'sale')} · ${fmtEth(vol(inR))} ETH${range > 1 ? ` · <b>${in1.length} today</b>` : ''}`;
  document.querySelectorAll('#ranges button').forEach((b) => b.classList.toggle('on', +b.dataset.r === range));
  const tile = (k, v, s, tip = '') => `<div class="stat" title="${tip}"><span>${k}</span><b>${v}</b><small>${s}</small></div>`;
  if (all) {
    $('stats').innerHTML = S.collections.map((c) => {
      const xs = sales.filter((s) => s.coll === c.key), c7 = since(xs, 7), n1 = since(xs, 1).length;
      return `<a class="stat" href="#/${c.key}" title="Median sale over 7 days"><span><i style="background:${collColor(c.key)}"></i>${esc(shortName(c.key))}</span><b>${c7.length ? eth(median(c7.map((s) => s.eth))) : '—'}</b><small>${n1} today</small></a>`;
    }).join('');
    return;
  }
  const in7 = since(cs, 7), keep = Math.min(30, S.days), in30 = since(cs, keep), last = cs.at(-1), loans = acts.filter((a) => a.coll === coll && a.kind === 'loan' && a.at > now - 7 * D).length;
  $('stats').innerHTML = tile('Last sale', last ? eth(last.eth) : '—', last ? ago(last.at) : '') +
    tile('Low, 24h', in1.length ? eth(Math.min(...in1.map((s) => s.eth))) : '—', plural(in1.length, 'sale'), 'The lowest sale: listings aren’t on chain, so there is no true floor') +
    tile('Median, 7d', in7.length ? eth(median(in7.map((s) => s.eth))) : '—', plural(in7.length, 'sale')) +
    tile(`Volume, ${keep}d`, in30.length ? eth(vol(in30)) : '—', plural(in30.length, 'sale')) +
    tile('Loans, 7d', loans, 'Blend');
}
// what sold last, as pictures
let latestSig = '';
function renderLatest() {
  const xs = sales.filter((s) => coll === 'all' || s.coll === coll).slice(-24).reverse(), sig = coll + xs.map((s) => s.hash + s.idx).join();
  if (sig !== latestSig) { // the pictures stay put unless there's a new one
    latestSig = sig;
    $('latest').innerHTML = xs.map((s) => `<a href="#/${s.coll}/${s.id}" title="${esc(collName(s.coll))} #${s.id}"><img loading="lazy" ${imgAttr(s.coll, s.id)} alt="${esc(collName(s.coll))} ${s.id}"><b>${fmtEth(s.eth)}</b><small data-at="${s.at}"></small></a>`).join('');
  }
  $('latest').querySelectorAll('[data-at]').forEach((e) => { e.textContent = ago(+e.dataset.at); });
}

// ---------------------------------------------------------------- chart

const tick = (v) => String(+v.toFixed(3));
// nothing to plot: say why, and what to do about it
function blank(on) {
  $('blank').hidden = !on; $('latest').hidden = !sales.length; if (!on) return;
  const [txt, cls] = syncState(), any = sales.some((s) => coll === 'all' || s.coll === coll);
  $('blank').innerHTML = any ? 'No sales in this range' : S.paused ? '<button class="primary" data-resume>Start syncing</button><span>Reads the last ' + S.days + ' days of sales from Ethereum. About 10 minutes.</span>'
    : cls === 'busy' ? `<div class="bar"><i style="width:${/%/.test(txt) ? txt : '100%'}"></i></div><span>${/%/.test(txt) ? 'Reading history' : esc(txt)}</span>` : cls ? '<button data-sync>Sync settings</button>' : 'No sales yet';
}
let pts = [];
function renderChart() {
  $('tip').hidden = true;
  if (coll === 'all') return renderVolume();
  const svg = $('svg'), box = $('chart').getBoundingClientRect();
  const W = box.width, H = box.height;
  $('charttitle').textContent = 'Sales, ETH';
  const t1 = Date.now(), t0 = t1 - range * 86400e3;
  const cs = sales.filter((s) => s.coll === coll && s.at >= t0);
  const venues = [...new Set(cs.map((s) => s.venue))].filter((v) => VENUE[v]);
  $('legend').innerHTML = Object.entries(VENUE).filter(([v]) => venues.includes(v))
    .map(([, m]) => `<span><i class="${m.ring ? 'ring' : ''}" style="background:${m.c};border-color:${m.c}"></i>${m.label}</span>`).join('') +
    (cs.length > 4 ? `<span><i class="line"></i>Median</span>` : '');
  if (!cs.length || W < 50) { svg.innerHTML = ''; pts = []; blank(!cs.length); return; }
  blank(false);
  // y: clamp to the 2nd–98th percentile so one fat-finger doesn't flatten everything
  const ps = cs.map((s) => s.eth).sort((a, b) => a - b);
  const q = (f) => ps[Math.min(ps.length - 1, Math.max(0, Math.round(f * (ps.length - 1))))];
  let lo = q(0.02), hi = q(0.98);
  if (hi - lo < hi * 0.1) { lo = lo * 0.9; hi = hi * 1.1; }
  const pad = (hi - lo) * 0.08; lo = Math.max(0, lo - pad); hi = hi + pad;
  const L = 34, R = 8, T = 8, B = 22;
  const x = (t) => L + (t - t0) / (t1 - t0) * (W - L - R);
  const y = (p) => T + (1 - (Math.min(hi, Math.max(lo, p)) - lo) / (hi - lo)) * (H - T - B);
  const ticks = niceTicks(lo, hi, 5);
  let g = `<g class="grid">${ticks.map((v) => `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}"/>`).join('')}</g>`;
  g += `<g class="axis">${ticks.map((v) => `<text x="${L - 8}" y="${y(v) + 4}" text-anchor="end">${tick(v)}</text>`).join('')}`;
  const xt = [], hourly = range <= 1, room = Math.max(2, Math.floor((W - L) / 80)), st = Math.ceil((hourly ? 24 : range) / room);
  for (const d = new Date(t0); ;) { if (hourly) d.setHours(d.getHours() + 1, 0, 0, 0); else d.setHours(24, 0, 0, 0); if (+d > t1) break; xt.push(+d); }
  xt.forEach((t, i) => { if (i % st) return; const px = x(t);
    g += `<text x="${px}" y="${H - 4}" text-anchor="${px < L + 24 ? 'start' : px > W - 34 ? 'end' : 'middle'}">${hourly ? new Date(t).toLocaleTimeString(undefined, { hour: 'numeric' }) : new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</text>`; });
  g += '</g>';
  // rolling median of the last 9 sales
  if (cs.length > 4) {
    const line = cs.map((s, i) => [x(s.at), y(median(cs.slice(Math.max(0, i - 8), i + 1).map((z) => z.eth)))]);
    g += `<path class="med" d="M${line.map((p) => p.map((n) => n.toFixed(1)).join(',')).join('L')}"/>`;
  }
  pts = cs.map((s) => ({ s, x: x(s.at), y: y(s.eth) }));
  g += `<line id="cross" class="cross" x1="0" x2="0" y1="${T}" y2="${H - B}" visibility="hidden"/>`;
  g += pts.map((p, i) => { const m = VENUE[p.s.venue] || { c: 'var(--dim)' };
    return `<circle class="d${m.ring ? ' ring' : ''}" data-i="${i}" cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="4.5" style="fill:${m.c};${m.ring ? 'stroke:' + m.c : ''}"/>`; }).join('');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.innerHTML = g;
}
// all collections: volume per day (per hour on 24h), stacked by collection
let bars = [];
function renderVolume() {
  const svg = $('svg'), box = $('chart').getBoundingClientRect();
  const W = box.width, H = box.height;
  const hourly = range <= 1, step = hourly ? 3600e3 : 86400e3;
  $('charttitle').textContent = `Volume per ${hourly ? 'hour' : 'day'}, ETH`; $('legend').innerHTML = ''; // the row above is its key
  const end = hourly ? Math.ceil(Date.now() / step) * step : (() => { const d = new Date(); d.setHours(24, 0, 0, 0); return +d; })();
  const n = hourly ? 24 : range;
  const start = end - n * step;
  const keys = S.collections.map((c) => c.key);
  const bins = Array.from({ length: n }, (_, i) => ({ t: start + i * step, v: Object.fromEntries(keys.map((k) => [k, 0])), c: Object.fromEntries(keys.map((k) => [k, 0])) }));
  for (const s of sales) { const i = Math.floor((s.at - start) / step); if (i >= 0 && i < n && s.coll in bins[i].v) { bins[i].v[s.coll] += s.eth; bins[i].c[s.coll]++; } }
  const tot = (b) => keys.reduce((t, k) => t + b.v[k], 0);
  if (!bins.some(tot)) {
    svg.innerHTML = ''; pts = []; bars = []; blank(true);
    return;
  }
  blank(false); if (W < 50) return;
  const max = Math.max(...bins.map(tot));
  const L = 34, R = 8, T = 8, B = 22;
  const ticks = niceTicks(0, max * 1.05, 4), hi = Math.max(max * 1.05, ticks.at(-1));
  const y = (v) => T + (1 - v / hi) * (H - T - B);
  const bw = (W - L - R) / n, gap = Math.max(Math.min(6, bw * 0.25), bw - 56);
  let g = `<g class="grid">${ticks.map((v) => `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}"/>`).join('')}</g><g class="axis">`;
  g += ticks.map((v) => `<text x="${L - 8}" y="${y(v) + 4}" text-anchor="end">${tick(v)}</text>`).join('');
  const every = Math.ceil(n / Math.max(2, Math.floor((W - L) / 70)));
  bins.forEach((b, i) => { if (i % every === 0) g += `<text x="${L + i * bw + bw / 2}" y="${H - 4}" text-anchor="middle">${hourly ? new Date(b.t).toLocaleTimeString(undefined, { hour: 'numeric' }) : new Date(b.t).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</text>`; });
  g += '</g>';
  bars = [];
  bins.forEach((b, i) => {
    let acc = 0; const x0 = L + i * bw + gap / 2, w = Math.max(1, bw - gap);
    keys.forEach((k) => {
      if (!b.v[k]) return;
      const y1 = y(acc), y2 = y(acc + b.v[k]); acc += b.v[k];
      const h = Math.max(1, y1 - y2 - 2);   // 2px surface gap between stacked segments
      g += `<rect x="${x0.toFixed(1)}" y="${(y1 - h).toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" rx="${Math.min(3, w / 4)}" style="fill:${collColor(k)}"/>`;
    });
    bars.push({ b, x0, w, top: y(acc) });
  });
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.innerHTML = g;
  pts = [];
}
function volTip(ev) {
  const r = $('chart').getBoundingClientRect(), mx = ev.clientX - r.left;
  const bar = bars.find((b) => mx >= b.x0 - 2 && mx <= b.x0 + b.w + 2);
  const tip = $('tip');
  if (!bar) { tip.hidden = true; return; }
  const { b } = bar, hourly = range <= 1;
  const lines = S.collections.filter((c) => b.c[c.key]).map((c) => `<span class="tl"><i style="background:${collColor(c.key)}"></i>${esc(shortName(c.key))}<b>${fmtEth(b.v[c.key])}</b><small>${b.c[c.key]}</small></span>`);
  tip.innerHTML = `<div><b>${hourly ? new Date(b.t).toLocaleString(undefined, { weekday: 'short', hour: 'numeric' }) : new Date(b.t).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })}</b>${lines.join('') || '<small>No sales</small>'}</div>`;
  tip.hidden = false;
  tip.style.left = Math.min(r.width - tip.offsetWidth, Math.max(0, bar.x0 + bar.w + 8)) + 'px';
  tip.style.top = Math.max(0, bar.top - 20) + 'px';
}

function niceTicks(lo, hi, n) {
  const span = hi - lo, step0 = span / n, mag = 10 ** Math.floor(Math.log10(step0));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= step0) || mag * 10;
  const out = []; for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) out.push(+v.toFixed(10));
  return out;
}
function nearest(ev) {
  const r = $('chart').getBoundingClientRect(), mx = ev.clientX - r.left, my = ev.clientY - r.top;
  let best = null, bd = 18 * 18;
  for (const p of pts) { const d = (p.x - mx) ** 2 + (p.y - my) ** 2; if (d < bd) { bd = d; best = p; } }
  return { best, mx, r };
}
$('chart').addEventListener('mousemove', (ev) => {
  if (coll === 'all') return volTip(ev);
  const { best, r } = nearest(ev);
  const tip = $('tip'), cross = $('cross');
  document.querySelectorAll('#svg circle.hot').forEach((c) => c.classList.remove('hot'));
  if (!best) { tip.hidden = true; cross?.setAttribute('visibility', 'hidden'); return; }
  const s = best.s;
  document.querySelector(`#svg circle[data-i="${pts.indexOf(best)}"]`)?.classList.add('hot');
  cross.setAttribute('x1', best.x); cross.setAttribute('x2', best.x); cross.setAttribute('visibility', 'visible');
  tip.innerHTML = `<img ${imgAttr(s.coll, s.id)} alt=""><div><b>${fmtEth(s.eth)} ETH</b>${esc(collName(s.coll))} #${s.id}<small>${esc((VENUE[s.venue] || {}).label || s.venue)} · ${when(s.at)}</small></div>`;
  tip.hidden = false;
  const tw = tip.offsetWidth, th = tip.offsetHeight;
  tip.style.left = (best.x + 14 + tw > r.width ? Math.max(0, best.x - tw - 14) : best.x + 14) + 'px';
  tip.style.top = Math.max(0, best.y - th - 10) + 'px';
});
$('chart').addEventListener('mouseleave', () => { $('tip').hidden = true; $('cross')?.setAttribute('visibility', 'hidden'); });
$('chart').addEventListener('click', (ev) => { const { best } = nearest(ev); if (best && coll !== 'all') go(`#/${best.s.coll}/${best.s.id}`); });

// ---------------------------------------------------------------- feed

function row(a, more) {
  const k = KIND[a.kind] || a.kind, n = more ? more.length : 1;
  let l2;
  if (a.kind === 'mint') l2 = `to ${who(a.to)}`;
  else if (a.kind === 'burn') l2 = `by ${who(a.from)}`;
  else if (a.kind === 'loan') l2 = `to ${who(a.from)}`;
  else if (a.kind === 'repay') l2 = `back to ${who(a.to)}`;
  else if (a.kind === 'seize') l2 = `by ${who(a.to)}`;
  else l2 = `${who(a.from)}<i>→</i>${who(a.to)}`;
  const at = `#/${a.coll}/${a.id}`;
  return `<div class="row${watched(a) ? ' watched' : ''}">
    <a href="${at}"><img loading="lazy" ${imgAttr(a.coll, a.id)} alt=""></a>
    <div class="rb"><div class="l1">${n > 1 ? `<b>${n} ${esc(shortName(a.coll))}</b>` : `<a class="nm" href="${at}">${esc(shortName(a.coll))} #${a.id}</a>`}<span class="kd ${a.kind}"${a.venue ? ` title="${esc(a.venue)}"` : ''}>${k}</span></div>
    <div class="l2">${l2}</div>
    ${n > 1 ? `<div class="th">${more.slice(1, 13).map((b) => `<a href="#/${b.coll}/${b.id}" title="#${b.id}"><img loading="lazy" ${imgAttr(b.coll, b.id)} alt="#${b.id}"></a>`).join('')}${n > 13 ? `<small>+${n - 13}</small>` : ''}</div>` : ''}</div>
    <div class="r">${a.eth ? `<b>${fmtEth(a.eth)}</b>` : ''}<a href="https://etherscan.io/tx/${a.hash}" target="_blank" rel="noopener" title="${when(a.at)} · Etherscan">${ago(a.at)}</a></div>
  </div>`;
}
// a wallet moving a whole bag to another is one thing that happened
function rows(xs) {
  const out = [];
  for (const a of xs) {
    const g = out.at(-1), b = g && g[0];
    if (b && ['move', 'mint', 'burn'].includes(a.kind) && b.kind === a.kind && b.coll === a.coll && b.from === a.from && b.to === a.to && Math.abs(b.at - a.at) < 3600e3) g.push(a); else out.push([a]);
  }
  return out.map((g) => row(g[0], g)).join('');
}
function renderTabs() {
  document.querySelectorAll('.btabs button').forEach((b) => { b.classList.toggle('on', b.dataset.b === tab); b.setAttribute('aria-selected', b.dataset.b === tab); });
  for (const t of ['feed', 'ships', 'watch']) $('p-' + t).hidden = t !== tab;
}
let feedSig = '';
function renderFeed() {
  document.querySelectorAll('#kinds button').forEach((b) => b.classList.toggle('on', b.dataset.k === kind));
  let xs = coll === 'all' ? acts : acts.filter((a) => a.coll === coll);
  if (kind === 'sale') xs = xs.filter((a) => a.kind === 'sale');
  else if (kind === 'loan') xs = xs.filter((a) => ['loan', 'repay', 'seize'].includes(a.kind));
  else if (kind === 'move') xs = xs.filter((a) => ['move', 'mint', 'burn'].includes(a.kind));
  const feed = $('feed'), top = feed.scrollTop, html = xs.length ? rows(xs.slice(0, 250)) : '<div class="empty">Nothing yet</div>';
  if (html === feedSig) return; feedSig = html;
  feed.innerHTML = html; feed.scrollTop = top;
}

// ---------------------------------------------------------------- urbit ids

function renderShips() {
  const seen = new Map();
  for (const a of [...acts, ...sales]) if (coll === 'all' || a.coll === coll) seen.set(a.hash + ':' + a.idx, a);
  const by = {};
  for (const a of seen.values()) {
    for (const [addr, role] of [[a.to, 'in'], [a.from, 'out']]) {
      const ships = S.names[addr]; if (!ships) continue;
      const e = by[addr] || (by[addr] = { addr, ships, buys: 0, sells: 0, moves: 0, last: 0 });
      if (a.kind === 'sale') role === 'in' ? e.buys++ : e.sells++; else e.moves++;
      e.last = Math.max(e.last, a.at);
    }
  }
  const list = Object.values(by).sort((a, b) => b.last - a.last);
  $('ships').innerHTML = list.length ? list.map((e) => {
    const bits = [e.buys && `${e.buys} bought`, e.sells && `${e.sells} sold`, e.moves && `${e.moves} moved`].filter(Boolean).join(' · ');
    return `<a class="shp" href="#/${e.addr}"><span class="sigil">${sigil(e.ships[0], 24)}</span><span class="rb"><b>${esc(e.ships[0])}${e.ships.length > 1 ? ` <small>+${e.ships.length - 1}</small>` : ''}</b><small>${bits}</small></span><small>${ago(e.last)}</small></a>`;
  }).join('') : '<div class="empty">No Urbit IDs trading</div>';
}

function renderWatch() {
  $('watches').innerHTML = settings.watch.map((w, i) => {
    const hits = acts.filter((a) => watchHit(w, a)), last = hits[0];
    return `<div class="wrow"><a href="${pathOf(w)}">${w.t === 'token' ? `<img ${imgAttr(w.c, w.id)} alt="">` : `<span class="sigil">${w.t === 'ship' ? sigil(w.p, 18) : '0x'}</span>`}<span class="rb"><b>${esc(watchLabel(w))}</b>${last ? `<small>${KIND[last.kind] || last.kind} · ${ago(last.at)}</small>` : ''}</span></a><button class="ib" data-unw="${i}" title="Stop watching" aria-label="Stop watching ${esc(watchLabel(w))}">${ICO.x}</button></div>`;
  }).join('');
  if (!$('below').contains(document.activeElement)) $('below').innerHTML = S.collections.map((c) => `<label class="brow"><i style="background:${collColor(c.key)}"></i><span>${esc(c.name)}</span><input type="number" min="0" step="0.01" placeholder="off" value="${settings.below[c.key] || ''}" data-below="${c.key}" aria-label="${esc(c.name)}, ETH"><small>ETH</small></label>`).join('');
  const n = $('notify'), p = 'Notification' in window ? Notification.permission : 'denied';
  n.hidden = p !== 'default'; n.textContent = 'Turn on browser alerts';
}

// ---------------------------------------------------------------- panel

let panel = null; // the path it shows
async function find(q) {
  const r = await fetch(API + '/find?q=' + encodeURIComponent(q), { credentials: 'include' });
  return r.ok ? (await r.json()).map(A) : [];
}
function showPanel(html) { $('panel').innerHTML = html; $('panel').hidden = false; $('browse').hidden = true; sideState(); }
function hidePanel() { panel = null; $('panel').hidden = true; $('browse').hidden = false; sideState(); }
const phead = (pic, name, sub) => `<div class="phead">${pic}<div class="rb"><h2>${name}</h2><small>${sub}</small></div><button class="ib" data-close title="Close" aria-label="Close">${ICO.x}</button></div>`;
const watchBtn = (w) => `<button data-watch='${JSON.stringify(w)}' aria-pressed="${isWatched(w)}">${isWatched(w) ? '★ Watching' : '☆ Watch'}</button>`;
const out = (l, u) => `<a class="btn" href="${u}" target="_blank" rel="noopener">${l}</a>`;
const facts = (xs) => `<dl class="facts">${xs.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>`;
const hist = (xs) => `<div class="lbl">History</div><div class="feed in">${xs ? (xs.length ? rows(xs) : '<div class="empty">Nothing in the last ' + S.days + ' days</div>') : '<div class="empty">Loading</div>'}</div>`;

async function openToken(c, id) {
  const at = panel, addr = collAddr(c);
  const draw = (xs) => {
    const ss = xs ? xs.filter((a) => a.kind === 'sale' && a.eth) : [], owner = xs?.[0]?.to;
    showPanel(phead('', `${esc(collName(c))} #${id}`, owner ? `held by ${who(owner)}` : '&nbsp;') + `<img class="big" ${imgAttr(c, id)} alt="${esc(collName(c))} ${id}">
      <div class="acts">${watchBtn({ t: 'token', c, id })}${out('OpenSea', `https://opensea.io/assets/ethereum/${addr}/${id}`)}${out('Blur', `https://blur.io/eth/asset/${addr}/${id}`)}${out('Etherscan', `https://etherscan.io/nft/${addr}/${id}`)}</div>` +
      (ss.length ? facts([['last sale', `${fmtEth(ss[0].eth)} ETH`], ...(ss.length > 1 ? [['sales', ss.length]] : [])]) : '') + hist(xs));
  };
  draw(null); const xs = (await find(String(id))).filter((a) => a.coll === c); if (panel === at) draw(xs);
}

async function openTokenAll(id) {
  const at = panel, head = phead('', `#${id}`, 'in every collection') + `<div class="picks">${S.collections.map((c) => `<a href="#/${c.key}/${id}"><img ${imgAttr(c.key, id)} alt=""><small>${esc(shortName(c.key))}</small></a>`).join('')}</div>`;
  showPanel(head + hist(null)); const xs = await find(String(id)); if (panel === at) showPanel(head + hist(xs));
}

async function openAddr(addr, ship) {
  const at = panel, ships = S.names[addr] || [], p = ship || ships[0], w = p ? { t: 'ship', p } : { t: 'addr', a: addr };
  const head = phead(p ? `<span class="sigil lg">${sigil(p, 34)}</span>` : '', p ? esc(p) : short(addr), p ? short(addr) : 'wallet') +
    `<div class="acts">${watchBtn(w)}${out('OpenSea', `https://opensea.io/${addr}`)}${out('Etherscan', `https://etherscan.io/address/${addr}`)}<button data-copy="${addr}">Copy address</button></div>`;
  const also = ships.filter((x) => x !== p), extra = also.length ? [['also owns', also.map(esc).join(', ')]] : [];
  showPanel(head + (extra.length ? facts(extra) : '') + hist(null));
  const xs = await find(addr); if (panel !== at) return;
  const b = xs.filter((a) => a.kind === 'sale' && a.to === addr), sd = xs.filter((a) => a.kind === 'sale' && a.from === addr);
  const sum = (ys) => `${ys.length} · ${fmtEth(vol(ys))} ETH`;
  showPanel(head + facts([...(b.length ? [['bought', sum(b)]] : []), ...(sd.length ? [['sold', sum(sd)]] : []), ...extra]) + hist(xs));
}

function openShip(p) {
  const a = Object.entries(S.names).find(([, s]) => s.includes(p)); if (a) return openAddr(a[0], p);
  showPanel(phead(`<span class="sigil lg">${sigil(p, 34)}</span>`, esc(p), 'hasn’t traded') + `<div class="acts">${watchBtn({ t: 'ship', p })}</div>`);
}

// ---------------------------------------------------------------- where we are
//
// #/  #/milady  #/milady/12  #/id/12  #/0x…  #/~ship  #/sync
const go = (h) => { if (location.hash === h) route(); else location.hash = h; };
const base = () => coll === 'all' ? '#/' : '#/' + coll;
function route() {
  if (!S) return;
  const [a = '', b] = decodeURIComponent(location.hash.replace(/^#\/?/, '')).split('/'), known = S.collections.some((c) => c.key === a);
  if (!location.hash && coll !== 'all') return history.replaceState(null, '', base());
  if (!b && (a === '' || known)) { const c = a || 'all'; hidePanel(); if (c !== coll) { coll = c; save('coll', coll); render(); $('feed').scrollTop = $('latest').scrollLeft = 0; } return; }
  panel = a === 'sync' ? 'sync' : location.hash; $('panel').scrollTop = 0;
  if (a === 'sync') renderControl();
  else if (known && /^\d+$/.test(b)) openToken(a, +b);
  else if (a === 'id' && /^\d+$/.test(b || '')) openTokenAll(+b);
  else if (/^0x[0-9a-f]{40}$/i.test(a)) openAddr(a.toLowerCase());
  else if (/^~[a-z-]{3,}$/.test(a)) openShip(a);
  else go(base());
}
addEventListener('hashchange', route);

// ---------------------------------------------------------------- sync controls

async function control(body) {
  try {
    const r = await fetch(API + '/control', { method: 'POST', credentials: 'include', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    if (r.ok) { S = await r.json(); S.allCollections = S.collections; S.collections = S.collections.filter((c) => c.on !== false);
      acts = S.acts.map(A); sales = S.sales.map(A).sort((a, b) => a.at - b.at); if (coll !== 'all' && !S.collections.some((c) => c.key === coll)) coll = 'all'; render(); }
  } catch {}
  renderControl();
}
function renderControl() {
  if (!S || panel !== 'sync') return;
  const kb = Math.round(S.events * 0.25);   // rough: a stored event is ~250 bytes on the loom
  const size = kb > 1024 ? (kb / 1024).toFixed(1) + ' MB' : kb + ' KB';
  const count = (k) => sales.filter((s) => s.coll === k).length;
  const [txt] = syncState();
  showPanel(phead('', 'Sync', S.paused ? 'paused' : txt === 'live' ? `live · block ${S.latest.toLocaleString()}` : esc(txt)) + (S.error ? `<div class="empty bad">${esc(S.error)}</div>` : '') +
    `<div class="acts"><button id="cpause" class="${S.paused ? 'primary' : ''}">${S.paused ? 'Start' : 'Pause'}</button><button id="cclear" class="danger">Clear and re-read</button></div>` +
    facts([['events', `${S.events.toLocaleString()} · about ${size}`], ['wallets checked', S.wallets.toLocaleString()]]) +
    `<div class="lbl">Collections</div>${S.allCollections.map((c) => `<button class="lsw" role="switch" aria-checked="${c.on}" data-toggle="${c.key}"><b style="background:${collColor(c.key)}"></b><span>${esc(c.name)}</span><small>${c.on ? plural(count(c.key), 'sale') : ''}</small><i></i></button>`).join('')}
    <div class="lbl">Keep</div><div class="seg" id="cdays">${[7, 14, 30, 60].map((d) => `<button data-days="${d}" class="${S.days === d ? 'on' : ''}">${d}d</button>`).join('')}</div>`);
  $('cpause').onclick = () => control({ action: S.paused ? 'resume' : 'pause' });
  $('panel').querySelectorAll('[data-toggle]').forEach((el) => {
    el.onclick = () => {
      const c = S.allCollections.find((x) => x.key === el.dataset.toggle);
      if (c.on && !confirm(`Stop syncing ${c.name} and delete its stored history?`)) return;
      control({ action: 'toggle', coll: c.key });
    };
  });
  $('panel').querySelectorAll('[data-days]').forEach((el) => {
    el.onclick = () => {
      const d = +el.dataset.days;
      if (d < S.days && !confirm(`Delete events older than ${d} days?`)) return;
      control({ action: 'days', days: d });
    };
  });
  $('cclear').onclick = () => { if (confirm('Delete all stored chibi data and sync again from scratch?')) control({ action: 'clear' }); };
}

// ---------------------------------------------------------------- events

document.addEventListener('click', async (ev) => {
  const t = ev.target.closest('[data-addr],[data-r],[data-k],[data-b],[data-watch],[data-unw],[data-close],[data-copy],[data-resume],[data-sync]'), d = t && t.dataset;
  if (!t) return;
  if (d.watch) { const w = JSON.parse(d.watch); toggleWatch(w); t.textContent = isWatched(w) ? '★ Watching' : '☆ Watch'; t.setAttribute('aria-pressed', isWatched(w)); }
  else if (d.unw) { settings.watch.splice(+d.unw, 1); saveSettings(); render(); }
  else if (d.addr) go('#/' + d.addr);
  else if (d.r) { range = +d.r; save('range', range); renderStats(); renderChart(); }
  else if (d.k) { kind = d.k; save('kind', kind); renderFeed(); $('feed').scrollTop = 0; }
  else if (d.b) { tab = d.b; save('tab', tab); renderTabs(); }
  else if (d.copy) { try { await navigator.clipboard.writeText(d.copy); t.textContent = 'Copied'; } catch { t.textContent = 'Not copied'; } }
  else if ('close' in d) go(base());
  else if ('resume' in d) { t.disabled = true; control({ action: 'resume' }); }
  else if ('sync' in d) go('#/sync');
});
$('sync').onclick = () => panel === 'sync' ? go(base()) : go('#/sync');
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && panel) go(base()); });
$('search').onsubmit = (e) => {
  e.preventDefault(); const w = S && parseWatch($('q').value); if (!w) return $('q').select();
  $('q').value = ''; $('q').blur(); go(pathOf(w));
};
$('watchform').onsubmit = (e) => {
  e.preventDefault(); const w = S && parseWatch($('watchin').value); if (!w) return $('watchin').select();
  $('watchin').value = '';
  if (w.t === 'any') return go(pathOf(w)); // which one? pick it there
  if (!isWatched(w)) toggleWatch(w);
};
$('below').onchange = (e) => { const k = e.target.dataset.below, v = parseFloat(e.target.value); if (v > 0) settings.below[k] = v; else delete settings.below[k]; saveSettings(); };
$('notify').onclick = async () => { try { await Notification.requestPermission(); } catch {} renderWatch(); };
// the side can be put away; opening something brings it back
function sideState() { const on = sideOn || !!panel; $('explore').classList.toggle('wide', !on); $('explore').classList.toggle('open', !!panel); $('sidebtn').classList.toggle('on', on); $('sidebtn').title = on ? 'Hide the side panel' : 'Show the side panel'; }
$('sidebtn').innerHTML = ICO.side;
$('sidebtn').onclick = () => { if (panel) { sideOn = false; go(base()); } else sideOn = !sideOn; save('side', sideOn ? '1' : '0'); sideState(); };
sideState(); renderTabs();
tell({ vantage: 'app', can: ['go', 'theme'] });
let rt; new ResizeObserver(() => { clearTimeout(rt); rt = setTimeout(() => S && renderChart(), 60); }).observe($('chart'));

refresh();
setInterval(refresh, 20000);
setInterval(() => { if (S) { renderStats(); renderSync(); renderLatest(); } }, 15000);

// a token image that fails to load falls back to the empty placeholder box
document.addEventListener('error', (e) => {
  const t = e.target;
  if (t.tagName === 'IMG' && t.getAttribute('src')) t.setAttribute('src', '');
}, true);
