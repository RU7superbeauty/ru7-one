// US equity retail-attention / 热议榜 — Apewisdom (free, no key)
// GET /api/stock-trending   → Reddit/WSB mention ranking + Δrank + sentiment
//
// Upstream: https://apewisdom.io/api/v1.0/filter/all-stocks/page/1
//   results[].{ticker,name,mentions,upvotes,rank,mentions_24h_ago,rank_24h_ago,sentiment}
//   sentiment ~ 0..1 (0.5 neutral). rank: 1 = most mentioned.

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  try {
    const r = await fetch('https://apewisdom.io/api/v1.0/filter/all-stocks/page/1', {
      headers: { 'User-Agent': 'ru7dashboard/1.0' },
      signal: AbortSignal.timeout(12000),
    });
    if (!r.ok) throw new Error('apewisdom HTTP ' + r.status);
    const data = await r.json();
    const raw = Array.isArray(data?.results) ? data.results : [];

    const list = raw
      .map((x) => {
        const rank = x.rank != null ? +x.rank : null;
        const rankPrev = x.rank_24h_ago != null ? +x.rank_24h_ago : null;
        const mentions = x.mentions != null ? +x.mentions : 0;
        const mentionsPrev = x.mentions_24h_ago != null ? +x.mentions_24h_ago : null;
        // rankDelta > 0 means it climbed (热搜上升)
        const rankDelta = rank != null && rankPrev != null ? rankPrev - rank : null;
        const sentiment = x.sentiment != null ? +x.sentiment : null;
        return {
          ticker: (x.ticker || '').toUpperCase(),
          name: x.name || '',
          mentions,
          mentionsChange: mentionsPrev != null ? mentions - mentionsPrev : null,
          rank,
          rankDelta,
          sentiment, // 0..1, >0.5 偏多
          upvotes: x.upvotes != null ? +x.upvotes : null,
        };
      })
      .filter((x) => x.ticker)
      .slice(0, 30);

    res.setHeader('Cache-Control', 'public, s-maxage=600, stale-while-revalidate=1800');
    res.status(200).json({ ok: true, ts: Date.now(), source: 'apewisdom', list });
  } catch (err) {
    res.setHeader('Cache-Control', 'no-store');
    res.status(502).json({ ok: false, error: err.message, list: [] });
  }
}
