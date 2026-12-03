// 本周财报日历 — 观察池内标的（Finnhub calendar）
// GET /api/us-earnings-week?symbols=NVDA,AAPL,...  （最多 120 个，逗号分隔）

const FH_BASE = 'https://finnhub.io/api/v1';

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cache-Control', 's-maxage=3600, stale-while-revalidate=7200');

  const key = process.env.FINNHUB_API_KEY;
  if (!key) {
    res.status(200).json({ ok: false, error: 'FINNHUB_API_KEY 未配置' });
    return;
  }

  const raw = (req.query?.symbols || '').toString();
  const symbols = [...new Set(raw.split(',').map((s) => s.trim().toUpperCase().replace(/[^A-Z.^-]/g, '')).filter(Boolean))].slice(0, 120);
  if (!symbols.length) {
    res.status(400).json({ ok: false, error: 'missing symbols' });
    return;
  }

  const symSet = new Set(symbols);
  const from = new Date().toISOString().slice(0, 10);
  const to = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);

  try {
    const url = `${FH_BASE}/calendar/earnings?from=${from}&to=${to}&token=${key}`;
    const r = await fetch(url, { signal: AbortSignal.timeout(15000) });
    if (!r.ok) throw new Error(`Finnhub HTTP ${r.status}`);
    const data = await r.json();
    const rows = (data?.earningsCalendar || [])
      .filter((e) => symSet.has(e.symbol))
      .map((e) => ({
        symbol: e.symbol,
        date: e.date,
        hour: e.hour,
        epsEstimate: e.epsEstimate,
        revenueEstimate: e.revenueEstimate,
        quarter: e.quarter,
        year: e.year,
      }))
      .sort((a, b) => String(a.date).localeCompare(String(b.date)) || a.symbol.localeCompare(b.symbol));

    res.status(200).json({
      ok: true,
      from,
      to,
      count: rows.length,
      earnings: rows,
      source: 'finnhub',
      ts: Date.now(),
    });
  } catch (e) {
    res.setHeader('Cache-Control', 'no-store');
    res.status(502).json({ ok: false, error: e.message });
  }
}
