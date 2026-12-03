// Vercel: Aster DEX 永续市场情绪 — OI / 资金费 / 成交 / 涨跌（Binance 风格公开接口，无需 key）
// GET /api/aster → { ok, ts, totals:{oiUsd, vol24h, nSymbols, posFundingShare, avgFunding8h}, oiTop:[...], tradfi:[...],
//                    funding:{ high:[...], low:[...] }, movers:{ up:[...], down:[...] }, crowded:[...] }
// 口径：openInterest 是逐个 symbol 的接口，只对 24h 成交额前 N 名拉（N=48，并发 8，权重远低于 2400/min 限额）。
// 传统资产永续（黄金/原油/美股/港股/ETF，USDT 或 USD1 结算）按 exchangeInfo.symbolType===1 识别，单独归入 tradfi。
const BASE = 'https://fapi.asterdex.com';
const UA = { 'User-Agent': 'Mozilla/5.0 (compatible; ru7dashboard/1.0)', Accept: 'application/json' };
const TOP_N = 48;

async function j(path, ms = 10000) {
  const r = await fetch(`${BASE}${path}`, { headers: UA, signal: AbortSignal.timeout(ms) });
  if (!r.ok) throw new Error(`aster ${path.split('?')[0]} HTTP ${r.status}`);
  return r.json();
}
async function mapLimit(items, limit, fn) {
  const out = new Array(items.length); let i = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => { while (i < items.length) { const k = i++; try { out[k] = await fn(items[k], k); } catch { out[k] = null; } } }));
  return out;
}
const baseOf = s => s.replace(/(USDT|USD1|U)$/, '');
let lastGood = null;
// exchangeInfo (~800KB) 每小时拉一次：symbolType 1 = 股票/商品/ETF 等传统资产永续（含 XAUUSDT 这种 USDT 结算的黄金），0 = 加密
let _info = { ts: 0, tradfi: new Map() };
async function tradfiMap() {
  if (Date.now() - _info.ts < 3600000 && _info.tradfi.size) return _info.tradfi;
  try {
    const x = await j('/fapi/v1/exchangeInfo', 15000);
    const m = new Map();
    for (const sym of x.symbols || []) if (sym.symbolType === 1) m.set(sym.symbol, { name: sym.name || (sym.tags || [])[0] || '', kind: (sym.underlyingSubType || []).find(t => /STOCK|Commodities|ETF|Index|Forex/i.test(t)) || 'RWA', channel: sym.channel || '' });
    if (m.size) _info = { ts: Date.now(), tradfi: m };
  } catch {}
  return _info.tradfi;
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  try {
    const [tickers, prem, tf] = await Promise.all([j('/fapi/v1/ticker/24hr'), j('/fapi/v1/premiumIndex'), tradfiMap()]);
    const fr = new Map(prem.map(p => [p.symbol, { funding: +p.lastFundingRate, mark: +p.markPrice, next: +p.nextFundingTime }]));
    const isTradfi = sym => tf.size ? tf.has(sym) : /USD1$/.test(sym); // 拿不到 exchangeInfo 时退回结算币猜测
    const rows = tickers
      .filter(t => /(USDT|USD1)$/.test(t.symbol) && +t.quoteVolume > 0)
      .map(t => ({ symbol: t.symbol, coin: baseOf(t.symbol), tradfi: isTradfi(t.symbol), name: tf.get(t.symbol)?.name || '', kind: tf.get(t.symbol)?.kind || '', price: +t.lastPrice, chg: +t.priceChangePercent, vol: +t.quoteVolume, trades: +t.count, funding: fr.get(t.symbol)?.funding ?? null, mark: fr.get(t.symbol)?.mark ?? +t.lastPrice }))
      .sort((a, b) => b.vol - a.vol);
    const top = rows.slice(0, TOP_N);
    const ois = await mapLimit(top, 8, async r => { const d = await j(`/fapi/v1/openInterest?symbol=${r.symbol}`, 6000); return +d.openInterest; });
    top.forEach((r, i) => { r.oi = ois[i] == null ? null : ois[i]; r.oiUsd = ois[i] == null ? null : ois[i] * (r.mark || r.price); r.oiVol = r.oiUsd && r.vol ? r.oiUsd / r.vol : null; });
    const dedupe = arr => { const m = new Map(); for (const r of arr) { const k = r.coin; if (!m.has(k) || (r.oiUsd || r.vol || 0) > (m.get(k).oiUsd || m.get(k).vol || 0)) m.set(k, r); } return [...m.values()]; };
    const withOi = dedupe(top.filter(r => r.oiUsd != null));
    const crypto = withOi.filter(r => !r.tradfi), tradfi = withOi.filter(r => r.tradfi);
    const fund = dedupe(rows.filter(r => r.funding != null && r.vol >= 1e6 && !r.tradfi));
    const pos = fund.filter(r => r.funding > 0).length;
    const avgF = fund.length ? fund.reduce((a, r) => a + r.funding, 0) / fund.length : null;
    const pick = r => ({ symbol: r.symbol, coin: r.coin, tradfi: r.tradfi, name: r.name || undefined, kind: r.kind || undefined, price: r.price, chg: +r.chg.toFixed(2), vol: Math.round(r.vol), oiUsd: r.oiUsd == null ? null : Math.round(r.oiUsd), oiVol: r.oiVol == null ? null : +r.oiVol.toFixed(2), funding8h: r.funding == null ? null : +(r.funding * 100).toFixed(4), fundingApr: r.funding == null ? null : +(r.funding * 3 * 365 * 100).toFixed(1) });
    const out = {
      ok: true, ts: Date.now(), source: 'asterdex fapi',
      totals: { nSymbols: rows.length, vol24h: Math.round(rows.reduce((a, r) => a + r.vol, 0)), oiUsd: Math.round(withOi.reduce((a, r) => a + r.oiUsd, 0)), oiCoverage: withOi.length, posFundingShare: fund.length ? +(pos / fund.length * 100).toFixed(1) : null, avgFunding8h: avgF == null ? null : +(avgF * 100).toFixed(4) },
      oiTop: [...crypto].sort((a, b) => b.oiUsd - a.oiUsd).slice(0, 8).map(pick),
      tradfi: [...tradfi].sort((a, b) => b.oiUsd - a.oiUsd).slice(0, 5).map(pick),
      crowded: [...crypto].filter(r => r.vol >= 2e6).sort((a, b) => b.oiVol - a.oiVol).slice(0, 5).map(pick),       // OI/成交 高 = 持仓沉、换手低 → 拥挤/囤仓
      funding: { high: [...fund].sort((a, b) => b.funding - a.funding).slice(0, 5).map(pick), low: [...fund].sort((a, b) => a.funding - b.funding).slice(0, 5).map(pick) },
      movers: { up: dedupe(rows.filter(r => !r.tradfi && r.vol >= 1e6)).sort((a, b) => b.chg - a.chg).slice(0, 5).map(pick), down: dedupe(rows.filter(r => !r.tradfi && r.vol >= 1e6)).sort((a, b) => a.chg - b.chg).slice(0, 5).map(pick) },
    };
    lastGood = out;
    res.setHeader('Cache-Control', 's-maxage=120, stale-while-revalidate=300');
    return res.status(200).json(out);
  } catch (e) {
    res.setHeader('Cache-Control', 'no-store');
    if (lastGood) return res.status(200).json({ ...lastGood, stale: true, staleError: e.message });
    return res.status(502).json({ ok: false, error: e.message });
  }
}
