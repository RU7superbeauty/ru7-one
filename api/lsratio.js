// Vercel serverless: Binance Futures 多空比三件套 + Taker 买卖比（免 key 公开接口）
//
// GET /api/lsratio                       → 按 24h 成交额前 20 个加密 USDT 永续，每币 4 个口径的当前值 + 24h 前值
// GET /api/lsratio?symbol=BTC&period=1h&limit=48 → 单币 4 条时间序列（给图用）
//
// 四个口径（Binance 官方定义）：
//   global  = globalLongShortAccountRatio   全体账户：持多账户数 / 持空账户数（散户情绪）
//   topAcct = topLongShortAccountRatio      大户（前 20% 保证金余额）账户数口径
//   topPos  = topLongShortPositionRatio     大户持仓名义价值口径（最接近「聪明钱在哪边」）
//   taker   = takerlongshortRatio           主动买量 / 主动卖量
// 数据只保留最近 30 天；period ∈ 5m 15m 30m 1h 2h 4h 6h 12h 1d。
import { UA, topCryptoUsdt } from './_tradfi.js';

const FAPI = 'https://fapi.binance.com';
const KINDS = {
  global: 'globalLongShortAccountRatio',
  topAcct: 'topLongShortAccountRatio',
  topPos: 'topLongShortPositionRatio',
  taker: 'takerlongshortRatio',
};
const PERIODS = new Set(['5m', '15m', '30m', '1h', '2h', '4h', '6h', '12h', '1d']);

async function fetchKind(symbol, kind, period, limit) {
  const r = await fetch(`${FAPI}/futures/data/${KINDS[kind]}?symbol=${symbol}&period=${period}&limit=${limit}`, {
    headers: { 'User-Agent': UA },
    signal: AbortSignal.timeout(6000),
  });
  const d = await r.json();
  if (!Array.isArray(d)) throw new Error(`${kind} ${symbol}: ${JSON.stringify(d).slice(0, 120)}`);
  return d;
}

// 统一成 [ts, ratio, longShare]：taker 口径没有 long/short 账户占比，用 buy/(buy+sell) 当 longShare
function norm(kind, row) {
  if (kind === 'taker') {
    const b = +row.buyVol || 0, s = +row.sellVol || 0;
    return [+row.timestamp, +row.buySellRatio || (s > 0 ? b / s : 0), b + s > 0 ? b / (b + s) : null];
  }
  return [+row.timestamp, +row.longShortRatio || 0, row.longAccount != null ? +row.longAccount : null];
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  const q = req.query || {};
  const period = PERIODS.has(String(q.period)) ? String(q.period) : '1h';

  try {
    // ── 单币序列 ──
    if (q.symbol) {
      const sym = String(q.symbol).toUpperCase().replace(/USDT$/, '') + 'USDT';
      const limit = Math.min(500, Math.max(2, parseInt(q.limit, 10) || 48));
      const out = { symbol: sym.replace(/USDT$/, ''), period, series: {}, ts: Date.now() };
      const rs = await Promise.allSettled(Object.keys(KINDS).map(k => fetchKind(sym, k, period, limit)));
      Object.keys(KINDS).forEach((k, i) => {
        out.series[k] = rs[i].status === 'fulfilled' ? rs[i].value.map(r => norm(k, r)) : [];
      });
      res.setHeader('Cache-Control', 's-maxage=120, stale-while-revalidate=300');
      return res.status(200).json(out);
    }

    // ── 排行表：前 20 个加密币 × 4 口径，1h 粒度取 25 根 = 当前值 + 24h 前 ──
    const top = await topCryptoUsdt(Math.min(40, Math.max(5, parseInt(q.n, 10) || 20)));
    const limit = period === '1h' ? 25 : 2;
    const jobs = [];
    for (const t of top) for (const k of Object.keys(KINDS)) jobs.push({ sym: t.symbol, kind: k });
    const results = [];
    const BATCH = 40;
    for (let i = 0; i < jobs.length; i += BATCH) {
      const chunk = jobs.slice(i, i + BATCH);
      const rs = await Promise.allSettled(chunk.map(j => fetchKind(j.sym, j.kind, period, limit)));
      rs.forEach((r, idx) => results.push({ ...chunk[idx], rows: r.status === 'fulfilled' ? r.value : null }));
    }
    const bySym = new Map();
    for (const t of top) {
      bySym.set(t.symbol, {
        symbol: t.symbol.replace(/USDT$/, ''),
        price: +t.lastPrice || 0,
        chg: +t.priceChangePercent || 0,
        quoteVol: +t.quoteVolume || 0,
      });
    }
    for (const r of results) {
      const o = bySym.get(r.sym);
      if (!o) continue;
      if (!r.rows?.length) { o[r.kind] = null; continue; }
      const last = norm(r.kind, r.rows[r.rows.length - 1]);
      const first = norm(r.kind, r.rows[0]);
      o[r.kind] = {
        ratio: +last[1].toFixed(4),
        long: last[2] == null ? null : +last[2].toFixed(4),
        prev: +first[1].toFixed(4),              // 窗口起点（1h 粒度 = 24h 前）
        spark: r.rows.map(x => +norm(r.kind, x)[1].toFixed(3)),
      };
    }
    res.setHeader('Cache-Control', 's-maxage=120, stale-while-revalidate=300');
    res.status(200).json({ symbols: [...bySym.values()], period, ts: Date.now(), source: 'binance-futures' });
  } catch (err) {
    res.setHeader('Cache-Control', 'no-store');
    res.status(500).json({ error: err.message, symbols: [] });
  }
}
