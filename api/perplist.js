// Vercel serverless: 其他交易所 USDT 永续名单 + 最新价（免 key，5 个场所各一次调用）
// GET /api/perplist → { ts, venues: { bybit:{BASE:price}, okx:{...}, hl:{...}, aster:{...}, bitget:{...} } }
//
// 用途：首页「Alpha 待上合约」卡 —— Alpha 代币还没上币安合约，但已经上了 Bybit / OKX / Hyperliquid / Aster / Bitget
// 永续的，往往是币安合约上币的前置信号。带价格是为了前端做同名撞名剔除（偏差 8% 内才算同一个币，
// 做法同 api/ladder.js 的价格对照）。名单变化慢，边缘缓存 10 分钟。
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36';
const T = 12000;

async function getJ(url, init) {
  const r = await fetch(url, { headers: { 'User-Agent': UA, 'content-type': 'application/json' }, signal: AbortSignal.timeout(T), ...init });
  if (!r.ok) throw new Error(url.split('/')[2] + ' ' + r.status);
  return r.json();
}
const base = (s, suf = 'USDT') => (s && s.endsWith(suf) ? s.slice(0, -suf.length) : null);

const VENUES = {
  bybit: async () => {
    const d = await getJ('https://api.bybit.com/v5/market/tickers?category=linear');
    const out = {};
    for (const x of d?.result?.list || []) { const b = base(x.symbol); if (b && +x.lastPrice > 0) out[b.toUpperCase()] = +x.lastPrice; }
    return out;
  },
  okx: async () => {
    const d = await getJ('https://www.okx.com/api/v5/market/tickers?instType=SWAP');
    const out = {};
    for (const x of d?.data || []) { const m = /^(.+)-USDT-SWAP$/.exec(x.instId || ''); if (m && +x.last > 0) out[m[1].toUpperCase()] = +x.last; }
    return out;
  },
  hl: async () => {
    const d = await getJ('https://api.hyperliquid.xyz/info', { method: 'POST', body: JSON.stringify({ type: 'allMids' }) });
    const out = {};
    // 纯永续名是裸符号；"@n" 是现货、"#n" 是预测/建造者市场、"xyz:ABC" 是 HIP-3 传统资产
    for (const [k, v] of Object.entries(d || {})) { if (/^[A-Za-z0-9]+$/.test(k) && +v > 0) out[k.toUpperCase()] = +v; }
    return out;
  },
  aster: async () => {
    const d = await getJ('https://fapi.asterdex.com/fapi/v1/ticker/price');
    const out = {};
    for (const x of Array.isArray(d) ? d : []) { const b = base(x.symbol); if (b && +x.price > 0) out[b.toUpperCase()] = +x.price; }
    return out;
  },
  bitget: async () => {
    const d = await getJ('https://api.bitget.com/api/v2/mix/market/tickers?productType=USDT-FUTURES');
    const out = {};
    for (const x of d?.data || []) { const b = base(x.symbol); if (b && +x.lastPr > 0) out[b.toUpperCase()] = +x.lastPr; }
    return out;
  },
};

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  const names = Object.keys(VENUES);
  const rs = await Promise.allSettled(names.map(n => VENUES[n]()));
  const venues = {}, errors = {};
  names.forEach((n, i) => { if (rs[i].status === 'fulfilled') venues[n] = rs[i].value; else errors[n] = String(rs[i].reason?.message || rs[i].reason); });
  const okCount = Object.keys(venues).length;
  if (!okCount) { res.setHeader('Cache-Control', 'no-store'); return res.status(502).json({ error: 'all venues failed', errors }); }
  res.setHeader('Cache-Control', okCount === names.length ? 's-maxage=600, stale-while-revalidate=1200' : 's-maxage=120, stale-while-revalidate=300');
  res.status(200).json({ ts: Date.now(), venues, counts: Object.fromEntries(Object.entries(venues).map(([k, v]) => [k, Object.keys(v).length])), errors: okCount === names.length ? undefined : errors });
}
