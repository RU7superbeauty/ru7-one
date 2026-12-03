// GET /api/finra-short?symbol=MRVL — FINRA equity short interest (free)
import { fetchShortInterest } from './_finra-short.js';

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cache-Control', 's-maxage=3600, stale-while-revalidate=7200');
  const symbol = (req.query?.symbol || '').toString().toUpperCase().replace(/[^A-Z.^-]/g, '');
  if (!symbol) {
    res.status(400).json({ ok: false, error: 'missing symbol' });
    return;
  }
  try {
    const data = await fetchShortInterest(symbol);
    res.status(200).json(data);
  } catch (e) {
    res.setHeader('Cache-Control', 'no-store');
    res.status(502).json({ ok: false, symbol, error: e.message });
  }
}
