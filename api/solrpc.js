// Vercel: Solana JSON-RPC passthrough (holders page: getTokenLargestAccounts / getTokenSupply).
// POST /api/solrpc  body = JSON-RPC request. Only read-only token methods are allowed.
// Public mainnet RPC rate-limits by IP and is unreachable from mainland China; proxying keeps it usable.
const RPC = process.env.SOLANA_RPC_URL || 'https://api.mainnet-beta.solana.com';
const ALLOW = new Set(['getTokenLargestAccounts', 'getTokenSupply', 'getTokenAccountBalance', 'getAccountInfo', 'getHealth']);

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  const body = req.body || {};
  if (!ALLOW.has(body.method)) return res.status(400).json({ error: 'method not allowed', method: body.method });
  try {
    const r = await fetch(RPC, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(12000) });
    const text = await r.text();
    res.setHeader('Cache-Control', r.ok ? 's-maxage=30, stale-while-revalidate=60' : 'no-store');
    res.setHeader('Content-Type', 'application/json');
    return res.status(r.status).send(text);
  } catch (e) {
    res.setHeader('Cache-Control', 'no-store');
    return res.status(502).json({ error: e.message });
  }
}
