'use strict';
/* 文献书库 · 离线全文检索。数据：data/library.js 登记各书；每本书 data/books/<id>/catalog.js + text/vNN.js；页面图 pages/<id>/vNN/PPPP.webp */

const LIB = window.LIBRARY || { name: '文献书库', books: [] };
const BOOKS = new Map();   // id -> book
const DOCS = [];           // 全部文件（跨书）
const DOC = new Map();     // uid -> doc
const TEXT = new Map();    // uid -> {t, p}
const st = { textDone: 0, textTotal: 0, textFailed: [], ready: false, catLoading: false };
const PER_PAGE = 20;
const $app = document.getElementById('app');
const CAN_FETCH_CACHE = /^https?:$/i.test(location.protocol) && typeof fetch === 'function';
const CACHE_VER = String(LIB.version || 'v1');
const TEXT_QUEUE = [];
let idbPromise = null;

function openCacheDb() {
  if (!CAN_FETCH_CACHE || typeof indexedDB === 'undefined') return Promise.resolve(null);
  if (idbPromise) return idbPromise;
  idbPromise = new Promise(res => {
    try {
      const req = indexedDB.open('sk2026_cache_v1', 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('scripts')) db.createObjectStore('scripts');
      };
      req.onsuccess = () => res(req.result);
      req.onerror = () => res(null);
    } catch { res(null); }
  });
  return idbPromise;
}
function idbGet(key) {
  return openCacheDb().then(db => {
    if (!db) return null;
    return new Promise(res => {
      try {
        const tx = db.transaction('scripts', 'readonly');
        const req = tx.objectStore('scripts').get(key);
        req.onsuccess = () => res(typeof req.result === 'string' ? req.result : null);
        req.onerror = () => res(null);
      } catch { res(null); }
    });
  });
}
function idbSet(key, val) {
  return openCacheDb().then(db => {
    if (!db) return;
    return new Promise(res => {
      try {
        const tx = db.transaction('scripts', 'readwrite');
        tx.objectStore('scripts').put(val, key);
        tx.oncomplete = tx.onerror = tx.onabort = () => res();
      } catch { res(); }
    });
  });
}
async function fetchTextWithRetry(url, attempts = 3, timeoutMs = 15000) {
  let lastErr = null;
  for (let i = 0; i < attempts; i++) {
    const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
    const tid = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
    try {
      const resp = await fetch(url, { cache: 'force-cache', signal: ctrl ? ctrl.signal : undefined });
      if (!resp.ok) throw new Error('HTTP ' + resp.status + ' ' + url);
      return await resp.text();
    } catch (e) {
      lastErr = e;
      if (i + 1 < attempts) await new Promise(r => setTimeout(r, 600 * (i + 1)));
    } finally {
      if (tid) clearTimeout(tid);
    }
  }
  throw lastErr || new Error(url);
}
async function loadDataScript(src) {
  if (!CAN_FETCH_CACHE) return loadScript(src);
  const key = CACHE_VER + ':' + src;
  const cached = await idbGet(key);
  if (cached) {
    new Function('window', cached)(window);
    return { fromCache: true };
  }
  const code = await fetchTextWithRetry(src, 3, 15000);
  new Function('window', code)(window);
  void idbSet(key, code);
  return { fromCache: false };
}

/* ---------- 小工具 ---------- */
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const pad = (n, w) => String(n).padStart(w, '0');
const fmt = n => n.toLocaleString('en-US');
function cn(n) {
  const d = '〇一二三四五六七八九';
  if (n < 10) return d[n];
  if (n < 20) return '十' + (n % 10 ? d[n % 10] : '');
  return d[Math.floor(n / 10)] + '十' + (n % 10 ? d[n % 10] : '');
}
function loadScript(src) {
  return new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = src; s.onload = res; s.onerror = () => rej(new Error(src));
    document.head.appendChild(s);
  });
}
function toast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg; t.classList.add('on');
  clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.remove('on'), 1600);
}
async function copy(text, button) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const field = document.createElement('textarea');
    field.value = text;
    field.style.cssText = 'position:fixed;left:0;top:0;opacity:0';
    (button.closest('dialog') || document.body).appendChild(field);
    try {
      field.select();
      if (!document.execCommand('copy')) throw new Error();
    } catch {
      toast('复制失败，请手动选择文字复制');
      return;
    } finally {
      field.remove();
      button.focus({ preventScroll: true });
    }
  }
  if (!button.isConnected) return;
  button.classList.add('copied');
  button.setAttribute('aria-label', '已复制');
  clearTimeout(button.copyTimer);
  button.copyTimer = setTimeout(() => {
    button.classList.remove('copied');
    button.removeAttribute('aria-label');
  }, 1400);
}
const yearOf = d => (d.date_iso ? +d.date_iso.slice(0, 4) : null);
function dateLabel(d) {
  if (!d.date_iso) return d.date_text || '日期未详';
  const [y, m, dd] = d.date_iso.split('-');
  return y + '年' + (m ? +m + '月' : '') + (dd ? +dd + '日' : '');
}
function volLabel(b, v) { return b.volumes.length > 1 ? '第' + cn(v) + '卷' : ''; }
function printed(b, vol, pdf) {
  const v = b.vol[vol]; if (!v || v.offset == null) return null;
  const n = pdf - v.offset; return n > 0 ? n : null;
}
function pageLabel(b, vol, pdf) { const n = printed(b, vol, pdf); return n ? '第' + n + '页' : 'PDF第' + pdf + '页'; }
function pageAt(p, idx) { let pg = p[0][0]; for (const [pdf, off] of p) { if (off <= idx) pg = pdf; else break; } return pg; }
function imgSrc(b, vol, pdf) { return 'pages/' + b.id + '/v' + pad(vol, 2) + '/' + pad(pdf, 4) + '.webp'; }

/* ---------- 载入 ---------- */
function prioritizeVol(bookId, vol) {
  const idx = TEXT_QUEUE.findIndex(([b, v]) => b.id === bookId && v === vol);
  if (idx > 0) TEXT_QUEUE.unshift(TEXT_QUEUE.splice(idx, 1)[0]);
}
async function boot() {
  st.catLoading = true; showLoad();
  for (const entry of LIB.books) {
    try { await loadDataScript(entry.catalog); } catch (e) { console.error('目录载入失败', e); continue; }
    const c = (window.BOOKCAT || {})[entry.id]; if (!c) continue;
    const b = Object.assign({}, c.book, entry, { volumes: c.volumes, docs: c.docs, vol: {} });
    c.volumes.forEach(v => (b.vol[v.vol] = v));
    b.pages = c.volumes.reduce((s, v) => s + v.pdf_pages, 0);
    b.docs.forEach((d, i) => { d.book = b.id; d.uid = b.id + ':' + d.id; d.i = i; DOCS.push(d); DOC.set(d.uid, d); });
    const ys = b.docs.map(yearOf).filter(Boolean);
    b.yFrom = Math.min(...ys); b.yTo = Math.max(...ys);
    b.kinds = [...new Set(b.docs.map(d => d.kind).filter(Boolean))];
    BOOKS.set(b.id, b);
  }
  st.catLoading = false;
  route();
  loadTexts();
}
async function loadTexts(onlyJobs) {
  TEXT_QUEUE.length = 0;
  if (Array.isArray(onlyJobs) && onlyJobs.length) {
    onlyJobs.forEach(j => TEXT_QUEUE.push(j));
    st.textDone = Math.max(0, st.textTotal - TEXT_QUEUE.length);
  } else {
    BOOKS.forEach(b => b.volumes.forEach(v => TEXT_QUEUE.push([b, v.vol])));
    st.textTotal = TEXT_QUEUE.length;
    st.textDone = 0;
  }
  st.textFailed = [];
  st.ready = false;
  const curRoute = parseHash();
  if (curRoute.name === 'doc') {
    const curDoc = DOC.get(curRoute.uid);
    if (curDoc) prioritizeVol(curDoc.book, curDoc.vol);
  } else if (curRoute.name === 'vol') {
    prioritizeVol(curRoute.book, curRoute.vol);
  }
  showLoad();
  const CONCURRENCY = 3;
  const worker = async () => {
    while (TEXT_QUEUE.length) {
      const job = TEXT_QUEUE.shift();
      if (!job) break;
      const [b, vol] = job;
      const revision = b.textRevisions?.[vol];
      const src = 'data/books/' + b.id + '/text/v' + pad(vol, 2) + '.js'
        + (CAN_FETCH_CACHE && revision ? '?v=' + encodeURIComponent(revision) : '');
      try {
        await loadDataScript(src);
        const arr = ((window.TEXT || {})[b.id + ':' + vol]) || [];
        arr.forEach(x => TEXT.set(b.id + ':' + x.id, x));
        if (window.TEXT) delete window.TEXT[b.id + ':' + vol];
        st.textDone++;
        if (rd && rd.d.book === b.id && rd.d.vol === vol && !rd.T && parseHash().uid === rd.d.uid) rd.loadText();
      } catch (e) {
        console.error('全文载入失败', e);
        st.textFailed.push(job);
      } finally {
        showLoad();
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, TEXT_QUEUE.length || 1) }, worker));
  st.ready = st.textFailed.length === 0;
  showLoad();
  matchCache.q = null;
  const r = parseHash();
  if (r.name === 'search') route();
  if (r.name === 'doc' && rd && !rd.T) renderPageText(rd.page);
}
function showLoad() {
  const el = document.getElementById('loadstate');
  if (!el) return;
  if (st.catLoading) { el.textContent = '目录载入中…'; return; }
  if (st.ready) { el.textContent = ''; return; }
  if (TEXT_QUEUE.length === 0 && st.textFailed.length > 0) {
    el.innerHTML = `全文载入失败 ${st.textFailed.length} 卷 <a href="javascript:void(0)" id="retrytexts" style="color:inherit;text-decoration:underline">点此重试</a>`;
    const btn = document.getElementById('retrytexts');
    if (btn) btn.onclick = () => loadTexts(st.textFailed.slice());
    return;
  }
  el.textContent = '全文载入中 ' + st.textDone + '/' + st.textTotal;
}

/* ---------- 检索语法 ----------
   空格 = 并且；A|B = 或者；-词 = 不含；标题:词 = 只查标题。
   繁体自动转简体；字间允许空白/间隔点；日/曰、已/己 互通（扫描识别常混）。 */
const VAR = { '日': '日曰', '曰': '日曰', '已': '已己', '己': '已己' };
const GAP = '[\\s•·・\\ue000-\\ue004]*';
// 繁简不做替换，而是互相包含：输入「乾县」仍能命中原文的「乾」；输入「陕」也能命中识别成「陝」的字。
const S2T = {};
Object.entries(window.T2S || {}).forEach(([t, s]) => { (S2T[s] = S2T[s] || new Set()).add(t); });
const toSimp = s => s;
const reEsc = c => c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
let EXACT = false;
function charRe(c) {
  if (EXACT) return reEsc(c);
  const set = new Set([c, ...(VAR[c] || '')]);
  const s = (window.T2S || {})[c]; if (s) { set.add(s); (S2T[s] || []).forEach(x => set.add(x)); }
  (S2T[c] || []).forEach(x => set.add(x));
  return set.size > 1 ? '[' + [...set].map(reEsc).join('') + ']' : reEsc(c);
}
const termRe = t => [...t].map(charRe).join(EXACT ? '' : GAP);
function parseQuery(q) {
  return (q || '').trim().split(/\s+/).filter(Boolean).map(tok => {
    let neg = false, field = 'all';
    if (tok[0] === '-' && tok.length > 1) { neg = true; tok = tok.slice(1); }
    const m = tok.match(/^(标题|t)[:：](.*)$/); if (m) { field = 'title'; tok = m[2]; }
    const alts = tok.split('|').map(s => toSimp(s.trim())).filter(Boolean);
    if (!alts.length) return null;
    const src = alts.map(termRe).join('|');
    return { neg, field, alts, src, re: new RegExp(src, 'g') };
  }).filter(Boolean);
}
function countRe(re, s, cap) { re.lastIndex = 0; let n = 0, m; while ((m = re.exec(s)) && n < cap) { n++; if (!m[0].length) re.lastIndex++; } return n; }
function allHits(re, s, cap) { const out = []; re.lastIndex = 0; let m; while ((m = re.exec(s)) && out.length < cap) { out.push([m.index, m[0].length]); if (!m[0].length) re.lastIndex++; } return out; }
function hiliteRe(clauses) { const pos = clauses.filter(c => !c.neg); return pos.length ? new RegExp(pos.map(c => c.src).join('|'), 'g') : null; }
function hilite(str, re) {
  if (!re) return esc(str);
  let out = '', last = 0; re.lastIndex = 0; let m;
  while ((m = re.exec(str))) { if (!m[0].length) { re.lastIndex++; continue; } out += esc(str.slice(last, m.index)) + '<mark>' + esc(m[0]) + '</mark>'; last = m.index + m[0].length; }
  return out + esc(str.slice(last));
}

/* 按 q 匹配全部文件（不含筛选），结果缓存 */
const matchCache = { q: null, list: null };
async function matchAll(q, clauses, revision) {
  if (matchCache.q === q && matchCache.x === EXACT && matchCache.list) return matchCache.list;
  const list = [];
  let sliceStart = performance.now();
  for (const d of DOCS) {
    if (!clauses.length) { list.push({ d, score: 0 }); continue; }
    if (performance.now() - sliceStart >= 6) {
      if (window.scheduler?.yield) await window.scheduler.yield();
      else await new Promise(resolve => setTimeout(resolve, 0));
      if (revision !== routeRevision) return null;
      sliceStart = performance.now();
    }
    const T = (TEXT.get(d.uid) || {}).t || '';
    let ok = true, score = 0;
    for (const c of clauses) {
      const inTitle = countRe(c.re, d.title, 5);
      const n = c.field === 'title' ? inTitle : countRe(c.re, T, 2000);
      const found = n > 0 || inTitle > 0;
      if (c.neg ? found : !found) { ok = false; break; }
      if (!c.neg) score += n + inTitle * 30;
    }
    if (ok) list.push({ d, score });
  }
  matchCache.q = q; matchCache.x = EXACT; matchCache.list = list;
  return list;
}

/* ---------- 路由 ---------- */
function parseHash() {
  const hash = location.hash.slice(1) || '/';
  const split = hash.indexOf('?');
  const path = split < 0 ? hash : hash.slice(0, split);
  const P = new URLSearchParams(split < 0 ? '' : hash.slice(split + 1));
  const seg = path.split('/').filter(Boolean);
  if (seg[0] === 'advanced') return { name: 'home', advanced: true, P };
  if (!seg.length) return { name: 'home', P };
  if (seg[0] === 'search') return { name: 'search', P };
  if (seg[0] === 'help') return { name: 'help', P };
  if (seg[0] === 'nav') return { name: 'nav', P };
  if (seg[0] === 'book' && seg[2] === 'vol') return { name: 'vol', book: seg[1], vol: +seg[3], P };
  if (seg[0] === 'book') return { name: 'book', book: seg[1], P };
  if (seg[0] === 'doc') {
    let uid = seg[1];
    try { uid = decodeURIComponent(uid); } catch { /* 不完整的转义交由阅读页显示未找到。 */ }
    return { name: 'doc', uid, P };
  }
  return { name: 'home', P };
}
function go(hash) { location.hash = hash; }
function searchHash(o) {
  const P = new URLSearchParams();
  for (const [k, v] of Object.entries(o)) if (v !== '' && v != null) P.set(k, v);
  return '#/search?' + P.toString();
}
// 每个阅读历史项保留来源，连续读多份文件后仍可回到原结果页。
let readerOrigin = null;
let pendingFacet = null;
$app.addEventListener('click', e => {
  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  const facet = e.target.closest('.fi[data-filter]');
  if (facet) {
    pendingFacet = { hash: facet.hash, key: facet.dataset.filter, top: facet.closest('.facets').scrollTop };
    return;
  }
  const link = e.target.closest('.results .hit a, .toc td.t a');
  if (!link) return;
  readerOrigin = { hash: location.hash, top: window.scrollY, link: link.hash, kind: link.closest('.toc') ? 'volume' : 'search' };
  history.replaceState({ ...history.state, resultOrigin: readerOrigin }, '');
});

const navMarker = document.createElement('span');
navMarker.className = 'nav-marker';
navMarker.setAttribute('aria-hidden', 'true');
let routeRevision = 0;
window.addEventListener('hashchange', route);
function route(event) {
  routeRevision++;
  if (pendingFacet?.hash !== location.hash) pendingFacet = null;
  document.querySelector('dialog.dlg[open]')?.close();
  const r = parseHash();
  if (r.name === 'doc') {
    readerOrigin = history.state?.readerOrigin || readerOrigin;
    if (readerOrigin && !history.state?.readerOrigin) {
      history.replaceState({ ...history.state, readerOrigin }, '');
    }
  } else {
    if (readerOrigin?.hash === location.hash && !history.state?.resultOrigin) {
      history.replaceState({ ...history.state, resultOrigin: readerOrigin }, '');
    }
    readerOrigin = null;
  }
  document.body.className = 'is-' + r.name;
  const nav = r.advanced || r.name === 'search' ? 'adv'
    : ['nav', 'book', 'vol', 'doc'].includes(r.name) ? 'nav' : r.name;
  for (const link of document.querySelectorAll('.navbar [data-nav]')) {
    const current = link.dataset.nav === nav;
    link.classList.toggle('on', current);
    if (current) {
      link.setAttribute('aria-current', 'page');
      moveSelection(navMarker, link);
    } else link.removeAttribute('aria-current');
  }
  const ts = document.querySelector('#topsearch input'); if (ts && r.name !== 'search') ts.value = '';
  if (r.name !== 'doc') window.scrollTo(0, 0);
  if (event?.type === 'hashchange' && r.name === 'home' && $app.querySelector('.advpage')) {
    if (r.advanced) $app.querySelector('.term').focus({ preventScroll: true });
    return;
  }
  ({ home: viewHome, nav: viewNav, search: viewSearch, book: viewBook, vol: viewVol, doc: viewDoc, help: viewHelp })[r.name](r);
}
document.querySelector('[data-nav="adv"]').addEventListener('click', e => {
  if (!e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey && location.hash === '#/advanced') {
    $app.querySelector('.term')?.focus();
  }
});
document.getElementById('topsearch').addEventListener('submit', e => {
  e.preventDefault(); const q = e.target.q.value.trim(); go(searchHash({ q }));
});

/* ---------- 检索框（首页与书页共用） ---------- */
function searchBox(bookId, advFirst) {
  const b = bookId ? BOOKS.get(bookId) : null;
  const kinds = [...new Set([...BOOKS.values()].flatMap(x => x.kinds))];
  const bookOpts = [...BOOKS.values()].map(x => `<option value="${x.id}"${x.id === bookId ? ' selected' : ''}>${esc(x.title)}</option>`).join('');
  if (advFirst) return `
  <div class="adv open advhome" id="adv">
    <h2 class="sec-h">高级检索</h2>
    <div id="advrows"></div>
    <div class="limits">
      <label>范围 <select name="b"><option value="">全部书</option>${bookOpts}</select></label>
      <label>年份 <input name="y1" size="5" placeholder="起"> — <input name="y2" size="5" placeholder="止"></label>
      <label>文种 <select name="k"><option value="">不限</option>${kinds.map(k => `<option>${esc(k)}</option>`).join('')}</select></label>
    </div>
    <div class="foot">
      <span><button type="button" class="ib" id="addrow">＋ 增加一行</button> <button type="button" class="ib" id="advreset">重置</button></span>
      <button type="button" class="btn sm" id="advgo">检　索</button>
    </div>
  </div>
  <form class="bigsearch" id="bigsearch" autocomplete="off" hidden><input name="q"></form>`;
  return `
  <form class="bigsearch" id="bigsearch" autocomplete="off">
    <input name="q" type="search" placeholder="${b ? '在本书中检索全文…' : '检索全部书的全文，例如：救国公粮'}" autofocus>
    <button class="btn">检索</button>
  </form>
  <div class="hints">
    <button type="button" class="advtoggle" id="advtoggle" aria-expanded="false" aria-controls="adv-panel">高级检索</button><span class="sep">|</span>
    <span>多个词用空格隔开表示同时出现；繁体、简体均可输入</span>
  </div>
  <div class="disclosure" id="adv-panel" inert><div><div class="adv open" id="adv">
    <div id="advrows"></div>
    <div class="limits">
      <label>范围 <select name="b"><option value="">全部书</option>${bookOpts}</select></label>
      <label>年份 <input name="y1" size="5" placeholder="起"> — <input name="y2" size="5" placeholder="止"></label>
      <label>文种 <select name="k"><option value="">不限</option>${kinds.map(k => `<option>${esc(k)}</option>`).join('')}</select></label>
    </div>
    <div class="foot">
      <button type="button" class="ib" id="addrow">＋ 增加一行</button>
      <button type="button" class="btn sm" id="advgo">检索</button>
    </div>
  </div></div></div>`;
}
function submitTermOnEnter(rows, submit) {
  rows.addEventListener('keydown', e => {
    if (e.key !== 'Enter' || e.isComposing || e.keyCode === 229 || !e.target.matches('.term')) return;
    e.preventDefault();
    submit();
  });
}
function appendSearchRow(rows, row, removeButton, returnFocus) {
  const slot = document.createElement('div');
  slot.className = 'disclosure field-disclosure';
  const clip = document.createElement('div');
  clip.appendChild(row);
  slot.appendChild(clip);
  rows.appendChild(slot);
  removeButton.onclick = () => {
    returnFocus.focus({ preventScroll: true });
    slot.inert = true;
    Promise.allSettled(slot.getAnimations().map(animation => animation.finished)).then(() => slot.remove());
  };
}
function bindSearchBox(bookId) {
  const f = document.getElementById('bigsearch');
  f.addEventListener('submit', e => { e.preventDefault(); go(searchHash({ q: f.q.value.trim(), b: bookId || '' })); });
  const adv = document.getElementById('adv'), rows = document.getElementById('advrows');
  const addRow = (first, focus = false) => {
    const div = document.createElement('div'); div.className = 'row';
    div.innerHTML = (first ? '<select class="op" disabled><option>　　</option></select>'
      : '<select class="op"><option value="and">并且</option><option value="or">或者</option><option value="not">不含</option></select>')
      + '<select class="fd"><option value="all">全文</option><option value="title">标题</option></select>'
      + '<input class="term" placeholder="检索词">' + (first ? '<span class="x"></span>' : '<button type="button" class="x" title="删除">×</button>');
    if (first) rows.appendChild(div);
    else appendSearchRow(rows, div, div.querySelector('button.x'), document.getElementById('addrow'));
    if (focus) div.querySelector('.term').focus({ preventScroll: true });
  };
  const tg = document.getElementById('advtoggle');
  if (!tg) { [true, false, false].forEach(first => addRow(first)); const rs = document.getElementById('advreset'); rs.onclick = () => { rows.innerHTML = ''; [true, false, false].forEach(first => addRow(first)); adv.querySelectorAll('.limits input').forEach(i => i.value = ''); adv.querySelectorAll('.limits select').forEach(x => x.value = ''); }; }
  else tg.onclick = () => {
    const panel = document.getElementById('adv-panel');
    const opening = panel.inert;
    if (opening && !rows.children.length) { addRow(true); addRow(false); }
    tg.setAttribute('aria-expanded', String(opening));
    panel.inert = !opening;
  };
  document.getElementById('addrow').onclick = () => addRow(false, true);
  submitTermOnEnter(rows, () => document.getElementById('advgo').click());
  document.getElementById('advgo').onclick = () => {
    const toks = [];
    rows.querySelectorAll('.row:not([inert] .row)').forEach((r, i) => {
      const term = r.querySelector('.term').value.replace(/\s+/g, ''); if (!term) return;
      const op = i ? r.querySelector('.op').value : 'and';
      const pre = r.querySelector('.fd').value === 'title' ? '标题:' : '';
      if (op === 'or' && toks.length) toks[toks.length - 1] += '|' + term;
      else toks.push((op === 'not' ? '-' : '') + pre + term);
    });
    const y1 = adv.querySelector('[name=y1]').value.trim(), y2 = adv.querySelector('[name=y2]').value.trim();
    go(searchHash({ q: toks.join(' '), b: adv.querySelector('[name=b]').value, y: (y1 || y2) ? (y1 || '0') + '-' + (y2 || '9999') : '', k: adv.querySelector('[name=k]').value }));
  };
  if (bookId) adv.querySelector('[name=b]').value = bookId;
}

/* ---------- 首页：高级检索（左：文献数据库勾选树；右：检索框） ---------- */
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

function moveSelection(marker, target) {
  if (marker.parentElement === target) return;
  const from = marker.isConnected ? marker.getBoundingClientRect() : null;
  marker.getAnimations().forEach(animation => animation.cancel());
  target.prepend(marker);
  if (!from || reducedMotion.matches) return;
  const to = marker.getBoundingClientRect();
  if (!to.width) return;
  const scale = Number(getComputedStyle(document.body).zoom) || 1;
  marker.animate([
    { transform: `translate(${(from.left - to.left) / scale}px,${(from.top - to.top) / scale}px) scaleX(${from.width / to.width})` },
    { transform: 'none' }
  ], { duration: 195, easing: 'cubic-bezier(.22,.8,.2,1)' });
}

function viewHome(r) {
  const books = [...BOOKS.values()];
  const yrs = books.flatMap(b => [b.yFrom, b.yTo]), yMin = Math.min(...yrs), yMax = Math.max(...yrs);
  const yOpts = sel => Array.from({ length: yMax - yMin + 1 }, (_, i) => yMin + i).map(y => `<option${y === sel ? ' selected' : ''}>${y}年</option>`).join('');
  const kinds = [...new Set(books.flatMap(x => x.kinds))];
  $app.innerHTML = `
  <div class="crumbs"><a href="#/">首页</a> &gt;&gt; 文献检索 &gt;&gt; 高级检索</div>
  <div class="advpage">
    <aside class="dbpanel">
      <div class="ph">文献数据库</div>
      <div class="tree">
        <div class="tn"><button type="button" class="tg" aria-label="展开或收起书库" aria-controls="book-branches" aria-expanded="true">−</button><label><input type="checkbox" class="ck-all" checked> 书库全部</label></div>
        <div id="book-branches" class="disclosure"><div>
        ${books.map(b => `
        <div class="tn l1"><button type="button" class="tg" aria-label="展开或收起各卷" aria-controls="kids-${b.id}" aria-expanded="true">−</button><label><input type="checkbox" class="ck-book" data-b="${b.id}" checked> ${esc(b.title)}（${b.yFrom}～${b.yTo}）</label></div>
        <div class="kids disclosure" id="kids-${b.id}"><div>
          ${b.volumes.map(v => `<div class="tn l2"><label><input type="checkbox" class="ck-vol" data-b="${b.id}" data-v="${v.vol}" checked> 第${cn(v.vol)}卷（${esc(rangeLabel(v.date_from, v.date_to))}）</label></div>`).join('')}
        </div></div>`).join('')}
        </div></div>
      </div>
      <div class="tfoot"><label><input type="checkbox" class="ck-all2" checked> 全选</label></div>
    </aside>
    <section class="advmain">
      <div class="tabs"><span class="tab on">正文</span></div>
      <div class="advbox">
        <div id="advrows"></div>
        <div class="arow lim">
          <span class="pm"></span>
          <select name="y1">${yOpts(yMin)}</select><span class="tilde">～</span><select name="y2">${yOpts(yMax)}</select>
          <select name="k"><option value="">文种：不限</option>${kinds.map(k => `<option value="${esc(k)}">${esc(k)}</option>`).join('')}</select>
          <span class="grow"></span>
          <select name="mode"><option value="new">重新检索</option><option value="within">在结果中检索</option></select>
        </div>
      </div>
      <div class="advnote">说明：多行条件之间按左侧“与 / 或 / 非”组合；“模糊”可容忍扫描识别常见错字和繁简差异，“精确”只查原字。共收书 ${books.length} 种 ${books.reduce((n, b) => n + b.volumes.length, 0)} 卷，文件 ${fmt(DOCS.length)} 份。</div>
      <div class="shelf">
        <div class="shelf-h"><span>馆藏图书</span><a href="#/nav">全部书目 &gt;&gt;</a></div>
        ${books.map(b => `<div class="shelf-book">
          <div class="fanbox">${coverFan(b)}</div>
          <div class="shelf-info"><a class="bk-title" href="#/book/${b.id}">${esc(b.title)}</a>
            <div class="bk-meta"><span>${esc(b.publisher)}，${b.year}年</span><span>${b.volumes.length}卷</span><span>${b.yFrom}—${b.yTo}年</span><span>${fmt(b.docs.length)}份文件</span></div>
            <p class="bk-desc">${esc(b.desc || '')}</p>
            <div class="bk-links"><a href="#/book/${b.id}">本书简介</a><a href="#/search?b=${b.id}">浏览全部文件</a></div></div>
        </div>`).join('')}
      </div>
    </section>
  </div>`;
  const rows = document.getElementById('advrows');
  const addRow = (first, focus = false) => {
    const div = document.createElement('div'); div.className = 'arow';
    div.innerHTML = `<button type="button" class="pm" aria-label="${first ? '增加检索条件' : '删除此条件'}">${first ? '+' : '−'}</button>`
      + (first ? '<span class="opph"></span>' : '<select class="op"><option value="and">与</option><option value="or">或</option><option value="not">非</option></select>')
      + '<select class="fd"><option value="all">全字段</option><option value="title">标题</option></select>'
      + '<input class="term" type="text">'
      + '<select class="mt"><option value="fuzzy">模糊</option><option value="exact">精确</option></select>'
      + (first ? '<button type="button" class="gobtn" id="advgo">检 索</button>' : '<span class="gobtn ph2"></span>');
    if (first) {
      rows.appendChild(div);
      div.querySelector('.pm').onclick = () => addRow(false, true);
      return;
    }
    appendSearchRow(rows, div, div.querySelector('.pm'), rows.querySelector('.pm'));
    if (focus) div.querySelector('.term').focus({ preventScroll: true });
  };
  addRow(true);
  submitTermOnEnter(rows, doSearch);
  const $q = sel => $app.querySelector(sel);
  const volumes = [...$app.querySelectorAll('.ck-vol')];
  const allToggles = [...$app.querySelectorAll('.ck-all,.ck-all2')];
  const booksToggles = [...$app.querySelectorAll('.ck-book')];
  function syncScope(toggle, children) {
    const count = children.filter(c => c.checked).length;
    toggle.checked = count > 0 && count === children.length;
    toggle.indeterminate = count > 0 && count < children.length;
  }
  $q('.dbpanel').addEventListener('change', e => {
    const input = e.target;
    if (allToggles.includes(input)) volumes.forEach(c => { c.checked = input.checked; });
    for (const book of booksToggles) {
      const children = volumes.filter(c => c.dataset.b === book.dataset.b);
      if (input === book) children.forEach(c => { c.checked = book.checked; });
      syncScope(book, children);
    }
    allToggles.forEach(c => syncScope(c, volumes));
  });
  $app.querySelectorAll('.tree .tg').forEach(button => {
    button.onclick = () => {
      const panel = document.getElementById(button.getAttribute('aria-controls'));
      const collapse = button.getAttribute('aria-expanded') === 'true';
      button.setAttribute('aria-expanded', String(!collapse));
      button.textContent = collapse ? '+' : '−';
      panel.inert = collapse;
    };
  });
  function doSearch() {
    const toks = []; let exact = false;
    rows.querySelectorAll('.arow:not([inert] .arow)').forEach((r, i) => {
      const term = r.querySelector('.term').value.replace(/\s+/g, ''); if (!term) return;
      const op = i ? r.querySelector('.op').value : 'and';
      const pre = r.querySelector('.fd').value === 'title' ? '标题:' : '';
      if (r.querySelector('.mt').value === 'exact') exact = true;
      if (op === 'or' && toks.length) toks[toks.length - 1] += '|' + term;
      else toks.push((op === 'not' ? '-' : '') + pre + term);
    });
    let q = toks.join(' ');
    if ($q('[name=mode]').value === 'within' && sessionStorage.lastQ) q = (sessionStorage.lastQ + ' ' + q).trim();
    // 范围：只选了一本书的部分卷 → b + v 列表；全选 → 不限
    const picked = [...$app.querySelectorAll('.ck-vol:checked')].map(c => [c.dataset.b, +c.dataset.v]);
    const total = $app.querySelectorAll('.ck-vol').length;
    if (!picked.length) { toast('请在左侧至少勾选一卷'); return; }
    let b = '', v = '';
    const bset = [...new Set(picked.map(x => x[0]))];
    if (picked.length < total) { if (bset.length === 1) { b = bset[0]; const bk = BOOKS.get(b); if (picked.length < bk.volumes.length) v = picked.map(x => x[1]).join(','); } else b = bset.join(','); }
    const y1 = parseInt($q('[name=y1]').value), y2 = parseInt($q('[name=y2]').value);
    const y = (y1 !== yMin || y2 !== yMax) ? Math.min(y1, y2) + '-' + Math.max(y1, y2) : '';
    go(searchHash({ q, b, v, y, k: $q('[name=k]').value, m: exact ? 'exact' : '' }));
  }
  document.getElementById('advgo').onclick = doSearch;
  if (r?.advanced) rows.querySelector('.term').focus({ preventScroll: true });
  bindFans($app);
}

/* ---------- 封面扇面 ---------- */
function coverSrc(b, vol) { return b.cover ? b.cover.replace('{vv}', pad(vol, 2)) : ''; }
function coverFan(b, size) {
  const n = b.volumes.length, mid = (n - 1) / 2;
  const items = b.volumes.map((v, i) => {
    const src = coverSrc(b, v.vol), cap = `${volLabel(b, v.vol) || esc(b.title)}　${esc(rangeLabel(v.date_from, v.date_to))}　${fmt(v.doc_count)}份文件`;
    return `<a class="fc" href="#/book/${b.id}/vol/${v.vol}" style="--o:${(i - mid).toFixed(1)};--z:${i}" data-cap="${cap}"><span class="fc-cover">`
      + (src ? `<img src="${src}" alt="${volLabel(b, v.vol)}封面" loading="lazy" onerror="this.remove()">` : '')
      + `<span class="fc-n">${b.volumes.length > 1 ? cn(v.vol) : ''}</span></span></a>`;
  }).join('');
  return `<div class="fan ${size || ''}" style="--n:${n}">${items}</div><div class="fan-cap">将鼠标移到封面上查看各卷，点击进入目录</div>`;
}
function bindFans(root) {
  root.querySelectorAll('.fanbox').forEach(box => {
    const cap = box.querySelector('.fan-cap'), def = cap.textContent;
    function describe(link) {
      const label = link?.dataset.cap || def;
      if (cap.textContent === label) return;
      cap.textContent = label;
      cap.getAnimations().forEach(animation => animation.cancel());
      if (!reducedMotion.matches) cap.animate(
        [{ opacity: 0.4, transform: 'translateY(3px)' }, { opacity: 1, transform: 'none' }],
        { duration: 145, easing: 'ease-out' }
      );
    }
    for (const link of box.querySelectorAll('.fc')) {
      link.onmouseenter = link.onfocus = () => describe(link);
      link.onmouseleave = e => {
        if (!e.relatedTarget?.closest?.('.fc')) describe(box.querySelector('.fc:focus-visible'));
      };
    }
    box.onmouseleave = () => describe(box.querySelector('.fc:focus-visible'));
    box.onfocusout = e => { if (!box.contains(e.relatedTarget)) describe(box.querySelector('.fc:hover')); };
  });
}

/* ---------- 文献导航：书架 ---------- */
function viewNav() {
  const books = [...BOOKS.values()];
  $app.innerHTML = `
  <div class="crumbs"><a href="#/">首页</a> &gt;&gt; 文献导航</div>
  <div class="navpage">
      ${books.map(b => `
      <div class="bookrow">
        <div class="fanbox sm">${coverFan(b, 'sm')}</div>
        <div class="bk-main">
          <a class="bk-title" href="#/book/${b.id}">${esc(b.title)}</a>
          <div class="bk-meta"><span>${esc(b.editor || '')}编</span><span>${esc(b.publisher)}，${b.year}年</span><span>${b.volumes.length}卷</span><span>${b.yFrom}—${b.yTo}年</span><span>${fmt(b.docs.length)}份文件</span></div>
          <p class="bk-desc">${esc(b.desc || '')}</p>
          <div class="bk-vols">${b.volumes.map(v => `<a href="#/book/${b.id}/vol/${v.vol}">第${cn(v.vol)}卷<small>${esc(rangeLabel(v.date_from, v.date_to))}</small></a>`).join('')}</div>
        </div>
        <div class="bk-links"><a href="#/book/${b.id}">简介</a><a href="#/search?b=${b.id}">浏览全部文件</a></div>
      </div>`).join('') || '<p class="empty">书目数据未载入。</p>'}
  </div>`;
  bindFans($app);
}

/* ---------- 检索结果 ---------- */
async function viewSearch(r) {
  const revision = routeRevision;
  const P = r.P, q = P.get('q') || '', b = P.get('b') || '', vs = (P.get('v') || '').split(',').filter(Boolean).map(Number), v = vs.length === 1 ? vs[0] : 0, y = P.get('y') || '', k = P.get('k') || '', m = P.get('m') || '';
  const bs = b ? b.split(',') : [];
  EXACT = m === 'exact'; if (q) sessionStorage.lastQ = q;
  const sort = P.get('s') || (q ? 'rel' : 'time'), page = +P.get('p') || 1;
  document.querySelector('#topsearch input').value = q;
  const clauses = parseQuery(q);
  if (clauses.length && !st.ready) {
    $app.innerHTML = `<div class="results"><div></div><div class="empty">正在载入全文（${st.textDone}/${st.textTotal}），稍候自动出结果…</div></div>`;
    return;
  }
  if (clauses.length && (matchCache.q !== q || matchCache.x !== EXACT)) {
    $app.innerHTML = '<div class="empty" role="status">正在检索…</div>';
  }
  const all = await matchAll(q, clauses, revision);
  if (!all || revision !== routeRevision) return;
  const [y1, y2] = y ? (y.includes('-') ? y.split('-').map(Number) : [+y, +y]) : [0, 0];
  const pass = (x, skip) => {
    const d = x.d;
    if (skip !== 'b' && bs.length && !bs.includes(d.book)) return false;
    if (skip !== 'v' && bs.length === 1 && vs.length && !vs.includes(d.vol)) return false;
    if (skip !== 'y' && y) { const yy = yearOf(d); if (!yy || yy < y1 || yy > y2) return false; }
    if (skip !== 'k' && k && d.kind !== k) return false;
    return true;
  };
  const res = all.filter(x => pass(x));
  if (sort === 'rel') res.sort((a, c) => c.score - a.score || cmpTime(a.d, c.d)); else res.sort((a, c) => cmpTime(a.d, c.d));
  const counts = (key, fn) => { const m = new Map(); all.forEach(x => { if (pass(x, key)) { const kk = fn(x.d); if (kk != null) m.set(kk, (m.get(kk) || 0) + 1); } }); return m; };
  const link = o => searchHash(Object.assign({ q, b, v: vs.join(','), y, k, m, s: P.get('s') || '' }, o, o.p ? {} : { p: '' }));

  // 分面
  const fb = counts('b', d => d.book);
  const facetBooks = BOOKS.size > 1 ? facet('书', [...BOOKS.values()].map(x => [x.id, x.short || x.title, fb.get(x.id) || 0]), b, id => link({ b: id === b ? '' : id, v: '' })) : '';
  let facetVol = '';
  if (bs.length === 1) { const bk = BOOKS.get(b), fv = counts('v', d => d.vol); facetVol = facet('卷', bk.volumes.map(x => [x.vol, '第' + cn(x.vol) + '卷', fv.get(x.vol) || 0]), v, id => link({ v: id === v ? '' : id })); }
  const fy = counts('y', yearOf);
  const years = [...fy.keys()].sort((a, c) => a - c);
  const facetYear = facet('年份', years.map(yy => [yy, yy + '年', fy.get(yy)]), y && y1 === y2 ? y1 : null, id => link({ y: String(id) === y ? '' : id }));
  const fk = counts('k', d => d.kind);
  const facetKind = facet('文种', [...fk.entries()].sort((a, c) => c[1] - a[1]).map(([kk, n]) => [kk, kk, n]), k, id => link({ k: id === k ? '' : id }));

  const chips = [];
  if (bs.length) chips.push(['范围：' + bs.map(x => (BOOKS.get(x) || {}).title).join('、'), link({ b: '', v: '' })]);
  if (vs.length) chips.push([vs.map(x => '第' + cn(x) + '卷').join('、'), link({ v: '' })]);
  if (m === 'exact') chips.push(['精确匹配', link({ m: '' })]);
  if (y) chips.push(['年份：' + (y1 === y2 ? y1 : (y1 || '') + '—' + (y2 === 9999 ? '' : y2)), link({ y: '' })]);
  if (k) chips.push(['文种：' + k, link({ k: '' })]);

  const pages = Math.max(1, Math.ceil(res.length / PER_PAGE)), cur = Math.min(page, pages);
  const slice = res.slice((cur - 1) * PER_PAGE, cur * PER_PAGE);
  const hre = hiliteRe(clauses);
  $app.innerHTML = `
  <div class="results">
    <aside class="facets">${facetBooks}${facetVol}${facetYear}${facetKind}</aside>
    <section>
      <div class="reshead">
        <span class="count">${q ? '检索“' + esc(q) + '”，' : ''}共 <b class="num">${fmt(res.length)}</b> 份文件</span>
        <span class="chips">${chips.map(([t, h]) => `<a class="chip" href="${h}" title="取消此条件">${esc(t)}</a>`).join('')}</span>
        <span class="sort">排序${q ? `<a href="${link({ s: 'rel' })}" class="${sort === 'rel' ? 'on' : ''}">相关度</a>` : ''}<a href="${link({ s: 'time' })}" class="${sort === 'time' ? 'on' : ''}">时间</a></span>
      </div>
      ${slice.length ? slice.map(x => hitHtml(x, q, hre)).join('') : '<div class="empty">没有找到符合条件的文件。可以减少检索词，或去掉左侧的筛选条件。</div>'}
      ${pager(cur, pages, n => link({ p: n }))}
    </section>
  </div>`;
  if (pendingFacet?.hash === location.hash) {
    const same = [...$app.querySelectorAll('.fi')].find(el => el.dataset.filter === pendingFacet.key);
    same?.focus({ preventScroll: true });
    $app.querySelector('.facets').scrollTop = pendingFacet.top;
    pendingFacet = null;
  } else restoreListPosition('.hit a');
}
function restoreListPosition(selector) {
  const origin = history.state?.resultOrigin;
  if (origin?.hash !== location.hash) return;
  const entry = [...$app.querySelectorAll(selector)].find(link => link.hash === origin.link);
  entry?.focus({ preventScroll: true });
  window.scrollTo(0, origin.top);
}
function cmpTime(a, c) {
  return (a.date_iso || '9999').localeCompare(c.date_iso || '9999') || a.book.localeCompare(c.book) || a.vol - c.vol || a.i - c.i;
}
function facet(title, items, on, href) {
  items = items.filter(it => it[2] > 0 || String(it[0]) === String(on));
  if (!items.length) return '';
  return `<div class="facet"><h3>${title}${on != null && on !== '' && on !== 0 ? `<a href="${href(on)}">清除</a>` : ''}</h3>${items.map(([id, label, n]) =>
    `<a data-filter="${esc(title + '/' + id)}" class="fi${String(id) === String(on) ? ' on' : ''}" href="${href(id)}"><span>${esc(label)}</span><span class="c num">${fmt(n)}</span></a>`).join('')}</div>`;
}
function pager(cur, pages, href) {
  if (pages <= 1) return '';
  const nums = new Set([1, pages, cur - 2, cur - 1, cur, cur + 1, cur + 2].filter(n => n >= 1 && n <= pages));
  let out = '', prev = 0;
  [...nums].sort((a, c) => a - c).forEach(n => { if (n - prev > 1) out += '<span>…</span>'; out += n === cur ? `<span class="on num">${n}</span>` : `<a class="num" href="${href(n)}">${n}</a>`; prev = n; });
  return `<nav class="pager">${cur > 1 ? `<a href="${href(cur - 1)}">上一页</a>` : ''}${out}${cur < pages ? `<a href="${href(cur + 1)}">下一页</a>` : ''}</nav>`;
}
function hitHtml(x, q, hre) {
  const d = x.d, b = BOOKS.get(d.book), T = TEXT.get(d.uid);
  const qs = q ? '?q=' + encodeURIComponent(q) : '';
  const meta = [BOOKS.size > 1 ? b.short || b.title : '', volLabel(b, d.vol), pageLabel(b, d.vol, d.pdf_start), dateLabel(d), d.kind && d.kind !== '其他' ? d.kind : '']
    .filter(Boolean).map(s => `<span>${esc(s)}</span>`).join('');
  let snips = '';
  const hits = T && hre ? allHits(hre, T.t, 400) : [];
  if (hits.length) {
    const wins = []; let end = -1;
    hits.forEach(([a, len], hi) => { if (a >= end && wins.length < 2) { wins.push([a, len, hi]); end = a + len + 60; } });
    snips = wins.map(([a, len, hi]) => {
      const s = Math.max(0, a - 40), e = Math.min(T.t.length, a + len + 50);
      const txt = T.t.slice(s, e).replace(/[-]/g, '').replace(/\n/g, ' ');
      return `<a class="snip" href="#/doc/${d.uid}?q=${encodeURIComponent(q)}&h=${hi}"><span class="pg">${pageLabel(b, d.vol, pageAt(T.p, a))}</span>${s > 0 ? '…' : ''}${hilite(txt, hre)}${e < T.t.length ? '…' : ''}</a>`;
    }).join('');
    if (hits.length > wins.length) snips += `<div class="more">本文共 ${hits.length >= 400 ? '400+' : hits.length} 处命中</div>`;
  }
  return `<div class="hit"><a class="t" href="#/doc/${d.uid}${qs}">${titleHtml(d, hre)}</a><div class="meta">${meta}</div>${snips}</div>`;
}
function titleHtml(d, hre) {
  const main = d.main || d.title;
  return hilite(main, hre) + (d.sub ? '<span class="s">——' + hilite(d.sub, hre) + '</span>' : '');
}

/* ---------- 书的简介页 ---------- */
function viewBook(r) {
  const b = BOOKS.get(r.book); if (!b) return notFound();
  const paras = introParas(b.intro_text || '');
  $app.innerHTML = `
  <div class="about">
    <div>
      <div class="crumb"><a href="#/nav">文献导航</a> / ${esc(b.title)}</div>
      <h1>${esc(b.title)}</h1>
      <p class="lead">${esc(b.desc || '')}</p>
      ${searchBox(b.id)}
      <h2>各卷一览</h2>
      <table><thead><tr><th>卷次</th><th>收录时间</th><th class="r">文件</th><th class="r">页数</th></tr></thead><tbody>
      ${b.volumes.map(v => `<tr class="rowlink" data-href="#/book/${b.id}/vol/${v.vol}"><td><a href="#/book/${b.id}/vol/${v.vol}">第${cn(v.vol)}卷</a></td><td>${esc(rangeLabel(v.date_from, v.date_to))}${(v.missing || []).length ? '（扫描件缺卷末' + v.missing.length + '份）' : ''}</td><td class="r num">${fmt(v.doc_count)}</td><td class="r num">${fmt(v.pdf_pages)}</td></tr>`).join('')}
      </tbody></table>
      ${paras.length ? `<h2>编辑说明（原书）</h2><div class="note">${paras.map(p => `<p>${esc(p)}</p>`).join('')}</div>` : ''}
    </div>
    <aside>
      <dl>
        <dt>书名</dt><dd>${esc(b.title)}</dd>
        ${b.series ? `<dt>丛书</dt><dd>${esc(b.series)}</dd>` : ''}
        ${b.editor ? `<dt>编者</dt><dd>${esc(b.editor)}</dd>` : ''}
        <dt>出版</dt><dd>${esc(b.place ? b.place + '：' : '')}${esc(b.publisher)}，${b.year}年</dd>
        <dt>规模</dt><dd>${b.volumes.length}卷，<span class="num">${fmt(b.docs.length)}</span>份文件，<span class="num">${fmt(b.pages)}</span>页</dd>
        <dt>收录时间</dt><dd>${b.yFrom}—${b.yTo}年</dd>
        <dt>说明</dt><dd>文字由扫描件自动识别，个别字可能有误；引用请以原书扫描页为准（阅读页右侧）。</dd>
      </dl>
    </aside>
  </div>`;
  bindSearchBox(b.id);
  $app.querySelectorAll('tr.rowlink').forEach(tr => tr.onclick = e => { if (e.target.tagName !== 'A') go(tr.dataset.href); });
}
function rangeLabel(a, c) {
  const f = s => { if (!s) return '?'; const [y, m] = s.split('-'); return y + (m ? '.' + +m : ''); };
  return f(a) + '—' + f(c);
}
function introParas(raw) {
  const lines = raw.split('\n').map(s => s.trim()).filter(Boolean);
  if (!lines.length) return [];
  const max = Math.max(...lines.map(l => l.length));
  const out = []; let cur = '';
  lines.forEach(l => { cur += l; if (/[。：！？]$/.test(l) && l.length < max * 0.85) { out.push(cur); cur = ''; } });
  if (cur) out.push(cur);
  return out.filter(p => !/^编辑说明$/.test(p));
}

/* ---------- 卷目录 ---------- */
function viewVol(r) {
  const b = BOOKS.get(r.book); if (!b || !b.vol[r.vol]) return notFound();
  const v = b.vol[r.vol], docs = b.docs.filter(d => d.vol === r.vol);
  // 每份文件归到「年-月」：没有日期的（附件、日期承前）跟随上一份
  let ym = '';
  const ymOf = x => { const m = (x.date_iso || '').match(/^(\d{4})(?:-(\d{2}))?/); if (m && !x.date_inherited && !x.parent) ym = m[1] + '-' + (m[2] || '00'); return ym; };
  const items = docs.map(d => ({ d, ym: ymOf(d) })), miss = (v.missing || []).map(m => ({ m, ym: ymOf(m) }));
  const first = (items.find(x => x.ym) || {}).ym || '';
  items.concat(miss).forEach(x => { if (!x.ym) x.ym = first; });
  const years = [...new Set(items.concat(miss).map(x => x.ym.slice(0, 4)).filter(Boolean))];
  const cnt = k => items.filter(x => x.ym.startsWith(k)).length + miss.filter(x => x.ym.startsWith(k)).length;
  const ymLabel = k => k.slice(0, 4) + '年' + (k.slice(5) !== '00' ? +k.slice(5) + '月' : '（月份未详）');
  let lastSec = null, lastYm = null;
  const rows = items.map(({ d, ym }) => {
    let pre = '';
    if (ym !== lastYm) { pre += `<tr class="mh" data-ym="${ym}" id="ym-${ym}"><td colspan="4">${ymLabel(ym)}</td></tr>`; lastYm = ym; }
    if (d.section !== lastSec) { if (d.section) pre += `<tr class="sec" data-ym="${ym}"><td colspan="4">${esc(d.section)}</td></tr>`; lastSec = d.section; }
    return pre + `<tr class="${d.parent ? 'att' : ''}" data-ym="${ym}"><td class="d">${esc(d.date_inherited ? '' : dateLabel(d))}</td><td class="t"><a href="#/doc/${d.uid}">${titleHtml(d)}</a></td><td class="k">${esc(d.kind && d.kind !== '其他' ? d.kind : '')}</td><td class="p num">${printed(b, d.vol, d.pdf_start) || ''}</td></tr>`;
  }).join('');
  const missRows = miss.length ? `<tr class="sec missh"><td colspan="4">以下${miss.length}份文件原书目录有列，但本扫描件缺页，暂无正文</td></tr>` + miss.map(({ m, ym }) => `<tr class="miss${m.parent ? ' att' : ''}" data-ym="${ym}"><td class="d">${esc(m.parent ? '' : dateLabel(m))}</td><td class="t">${esc(m.main || m.title)}${m.sub ? `<span class="s">——${esc(m.sub)}</span>` : ''}</td><td class="k"></td><td class="p">缺页</td></tr>`).join('') : '';
  $app.innerHTML = `
  <div class="volview">
    <nav class="vlist"><div class="crumb"><a href="#/nav">文献导航</a> / <a href="#/book/${b.id}">${esc(b.short || b.title)}</a></div>
      ${b.volumes.map(x => `<a href="#/book/${b.id}/vol/${x.vol}" class="${x.vol === r.vol ? 'on' : ''}">第${cn(x.vol)}卷<small>${esc(rangeLabel(x.date_from, x.date_to))}</small></a>`).join('')}
    </nav>
    <section>
      <div class="volhead"><h1>${esc(b.title)} · 第${cn(r.vol)}卷</h1>
        <p>${esc(rangeLabel(v.date_from, v.date_to))} · ${fmt(v.doc_count)}份文件 · ${fmt(v.pdf_pages)}页 · <a href="#/search?b=${b.id}&v=${r.vol}" class="lk">在本卷中检索</a></p></div>
      <div class="ybar" id="ybar">
        <div class="yrow">${years.length > 1 ? `<button class="yt" data-y="">全部<small>${fmt(items.length + miss.length)}</small></button>` : ''}${years.map(y => `<button class="yt" data-y="${y}">${y}年<small>${fmt(cnt(y))}</small></button>`).join('')}</div>
        <div class="mrow" id="mrow"></div>
      </div>
      <table class="toc"><tbody>${rows}${missRows}</tbody></table>
    </section>
  </div>`;
  const tb = $app.querySelector('.toc tbody'), mrow = document.getElementById('mrow');
  const selection = document.createElement('span');
  selection.className = 'year-selection';
  selection.setAttribute('aria-hidden', 'true');
  function pickYear(y) {
    for (const button of $app.querySelectorAll('.yt')) {
      const selected = button.dataset.y === y;
      button.classList.toggle('on', selected);
      button.setAttribute('aria-pressed', String(selected));
      if (selected) moveSelection(selection, button);
    }
    tb.querySelectorAll('tr[data-ym]').forEach(tr => { tr.style.display = !y || tr.dataset.ym.startsWith(y) ? '' : 'none'; });
    const mh = tb.querySelector('.missh'); if (mh) mh.style.display = [...tb.querySelectorAll('tr.miss')].some(t => t.style.display !== 'none') ? '' : 'none';
    const yms = [...new Set([...tb.querySelectorAll('tr.mh')].filter(t => t.style.display !== 'none').map(t => t.dataset.ym))].sort();
    mrow.innerHTML = yms.map(k => `<button class="mt2" data-k="${k}">${!y ? k.slice(2, 4) + '年' : ''}${k.slice(5) !== '00' ? +k.slice(5) + '月' : '未详'}<small>${cnt(k)}</small></button>`).join('');
    mrow.querySelectorAll('.mt2').forEach(btn => btn.onclick = () => {
      const row = document.getElementById('ym-' + btn.dataset.k), bar = document.getElementById('ybar');
      const gap = 4 * (Number(getComputedStyle(document.body).zoom) || 1);
      const top = row.getBoundingClientRect().top + scrollY - bar.getBoundingClientRect().height
        - document.querySelector('.navbar').getBoundingClientRect().height - gap;
      if (!reducedMotion.matches) {
        const heading = row.cells[0];
        heading.getAnimations().forEach(animation => animation.cancel());
        heading.animate([
          { backgroundColor: 'var(--accent-soft)', offset: 0 },
          { backgroundColor: 'var(--accent-soft)', offset: 0.6 },
          { backgroundColor: 'transparent' }
        ], { duration: 900, easing: 'ease-out' });
      }
      scrollTo({ top, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
    });
    sessionStorage['volY:' + b.id + ':' + r.vol] = y;
  }
  $app.querySelectorAll('.yt').forEach(t => t.onclick = () => { pickYear(t.dataset.y); scrollTo({ top: 0 }); });
  const saved = sessionStorage['volY:' + b.id + ':' + r.vol];
  pickYear(saved !== undefined && (saved === '' ? years.length > 1 : years.includes(saved)) ? saved : (years[0] || ''));
  restoreListPosition('.toc td.t a');
}

/* ---------- 阅读页 ---------- */
function documentPrintedPages(d, b) {
  const spans = [];
  if (d.pdf_sequence) {
    for (const scan of d.pdf_sequence) {
      const span = spans.at(-1);
      if (span && scan === span[1] + 1) span[1] = scan;
      else spans.push([scan, scan]);
    }
  } else {
    spans.push([d.pdf_start, d.pdf_end]);
  }
  return spans.map(([start, end]) => {
    const first = printed(b, d.vol, start), last = printed(b, d.vol, end);
    if (!first) return '';
    return last && first !== last ? first + '-' + last : String(first);
  }).filter(Boolean).join('、');
}
let rd = null; // 当前阅读状态
function viewDoc(r) {
  const d = DOC.get(r.uid); if (!d) return notFound();
  const b = BOOKS.get(d.book), T = TEXT.get(d.uid), q = r.P.get('q') || '';
  if (!T) prioritizeVol(d.book, d.vol);
  const clauses = parseQuery(q), hre = hiliteRe(clauses);
  const parent = d.parent ? DOC.get(d.book + ':' + d.parent) : null;
  const kids = b.docs.filter(x => x.parent === d.id);
  const prev = b.docs[d.i - 1], next = b.docs[d.i + 1];
  const qs = q ? '?q=' + encodeURIComponent(q) : '';
  const printedPages = documentPrintedPages(d, b);
  const pages = printedPages ? '第' + printedPages.replaceAll('-', '—') + '页' : 'PDF第' + d.pdf_start + '页';
  const back = readerOrigin?.hash || (q ? searchHash({ q }) : '#/book/' + b.id + '/vol/' + d.vol);
  $app.innerHTML = `
  <div class="reader">
    <div class="rd-head">
      <div class="crumb"><a href="${esc(back)}">← ${(readerOrigin && readerOrigin.kind !== 'volume') || q ? '返回检索结果' : '返回目录'}</a>　<a href="#/book/${b.id}">${esc(b.title)}</a> / <a href="#/book/${b.id}/vol/${d.vol}">${volLabel(b, d.vol) || '目录'}</a>${parent ? ` / 附于 <a href="#/doc/${parent.uid}${qs}">${esc(parent.main || parent.title)}</a>` : ''}</div>
      <div>
        <h1>${esc(d.main || d.title)}${d.sub ? `<span class="s">——${esc(d.sub)}</span>` : ''}</h1>
        <div class="meta"><span>${esc(dateLabel(d))}${d.date_inherited ? '（随主件）' : ''}</span><span>${esc(volLabel(b, d.vol))}${esc(pages)}</span>${d.kind && d.kind !== '其他' ? `<span>${esc(d.kind)}</span>` : ''}</div>
      </div>
      <div class="rd-tools">
        <span class="hitnav" hidden><button class="ib" id="hprev" title="上一处">‹</button><span id="hpos" class="num"></span><button class="ib" id="hnext" title="下一处">›</button></span>
        <button class="ib" id="cite">引用</button>
        <button class="ib copy-action" id="copytext"><span>复制全文</span></button>
        <button class="ib" id="dprev" ${prev ? '' : 'disabled'} title="${prev ? esc(prev.title) : ''}">上一份</button>
        <button class="ib" id="dnext" ${next ? '' : 'disabled'} title="${next ? esc(next.title) : ''}">下一份</button>
      </div>
    </div>
    <div class="rd-body">
      <div class="rd-text" id="rdtext"><div class="inner" id="rdinner"></div></div>
      <div class="rd-scan">
        <div class="scanbar"><button class="ib" id="pprev" title="上一页（←）">‹ 上一页</button><span class="pl num" id="plabel"></span><button class="ib" id="pnext" title="下一页（→）">下一页 ›</button><span class="grow"></span><button class="ib" id="zoom" aria-pressed="false">放大</button><button class="ib" id="openimg">新窗口打开</button></div>
        <div class="scanwrap" id="scanwrap"><img id="scanimg" alt="原书扫描页"></div>
      </div>
    </div>
  </div>`;
  rd = { d, b, T: null, segs: [], kids, qs, prev, next, page: d.pdf_start, hits: [], cur: -1, loadText };
  const $ = id => document.getElementById(id);
  const turn = dir => {
    const sequence = d.pdf_sequence;
    const np = sequence ? sequence[sequence.indexOf(rd.page) + dir] : rd.page + dir;
    if (np === undefined) {
      const neighbor = dir < 0 ? prev : next;
      return neighbor && go('#/doc/' + neighbor.uid + qs);
    }
    if (np > d.pdf_end && next) return go('#/doc/' + next.uid + qs);
    if (np < d.pdf_start && prev) return go('#/doc/' + prev.uid + qs);
    setScan(np);
  };
  $('pprev').onclick = () => turn(-1);
  $('pnext').onclick = () => turn(1);
  document.onkeydown = e => {
    if (parseHash().name !== 'doc' || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    if (e.target.closest('dialog,input,select,textarea,[contenteditable]')) return;
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault();
      turn(e.key === 'ArrowRight' ? 1 : -1);
    }
  };
  $('zoom').onclick = e => {
    const wrap = $('scanwrap'), image = $('scanimg');
    const from = image.getBoundingClientRect();
    image.getAnimations().forEach(animation => animation.cancel());
    const enlarged = wrap.classList.toggle('zoom');
    e.currentTarget.textContent = enlarged ? '整页' : '放大';
    e.currentTarget.setAttribute('aria-pressed', String(enlarged));
    wrap.scrollTo(0, 0);
    if (!image.naturalWidth || !from.width || reducedMotion.matches) return;
    const to = image.getBoundingClientRect();
    if (!to.width) return;
    const scale = Number(getComputedStyle(document.body).zoom) || 1;
    image.animate([
      { transform: `translate(${(from.left - to.left) / scale}px,${(from.top - to.top) / scale}px) scale(${from.width / to.width})` },
      { transform: 'none' }
    ], { duration: 180, easing: 'cubic-bezier(.22,.8,.2,1)' });
  };
  const scan = $('scanwrap');
  let drag = null;
  scan.onpointerdown = e => {
    if (e.pointerType !== 'mouse' || e.button !== 0 || e.target !== $('scanimg') || !scan.classList.contains('zoom')) return;
    e.preventDefault();
    scan.setPointerCapture(e.pointerId);
    drag = { x: e.clientX, y: e.clientY, left: scan.scrollLeft, top: scan.scrollTop,
      scale: Number(getComputedStyle(document.body).zoom) || 1 };
    scan.classList.add('dragging');
  };
  scan.onpointermove = e => {
    if (!drag || !scan.hasPointerCapture(e.pointerId)) return;
    scan.scrollTo(drag.left + (drag.x - e.clientX) / drag.scale, drag.top + (drag.y - e.clientY) / drag.scale);
  };
  scan.onlostpointercapture = () => {
    drag = null;
    scan.classList.remove('dragging');
  };
  $('openimg').onclick = () => window.open(imgSrc(b, d.vol, rd.page), '_blank');
  $('dprev').onclick = () => prev && go('#/doc/' + prev.uid + qs);
  $('dnext').onclick = () => next && go('#/doc/' + next.uid + qs);
  $('cite').onclick = () => citeDialog(d, b);
  $('copytext').onclick = e => rd.T && copy(d.title + '\n\n' + rd.T.t.replace(/[\ue000-\ue004]/g, '') + '\n\n' + citeStrings(d, b)[1], e.currentTarget);
  function loadText() {
    const text = TEXT.get(d.uid);
    if (!text) return;
    rd.T = text;
    rd.segs = text.p.map(([pdf, off], k) => ({ pdf, a: off, b: text.p[k + 1]?.[1] ?? text.t.length }));
    rd.hits = hre ? mergeHits(allHits(hre, text.t, 2000)) : [];
    $('copytext').disabled = false;
    if (rd.hits.length) {
      $app.querySelector('.hitnav').hidden = false;
      $('hpos').style.minInlineSize = (String(rd.hits.length).length * 2 + 3) + 'ch';
      $('hprev').onclick = () => gotoHit(rd.cur < 0 ? rd.hits.length - 1 : rd.cur - 1);
      $('hnext').onclick = () => gotoHit(rd.cur + 1);
    }
    if (rd.page === d.pdf_start && rd.hits.length) {
      const hit = Math.max(0, Math.min(Math.trunc(Number(r.P.get('h'))) || 0, rd.hits.length - 1));
      rd.cur = hit;
      setScan(pageAt(text.p, rd.hits[hit][0]));
      gotoHit(hit);
    } else {
      setScan(rd.page);
      if (rd.hits.length) $('hpos').textContent = '0 / ' + rd.hits.length;
    }
  }
  $('copytext').disabled = !T;
  if (T) loadText();
  else setScan(d.pdf_start);
}
function mergeHits(h) { const out = []; h.forEach(([a, l]) => { const last = out[out.length - 1]; if (last && a <= last[0] + last[1]) last[1] = Math.max(last[1], a + l - last[0]); else out.push([a, l]); }); return out; }
/* 一页的文字：t 为该页文字，hits 为 [起点, 长度, 全局序号]（起点相对本页） */
function pageHtml(t, hits) {
  const ev = [];
  hits.forEach(([a, l, g]) => { ev.push([Math.max(0, a), 2, g]); ev.push([Math.min(t.length, a + l), 0, g]); });
  ev.sort((x, y) => x[0] - y[0] || x[1] - y[1]);
  let html = '<p>', pos = 0, inMark = null;
  const emit = s => s.split('\n').forEach((part, i) => {
    if (i) html += (inMark !== null ? '</mark>' : '') + '</p><p>' + (inMark !== null ? `<mark data-h="${inMark}">` : '');
    html += esc(part);
  });
  for (const e of ev) {
    if (e[0] > pos) { emit(t.slice(pos, e[0])); pos = e[0]; }
    if (e[1] === 2) { html += `<mark data-h="${e[2]}">`; inMark = e[2]; } else { html += '</mark>'; inMark = null; }
  }
  emit(t.slice(pos));
  html = (html + '</p>').replace(/<p>\s*<\/p>/g, '');
  // \u6bb5\u9996\u7248\u5f0f\u6807\u8bb0\uff08\u7531 build.py \u6309\u539f\u4e66\u7248\u9762\u5199\u5165\uff09\uff1a\u811a\u6ce8 / \u5c45\u4e2d / \u9876\u683c / \u6807\u9898 / \u9760\u53f3
  const CLS = { '\ue000': 'fn', '\ue001': 'c', '\ue002': 'ni', '\ue003': 'tt', '\ue004': 'r' };
  return html.replace(/<p>((?:<mark[^>]*>)?)([\ue000-\ue004])/g, (_, m, k) => `<p class="${CLS[k]}">${m}`).replace(/[\ue000-\ue004]/g, '');
}
function renderPageText(pdf) {
  const box = document.getElementById('rdinner'); if (!box) return;
  const { T, segs, hits, kids, qs, d } = rd;
  if (!T) { box.innerHTML = `<p class="notext">${st.ready ? '本文件没有可用的文字，请看右侧原书扫描页。' : '全文载入中…'}</p>`; return; }
  const seg = segs.find(x => x.pdf === pdf);
  let html = seg ? pageHtml(T.t.slice(seg.a, seg.b), hits.map(([a, l], g) => [a - seg.a, l, g]).filter(([a, l]) => a + l > 0 && a < seg.b - seg.a))
    : '<p class="notext">这一页没有本文件的文字。</p>';
  const k = segs.findIndex(x => x.pdf === pdf);
  if (kids.length && (k === segs.length - 1)) html += `<div class="attach">本件附件：${kids.map(c => `<a href="#/doc/${c.uid}${qs}">${esc(c.title)}</a>`).join('')}</div>`;
  box.innerHTML = html;
  document.getElementById('rdtext').scrollTop = 0;
  if (rd.cur >= 0) box.querySelectorAll(`mark[data-h="${rd.cur}"]`).forEach(m => m.classList.add('cur'));
}
function gotoHit(i) {
  if (!rd || !rd.hits.length) return;
  i = (i + rd.hits.length) % rd.hits.length; rd.cur = i;
  const pdf = pageAt(rd.T.p, rd.hits[i][0]);
  const samePage = rd.page === pdf;
  if (!samePage) setScan(pdf);
  else document.querySelectorAll('#rdinner mark.cur').forEach(m => m.classList.remove('cur'));
  const ms = document.querySelectorAll(`#rdinner mark[data-h="${i}"]`);
  ms.forEach(m => m.classList.add('cur'));
  if (ms[0]) ms[0].scrollIntoView({
    block: 'nearest', behavior: samePage && !reducedMotion.matches ? 'smooth' : 'instant'
  });
  document.getElementById('hpos').textContent = (i + 1) + ' / ' + rd.hits.length;
}
function setScan(pdf) {
  const { b, d } = rd, v = b.vol[d.vol];
  const previousPage = rd.page;
  pdf = Math.max(1, Math.min(v.pdf_pages, pdf)); rd.page = pdf;
  const src = imgSrc(b, d.vol, pdf);
  const img = document.getElementById('scanimg');
  if (img.dataset.pageSrc !== src) {
    img.getAnimations().forEach(animation => animation.cancel());
    img.dataset.pageSrc = src;
    const direction = pdf < previousPage ? -1 : 1;
    img.onload = () => {
      if (!img.isConnected || img.dataset.pageSrc !== src) return;
      const adjacent = d.pdf_sequence ? d.pdf_sequence[d.pdf_sequence.indexOf(pdf) + direction] : pdf + direction;
      if (adjacent >= d.pdf_start && adjacent <= d.pdf_end) {
        const next = new Image();
        next.fetchPriority = 'low';
        next.src = imgSrc(b, d.vol, adjacent);
      }
    };
    loadScanImage(img, src);
  }
  const segs = rd.segs, k = segs.findIndex(x => x.pdf === pdf);
  const label = document.getElementById('plabel');
  label.textContent = (volLabel(b, d.vol) ? volLabel(b, d.vol) + ' ' : '') + pageLabel(b, d.vol, pdf) + (segs.length > 1 && k >= 0 ? `（本件第${k + 1}/${segs.length}页）` : '');
  if (pdf !== previousPage && !reducedMotion.matches) {
    label.getAnimations().forEach(animation => animation.cancel());
    label.animate([
      { transform: `translateY(${pdf > previousPage ? 3 : -3}px)`, opacity: 0.75 },
      { transform: 'none', opacity: 1 }
    ], { duration: 130, easing: 'ease-out' });
  }
  renderPageText(pdf);
}
function loadScanImage(img, baseSrc) {
  const wrap = img.parentElement;
  wrap.querySelector('.noimg')?.remove(); img.style.display = '';
  img.decoding = 'async';
  let retried = false;
  img.onerror = () => {
    if (!retried && CAN_FETCH_CACHE) {
      retried = true;
      setTimeout(() => { if (img.isConnected && img.getAttribute('src') === baseSrc) img.src = baseSrc + '?r=1'; }, 500);
      return;
    }
    img.style.display = 'none';
    if (!wrap.querySelector('.noimg')) wrap.insertAdjacentHTML('beforeend', '<div class="noimg">这一页的扫描图缺失。</div>');
  };
  img.fetchPriority = 'high';
  img.src = baseSrc;
}
function citeStrings(d, b) {
  const pp = documentPrintedPages(d, b);
  const volT = b.volumes.length > 1 ? '：第' + d.vol + '卷' : '';
  const gbt = `${d.title}[M]//${b.editor ? b.editor + '. ' : ''}${b.title}${volT}. ${b.place ? b.place + '：' : ''}${b.publisher}，${b.year}${pp ? '：' + pp : ''}.`;
  const foot = `${d.title}，${b.editor ? b.editor + '编：' : ''}《${b.title}》${b.volumes.length > 1 ? '第' + cn(d.vol) + '卷' : ''}，${b.publisher}${b.year}年版${pp ? '，第' + pp.replaceAll('-', '—') + '页' : ''}。`;
  return [gbt, foot];
}
function citeDialog(d, b) {
  const [gbt, foot] = citeStrings(d, b);
  const el = document.createElement('dialog'); el.className = 'dlg';
  el.setAttribute('aria-labelledby', 'citation-title');
  el.innerHTML = `<div class="box"><h3 id="citation-title">引用本文件</h3>
    <div class="lab">脚注格式</div><div class="cite">${esc(foot)}</div>
    <div class="lab">参考文献（GB/T 7714）</div><div class="cite">${esc(gbt)}</div>
    <div class="row"><button class="ib copy-action" data-c="0"><span>复制脚注</span></button><button class="ib copy-action" data-c="1"><span>复制参考文献</span></button><button class="btn sm" data-x>关闭</button></div></div>`;
  let motion;
  function dismiss() {
    if (!motion || reducedMotion.matches) return el.close();
    if (motion.playbackRate < 0) return;
    motion.reverse();
    motion.onfinish = () => el.close();
    el.classList.add('closing');
  }
  el.oncancel = e => { e.preventDefault(); dismiss(); };
  el.onclick = e => {
    if (e.target === el || e.target.dataset.x !== undefined) dismiss();
    else {
      const button = e.target.closest('button[data-c]');
      if (button) copy([foot, gbt][+button.dataset.c], button);
    }
  };
  el.addEventListener('close', () => el.remove(), { once: true });
  document.body.appendChild(el);
  el.showModal();
  if (!reducedMotion.matches) {
    motion = el.querySelector('.box').animate([
      { opacity: 0, transform: 'translateY(8px) scale(.978)' },
      { opacity: 1, transform: 'none' }
    ], { duration: 180, easing: 'cubic-bezier(.22,.8,.2,1)', fill: 'both' });
  }
}

/* ---------- 使用说明 ---------- */
function viewHelp() {
  $app.innerHTML = `
  <div class="about"><div>
    <h1>使用说明</h1>
    <p class="lead">本书库收录的图书均为扫描影印本，文字由扫描件自动识别。仅供内部研究使用，请勿外传。</p>
    <h2>检索写法</h2>
    <table><tbody>
      <tr><td><code>救国公粮</code></td><td>全文中出现这个词</td></tr>
      <tr><td><code>公粮 征收</code></td><td>空格隔开：两个词在同一份文件中都出现</td></tr>
      <tr><td><code>布告|通令</code></td><td>竖线：出现其中任意一个</td></tr>
      <tr><td><code>公粮 -借粮</code></td><td>减号：排除含有该词的文件</td></tr>
      <tr><td><code>标题:条例</code></td><td>只在文件标题中查</td></tr>
    </tbody></table>
    <h2>几点说明</h2>
    <ul>
      <li>繁体、简体互通：输入任一种写法，两种写法都能查到（识别时偶有把简体认成繁体的字，例如“陝”，也能查到）。</li>
      <li>扫描识别常把“日”认成“曰”、“已”认成“己”，检索时已自动兼顾；字与字之间夹杂的空格、间隔点也不影响命中。</li>
      <li>阅读页左边是识别出的文字，右边是原书扫描页，滚动文字时扫描页会跟着翻。引用时请以扫描页为准。</li>
      <li>“引用”按钮给出脚注和参考文献两种格式，页码为原书印刷页码。</li>
      <li>左侧筛选栏可按书、卷、年份、文种缩小范围；点已选中的条件可取消。</li>
    </ul>
  </div><aside></aside></div>`;
}
function notFound() { $app.innerHTML = '<div class="empty">没有找到这个页面。<a href="#/">回到首页</a></div>'; }

boot();
