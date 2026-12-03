// Vercel: CoinGecko read-only proxy for the browser (holders page).
// GET /api/cg?p=search&query=pepe
// GET /api/cg?p=coins/bitcoin&localization=false&tickers=false
// GET /api/cg?p=coins/ethereum/contract/0x...
// Why: api.coingecko.com is unreachable from mainland China and its free tier (~30 req/min) is counted per client IP;
// one edge with a 60s cache stops visitors tripping each other's limit. (Catch-all [...path] routing was unreliable
// under this project's vercel.json, hence the ?p= form.)
const BASE = 'https://api.coingecko.com/api/v3';
const ALLOW = /^(search|search\/trending|simple\/price|coins\/[a-z0-9-]+|coins\/[a-z0-9-]+\/contract\/0x[a-fA-F0-9]{40})$/;

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  const path = String(req.query?.p || '').replace(/^\/+|\/+$/g, '');
  if (!ALLOW.test(path)) return res.status(400).json({ error: 'path not allowed', path });
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(req.query || {})) if (k !== 'p' && k !== 'nc' && v != null) qs.set(k, String(v));
  const url = `${BASE}/${path}${qs.toString() ? '?' + qs : ''}`;
  try {
    const r = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 (compatible; ru7dashboard/1.0)', Accept: 'application/json' }, signal: AbortSignal.timeout(12000) });
    const text = await r.text();
    if (r.status === 429) { res.setHeader('Cache-Control', 'no-store'); return res.status(429).json({ error: 'coingecko_rate_limit', retryAfter: r.headers.get('retry-after') || '60' }); }
    res.setHeader('Cache-Control', r.ok ? 's-maxage=60, stale-while-revalidate=300' : 'no-store');
    res.setHeader('Content-Type', 'application/json');
    return res.status(r.status).send(text);
  } catch (e) {
    res.setHeader('Cache-Control', 'no-store');
    return res.status(502).json({ error: e.message });
  }
}
