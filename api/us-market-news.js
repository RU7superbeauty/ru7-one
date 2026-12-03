// 美股市场快讯 — Finnhub（分钟级）+ Google News RSS（多源合并、按时间排序）
// GET /api/us-market-news?n=10&maxAgeH=48

import { fetchGoogleNews, dedupeNewsItems, filterSortNews } from './_google-news-rss.js';

const FH_BASE = 'https://finnhub.io/api/v1';
const MARKET_KW =
  /stock|market|nasdaq|s&p|dow jones|fed|federal reserve|earnings|nvidia|apple|microsoft|tariff|inflation|gdp|pce|treasury|wall street|chip|semiconductor|ipo|sec |fomc|美股|标普|纳斯达克|美联储|财报|英伟达|关税|通胀|华尔街/i;

async function fetchFinnhubMarket(key, limit = 15) {
  const url = `${FH_BASE}/news?category=general&token=${key}`;
  const r = await fetch(url, { signal: AbortSignal.timeout(12000) });
  if (!r.ok) throw new Error(`Finnhub HTTP ${r.status}`);
  const rows = await r.json();
  if (!Array.isArray(rows)) return [];
  return rows
    .filter((x) => MARKET_KW.test(`${x.headline || ''} ${x.summary || ''}`))
    .slice(0, limit)
    .map((x) => ({
      title: x.headline,
      link: x.url,
      pubDate: new Date(x.datetime * 1000).toUTCString(),
      source: x.source || 'Finnhub',
      ts: x.datetime * 1000,
      via: 'finnhub',
    }));
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cache-Control', 's-maxage=120, stale-while-revalidate=300');

  const limit = Math.min(+(req.query?.n || 10), 15);
  const lang = (req.query?.lang || 'zh').toString() === 'en' ? 'en' : 'zh';
  const maxAgeH = Math.min(Math.max(+(req.query?.maxAgeH || 48), 6), 168);
  const fhKey = process.env.FINNHUB_API_KEY;
  const sources = [];

  try {
    const tasks = [
      fetchGoogleNews('stock market OR "S&P 500" OR Nasdaq OR NVDA', {
        when: '1d',
        hl: 'en-US',
        gl: 'US',
        ceid: 'US:en',
        limit: 10,
      }).then((v) => { sources.push('google-en'); return v; }),
    ];
    if (lang !== 'en') {
      tasks.push(
        fetchGoogleNews('美股 标普500 纳斯达克 美联储', { when: '1d', limit: 8 }).then((v) => {
          sources.push('google-zh');
          return v;
        }),
      );
    }
    if (fhKey) {
      tasks.push(
        fetchFinnhubMarket(fhKey, 20).then((v) => {
          if (v.length) sources.push('finnhub');
          return v;
        }),
      );
    }

    const parts = await Promise.allSettled(tasks);
    let merged = [];
    for (const p of parts) {
      if (p.status === 'fulfilled') merged.push(...p.value);
    }

    merged = filterSortNews(dedupeNewsItems(merged), { maxAgeHours: maxAgeH, limit });

    res.status(200).json({
      ok: true,
      items: merged,
      count: merged.length,
      sources: [...new Set(sources)],
      maxAgeHours: maxAgeH,
      ts: Date.now(),
    });
  } catch (e) {
    res.setHeader('Cache-Control', 'no-store');
    res.status(502).json({ ok: false, error: e.message, items: [] });
  }
}
