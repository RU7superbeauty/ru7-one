// Vercel serverless: 合约主动买卖净额（Taker buy − Taker sell）
// GET /api/netflow
//
// 注意口径：这不是交易所资金流，是永续合约上的主动成交方向差额。
// 原来用 interval=1d&limit=1，等于「UTC 0 点以来」——每天北京时间 08:00 整张榜归零，
// 之后一两个小时的数字没有意义。改成 4h × 6 根滚动求和 = 真正的近 24 小时。
import { getTradFiSet } from "./_tradfi.js";

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cache-Control', 's-maxage=30, stale-while-revalidate=60');
  try {
    const tickerRes = await fetch('https://fapi.binance.com/fapi/v1/ticker/24hr', {
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' },
      signal: AbortSignal.timeout(8000),
    });
    const tradfi = await getTradFiSet();// 服务端剔代币化股票/商品
    const tickers = await tickerRes.json();
    if (!Array.isArray(tickers)) throw new Error('Binance ticker returned: ' + JSON.stringify(tickers).slice(0, 200));
    const usdt = tickers
      .filter(t => t.symbol?.endsWith("USDT") && !t.symbol.includes("_") && !tradfi.has(t.symbol))
      .sort((a, b) => (+b.quoteVolume) - (+a.quoteVolume))
      .slice(0, 150);

    const BATCH = 50;
    const allResults = [];
    for (let i = 0; i < usdt.length; i += BATCH) {
      const batch = usdt.slice(i, i + BATCH);
      const results = await Promise.allSettled(
        batch.map(async (t) => {
          const ctrl = AbortSignal.timeout ? AbortSignal.timeout(5000) : undefined;
          const r = await fetch(
            `https://fapi.binance.com/fapi/v1/klines?symbol=${t.symbol}&interval=4h&limit=7`,
            { signal: ctrl }
          );
          const klines = await r.json();
          if (!Array.isArray(klines) || !klines.length) return null;
          // 末尾那根是进行中的 4h，丢掉，取之前 6 根 = 滚动 24h
          const closed = klines.slice(0, -1).slice(-6);
          if (!closed.length) return null;
          let quoteVol = 0, takerBuyVol = 0;
          for (const k of closed) { quoteVol += +k[7] || 0; takerBuyVol += +k[10] || 0; }
          const netFlow = 2 * takerBuyVol - quoteVol;
          const netFlowPct = quoteVol > 0 ? (netFlow / quoteVol) * 100 : 0;
          return {
            symbol: t.symbol.replace('USDT', ''),
            netFlow,
            netFlowPct,
            quoteVol,
            chg: +(t.priceChangePercent || 0),
          };
        })
      );
      for (const r of results) allResults.push(r);
    }

    const symbols = allResults
      .filter(r => r.status === 'fulfilled' && r.value)
      .map(r => r.value);

    res.status(200).json({ symbols, ts: Date.now(), window: '24h-rolling' });
  } catch (err) {
    res.setHeader('Cache-Control', 'no-store');
    res.status(500).json({ error: err.message, symbols: [] });
  }
}
