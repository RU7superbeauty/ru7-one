// Vercel serverless: proxy Google News RSS → JSON
// GET /api/news?q=加密货币&n=5&maxAgeH=48&when=1d
import { fetchGoogleNews, filterSortNews } from './_google-news-rss.js';

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cache-Control', 's-maxage=180, stale-while-revalidate=600');
  try {
    const lang = (req.query.lang || 'zh').toString() === 'en' ? 'en' : 'zh';
    const query = (req.query.q || (lang === 'en' ? 'crypto bitcoin' : '加密货币 比特币')).toString();
    const limit = Math.min(+(req.query.n || 5), 10);
    const maxAgeH = Math.min(Math.max(+(req.query.maxAgeH || 48), 6), 168);
    const when = (req.query.when || '1d').toString().replace(/[^0-9a-z]/gi, '') || '1d';

    // An English reader gets English-language sources, not zh headlines they cannot read.
    const locale = lang === 'en' ? { hl: 'en-US', gl: 'US', ceid: 'US:en' } : {};
    const raw = await fetchGoogleNews(query, { when, limit: limit + 4, ...locale });
    const items = filterSortNews(raw, { maxAgeHours: maxAgeH, limit });

    res.status(200).json({ items, ts: Date.now() });
  } catch (err) {
    res.status(500).json({ error: err.message, items: [] });
  }
}
