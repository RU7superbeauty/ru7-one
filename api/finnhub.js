// Vercel: Finnhub proxy for US equities fundamentals (L1)
// GET /api/finnhub?symbol=MRVL
// GET /api/finnhub?symbol=AAPL&part=earnings|insider|recommendation|metrics|profile
// Requires env FINNHUB_API_KEY — https://finnhub.io/register

const BASE = 'https://finnhub.io/api/v1';
const UA = 'Mozilla/5.0 (compatible; ru7dashboard/1.0)';

async function fh(path, key) {
  const url = `${BASE}${path}${path.includes('?') ? '&' : '?'}token=${key}`;
  const r = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(12000) });
  if (!r.ok) throw new Error(`Finnhub HTTP ${r.status}`);
  return r.json();
}

function fromDate(days) {
  const d = new Date(Date.now() - days * 86400000);
  return d.toISOString().slice(0, 10);
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cache-Control', 's-maxage=300, stale-while-revalidate=600');

  const key = process.env.FINNHUB_API_KEY;
  const symbol = (req.query?.symbol || '').toString().toUpperCase().replace(/[^A-Z.^-]/g, '');
  if (!symbol) {
    res.status(400).json({ ok: false, error: 'missing symbol' });
    return;
  }
  if (!key) {
    res.status(200).json({
      ok: false,
      symbol,
      error: 'FINNHUB_API_KEY not configured',
      hint: 'Set FINNHUB_API_KEY in Vercel project env to enable earnings, insider, recommendations',
    });
    return;
  }

  const part = (req.query?.part || 'bundle').toString();

  try {
    if (part === 'profile') {
      const profile = await fh(`/stock/profile2?symbol=${encodeURIComponent(symbol)}`, key);
      res.status(200).json({ ok: true, symbol, profile });
      return;
    }
    if (part === 'earnings') {
      const earnings = await fh(`/stock/earnings?symbol=${encodeURIComponent(symbol)}`, key);
      res.status(200).json({ ok: true, symbol, earnings });
      return;
    }
    if (part === 'insider') {
      const insider = await fh(
        `/stock/insider-transactions?symbol=${encodeURIComponent(symbol)}&from=${fromDate(120)}`,
        key,
      );
      res.status(200).json({ ok: true, symbol, insider });
      return;
    }
    if (part === 'recommendation') {
      const recommendation = await fh(`/stock/recommendation?symbol=${encodeURIComponent(symbol)}`, key);
      res.status(200).json({ ok: true, symbol, recommendation });
      return;
    }
    if (part === 'metrics') {
      const metrics = await fh(`/stock/metric?symbol=${encodeURIComponent(symbol)}&metric=all`, key);
      res.status(200).json({ ok: true, symbol, metrics });
      return;
    }

    const [profileR, earningsR, insiderR, recR, metricsR] = await Promise.allSettled([
      fh(`/stock/profile2?symbol=${encodeURIComponent(symbol)}`, key),
      fh(`/stock/earnings?symbol=${encodeURIComponent(symbol)}`, key),
      fh(`/stock/insider-transactions?symbol=${encodeURIComponent(symbol)}&from=${fromDate(120)}`, key),
      fh(`/stock/recommendation?symbol=${encodeURIComponent(symbol)}`, key),
      fh(`/stock/metric?symbol=${encodeURIComponent(symbol)}&metric=all`, key),
    ]);

    const pick = (r) => (r.status === 'fulfilled' ? r.value : null);
    res.status(200).json({
      ok: true,
      symbol,
      ts: Date.now(),
      profile: pick(profileR),
      earnings: pick(earningsR),
      insider: pick(insiderR),
      recommendation: pick(recR),
      metrics: pick(metricsR),
    });
  } catch (e) {
    res.setHeader('Cache-Control', 'no-store');
    res.status(502).json({ ok: false, symbol, error: e.message });
  }
}
