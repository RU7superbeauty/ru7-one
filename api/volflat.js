// Vercel serverless: 「放量不涨」筛选器 —— 量能异常放大但价格滞涨 = 蓄势
//
// GET /api/volflat
//   ?win=4      近端窗口小时数（默认 4）
//   ?base=20    基准窗口小时数（默认 20，用来算平均每小时成交额）
//   ?min=1.6    量比门槛（默认 1.6）
//   ?flat=2     「不涨」判定：窗口内涨跌幅绝对值 ≤ 2%
//   ?top=100    参与筛选的币种数（按 24h 成交额排序，默认 100，上限 150）
//
// 口径：量比 = 近 win 小时成交额 / (基准 base 小时的每小时均额 × win)
//      涨跌 = 近 win 小时的收盘价变化
// 只看加密标的 —— 代币化美股/商品永续（exchangeInfo.underlyingType != COIN）一律排除。
const FAPI = 'https://fapi.binance.com';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36';

let _eiCache = { ts: 0, set: null };
async function getTradFiSet() {
  if (_eiCache.set && Date.now() - _eiCache.ts < 3600_000) return _eiCache.set;
  try {
    const r = await fetch(`${FAPI}/fapi/v1/exchangeInfo`, {
      headers: { 'User-Agent': UA },
      signal: AbortSignal.timeout(8000),
    });
    const d = await r.json();
    if (!Array.isArray(d?.symbols)) return _eiCache.set || new Set();
    const set = new Set();
    for (const s of d.symbols) if (s.underlyingType && s.underlyingType !== 'COIN') set.add(s.symbol);
    if (set.size) _eiCache = { ts: Date.now(), set };
    return set;
  } catch {
    return _eiCache.set || new Set();
  }
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cache-Control', 's-maxage=180, stale-while-revalidate=360');

  const q = req.query || {};
  const WIN = Math.min(Math.max(+(q.win || 4), 1), 12);
  const BASE = Math.min(Math.max(+(q.base || 20), 6), 48);
  const MIN_RATIO = Math.max(+(q.min || 1.6), 1);
  const FLAT = Math.max(+(q.flat || 2), 0.1);
  const TOP = Math.min(Math.max(+(q.top || 100), 20), 150);
  const NEED = WIN + BASE; // 需要的已收盘小时数

  try {
    const [tickerRes, tradfi] = await Promise.all([
      fetch(`${FAPI}/fapi/v1/ticker/24hr`, {
        headers: { 'User-Agent': UA },
        signal: AbortSignal.timeout(8000),
      }),
      getTradFiSet(),
    ]);
    const tickers = await tickerRes.json();
    if (!Array.isArray(tickers)) throw new Error('Binance ticker returned: ' + JSON.stringify(tickers).slice(0, 200));

    const pool = tickers
      .filter(t => t.symbol?.endsWith('USDT') && !t.symbol.includes('_') && !tradfi.has(t.symbol))
      .sort((a, b) => (+b.quoteVolume) - (+a.quoteVolume))
      .slice(0, TOP);

    const BATCH = 50;
    const rows = [];
    for (let i = 0; i < pool.length; i += BATCH) {
      const batch = pool.slice(i, i + BATCH);
      const results = await Promise.allSettled(
        batch.map(async (t) => {
          const signal = AbortSignal.timeout ? AbortSignal.timeout(6000) : undefined;
          const r = await fetch(
            `${FAPI}/fapi/v1/klines?symbol=${t.symbol}&interval=1h&limit=${NEED + 1}`,
            { headers: { 'User-Agent': UA }, signal }
          );
          const k = await r.json();
          if (!Array.isArray(k) || k.length < NEED + 1) return null;
          // 最后一根是进行中的小时，丢掉，只用已收盘 K 线
          const closed = k.slice(0, -1).slice(-NEED);
          if (closed.length < NEED) return null;

          const recent = closed.slice(-WIN);
          const base = closed.slice(0, closed.length - WIN);
          const recentVol = recent.reduce((s, x) => s + (+x[7] || 0), 0);
          const baseVol = base.reduce((s, x) => s + (+x[7] || 0), 0);
          const expected = (baseVol / base.length) * WIN;
          if (!(expected > 0) || !(recentVol > 0)) return null;

          const volRatio = recentVol / expected;
          const openPx = +recent[0][1];
          const lastPx = +recent[recent.length - 1][4];
          if (!(openPx > 0)) return null;
          const chgWin = ((lastPx - openPx) / openPx) * 100;

          return {
            symbol: t.symbol.replace('USDT', ''),
            price: lastPx,
            volRatio: +volRatio.toFixed(2),
            chgWin: +chgWin.toFixed(2),
            chg24h: +(+t.priceChangePercent || 0).toFixed(2),
            volWin: Math.round(recentVol),
            vol24h: Math.round(+t.quoteVolume || 0),
            // accum = 放量不涨（蓄势）；up/down = 放量且已经走出方向，仅作对照
            signal: Math.abs(chgWin) <= FLAT ? 'accum' : (chgWin > 0 ? 'up' : 'down'),
          };
        })
      );
      for (const r of results) if (r.status === 'fulfilled' && r.value) rows.push(r.value);
    }

    const screened = rows.filter(r => r.volRatio >= MIN_RATIO).sort((a, b) => b.volRatio - a.volRatio);
    res.status(200).json({
      ts: Date.now(),
      params: { win: WIN, base: BASE, min: MIN_RATIO, flat: FLAT, top: TOP },
      scanned: rows.length,
      accum: screened.filter(r => r.signal === 'accum').slice(0, 20),
      moving: screened.filter(r => r.signal !== 'accum').slice(0, 10),
    });
  } catch (err) {
    res.setHeader('Cache-Control', 'no-store');
    res.status(500).json({ error: err.message, accum: [], moving: [] });
  }
}
