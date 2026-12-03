export const config = { maxDuration: 30 };

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.status(200).end();

  // GET = leaderboard proxy (top 200 TRADERS by volume, not vaults)
  if (req.method === 'GET') {
    try {
      const r = await fetch('https://stats-data.hyperliquid.xyz/Mainnet/leaderboard', {
        signal: AbortSignal.timeout(15000),
      });
      if (!r.ok) throw new Error('upstream ' + r.status);
      const raw = await r.json();
      const allRows = Array.isArray(raw) ? raw[0]?.leaderboardRows || [] : raw.leaderboardRows || [];
      // Extract allTime stats and sort by VOLUME (not accountValue — top acctVal are vaults with 0 positions)
      allRows.forEach(r => {
        const at = (r.windowPerformances || []).find(p => p[0] === 'allTime');
        r._vol = at ? +(at[1].vlm || 0) : 0;
        r._pnl = at ? +(at[1].pnl || 0) : 0;
      });
      allRows.sort((a, b) => b._vol - a._vol);
      const top = allRows.slice(0, 200).map(r => ({
        a: r.ethAddress,
        v: r.accountValue,
        n: r.displayName || '',
        p: Math.round(r._pnl),
        vol: Math.round(r._vol),
      }));
      res.setHeader('Cache-Control', 's-maxage=300, stale-while-revalidate=600');
      res.setHeader('Content-Type', 'application/json');
      res.status(200).json(top);
    } catch (err) {
      res.setHeader('Cache-Control', 'no-store');
      res.status(502).json({ error: err.message });
    }
    return;
  }

  // POST = HL info API proxy
  if (req.method !== 'POST') return res.status(405).json({ error: 'GET or POST' });

  try {
    const r = await fetch('https://api.hyperliquid.xyz/info', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(req.body),
      signal: AbortSignal.timeout(25000),
    });
    const data = await r.text();
    res.setHeader('Cache-Control', 's-maxage=10, stale-while-revalidate=20');
    res.setHeader('Content-Type', 'application/json');
    res.status(r.status).send(data);
  } catch (err) {
    res.setHeader('Cache-Control', 'no-store');
    res.status(502).json({ error: err.message });
  }
}
