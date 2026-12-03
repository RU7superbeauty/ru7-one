// Vercel serverless: proxy CoinGecko trending search
// GET /api/trending
export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cache-Control', 's-maxage=120, stale-while-revalidate=300');
  try {
    const r = await fetch('https://api.coingecko.com/api/v3/search/trending', {
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; RU7Dashboard/1.0)' },
      signal: AbortSignal.timeout(10000),
    });
    const data = await r.json();
    const coins = (data?.coins || []).slice(0, 15).map((c, i) => {
      const item = c.item || c;
      return {
        rank: i + 1,
        symbol: item.symbol,
        name: item.name,
        thumb: item.thumb || item.small,
        score: item.score,
        price_change_24h: item.data?.price_change_percentage_24h?.usd ?? null,
        market_cap_rank: item.market_cap_rank,
      };
    });
    res.status(200).json({ coins });
  } catch (err) {
    res.status(500).json({ error: err.message, coins: [] });
  }
}
