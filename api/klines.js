// Vercel serverless: proxy Binance klines (FAPI + Alpha; geo-blocked in CN)
//   /api/klines?symbol=BTCUSDT&interval=1h&limit=24                — Futures
//   /api/klines?market=spot&symbol=BTCUSDT&interval=1h&limit=24    — Spot
//   /api/klines?market=alpha&symbol=ALPHA_772USDT&interval=1h&limit=2 — Binance Alpha on-chain
//   /api/klines?symbols=BTC,ETH,SOL&interval=1h&limit=24           — Batch，最多 40 个，
//                                                                    返回 {data:{SYM:[closes]}, vols:{SYM:[quoteVol]}}
const FAPI = 'https://fapi.binance.com';
const SAPI = 'https://api.binance.com';
const ALPHA_BASE = 'https://www.binance.com';
const UA = 'Mozilla/5.0 (compatible; ru7dashboard/1.0)';

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cache-Control', 's-maxage=120, stale-while-revalidate=240');

  const interval = req.query.interval || '1h';
  const limit = Math.min(+(req.query.limit || 24), 200);
  const market = (req.query.market || 'futures').toLowerCase();

  try {
    // Batch mode: ?symbols=BTC,ETH,SOL (futures close-prices, no market switch)
    const symbolsParam = req.query.symbols;
    if (symbolsParam) {
      const syms = symbolsParam.split(',').map(s => s.trim().toUpperCase()).filter(Boolean).slice(0, 40);
      const results = await Promise.allSettled(
        syms.map(async sym => {
          const pair = sym.endsWith('USDT') ? sym : sym + 'USDT';
          const r = await fetch(`${FAPI}/fapi/v1/klines?symbol=${pair}&interval=${interval}&limit=${limit}`, {
            headers: { 'User-Agent': UA },
            signal: AbortSignal.timeout(6000),
          });
          const d = await r.json();
          if (!Array.isArray(d)) return null;
          return {
            sym: sym.replace('USDT', ''),
            closes: d.map(k => +k[4]),
            // k[7] = quote asset volume，量比/放量不涨筛选要用
            vols: d.map(k => +k[7]),
          };
        })
      );
      const data = {};   // { SYM: [closes] } — 保持向后兼容
      const vols = {};   // { SYM: [quoteVolumes] }
      for (const r of results) {
        if (r.status === 'fulfilled' && r.value) {
          data[r.value.sym] = r.value.closes;
          vols[r.value.sym] = r.value.vols;
        }
      }
      return res.status(200).json({ data, vols, ts: Date.now() });
    }

    // Single mode
    const symbol = (req.query.symbol || 'BTCUSDT').toUpperCase();
    let url;
    if (market === 'alpha') {
      // Binance Alpha on-chain klines. Symbol format: ALPHA_{alphaId}USDT (e.g. ALPHA_772USDT).
      // Response is wrapped: {code, message, data:[...klines], success}. K-line shape is
      // identical to Binance Futures (12 fields, ms timestamps). We unwrap here so the
      // browser receives a plain array — consistent with futures/spot modes.
      url = `${ALPHA_BASE}/bapi/defi/v1/public/alpha-trade/klines?symbol=${encodeURIComponent(symbol)}&interval=${encodeURIComponent(interval)}&limit=${limit}`;
      const r = await fetch(url, {
        headers: { 'User-Agent': UA, 'Accept': 'application/json' },
        signal: AbortSignal.timeout(8000),
      });
      const d = await r.json();
      if (d && d.code === '000000' && Array.isArray(d.data)) return res.status(200).json(d.data);
      return res.status(502).json({ error: d?.message || 'alpha klines empty', raw: d });
    } else if (market === 'spot') {
      url = `${SAPI}/api/v3/klines?symbol=${symbol}&interval=${interval}&limit=${limit}`;
    } else {
      url = `${FAPI}/fapi/v1/klines?symbol=${symbol}&interval=${interval}&limit=${limit}`;
    }
    const r = await fetch(url, {
      headers: { 'User-Agent': UA },
      signal: AbortSignal.timeout(8000),
    });
    const d = await r.json();
    return res.status(200).json(d);
  } catch (err) {
    res.setHeader('Cache-Control', 's-maxage=30, stale-while-revalidate=60');
    return res.status(502).json({ error: err.message });
  }
}
