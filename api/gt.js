export default async function handler(req, res) {
  const { chain, addr, pool, mode, tf, agg, limit } = req.query;
  try {
    let url;
    if (mode === 'ohlcv') {
      if (!chain || !pool) {
        return res.status(400).json({ error: 'chain and pool required for ohlcv' });
      }
      const timeframe = ['minute', 'hour', 'day'].includes(tf) ? tf : 'hour';
      const aggregate = Math.max(1, Math.min(+(agg || 1), 12));
      const lim = Math.max(1, Math.min(+(limit || 2), 200));
      url = `https://api.geckoterminal.com/api/v2/networks/${encodeURIComponent(chain)}/pools/${encodeURIComponent(pool)}/ohlcv/${timeframe}?aggregate=${aggregate}&limit=${lim}`;
    } else {
      if (!chain || !addr) {
        return res.status(400).json({ error: 'chain and addr required' });
      }
      url = `https://api.geckoterminal.com/api/v2/networks/${encodeURIComponent(chain)}/tokens/${encodeURIComponent(addr)}`;
    }
    const r = await fetch(url, {
      headers: { 'Accept': 'application/json' },
      signal: AbortSignal.timeout(8000)
    });
    const data = await r.json();
    res.setHeader('Cache-Control', 's-maxage=60, stale-while-revalidate=120');
    res.status(200).json(data);
  } catch (e) {
    res.status(502).json({ error: e.message });
  }
}
