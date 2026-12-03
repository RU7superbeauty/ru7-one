// Vercel: Fear & Greed proxy (alternative.me) — the last market feed the browser used to hit directly.
// GET /api/fng            → passthrough of https://api.alternative.me/fng/ ({ data:[{value, value_classification, timestamp}] })
// GET /api/fng?limit=30   → history (used nowhere yet; capped at 90)
export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  const limit = Math.min(90, Math.max(1, +(req.query?.limit || 1)));
  try {
    const r = await fetch(`https://api.alternative.me/fng/?limit=${limit}`, {
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; ru7dashboard/1.0)', Accept: 'application/json' },
      signal: AbortSignal.timeout(8000),
    });
    if (!r.ok) throw new Error(`alternative.me HTTP ${r.status}`);
    const j = await r.json();
    if (!j?.data?.length) throw new Error('empty fng payload');
    res.setHeader('Cache-Control', 's-maxage=300, stale-while-revalidate=900');
    return res.status(200).json(j);
  } catch (e) {
    res.setHeader('Cache-Control', 'no-store');
    return res.status(502).json({ error: e.message, data: [] });
  }
}
