'use strict';
(() => {
// Refuse to run inside another site's frame (clickjacking).
if (window.top !== window.self) { document.documentElement.textContent = ''; try { window.top.location = window.location.href } catch (e) {} return; }

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const safeUrl = u => { try { const x = new URL(u); return (x.protocol === 'https:' || x.protocol === 'http:') ? x.href : null } catch (e) { return null } };
const rm = () => matchMedia('(prefers-reduced-motion:reduce)').matches;
const IDLE_MS = 15 * 60e3, HIDDEN_MS = 5 * 60e3;

// ---------- unlock ----------
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const te = new TextEncoder();
let KEYS = null, VAULT = null;
const ready = Promise.all([
  fetch('keys.json', {cache: 'no-store'}).then(r => r.json()),
  fetch('vault.json', {cache: 'no-store'}).then(r => r.json())
]).then(([k, v]) => { KEYS = k; VAULT = v }).catch(() => { $('msg').textContent = 'The encrypted data could not be loaded. Reload to try again.' });

const FAIL = 'pv_fail';
const getFail = () => { try { return JSON.parse(localStorage.getItem(FAIL)) || {n: 0, t: 0} } catch (e) { return {n: 0, t: 0} } };
const setFail = f => { try { f ? localStorage.setItem(FAIL, JSON.stringify(f)) : localStorage.removeItem(FAIL) } catch (e) {} };
const waitFor = f => f.n < 3 ? 0 : Math.min(300, 2 ** (f.n - 2)) * 1000 - (Date.now() - f.t);

async function decrypt(password) {
  const k = KEYS.kdf, subtle = crypto.subtle;
  const base = await subtle.importKey('raw', te.encode(password), 'PBKDF2', false, ['deriveKey']);
  const wrapKey = await subtle.deriveKey({name: 'PBKDF2', hash: 'SHA-256', salt: unb64(k.salt), iterations: k.iter}, base, {name: 'AES-GCM', length: 256}, false, ['decrypt']);
  const pkcs8 = await subtle.decrypt({name: 'AES-GCM', iv: unb64(KEYS.wrap.iv), additionalData: te.encode(KEYS.wrap.aad)}, wrapKey, unb64(KEYS.wrap.ct));
  const priv = await subtle.importKey('pkcs8', pkcs8, {name: 'ECDH', namedCurve: 'P-256'}, false, ['deriveBits']);
  const epk = await subtle.importKey('raw', unb64(VAULT.epk), {name: 'ECDH', namedCurve: 'P-256'}, false, []);
  const bits = await subtle.deriveBits({name: 'ECDH', public: epk}, priv, 256);
  const hk = await subtle.importKey('raw', bits, 'HKDF', false, ['deriveKey']);
  const aes = await subtle.deriveKey({name: 'HKDF', hash: 'SHA-256', salt: unb64(VAULT.salt), info: te.encode('phd-vault-v1')}, hk, {name: 'AES-GCM', length: 256}, false, ['decrypt']);
  const gz = await subtle.decrypt({name: 'AES-GCM', iv: unb64(VAULT.iv), additionalData: te.encode('vault-v1|' + VAULT.built)}, aes, unb64(VAULT.ct));
  const stream = new Blob([gz]).stream().pipeThrough(new DecompressionStream('gzip'));
  return await new Response(stream).json();
}

$('unlock').addEventListener('submit', async e => {
  e.preventDefault();
  const msg = $('msg'), btn = $('go'), pw = $('pw');
  if (!window.crypto || !crypto.subtle || !window.DecompressionStream) { msg.textContent = 'This browser cannot decrypt the page. Use a current Chrome, Edge, Firefox or Safari.'; return }
  const f = getFail(), w = waitFor(f);
  if (w > 0) { msg.textContent = `Too many wrong attempts. Try again in ${Math.ceil(w / 1000)} seconds.`; return }
  btn.disabled = true; msg.textContent = 'Unlocking…';
  await ready;
  if (!KEYS || !VAULT) { btn.disabled = false; return }
  let data = null;
  try { data = await decrypt(pw.value) } catch (err) { data = null }
  pw.value = '';
  btn.disabled = false;
  if (!data) { const n = {n: f.n + 1, t: Date.now()}; setFail(n); const w2 = waitFor(n); msg.textContent = 'Wrong password.' + (w2 > 0 ? ` Wait ${Math.ceil(w2 / 1000)} seconds before trying again.` : ''); pw.focus(); return }
  setFail(null); msg.textContent = '';
  start(data);
});

// ---------- locking ----------
function lock() { try { sessionStorage.clear() } catch (e) {} location.replace(location.pathname) }
let idleT = null, hiddenAt = 0;
function armIdle() { clearTimeout(idleT); idleT = setTimeout(lock, IDLE_MS) }
function watchIdle() {
  ['pointerdown', 'keydown', 'wheel', 'touchstart', 'scroll'].forEach(ev => addEventListener(ev, armIdle, {passive: true}));
  document.addEventListener('visibilitychange', () => { if (document.hidden) hiddenAt = Date.now(); else if (hiddenAt && Date.now() - hiddenAt > HIDDEN_MS) lock() });
  setInterval(() => { if (document.hidden && hiddenAt && Date.now() - hiddenAt > HIDDEN_MS) lock() }, 30e3);
  $('lockbtn').onclick = lock; armIdle();
}

// ---------- helpers ----------
const today0 = () => { const t = new Date(); return new Date(t.getFullYear(), t.getMonth(), t.getDate()) };
const dayDiff = iso => { if (!iso) return null; const [y, m, d] = iso.split('-').map(Number); return Math.round((new Date(y, m - 1, d) - today0()) / 864e5) };
const fmtD = (iso, yr) => { const [y, m, d] = iso.split('-').map(Number); return new Date(y, m - 1, d).toLocaleDateString('en-GB', yr ? {day: 'numeric', month: 'short', year: 'numeric'} : {day: 'numeric', month: 'short'}) };
const urg = o => o.dd == null ? 'roll' : o.dd < 0 ? 'past' : o.dd <= 14 ? 'u14' : o.dd <= 60 ? 'u60' : 'later';
const UCV = {u14: '#d6336c', u60: '#f2b705', later: '#1f6fb2', roll: '#9aa8b4', past: '#dbe4eb'}, URANK = {u14: 0, u60: 1, later: 2, roll: 3, past: 4};
const dleft = o => o.dd == null ? 'Rolling' : o.dd < 0 ? `Passed ${-o.dd} day${o.dd === -1 ? '' : 's'} ago` : o.dd === 0 ? 'Closes today' : o.dd === 1 ? '1 day left' : `${o.dd} days left`;
const EU = new Set(['Netherlands','Belgium','Switzerland','Finland','Denmark','Germany','Sweden','Norway','France','Spain','Estonia','Italy','Austria','Ireland','Portugal','Poland','Czech Republic','Czechia','Iceland','Luxembourg','Greece','Slovenia','Hungary','Lithuania','Latvia']);
const region = c => c === 'United Kingdom' ? 'UK' : ['USA', 'Canada', 'United States'].includes(c) ? 'North America' : ['Australia', 'New Zealand'].includes(c) ? 'Australia & NZ' : EU.has(c) ? 'Europe' : 'Other';
const short = u => u.replace(/\s*\(.*?\)\s*/g, ' ').replace(/^University of /, '').replace(/ University( of Technology)?$/, '').replace(/^Universite (de |du )?/, '').trim();
const REF = {letters: ['Letters needed with application', 'let'], contacts: ['Referee contacts only (letters later, if asked)', 'nolet'], optional: ['Letters optional', 'opt'], none: ['No referees at application', 'nolet'], check: ['Referees: check the advert', 'chk'],
  names: ['Referee contacts only (letters later, if asked)', 'nolet']};
const REFORDER = ['none', 'contacts', 'optional', 'letters', 'check'];
const REFSHORT = {none: 'No referees', contacts: 'Contacts only', optional: 'Letters optional', letters: 'Letters with application', check: 'Check advert'};
const isLetters = o => o.ref === 'letters' || o.ref === 'check';
const letterWarn = o => isLetters(o) && o.dd != null && o.dd >= 0 && o.dd <= 21;
const RK = {none: 0, contacts: 1, names: 1, optional: 2, letters: 3, check: 3};
const noLet = o => RK[o.ref] <= 1;
const RBLAB = {none: 'No referees', contacts: 'Contacts only', names: 'Contacts only', optional: 'Letters optional', letters: 'Letters needed', check: 'Check advert'};
const askIso = o => { if (!o.d) return null; const [y, m, d] = o.d.split('-').map(Number); const t = new Date(y, m - 1, d - 21); return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}` };
const askTxt = o => !isLetters(o) ? '' : o.dd == null ? 'Ask referees before you apply' : o.dd < 0 ? '' : o.dd <= 21 ? 'Ask referees today' : `Ask referees by ${fmtD(askIso(o))}`;
const refBlock = o => { const a = askTxt(o); return `<span class="rb rb-${o.ref === 'names' ? 'contacts' : o.ref}" title="${esc(REF[o.ref][0])}">${esc(RBLAB[o.ref])}</span>` + (a ? `<span class="ask${letterWarn(o) ? ' now' : ''}">${esc(a)}</span>` : '') };
const stipTxt = o => { const s = o.stip; if (!s || !s.stated) return 'Stipend not stated'; if (s.usd == null) return `Stipend ${s.amt.toLocaleString('en-GB')} ${s.cur} a ${s.per}`; return `Stipend about ${s.mlocal.toLocaleString('en-GB')} ${s.cur}/month` + (s.band ? ` · ${s.band}` : '') };
const ST = ['Not started', 'Drafting', 'Supervisor emailed', 'Ready to submit', 'Submitted', 'Interview', 'Offer', 'Rejected', 'Withdrawn', 'Not applying'];
const status = o => (o.prog && o.prog['Status']) || 'Not started';
const supTodo = o => o.supfirst && !(o.prog && o.prog['Supervisor contacted on']);
const scoreParts = o => {
  const fit = o.f === 'Very high' ? 35 : o.f === 'High' ? 25 : 15;
  const ref = {none: 15, contacts: 13, names: 13, optional: 11, letters: 4, check: 6}[o.ref] ?? 6;
  const refv = letterWarn(o) ? 0 : ref;
  const time = o.dd == null ? 8 : o.dd < 0 ? 0 : o.dd > 60 ? 10 : o.dd > 30 ? 9 : o.dd > 14 ? 6 : o.dd > 7 ? 3 : 1;
  const s = o.stip || {}, money = s.ratio == null ? 2 : s.ratio >= 1.25 ? 5 : s.ratio >= 1 ? 3 : 1;
  return [['Fit rating', fit, 35, o.f + ' in the tracker'], ['Topic', o.sc_topic ?? 6, 15, o.sc_topic_n || ''], ['Funding certainty', o.sc_fund ?? 8, 20, o.sc_fund_n || ''],
    ['Referee burden', refv, 15, REF[o.ref][0] + (letterWarn(o) ? ', due within 21 days' : '')], ['Time to prepare', time, 10, o.dd == null ? 'Rolling: no fixed date' : dleft(o)], ['Stipend vs costs', money, 5, s.band || 'stipend not stated']];
};
const score = o => scoreParts(o).reduce((a, p) => a + p[1], 0);
const stipBand = o => o.stip && o.stip.stated && o.stip.band ? o.stip.band : 'none';
const place = (el, box, x, y) => { el.style.display = 'block'; const tw = el.offsetWidth, th = el.offsetHeight, W = box.clientWidth, H = box.clientHeight; let lx = x + 14, ly = y - th / 2; if (lx + tw > W - 8) lx = x - 14 - tw; if (lx < 8) lx = 8; ly = Math.max(8, Math.min(H - th - 8, ly)); el.style.left = lx + 'px'; el.style.top = ly + 'px' };
const costTxt = o => o.cost ? `Living ${o.cost.col.toFixed(0)} · rent ${o.cost.rent.toFixed(0)} (${o.cost.place})` : 'No cost data';

// ---------- app ----------
let D = null, OPEN = [], LIVE = [];
function start(data) {
  D = data;
  OPEN = D.open.map((o, i) => Object.assign(o, {i, dd: dayDiff(o.d), rg: region(o.c)}));
  LIVE = OPEN.filter(o => o.dd == null || o.dd >= 0);
  $('lock').hidden = true; $('app').hidden = false; watchIdle();
  header(); refsum(); pipeline(); value(); money(); list(); watch(); loadMap();
}

function header() {
  const c14 = LIVE.filter(o => o.dd != null && o.dd <= 14), vh = LIVE.filter(o => o.f === 'Very high');
  const top = LIVE.filter(o => o.qs && o.qs.k <= 200), ready = LIVE.filter(o => /^yes/i.test(o.pk)), nolet = LIVE.filter(noLet), optn = LIVE.filter(o => o.ref === 'optional').length, warn = LIVE.filter(letterWarn);
  const nxt = LIVE.filter(o => o.dd != null).sort((a, b) => a.dd - b.dd)[0];
  $('hh').innerHTML = `<b>${LIVE.length} open PhD positions</b> fit your profile, and ${c14.length} close in the next 14 days`;
  $('hs').textContent = (nxt ? `Next to close: ${nxt.u}, ${fmtD(nxt.d, true)} (${dleft(nxt).toLowerCase()}). ` : '') + `${vh.length} are rated very high fit, and ${nolet.length} need no referee letters at application${optn ? ` (plus ${optn} where letters are optional)` : ''}` + (warn.length ? `; ${warn.length} that do need letters close within 21 days, which is likely too soon to ask referees.` : '.') + ' Each position shows its QS 2027 world rank, stipend, local living costs and a link to its application folder.';
  $('kf').innerHTML = `<div><b>${LIVE.length}</b><span>open positions</span></div><div class="p"><b>${c14.length}</b><span>close within 14 days</span></div><div class="s"><b>${top.length}</b><span>at QS world top-200 universities</span></div><div class="g"><b>${ready.length}</b><span>packs marked ready; ${LIVE.filter(o => o.pchk && o.pchk.issues.length).length} have something to fix</span></div><div class="g"><b>${nolet.length}</b><span>need no referee letters at application${optn ? `; ${optn} more where letters are optional` : ''}</span></div>`;
  const bd = new Date(D.built.replace('Z', ':00Z'));
  $('upd').textContent = `Updated ${isNaN(bd) ? D.built : bd.toLocaleString('en-GB', {day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit'})} from ${D.source || 'your tracker'}`;
  $('srcnote').textContent = `Positions: ${D.source || 'your Still Open tracker'}${D.source_date ? ' (tracker dated ' + fmtD(D.source_date, true) + ')' : ''}, from your PhD folder on Google Drive. Days left are counted from today in this browser; confirm every date on the official page before applying.`;
}

// ---------- fit, rank and cost ----------
const scv = $('sc'), sfig = $('sfig'), stip = $('stip');
let selI = null, medCost = 0, chartMode = 'all';
document.querySelectorAll('.seg button[data-c]').forEach(b => b.onclick = () => { chartMode = b.dataset.c; document.querySelectorAll('.seg button[data-c]').forEach(x => x.setAttribute('aria-pressed', x === b)); drawSc() });
function value() {
  const withC = LIVE.filter(o => o.cost);
  const cs = withC.map(o => o.cost.plus).sort((a, b) => a - b); medCost = cs.length ? cs[cs.length >> 1] : 50;
  const sweet = LIVE.filter(o => o.qs && o.qs.k <= 200 && o.cost && o.cost.plus < medCost);
  const sv = sweet.filter(o => o.f === 'Very high');
  $('vh').innerHTML = `<b>${sv.length} very-high-fit positions</b> are at QS top-200 universities in places cheaper than the middle of your list`;
  const best = [...sweet].sort((a, b) => RK[a.ref] - RK[b.ref] || (a.f === 'Very high' ? 0 : 1) - (b.f === 'Very high' ? 0 : 1) || URANK[urg(a)] - URANK[urg(b)] || a.cost.plus - b.cost.plus).slice(0, 8);
  $('best').innerHTML = best.length ? best.map(o => `<button type="button" class="bv" data-i="${o.i}"><b>${esc(o.u)}</b><span>QS ${esc(o.qs.r)} · ${esc(costTxt(o))}</span><span>${esc(o.f)} fit · ${esc(dleft(o))}</span><span class="chip ${REF[o.ref][1]}" style="display:inline-block;margin-top:6px">${esc(REFSHORT[o.ref])}</span></button>`).join('') : '<p class="empty">None at the moment.</p>';
  $('best').onclick = e => { const b = e.target.closest('.bv'); if (b) openRow(+b.dataset.i) };
  drawSc(); new ResizeObserver(drawSc).observe(sfig);
}
function drawSc() {
  const W = scv.clientWidth, H = scv.clientHeight; if (!W || !D) return;
  const sm = W < 560, m = {l: sm ? 44 : 60, r: 16, t: 16, b: 46}, band = 34;
  const pts = LIVE.filter(o => o.cost && (chartMode === 'all' || noLet(o)));
  const xs = pts.map(o => o.cost.plus), x0 = Math.floor((Math.min(...xs) - 4) / 10) * 10, x1 = Math.ceil((Math.max(...xs) + 4) / 10) * 10;
  const lx = v => m.l + (v - x0) / (x1 - x0) * (W - m.l - m.r);
  const yTop = m.t, yBot = H - m.b - band;
  const ly = k => yTop + (Math.log(k) - Math.log(1)) / (Math.log(1500) - Math.log(1)) * (yBot - yTop);
  let g = '';
  for (let t = x0; t <= x1; t += 10) g += `<line class="gl" x1="${lx(t)}" x2="${lx(t)}" y1="${m.t}" y2="${H - m.b}"/><text class="ax" x="${lx(t)}" y="${H - m.b + 17}" text-anchor="middle">${t}</text>`;
  [1, 10, 50, 100, 200, 500, 1000].forEach(t => g += `<line class="gl" x1="${m.l}" x2="${W - m.r}" y1="${ly(t)}" y2="${ly(t)}"/><text class="ax" x="${m.l - 6}" y="${ly(t) + 4}" text-anchor="end">${t === 1 ? '1st' : t}</text>`);
  g += `<text class="ax" x="${m.l - 6}" y="${H - m.b - band / 2 + 4}" text-anchor="end">${sm ? 'none' : 'not ranked'}</text>`;
  g += `<rect class="quad" x="${m.l}" y="${yTop}" width="${Math.max(0, lx(medCost) - m.l)}" height="${ly(200) - yTop}"/><text class="ql" x="${m.l + 6}" y="${yTop + 15}">Top 200, cheaper than your median</text>`;
  g += `<text class="ax" x="${(m.l + W - m.r) / 2}" y="${H - 8}" text-anchor="middle">Cost of living plus rent index (New York City = 100)</text>`;
  g += `<text class="ax" transform="translate(13,${(yTop + yBot) / 2}) rotate(-90)" text-anchor="middle">QS 2027 world rank (log scale)</text>`;
  const pos = new Map(), seen = new Map();
  pts.forEach(o => { let x = lx(o.cost.plus), y = o.qs ? ly(o.qs.k) : yBot + band / 2; const key = Math.round(x / 6) + ',' + Math.round(y / 6); const j = seen.get(key) || 0; seen.set(key, j + 1); if (j) { const a = j * 2.4, r = 5 + 3 * Math.sqrt(j); x += Math.cos(a) * r; y += Math.sin(a) * r } pos.set(o.i, [x, y]) });
  [...pts].sort((a, b) => URANK[urg(b)] - URANK[urg(a)]).forEach(o => { const [x, y] = pos.get(o.i), c = UCV[urg(o)], vh = o.f === 'Very high';
    g += `<circle class="pt${o.i === selI ? ' sel' : ''}" data-i="${o.i}" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${vh ? 7 : 6}" fill="${vh ? c : 'transparent'}" stroke="${vh ? '#ffffff' : c}" stroke-width="${vh ? 1 : 2.4}"/>` });
  const placed = [], lab = pts.filter(o => o.f === 'Very high' || (o.dd != null && o.dd <= 30)).sort((a, b) => URANK[urg(a)] - URANK[urg(b)] || (a.qs ? a.qs.k : 9999) - (b.qs ? b.qs.k : 9999));
  for (const o of lab) { const [x, y] = pos.get(o.i), t = short(o.u), w = t.length * 6.3; let ok = false;
    for (const [tx, an] of [[x + 10, 'start'], [x - 10, 'end']]) { const b = an === 'start' ? [tx, y - 8, tx + w, y + 6] : [tx - w, y - 8, tx, y + 6]; if (b[0] < m.l || b[2] > W - 4) continue; if (placed.some(p => !(b[2] < p[0] || b[0] > p[2] || b[3] < p[1] || b[1] > p[3]))) continue; if ([...pos.values()].some(([px, py]) => px > b[0] - 5 && px < b[2] + 5 && py > b[1] - 4 && py < b[3] + 4 && !(px === x && py === y))) continue; placed.push(b); g += `<text class="sl" x="${tx.toFixed(1)}" y="${(y + 4).toFixed(1)}" text-anchor="${an}">${esc(t)}</text>`; ok = true; break }
    if (placed.length > (sm ? 8 : 22)) break }
  scv.innerHTML = g;
}
const pcard = o => `<h3>${esc(o.u)}</h3><div class="c">${esc(o.c)} · ${o.qs ? 'QS 2027 rank ' + esc(o.qs.r) : 'not in the QS ranking'}</div><p>${esc(o.p.length > 150 ? o.p.slice(0, 148) + '…' : o.p)}</p><div class="ops"><span class="dleft ${urg(o)}">${esc(dleft(o))}</span> <span class="fit${o.f === 'Very high' ? ' vh' : ''}">${esc(o.f)}</span><p>${esc(costTxt(o))}</p><p>${esc(stipTxt(o))}</p><p><b>${esc(REF[o.ref][0])}</b>${askTxt(o) ? ' · ' + esc(askTxt(o)) : ''}</p></div>`;
scv.addEventListener('pointerover', e => { const i = e.target.dataset && e.target.dataset.i; if (i == null) return; stip.innerHTML = pcard(OPEN[+i]); place(stip, sfig, +e.target.getAttribute('cx'), +e.target.getAttribute('cy')) });
scv.addEventListener('pointerout', e => { if (e.pointerType === 'mouse') stip.style.display = 'none' });
scv.addEventListener('click', e => { const i = e.target.dataset && e.target.dataset.i; if (i == null) { stip.style.display = 'none'; return } openRow(+i) });

// ---------- referee summary ----------
function refsum() {
  const n = {}; REFORDER.forEach(k => n[k] = 0); LIVE.forEach(o => { const k = o.ref === 'names' ? 'contacts' : o.ref; n[k] = (n[k] || 0) + 1 });
  const tot = LIVE.length || 1, warn = LIVE.filter(letterWarn);
  $('refsum').innerHTML = `<h3>Referees at application</h3><div class="rbar">${REFORDER.filter(k => n[k]).map(k => `<span class="r-${k}" style="width:${(n[k] / tot * 100).toFixed(2)}%" title="${esc(REFSHORT[k])}: ${n[k]}"></span>`).join('')}</div><div class="rleg">${REFORDER.filter(k => n[k]).map(k => `<span><i class="r-${k}"></i>${esc(REFSHORT[k])}: <b>${n[k]}</b></span>`).join('')}</div>${warn.length ? `<p class="c" style="margin:8px 0 0"><b style="color:var(--pink)">Letters due within 21 days:</b> ${warn.map(o => esc(short(o.u)) + ' (' + o.dd + ' days)').join(', ')}</p>` : ''}`;
}

// ---------- pack check ----------
function packHtml(o) { const c = o.pchk; if (!c) return 'Not checked yet.';
  return (c.issues.length ? `<ul class="files">${c.issues.map(t => `<li><b style="color:var(--pink)">${esc(t)}</b></li>`).join('')}</ul>` : '<b style="color:var(--good)">Nothing to fix.</b>') + (c.ok && c.ok.length ? `<span class="c">${c.ok.map(esc).join(' · ')}</span>` : '') }

// ---------- score ----------
function scoreHtml(o) { return `<div class="sbars">${scoreParts(o).map(p => `<div class="sb"><span>${esc(p[0])}</span><div class="sbt"><div style="width:${(p[1] / p[2] * 100).toFixed(0)}%"></div></div><b>${p[1]}/${p[2]}</b><em>${esc(p[3])}</em></div>`).join('')}</div>` }

// ---------- pipeline ----------
function progHtml(o) {
  const p = o.prog || {}, bits = [`Status: <b>${esc(status(o))}</b>${p['Status date'] ? ' (' + esc(fmtD(p['Status date'], true)) + ')' : ''}`];
  if (o.supfirst) bits.push(p['Supervisor contacted on'] ? `Supervisor contacted ${esc(fmtD(p['Supervisor contacted on'], true))}${p['Supervisor reply'] ? ', reply: ' + esc(p['Supervisor reply']) : ''}` : '<b style="color:#9a6a00">Contact the supervisor first; not recorded yet</b>');
  if (isLetters(o)) bits.push(p['Referees asked on'] ? `Referees asked ${esc(fmtD(p['Referees asked on'], true))}${p['Letters confirmed'] ? ', letters: ' + esc(p['Letters confirmed']) : ''}` : '<b style="color:var(--pink)">Referees not asked yet</b>');
  if (p['Notes']) bits.push('Notes: ' + esc(p['Notes']));
  return bits.join('<br>') + '<br><span class="c">Update these in 00_Application_Progress.xlsx in your PhD folder.</span>';
}
function pipeline() {
  const n = {}; ST.forEach(t => n[t] = 0); LIVE.forEach(o => n[status(o)] = (n[status(o)] || 0) + 1);
  const sup = LIVE.filter(supTodo).length, ask = LIVE.filter(o => isLetters(o) && !(o.prog && o.prog['Referees asked on'])).length;
  $('pipe').innerHTML = `<h3>Your applications</h3><div class="pipe">${ST.filter(t => n[t] || ['Not started', 'Drafting', 'Submitted', 'Interview', 'Offer'].includes(t)).map(t => `<button type="button" data-s="${esc(t)}" aria-pressed="false"><b>${n[t]}</b><span>${esc(t)}</span></button>`).join('')}</div><p class="c" style="margin:8px 0 0">${sup} positions say to contact the supervisor first and have no contact recorded; ${ask} need referee letters and have no request recorded.</p>`;
  $('pipe').onclick = e => { const b = e.target.closest('button[data-s]'); if (!b) return; pstat.value = pstat.value === b.dataset.s ? '' : b.dataset.s; $('pipe').querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', x.dataset.s === pstat.value)); list(); $('list').scrollIntoView({behavior: rm() ? 'auto' : 'smooth'}) };
}

// ---------- stipend vs living cost ----------
function stipDetail(o) {
  const s = o.stip; if (!s || !s.stated) return 'Not stated in the tracker yet; the weekly run looks it up.';
  let t = `${s.amt.toLocaleString('en-GB')} ${esc(s.cur)} a ${esc(s.per)} (${esc(s.basis || 'stipend')}; source: ${esc(s.src || 'tracker')}).`;
  if (s.usd != null) t += ` About ${s.mlocal.toLocaleString('en-GB')} ${esc(s.cur)} a month (US$${s.usd.toLocaleString('en-GB')}).`;
  if (s.need_local != null) t += ` Estimated living costs plus a one-bedroom flat outside the centre in ${esc(o.cost.place)}: about ${s.need_local.toLocaleString('en-GB')} ${esc(s.cur)} a month, so the stipend covers ${Math.round(s.ratio * 100)}% of it (${esc(s.band)})${s.gross ? ', before tax' : ''}.`;
  return t;
}
function money() {
  const L = LIVE.filter(o => o.stip && o.stip.stated && o.stip.ratio != null).sort((a, b) => b.stip.ratio - a.stip.ratio);
  const none = LIVE.filter(o => !(o.stip && o.stip.stated));
  const ok = L.filter(o => o.stip.ratio >= 1).length;
  $('mh').innerHTML = `<b>${ok} of ${L.length}</b> stated stipends cover living costs and a one-bedroom flat`;
  const max = Math.max(2.2, ...L.map(o => o.stip.ratio));
  const col = {comfortable: '#1f8a5b', tight: '#f2b705', short: '#d6336c'};
  $('bars').innerHTML = L.map(o => `<div class="br" data-i="${o.i}" role="button" tabindex="0"><div class="bn"><b>${esc(short(o.u))}</b><span>${esc(o.cost.place)} · ${esc(o.stip.basis || '')}</span></div><div class="bt"><div class="bf" style="width:${(o.stip.ratio / max * 100).toFixed(1)}%;background:${col[o.stip.band]}"></div><div class="bm" style="left:${(1 / max * 100).toFixed(1)}%" title="Break-even"></div></div><div class="bv2">${Math.round(o.stip.ratio * 100)}% · ${o.stip.mlocal.toLocaleString('en-GB')} ${esc(o.stip.cur)}</div></div>`).join('');
  $('bars').onclick = e => { const r = e.target.closest('.br'); if (r) openRow(+r.dataset.i) };
  $('bars').onkeydown = e => { if (e.key === 'Enter') { const r = e.target.closest('.br'); if (r) openRow(+r.dataset.i) } };
  $('nostip').textContent = `The black line marks 100%: the stipend just covers costs. No stipend stated yet for ${none.length} positions (mostly North American graduate-school routes and supervisor-led Australian, UK and European posts); the weekly run fills these in from the adverts.`;
  const b = D.basis || {};
  if (b.baseline) $('moneynote').textContent = `Stipend comparison: local monthly costs are estimated from Numbeo's cost of living and rent indices for the city (or country), applied to Numbeo's New York figures of US$${b.baseline.living_usd.toLocaleString('en-GB')} a month for one person excluding rent and US$${b.baseline.rent_1br_outside_usd.toLocaleString('en-GB')} for a one-bedroom flat outside the centre (${b.baseline.source}). Currencies converted at ${b.fx}. Treat these as rough guides: tax, health insurance and visa fees are not included.`;
}

// ---------- list ----------
let pfit = 'all';
const pstat = $('pstat'), psup = $('psup'), ppk = $('ppk');
ST.forEach(t => pstat.insertAdjacentHTML('beforeend', `<option>${esc(t)}</option>`));
const preg = $('preg'), pwin = $('pwin'), pref = $('pref'), psort = $('psort'), ppast = $('ppast'), pq = $('pq'), olist = $('olist');
const linkHtml = o => (o.l || []).map(l => { const u = l.u && safeUrl(l.u); return u ? `<a href="${esc(u)}" target="_blank" rel="noopener noreferrer">${esc(l.t)}</a>` : esc(l.t) }).join(' · ');
const folderHtml = o => { if (!o.folder) return '<span class="chip nofold">No application folder yet</span>'; const u = safeUrl(o.furl);
  return `<a href="${esc(u)}" target="_blank" rel="noopener noreferrer">${esc(o.folder)}</a>${o.fdirect ? '' : ' <span class="c">(opens a Drive search for this folder)</span>'}${o.files && o.files.length ? `<ul class="files">${o.files.map(f => `<li>${esc(f)}</li>`).join('')}</ul>` : ''}` };
function list() {
  const s = pq.value.trim().toLowerCase(), win = pwin.value, showP = ppast.checked, rf = pref.value;
  const dl = (a, b) => (a.dd == null ? 1e5 : a.dd < 0 ? 2e5 - a.dd : a.dd) - (b.dd == null ? 1e5 : b.dd < 0 ? 2e5 - b.dd : b.dd);
  const srt = {sc: (a, b) => score(b) - score(a) || dl(a, b), nl: (a, b) => RK[a.ref] - RK[b.ref] || dl(a, b), d: (a, b) => (a.dd == null ? 1e5 : a.dd < 0 ? 2e5 - a.dd : a.dd) - (b.dd == null ? 1e5 : b.dd < 0 ? 2e5 - b.dd : b.dd) || (a.f === 'Very high' ? 0 : 1) - (b.f === 'Very high' ? 0 : 1),
    q: (a, b) => (a.qs ? a.qs.k : 9999) - (b.qs ? b.qs.k : 9999), s: (a, b) => ((b.stip && b.stip.ratio) || 0) - ((a.stip && a.stip.ratio) || 0), ca: (a, b) => (a.cost ? a.cost.plus : 999) - (b.cost ? b.cost.plus : 999), ra: (a, b) => (a.cost ? a.cost.rent : 999) - (b.cost ? b.cost.rent : 999)}[psort.value];
  const L = OPEN.filter(o => (showP || o.dd == null || o.dd >= 0) && (pfit === 'all' || o.f === pfit) && (!preg.value || o.rg === preg.value) && (!win || (win === 'roll' ? o.dd == null : (o.dd != null && o.dd >= 0 && o.dd <= +win))) && (!ppk.value || (ppk.value === 'fix') === !!(o.pchk && o.pchk.issues.length)) && (!pstat.value || status(o) === pstat.value) && (!psup.value || (psup.value === 'first' ? o.supfirst : supTodo(o))) && (!rf || (rf === 'noletters' ? noLet(o) : (o.ref === rf || (rf === 'contacts' && o.ref === 'names')))) && (!s || (o.u + ' ' + o.c + ' ' + o.p + ' ' + o.w + ' ' + (o.folder || '')).toLowerCase().includes(s))).sort((a, b) => srt(a, b) || a.u.localeCompare(b.u));
  $('pcnt').textContent = `${L.length} shown of ${LIVE.length} open`;
  olist.innerHTML = L.length ? L.map(o => `<details class="op" id="op${o.i}" data-i="${o.i}"><summary><div class="dl"><b>${o.d ? esc(fmtD(o.d)) : '—'}</b><span class="dleft ${urg(o)}">${esc(dleft(o))}</span>${refBlock(o)}</div><div class="ti"><strong>${esc(o.u)}</strong> <span class="cy">${esc(o.c)}</span><div class="pj">${esc(o.p)}</div><div class="chips"><span class="chip q">${o.qs ? 'QS ' + esc(o.qs.r) : 'Not QS-ranked'}</span><span class="chip cost">${esc(costTxt(o))}</span><span class="chip st st-${esc(status(o))}">${esc(status(o))}</span>${supTodo(o) ? '<span class="chip sup">Contact supervisor first</span>' : ''}<span class="chip s-${stipBand(o)}">${esc(stipTxt(o))}</span>${o.folder ? '' : '<span class="chip nofold">No folder yet</span>'}${o.folder && o.pchk && o.pchk.issues.length ? `<span class="chip pk2">Pack: ${o.pchk.issues.length} to fix</span>` : ''}</div></div><div class="ft"><span class="score" title="Overall score out of 100">${score(o)}</span><span class="fit${o.f === 'Very high' ? ' vh' : ''}">${esc(o.f)}</span><span class="pk${/^yes/i.test(o.pk) ? '' : ' no'}">${/^yes/i.test(o.pk) ? 'Pack ready' : 'Pack: partly'}</span></div></summary><div class="body"><dl><dt>Why it fits</dt><dd>${esc(o.w)}</dd><dt>Deadline and next action</dt><dd>${esc(o.a)}</dd><dt>Score ${score(o)} / 100</dt><dd>${scoreHtml(o)}</dd><dt>Your progress</dt><dd>${progHtml(o)}</dd><dt>Referees</dt><dd><b>${esc(REF[o.ref][0])}.</b> ${esc(o.refn || o.refx || '')}${askTxt(o) && !letterWarn(o) ? ` ${esc(askTxt(o))}, 21 days before the deadline.` : ''}${letterWarn(o) ? ` <b style="color:var(--pink)">The deadline is ${o.dd} days away: ask your referees today or treat this one as a stretch.</b>` : ''}</dd><dt>Stipend</dt><dd>${stipDetail(o)}</dd><dt>Documents needed</dt><dd>${esc(o.docs)}</dd>${/^yes/i.test(o.pk) ? '' : `<dt>Pack status</dt><dd>${esc(o.pk)}</dd>`}<dt>Pack check</dt><dd>${packHtml(o)}</dd><dt>Application folder</dt><dd>${folderHtml(o)}</dd><dt>Ranking and living costs</dt><dd>${o.qs ? `QS 2027 world rank ${esc(o.qs.r)} (${esc(o.qs.n)}).` : 'Not in the QS 2027 world ranking.'} ${o.cost ? `Cost of living ${o.cost.col.toFixed(1)}, rent ${o.cost.rent.toFixed(1)}, together ${o.cost.plus.toFixed(1)} on Numbeo's index (New York City = 100), for ${esc(o.cost.place)}.` : ''}</dd><dt>Advert</dt><dd>${linkHtml(o)}</dd></dl></div></details>`).join('') : '<p class="empty">No positions match these filters.</p>';
}
function openRow(i) { if (![...olist.querySelectorAll('.op')].some(el => +el.dataset.i === i)) { pfit = 'all'; document.querySelectorAll('.seg button[data-f]').forEach(x => x.setAttribute('aria-pressed', x.dataset.f === 'all')); [preg, pwin, pref, pq, pstat, psup, ppk].forEach(x => x.value = ''); list() }
  const el = $('op' + i); if (!el) return; el.open = true; selI = i; drawSc(); el.scrollIntoView({behavior: rm() ? 'auto' : 'smooth', block: 'start'}) }
document.querySelectorAll('.seg button[data-f]').forEach(b => b.onclick = () => { pfit = b.dataset.f; document.querySelectorAll('.seg button[data-f]').forEach(x => x.setAttribute('aria-pressed', x === b)); list() });
[preg, pwin, pref, psort, ppast, pstat, psup, ppk].forEach(x => x.onchange = list); pq.oninput = list;
olist.addEventListener('toggle', e => { const el = e.target; if (el.open) { selI = +el.dataset.i; drawSc(); wsel = OPEN[selI].ll ? OPEN[selI].ll.join(',') : null; wrender() } }, true);

function watch() {
  $('wth').textContent = `Watch list (${D.watch.length})`;
  $('owb').innerHTML = D.watch.map(o => `<tr><td><strong>${esc(o.u)}</strong><div class="c">${esc(o.c)}${o.qs ? ' · QS ' + esc(o.qs.r) : ''}</div></td><td>${esc(o.p)}</td><td>${esc(o.s)}</td><td>${o.folder ? `<a href="${esc(safeUrl(o.furl))}" target="_blank" rel="noopener noreferrer">Open folder</a>` : '—'}</td></tr>`).join('');
}

// ---------- map ----------
const wfig = $('wfig'), wm = $('wm'), wgeo = $('wgeo'), wqs = $('wqs'), wdots = $('wdots'), wlbl = $('wlbl'), wtip = $('wtip');
let WORLD = null, proj = null, QS = [], wfit = {s: 1, x: 0, y: 0}, wT = d3.zoomIdentity, ww = 0, wh = 0, places = [], wsel = null;
const wscr = p => [wT.x + wT.k * (wfit.x + wfit.s * p.px), wT.y + wT.k * (wfit.y + wfit.s * p.py)];
function wlayout() { ww = wfig.clientWidth; wh = wfig.clientHeight; if (!WORLD) return; const s = Math.min(ww / WORLD.W, wh / WORLD.H); wfit = {s, x: (ww - WORLD.W * s) / 2, y: (wh - WORLD.H * s) / 2}; wrender() }
function wrender() {
  if (!WORLD) return;
  const tr = `translate(${wT.x},${wT.y}) scale(${wT.k}) translate(${wfit.x},${wfit.y}) scale(${wfit.s})`;
  wgeo.setAttribute('transform', tr); wqs.setAttribute('transform', tr);
  wqs.querySelectorAll('circle').forEach(c => c.setAttribute('r', (1.4 / (wfit.s * Math.sqrt(wT.k))).toFixed(3)));
  wdots.innerHTML = places.map((p, j) => { const [x, y] = wscr(p); return `<circle class="wd${p.key === wsel ? ' sel' : ''}" data-j="${j}" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${p.r}" fill="${UCV[p.u]}"/>` }).join('');
  const placed = [], out = [];
  if (wT.k >= 2.2) for (const p of [...places].sort((a, b) => URANK[a.u] - URANK[b.u] || b.r - a.r)) { const [x, y] = wscr(p); if (x < 0 || y < 0 || x > ww || y > wh) continue; const t = short(p.items[0].u) + (p.items.length > 1 ? ` ×${p.items.length}` : ''), w = t.length * 6.3 + 4, h = 13;
    for (const cx of [x + p.r + 3, x - p.r - 3 - w]) { const b = [cx, y - h / 2, cx + w, y + h / 2]; if (cx < 2 || cx + w > ww - 2) continue; if (placed.some(q => !(b[2] < q[0] || b[0] > q[2] || b[3] < q[1] || b[1] > q[3]))) continue; placed.push(b); out.push(`<text class="wl" x="${cx.toFixed(1)}" y="${(y + 4).toFixed(1)}">${esc(t)}</text>`); break } }
  wlbl.innerHTML = out.join('');
}
const BOX = {world: null, eu: [[-12, 35], [34, 66]], na: [[-128, 15], [-62, 58]], oc: [[112, -47], [179, -10]]};
function boxT(b) { if (!b) return d3.zoomIdentity; const [x0, y0] = proj([b[0][0], b[1][1]]), [x1, y1] = proj([b[1][0], b[0][1]]); const X0 = wfit.x + wfit.s * x0, X1 = wfit.x + wfit.s * x1, Y0 = wfit.y + wfit.s * y0, Y1 = wfit.y + wfit.s * y1; const k = Math.min(40, 0.95 * Math.min(ww / (X1 - X0), wh / (Y1 - Y0))); return d3.zoomIdentity.translate(ww / 2 - k * (X0 + X1) / 2, wh / 2 - k * (Y0 + Y1) / 2).scale(k) }
const wzoom = d3.zoom().scaleExtent([1, 40]).on('zoom', e => { wT = e.transform; wtip.style.display = 'none'; wrender() });
d3.select(wm).call(wzoom).on('dblclick.zoom', null);
$('wbar').querySelectorAll('button[data-z]').forEach(b => b.onclick = () => d3.select(wm).transition().duration(rm() ? 0 : 600).call(wzoom.transform, boxT(BOX[b.dataset.z])));
$('wzi').onclick = () => d3.select(wm).transition().duration(300).call(wzoom.scaleBy, 2);
$('wzo').onclick = () => d3.select(wm).transition().duration(300).call(wzoom.scaleBy, .5);
const mcard = p => p.items.map(pcard).join('');
wdots.addEventListener('pointerover', e => { const j = e.target.dataset.j; if (j == null) return; const p = places[+j], [x, y] = wscr(p); wtip.innerHTML = mcard(p); place(wtip, wfig, x, y) });
wdots.addEventListener('pointerout', e => { if (e.pointerType === 'mouse' && wsel == null) wtip.style.display = 'none' });
wdots.addEventListener('click', e => { const j = e.target.dataset.j; if (j == null) return; e.stopPropagation(); openRow(places[+j].items[0].i) });
wm.addEventListener('click', e => { if (e.target.dataset.j == null) { wsel = null; wtip.style.display = 'none'; wrender() } });
async function loadMap() {
  try {
    const [world, qs] = await Promise.all([fetch('world.json').then(r => r.json()), fetch('qs.json').then(r => r.json())]);
    WORLD = world; QS = qs; proj = d3.geoNaturalEarth1().rotate([world.rot, 0]).scale(world.s).translate(world.t);
    wgeo.innerHTML = world.countries.map(c => `<path class="cty" vector-effect="non-scaling-stroke" d="${esc(c.d)}"/>`).join('');
    wqs.innerHTML = qs.map(a => `<circle class="qd" cx="${+a[6]}" cy="${+a[7]}" r="1"/>`).join('');
    const m = new Map(); LIVE.forEach(o => { if (!o.ll) return; const k = o.ll.join(','); if (!m.has(k)) m.set(k, {key: k, ll: o.ll, items: []}); m.get(k).items.push(o) });
    places = [...m.values()].map(p => { const [px, py] = proj([p.ll[1], p.ll[0]]); const u = p.items.map(urg).sort((a, b) => URANK[a] - URANK[b])[0]; return Object.assign(p, {px, py, u, r: p.items.some(o => o.f === 'Very high') ? 7 : 5}) }).sort((a, b) => URANK[b.u] - URANK[a.u]);
    $('wh').textContent = `Your ${LIVE.length} open positions are spread over ${new Set(LIVE.map(o => o.c)).size} countries`;
    wlayout(); new ResizeObserver(wlayout).observe(wfig);
  } catch (e) { $('wh').textContent = 'The map could not be loaded.' }
}
})();
