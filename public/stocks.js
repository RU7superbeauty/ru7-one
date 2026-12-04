/* RU7 · 美股终端 — discovery (view A) + F9 deep profile (view B).
 * Exposes window.Stocks for inline handlers. */
(function () {
'use strict';

// ───────────────────────── config ─────────────────────────
const WATCH = window.STOCKS_WATCH || {};
const MEGACAP = window.STOCKS_MEGACAP || [];
const SYM_GROUP = {};
Object.entries(WATCH).forEach(([g, arr]) => arr.forEach(s => { SYM_GROUP[s.replace('^', '')] = g; }));
const AI_SET = new Set((window.STOCKS_AI || []).map(s => s.replace('^', '')));
let allYahooSymbols = [...new Set([...Object.values(WATCH).flat(), ...MEGACAP, ...(window.STOCKS_AI || [])])];
const GRP_LABEL = { index: '指数', etf: 'ETF', mag7: '科技', semis: '半导体', software: '软件', finance: '金融', consumer: '消费', energy: '能源', bio: '医药', industrial: '工业', reit: 'REIT', telecom: '通信', china: '中概', highvol: '高波动', other: '其他', custom: '自选' };
const WL_KEY = 'ru7_stocks_watchlist';
const FUND_CACHE_PREFIX = 'ru7_fund_';
const FUND_TTL_MS = 600000;
const SECTOR_ETF = [
  { s: 'XLK', n: '科技' }, { s: 'XLF', n: '金融' }, { s: 'XLE', n: '能源' }, { s: 'XLV', n: '医疗' },
  { s: 'XLY', n: '可选消费' }, { s: 'XLP', n: '必需消费' }, { s: 'XLI', n: '工业' }, { s: 'XLB', n: '材料' },
  { s: 'XLU', n: '公用' }, { s: 'XLRE', n: '地产' }, { s: 'SMH', n: '半导体' }, { s: 'KWEB', n: '中概' },
];
const MACRO_SYMS = [
  { raw: '^TNX', label: '10Y', unit: '%' }, { raw: '^IRX', label: '13W', unit: '%' },
  { raw: 'DX-Y.NYB', label: 'DXY' }, { raw: '^VIX', label: 'VIX', unit: 'n' },
  { raw: 'SPY', label: 'SPY' }, { raw: 'QQQ', label: 'QQQ' },
];
// 分类表在 /xyz-assets.js（与 index.html / hyperliquid.html 共用）。原来这里也是一份前缀正则，
// 除了 KORU/NOK 那类误判，还有 /^V/ 和 /^MA/ 这种一两个字母的前缀会命中 VOL、MAGS。
const RANGE_INTERVAL = { '1d': '5m', '5d': '15m', '1mo': '1d', '6mo': '1d', '1y': '1wk' };

// ───────────────────────── state ─────────────────────────
let spotRows = [], macroRows = [], hlCoins = [], trending = [];
let hlCatFilter = 'all', spotGrpFilter = 'all';
let hlSortKey = 'vol', hlSortDir = -1;
let spotSortKey = 'chg', spotSortDir = -1;
let curSymbol = '', f9Range = '5d';
let chartBars = [];
let lastPx = {};
let spyCloses = [];
let sectorRs = {};
let weekEarnings = [];
let spotLoadPhase = 'idle';

function loadUserWatch() {
  try { return JSON.parse(localStorage.getItem(WL_KEY) || '[]').map(s => String(s).toUpperCase().replace(/[^A-Z0-9.^-]/g, '')).filter(Boolean); }
  catch { return []; }
}
function saveUserWatch(arr) { localStorage.setItem(WL_KEY, JSON.stringify([...new Set(arr)])); }
function initUserWatchlist() {
  if (!WATCH.custom) WATCH.custom = [];
  loadUserWatch().forEach(s => {
    if (!WATCH.custom.includes(s)) WATCH.custom.push(s);
    SYM_GROUP[s] = 'custom';
  });
  allYahooSymbols = [...new Set([...Object.values(WATCH).flat(), ...MEGACAP, ...(window.STOCKS_AI || [])])];
}
function prioritySymbols() {
  const syms = new Set();
  ['index', 'mag7', 'semis', 'etf'].forEach(g => (WATCH[g] || []).forEach(s => syms.add(s.replace('^', ''))));
  MEGACAP.forEach(s => syms.add(s.replace('^', '')));
  (window.STOCKS_AI || []).slice(0, 48).forEach(s => syms.add(s.replace('^', '')));
  loadUserWatch().forEach(s => syms.add(s));
  return [...syms];
}
function mergeSpotRows(more) {
  more.forEach(row => {
    const i = spotRows.findIndex(r => r.sym === row.sym);
    if (i >= 0) spotRows[i] = row; else spotRows.push(row);
  });
}
function readFundCache(sym) {
  try {
    const raw = localStorage.getItem(FUND_CACHE_PREFIX + sym);
    if (!raw) return null;
    const o = JSON.parse(raw);
    if (!o?.ts || Date.now() - o.ts > FUND_TTL_MS) return null;
    return o.data;
  } catch { return null; }
}
function writeFundCache(sym, data) {
  try { localStorage.setItem(FUND_CACHE_PREFIX + sym, JSON.stringify({ ts: Date.now(), data })); } catch { /* quota */ }
}

// ── 各模块数据更新时间 ──
const dataTs = {};
const TS_STALE = {
  macro: 150, breadth: 90, heat: 150, boards: 90, spot: 90, hl: 150,
  news: 360, earn: 3600, etf: 300, trending: 600,
  f9quote: 90, f9chart: 120, f9fund: 600, f9grok: 600, f9news: 600, f9gex: 300, f9ai: 3600,
};
function fmtDataTs(ts) {
  if (!ts) return '';
  const sec = Math.floor((Date.now() - ts) / 1000);
  const clock = new Date(ts).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  if (sec < 10) return `更新 ${clock} · 刚刚`;
  if (sec < 3600) return `更新 ${clock} · ${Math.floor(sec / 60)} 分钟前`;
  return `更新 ${clock} · ${Math.floor(sec / 3600)} 小时前`;
}
function setDataTs(key, ts = Date.now()) {
  dataTs[key] = ts;
  paintDataTs(key);
}
function paintDataTs(key) {
  const el = $('upd-' + key);
  if (!el || !dataTs[key]) return;
  const ts = dataTs[key];
  const age = (Date.now() - ts) / 1000;
  const stale = TS_STALE[key] || 120;
  el.textContent = fmtDataTs(ts);
  el.title = '数据拉取：' + new Date(ts).toLocaleString('zh-CN');
  el.classList.toggle('stale', age > stale);
  if (key === 'f9quote') el.classList.toggle('stale', age > stale);
}
function paintAllDataTs() {
  Object.keys(dataTs).forEach(paintDataTs);
}
function stampSpotDerived() {
  const t = Date.now();
  ['spot', 'breadth', 'boards'].forEach(k => { dataTs[k] = t; paintDataTs(k); });
}

// ───────────────────────── helpers ─────────────────────────
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');
// 把值安全地放进内联事件属性里的 JS 实参位置：先转成 JS 字符串字面量，再做 HTML 转义。
// 用法：onclick="fn(${jsArg(x)})" —— 不要再手写外层引号。
const jsArg = s => esc(JSON.stringify(String(s ?? '')));
function fU(n) { if (n == null || isNaN(n)) return '—'; n = +n; const a = Math.abs(n), s = n < 0 ? '-' : ''; if (a >= 1e12) return s + '$' + (a / 1e12).toFixed(2) + 'T'; if (a >= 1e9) return s + '$' + (a / 1e9).toFixed(2) + 'B'; if (a >= 1e6) return s + '$' + (a / 1e6).toFixed(2) + 'M'; if (a >= 1e3) return s + '$' + (a / 1e3).toFixed(1) + 'K'; return s + '$' + a.toFixed(2); }
function fVol(n) { if (n == null || isNaN(n)) return '—'; n = +n; if (n >= 1e9) return (n / 1e9).toFixed(2) + 'B'; if (n >= 1e6) return (n / 1e6).toFixed(1) + 'M'; if (n >= 1e3) return (n / 1e3).toFixed(0) + 'K'; return '' + n; }
function fP(p) {
  const x = +p; if (isNaN(x)) return '—';
  if (Math.abs(x) >= 1) return x.toLocaleString('en', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (x === 0 || Math.abs(x) >= 0.01) return x.toFixed(4);
  // 一分钱以下的 meme 价（1.87e-6 这种）固定 4 位小数全是 0.0000，改成保留 3 位有效数字
  const d = Math.min(12, Math.ceil(-Math.log10(Math.abs(x))) + 2);
  return x.toFixed(d);
}
function fN(n, d = 2) { return n == null || isNaN(n) ? '—' : (+n).toLocaleString('en', { minimumFractionDigits: d, maximumFractionDigits: d }); }
function fF(f) { if (f == null || isNaN(f)) return '—'; const v = (+f) * 100; return (v >= 0 ? '+' : '') + v.toFixed(4) + '%'; }
function pctSigned(v, d = 2) { return v == null || isNaN(v) ? '—' : (v >= 0 ? '+' : '') + fN(v, d) + '%'; }
function pct(v, d = 1) { return v == null || isNaN(v) ? '—' : fN(v * 100, d) + '%'; }
const clr = v => +v >= 0 ? 'pos' : 'neg';

function sparkSvg(closes) {
  if (!closes || closes.length < 2) return '<svg class="spark" viewBox="0 0 56 22"></svg>';
  const w = 56, h = 22, min = Math.min(...closes), max = Math.max(...closes), rng = max - min || 1;
  const pts = closes.map((v, i) => `${(i / (closes.length - 1) * w).toFixed(1)},${(h - (v - min) / rng * (h - 4) - 2).toFixed(1)}`).join(' ');
  const stroke = closes[closes.length - 1] >= closes[0] ? '#22c55e' : '#ef4444';
  return `<svg class="spark" viewBox="0 0 ${w} ${h}"><polyline fill="none" stroke="${stroke}" stroke-width="1.2" points="${pts}"/></svg>`;
}

function heatColor(chg) {
  // chg in %; green up / red down, alpha by magnitude (cap 3%)
  const a = Math.min(0.85, Math.max(0.12, Math.abs(chg) / 3 * 0.85));
  return chg >= 0 ? `rgba(34,197,94,${a.toFixed(2)})` : `rgba(239,68,68,${a.toFixed(2)})`;
}

function mapQuote(q) {
  const sym = (q.symbol || '').replace('^', '');
  return {
    sym, raw: q.symbol, grp: SYM_GROUP[sym] || 'other',
    price: q.regularMarketPrice, chg: q.regularMarketChangePercent || 0,
    hi: q.regularMarketDayHigh, lo: q.regularMarketDayLow,
    vol: q.regularMarketVolume, dollarVol: (q.regularMarketVolume || 0) * (q.regularMarketPrice || 0),
    w52h: q.fiftyTwoWeekHigh, w52l: q.fiftyTwoWeekLow,
    name: q.shortName || '', exch: q.exchangeName || '', closes: q.closes,
  };
}

// ───────────────────────── data layer ─────────────────────────
async function fetchYahooBatch(symbols, onProgress) {
  const CHUNK = 45, PAR = 4, chunks = [], out = [];
  for (let i = 0; i < symbols.length; i += CHUNK) chunks.push(symbols.slice(i, i + CHUNK));
  for (let i = 0; i < chunks.length; i += PAR) {
    if (onProgress) onProgress(Math.min(i + PAR, chunks.length), chunks.length);
    const parts = await Promise.allSettled(chunks.slice(i, i + PAR).map(chunk =>
      fetch(`/api/yahoo?s=${encodeURIComponent(chunk.join(','))}&range=5d&interval=1d`, { signal: AbortSignal.timeout(45000) })
        .then(r => r.json()).then(d => (d?.quoteResponse?.result || []).map(mapQuote).filter(x => x.price != null))));
    parts.forEach(p => { if (p.status === 'fulfilled') out.push(...p.value); });
  }
  return out;
}

async function fetchSymbolYahoo(sym, range = '5d') {
  try {
    const d = await fetch(`/api/yahoo?s=${encodeURIComponent(sym)}&range=${range}&interval=${RANGE_INTERVAL[range] || '1d'}`).then(r => r.json());
    const q = (d?.quoteResponse?.result || [])[0];
    if (!q?.regularMarketPrice) return null;
    const row = mapQuote(q);
    if (!SYM_GROUP[row.sym]) { row.grp = 'custom'; SYM_GROUP[row.sym] = 'custom'; }
    const i = spotRows.findIndex(r => r.sym === row.sym);
    if (i >= 0) spotRows[i] = row; else spotRows.push(row);
    return q;
  } catch { return null; }
}

async function loadSpot() {
  const pri = prioritySymbols();
  const priSet = new Set(pri);
  const rest = allYahooSymbols.filter(s => !priSet.has(s.replace('^', '')));
  try {
    spotLoadPhase = 'priority';
    $('spotTable').innerHTML = '<div class="ld">加载核心标的…</div>';
    spotRows = await fetchYahooBatch(pri, (done, tot) => { $('spotTable').innerHTML = `<div class="ld">核心 ${done}/${tot} 批…</div>`; });
    setStatus(spotRows.filter(r => r.price != null).length + ' 核心 · 补全中', false);
    stampSpotDerived();
    renderBreadth(); renderHeatmap(); renderBoards(); renderSpotTable(); renderTape();
    loadEarningsWeek();
    if (rest.length) {
      spotLoadPhase = 'rest';
      fetchYahooBatch(rest, (done, tot) => {
        if ($('view-discovery').classList.contains('on')) $('spotCnt').textContent = `补全 ${done}/${tot} 批…`;
      }).then(more => {
        mergeSpotRows(more);
        spotLoadPhase = 'done';
        setStatus(spotRows.filter(r => r.price != null).length + ' 标的', false);
        stampSpotDerived();
        renderBreadth(); renderHeatmap(); renderBoards(); renderSpotTable(); renderTape();
        loadEarningsWeek();
      }).catch(() => { spotLoadPhase = 'done'; });
    } else spotLoadPhase = 'done';
  } catch (e) {
    $('spotTable').innerHTML = `<div class="ld neg">Yahoo 加载失败: ${esc(e.message)}</div>`;
    setStatus('数据异常', true);
    spotLoadPhase = 'error';
  }
}

async function loadMacro() {
  try {
    const d = await fetch(`/api/yahoo?s=${encodeURIComponent(MACRO_SYMS.map(m => m.raw).join(','))}&range=5d&interval=1d`, { signal: AbortSignal.timeout(20000) }).then(r => r.json());
    macroRows = (d?.quoteResponse?.result || []).map(mapQuote).filter(x => x.price != null);
    renderMacro();
    setDataTs('macro');
    await loadSectorRs();
  } catch { $('macroStrip').innerHTML = '<div class="ld">宏观加载失败</div>'; }
}

async function loadSectorRs() {
  try {
    const syms = ['SPY', ...SECTOR_ETF.map(e => e.s)];
    const d = await fetch(`/api/yahoo?s=${encodeURIComponent(syms.join(','))}&range=1mo&interval=1d`, { signal: AbortSignal.timeout(25000) }).then(r => r.json());
    const rows = (d?.quoteResponse?.result || []).map(mapQuote);
    const spy = rows.find(r => r.sym === 'SPY');
    spyCloses = spy?.closes || [];
    if (spyCloses.length < 5) return;
    const ret = closes => {
      const n = closes.length, a = closes[n - 1], b5 = closes[Math.max(0, n - 6)], b20 = closes[Math.max(0, n - 21)];
      return { r5: b5 ? (a - b5) / b5 * 100 : null, r20: b20 ? (a - b20) / b20 * 100 : null };
    };
    const spyR = ret(spyCloses);
    sectorRs = {};
    SECTOR_ETF.forEach(e => {
      const row = rows.find(r => r.sym === e.s);
      if (!row?.closes?.length) return;
      const r = ret(row.closes);
      sectorRs[e.s] = {
        r5: r.r5 != null && spyR.r5 != null ? r.r5 - spyR.r5 : null,
        r20: r.r20 != null && spyR.r20 != null ? r.r20 - spyR.r20 : null,
      };
    });
    renderHeatmap();
    setDataTs('heat');
  } catch { /* optional */ }
}

async function loadEarningsWeek() {
  const el = $('earnWeek'); if (!el) return;
  const syms = spotRows.filter(r => r.price != null && r.grp !== 'index').map(r => r.sym).slice(0, 120);
  if (!syms.length) { el.innerHTML = '<div class="ld">等待观察池…</div>'; return; }
  try {
    const d = await fetch(`/api/us-earnings-week?symbols=${encodeURIComponent(syms.join(','))}`, { signal: AbortSignal.timeout(20000) }).then(r => r.json());
    if (!d.ok) { el.innerHTML = `<div class="empty">${esc(d.error || '财报日历不可用')}</div>`; return; }
    weekEarnings = d.earnings || [];
    setDataTs('earn');
    if (!weekEarnings.length) { el.innerHTML = '<div class="empty">未来 7 天观察池内无财报</div>'; return; }
    let h = '<table class="dt"><thead><tr><th>日期</th><th>代码</th><th class="n">EPS预期</th><th class="n">Revenue预期</th></tr></thead><tbody>';
    weekEarnings.slice(0, 24).forEach(e => {
      h += `<tr onclick="Stocks.go(${jsArg(e.symbol)})" style="cursor:pointer"><td>${esc(e.date)}</td><td><b>${esc(e.symbol)}</b></td>
        <td class="n">${e.epsEstimate ?? '—'}</td><td class="n">${e.revenueEstimate != null ? fU(e.revenueEstimate) : '—'}</td></tr>`;
    });
    el.innerHTML = h + `</tbody></table><div class="note">Finnhub 本周财报 · 池内 ${d.count} 场 · 点击进 F9</div>`;
  } catch (e) { el.innerHTML = `<div class="empty">${esc(e.message)}</div>`; }
}

async function loadTrending() {
  try {
    const d = await fetch('/api/stock-trending', { signal: AbortSignal.timeout(15000) }).then(r => r.json());
    trending = d?.ok ? (d.list || []) : [];
    setDataTs('trending');
    setDataTs('boards');
  } catch { trending = []; }
  renderBoards();
}

async function hlPost(body) {
  const r = await fetch('/api/hl', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(25000) });
  return r.ok ? r.json() : null;
}

async function loadHl() {
  const data = await hlPost({ type: 'metaAndAssetCtxs', dex: 'xyz' });
  if (!data || !Array.isArray(data) || data.length < 2) { $('hlTable').innerHTML = '<div class="ld neg">XYZ 不可用</div>'; return; }
  const [meta, ctxs] = data;
  hlCoins = meta.universe.map((m, i) => {
    const name = (m.name || '').replace(/^xyz:/i, ''); const ctx = ctxs[i] || {};
    const mark = +(ctx.markPx ?? 0), prev = +(ctx.prevDayPx ?? 0);
    const k = xyzClassify(name, m.maxLeverage);
    return { name, cat: k.cat, label: k.label, inferred: k.inferred, mark, chg: prev > 0 ? (mark - prev) / prev * 100 : 0, oi: +(ctx.openInterest ?? 0) * mark, vol: +(ctx.dayNtlVlm ?? 0), fund: +(ctx.funding ?? 0) };
  });
  renderHl();
  setDataTs('hl');
  if (curSymbol && $('view-f9').classList.contains('on')) renderBasis(curSymbol);
}

async function loadEtfFlow() {
  const el = $('etfFlow');
  const ff = v => v == null || isNaN(v) ? '—' : fU(v);
  const table = (src, btc, eth) => {
    const hasExtra = (btc && (btc.netAssets != null || btc.cumInflow != null)) || (eth && (eth.netAssets != null || eth.cumInflow != null));
    let h = `<table class="dt"><thead><tr><th>ETF</th><th class="n">最近净流入</th>${hasExtra ? '<th class="n">累计净流入</th><th class="n">总 AUM</th>' : ''}<th class="n">日期</th></tr></thead><tbody>`;
    const row = (label, x) => x ? `<tr><td>${label}</td><td class="n ${clr(x.netInflow ?? 0)}">${ff(x.netInflow)}</td>${hasExtra ? `<td class="n ${clr(x.cumInflow ?? 0)}">${ff(x.cumInflow)}</td><td class="n">${ff(x.netAssets)}</td>` : ''}<td>${esc(x.date || '')}</td></tr>` : '';
    h += row('美股 BTC ETF', btc) + row('美股 ETH ETF', eth);
    return h + `</tbody></table><div class="note">数据源：${src}</div>`;
  };
  try {
    // 优先 SoSoValue
    const so = await fetch('/api/sosovalue-etf', { signal: AbortSignal.timeout(15000) }).then(r => r.json()).catch(() => null);
    if (so?.ok && (so.btc || so.eth)) { el.innerHTML = table('SoSoValue', so.btc, so.eth); setDataTs('etf'); return; }
    // 回退 Coinglass（仅 BTC；CoinAnk 上游 key 已失效，2026-09-03 起不再调用）
    const cg = await fetch('/api/coinglass?type=etf', { signal: AbortSignal.timeout(15000) }).then(r => r.json()).catch(() => null);
    const rec = Array.isArray(cg?.recent) ? cg.recent.filter(x => x && x.flow != null).sort((a, b) => (b.date || 0) - (a.date || 0)) : [];
    const lb = rec[0];
    const cb = lb ? { netInflow: lb.flow, date: lb.date ? new Date(lb.date).toISOString().slice(0, 10) : '' } : null;
    el.innerHTML = !cb ? '<div class="empty" style="padding:8px">ETF 资金流暂不可用（SoSoValue 未配 key）</div>' : table('备用数据源', cb, null);
    if (cb) setDataTs('etf');
  } catch (e) { el.innerHTML = `<div class="empty" style="padding:8px">${esc(e.message)}</div>`; }
}

async function loadMarketNews() {
  const el = $('marketNews'); if (!el) return;
  try {
    const d = await fetch(`/api/us-market-news?n=10&maxAgeH=48${isEN() ? '&lang=en' : ''}`, { signal: AbortSignal.timeout(20000) }).then(r => r.json());
    const items = d.items || [];
    if (!items.length) {
      el.innerHTML = `<div class="empty">48 小时内暂无市场快讯${d.error ? `<br><span style="color:var(--text3)">${esc(d.error)}</span>` : ''}</div>`;
      setDataTs('news');
      return;
    }
    const srcHint = (d.sources || []).join('+') || 'multi';
    el.innerHTML = items.map(it => `<a class="news-item" href="${esc(it.link)}" target="_blank" rel="noopener">
      <span class="nw-t">${esc(it.title)}</span>
      <span class="nw-m">${esc(it.source || '')}${it.pubDate ? ' · ' + timeAgo(it.pubDate) : ''}</span></a>`).join('')
      + `<div class="note" style="padding:6px 12px 8px;color:var(--text3)">近 ${d.maxAgeHours || 48}h · ${esc(srcHint)} · 按时间排序</div>`;
    setDataTs('news');
  } catch (e) { el.innerHTML = `<div class="empty">${esc(e.message)}</div>`; }
}

// ───────────────────────── view A renders ─────────────────────────
function renderMacro() {
  let h = '';
  const tnx = macroRows.find(r => r.raw === '^TNX' || r.sym === 'TNX');
  const irx = macroRows.find(r => r.raw === '^IRX' || r.sym === 'IRX');
  if (tnx?.price != null && irx?.price != null) {
    const spread = tnx.price - irx.price;
    h += `<div class="mi spread" title="10Y − 13W 国债收益率差"><div class="l">利差 10Y-13W</div><div class="v num">${fN(spread, 2)}%</div><div class="s num" style="color:var(--text3)">曲线</div></div>`;
  }
  MACRO_SYMS.forEach(m => {
    const row = macroRows.find(r => r.raw === m.raw || r.sym === m.label || r.sym === m.raw.replace('^', ''));
    if (!row || row.price == null) return;
    const pv = m.unit === '%' ? fN(row.price, 2) + '%' : m.unit === 'n' ? fN(row.price, 2) : '$' + fP(row.price);
    const click = (m.label === 'SPY' || m.label === 'QQQ') ? `onclick="Stocks.go('${m.label}')" style="cursor:pointer"` : '';
    h += `<div class="mi" ${click}><div class="l">${esc(m.label)}</div><div class="v num">${pv}</div><div class="s num ${clr(row.chg)}">${pctSigned(row.chg)}</div></div>`;
  });
  $('macroStrip').innerHTML = h || '<div class="ld">—</div>';
  renderTape();
}

function renderTape() {
  const el = $('tapeTrack'); if (!el) return;
  const items = [];
  MACRO_SYMS.forEach(m => {
    const row = macroRows.find(r => r.raw === m.raw || r.sym === m.label || r.sym === m.raw.replace('^', ''));
    if (row && row.price != null) items.push({ s: m.label, p: m.unit === '%' ? fN(row.price, 2) + '%' : m.unit === 'n' ? fN(row.price, 2) : fP(row.price), c: row.chg });
  });
  spotRows.filter(r => r.price != null && r.grp !== 'index')
    .sort((a, b) => Math.abs(b.chg) - Math.abs(a.chg)).slice(0, 20)
    .forEach(r => items.push({ s: r.sym, p: fP(r.price), c: r.chg }));
  if (!items.length) return;
  const html = items.map(it => `<span class="tape-item"><span class="ts">${esc(it.s)}</span><span class="tp">${it.p}</span><span class="tc ${clr(it.c)}">${pctSigned(it.c)}</span></span>`).join('');
  el.innerHTML = html + html; // duplicated for seamless -50% scroll loop
}

function renderBreadth() {
  const list = spotRows.filter(r => r.price != null && r.grp !== 'index');
  const adv = list.filter(r => r.chg > 0).length, dec = list.filter(r => r.chg < 0).length, flat = list.length - adv - dec;
  const avg = list.length ? list.reduce((s, r) => s + r.chg, 0) / list.length : 0;
  const ratio = dec ? (adv / dec).toFixed(2) : adv ? '∞' : '—';
  $('breadthStats').innerHTML = `
    <div class="sc"><div class="lb">上涨 / 下跌</div><div class="vl"><span class="pos">${adv}</span> <span style="color:var(--text3)">/</span> <span class="neg">${dec}</span></div></div>
    <div class="sc"><div class="lb">涨跌比 A/D</div><div class="vl num ${adv >= dec ? 'pos' : 'neg'}">${ratio}</div></div>
    <div class="sc"><div class="lb">平均涨跌</div><div class="vl num ${clr(avg)}">${pctSigned(avg)}</div></div>
    <div class="sc"><div class="lb">有效报价 / 平盘</div><div class="vl sm num">${list.length} <span style="color:var(--text3)">·</span> ${flat}</div></div>`;
}

// 近似 S&P500 行业市占率权重（含主题 ETF），用于 treemap 块大小
const SECTOR_WT = { XLK: 32, XLF: 13, XLY: 11, XLV: 10, XLI: 9, SMH: 9, XLP: 6, XLE: 4, XLU: 3, XLRE: 2.5, XLB: 2, KWEB: 2 };

// 平方化 treemap：items[{weight,...}] → 加上 {x,y,w,h}（px），尽量接近正方形
function squarifyTM(items, W, H) {
  const total = items.reduce((s, i) => s + i.weight, 0) || 1;
  const nodes = items.map(i => ({ ...i, area: i.weight / total * (W * H) })).sort((a, b) => b.area - a.area);
  const out = []; let x = 0, y = 0, w = W, h = H;
  const worst = (row, side) => {
    if (!row.length) return Infinity;
    const sum = row.reduce((a, b) => a + b.area, 0);
    const mx = Math.max(...row.map(r => r.area)), mn = Math.min(...row.map(r => r.area));
    const s2 = sum * sum, d2 = side * side;
    return Math.max(d2 * mx / s2, s2 / (d2 * mn));
  };
  const flush = row => {
    const sum = row.reduce((a, b) => a + b.area, 0), side = Math.min(w, h), thick = sum / side;
    let off = 0;
    if (w <= h) { // 沿顶部铺横条
      row.forEach(r => { const len = r.area / sum * side; out.push({ ...r, x: x + off, y, w: len, h: thick }); off += len; });
      y += thick; h -= thick;
    } else {      // 沿左侧铺竖条
      row.forEach(r => { const len = r.area / sum * side; out.push({ ...r, x, y: y + off, w: thick, h: len }); off += len; });
      x += thick; w -= thick;
    }
  };
  let row = [];
  for (const node of nodes) {
    const side = Math.min(w, h);
    if (worst(row, side) >= worst([...row, node], side)) row.push(node);
    else { flush(row); row = [node]; }
  }
  if (row.length) flush(row);
  return out;
}

function renderHeatmap() {
  const el = $('heatmap'); if (!el || !el.clientWidth) return; // 隐藏时跳过（保留上次）
  const W = Math.max(280, el.clientWidth), H = el.clientWidth < 600 ? 320 : 240;
  el.style.height = H + 'px';
  const items = [];
  const aiRows = spotRows.filter(r => AI_SET.has(r.sym) && r.chg != null);
  if (aiRows.length) items.push({ key: 'ai', label: 'AI 概念', sym: '★ AI', chg: aiRows.reduce((s, r) => s + r.chg, 0) / aiRows.length, weight: 12, ai: true });
  SECTOR_ETF.forEach(e => {
    const row = spotRows.find(r => r.sym === e.s);
    if (!row || row.chg == null) return;
    items.push({ key: e.s, label: e.n, sym: e.s, chg: row.chg, weight: SECTOR_WT[e.s] || 3, rs: sectorRs[e.s] });
  });
  if (!items.length) { el.innerHTML = '<div class="ld">加载板块…</div>'; return; }
  const gap = 3;
  el.innerHTML = squarifyTM(items, W, H).map(t => {
    const tw = Math.max(0, t.w - gap), th = Math.max(0, t.h - gap);
    const tiny = tw < 58 || th < 40;
    const click = t.ai ? "Stocks.spotGroup('ai')" : `Stocks.go(${jsArg(t.sym)})`;
    const rs = (!tiny && t.rs?.r20 != null) ? `<div class="hs" title="20 日相对强弱：近 20 个交易日涨幅减去 SPY 同期涨幅">vs SPY 20D ${pctSigned(t.rs.r20)}</div>` : '';
    const inner = tiny
      ? `<div class="hn" style="font-size:11px">${esc(t.sym)}</div><div class="hc num" style="font-size:10px">${pctSigned(t.chg)}</div>`
      : `<div class="hl">${esc(t.label)}</div><div class="hn">${esc(t.sym)}</div><div class="hc num">${pctSigned(t.chg)}</div>${rs}`;
    return `<div class="ht${t.ai ? ' ai-tile' : ''}" style="left:${t.x.toFixed(1)}px;top:${t.y.toFixed(1)}px;width:${tw.toFixed(1)}px;height:${th.toFixed(1)}px;background:${heatColor(t.chg)}" onclick="${click}" title="${esc(t.label)} ${pctSigned(t.chg)}">${inner}</div>`;
  }).join('');
}

function boardRow(rank, sym, main, sub, cls) {
  return `<div class="bi" onclick="Stocks.go(${jsArg(sym)})"><span class="rk num">${rank}</span><span class="nm">${esc(sym)}</span><span class="vv num ${cls || ''}">${main}${sub ? `<div class="sub">${sub}</div>` : ''}</span></div>`;
}

function renderBoards() {
  const live = spotRows.filter(r => r.price != null && r.grp !== 'index');
  const up = [...live].sort((a, b) => b.chg - a.chg).slice(0, 10);
  const down = [...live].sort((a, b) => a.chg - b.chg).slice(0, 10);
  const vol = [...live].filter(r => r.dollarVol > 0).sort((a, b) => b.dollarVol - a.dollarVol).slice(0, 10);
  $('bdUp').innerHTML = up.map((r, i) => boardRow(i + 1, r.sym, pctSigned(r.chg), '$' + fP(r.price), clr(r.chg))).join('') || '<div class="empty">—</div>';
  $('bdDown').innerHTML = down.map((r, i) => boardRow(i + 1, r.sym, pctSigned(r.chg), '$' + fP(r.price), clr(r.chg))).join('') || '<div class="empty">—</div>';
  $('bdVol').innerHTML = vol.map((r, i) => boardRow(i + 1, r.sym, fU(r.dollarVol), fVol(r.vol) + '股', clr(r.chg))).join('') || '<div class="empty">—</div>';

  // 市值榜：按 MEGACAP 顺序，实时价
  const mc = MEGACAP.map(s => spotRows.find(r => r.sym === s.replace('^', ''))).filter(r => r && r.price != null).slice(0, 10);
  $('bdMcap').innerHTML = mc.map((r, i) => boardRow(i + 1, r.sym, '$' + fP(r.price), pctSigned(r.chg), clr(r.chg))).join('') || '<div class="empty">—</div>';

  // 热议榜：Apewisdom
  if (!trending.length) {
    $('bdHot').innerHTML = '<div class="empty">热议数据加载中<br>(Apewisdom)</div>';
  } else {
    $('bdHot').innerHTML = trending.slice(0, 10).map((t, i) => {
      const arrow = t.rankDelta == null ? '' : t.rankDelta > 0 ? `<span class="pos">▲${t.rankDelta}</span>` : t.rankDelta < 0 ? `<span class="neg">▼${-t.rankDelta}</span>` : '–';
      const senti = t.sentiment == null ? '' : t.sentiment > 0.55 ? 'pos' : t.sentiment < 0.45 ? 'neg' : 'flat';
      return `<div class="bi" onclick="Stocks.go(${jsArg(t.ticker)})"><span class="rk num">${i + 1}</span><span class="nm">${esc(t.ticker)}</span><span class="vv num ${senti}">${t.mentions}提及<div class="sub">${arrow}</div></span></div>`;
    }).join('');
  }
}

function setSpotSort(key) {
  if (spotSortKey === key) spotSortDir *= -1; else { spotSortKey = key; spotSortDir = -1; }
  renderSpotTable();
}

function renderSpotTable() {
  if (!spotRows.length) return;
  let list = spotRows.filter(r => r.price != null);
  if (spotGrpFilter === 'ai') list = list.filter(r => AI_SET.has(r.sym));
  else if (spotGrpFilter !== 'all') list = list.filter(r => r.grp === spotGrpFilter);
  const q = ($('spotSearch')?.value || '').toUpperCase();
  if (q) list = list.filter(r => r.sym.includes(q));
  const key = spotSortKey, dir = spotSortDir;
  list.sort((a, b) => { const av = a[key] ?? -Infinity, bv = b[key] ?? -Infinity; return (av < bv ? -1 : av > bv ? 1 : 0) * dir; });
  $('spotCnt').textContent = `${list.length} / 池内 ${spotRows.filter(r => r.price != null).length}`;
  const arr = k => spotSortKey === k ? (spotSortDir < 0 ? ' ▼' : ' ▲') : '';
  const act = k => spotSortKey === k ? ' act' : '';
  const hdr = `<div class="mt-hd">
    <div class="mt-sym so${act('sym')}" data-sort="sym">代码${arr('sym')}</div>
    <div class="mt-grp">分组</div><div style="width:56px"></div>
    <div class="mt-px so${act('price')}" data-sort="price">现价${arr('price')}</div>
    <div class="mt-chg so${act('chg')}" data-sort="chg">涨跌%${arr('chg')}</div>
    <div class="mt-vol so${act('dollarVol')}" data-sort="dollarVol">成交额${arr('dollarVol')}</div>
    <div class="mt-oi">52W区间</div></div>`;
  const rows = list.map(r => {
    const range52 = (r.w52l != null && r.w52h != null) ? `${fP(r.w52l)}–${fP(r.w52h)}` : '—';
    const prev = lastPx[r.sym];
    const flash = (prev != null && r.price != null && r.price !== prev) ? (r.price > prev ? ' fu' : ' fd') : '';
    return `<div class="mt-row" onclick="Stocks.go(${jsArg(r.sym)})">
      <div class="mt-sym">${esc(r.sym)}</div><div class="mt-grp">${GRP_LABEL[r.grp] || r.grp}</div>
      ${sparkSvg(r.closes)}
      <div class="mt-px num${flash}">$${fP(r.price)}</div>
      <div class="mt-chg num ${clr(r.chg)}">${pctSigned(r.chg)}</div>
      <div class="mt-vol num">${fU(r.dollarVol)}</div>
      <div class="mt-oi num" style="font-size:9px;color:var(--text3)">${range52}</div></div>`;
  }).join('');
  $('spotTable').innerHTML = hdr + (rows || '<div class="ld">无匹配</div>');
  $('spotTable').querySelectorAll('.mt-hd .so').forEach(el => el.onclick = () => setSpotSort(el.dataset.sort));
  spotRows.forEach(r => { if (r.price != null) lastPx[r.sym] = r.price; });
}

function setHlSort(key) {
  if (hlSortKey === key) hlSortDir *= -1; else { hlSortKey = key; hlSortDir = -1; }
  renderHl();
}

function renderHl() {
  let list = [...hlCoins];
  if (hlCatFilter !== 'all') list = list.filter(c => c.cat === hlCatFilter);
  const q = ($('hlSearch').value || '').toUpperCase();
  if (q) list = list.filter(c => c.name.includes(q));
  const key = hlSortKey, dir = hlSortDir;
  list.sort((a, b) => {
    const av = a[key], bv = b[key];
    if (typeof av === 'string' || typeof bv === 'string') return String(av).localeCompare(String(bv)) * dir;
    return ((av ?? -Infinity) < (bv ?? -Infinity) ? -1 : (av ?? -Infinity) > (bv ?? -Infinity) ? 1 : 0) * dir;
  });
  $('hlCnt').textContent = list.length + ' 条';
  if (!list.length) { $('hlTable').innerHTML = '<div class="ld">无合约</div>'; return; }
  // inferred 的加问号，别把按杠杆档位推断出的分类当成确定结论
  const tag = c => `<span style="font-size:8px;color:var(--text3);margin-left:4px"${c.inferred ? ' title="按杠杆档位推断，分类表未收录"' : ''}>${({ stock: '股', index: '指', commodity: '商', forex: '汇', other: '他' })[c.cat] || '?'}${c.inferred ? '?' : ''}</span>`;
  const arr = k => hlSortKey === k ? (hlSortDir < 0 ? ' ▼' : ' ▲') : '';
  const act = k => hlSortKey === k ? ' act' : '';
  const hdr = `<div class="mt-hd">
    <div class="mt-sym so${act('name')}" data-sort="name">合约${arr('name')}</div>
    <div class="mt-px so${act('mark')}" data-sort="mark">标记价${arr('mark')}</div>
    <div class="mt-chg so${act('chg')}" data-sort="chg">24H%${arr('chg')}</div>
    <div class="mt-oi so${act('oi')}" data-sort="oi">OI${arr('oi')}</div>
    <div class="mt-vol so${act('vol')}" data-sort="vol">成交额${arr('vol')}</div>
    <div class="mt-fund so${act('fund')}" data-sort="fund">资金费${arr('fund')}</div></div>`;
  $('hlTable').innerHTML = hdr + list.map(c => `<div class="mt-row" onclick="Stocks.go(${jsArg(c.name)})">
    <div class="mt-sym">${esc(c.name)}${hlCatFilter === 'all' ? tag(c) : ''}</div>
    <div class="mt-px num">$${fP(c.mark)}</div>
    <div class="mt-chg num ${clr(c.chg)}">${pctSigned(c.chg)}</div>
    <div class="mt-oi num">${fU(c.oi)}</div>
    <div class="mt-vol num">${fU(c.vol)}</div>
    <div class="mt-fund num ${clr(c.fund)}">${fF(c.fund)}</div></div>`).join('');
  $('hlTable').querySelectorAll('.mt-hd .so').forEach(el => el.onclick = () => setHlSort(el.dataset.sort));
}

// ───────────────────────── AI 自然语言选股 ─────────────────────────
async function runScreen(q) {
  showView('discovery');
  const el = $('screenResult'); if (!el) return;
  el.style.display = '';
  el.innerHTML = `<div class="sr-head"><span class="ic">★ AI 问答</span><span class="sr-q mono">“${esc(q)}”</span><span class="sr-st">AI 思考中…</span><button type="button" class="sr-x" onclick="Stocks.closeScreen()">✕</button></div>`;
  el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  try {
    const d = await fetch(`/api/ai-screen?q=${encodeURIComponent(q)}${isEN() ? '&lang=en' : ''}`, { signal: AbortSignal.timeout(40000) }).then(r => r.json());
    renderScreen(q, d);
  } catch (e) {
    el.innerHTML = `<div class="sr-head"><span class="sr-q mono">“${esc(q)}”</span><span class="sr-st neg">请求失败 ${esc(e.message)}</span><button type="button" class="sr-x" onclick="Stocks.closeScreen()">✕</button></div>`;
  }
}

function renderScreen(q, d) {
  const el = $('screenResult'); if (!el) return;
  if (!d.ok) {
    el.innerHTML = `<div class="sr-head"><span class="sr-q mono">“${esc(q)}”</span><button type="button" class="sr-x" onclick="Stocks.closeScreen()">✕</button></div>
      <div class="empty" style="padding:10px 12px">${esc(d.error || '选股失败')}${d.hint ? `<br><span style="color:var(--text3)">${esc(d.hint)}</span>` : ''}</div>`;
    return;
  }
  const rows = (d.picks || []).map((p, i) => {
    const r = spotRows.find(x => x.sym === p.symbol);
    const px = r && r.price != null ? `$${fP(r.price)}` : '—';
    const chg = r && r.chg != null ? `<span class="num ${clr(r.chg)}">${pctSigned(r.chg)}</span>` : '<span class="num" style="color:var(--text3)">—</span>';
    return `<div class="sr-row" onclick="Stocks.go(${jsArg(p.symbol)})">
      <span class="sr-rk num">${i + 1}</span>
      <span class="sr-sym">${esc(p.symbol)}</span>
      <span class="sr-rsn">${esc(p.reason || '')}</span>
      <span class="sr-px num">${px}</span>${chg}</div>`;
  }).join('');
  const ans = d.answer || d.interpreted || '';
  const hasPicks = (d.picks || []).length > 0;
  el.innerHTML = `
    <div class="sr-head">
      <span class="ic">★ AI 问答</span>
      <span class="sr-q mono">“${esc(q)}”</span>
      <span class="sr-st">${hasPicks ? `${d.picks.length} 标的 · ` : ''}${esc(d.model || '')}</span>
      <button type="button" class="sr-x" onclick="Stocks.closeScreen()">✕</button>
    </div>
    ${ans ? `<div class="sr-answer">${esc(ans)}</div>` : ''}
    ${hasPicks ? `<div class="sr-list-h">相关标的</div><div class="sr-list">${rows}</div>` : ''}
    ${d.caveats ? `<div class="note" style="padding:6px 12px 10px">⚠ ${esc(d.caveats)}</div>` : ''}
    <div class="note" style="padding:0 12px 10px;color:var(--text3)">AI 依据公开知识作答，现价/涨跌为实时数据；仅供参考非投资建议。点标的进 F9。</div>`;
}

// ───────────────────────── view B (F9) ─────────────────────────
function showView(name) {
  $('view-discovery').classList.toggle('on', name === 'discovery');
  $('view-f9').classList.toggle('on', name === 'f9');
  const k = $('view-kol'); if (k) k.classList.toggle('on', name === 'kol');
  const rh = $('view-rh'); if (rh) rh.classList.toggle('on', name === 'rh');
  // top-bar view menu: current label + active item
  const vmLbl = { discovery: '导览页', f9: '个股 F9', kol: '大V 持仓蒸馏', rh: 'Robinhood 生态' }[name];
  const vc = $('vmCur'); if (vc && vmLbl) vc.textContent = vmLbl;
  $('vmPop')?.querySelectorAll('.vm-item[data-v]').forEach(x => x.classList.toggle('on', x.dataset.v === name));
  vmClose();
  // 导览页用大问答框，顶栏小框隐藏（避免重复）；其它视图显示顶栏框
  document.body.classList.toggle('on-discovery', name === 'discovery');
  window.scrollTo(0, 0);
}

const kolCache = {};
async function loadKolPortfolio(handle, force) {
  handle = (handle || '').replace(/^@+/, '').trim();
  if (!handle) return;
  showView('kol');
  setStocksRoute('kol');
  if ($('kolIn')) $('kolIn').value = handle;
  const el = $('kolResult'); if (!el) return;
  if (force) delete kolCache[handle];
  startDistillFx(el, handle);
  try {
    const url = `/api/kol-portfolio?handle=${encodeURIComponent(handle)}${force ? `&nc=${Date.now()}` : ''}`;
    const d = kolCache[handle] || await fetch(url, { signal: AbortSignal.timeout(75000) }).then(r => r.json());
    stopDistillFx();
    if (!d.ok) { el.innerHTML = `<div class="empty" style="padding:20px">${esc(d.error || '蒸馏失败')}${d.hint ? `<br><span style="color:var(--text3)">${esc(d.hint)}</span>` : ''}</div>`; return; }
    kolCache[handle] = d;
    // 实时价
    const pm = {};
    const syms = [...new Set((d.holdings || []).map(h => h.symbol))];
    if (syms.length) { try { (await fetchYahooBatch(syms)).forEach(r => pm[r.sym] = r); } catch { /* 价格可选 */ } }
    renderKol(d, pm);
  } catch (e) { stopDistillFx(); el.innerHTML = `<div class="empty" style="padding:20px;color:var(--red)">${esc(e.message)}</div>`; }
}

// 蒸馏中特效：推文如蒸汽上升 → 汇入蒸馏瓶 + 分阶段状态
let dfxTimer = null;
function startDistillFx(el, handle) {
  const snippets = ['$NVDA 强烈看多', '梭哈存储 $MU', '$AVGX 两倍做多', 'AI光通信 $MRVL', '$DELL +57%', '存储是AI Gas费', '$AVGO 财报牛', '左脚存储右脚光'];
  const lefts = [16, 40, 64, 28, 52, 76, 34, 58];
  const tw = snippets.map((t, i) => `<span class="dfx-tw" style="left:${lefts[i]}%;animation-delay:${(i * 0.45).toFixed(2)}s">${esc(t)}</span>`).join('');
  el.innerHTML = `<div class="distill-fx">
    <div class="dfx-orb">🧪</div>
    <div class="dfx-stream">${tw}</div>
    <div class="dfx-cap" id="dfxCap">📡 opentwitter 读取 @${esc(handle)} 的推文…</div>
  </div>`;
  const steps = [`📡 opentwitter 读取 @${esc(handle)} 的推文…`, '🧪 Grok 蒸馏持仓观点…', '📊 匹配实时行情…'];
  let i = 0;
  clearInterval(dfxTimer);
  dfxTimer = setInterval(() => { i = (i + 1) % steps.length; const c = $('dfxCap'); if (c) c.innerHTML = steps[i]; }, 2600);
}
function stopDistillFx() { clearInterval(dfxTimer); dfxTimer = null; }

function renderKol(d, pm) {
  const el = $('kolResult'); if (!el) return;
  const sCls = s => /看多|持有/.test(s) ? 'pos' : /看空|已清/.test(s) ? 'neg' : 'flat';
  const rows = (d.holdings || []).map(h => {
    const r = pm[h.symbol];
    const px = r && r.price != null ? '$' + fP(r.price) : '—';
    const chg = r && r.chg != null ? `<span class="num ${clr(r.chg)}">${pctSigned(r.chg)}</span>` : '<span class="num" style="color:var(--text3)">—</span>';
    return `<div class="kol-row" onclick="Stocks.go(${jsArg(h.symbol)})">
      <span class="kr-sym">${esc(h.symbol)}</span>
      <span class="kr-name">${esc(h.name || '')}</span>
      <span class="kr-stance ${sCls(h.stance)}">${esc(h.stance)}</span>
      <span class="kr-conv">${esc(h.conviction)}</span>
      <span class="kr-reason">${esc(h.reason || '')}</span>
      <span class="kr-px num">${px}</span>${chg}</div>`;
  }).join('');
  el.innerHTML = `<div class="kol-card">
    <div class="kol-summary">
      <div class="kol-meta"><b>${esc(d.person || d.handle)}</b> <span style="color:var(--text3)">· ${(d.holdings || []).length} 标的 · ${esc(d.mode || '')}</span></div>
      <button type="button" class="kol-redo" title="蒸馏不准？重跑一次" onclick="Stocks.kol(${jsArg(d.handle || '')}, true)">↻ 重新蒸馏</button>
      ${d.summary ? `<div class="kol-sum-t">${esc(d.summary)}</div>` : ''}</div>
    <div class="kol-hd">
      <span class="kr-sym">代码</span><span class="kr-name">公司</span><span class="kr-stance">立场</span>
      <span class="kr-conv">信心</span><span class="kr-reason">依据</span><span class="kr-px">现价</span><span class="kr-chgh">当日</span></div>
    ${rows || '<div class="empty" style="padding:16px">未从其发帖蒸馏出美股标的</div>'}
    ${d.caveat ? `<div class="note" style="padding:8px 12px">⚠ ${esc(d.caveat)}</div>` : ''}
    ${(d.citations || []).length ? `<div class="note" style="padding:0 12px 8px">X 源：${d.citations.map((u, i) => `<a href="${esc(u)}" target="_blank" rel="noopener">#${i + 1}</a>`).join(' · ')}</div>` : ''}
    ${(d.notes || []).length ? `<div class="note" style="padding:0 12px 8px;color:var(--yellow)">注：${d.notes.map(x => esc(x)).join('；')}</div>` : ''}
    <div class="note" style="padding:0 12px 10px;color:var(--text3)">Grok 依据公开 X 发帖蒸馏推断，非其真实持仓、非投资建议。点行进 F9。</div>
  </div>`;
}

async function openF9(sym) {
  curSymbol = sym;
  $('cmdIn').value = sym;
  $('f9Sym').textContent = sym;
  $('f9Name').textContent = ''; $('f9Exch').textContent = '';
  $('f9Px').textContent = '—'; $('f9Chg').textContent = '';
  $('f9Stats').innerHTML = '';
  switchF9Tab('trend');
  showView('f9');
  setStocksRoute('f9', sym);

  // header quote (fetch fresh w/ chart for current range)
  await fetchSymbolYahoo(sym, f9Range);
  setDataTs('f9quote');
  await ensureSpyBench();
  renderF9Head(sym);
  renderChart(sym);
  renderBasis(sym);
  loadFundamentals(sym);
  loadSuperinvestors(sym);
}

function relStrength20(sym) {
  const r = spotRows.find(x => x.sym === sym);
  if (!r?.closes?.length || spyCloses.length < 6) return null;
  const n = r.closes.length, a = r.closes[n - 1], b = r.closes[Math.max(0, n - 6)];
  const sn = spyCloses.length, sa = spyCloses[sn - 1], sb = spyCloses[Math.max(0, sn - 6)];
  if (!b || !sb) return null;
  return (a - b) / b * 100 - (sa - sb) / sb * 100;
}

function renderF9Head(sym) {
  const r = spotRows.find(x => x.sym === sym || x.raw === sym);
  if (!r) return;
  $('f9Name').textContent = r.name || '';
  $('f9Exch').textContent = r.exch || '';
  $('f9Px').textContent = '$' + fP(r.price);
  $('f9Chg').innerHTML = `<span class="${clr(r.chg)}">${pctSigned(r.chg)}</span>`;
  const wl = loadUserWatch();
  const inWl = wl.includes(sym);
  const stats = [];
  if (r.lo != null && r.hi != null) stats.push(`日内 <b>${fP(r.lo)} – ${fP(r.hi)}</b>`);
  if (r.w52l != null && r.w52h != null && r.price != null) {
    const pct52 = (r.price - r.w52l) / (r.w52h - r.w52l) * 100;
    const dh = (r.price - r.w52h) / r.w52h * 100;
    const dl = (r.price - r.w52l) / r.w52l * 100;
    stats.push(`52周 <b>${fP(r.w52l)} – ${fP(r.w52h)}</b>`);
    stats.push(`距高 <b class="${clr(dh)}">${pctSigned(dh)}</b> · 距低 <b class="${clr(dl)}">${pctSigned(dl)}</b>`);
    stats.push(`52W位 <b>${fN(pct52, 0)}%</b>`);
  }
  const rs = relStrength20(sym);
  if (rs != null) stats.push(`vs SPY 20D <b class="${clr(rs)}">${pctSigned(rs)}</b>`);
  if (r.vol != null) stats.push(`成交量 <b>${fVol(r.vol)}</b>`);
  if (r.dollarVol) stats.push(`成交额 <b>${fU(r.dollarVol)}</b>`);
  stats.push(`分组 <b>${GRP_LABEL[r.grp] || r.grp}</b>`);
  stats.push(`<button type="button" class="wl-btn" onclick="Stocks.toggleWatch(${jsArg(sym)})">${inWl ? '★ 自选' : '＋ 自选'}</button>`);
  $('f9Stats').innerHTML = stats.join(' · ');
}

function switchF9Tab(sec) {
  $('f9Tabs').querySelectorAll('button').forEach(b => b.classList.toggle('on', b.dataset.sec === sec));
  $('view-f9').querySelectorAll('.f9-sec').forEach(s => s.classList.toggle('on', s.dataset.sec === sec));
  if (sec === 'ai' && curSymbol) loadAiTake(curSymbol);
  if (sec === 'gex' && curSymbol) loadGex(curSymbol);
  if (sec === 'profile' && curSymbol) { loadGrokX(curSymbol); loadNews(curSymbol); }
}

function timeAgo(s) {
  const t = Date.parse(s); if (isNaN(t)) return '';
  const m = Math.max(0, (Date.now() - t) / 60000);
  // 媒体名可能是中文,整串就翻不动 —— 时间在源头按语言出
  if (isEN()) {
    if (m < 60) return Math.round(m) + 'm ago';
    if (m < 1440) return Math.round(m / 60) + 'h ago';
    return Math.round(m / 1440) + 'd ago';
  }
  if (m < 60) return Math.round(m) + '分钟前';
  if (m < 1440) return Math.round(m / 60) + '小时前';
  return Math.round(m / 1440) + '天前';
}

const newsCache = {};
function isEN() { try { return !!(window.RU7I18N && window.RU7I18N.isEN && window.RU7I18N.isEN()); } catch (e) { return false; } }

async function loadNews(sym) {
  const el = $('dNews'); if (!el) return;
  if (newsCache[sym]) { el.innerHTML = newsCache[sym]; return; }
  el.innerHTML = '<div class="ld">加载新闻…</div>';
  const r = spotRows.find(x => x.sym === sym);
  const name = (r?.name || '').replace(/\b(Inc|Corp|Corporation|Ltd|Co|Company|Holdings|Group|Technologies|Technology|Limited)\b\.?/gi, '').trim();
  const en = isEN();
  const q = en ? `${name || sym} stock` : `${name || sym} 股票`;
  try {
    const d = await fetch(`/api/news?q=${encodeURIComponent(q)}&n=8&maxAgeH=48&when=1d${en ? '&lang=en' : ''}`, { signal: AbortSignal.timeout(15000) }).then(r => r.json());
    if (sym !== curSymbol) return;
    const items = d.items || [];
    if (!items.length) { el.innerHTML = '<div class="empty">近 2 天无相关中文新闻</div>'; return; }
    const html = items.map(it => `<a class="news-item" href="${esc(it.link)}" target="_blank" rel="noopener">
      <span class="nw-t">${esc(it.title)}</span>
      <span class="nw-m">${esc(it.source || '')}${it.pubDate ? ' · ' + timeAgo(it.pubDate) : ''}</span></a>`).join('');
    newsCache[sym] = html; el.innerHTML = html;
    setDataTs('f9news');
  } catch (e) { if (sym === curSymbol) el.innerHTML = `<div class="empty">${esc(e.message)}</div>`; }
}

const grokCache = {};
const grokCacheTs = {};
async function loadGrokX(sym) {
  const el = $('dGrokX'); if (!el) return;
  if (grokCache[sym]) { renderGrokX(grokCache[sym]); if (grokCacheTs[sym]) setDataTs('f9grok', grokCacheTs[sym]); return; }
  el.innerHTML = '<div class="ld">Grok 读取 X 中…（约 10–20 秒）</div>';
  try {
    const d = await fetch(`/api/grok-x?symbol=${encodeURIComponent(sym)}`, { signal: AbortSignal.timeout(45000) }).then(r => r.json());
    if (sym === curSymbol) { grokCache[sym] = d; grokCacheTs[sym] = Date.now(); renderGrokX(d); setDataTs('f9grok'); }
  } catch (e) { if (sym === curSymbol) el.innerHTML = `<div class="empty" style="color:var(--red)">${esc(e.message)}</div>`; }
}
function renderGrokX(d) {
  const el = $('dGrokX'); if (!el) return;
  srcBadge('bgGrok', d.model ? esc(d.model) : 'Grok');
  if (!d.ok) { el.innerHTML = `<div class="empty">${esc(d.error || '不可用')}${d.hint ? `<br><span style="color:var(--text3)">${esc(d.hint)}</span>` : ''}</div>`; return; }
  const t = d.take || {};
  const sCls = t.sentiment === '看多' ? 'pos' : t.sentiment === '看空' ? 'neg' : 'flat';
  const li = (t.bullets || []).map(x => `<li>${esc(x)}</li>`).join('') || '<li style="color:var(--text3)">—</li>';
  el.innerHTML = `
    <div class="ai-dir">
      <span class="ai-pill ${sCls}">${esc(t.sentiment || '中性')}</span>
      <span class="ai-conv">热度 <b>${esc(t.heat || '—')}</b></span>
      <span class="ai-sum">${esc(t.summary || '')}</span>
    </div>
    <ul class="ai-ul pos-ul" style="margin-top:4px">${li}</ul>
    ${t.caveat ? `<div class="note">⚠ ${esc(t.caveat)}</div>` : ''}
    ${(d.citations || []).length ? `<div class="note">X 源：${d.citations.map((u, i) => `<a href="${esc(u)}" target="_blank" rel="noopener">#${i + 1}</a>`).join(' · ')}</div>` : ''}
    <div class="note" style="color:var(--text3)">Grok ${esc(d.model || '')} 读实时 X · ${d.ts ? new Date(d.ts).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }) : ''} · 舆情非投资建议</div>`;
}

const gexCache = {};
const gexCacheTs = {};
async function loadGex(sym) {
  const el = $('dGex'); if (!el) return;
  if (gexCache[sym]) { renderGex(gexCache[sym]); if (gexCacheTs[sym]) setDataTs('f9gex', gexCacheTs[sym]); return; }
  el.innerHTML = '<div class="ld">加载期权 GEX…</div>';
  try {
    const d = await fetch(`/api/polygon-gex?symbol=${encodeURIComponent(sym)}`, { signal: AbortSignal.timeout(25000) }).then(r => r.json());
    if (sym === curSymbol) { gexCache[sym] = d; gexCacheTs[sym] = Date.now(); renderGex(d); setDataTs('f9gex'); }
  } catch (e) { if (sym === curSymbol) el.innerHTML = `<div class="empty" style="color:var(--red)">${esc(e.message)}</div>`; }
}
function renderGex(d) {
  const el = $('dGex'); if (!el) return;
  srcBadge('bgGex', 'Polygon');
  if (!d.ok) { el.innerHTML = `<div class="empty">${esc(d.error || '不可用')}${d.hint ? `<br><span style="color:var(--text3)">${esc(d.hint)}</span>` : ''}</div>`; setDataTs('f9gex'); return; }
  if (!d.strikes || !d.strikes.length) { el.innerHTML = `<div class="empty">${esc(d.note || '无期权数据')}</div>`; return; }
  const maxAbs = Math.max(...d.strikes.map(s => Math.max(Math.abs(s.callGex), Math.abs(s.putGex))), 1);
  const netCls = d.netGexSign === 'positive' ? 'pos' : 'neg';
  let rows = d.strikes.slice().reverse().map(s => {
    const cw = Math.round(Math.abs(s.callGex) / maxAbs * 100), pw = Math.round(Math.abs(s.putGex) / maxAbs * 100);
    const atm = d.spot && Math.abs(s.strike - d.spot) / d.spot < 0.01;
    const tag = s.strike === d.callWall ? ' <span class="pos" style="font-size:8px">CALL墙</span>' : s.strike === d.putWall ? ' <span class="neg" style="font-size:8px">PUT墙</span>' : '';
    return `<div class="gex-row${atm ? ' atm' : ''}"><span class="gx-k num">${fP(s.strike)}${tag}</span>
      <span class="gx-bar gx-left"><span class="gx-p" style="width:${pw}%"></span></span>
      <span class="gx-bar gx-right"><span class="gx-c" style="width:${cw}%"></span></span></div>`;
  }).join('');
  const pc = d.putCallRatio != null ? fN(d.putCallRatio, 2) : '—';
  const iv = d.avgIvPct != null ? fN(d.avgIvPct, 1) + '%' : '—';
  el.innerHTML = `
    <div class="gex-top">
      <div><span>现价</span><b class="num">${d.spot != null ? '$' + fP(d.spot) : '—'}</b></div>
      <div><span>净 GEX</span><b class="num ${netCls}">${d.netGexSign === 'positive' ? '正(抑波动)' : '负(放大波动)'}</b></div>
      <div><span>Put/Call OI</span><b class="num">${pc}</b></div>
      <div><span>均 IV</span><b class="num">${iv}</b></div>
      <div><span>Call 墙</span><b class="num pos">${d.callWall != null ? fP(d.callWall) : '—'}</b></div>
      <div><span>Put 墙</span><b class="num neg">${d.putWall != null ? fP(d.putWall) : '—'}</b></div>
    </div>
    <div class="gex-head"><span>行权价</span><span style="color:var(--red)">◄ Put gamma</span><span style="color:var(--green)">Call gamma ►</span></div>
    <div class="gex-list">${rows}</div>
    <div class="note">到期 ${esc(d.expiry)} · GEX≈gamma×OI×100×现价。P/C=Put OI / Call OI；均 IV 为快照隐含波动率均值。${d.darkPoolNote ? `<br>${esc(d.darkPoolNote)}` : ''}</div>`;
}

const aiTakeCache = {};
const aiTakeCacheTs = {};
async function loadAiTake(sym) {
  const el = $('dAiTake'); if (!el) return;
  if (aiTakeCache[sym]) { renderAiTake(aiTakeCache[sym]); if (aiTakeCacheTs[sym]) setDataTs('f9ai', aiTakeCacheTs[sym]); return; }
  el.innerHTML = '<div class="ld">Claude 研判生成中…（首次约 5–10 秒）</div>';
  try {
    const d = await fetch(`/api/ai-stock-take?symbol=${encodeURIComponent(sym)}${isEN() ? '&lang=en' : ''}`, { signal: AbortSignal.timeout(40000) }).then(r => r.json());
    if (sym === curSymbol) { aiTakeCache[sym] = d; aiTakeCacheTs[sym] = Date.now(); renderAiTake(d); setDataTs('f9ai'); }
  } catch (e) {
    if (sym === curSymbol) el.innerHTML = `<div class="empty" style="color:var(--red)">研判请求失败：${esc(e.message)}</div>`;
  }
}

function renderAiTake(d) {
  const el = $('dAiTake'); if (!el) return;
  srcBadge('bgAi', d.model ? esc(d.model) : 'Claude');
  if (!d.ok) {
    el.innerHTML = `<div class="empty">${esc(d.error || '研判不可用')}${d.hint ? `<br><span style="color:var(--text3)">${esc(d.hint)}</span>` : ''}</div>`;
    return;
  }
  const t = d.take || {};
  const dirCls = t.direction === '看多' ? 'pos' : t.direction === '看空' ? 'neg' : 'flat';
  const li = arr => (arr || []).map(x => `<li>${esc(x)}</li>`).join('') || '<li style="color:var(--text3)">—</li>';
  const lv = t.levels || {};
  const when = d.ts ? new Date(d.ts).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';
  el.innerHTML = `
    <div class="ai-dir">
      <span class="ai-pill ${dirCls}">${esc(t.direction || '观望')}</span>
      <span class="ai-conv">信心 <b>${esc(t.conviction || '—')}</b></span>
      <span class="ai-sum">${esc(t.summary || '')}</span>
    </div>
    <div class="ai-cols">
      <div class="ai-blk"><div class="ai-h">支撑逻辑</div><ul class="ai-ul pos-ul">${li(t.thesis)}</ul></div>
      <div class="ai-blk"><div class="ai-h">风险 / 证伪</div><ul class="ai-ul neg-ul">${li(t.risks)}</ul></div>
    </div>
    <div class="ai-lv">
      <div><span>支撑</span><b class="pos">${esc(lv.support || '—')}</b></div>
      <div><span>阻力</span><b class="neg">${esc(lv.resistance || '—')}</b></div>
    </div>
    <div class="note">Claude ${esc(d.model || '')} · ${when} · 数据：Yahoo + SEC/FINRA/AV。AI 研判仅供信息参考，非投资建议。</div>`;
}

// simple moving average; returns array aligned to src, null until enough data
function sma(src, p) {
  const out = new Array(src.length).fill(null);
  let sum = 0;
  for (let i = 0; i < src.length; i++) {
    sum += src[i];
    if (i >= p) sum -= src[i - p];
    if (i >= p - 1) out[i] = sum / p;
  }
  return out;
}
function emaSeries(src, p) {
  const out = new Array(src.length).fill(null);
  if (src.length < p) return out;
  let prev = src.slice(0, p).reduce((a, b) => a + b, 0) / p;
  out[p - 1] = prev;
  const k = 2 / (p + 1);
  for (let i = p; i < src.length; i++) {
    prev = src[i] * k + prev * (1 - k);
    out[i] = prev;
  }
  return out;
}
function rsi(closes, period = 14) {
  const out = new Array(closes.length).fill(null);
  if (closes.length < period + 1) return out;
  let ag = 0, al = 0;
  for (let i = 1; i <= period; i++) {
    const d = closes[i] - closes[i - 1];
    if (d >= 0) ag += d; else al -= d;
  }
  ag /= period; al /= period;
  out[period] = al === 0 ? 100 : 100 - 100 / (1 + ag / al);
  for (let i = period + 1; i < closes.length; i++) {
    const d = closes[i] - closes[i - 1];
    const g = d > 0 ? d : 0, l = d < 0 ? -d : 0;
    ag = (ag * (period - 1) + g) / period;
    al = (al * (period - 1) + l) / period;
    out[i] = al === 0 ? 100 : 100 - 100 / (1 + ag / al);
  }
  return out;
}
function macd(closes) {
  const e12 = emaSeries(closes, 12), e26 = emaSeries(closes, 26);
  const line = closes.map((_, i) => (e12[i] != null && e26[i] != null ? e12[i] - e26[i] : null));
  const sig = emaSeries(line.map(v => v ?? 0), 9);
  const hist = line.map((v, i) => (v != null && sig[i] != null ? v - sig[i] : null));
  return { line, signal: sig, hist };
}
function maAlignment(closes) {
  const n = closes.length;
  if (n < 50) return { label: '数据不足', cls: 'flat' };
  const ma20 = sma(closes, 20)[n - 1], ma50 = sma(closes, 50)[n - 1];
  const ma200 = n >= 200 ? sma(closes, 200)[n - 1] : null;
  const px = closes[n - 1];
  if (ma200 != null && px > ma20 && ma20 > ma50 && ma50 > ma200) return { label: '多头排列', cls: 'pos' };
  if (ma200 != null && px < ma20 && ma20 < ma50 && ma50 < ma200) return { label: '空头排列', cls: 'neg' };
  if (ma20 != null && ma50 != null && ma20 > ma50 && px > ma50) return { label: '短期偏多', cls: 'pos' };
  if (ma20 != null && ma50 != null && ma20 < ma50 && px < ma50) return { label: '短期偏空', cls: 'neg' };
  return { label: '震荡', cls: 'flat' };
}
async function ensureSpyBench() {
  if (spyCloses.length >= 6) return;
  try {
    const d = await fetch('/api/yahoo?s=SPY&range=1mo&interval=1d', { signal: AbortSignal.timeout(15000) }).then(r => r.json());
    const q = (d?.quoteResponse?.result || [])[0];
    if (q?.closes?.length) spyCloses = q.closes;
  } catch { /* ignore */ }
}
function renderTechPanel(bars) {
  const el = $('f9Tech'); if (!el || !bars?.length) return;
  const closes = bars.map(b => b.c);
  const r = spotRows.find(x => x.sym === curSymbol);
  const rsiV = rsi(closes).at(-1);
  const mac = macd(closes);
  const macV = mac.line.at(-1), macS = mac.signal.at(-1), macH = mac.hist.at(-1);
  const align = maAlignment(closes);
  let w52bar = '';
  if (r?.w52l != null && r?.w52h != null && r.price != null) {
    const pct = Math.max(0, Math.min(100, (r.price - r.w52l) / (r.w52h - r.w52l) * 100));
    w52bar = `<div class="tp-row"><span class="tp-l">52W 位置</span><div class="w52-track"><div class="w52-fill" style="width:${pct.toFixed(1)}%"></div></div><span class="tp-v num">${fN(pct, 0)}%</span></div>`;
  }
  const macCls = macH != null ? (macH >= 0 ? 'pos' : 'neg') : 'flat';
  const rsiCls = rsiV != null ? (rsiV >= 70 ? 'neg' : rsiV <= 30 ? 'pos' : 'flat') : 'flat';
  el.innerHTML = `
    <div class="tp-grid">
      <div class="tp-cell"><span class="tp-l">MA 排列</span><b class="${align.cls}">${esc(align.label)}</b></div>
      <div class="tp-cell"><span class="tp-l">RSI(14)</span><b class="num ${rsiCls}">${rsiV != null ? fN(rsiV, 1) : '—'}</b></div>
      <div class="tp-cell"><span class="tp-l">MACD</span><b class="num ${macCls}">${macV != null ? fN(macV, 3) : '—'}</b><span class="tp-s">柱 ${macH != null ? fN(macH, 3) : '—'}</span></div>
      <div class="tp-cell"><span class="tp-l">Signal</span><b class="num">${macS != null ? fN(macS, 3) : '—'}</b></div>
    </div>${w52bar}`;
}
function chartTs(t, intraday) {
  if (t == null) return '—';
  const d = new Date(t * 1000);
  const mm = String(d.getMonth() + 1).padStart(2, '0'), dd = String(d.getDate()).padStart(2, '0');
  if (intraday) return `${mm}-${dd} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  return `${d.getFullYear()}-${mm}-${dd}`;
}

async function renderChart(sym) {
  const wrap = $('f9Chart');
  wrap.innerHTML = '<div class="ld">加载走势…</div>';
  const q = await fetchSymbolYahoo(sym, f9Range);
  let bars = (q?.ohlc || []).filter(b => b && b.c != null);
  if (bars.length < 2 && (q?.closes || []).length >= 2) {
    // fallback: synthesize flat bars from closes if OHLC unavailable
    bars = q.closes.map((c, i) => ({ t: (q.timestamps || [])[i] ?? null, o: c, h: c, l: c, c, v: null }));
  }
  if (bars.length < 2) { wrap.innerHTML = '<div class="ld">无走势数据</div>'; return; }
  chartBars = bars;
  drawChart();
  setDataTs('f9chart');
}

// Pure render from chartBars — called by renderChart and on resize.
function drawChart() {
  const wrap = $('f9Chart');
  const bars = chartBars;
  if (!bars || bars.length < 2) return;
  const intraday = f9Range === '1d' || f9Range === '5d';
  const n = bars.length;
  const W = Math.max(320, Math.round(wrap.clientWidth || 960)), H = 240;
  const padL = 6, padR = 56, padT = 10, axisB = 16, volH = 38, gap = 6;
  const priceTop = padT, priceBot = H - axisB - volH - gap;
  const volTop = priceBot + gap, volBot = H - axisB;

  // scales
  let lo = Infinity, hi = -Infinity, maxV = 0;
  bars.forEach(b => {
    const bh = b.h ?? b.c, bl = b.l ?? b.c;
    if (bh > hi) hi = bh; if (bl < lo) lo = bl;
    if ((b.v || 0) > maxV) maxV = b.v;
  });
  const pad = (hi - lo) * 0.04 || hi * 0.01 || 1; hi += pad; lo -= pad;
  const span = hi - lo || 1;
  const innerW = W - padL - padR, slot = innerW / n, bw = Math.max(1, Math.min(slot * 0.68, 13));
  const xc = i => padL + slot * (i + 0.5);
  const yP = v => priceTop + (1 - (v - lo) / span) * (priceBot - priceTop);
  const yV = v => volBot - (maxV ? v / maxV : 0) * (volBot - volTop);

  // gridlines + right price axis
  let grid = '';
  for (let g = 0; g <= 4; g++) {
    const val = lo + span * g / 4, yy = yP(val);
    grid += `<line class="grid" x1="${padL}" y1="${yy.toFixed(1)}" x2="${(W - padR).toFixed(1)}" y2="${yy.toFixed(1)}"/>`;
    grid += `<text class="yl" x="${(W - padR + 5).toFixed(1)}" y="${(yy + 3).toFixed(1)}">${fP(val)}</text>`;
  }

  // candles + volume bars
  let candles = '', vols = '';
  bars.forEach((b, i) => {
    const o = b.o ?? b.c, c = b.c, bh = b.h ?? Math.max(o, c), bl = b.l ?? Math.min(o, c);
    const up = c >= o, col = up ? 'var(--green)' : 'var(--red)';
    const x = xc(i), top = Math.min(yP(o), yP(c)), bot = Math.max(yP(o), yP(c)), bodyH = Math.max(1, bot - top);
    candles += `<line x1="${x.toFixed(1)}" y1="${yP(bh).toFixed(1)}" x2="${x.toFixed(1)}" y2="${yP(bl).toFixed(1)}" stroke="${col}" stroke-width="1"/>`;
    candles += `<rect x="${(x - bw / 2).toFixed(1)}" y="${top.toFixed(1)}" width="${bw.toFixed(1)}" height="${bodyH.toFixed(1)}" fill="${col}"/>`;
    if (b.v != null) vols += `<rect x="${(x - bw / 2).toFixed(1)}" y="${yV(b.v).toFixed(1)}" width="${bw.toFixed(1)}" height="${(volBot - yV(b.v)).toFixed(1)}" fill="${col}" opacity="0.32"/>`;
  });

  // moving averages
  const closes = bars.map(b => b.c);
  const maLine = (period, color) => {
    if (n < period) return '';
    const ma = sma(closes, period);
    const pts = ma.map((v, i) => v == null ? null : `${xc(i).toFixed(1)},${yP(v).toFixed(1)}`).filter(Boolean).join(' ');
    return `<polyline fill="none" stroke="${color}" stroke-width="1.2" stroke-opacity="0.9" points="${pts}"/>`;
  };
  const ma20 = maLine(20, 'var(--mint)'), ma50 = maLine(50, 'var(--pink)'), ma200 = maLine(200, '#a78bfa');

  // last price dashed line + tag
  const last = closes[n - 1], lastY = yP(last), lastUp = last >= (bars[n - 1].o ?? last);
  const lastCol = lastUp ? 'var(--green)' : 'var(--red)';
  const lastLine = `<line x1="${padL}" y1="${lastY.toFixed(1)}" x2="${(W - padR).toFixed(1)}" y2="${lastY.toFixed(1)}" stroke="${lastCol}" stroke-width="1" stroke-dasharray="3 3" opacity="0.7"/>
    <rect x="${(W - padR).toFixed(1)}" y="${(lastY - 7).toFixed(1)}" width="${(padR).toFixed(1)}" height="14" fill="${lastCol}"/>
    <text x="${(W - padR + 5).toFixed(1)}" y="${(lastY + 3).toFixed(1)}" style="fill:#fff;font-weight:700">${fP(last)}</text>`;

  // time axis (start / quartiles / end)
  let timeAxis = '';
  [0, Math.floor(n / 3), Math.floor(2 * n / 3), n - 1].forEach((i, k) => {
    const x = xc(i), anchor = k === 0 ? 'start' : k === 3 ? 'end' : 'middle';
    timeAxis += `<text class="yl" x="${x.toFixed(1)}" y="${(H - 4).toFixed(1)}" text-anchor="${anchor}">${chartTs(bars[i].t, intraday)}</text>`;
  });

  wrap.innerHTML = `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none">
    ${grid}
    <line class="grid" x1="${padL}" y1="${volTop.toFixed(1)}" x2="${(W - padR).toFixed(1)}" y2="${volTop.toFixed(1)}"/>
    ${vols}${candles}${ma20}${ma50}${ma200}${lastLine}${timeAxis}
    <line id="chV" class="cross" x1="0" y1="${priceTop}" x2="0" y2="${volBot.toFixed(1)}" style="opacity:0"/>
    <circle id="chDot" class="cross-dot" cx="0" cy="0" r="2.6" style="opacity:0"/>
  </svg>
  <div class="chart-legend"><span class="ma20">━ MA20</span><span class="ma50">━ MA50</span><span class="ma200">━ MA200</span></div>
  <div class="ctip" style="opacity:0"></div>`;
  renderTechPanel(bars);

  // crosshair + tooltip
  const svg = wrap.querySelector('svg');
  const tip = wrap.querySelector('.ctip');
  const chV = svg.querySelector('#chV'), chDot = svg.querySelector('#chDot');
  const onMove = e => {
    const rect = svg.getBoundingClientRect();
    const px = (e.clientX - rect.left) / rect.width * W;
    let i = Math.round((px - padL) / slot - 0.5);
    i = Math.max(0, Math.min(n - 1, i));
    const b = bars[i], x = xc(i);
    chV.setAttribute('x1', x); chV.setAttribute('x2', x); chV.style.opacity = 1;
    chDot.setAttribute('cx', x); chDot.setAttribute('cy', yP(b.c)); chDot.style.opacity = 1;
    const o = b.o ?? b.c, chg = o ? (b.c - o) / o * 100 : 0;
    tip.innerHTML = `<div class="ct-t">${chartTs(b.t, intraday)}</div>
      <div class="ct-r"><span>开</span><b>${fP(o)}</b></div>
      <div class="ct-r"><span>高</span><b>${fP(b.h ?? b.c)}</b></div>
      <div class="ct-r"><span>低</span><b>${fP(b.l ?? b.c)}</b></div>
      <div class="ct-r"><span>收</span><b class="${clr(chg)}">${fP(b.c)}</b></div>
      <div class="ct-r"><span>涨跌</span><b class="${clr(chg)}">${pctSigned(chg)}</b></div>
      ${b.v != null ? `<div class="ct-r"><span>量</span><b>${fVol(b.v)}</b></div>` : ''}`;
    tip.style.opacity = 1;
    const cssX = e.clientX - rect.left;
    tip.style.left = (cssX > rect.width - 130 ? cssX - 122 : cssX + 14) + 'px';
  };
  svg.addEventListener('mousemove', onMove);
  svg.addEventListener('mouseleave', () => { chV.style.opacity = 0; chDot.style.opacity = 0; tip.style.opacity = 0; });
}

function renderBasis(sym) {
  const card = $('basisCard');
  const hl = hlCoins.find(c => c.name === sym);
  const spot = spotRows.find(r => r.sym === sym);
  if (!hl || !spot || spot.price == null) { card.style.display = 'none'; return; }
  card.style.display = '';
  const basis = (hl.mark - spot.price) / spot.price * 100;
  const lbl = basis >= 0 ? '升水' : '贴水';
  $('basisGrid').innerHTML = `
    <div class="bcell"><div class="l">现货 Yahoo</div><div class="v">$${fP(spot.price)}</div></div>
    <div class="bcell"><div class="l">HL 标记价</div><div class="v">$${fP(hl.mark)}</div></div>
    <div class="bcell"><div class="l">基差 (${lbl})</div><div class="v ${clr(basis)}">${pctSigned(basis)}</div></div>
    <div class="bcell"><div class="l">资金费 / OI</div><div class="v ${clr(hl.fund)}" style="font-size:13px">${fF(hl.fund)}<br><span style="font-size:11px;color:var(--text3)">${fU(hl.oi)}</span></div></div>`;
  $('basisNote').textContent = `HL XYZ 永续相对 Yahoo 现货${lbl} ${Math.abs(basis).toFixed(2)}%；正资金费=多头付费，反映多空拥挤度。`;
}

function srcBadge(id, label) { const el = $(id); if (el) el.textContent = label; }

async function loadSuperinvestors(sym) {
  const el = $('dSuper'); if (!el) return;
  el.innerHTML = '<div class="ld">加载超投持仓…</div>';
  try {
    const d = await fetch(`/api/dataroma?symbol=${encodeURIComponent(sym)}`, { signal: AbortSignal.timeout(20000) }).then(r => r.json());
    if (sym !== curSymbol) return;
    if (!d.ok) { el.innerHTML = `<div class="empty">${esc(d.error || '无数据')}</div>`; return; }
    if (!d.holders || !d.holders.length) { el.innerHTML = '<div class="empty">Dataroma 无该票超投持仓记录</div>'; return; }
    const actCls = a => a.dir === 'up' ? 'pos' : a.dir === 'down' ? 'neg' : 'flat';
    let h = '<table class="dt"><thead><tr><th>机构 / 投资人</th><th class="n">仓位%</th><th>近期</th><th class="n">股数</th><th class="n">市值</th></tr></thead><tbody>';
    d.holders.slice(0, 15).forEach(x => {
      h += `<tr><td>${esc(x.manager.slice(0, 34))}</td>
        <td class="n">${x.pctPortfolio != null ? fN(x.pctPortfolio, 2) + '%' : '—'}</td>
        <td class="${actCls(x.activity)}">${esc(x.activity.label)}</td>
        <td class="n">${x.shares != null ? fN(x.shares, 0) : '—'}</td>
        <td class="n">${x.value != null ? fU(x.value) : '—'}</td></tr>`;
    });
    h += `</tbody></table><div class="note">Dataroma 超级投资者 13F 持仓（季度更新）· 共 ${d.count} 家持有 · <a href="https://www.dataroma.com/m/stock.php?sym=${encodeURIComponent(d.symbol)}" target="_blank" rel="noopener">Dataroma ↗</a></div>`;
    el.innerHTML = h;
  } catch (e) { if (sym === curSymbol) el.innerHTML = `<div class="empty" style="color:var(--red)">${esc(e.message)}</div>`; }
}

async function loadFundamentals(sym) {
  ['dOverview', 'dRec', 'dEarnings', 'dShort', 'dInsider', 'd13f'].forEach(id => { if ($(id)) $(id).innerHTML = '<div class="ld">加载…</div>'; });
  $('srcStatus').innerHTML = '<span class="stag">加载数据源…</span>';
  const cached = readFundCache(sym);
  if (cached?.ok) {
    renderFundamentals(cached, true);
    try {
      const raw = JSON.parse(localStorage.getItem(FUND_CACHE_PREFIX + sym) || '{}');
      setDataTs('f9fund', raw.ts || Date.now());
    } catch { setDataTs('f9fund'); }
  }
  try {
    const r = await fetch(`/api/us-fundamentals?symbol=${encodeURIComponent(sym)}`, { signal: AbortSignal.timeout(55000) });
    const d = await r.json();
    if (!d.ok) { if (!cached) fundamentalsError(d.error || '无数据'); return; }
    writeFundCache(sym, d);
    if (sym === curSymbol) { renderFundamentals(d); setDataTs('f9fund'); }
  } catch (e) { if (!cached) fundamentalsError(e.message, true); }
}
function fundamentalsError(msg, red) {
  const m = `<div class="empty"${red ? ' style="color:var(--red)"' : ''}>${esc(msg)}</div>`;
  ['dOverview', 'dRec', 'dEarnings', 'dShort', 'dInsider', 'd13f'].forEach(id => { if ($(id)) $(id).innerHTML = m; });
}

function renderFundamentals(d, fromCache) {
  // valuation
  srcBadge('bgOverview', d.overviewSource === 'alpha-vantage' ? 'Alpha Vantage' : '需 AV Key');
  const o = d.overview;
  $('dOverview').innerHTML = o ? `<table class="dt">
    <tr><td>Forward PE</td><td class="n">${o.forwardPe != null ? fN(o.forwardPe, 2) : '—'}</td></tr>
    <tr><td>Trailing PE</td><td class="n">${o.pe != null ? fN(o.pe, 2) : '—'}</td></tr>
    <tr><td>PEG</td><td class="n">${o.peg != null ? fN(o.peg, 2) : '—'}</td></tr>
    <tr><td>毛利率 (TTM)</td><td class="n">${pct(o.grossMargin)}</td></tr>
    <tr><td>营业利润率</td><td class="n">${pct(o.operatingMargin)}</td></tr>
    <tr><td>收入增速 YoY</td><td class="n ${clr(o.revenueGrowthYoy)}">${pct(o.revenueGrowthYoy)}</td></tr>
    <tr><td>盈利增速 YoY</td><td class="n ${clr(o.earningsGrowthYoy)}">${pct(o.earningsGrowthYoy)}</td></tr>
    <tr><td>经营现金流 TTM</td><td class="n">${o.operatingCashflowTtm != null ? fU(o.operatingCashflowTtm) : '—'}</td></tr>
    <tr><td>自由现金流</td><td class="n">${o.freeCashFlow != null ? fU(o.freeCashFlow) : '—'}</td></tr>
    <tr><td>分析师目标价</td><td class="n">${o.analystTarget != null ? '$' + fP(o.analystTarget) : '—'}</td></tr>
    </table>` : '<div class="empty">无估值快照（AV 配额或未配 Key）</div>';

  // recommendation
  srcBadge('bgRec', d.recommendationSource === 'finnhub' ? 'Finnhub' : '需 Key');
  const rec = d.recommendation || [];
  $('dRec').innerHTML = rec.length ? (() => { const l = rec[0]; return `<table class="dt">
    <tr><td><span class="pos">Strong Buy</span></td><td class="n">${l.strongBuy ?? '—'}</td></tr>
    <tr><td><span class="pos">Buy</span></td><td class="n">${l.buy ?? '—'}</td></tr>
    <tr><td>Hold</td><td class="n">${l.hold ?? '—'}</td></tr>
    <tr><td><span class="neg">Sell</span></td><td class="n">${l.sell ?? '—'}</td></tr>
    <tr><td><span class="neg">Strong Sell</span></td><td class="n">${l.strongSell ?? '—'}</td></tr>
    <tr><td>周期</td><td class="n">${esc(l.period || '—')}</td></tr></table>`; })()
    : '<div class="empty">需配置 FINNHUB_API_KEY<br><span style="color:var(--text3)">分析师共识暂无免费源</span></div>';

  // earnings
  srcBadge('bgEarn', d.earningsSource === 'alpha-vantage' ? 'Alpha Vantage' : d.earningsSource === 'finnhub' ? 'Finnhub' : '—');
  const next = d.earningsNext;
  let intro = '';
  if (next) {
    let countdown = '';
    const dt = Date.parse(next.date);
    if (!isNaN(dt)) { const days = Math.ceil((dt - Date.now()) / 86400000); countdown = days >= 0 ? ` · <span style="color:var(--mint)">${days} 天后</span>` : ''; }
    intro = `<div style="font-size:10px;margin-bottom:8px;padding:6px 8px;background:var(--bg2);border-radius:4px">
      <b style="color:var(--white)">下次财报 ${esc(next.date)}</b>${countdown}<br>
      EPS 预期 <span class="num">${next.epsEstimate ?? '—'}</span> · Revenue 预期 <span class="num">${next.revenueEstimate != null ? fU(next.revenueEstimate) : '—'}</span>
      <span style="color:var(--text3)"> (Finnhub)</span></div>`;
  }
  const earn = (d.earnings || []).slice(0, 8);
  if (earn.length) {
    let h = '<table class="dt"><thead><tr><th>季度</th><th class="n">EPS实际</th><th class="n">EPS预期</th><th class="n">Surprise</th></tr></thead><tbody>';
    earn.forEach(e => {
      const sur = e.surprisePercent != null ? fN(e.surprisePercent, 1) + '%' : (e.surprise != null ? fN(e.surprise, 3) : '—');
      h += `<tr><td>${esc(e.period || e.date || '—')}</td><td class="n">${e.actual ?? '—'}</td><td class="n">${e.estimate ?? '—'}</td><td class="n ${clr(e.surprisePercent ?? e.surprise)}">${sur}</td></tr>`;
    });
    let revBlock = '';
    const revRows = (d.revenueEarnings || []).filter(x => x.revenueActual != null || x.revenueEstimate != null);
    if (revRows.length) {
      revBlock = '<div style="margin-top:12px;font-size:10px;font-weight:700;color:var(--white)">Revenue Beat/Miss</div><table class="dt"><thead><tr><th>季度</th><th class="n">实际</th><th class="n">预期</th><th class="n">Surprise</th></tr></thead><tbody>';
      revRows.forEach(e => {
        const sur = e.surprisePercent != null ? fN(e.surprisePercent, 1) + '%' : '—';
        revBlock += `<tr><td>${esc(e.period || '—')}</td><td class="n">${e.revenueActual != null ? fU(e.revenueActual) : '—'}</td><td class="n">${e.revenueEstimate != null ? fU(e.revenueEstimate) : '—'}</td><td class="n ${clr(e.surprisePercent)}">${sur}</td></tr>`;
      });
      revBlock += '</tbody></table>';
    } else {
      revBlock = '<div class="note" style="margin-top:8px">Revenue 历史 Beat/Miss 需 L2（FMP/Intrinio）或 Finnhub 扩展字段</div>';
    }
    $('dEarnings').innerHTML = intro + h + '</tbody></table>' + revBlock + '<div class="note">历史季度 EPS 实际 vs 预期</div>';
  } else {
    const w = (d.warnings || []).find(x => x.source === 'alpha-vantage');
    $('dEarnings').innerHTML = intro + `<div class="empty">${w ? esc(w.message) : '无财报数据'}<br><span style="color:var(--text3)">配置 ALPHA_VANTAGE_API_KEY（25次/天）</span></div>`;
  }

  // short interest
  srcBadge('bgShort', d.shortSource === 'finra' ? 'FINRA' : d.shortSource === 'yahoo' ? 'Yahoo' : d.metricsSource === 'finnhub' ? 'Finnhub' : '—');
  const si = d.shortInterest?.latest, m = d.metrics?.metric || {};
  if (si) {
    const lbl = d.shortSource === 'yahoo' ? 'Yahoo Key Statistics（回退）' : 'FINRA Equity Short Interest（双周结算）';
    $('dShort').innerHTML = `<table class="dt">
      <tr><td>结算日</td><td class="n">${esc(si.settlementDate || '—')}</td></tr>
      <tr><td>空头股数</td><td class="n">${si.currentShortPositionQuantity != null ? fN(si.currentShortPositionQuantity, 0) : '—'}</td></tr>
      <tr><td>占流通比</td><td class="n">${si.shortPercentOfFloat != null ? fN(si.shortPercentOfFloat, 2) + '%' : '—'}</td></tr>
      <tr><td>较前一期</td><td class="n ${clr(si.changePercent)}">${si.changePercent != null ? fN(si.changePercent, 2) + '%' : '—'}</td></tr>
      <tr><td>回补天数</td><td class="n">${si.daysToCover != null ? fN(si.daysToCover, 1) : '—'}</td></tr>
      </table><div class="note">${lbl}</div>`;
  } else if (Object.keys(m).length) {
    $('dShort').innerHTML = `<table class="dt">
      <tr><td>做空比例 (Float)</td><td class="n">${m.shortPercentOfFloat != null ? fN(m.shortPercentOfFloat * 100, 2) + '%' : '—'}</td></tr>
      <tr><td>52W 高/低</td><td class="n">${m['52WeekHigh'] != null ? '$' + fP(m['52WeekHigh']) : '—'} / ${m['52WeekLow'] != null ? '$' + fP(m['52WeekLow']) : '—'}</td></tr>
      <tr><td>市值</td><td class="n">${m.marketCapitalization != null ? fU(m.marketCapitalization * 1e6) : '—'}</td></tr>
      </table><div class="note">FINRA 无数据，回退 Finnhub metric</div>`;
  } else $('dShort').innerHTML = '<div class="empty">无做空公开数据</div>';

  // insider
  srcBadge('bgInsider', d.insiderSource === 'sec-edgar' ? 'SEC Form 4' : d.insiderSource === 'finnhub' ? 'Finnhub' : '—');
  const ins = (d.insider || []).slice(0, 10);
  if (ins.length) {
    let h = '<table class="dt"><thead><tr><th>日期</th><th>内部人</th><th>码</th><th class="n">股数</th><th class="n">价</th></tr></thead><tbody>';
    ins.forEach(t => {
      const dt = (t.transactionDate || t.filingDate || '').toString().slice(0, 10);
      h += `<tr><td>${esc(dt)}</td><td>${esc((t.name || '—').slice(0, 18))}</td><td>${esc(t.code || '—')}</td><td class="n ${clr(t.change)}">${t.change ?? '—'}</td><td class="n">${t.transactionPrice != null ? '$' + fP(t.transactionPrice) : '—'}</td></tr>`;
    });
    const link = d.insiderSource === 'sec-edgar' ? `<div class="note">SEC EDGAR Form 4 · <a href="https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&CIK=${encodeURIComponent(d.secMeta?.cik || '')}&type=4&owner=include&count=40" target="_blank" rel="noopener">EDGAR ↗</a></div>` : '';
    $('dInsider').innerHTML = h + '</tbody></table>' + link;
  } else if ((d.form4Filings || []).length) {
    let h = '<table class="dt"><thead><tr><th>申报日</th><th>链接</th></tr></thead><tbody>';
    d.form4Filings.slice(0, 8).forEach(f => { h += `<tr><td>${esc(f.filingDate || '—')}</td><td><a href="${esc(f.viewerUrl || '#')}" target="_blank" rel="noopener">Form 4 ↗</a></td></tr>`; });
    $('dInsider').innerHTML = h + '</tbody></table><div class="note">SEC 申报索引（明细解析超时）</div>';
  } else $('dInsider').innerHTML = '<div class="empty">近期无 Form 4 披露</div>';

  // 13F holdings + filings
  const hold = (d.holdings13f || []).slice(0, 10);
  let h13 = '';
  if (hold.length) {
    h13 += '<div style="font-size:10px;font-weight:700;color:var(--white);margin-bottom:6px">机构持仓 Top（infotable 解析）</div>';
    h13 += '<table class="dt"><thead><tr><th>机构</th><th>申报日</th><th class="n">股数</th><th class="n">市值</th></tr></thead><tbody>';
    hold.forEach(x => {
      h13 += `<tr><td>${esc((x.filerName || '—').slice(0, 28))}</td><td>${esc(x.filingDate || '—')}</td>
        <td class="n">${x.shares != null ? fN(x.shares, 0) : '—'}</td><td class="n">${x.valueUsd != null ? fU(x.valueUsd) : '—'}</td></tr>`;
    });
    h13 += `</tbody></table><div class="note">${esc(d.holdings13fNote || '13F 滞后约 45 天')}</div>`;
  }
  const f13 = (d.filings13f || []).slice(0, 8);
  if (f13.length) {
    h13 += '<div style="font-size:10px;font-weight:700;color:var(--white);margin:10px 0 6px">近期 13F 申报检索</div>';
    h13 += '<table class="dt"><thead><tr><th>申报日</th><th>机构</th><th>链接</th></tr></thead><tbody>';
    f13.forEach(f => { const link = f.viewerUrl || f.searchUrl || 'https://www.sec.gov/edgar/search/'; h13 += `<tr><td>${esc(f.filingDate || '—')}</td><td>${esc((f.filerName || '—').slice(0, 32))}</td><td><a href="${esc(link)}" target="_blank" rel="noopener">SEC ↗</a></td></tr>`; });
    h13 += '</tbody></table>';
  }
  $('d13f').innerHTML = h13 || '<div class="empty">近 200 天无含该代码的 13F 命中</div>';

  renderSrcStatus(d, fromCache);
}

function renderSrcStatus(d, fromCache) {
  const sources = new Set(d.sources || []);
  const tag = (label, on, missText) => `<span class="stag ${on ? 'ok' : 'miss'}"><span class="dot"></span>${esc(label)}${on ? '' : missText ? ' · ' + missText : ''}</span>`;
  const hasFh = sources.has('finnhub') || d.recommendationSource === 'finnhub' || d.metricsSource === 'finnhub';
  const hasAv = d.overviewSource === 'alpha-vantage' || d.earningsSource === 'alpha-vantage';
  const has13fHold = (d.holdings13f || []).length > 0;
  $('srcStatus').innerHTML = [
    fromCache ? '<span class="stag ok"><span class="dot"></span>缓存 10min</span>' : '',
    tag('SEC EDGAR', sources.has('sec-edgar') || sources.has('sec-edgar-13f'), '无命中'),
    tag('13F 持仓', has13fHold, '无 infotable'),
    tag('FINRA 做空', d.shortSource === 'finra', d.shortSource === 'yahoo' ? '回退Yahoo' : '无'),
    tag('Alpha Vantage', hasAv, '需Key/配额'),
    tag('Finnhub 共识', hasFh, '需Key'),
    `<span class="stag" style="margin-left:auto;border:none">期权 GEX=Polygon Key · 暗池=L2</span>`,
  ].join('');
}

// ───────────────────────── status & router ─────────────────────────
function setStatus(txt, stale) {
  $('stTxt').textContent = new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }) + ' · ' + txt;
  $('stDot').classList.toggle('stale', !!stale);
}

// US market session in America/New_York (handles DST via Intl; weekday-based, no holiday calendar).
function marketSession() {
  const f = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false });
  const p = {}; f.formatToParts(new Date()).forEach(x => p[x.type] = x.value);
  const wd = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 }[p.weekday];
  let hh = +p.hour; if (hh === 24) hh = 0;
  const sec = hh * 3600 + (+p.minute) * 60 + (+p.second);
  const PRE = 4 * 3600, OPEN = 9 * 3600 + 1800, CLOSE = 16 * 3600, POST = 20 * 3600;
  const cd = s => { const d = Math.max(0, s - sec); return `${Math.floor(d / 3600)}:${String(Math.floor(d % 3600 / 60)).padStart(2, '0')}:${String(d % 60).padStart(2, '0')}`; };
  if (wd === 0 || wd === 6) return { state: 'closed', label: '休市', note: '周末', cls: 'closed' };
  if (sec < PRE) return { state: 'closed', label: '休市', note: '距盘前 ' + cd(PRE), cls: 'closed' };
  if (sec < OPEN) return { state: 'pre', label: '盘前', note: '距开盘 ' + cd(OPEN), cls: 'pre' };
  if (sec < CLOSE) return { state: 'open', label: '盘中', note: '距收盘 ' + cd(CLOSE), cls: 'open' };
  if (sec < POST) return { state: 'post', label: '盘后', note: '距收盘后 ' + cd(POST), cls: 'post' };
  return { state: 'closed', label: '收盘', note: '已收盘', cls: 'closed' };
}
let _rhMktState = null;
function renderSession() {
  const el = $('mktSession'); if (!el) return;
  const s = marketSession();
  // 开盘/收盘一翻，折溢价表的横幅和调淡要跟着变（这表一分钟才重画一次，等不到）
  if (_rhMktState && _rhMktState !== s.state && rhState.tok) { _rhMktState = s.state; try { renderRhTable(); } catch (e) {} }
  el.className = 'mkt ' + s.cls;
  el.querySelector('.mt').textContent = s.label;
  el.querySelector('.mc').textContent = s.note;
}
function normSym(s) { return (s || '').toUpperCase().replace(/[^A-Z0-9.^-]/g, ''); }
function stocksBasePath() {
  const p = location.pathname || '/';
  const prefix = p === '/en' || p.startsWith('/en/') ? '/en' : p === '/zh' || p.startsWith('/zh/') ? '/zh' : '';
  return prefix + '/stocks';
}
function setStocksRoute(view, sym) {
  const base = stocksBasePath();
  const path = view === 'rh' ? `${base}/robinhood`
    : view === 'kol' ? `${base}/kol`
      : view === 'f9' && sym ? `${base}/${encodeURIComponent(sym)}`
        : base;
  // ?lang=en 要带着走：stocks.js 在 </body> 前同步执行，openRh() 里的这次 replaceState 发生在
  // DOMContentLoaded 之前，两个语言脚本随后读 location.search 就找不到 lang 了，整页回到中文。
  const lang = new URLSearchParams(location.search).get('lang');
  history.replaceState(null, '', path + (lang === 'en' || lang === 'zh' ? `?lang=${lang}` : ''));
}

// ───────────────────────── 上币阶梯 ─────────────────────────
// 一个币从 Robinhood 链上一路爬到 Robinhood 现货，中间踩过哪些台阶（/api/ladder）。
// 数据全部来自各家公开接口，与 Blockscout 无关，所以 Blockscout 挂着时这块照常出。
const ldrState = { d: null, tab: 'all', quick: 'liq', loadedAt: 0 };   // 默认只看池深 ≥$100k：全样本里一半是零流动性刷量池
// 这条链上的四类东西，各自一句话。
const LDR_TABS = {
  all: { hint: '按 24h 链上成交额排' },
  stock: { hint: 'Robinhood 自己发的股票代币，名字带「• Robinhood Token」' },
  paired: { hint: '交易对的计价币是股票代币，比如 RIM/TSLA、CRIME/DJT —— 这条链独有的玩法' },
  meme: { hint: '本链原生 Meme，不含桥过来的同名币' },
  eco: { hint: '其余本链原生代币，PONS 这类协议与基础设施代币' },
};
const LDR_QUICK_HINT = { all: '', verifiable: '仅可核实', liq: '高流动性', recent: '新近活跃' };
const RH_EMPTY_COPY = {
  unavailable: '上游暂不可用，稍后自动重试',
  noData: '暂无可用数据',
  filtered: '当前筛选条件下暂无数据',
  partial: '数据尚未补齐，正在后台重试',
};
const emptyState = (kind, detail = '') => `<div class="empty">${RH_EMPTY_COPY[kind] || RH_EMPTY_COPY.noData}${detail ? `：${esc(detail)}` : ''}</div>`;
const ratioPct = (a, b) => (b > 0 ? (a / b * 100) : 0);
function setQBadge(id, text, lvl) {
  const e = $(id); if (!e) return;
  e.textContent = text;
  e.classList.remove('ok', 'warn', 'bad', 'live');
  if (lvl === 'ok') e.classList.add('ok');
  else if (lvl === 'bad') e.classList.add('bad');
  else e.classList.add('warn');
}
const qChip = (txt, lvl = 'ok') => `<span class="stag ${lvl === 'warn' ? 'miss' : lvl}"><span class="dot"></span>${esc(txt)}</span>`;
function renderRhQualityPanel() {
  const box = $('rhQuality'); if (!box) return;
  const chips = [];
  const tokQ = rhState.tok?.quality;
  if (tokQ?.coverage?.stocks) {
    const s = tokQ.coverage.stocks;
    const pct = ratioPct(s.active || 0, s.total || 0);
    chips.push(qChip(`美股覆盖 ${s.active}/${s.total}`, pct >= 85 ? 'ok' : 'warn'));
  }
  if (tokQ?.coverage?.memes) {
    const m = tokQ.coverage.memes;
    const pct = ratioPct(m.active || 0, m.total || 0);
    chips.push(qChip(`Meme 覆盖 ${m.active}/${m.total}`, pct >= 75 ? 'ok' : 'warn'));
  }
  if (Array.isArray(tokQ?.partialReasons) && tokQ.partialReasons.length) chips.push(qChip(`代币源告警 ${tokQ.partialReasons.length}`, 'warn'));
  if (rhState.tok?.quality?.stale?.isStale) chips.push(qChip('当前显示快照', 'bad'));
  const lq = ldrState.d?.quality;
  if (lq?.coverage?.active != null) {
    const lv = lq.coverage;
    const pct = ratioPct(lv.active || 0, lv.universe || 0);
    chips.push(qChip(`台阶样本 ${lv.active}/${lv.universe}`, pct >= 55 ? 'ok' : 'warn'));
    if (Array.isArray(lq.partialReasons) && lq.partialReasons.length) chips.push(qChip(`台阶告警 ${lq.partialReasons.length}`, 'warn'));
  }
  box.innerHTML = chips.join('');
}
async function loadLadder() {
  const el = $('ladderPath'); if (!el) return;
  try {
    const d = await fetch('/api/ladder', { signal: AbortSignal.timeout(30000) }).then(r => r.json());
    if (!d?.ok) throw new Error(d?.error || '上游无返回');
    ldrState.d = d; ldrState.loadedAt = Date.now();
    renderLadder();
    renderRhBrief();
  } catch (e) {
    el.innerHTML = `<div class="empty">上币阶梯暂不可用${e.message ? '：' + esc(e.message) : ''}</div>`;
  }
}
function ldrSetTab(t) {
  ldrState.tab = t;
  $('ladderFbar')?.querySelectorAll('.fb').forEach(x => x.classList.toggle('on', x.dataset.l === t));
  renderLadderNext();
}
function ldrSetQuick(q) {
  ldrState.quick = q;
  $('ladderFbar')?.querySelectorAll('.fb').forEach(x => {
    if (x.dataset.q) x.classList.toggle('on', x.dataset.q === q);
  });
  renderLadderNext();
}
function renderLadder() {
  const d = ldrState.d, el = $('ladderPath'); if (!d || !el) return;
  const en = isEN(); const T = (zh, eng) => (en ? eng : zh);
  rhTs('upd-ladder', d.ts);
  const down = new Set(d.down || []);
  const lq = d.quality || {}, lcover = lq.coverage || {};
  setQBadge('qLadder', T(`样本 ${lcover.active ?? 0}/${lcover.universe ?? 0}`, `${lcover.active ?? 0} of ${lcover.universe ?? 0} sampled`),
    ((lq.partialReasons || []).length || down.size) ? 'warn' : 'ok');
  const by = new Map((d.rungs || []).map(r => [r.key, r]));
  const n = k => (down.has(k) ? '—' : (by.get(k)?.count ?? '—'));
  const lbl = k => esc(by.get(k)?.label || k);
  // 漏斗压成两行：交易所一路、Robinhood App 一路。原来那张七格大图占半屏只为放七个数字。
  const step = k => `<span class="lx"><b>${n(k)}</b><i>${lbl(k)}</i></span>`;
  el.className = 'ldr-line';
  el.innerHTML = `
    <div class="lrow"><span class="lt">${T('基线', 'Base')}</span><span class="lx base"><b>${n('onchain')}</b><i>${T('链上有量的币', 'tokens with volume')}</i></span></div>
    <div class="lrow"><span class="lt">${T('交易所', 'Exchanges')}</span>${['aster', 'hl'].map(step).join('<span class="lo">·</span>')}<span class="la">→</span>${step('bnAlpha')}<span class="la">→</span>${step('bnPerp')}<span class="la">→</span>${step('bnSpot')}<span class="la">→</span>${step('kr')}</div>
    <div class="lrow"><span class="lt">${T('Robinhood App', 'Robinhood app')}</span>${step('rhQuoted')}<span class="la">→</span>${step('rhSpot')}</div>`;
  // 口径说明（原来那段里有「同名未核实 / 无法判定」两个计数，现在每个币都真去比过价，删掉）
  const nt = $('ladderNote');
  if (nt) nt.innerHTML = T(
    '只统计 Robinhood 链上的币，别的链不算。每一级都按「链上价 vs 该场所报价」核对过身份，偏离 8% 以内算同一个币 —— 只对上符号不算数。'
    + '币安三档按官方公布的充提合约地址核；Aster、Hyperliquid 是合成永续、链上没有对应合约，改用报价比对；韩所的韩元价按 BTC 两边价折出汇率换成美元再比；Robinhood App 不公布合约地址，用报价比对。'
    + '比不过的就是别人家的同名币，不计入台阶，只出现在「别买错」那一行。两条路是并列的：上没上交易所，跟 Robinhood 自家 App 收不收没有先后关系。',
    'Only tokens issued on Robinhood Chain count. Every rung is verified by comparing the on-chain price against that venue’s quote, within 8% — a matching symbol alone is not enough. '
    + 'The three Binance rungs match the official deposit contract address; Aster and Hyperliquid are synthetic perps with no on-chain contract, so quotes are compared instead; Korean won prices are converted through the BTC cross rate; the Robinhood app publishes no contract addresses, so quotes are compared. '
    + 'Anything that fails is a different token with the same ticker and appears only in the "don’t buy the wrong one" row. The two tracks are parallel: an exchange listing is not a prerequisite for the Robinhood app.');
  renderLadderProgress();
}
// 上币候选 v2：两道门，两套标准（门槛与权重由后端 gates 下发，那是对已上币做的实证）。
// 一套权重排所有币是错的 —— 上第一个交易所看的是社区（持币地址提升 9.5 倍），
// 从币安 Alpha 进 CEX 看的是体量（市值提升 2.33 倍，持币只剩 1.15 倍）。
const ctState = { d: null, loadedAt: 0, err: null };
async function loadCt() {
  try {
    const d = await fetch('/api/rh-ct', { signal: AbortSignal.timeout(45000) }).then(r => r.json());
    ctState.d = d && d.ok ? d : null; ctState.err = d && d.ok ? null : (d?.error || '无返回');
  } catch (e) { ctState.err = e.message; }
  ctState.loadedAt = Date.now();
  try { renderLadderProgress(); } catch (e) {}
  try { renderRhBoards(); } catch (e) {}
}
const ctBySym = () => new Map(((ctState.d?.tokens) || []).map(x => [String(x.symbol || '').toUpperCase(), x]));
function ldrScore(c, gates, ct) {
  const g = (gates || {})[c.gate] || (gates || {}).first;
  if (!g) return { score: null, checks: [], gate: null };
  const vals = { liq: c.raw?.liq ?? null, holders: rhState.holders ? rhState.holders[(c.address || '').toLowerCase()] ?? null : null,
    mcap: c.raw?.mcap ?? null, ageD: c.raw?.ageD ?? null, ct: ct ? ct.heat : null, vol24h: c.raw?.vol24h ?? null };
  let got = 0, known = 0; const checks = [];
  for (const [k, cfg] of Object.entries(g.bars || {})) {
    const v = vals[k];
    if (v == null) { checks.push({ k, ...cfg, ok: null, v: null }); continue; }
    known += cfg.w; const ok = v >= cfg.bar; if (ok) got += cfg.w;
    checks.push({ k, ...cfg, ok, v });
  }
  return { score: known ? Math.round((got / known) * 100) : null, checks, gate: g };
}
const RULE_KIND = { published: ['已公布硬性门槛', 'published thresholds', 'y'],
  'published-vague': ['只公布了原则', 'stated in principle only', 'm'],
  discretionary: ['明示自由裁量、不接受申请', 'explicitly discretionary, no applications', 'm'],
  none: ['无公开框架', 'no public framework', 'n'] };
// 上游报错原文（xAI 会把整段 JSON 塞进 message）不直接上屏：额度类给一句人话，其余截到冒号前
function ctErrShort(e, T) { const s = String(e || ''); if (/403|credits|spending limit|permission-denied/i.test(s)) return T('Grok 额度已用完，充值后自动恢复', 'Grok credits exhausted; back once topped up'); return s.replace(/:\s*\{[\s\S]*$/, '').slice(0, 80); }
function renderLadderProgress() {
  const d = ldrState.d, el = $('ladderProgress'); if (!d || !el) return;
  const en = isEN(); const T = (zh, eng) => (en ? eng : zh);
  const gates = d.gates || {}, aref = d.alphaRef || {};
  const cts = ctBySym();
  const fmtVal = (k, v) => (v == null ? '—' : k === 'holders' ? Math.round(v).toLocaleString() : k === 'ageD' ? v.toFixed(0) + (en ? 'd' : ' 天') : k === 'ct' ? v + '/5' : fU(v));
  const all = (d.candidates || []).map(c => ({ c, s: ldrScore(c, gates, cts.get((c.symbol || '').toUpperCase())) })).filter(x => x.s.score != null);
  const pick = gk => all.filter(x => x.c.gate === gk).sort((a, b) => b.s.score - a.s.score || (b.c.raw?.mcap || 0) - (a.c.raw?.mcap || 0));
  const chip = ch => `<span class="ck ${ch.ok ? 'y' : ch.ok === false ? 'n' : 'u'}" title="${esc(T(`门槛 ${fmtVal(ch.k, ch.bar)}，它是 ${fmtVal(ch.k, ch.v)}｜权重 ${ch.w}${ch.lift ? `｜实测提升 ${ch.lift} 倍` : ''}${ch.note ? '｜' + ch.note : ''}`, `bar ${fmtVal(ch.k, ch.bar)}, it has ${fmtVal(ch.k, ch.v)} | weight ${ch.w}${ch.lift ? ` | ${ch.lift}x measured lift` : ''}`))}">${esc(ch.label)}</span>`;
  const candRow = x => {
    const ct = cts.get((x.c.symbol || '').toUpperCase());
    const ap = x.c.alphaPct || {};
    return `<div class="cand"><div class="ch">
      <span class="sym">${esc(x.c.symbol)}</span>
      <span class="sc ${x.s.score >= 70 ? 'hi' : x.s.score >= 40 ? 'mid' : ''}">${x.s.score}</span>
      <span class="nx">${T('下一级 ' + x.c.next, 'next: ' + x.c.next)}</span>
      ${x.c.already?.length ? `<span class="nx">${T('已在 ' + x.c.already.join('+'), 'already on ' + x.c.already.join('+'))}</span>` : ''}
      ${ct && ct.heat > 0 ? `<span class="ct">CT ${ct.heat}/5</span>` : ''}
      ${(function(){const r=x.c.asterRule; if(!r||x.c.gate!=='first') return '';
        const ok=r.mcapOk===true, pre=r.prereqOk;
        return `<span class="ck ${ok?'y':'n'}" title="${esc(T('Aster 在 AOS-2 里写明：流通市值 ≥ $1000 万，且须已在币安 Alpha 或 Tier 2 上市','Aster AOS-2 requires a circulating market cap of at least $10M and a prior Binance Alpha or Tier-2 listing'))}">${T('Aster 门槛 '+(ok?'过':'不过')+(pre?'·已在 Alpha':'·缺 Alpha 前置'), 'Aster rule '+(ok?'met':'not met'))}</span>`;})()}
      ${ap.mcap != null ? `<span class="ap" title="${esc(T('在币安 Alpha 那 ' + (aref.n || 676) + ' 个在架币里，它的市值比 ' + ap.mcap + '% 的币高', 'its market cap beats ' + ap.mcap + '% of the ' + (aref.n || 676) + ' tokens Binance Alpha already lists'))}">${T('Alpha 分位 ' + ap.mcap + '%', 'Alpha pct ' + ap.mcap + '%')}</span>` : ''}
    </div><div class="cb">${x.s.checks.map(chip).join('')}</div></div>`;
  };
  const secs = [['first', gates.first], ['cex', gates.cex]].filter(([, g]) => g);
  const ruled = (d.ruledOut || []).slice(0, 6);
  const feed = d.advancedFeed || [];
  const coll = ((d.progress || {}).collisionRisk || []).slice(0, 8);
  const hot = ((ctState.d?.tokens) || []).filter(t => t.heat > 0).slice(0, 6);
  const trend = (ctState.d?.trending) || [];
  const conv = aref.ageConversion || {};
  const cv = b => (b && b.n ? `${b.cex}/${b.n}（${(b.cex / b.n * 100).toFixed(0)}%）` : '—');
  el.className = 'ldr-prog';
  el.innerHTML = `
  <div class="ldr-two">
    <div>
      ${secs.map(([k, g]) => {
        const rows = pick(k).slice(0, k === 'cex' ? 4 : 6);
        return `<div class="ldr-prog-card" style="margin-bottom:8px">
        <div class="ttl">${T('离「' + g.label + '」最近的', 'Closest to ' + g.label)}
          <span class="hint">${T(`基线 ${g.base}%｜${g.note}｜悬停每个标签看门槛、权重与实测提升`, `base rate ${g.base}% | ${g.note}`)}</span></div>
        ${rows.length ? rows.map(candRow).join('') : `<div class="row" style="color:var(--text3)">${T('暂无', 'none')}</div>`}
      </div>`; }).join('')}
    </div>
    <div>
      <div class="ldr-prog-card" style="margin-bottom:8px">
        <div class="ttl">${T('CT 讨论热度', 'Crypto-Twitter heat')} <span class="hint">${ctState.d ? T('Grok 搜 X 近 24h 实测', 'measured by Grok over X') : T('加载中', 'loading')}</span></div>
        ${hot.length ? hot.map(t => `<div class="row"><span class="sym">${esc(t.symbol)}</span><span class="ct">${t.heat}/5</span>`
          + `<span class="v">${t.mentions}${T(' 帖', ' posts')}${t.accounts?.length ? ' · @' + esc(t.accounts[0]) : ''}</span>`
          + `${t.urls?.[0] ? ` <a href="${esc(t.urls[0])}" target="_blank" rel="noopener" style="color:var(--mint);text-decoration:none">↗</a>` : ''}</div>`).join('')
          : `<div class="row" style="color:var(--text3)">${ctState.err ? T('暂不可用：', 'unavailable: ') + esc(ctErrShort(ctState.err, T)) : T('近 24h 没搜到本链代币的讨论', 'no posts found in 24h')}</div>`}
        ${trend.length ? `<div class="row" style="margin-top:5px;color:var(--text3);font-size:10.5px">${T('Grok 还看到：', 'Grok also saw: ')}${trend.map(x => esc(x.symbol)).join(' · ')}</div>` : ''}
      </div>
      <div class="ldr-prog-card">
        <div class="ttl">${T('现实的目标是哪一级', 'Which rung is realistic')}</div>
        ${(function(){ const h = d.listingHistory; if (!h) return '';
          const row = (lb, x) => `<div class="row" style="white-space:normal"><span class="sym">${esc(lb)}</span><span class="ct">${x.n}</span><span class="v">${esc(x.detail)}</span></div>`;
          return T(`<div class="row" style="color:var(--text2);line-height:1.7;white-space:normal">发射台出身的币，历史上一共上过几个（从币安 2253 条公告与各所接口重建，这个统计没人发表过）：</div>`
            + row('币安现货', h.bnSpot) + row('币安永续', h.bnPerp) + row('Upbit', h.kr) + row('Coinbase', h.coinbase)
            + `<div class="row" style="color:var(--text3);line-height:1.7;white-space:normal;margin-top:4px">${esc(h.insight)}<br>${esc(h.pons)}</div>`,
            `<div class="row" style="color:var(--text2);line-height:1.7;white-space:normal">How many launchpad-born tokens each venue has ever listed, rebuilt from Binance’s 2,253 announcements and each venue’s API — nobody has published this count:</div>`
            + row('Binance spot', h.bnSpot) + row('Binance perps', h.bnPerp) + row('Upbit', h.kr) + row('Coinbase', h.coinbase));
        })()}
      </div>
    </div>
  </div><!-- /ldr-two：2026-09-17 之前少一个闭合，下面两块整行卡被塞进两列里并排 -->
  <div class="ldr-prog-grid" style="margin-top:8px">
    <div class="ldr-prog-card" style="grid-column:1/-1">
      <div class="ttl">${T('各场所自己公布的规则', 'What each venue actually publishes')} <span class="hint">${T('有公布的就直接用，没公布的才靠统计反推', 'where a venue publishes thresholds we use them; only the rest is inferred')}</span></div>
      ${Object.values(d.venueRules || {}).map(v => { const k = RULE_KIND[v.kind] || RULE_KIND.none;
        return `<div class="vr"><div class="vh"><b>${esc(v.venue)}</b><span class="ck ${k[2]}">${T(k[0], k[1])}</span><i>${esc(v.src)}</i></div>`
          + `<ul>${(v.must || []).map(m => `<li>${esc(m.text)}</li>`).join('')}</ul>`
          + `<div class="vn">${esc(v.note || '')}</div></div>`; }).join('')}
    </div>
  </div>
  <div class="ldr-prog-grid" style="margin-top:8px">
    <div class="ldr-prog-card" style="grid-column:1/-1">
      <div class="ttl" style="color:var(--yellow)">${T('别被成交额骗了', 'Don\u2019t be fooled by volume')}
        <span class="hint">${T('这些币成交额排在最前面，但硬性条件不过', 'these top the volume ranking but fail a hard gate')}</span></div>
      ${ruled.length ? ruled.map(r => `<div class="row"><span class="sym">${esc(r.symbol)}</span><span class="v">24h ${fU(r.vol24h)} · ${T('池深', 'depth')} ${fU(r.liq)}</span> <span style="color:var(--text3)">${esc(r.why)}</span></div>`).join('')
        : `<div class="row" style="color:var(--text3)">${T('暂无', 'none')}</div>`}
    </div>
  </div>
  <div class="ldr-prog-grid" style="margin-top:8px">
    <div class="ldr-prog-card">
      <div class="ttl">${T(`近 ${d.recentDays || 30} 天新上场所`, `New listings in ${d.recentDays || 30} days`)} <span class="hint">${T('按各交易所公布的上架时间', 'venue listing dates')}</span></div>
      ${feed.length ? `<div class="feed">${feed.map(x => `<span class="fi"><b>${esc(x.symbol)}</b> ${esc(x.stageLabel)} <i>${new Date(x.at).toISOString().slice(5, 10)}</i></span>`).join('')}</div>`
        : `<div class="row" style="color:var(--text3)">${T('这段时间没有币上新场所', 'nothing reached a new venue')}</div>`}
    </div>
    <div class="ldr-prog-card">
      <div class="ttl">${T('别买错：这些符号在别处还有同名币', 'Same ticker exists elsewhere')}</div>
      ${coll.length ? `<div class="feed">${coll.map(x => `<span class="fi"><b>${esc(x.symbol)}</b> ${T('同名 ' + x.sameNameHits, x.sameNameHits + ' matches')}</span>`).join('')}</div>`
        : `<div class="row" style="color:var(--text3)">${T('暂无显著冲突', 'no significant collisions')}</div>`}
    </div>
  </div>
  <div class="empty" style="text-align:left;padding:7px 2px;line-height:1.75">${T(
    `口径：上币可能性是对已上币做的实证反推，并且<b style="color:var(--white)">两道门用两套标准</b>。`
    + `第一道门（上第一个交易所）拿本链毕业生做样本 —— 名义上「已上」的 13 个里剔掉 4 个不是从这条链毕业的（LSK / POWR 是桥过来的现成币，UP 和 LIT 的上架日早于本链上线），`
    + `干净样本 9 个、基线 5.7%：持币地址提升 9.5 倍、市值 7.0 倍、池深 5.1 倍、24h 成交只有 1.7 倍。`
    + `第二道门（从币安 Alpha 进币安 CEX）拿币安自己公布的 ${aref.n || 676} 个 Alpha 在架币做样本、基线 17.6%：市值提升 2.33 倍（已进 CEX 的市值中位 $33.9M，没进的 $2.87M），持币地址只剩 1.15 倍 —— 到这一级看的是体量不是社区。`
    + `<br>两个已知偏差已经处理：一是<b style="color:var(--white)">反向因果</b> —— 上架超过 14 天的毕业生池深中位 $2.77M、14 天以内的只有 $560K，说明池深有很大一部分是上市之后长出来的，所以它的权重被调低；持币地址没有这个现象（16.2K vs 16.9K），是唯一干净的领先指标。`
    + `二是<b style="color:var(--white)">指标冗余</b> —— 池深与市值的对数相关 0.85（基本是一回事），池深与持币只有 0.28，所以前两者不叠加给权重。`
    + `「Alpha 分位」是拿币安自己量的数做的参照：币安对同一个币的口径和链上口径不一样（CASHCAT 币安记 $12.45M 流动性、11.17 万持币，链上量到 $4.5M、1.62 万），决定权在币安那套数。`
    + `三条硬性排除：换手（成交÷池深）超过 20 倍、池深低于 $5 万、开池不足 3 天。`,
    `Method: the readiness score is reverse-engineered from tokens that actually listed, and <b style="color:var(--white)">the two gates use different criteria</b>. `
    + `Gate one (reaching any exchange) uses this chain's graduates — 4 of the 13 nominal "listed" tokens were removed because they never graduated from here (LSK and POWR are bridged pre-existing coins; UP and LIT were listed before this chain launched), leaving a clean sample of 9 at a 5.7% base rate: holders lift 9.5×, market cap 7.0×, depth 5.1×, 24h volume only 1.7×. `
    + `Gate two (Binance Alpha to Binance CEX) uses Binance's own roster of ${aref.n || 676} Alpha tokens at a 17.6% base rate: market cap lifts 2.33× (median $33.9M for those that converted versus $2.87M for those that did not) while holders drop to 1.15× — at this gate size matters, not community. `
    + `<br>Two known biases are handled. <b style="color:var(--white)">Reverse causation</b>: graduates listed over 14 days ago have a median depth of $2.77M against $560K for newer ones, so much of that depth grew after listing and its weight is reduced; holders show no such effect (16.2K vs 16.9K) and are the one clean leading indicator. `
    + `<b style="color:var(--white)">Redundancy</b>: depth and market cap correlate 0.85 in logs while depth and holders correlate only 0.28, so the first two do not stack. `
    + `"Alpha pct" compares against Binance's own measurements, which differ from on-chain ones (Binance records $12.45M liquidity and 111.7k holders for CASHCAT where the chain shows $4.5M and 16.2k) — and Binance's numbers are the ones that decide. `
    + `Three hard gates: turnover over 20×, depth under $50k, pool younger than 3 days.`)}</div>`;
}

// 台阶的显示名（不简写）与四类代币的标签。
const LDR_STAGE = { onchain: 'Robinhood 链上', aster: 'Aster', hl: 'Hyperliquid', bnAlpha: '币安 Alpha', bnPerp: '币安永续', bnSpot: '币安现货', kr: '韩所', rhQuoted: 'Robinhood 有行情页', rhSpot: 'Robinhood 可交易' };
// mirror = 仿股票：符号和价格都贴着一只真美股，但不是 Robinhood 发的股票代币
const LDR_KIND = { stock: ['链上美股', 'k-tok'], paired: ['与股票配对', 'k-pair'], meme: ['纯 Meme', 'k-meme'], eco: ['生态币', 'k-eco'], mirror: ['仿股票', 'k-mirror'] };
const ldrKindTag = k => { const t = LDR_KIND[k] || ['—', '']; return `<span class="ldr-kind ${t[1]}">${t[0]}</span>`; };
const ldrStageLabel = x => esc(x.stageLabel || '仅链上');

function renderLadderNext() {
  const d = ldrState.d, el = $('ladderNext'); if (!d || !el) return;
  const tab = ldrState.tab;
  const quick = ldrState.quick;
  const base = (d.tokens || []).filter(t => tab === 'all' || t.kind === tab);
  const verified = t => t.reached?.aster || t.reached?.hl || t.reached?.bnAlpha || t.reached?.bnPerp || t.reached?.bnSpot || t.reached?.kr || t.reached?.rhQuoted || t.reached?.rhSpot;
  const isRecent = t => t.poolSeenAt && (Date.now() - Date.parse(t.poolSeenAt)) <= 72 * 3600 * 1000;
  let rows = base;
  if (quick === 'verifiable') rows = rows.filter(verified);
  else if (quick === 'liq') rows = rows.filter(t => (t.liq || 0) >= 100000);
  else if (quick === 'recent') rows = rows.filter(isRecent);
  const liqKnown = rows.reduce((n, t) => n + ((t.liq || 0) > 0 ? 1 : 0), 0);
  const showLiq = liqKnown >= Math.max(8, Math.floor(rows.length * 0.2));
  const liqCell = t => (t.liq ? fU(t.liq) : '<span style="color:var(--text3)">暂无池深</span>');
  const cnt = $('ladderCount');
  if (cnt) cnt.textContent = `${rows.length} 个 · ${LDR_TABS[tab]?.hint || ''}${LDR_QUICK_HINT[quick] ? ` · ${LDR_QUICK_HINT[quick]}` : ''}`;
  if (!rows.length) { el.innerHTML = emptyState('filtered'); return; }
  // 已达成的台阶用实心点，只对得上符号的用空心 —— 同名不同链的币太多，不能当成同一个币。
  // 六个场所各一列，跟上面漏斗的台阶一一对应（原来漏了币安永续 / 币安现货，漏斗数着 3 个币
  // 在币安永续，表里却看不出是哪 3 个）。原来最后那列「同名但不是同一个币」是废话 —— 核实完
  // 还把无关的同名标的列出来，对读者没有任何用；换成合约链接。
  const steps = [['aster', 'Aster'], ['hl', 'Hyperliquid'], ['bnAlpha', '币安 Alpha'], ['bnPerp', '币安永续'], ['bnSpot', '币安现货'], ['kr', '韩所'], ['rhQuoted', 'RH 有行情页'], ['rhSpot', 'RH 可交易']];
  // 每一级只有两种结果：核过（●）和没上（·）。以前那个黄色问号是「我没去查」，已经取消。
  const mark = (t, k) => (t.reached[k] ? '<span style="color:var(--mint)">●</span>' : '<span style="color:var(--text3)">·</span>');
  const tail = `${rows.length > 60 ? `<div class="empty" style="text-align:left;padding:6px 2px">只列了成交额前 60 个，共 ${rows.length} 个</div>` : ''}${!showLiq ? '<div class="empty" style="text-align:left;padding:6px 2px">链上流动性覆盖不足，本轮隐藏该列（成交额与上币核实不受影响）</div>' : '<div class="empty" style="text-align:left;padding:6px 2px">个别币缺少池深数据时显示为“暂无池深”</div>'}${quick === 'recent' ? '<div class="empty" style="text-align:left;padding:6px 2px">新近活跃口径：72 小时内出现新池或新活跃迹象</div>' : ''}`;
  el.innerHTML = `<table class="dt"><thead><tr><th>代币</th><th>类型</th><th>名称 / 配对</th><th class="n">24h 成交</th>${showLiq ? '<th class="n">链上流动性</th>' : ''}${steps.map(([, l]) => `<th class="n">${l}</th>`).join('')}<th>合约</th></tr></thead><tbody>${rows.slice(0, 60).map(t => `
    <tr>
      <td class="rh-sym">${esc(t.symbol)}</td>
      <td>${ldrKindTag(t.kind)}</td>
      <td style="color:var(--text2);max-width:220px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${t.kind === 'paired' && t.pairedWith ? '计价币 ' + esc(t.pairedWith.join(' / ')) : esc((t.name || t.symbol || '').replace(/\s*•\s*Robinhood Token$/i, '') || '—')}</td>
      <td class="n">${t.vol24h ? fU(t.vol24h) : '—'}</td>
      ${showLiq ? `<td class="n">${liqCell(t)}</td>` : ''}
      ${steps.map(([k]) => `<td class="n">${mark(t, k)}</td>`).join('')}
      <td>${t.address ? `<a class="mono" href="https://robinscan.io/token/${esc(t.address)}" target="_blank" rel="noopener" style="color:var(--mint);text-decoration:none">${esc(t.address.slice(0, 6))}…${esc(t.address.slice(-4))}</a>` : '—'}</td>
    </tr>`).join('')}</tbody></table>${tail}`;
}

// ───────────────────────── Robinhood 生态 ─────────────────────────
// /api/rhchain（CoinGecko + GeckoTerminal + Robinscan + RPC 聚合）+ /api/yahoo.
// 三张表各自记一个排序键。默认按 24h 成交额 —— 链上市值会被大量不流通的供应抬高，
// 成交额与换手率才反映真正在换手的资产。
const rhState = { tok: null, act: null, px: {}, filter: 'liquid', size: 10000, loadedAt: 0, hood: null, holders: null, holdersErr: null,
  sort: { stocks: 'volume24h', memes: 'volume24h' }, memeAll: false, memeKind: 'all', wide: false };
// 持有地址数走 Robinscan（Blockscout 兜底）且单独请求异步补进表里，
// 跟折溢价等 Yahoo 报价一个套路：主表先出，这一列回来了再重画。
const rhHolders = x => (rhState.holders ? rhState.holders[(x.address || '').toLowerCase()] ?? null : null);
async function loadRhHolders() {
  try {
    const d = await fetch('/api/rhchain?type=holders', { signal: AbortSignal.timeout(30000) }).then(r => r.json());
    if (!d?.ok) throw new Error(d?.error || '上游无返回');
    rhState.holders = d.holders || {}; rhState.holdersErr = null;
  } catch (e) { rhState.holders = null; rhState.holdersErr = e.message || '不可用'; }
  if (rhState.tok) { renderRhTable(); }
}
// 24h 换手率 = 成交额 / 链上市值。低市值高换手 = 真在动；高市值零换手 = 挂着不动。
// 链上市值不足 50 万刀的多是桥过来的零星余额（LINK 链上只有几十个持有人、TAO 只有 26 个），
// 拿它做分母会算出上千倍的假换手，还会顶到排序第一，所以这一档直接不给算。
const RH_TURN_MIN_MCAP = 5e5;
const rhTurn = x => (x.mcap >= RH_TURN_MIN_MCAP && x.volume24h != null ? x.volume24h / x.mcap : null);
const rhVal = (x, k) => (k === 'turn' ? rhTurn(x) : k === 'holders' ? rhHolders(x) : k === 'edge' ? (x.q ? x.q.edge : null) : x[k]);
// 'premAsc' 是折价档：看最负的一端，其余键一律从大到小，空值永远沉底。
function rhSortRows(rows, k) {
  const asc = k === 'premAsc', key = asc ? 'prem' : k;
  return rows.slice().sort((a, b) => {
    const va = rhVal(a, key), vb = rhVal(b, key);
    if (va == null && vb == null) return 0;
    if (va == null) return 1;
    if (vb == null) return -1;
    return asc ? va - vb : vb - va;
  });
}
function rhSetSort(table, k) {
  rhState.sort[table] = k;
  if (table === 'stocks') renderRhTable();
}
const rhTh = (table, k, label, extra) => `<th class="s n${extra ? ' ' + extra : ''}${rhState.sort[table] === k ? ' on' : ''}" data-k="${k}" onclick="Stocks.rhSort('${table}','${k}')">${label}</th>`;
// 超过 10 倍就改用「118x」这种写法 —— 桥过来的小盘资产日换手动辄几百倍，写成 52528.6% 没法读。
const rhTurnCell = x => {
  const v = rhTurn(x);
  if (v == null) return '—';
  if (v >= 10) return Math.round(v) + 'x';
  const pct = v * 100;
  return pct < 0.01 ? '<0.01%' : pct.toFixed(pct < 1 ? 2 : 1) + '%';
};
const rhTs = (id, ts) => { const e = $(id); if (e) e.textContent = ts ? timeAgo(new Date(ts).toISOString()) : ''; };
function openRh() {
  showView('rh');
  setStocksRoute('rh');
  if (Date.now() - rhState.loadedAt > 5 * 60000) loadRh();
}
async function loadRh() {
  rhState.loadedAt = Date.now();
  loadRhHood();
  // 两个接口各自渲染，不互相等：活跃度那边要采样 RPC 加打 Blockscout /stats，
  // 慢起来是十几秒，没理由把已经缓存好的代币表一起按住。
  const rhFetch = (type, ms) => fetch(`/api/rhchain?type=${type}`, { signal: AbortSignal.timeout(ms) })
    .then(r => r.json())
    .then(d => { if (!d?.ok) throw new Error(d?.error || '上游无返回'); return d; });

  const act = rhFetch('activity', 30000)
    .then(d => { rhState.act = d; renderRhAct(); })
    .catch(e => { const el = $('rhAct'); if (el) el.innerHTML = `<div class="empty">链上活跃度暂不可用${e.message ? '：' + esc(e.message) : ''}</div>`; });

  if (Date.now() - ldrState.loadedAt > 10 * 60000) loadLadder();
  if (Date.now() - bdState.loadedAt > 5 * 60000) loadBoards();
  if (Date.now() - ctState.loadedAt > 20 * 60000) loadCt();   // Grok 一次 17 秒，半小时缓存，单独异步加载
  loadRhHolders();

  const tok = rhFetch('tokens', 40000)
    .then(async d => {
      rhState.tok = d;
      renderRhTable();
      // underlying quotes（可能上百只，走现有分块批量）—— 折溢价列先留空，报价回来再补一次
      const syms = d.stocks.map(t => t.symbol).filter(x => /^[A-Z.]{1,6}$/.test(x));
      try {
        const rows = await fetchYahooBatch(syms);
        rows.forEach(r => { rhState.px[r.sym] = r; });
      } catch {}
      renderRhTable();
    })
    .catch(e => {
      // 三张表共用这一个响应：一处挂了三处都要给话，否则 Meme 和其他资产会永远停在「加载中」。
      const msg = `<div class="empty">链上代币数据暂不可用${e.message ? '：' + esc(e.message) : ''}</div>`;
      ['rhTable'].forEach(id => { const el = $(id); if (el) el.innerHTML = msg; });
    });

  await Promise.allSettled([tok, act]);
}
async function loadRhHood() {
  const el = $('rhHood'); if (!el) return;
  try {
    const d = await fetch('/api/yahoo?s=HOOD&range=1mo&interval=1d', { signal: AbortSignal.timeout(20000) }).then(r => r.json());
    const q = (d?.quoteResponse?.result || [])[0]; if (!q?.regularMarketPrice) throw new Error('无报价');
    rhState.hood = q; rhTs('upd-rh-hood', Date.now());
    const chg = q.regularMarketChangePercent || 0, closes = q.closes || [];
    const m1 = closes.length > 1 ? (q.regularMarketPrice / closes[0] - 1) * 100 : null;
    const hi = q.fiftyTwoWeekHigh, lo = q.fiftyTwoWeekLow;
    const pos52 = hi && lo ? ((q.regularMarketPrice - lo) / (hi - lo)) * 100 : null;
    el.innerHTML = `
      <div class="sc"><div class="lb">HOOD 现价</div><div class="vl num">$${fP(q.regularMarketPrice)}</div><div class="sub ${clr(chg)}">${pctSigned(chg)} 今日</div></div>
      <div class="sc"><div class="lb">近 1 月</div><div class="vl num ${m1 == null ? '' : clr(m1)}">${m1 == null ? '—' : pctSigned(m1)}</div><div class="sub">${closes.length} 个交易日</div></div>
      <div class="sc"><div class="lb">52 周区间位置</div><div class="vl num">${pos52 == null ? '—' : pos52.toFixed(0) + '%'}</div><div class="sub">${lo ? '$' + fP(lo) : '—'} – ${hi ? '$' + fP(hi) : '—'}</div></div>
      <div class="sc" style="cursor:pointer" onclick="Stocks.go('HOOD')"><div class="lb">深入</div><div class="vl sm">HOOD 详情 →</div><div class="sub">K 线 · 期权 · AI 研判</div></div>`;
  } catch (e) { el.innerHTML = `<div class="empty">HOOD 报价暂不可用：${esc(e.message)}</div>`; }
}
// ── 今日速读 ────────────────────────────────────────────────────────────────
// 这页原来是把 193×9 的股票表和 314 行的 meme 表整片摊开，读者得自己扫完才知道发生了什么。
// 这里把四块数据（链活跃度 / 折溢价 / 成交结构 / 上币阶梯）读成几句带名字带数字的结论，点一下跳到对应区块。
// 每次任一块数据落地都重算一次，缺哪块就少一条，不占位。
const rbNum = v => (v == null || !isFinite(v) ? '—' : v >= 1e9 ? (v / 1e9).toFixed(2) + 'B' : v >= 1e6 ? (v / 1e6).toFixed(2) + 'M' : v >= 1e3 ? (v / 1e3).toFixed(0) + 'K' : String(Math.round(v)));
function renderRhBrief() {
  const box = $('rhBrief'), grid = $('rhBriefGrid'); if (!box || !grid) return;
  const en = isEN(); const T = (zh, eng) => (en ? eng : zh);
  const t = rhState.tok, a = rhState.act, L = ldrState.d;
  const items = [];

  // 1 股票代币有没有真能做的错价 —— 这页的主线（没成交的报价是几天前的，算折溢价没有意义，所以只看 24h ≥ $100k）
  if (t && t.stocks && t.stocks.length) {
    const live = rhRows().filter(r => r.prem != null && (r.volume24h || 0) >= 1e5);
    if (live.length) {
      const off = live.filter(r => Math.abs(r.prem) > 1).sort((x, y) => Math.abs(y.prem) - Math.abs(x.prem));
      const top = off[0];
      items.push({
        tone: off.length ? 'warn' : '', to: 'sec-prem',
        head: (function () {
          const ok = live.filter(r => r.q && r.q.edge != null && r.q.edge > 0);
          return ok.length ? T(`扣掉成本后还有 ${ok.length} 只能做`, `${ok.length} still worth doing after costs`)
            : T('扣掉成本后一只都做不了', 'Nothing is worth doing after costs');
        })(),
        body: T(`24h 成交 ≥ $10 万的股票代币共 ${live.length} 只，其中 ${off.length} 只偏离美股价超过 1%`,
                `${live.length} stock tokens trade more than $100k a day; ${off.length} of those sit over 1% away from their share`),
        tail: (function () {
          const ok = live.filter(r => r.q && r.q.edge != null && r.q.edge > 0).sort((x, y) => y.q.edge - x.q.edge);
          const szZh = rhState.size >= 10000 ? `${rhState.size / 10000} 万` : `${rhState.size / 1000} 千`;
          const szEn = `$${(rhState.size / 1000).toFixed(0)}k`;
          return ok.length
            ? T(`。按一笔 ${szZh}美元算完滑点和 0.30% 兑换费，${ok.length} 只还剩正价差，最好的是 ${ok[0].symbol} ${pctSigned(ok[0].q.edge)}`,
                `. After slippage and a 0.30% swap fee on a ${szEn} trade, ${ok.length} keep a positive edge; the best is ${ok[0].symbol} at ${pctSigned(ok[0].q.edge)}`)
            : T(`。按一笔 ${szZh}美元算完滑点和 0.30% 兑换费，没有一只还剩正价差`,
                `. After slippage and a 0.30% swap fee on a ${szEn} trade, none keeps a positive edge`);
        })(),
      });
    }
  }

  // 2 这条链自己在提速还是降温（这页主线是错价，链况是背景）
  if (a && a.live && a.live.txPerDay) {
    const pace = a.avg7 ? a.live.txPerDay / a.avg7 : null;
    items.push({
      tone: pace == null ? '' : pace >= 1.25 ? 'pos' : pace <= 0.8 ? 'neg' : '',
      to: 'sec-act',
      head: pace == null ? T('这条链在跑', 'Chain is running')
        : pace >= 1.25 ? T('这条链在提速', 'Chain is speeding up')
        : pace <= 0.8 ? T('这条链在降温', 'Chain is cooling off')
        : T('这条链与近期持平', 'Chain is flat vs recent'),
      body: T(`实时 ${rbNum(a.live.txPerDay)} 笔/日`, `${rbNum(a.live.txPerDay)} tx a day right now`)
        + (pace ? T(`，是近 7 日均值的 ${pace.toFixed(2)} 倍`, `, ${pace.toFixed(2)}\u00d7 the 7-day average`) : '')
        + (a.econ && a.econ.chain && a.econ.chain.d1 != null
          ? T(`。Robinhood 作为排序器日收 ${fU(a.econ.chain.d1)}、月收 ${fU(a.econ.chain.d30)}`,
              `. Robinhood's sequencer takes ${fU(a.econ.chain.d1)} a day and ${fU(a.econ.chain.d30)} a month`) : '')
        + (a.econ && a.econ.launchpads && a.econ.launchpads.revenue.d1
          ? T(`；链上发射台另外合计日收 ${fU(a.econ.launchpads.revenue.d1)}`,
              `; the chain's launchpads collect a further ${fU(a.econ.launchpads.revenue.d1)} a day between them`) : ''),
    });
  }

  // 3 链上的钱到底在股票代币还是在 meme
  if (t && t.counts && ((t.counts.volume24h || 0) + (t.counts.memeVolume24h || 0)) > 0) {
    const sv = t.counts.volume24h || 0, mv = t.counts.memeVolume24h || 0;
    const top3 = (t.memes || []).slice(0, 3).map(x => x.symbol);
    const share = t.insights && t.insights.memeConcentration ? t.insights.memeConcentration.top3VolumeSharePct : null;
    items.push({
      tone: '', to: mv > sv ? 'sec-native' : 'sec-prem',
      head: mv > sv ? T('链上的钱主要在原生 meme', 'On-chain money sits in native memes')
        : T('链上的钱主要在股票代币', 'On-chain money sits in stock tokens'),
      body: T(`24h 链上成交：股票代币 ${fU(sv)}，原生币 ${fU(mv)}`, `24h on-chain volume: ${fU(sv)} in stock tokens, ${fU(mv)} in native tokens`)
        + (top3.length ? T(`。原生币里 ${top3.join(' / ')} 三个${share ? `合计占原生币成交的 ${share.toFixed(0)}%` : '成交最大'}`,
            `. Among native tokens ${top3.join(' / ')}${share ? ` make up ${share.toFixed(0)}% of native volume between them` : ' trade the most'}`) : ''),
    });
  }

  // 4 上币这条路走通了几个 —— 这页真正的问题
  if (L && L.rungs && L.rungs.length) {
    const at = k => { const r = L.rungs.find(x => x.key === k); return r ? r.count : null; };
    const base = at('onchain'), spot = at('rhSpot'), quoted = at('rhQuoted'), bnSpot = at('bnSpot');
    const adv = (L.progress && L.progress.newlyAdvanced) || [];
    if (base != null && spot != null) {
      items.push({
        tone: spot > 0 ? '' : 'neg', to: 'sec-ladder',
        head: T(base + ' 个链上币，只有 ' + spot + ' 个能在 Robinhood App 买到',
                spot + ' of ' + base + ' on-chain tokens are buyable in the Robinhood app'),
        body: (function () {
          const feed = L.advancedFeed || [];
          const days = L.recentDays || 30;
          return T(`另有 ${quoted != null ? quoted : '?'} 个在 App 里只看得到行情、下不了单；币安现货 ${bnSpot != null ? bnSpot : '?'} 个。`
            + (feed.length ? `近 ${days} 天有 ${feed.length} 个币上了新场所，最近一个是 ${feed[0].symbol}（${feed[0].stageLabel}）` : `近 ${days} 天没有币上新场所`),
            `${quoted != null ? quoted : '?'} more can be viewed but not bought in the app, and ${bnSpot != null ? bnSpot : '?'} are on Binance spot. `
            + (feed.length ? `${feed.length} tokens reached a new venue in the last ${days} days, most recently ${feed[0].symbol} (${feed[0].stageLabel})` : `No token reached a new venue in the last ${days} days`));
        })(),
      });
    }
  }

  // 5 刷量：成交额吓人但池子里没钱，看榜时最容易被骗的一类
  if (L && L.tokens && L.tokens.length) {
    const wash = L.tokens.filter(x => (x.vol24h || 0) >= 1e6 && (x.liq || 0) > 0 && x.liq < 1e4)
      .sort((p, q) => (q.vol24h || 0) - (p.vol24h || 0));
    if (wash.length) {
      const w = wash[0];
      items.push({
        tone: 'neg', to: 'sec-ladder',
        head: T(wash.length + ' 个币的成交额是刷出来的', wash.length + ' tokens show wash-traded volume'),
        body: T(`它们 24h 成交都超过 $100 万，池子里却不到 $1 万。最典型的 ${w.symbol}：24h 成交 ${fU(w.vol24h)}，池深只有 ${fU(w.liq)}。任何按成交额排的榜都要对着池深看`,
               'over $1M in 24h volume on under $10k of liquidity; worst is ' + w.symbol + ' at ' + fU(w.vol24h) + ' on ' + fU(w.liq) + ' \u00b7 read any volume ranking against pool depth'),
      });
    }
  }

  if (items.length < 2) { box.hidden = true; return; }
  box.hidden = false;
  grid.innerHTML = items.map(x => '<a class="rb' + (x.tone ? ' ' + x.tone : '') + '" href="#' + x.to + '"><b>'
    + esc(x.head) + '</b><i>' + esc(x.body + (x.tail || '')) + '</i></a>').join('');
}

function renderRhAct() {
  const a = rhState.act, el = $('rhAct'); if (!a || !el) return;
  rhTs('upd-rh-act', a.ts);
  const c = a.chain || {}, live = a.live, e = a.econ || null, s = a.series || [];
  const en = isEN(); const T = (zh, eng) => (en ? eng : zh);
  const fM = v => (v == null ? '—' : v >= 1e6 ? (v / 1e6).toFixed(2) + 'M' : v >= 1e3 ? (v / 1e3).toFixed(0) + 'K' : String(Math.round(v)));
  const pace = live && a.avg7 ? live.txPerDay / a.avg7 : null;
  const wk = (o, k) => (e && o && o[k] != null ? fU(o[k]) : '—');
  const chg = e && e.change && e.change.d1 != null
    ? `<span class="${clr(e.change.d1)}">${pctSigned(e.change.d1)}</span> ${T('vs 昨日', 'vs yesterday')}` : '';
  el.innerHTML = `
    <div class="sc"><div class="lb">${T('链自己的收入', 'Chain\u2019s own revenue')}</div>
      <div class="vl num">${wk(e && e.chain, 'd1')}<span style="font-size:11px;color:var(--text3)">/${T('日', 'day')}</span></div>
      <div class="sub">${T('周 ', 'week ')}${wk(e && e.chain, 'd7')} · ${T('月 ', 'month ')}${wk(e && e.chain, 'd30')}${e ? T('　·　排序器收入', ' \u00b7 sequencer take') : ''}</div></div>
    <div class="sc"><div class="lb">${T('全链手续费', 'All fees on the chain')}</div>
      <div class="vl num">${wk(e && e.fees, 'd1')}<span style="font-size:11px;color:var(--text3)">/${T('日', 'day')}</span></div>
      <div class="sub">${T('周 ', 'week ')}${wk(e && e.fees, 'd7')} · ${T('月 ', 'month ')}${wk(e && e.fees, 'd30')}${chg ? '　·　' + chg : ''}</div></div>
    <div class="sc"><div class="lb">${T('发射台收入', 'Launchpad revenue')}</div>
      <div class="vl num">${wk(e && e.launchpads && e.launchpads.revenue, 'd1')}<span style="font-size:11px;color:var(--text3)">/${T('日', 'day')}</span></div>
      <div class="sub">${T('月 ', 'month ')}${wk(e && e.launchpads && e.launchpads.revenue, 'd30')}${e && e.launchpads ? T(`　·　${e.launchpads.live}/${e.launchpads.n} 个发射台在跑`, ` \u00b7 ${e.launchpads.live} of ${e.launchpads.n} launchpads active`) : ''}</div></div>
    <div class="sc"><div class="lb">${T('活跃程度', 'Activity')}</div>
      <div class="vl num">${live ? fM(live.txPerDay) : '—'}<span style="font-size:11px;color:var(--text3)"> tx/${T('日', 'day')}</span></div>
      <div class="sub">${pace != null ? T(`7 日均值 ${pace.toFixed(2)}x`, `${pace.toFixed(2)}\u00d7 7-day avg`) : (live ? T('RPC 实测', 'sampled from RPC') : T('采样失败', 'sampling failed'))}${e && e.dex && e.dex.d1 != null ? T(`　·　DEX 成交 ${fU(e.dex.d1)}`, ` \u00b7 DEX vol ${fU(e.dex.d1)}`) : ''}${c.totalAddresses ? T(`　·　地址 ${fM(c.totalAddresses)}`, ` \u00b7 ${fM(c.totalAddresses)} addresses`) : ''}</div></div>`;
  renderRhEcon();
  renderRhBrief();
}
// 发射台收入明细 + 全链手续费走势。DefiLlama 拿不到时整块不出，上面四张卡照常显示 RPC 那部分。
function renderRhEcon() {
  const box = $('rhEcon'), a = rhState.act; if (!box) return;
  const e = a && a.econ; const s = (a && a.series) || [];
  const en = isEN(); const T = (zh, eng) => (en ? eng : zh);
  if (!e) { box.innerHTML = a && (a.partial || []).includes('econ')
    ? `<div class="empty" style="text-align:left;padding:4px 2px">${T('DefiLlama 暂不可用，收入口径本轮缺失', 'DefiLlama unavailable; revenue figures missing this round')}</div>` : ''; return; }
  let spark = '';
  const ser = (e.chart || []).filter(p => p && p[1] != null);
  if (ser.length > 2) {
    const W = 560, H = 40, vals = ser.map(p => p[1]);
    const max = Math.max(...vals), min = Math.min(...vals);
    const pts = ser.map((p, i) => `${(i / (ser.length - 1)) * W},${H - 3 - ((p[1] - min) / (max - min || 1)) * (H - 6)}`).join(' ');
    spark = `<div class="rh-econ-chart"><div class="ttl">${T('近 ' + ser.length + ' 日全链收入', 'chain revenue, last ' + ser.length + ' days')}
      <span class="hint">${T('峰值 ', 'peak ')}${fU(max)} · ${T('低点 ', 'low ')}${fU(min)}</span></div>
      <svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none"><polyline fill="none" stroke="var(--mint)" stroke-width="1.5" points="${pts}"/></svg></div>`;
  }
  const lp = e.launchpads || {};
  const rows = (lp.top || []).filter(x => (x.fee30 || 0) > 0);
  const rest = Math.max(0, (lp.n || 0) - rows.length);
  const tbl = rows.length ? `<div class="rh-econ-tbl">
    <div class="ttl">${T('发射台收入', 'Launchpad revenue')} <span class="hint">${T('按 30 日排 · 收入 = 手续费里归协议的那部分', 'ranked by 30d \u00b7 revenue = the protocol\u2019s cut of fees')}</span></div>
    <table class="dt"><thead><tr><th>${T('发射台', 'Launchpad')}</th><th class="n">${T('24h 收入', '24h revenue')}</th><th class="n">${T('30 日收入', '30d revenue')}</th><th class="n">${T('24h 手续费', '24h fees')}</th><th class="n">${T('30 日手续费', '30d fees')}</th></tr></thead><tbody>
    ${rows.map(x => `<tr><td class="rh-sym">${esc(x.name)}</td><td class="n">${x.rev1 ? fU(x.rev1) : '<span style="color:var(--text3)" title="DefiLlama 未给出这家的收入拆分">—</span>'}</td><td class="n">${x.rev30 ? fU(x.rev30) : '<span style="color:var(--text3)" title="DefiLlama 未给出这家的收入拆分">—</span>'}</td><td class="n">${fU(x.fee1)}</td><td class="n">${fU(x.fee30)}</td></tr>`).join('')}
    </tbody></table>${rest ? `<div class="empty" style="text-align:left;padding:5px 2px">${T(`另有 ${rest} 个发射台，全部 ${lp.n} 个 30 日手续费合计 ${fU(lp.fees && lp.fees.d30)}`, `${rest} more; all ${lp.n} launchpads took ${fU(lp.fees && lp.fees.d30)} in fees over 30d`)}</div>` : ''}</div>` : '';
  const lastDay = s.length ? s[s.length - 1] : null;
  const note = `<div class="empty" style="text-align:left;padding:5px 2px">${T(
    '口径：手续费 = 这条链上所有协议收到的总额；收入 = 其中归协议自己的部分（其余多为给 LP 的）；「链自己的收入」是 Robinhood 作为排序器的那一份。来源 DefiLlama，一天更新一次' + (lastDay ? `；tx/日 为 RPC 实测，上一完整日 ${lastDay.date.slice(5)} 共 ${(lastDay.count / 1e6).toFixed(2)}M 笔` : ''),
    'Definitions: fees = everything protocols on this chain collected; revenue = the share protocols keep (the rest mostly goes to LPs); "chain\u2019s own revenue" is Robinhood\u2019s sequencer cut. Source DefiLlama, updated daily' + (lastDay ? `; tx/day sampled from RPC, last full day ${lastDay.date.slice(5)} had ${(lastDay.count / 1e6).toFixed(2)}M` : ''))}</div>`;
  box.innerHTML = spark + tbl + note;
}
function rhSetFilter(f) {
  rhState.filter = f;
  // 选了溢价/折价就按折溢价排，其余档回到成交额；否则筛完还按成交额排，看不出溢价梯度。
  rhState.sort.stocks = f === 'premium' ? 'prem' : f === 'discount' ? 'premAsc' : 'volume24h';
  // 「有成交」= 24h ≥ $1 万。几天没成交的代币链上价还是上次那笔，跟今天的美股价一比全是假折溢价（GLXY 一度显示 +62%）。
  $('rhFbar')?.querySelectorAll('.fb').forEach(x => x.classList.toggle('on', x.dataset.f === f));
  renderRhTable();
}
// ── 两边买卖价：折溢价只说偏离了多少，不说这笔到底能不能做 ──────────────────
// 链上这边的成本才是大头：兑换费 + 按池深估的滑点。美股那边是 NVDA/SPY 这类大盘股，
// 买卖价差通常一两分钱（<0.05%），跟链上 1~4% 的偏离比可以忽略，所以只按中间价算。
// 滑点用恒定乘积近似：从 TVL 为 L 的池子里买 X 美元，报价侧储备约 L/2 → 冲击 ≈ X/(L/2+X)。
// 这条链上的池子多是 V3/V4 集中流动性，真实滑点通常比这个估算小，所以这是偏保守的一侧。
const RH_SWAP_FEE = 0.003;   // 0.3%：拿不到每个池子的费率档，按最常见的一档算，表下已注明是估算
const rhSlip = (usd, liq) => (liq > 0 ? usd / (liq / 2 + usd) : null);
function rhQuote(r, usd) {
  if (!(r.price > 0)) return null;
  const slip = rhSlip(usd, r.liq);
  if (slip == null) return null;
  const cost = slip + RH_SWAP_FEE;
  const buy = r.price * (1 + cost), sell = r.price * (1 - cost);
  if (!(r.ref > 0)) return { buy, sell, slip, cost, edge: null, dir: null };
  const a = (r.ref - buy) / buy * 100;      // 链上买 → 美股卖（链上便宜时为正）
  const b = (sell - r.ref) / r.ref * 100;   // 美股买 → 链上卖（链上贵时为正）
  return { buy, sell, slip, cost, edge: Math.max(a, b), dir: a >= b ? 'buyChain' : 'sellChain' };
}

function rhRows() {
  const t = rhState.tok; if (!t) return [];
  return t.stocks.map(x => {
    const q = rhState.px[x.symbol];
    const ref = q?.price ?? null;
    const prem = ref && x.price ? (x.price / ref - 1) * 100 : null;
    const row = { ...x, ref, refChg: q?.chg ?? null, prem, isPrivate: ref == null };
    row.q = rhQuote(row, rhState.size);
    return row;
  });
}
function renderRhTable() {
  const el = $('rhTable'), t = rhState.tok; if (!el || !t) return;
  const en = isEN(); const T = (zh, eng) => (en ? eng : zh);
  const ms = marketSession(); const mktClosed = ms.state !== 'open'; _rhMktState = ms.state;
  rhTs('upd-rh-tok', t.ts);
  rhSrcBadge('srcStocks', t.sources?.stocks, ' + Yahoo');
  const tq = t.quality || {};
  const sq = tq.coverage?.stocks || {};
  const sRatio = ratioPct(sq.active || 0, sq.total || 0);
  const sWarn = !!(t.stale || (tq.partialReasons || []).length);
  setQBadge('qStocks', `覆盖 ${sq.active ?? t.stocks?.length ?? 0}/${sq.total ?? t.stocks?.length ?? 0}`, t.stale ? 'bad' : (sWarn || sRatio < 85 ? 'warn' : 'ok'));
  let rows = rhRows();
  const f = rhState.filter;
  if (f === 'liquid') rows = rows.filter(r => (r.volume24h || 0) >= 1e4);
  else if (f === 'premium') rows = rows.filter(r => r.prem != null && r.prem > 1);
  else if (f === 'discount') rows = rows.filter(r => r.prem != null && r.prem < -1);
  else if (f === 'private') rows = rows.filter(r => r.isPrivate);
  rows = rhSortRows(rows, rhState.sort.stocks);
  if (f === 'hot') rows = rows.slice(0, 30);
  const c = t.counts || {};
  const ins = t.insights || {};
  const holderCov = ins.holderCoverage?.stocks || null;
  // 只算 24h 成交 ≥$10k 的：没成交的代币链上价是几天前最后一笔，拿它算折溢价全是假折价（实测 191 只均值 +32%、111 只"折价"）。
  // 用中位数不用均值：GLXY 这种 +30% 的个别陈旧报价不该把整体拉走。
  const withRef = rhRows().filter(r => r.prem != null && (r.volume24h || 0) >= 1e4);
  const premSorted = withRef.map(r => r.prem).sort((a, b) => a - b);
  const avgPrem = premSorted.length ? (premSorted.length % 2 ? premSorted[(premSorted.length - 1) / 2] : (premSorted[premSorted.length / 2 - 1] + premSorted[premSorted.length / 2]) / 2) : null;
  const nPrem = withRef.filter(r => r.prem > 1).length, nDisc = withRef.filter(r => r.prem < -1).length;
  const nFair = withRef.filter(r => Math.abs(r.prem) <= 1).length;
  const nDeepDisc = withRef.filter(r => r.prem < -5).length, nHighPrem = withRef.filter(r => r.prem > 5).length;
  // 扣掉链上滑点与兑换费后仍为正的才算真有价差
  const edgeRows = withRef.filter(r => r.q && r.q.edge != null && r.q.edge > 0).sort((a, b) => b.q.edge - a.q.edge);
  const nEdge = edgeRows.length, bestEdge = edgeRows[0] || null;
  const sh = rows.map(rhHolders).filter(n => n != null);
  const stockHolders = sh.length ? sh.reduce((a, b) => a + b, 0) : null;
  const st = $('rhTokStats');
  if (st) st.innerHTML = `
    <div class="sc"><div class="lb">代币化标的</div><div class="vl num">${c.stocks ?? rows.length}</div><div class="sub">链上市值 ${fU(c.mcap)}</div></div>
    <div class="sc"><div class="lb">24h 链上成交</div><div class="vl num">${fU(c.volume24h)}</div><div class="sub">整体换手 ${c.mcap ? ((c.volume24h || 0) / c.mcap * 100).toFixed(2) + '%' : '—'}${stockHolders == null ? '' : ' · 持有地址 ' + stockHolders.toLocaleString()}</div></div>
    <div class="sc"><div class="lb">折溢价中位数</div><div class="vl num ${avgPrem == null ? '' : clr(avgPrem)}">${avgPrem == null ? '—' : pctSigned(avgPrem)}</div><div class="sub">${withRef.length} 只活跃且有美股参照 · 中性区间(±1%) ${withRef.length ? nFair : '—'}</div></div>
    <div class="sc"><div class="lb">${T('扣成本后还有价差', 'Edge after costs')}</div><div class="vl num ${nEdge ? 'pos' : ''}">${nEdge} <span style="font-size:11px;color:var(--text3)">${T('只', nEdge === 1 ? 'name' : 'names')}</span></div><div class="sub">${bestEdge ? T(`最好的 ${bestEdge.symbol} ${pctSigned(bestEdge.q.edge)}（按 ${rhState.size >= 10000 ? '$' + (rhState.size / 10000) + ' 万' : '$' + (rhState.size / 1000) + ' 千'}）· 溢价/折价 >1% 共 ${nPrem}/${nDisc}`, `best ${bestEdge.symbol} at ${pctSigned(bestEdge.q.edge)} on $${(rhState.size / 1000).toFixed(0)}k · ${nPrem} premium / ${nDisc} discount over 1%`) : T(`没有一只扣掉滑点和手续费后还剩价差 · 溢价/折价 >1% 共 ${nPrem}/${nDisc}`, `nothing survives slippage and fees · ${nPrem} premium / ${nDisc} discount over 1%`)}</div></div>`;
  // 数据来自 R2 快照时要说清楚，否则读者会把几小时前的价当实时价。
  const cnt = $('rhCount'); if (cnt) cnt.textContent = `${rows.length} 只${f === 'liquid' ? '（24h 成交 ≥ $1 万）' : ''}${t.stale ? ' · 上游不可用，显示快照' : ''}`;
  const cb = $('rhColsBtn'); if (cb) { cb.textContent = rhState.wide ? '精简列' : '显示全部列'; cb.classList.toggle('on', rhState.wide); }
  const gtStocks = t.sources?.stocks === 'geckoterminal';
  const cutStocks = (t.partial || []).includes('stocks') && !gtStocks;
  if (!rows.length) { el.innerHTML = cutStocks ? emptyState('partial') : emptyState('filtered'); renderRhQualityPanel(); return; }
  const maxVol = Math.max(...rows.map(r => r.volume24h || 0)) || 1;
  // 美股休市时，美股价冻在上次收盘，链上还在 24 小时交易 —— 这时的折溢价不是能执行的套利
  const closedBanner = mktClosed ? `<div class="rh-closed">${T(
    `美股${ms.label}（${ms.note}）。下面的美股价是最近一次收盘价，链上 24 小时都在交易 —— 这段时间的折溢价多半是链上在提前给新消息定价，不是能直接执行的套利，折溢价与净价差两列已调淡。`,
    `US market ${ms.state === 'pre' ? 'pre-open' : ms.state === 'post' ? 'after hours' : 'closed'} (${ms.note}). Stock prices below are the last close while the tokens keep trading 24/7, so these gaps mostly reflect the chain pricing in news early rather than an executable arbitrage. The premium and net-edge columns are dimmed.`)}</div>` : '';
  const SIZES = [[1000, T('$1千', '$1k')], [10000, T('$1万', '$10k')], [50000, T('$5万', '$50k')]];
  const sizeBar = `<div class="rh-sizebar"><span class="hint">${T('按这个金额算滑点与净价差', 'size used for slippage and net edge')}</span>`
    + SIZES.map(([v, lb]) => `<button class="fb${rhState.size === v ? ' on' : ''}" onclick="Stocks.rhSize(${v})">${lb}</button>`).join('') + '</div>';
  const premCell = r => r.prem == null ? `<span class="rh-prem flat">${r.isPrivate ? T('无参照', 'no ref') : '…'}</span>` : `<span class="rh-prem ${Math.abs(r.prem) < 0.5 ? 'flat' : clr(r.prem)}">${pctSigned(r.prem)}</span>`;
  // 净价差 = 扣掉链上滑点与兑换费之后，两个方向里较好的那个还剩多少
  const edgeCell = r => {
    const q = r.q;
    if (!q || q.edge == null) return '<span style="color:var(--text3)">—</span>';
    const dir = q.dir === 'buyChain' ? T('链上买 → 美股卖', 'buy on-chain → sell the stock') : T('美股买 → 链上卖', 'buy the stock → sell on-chain');
    const tip = T(`${dir}｜滑点 ${(q.slip * 100).toFixed(2)}% + 兑换费 0.30%`, `${dir} | ${(q.slip * 100).toFixed(2)}% slippage + 0.30% swap fee`);
    return `<span class="rh-edge ${q.edge > 0 ? 'pos' : 'neg'}" title="${esc(tip)}">${pctSigned(q.edge)}</span>`;
  };
  const bsCell = r => r.q ? `<div class="rh-bs">${T('买', 'buy')} $${fP(r.q.buy)} · ${T('卖', 'sell')} $${fP(r.q.sell)}</div>` : `<div class="rh-bs">${T('池深未知', 'depth unknown')}</div>`;
  el.innerHTML = closedBanner + sizeBar + `<table class="dt${rhState.wide ? '' : ' cols-lite'}${mktClosed ? ' mkt-closed' : ''}"><thead><tr><th>代码</th><th class="c-x">公司</th>${rhTh('stocks', 'price', T('链上买/卖', 'On-chain buy/sell'))}<th class="n">${T('美股价', 'Stock')}</th>${rhTh('stocks', 'prem', T('折溢价', 'Premium'))}${rhTh('stocks', 'edge', T('净价差', 'Net edge'))}${rhTh('stocks', 'liq', T('池深', 'Depth'), 'c-x')}${rhTh('stocks', 'volume24h', T('24h 成交', '24h vol'))}${rhTh('stocks', 'turn', '换手', 'c-x')}${rhTh('stocks', 'mcap', '链上市值', 'c-x')}${rhTh('stocks', 'holders', '持有地址', 'c-x')}</tr></thead><tbody>${rows.map(r => `
    <tr>
      <td><span class="rh-sym" style="cursor:pointer" onclick="Stocks.go(${jsArg(r.symbol)})">${esc(r.symbol)}</span>${r.isPrivate ? '<span class="tag">私募/无参照</span>' : ''}</td>
      <td class="c-x" style="color:var(--text2);max-width:180px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(r.issuer || r.name)}</td>
      <td class="n">$${fP(r.price)}${bsCell(r)}</td>
      <td class="n">${r.ref == null ? '—' : `$${fP(r.ref)} <span class="${clr(r.refChg || 0)}" style="font-size:9px">${pctSigned(r.refChg || 0)}</span>`}</td>
      <td class="n c-prem">${premCell(r)}</td>
      <td class="n c-edge">${edgeCell(r)}</td>
      <td class="n c-x">${fU(r.liq)}</td>
      <td class="n"><span class="rh-bar" style="width:${Math.max(2, ((r.volume24h || 0) / maxVol) * 60).toFixed(0)}px"></span> ${fU(r.volume24h)}</td>
      <td class="n c-x">${rhTurnCell(r)}</td>
      <td class="n c-x">${fU(r.mcap)}</td>
      <td class="n c-x">${rhHolders(r) == null ? '<span style="color:var(--text3)">—</span>' : rhHolders(r).toLocaleString()}</td>
    </tr>`).join('')}</tbody></table>${`<div class="empty" style="text-align:left;padding:6px 2px">${T(
      '净价差 = 两个方向里较好的一个，扣掉链上滑点与 0.30% 兑换费之后还剩多少。滑点按池深用恒定乘积估算（本链多为集中流动性池，真实滑点通常更小，这里偏保守）；美股那边是大盘股，买卖价差通常不到 0.05%，按中间价算。数字是估算，不是可成交报价。',
      'Net edge = the better of the two directions after on-chain slippage and a 0.30% swap fee. Slippage is estimated from pool depth with a constant-product approximation (pools here are mostly concentrated-liquidity, so real slippage is usually smaller — this errs conservative); the stock side is large-cap with sub-0.05% spreads, so the mid price is used. These are estimates, not executable quotes.')}</div>`}${cutStocks ? '<div class="empty" style="text-align:left;padding:6px 2px">CoinGecko 分块请求有超时，这份名单可能不全，稍后自动补齐</div>'
      : gtStocks ? '<div class="empty" style="text-align:left;padding:6px 2px">CoinGecko 不可用，这份数据来自 GeckoTerminal 的池子口径：只覆盖有活跃池的代币，名单会窄很多</div>' : ''}`;
  renderRhQualityPanel();
  renderRhBrief();
}
// 代币化股票与生态 Meme 正常走 CoinGecko（覆盖全）；它挂了会退到 GeckoTerminal 的池子口径，
// 那份只看得到有活跃池的代币，名单会窄很多 —— 徽章与表尾都要说清楚。
const RH_SRC_LABEL = { coingecko: 'CoinGecko', geckoterminal: 'GeckoTerminal', dexscreener: 'DexScreener', none: '暂无来源' };
function rhSrcBadge(id, src, suffix) {
  const e = $(id); if (!e || !src) return;
  e.textContent = (RH_SRC_LABEL[src] || src) + (suffix || '');
  e.classList.toggle('live', src === 'coingecko' || src === 'dexscreener');
}
// ═══ 链上可交易的币：多口径榜单 + 综合评分 ═══════════════════════════════
// 一张 313 行的表读不出东西。这里按用户点名的几个口径各排一张 Top 榜
// （热门 / 成交额 / 市值 / 持币地址 / 换手 / 新币），外加一个把它们揉在一起的综合评分。
// 数据来自 /api/rhchain?type=boards（GeckoTerminal 六档明细 + DexScreener 全量 + Robinscan 持币）。
const bdState = { d: null, tab: 'score', kind: 'all', loadedAt: 0, err: null };
const BD_TABS = [
  ['score', '综合', 'Overall', '八项加权,池深与真实买盘占大头'],
  ['hot', '热门', 'Trending', 'GeckoTerminal 自己的热门排名'],
  ['vol', '成交额', 'Volume', '24h 链上成交额'],
  ['mcap', '市值', 'Market cap', '链上市值'],
  ['holders', '持币地址', 'Holders', '持币地址数,来自 Robinscan'],
  ['turnover', '换手', 'Turnover', '24h 成交 ÷ 市值,市值 ≥ $20 万才进榜'],
  ['fresh', '新币', 'New', '72 小时内开池的'],
];
const BD_PART_LABEL = { depth: ['池深', 'Depth'], volume: ['成交额', 'Volume'], turnover: ['换手', 'Turnover'],
  demand: ['真实买盘', 'Real demand'], momentum: ['多周期动能', 'Momentum'], surge: ['起量', 'Surge'],
  holders: ['持币地址', 'Holders'], real: ['真实度', 'Authenticity'] };

async function loadBoards() {
  const el = $('boardTable'); if (!el) return;
  try {
    const d = await fetch('/api/rhchain?type=boards', { signal: AbortSignal.timeout(40000) }).then(r => r.json());
    if (!d?.ok) throw new Error(d?.error || '上游无返回');
    bdState.d = d; bdState.loadedAt = Date.now(); bdState.err = null;
  } catch (e) { bdState.err = e.message; }
  renderRhBoards();
}
const bdHolders = t => (t.holders != null ? t.holders : (rhState.holders ? rhState.holders[(t.address || '').toLowerCase()] ?? null : null));
function bdRows() {
  const d = bdState.d; if (!d) return [];
  const by = new Map((d.tokens || []).map(t => [t.address, t]));
  let rows = (d.boards?.[bdState.tab] || []).map(a => by.get(a)).filter(Boolean);
  if (bdState.kind !== 'all') rows = rows.filter(t => t.kind === bdState.kind);
  // 持币榜服务端只覆盖 Robinscan 前几页（全是空投盘），本页另外拉的持币表能补上大部分
  if (bdState.tab === 'holders') {
    const extra = (d.tokens || []).filter(t => !by.has(t.address) || t.holders == null)
      .map(t => ({ t, h: bdHolders(t) })).filter(x => x.h != null).map(x => x.t);
    const seen = new Set(rows.map(t => t.address));
    rows = [...rows, ...extra.filter(t => !seen.has(t.address))]
      .sort((a, b) => (bdHolders(b) || 0) - (bdHolders(a) || 0)).slice(0, 30);
  }
  return rows;
}
// 注意：美股「五榜速览」的 renderBoards 在上面（第 469 行附近）；这个是 Robinhood 链榜单，
// 之前同名导致函数声明覆盖，美股五榜永远是一排 —。
function renderRhBoards() {
  const el = $('boardTable'), tabsEl = $('boardTabs'), briefEl = $('boardsBrief'), noteEl = $('boardNote');
  if (!el) return;
  const en = isEN(); const T = (zh, eng) => (en ? eng : zh);
  const d = bdState.d;
  if (!d) { el.innerHTML = `<div class="empty">${bdState.err ? T('榜单暂不可用：', 'Boards unavailable: ') + esc(bdState.err) : T('加载榜单…', 'Loading\u2026')}</div>`; return; }
  rhTs('upd-boards', d.ts);
  setQBadge('qBoards', T(`${d.universe} 个有量的币 · ${d.gtCoverage} 个有分钟级明细`, `${d.universe} with real volume \u00b7 ${d.gtCoverage} with minute-level detail`),
    (d.quality?.partialReasons || []).length ? 'warn' : 'ok');
  const srcEl = $('srcBoards'); if (srcEl) srcEl.textContent = T('GT + DexScreener + Robinscan', 'GT + DexScreener + Robinscan');
  // 口径切换
  if (tabsEl) {
    const kinds = [['all', T('全部', 'All')], ['meme', T('纯 Meme', 'Memes')], ['paired', T('与股票配对', 'Stock-paired')], ['eco', T('生态币', 'Ecosystem')]];
    tabsEl.innerHTML = BD_TABS.map(([k, zh, eng]) => `<button class="fb${bdState.tab === k ? ' on' : ''}" onclick="Stocks.bdTab('${k}')">${T(zh, eng)}</button>`).join('')
      + '<span class="grow"></span>'
      + kinds.map(([k, lb]) => `<button class="fb${bdState.kind === k ? ' on' : ''}" onclick="Stocks.bdKind('${k}')">${lb}</button>`).join('');
  }
  const rows = bdRows();
  const tab = BD_TABS.find(t => t[0] === bdState.tab) || BD_TABS[0];
  // 一句话结论
  if (briefEl) {
    const top3 = (bdRows().slice(0, 3).map(t => t.symbol)).join(' / ');
    briefEl.innerHTML = rows.length
      ? `<div class="bd-brief"><b>${T(tab[1], tab[2])}</b> <span class="hint">${T(tab[3], tab[3])}</span> — ${T(`前三 ${top3}`, `top three ${top3}`)}</div>`
      : '';
  }
  if (!rows.length) { el.innerHTML = emptyState('filtered'); return; }
  const pct = v => (v == null || !isFinite(v) ? '<span style="color:var(--text3)">—</span>' : `<span class="${clr(v)}">${pctSigned(Math.max(-99.9, Math.min(9999, v)), Math.abs(v) >= 100 ? 0 : 1)}</span>`);
  const metric = t => {
    switch (bdState.tab) {
      case 'mcap': return fU(t.mcap);
      case 'holders': return bdHolders(t) == null ? '—' : bdHolders(t).toLocaleString();
      case 'turnover': return t.turn == null ? '—' : (t.turn * 100).toFixed(0) + '%';
      case 'fresh': return t.ageH == null ? '—' : (t.ageH < 24 ? T(t.ageH + ' 小时', t.ageH + 'h') : T(Math.round(t.ageH / 24) + ' 天', Math.round(t.ageH / 24) + 'd'));
      default: return fU(t.vol24h);
    }
  };
  const metricLabel = { mcap: T('市值', 'Mkt cap'), holders: T('持币地址', 'Holders'), turnover: T('换手', 'Turnover'), fresh: T('开池', 'Pool age') }[bdState.tab] || T('24h 成交', '24h vol');
  const scoreCell = t => {
    if (t.score == null) return '<span style="color:var(--text3)">—</span>';
    const parts = Object.entries(t.parts || {}).map(([k, v]) => `${T(BD_PART_LABEL[k][0], BD_PART_LABEL[k][1])} ${v}`).join(' · ');
    const w = Math.max(3, Math.min(100, t.score));
    return `<span class="bd-score" title="${esc(parts)}"><i style="width:${w}%"></i><b>${t.score.toFixed(0)}</b></span>`;
  };
  const demandCell = t => {
    if (t.demand == null) return '<span style="color:var(--text3)">—</span>';
    const p = t.demand * 100;
    const tip = t.buyers24h != null
      ? T(`24h 独立买家 ${t.buyers24h} · 独立卖家 ${t.sellers24h}`, `${t.buyers24h} unique buyers vs ${t.sellers24h} sellers in 24h`)
      : T('没有独立地址明细，按买卖笔数估', 'no unique-address detail; estimated from buy/sell counts');
    return `<span class="${p >= 55 ? 'pos' : p <= 45 ? 'neg' : ''}" title="${esc(tip)}">${p.toFixed(0)}%${t.buyers24h == null ? '<span style="color:var(--text3)">*</span>' : ''}</span>`;
  };
  el.innerHTML = `<table class="dt bd-tbl"><thead><tr>
      <th>#</th><th>${T('代币', 'Token')}</th><th class="n">${T('价格', 'Price')}</th>
      <th class="n">${T('1h', '1h')}</th><th class="n">${T('24h', '24h')}</th>
      <th class="n bd-main">${metricLabel}</th><th class="n">${T('池深', 'Depth')}</th>
      <th class="n">${T('真实买盘', 'Real demand')}</th><th class="n">${T('综合分', 'Score')}</th>
    </tr></thead><tbody>${rows.map((t, i) => `<tr>
      <td class="num" style="color:var(--text3)">${i + 1}</td>
      <td><span class="rh-sym">${esc(t.symbol)}</span>${t.flagged ? `<span class="tag" style="color:var(--red);border-color:var(--red)">${T('标记', 'flagged')}</span>` : ''}${t.kind && t.kind !== 'meme' ? ldrKindTag(t.kind) : ''}<div class="bd-name">${esc((t.name || '').slice(0, 34))}</div></td>
      <td class="n">$${fP(t.price)}</td>
      <td class="n">${pct(t.chg?.h1)}</td>
      <td class="n">${pct(t.chg?.h24)}</td>
      <td class="n bd-main">${metric(t)}</td>
      <td class="n">${fU(t.liq)}</td>
      <td class="n">${demandCell(t)}</td>
      <td class="n">${scoreCell(t)}</td>
    </tr>`).join('')}</tbody></table>`;
  if (noteEl) {
    const w = d.weights || {};
    noteEl.innerHTML = `<div class="empty" style="text-align:left;padding:6px 2px;line-height:1.7">${T(
      `综合分 = 八项各自在同批币里的排名再加权：池深 ${w.depth} · 24h 成交 ${w.volume} · 换手 ${w.turnover} · 真实买盘 ${w.demand} · 多周期动能 ${w.momentum} · 起量 ${w.surge} · 持币地址 ${w.holders} · 真实度 ${w.real}。悬停分数看拆分。` +
      `「真实买盘」= 24h 独立买家地址 ÷ 独立参与地址（笔数能刷，独立地址刷起来贵得多）；「真实度」= 独立地址 ÷ 成交笔数，极低说明是机器人对敲。带 * 的只有买卖笔数、没有独立地址明细。` +
      `综合榜另设门槛：池深 ≥ $2.5 万且 24h 成交 ≥ $2 万，低于此的靠几百笔交易就能把动能刷满。数据源：GeckoTerminal（六个时间档的成交/笔数/独立买家卖家）、DexScreener（全量原生币行情）、Robinscan（持币地址、转账数、标记）。不做历史对比，全是当前快照。`,
      `Score = eight factors, each ranked within the same cohort, then weighted: depth ${w.depth}, 24h volume ${w.volume}, turnover ${w.turnover}, real demand ${w.demand}, momentum ${w.momentum}, surge ${w.surge}, holders ${w.holders}, authenticity ${w.real}. Hover a score for the breakdown. ` +
      `"Real demand" = unique 24h buyer addresses over unique participants (transaction counts are cheap to fake, unique addresses are not); "authenticity" = unique addresses over transaction count, and a very low value means bots trading with themselves. A * means only buy/sell counts were available. ` +
      `The overall board has an extra floor of $25k depth and $20k 24h volume. Sources: GeckoTerminal, DexScreener and Robinscan. No historical comparison — everything is a current snapshot.`)}</div>`;
  }
}
function vmClose() { const m = $('vmenu'); if (m) { m.classList.remove('open'); $('vmBtn')?.setAttribute('aria-expanded', 'false'); } }
document.addEventListener('click', e => { const m = $('vmenu'); if (m && m.classList.contains('open') && !m.contains(e.target)) vmClose(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape') vmClose(); });

const Stocks = {
  go(raw) {
    const s = (raw || '').trim(); if (!s) return;
    // ticker（短、纯代码、无空格）→ F9；否则当自然语言选股
    if (/^[A-Za-z0-9.^-]{1,6}$/.test(s) && !/\s/.test(s)) { const sym = normSym(s); if (sym) openF9(sym); return; }
    runScreen(s);
  },
  closeScreen() { const el = $('screenResult'); if (el) { el.style.display = 'none'; el.innerHTML = ''; } },
  back() {
    showView('discovery');
    setStocksRoute('discovery');
    $('cmdIn').value = '';
  },
  kol(handle, force) { loadKolPortfolio(handle, force); },
  rh() { openRh(); },
  rhSort(table, k) { rhSetSort(table, k); },
  ladderTab(t) { ldrSetTab(t); },
  ladderQuick(q) { ldrSetQuick(q); },
  rhCols() { rhState.wide = !rhState.wide; renderRhTable(); },
  bdTab(k) { bdState.tab = k; renderRhBoards(); },
  bdKind(k) { bdState.kind = k; renderRhBoards(); },
  rhSize(v) { rhState.size = v; renderRhTable(); renderRhBrief(); },
  menu() { const m = $('vmenu'); if (!m) return; const open = !m.classList.contains('open'); m.classList.toggle('open', open); $('vmBtn')?.setAttribute('aria-expanded', String(open)); },
  view(name) {
    if (name === 'rh') { openRh(); return; }
    if (name === 'kol') { showView('kol'); setStocksRoute('kol'); setTimeout(() => $('kolIn')?.focus(), 50); return; }
    if (name === 'f9') { if (curSymbol) { openF9(curSymbol); } else { showView('f9'); setTimeout(() => $('cmdIn')?.focus(), 50); } return; }
    Stocks.back();
  },
  rhFilter(f) { rhSetFilter(f); },
  spotGroup(g) {
    if ($('view-f9').classList.contains('on')) showView('discovery');
    spotGrpFilter = g;
    $('spotFbar').querySelectorAll('.fb').forEach(x => x.classList.toggle('on', x.dataset.g === g));
    renderSpotTable();
    $('spotTable').scrollIntoView({ behavior: 'smooth', block: 'start' });
  },
  refreshAll() { loadMacro(); loadSpot(); loadTrending(); loadEtfFlow(); loadEarningsWeek(); loadMarketNews(); hlCoins = []; loadHl(); if (curSymbol && $('view-f9').classList.contains('on')) openF9(curSymbol); },
  toggleWatch(sym) {
    const s = normSym(sym); if (!s) return;
    let wl = loadUserWatch();
    if (wl.includes(s)) wl = wl.filter(x => x !== s); else wl.push(s);
    saveUserWatch(wl);
    initUserWatchlist();
    if (!spotRows.find(r => r.sym === s)) fetchSymbolYahoo(s).then(() => renderSpotTable());
    renderF9Head(s);
    if ($('view-discovery').classList.contains('on')) { spotGrpFilter = 'custom'; $('spotFbar')?.querySelectorAll('.fb').forEach(x => x.classList.toggle('on', x.dataset.g === 'custom')); renderSpotTable(); }
  },
};
window.Stocks = Stocks;

// ───────────────────────── wiring ─────────────────────────
function wire() {
  $('spotFbar').querySelectorAll('.fb').forEach(b => b.onclick = () => {
    spotGrpFilter = b.dataset.g; $('spotFbar').querySelectorAll('.fb').forEach(x => x.classList.remove('on')); b.classList.add('on'); renderSpotTable();
  });
  $('hlFbar').querySelectorAll('.fb').forEach(b => b.onclick = () => {
    hlCatFilter = b.dataset.c; $('hlFbar').querySelectorAll('.fb').forEach(x => x.classList.remove('on')); b.classList.add('on'); renderHl();
  });
  $('spotSearch').oninput = renderSpotTable;
  $('hlSearch').oninput = renderHl;
  $('f9Tabs').querySelectorAll('button').forEach(b => b.onclick = () => switchF9Tab(b.dataset.sec));
  $('view-f9').querySelectorAll('.chart-head .rg').forEach(b => b.onclick = () => {
    f9Range = b.dataset.rg; $('view-f9').querySelectorAll('.chart-head .rg').forEach(x => x.classList.remove('on')); b.classList.add('on'); if (curSymbol) renderChart(curSymbol);
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && $('view-f9').classList.contains('on')) Stocks.back();
    if (e.key === '/' && document.activeElement !== $('cmdIn')) { e.preventDefault(); $('cmdIn').focus(); }
  });
  let rzT; window.addEventListener('resize', () => {
    clearTimeout(rzT);
    rzT = setTimeout(() => {
      syncNavPad();
      if ($('view-f9').classList.contains('on') && chartBars.length) drawChart();
      if ($('view-discovery').classList.contains('on') && spotRows.length) renderHeatmap();
    }, 160);
  });
  window.addEventListener('orientationchange', () => setTimeout(syncNavPad, 250));
}

// 底部移动导航是共享组件，实测可达 ~210px，而共享 CSS 只留 132px → 盖住内容、F9 滑不到底。
// 动态量真实高度，用 important inline 覆盖，确保任何视图都能清空导航。
function syncNavPad() {
  const main = document.querySelector('.main'); if (!main) return;
  const nav = document.getElementById('mobNav');
  if (nav && getComputedStyle(nav).display !== 'none' && nav.offsetHeight > 0) {
    main.style.setProperty('padding-bottom', (nav.offsetHeight + 20) + 'px', 'important');
  } else {
    main.style.removeProperty('padding-bottom');
  }
}

async function init() {
  initUserWatchlist();
  wire();
  document.body.classList.add('on-discovery'); // 初始即导览页
  // 移动导航异步注入，多打几拍确保留白补足
  [0, 200, 600, 1200].forEach(t => setTimeout(syncNavPad, t));
  renderSession(); setInterval(renderSession, 1000);
  loadHl(); loadEtfFlow(); loadMacro(); loadTrending(); loadMarketNews();
  // 先认路由再拉观察池：/stocks/robinhood 和 /stocks/kol 的内容跟美股观察池无关，
  // 原来排在 await loadSpot() 后面，Robinhood 页要白等十几批 Yahoo 才开始请求自己的数据。
  const path = (location.pathname || '/').replace(/^\/(?:en|zh)(?=\/|$)/, '');
  const pathPart = decodeURIComponent(path.match(/^\/stocks\/([^/]+)\/?$/)?.[1] || '');
  const pathView = /^(?:robinhood|rh)$/i.test(pathPart) ? 'rh' : /^kol$/i.test(pathPart) ? 'kol' : '';
  const pathSym = pathPart && !pathView ? normSym(pathPart) : '';
  const urlSym = pathSym || normSym(new URLSearchParams(location.search).get('s'));
  { const v = pathView || new URLSearchParams(location.search).get('view'); if (v === 'rh') openRh(); else if (v === 'kol') Stocks.view('kol'); }
  await loadSpot(); // 财报周在 loadSpot 内部已按两个批次各调一次，这里不再重复
  if (urlSym) { if (!spotRows.find(r => r.sym === urlSym && r.price != null)) await fetchSymbolYahoo(urlSym); openF9(urlSym); }
  setInterval(loadMacro, 120000);
  setInterval(() => { if ($('view-discovery').classList.contains('on')) loadSpot(); }, 60000);
  setInterval(loadTrending, 600000);
  setInterval(loadEtfFlow, 300000);
  setInterval(loadMarketNews, 300000);
  setInterval(() => { hlCoins = []; loadHl(); }, 120000);
  setInterval(paintAllDataTs, 30000);
  window.addEventListener('ru7-theme-change', () => { if (chartBars.length) drawChart(); });
}

// 语言一换，中文数据（新闻/LLM 研判）要重新拉，缓存先清掉
document.addEventListener('ru7:langchange', () => {
  for (const k of Object.keys(newsCache)) delete newsCache[k];
  try { if (curSymbol) loadNews(curSymbol); } catch (e) {}
  try { loadMarketNews && loadMarketNews(); } catch (e) {}
  try { renderRhBrief(); } catch (e) {}
  try { renderBoards(); } catch (e) {}
  try { renderRhBoards(); } catch (e) {}
});

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
