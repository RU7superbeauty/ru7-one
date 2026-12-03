// Vercel serverless: Korean exchange proxy — Upbit + Bithumb (CORS workaround)
// Usage:
//   GET /api/kr-exchange?s=upbit         → full Upbit market list (is_details)
//   GET /api/kr-exchange?s=bithumb       → full Bithumb ALL_KRW ticker
//   GET /api/kr-exchange?s=upbit-price   → { btcKrw } (for Korean premium calc)
export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  const source = req.query.s || 'upbit';

  try {
    if (source === 'upbit-price') {
      const r = await fetch('https://api.upbit.com/v1/ticker?markets=KRW-BTC', {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(8000),
      });
      if (!r.ok) throw new Error(`upbit HTTP ${r.status}`);
      const arr = await r.json();
      const btcKrw = Array.isArray(arr) && arr[0] ? +arr[0].trade_price || 0 : 0;
      res.setHeader('Cache-Control', 's-maxage=30, stale-while-revalidate=60');
      return res.status(200).json({ btcKrw, ts: Date.now() });
    }

    const endpoints = {
      upbit:   'https://api.upbit.com/v1/market/all?is_details=true',
      bithumb: 'https://api.bithumb.com/public/ticker/ALL_KRW',
    };
    const url = endpoints[source];
    if (!url) {
      return res.status(400).json({ error: 'Unknown source. Use ?s=upbit | bithumb | upbit-price' });
    }

    const r = await fetch(url, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(8000),
    });
    const data = await r.json();
    res.setHeader('Cache-Control', 's-maxage=300, stale-while-revalidate=600');
    res.status(200).json(data);
  } catch (err) {
    res.setHeader('Cache-Control', 'no-store');
    res.status(500).json({ error: err.message });
  }
}
