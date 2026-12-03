// Google News RSS → JSON items (shared by /api/news and /api/us-market-news)

function decodeEntities(str) {
  return String(str || '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

export function parseGoogleRssXml(xml, limit = 10) {
  const items = [];
  const itemRegex = /<item>([\s\S]*?)<\/item>/g;
  let match;
  while ((match = itemRegex.exec(xml)) !== null && items.length < limit) {
    const block = match[1];
    const title = (block.match(/<title><!\[CDATA\[(.*?)\]\]><\/title>/) || block.match(/<title>(.*?)<\/title>/) || [])[1] || '';
    const link = (block.match(/<link>(.*?)<\/link>/) || block.match(/<link\/>\s*(https?:\/\/[^\s<]+)/) || [])[1] || '';
    const pubDate = (block.match(/<pubDate>(.*?)<\/pubDate>/) || [])[1] || '';
    const source = (block.match(/<source[^>]*>(.*?)<\/source>/) || [])[1] || '';
    if (title) {
      items.push({
        title: decodeEntities(title),
        link,
        pubDate,
        source: decodeEntities(source),
        ts: Date.parse(pubDate) || 0,
      });
    }
  }
  return items;
}

/** @param {string} query  search terms (when:1d appended if when set) */
export async function fetchGoogleNews(query, { when = '1d', hl = 'zh-CN', gl = 'CN', ceid = 'CN:zh-Hans', limit = 8 } = {}) {
  const q = when ? `${query} when:${when}` : query;
  const url = `https://news.google.com/rss/search?q=${encodeURIComponent(q)}&hl=${encodeURIComponent(hl)}&gl=${encodeURIComponent(gl)}&ceid=${encodeURIComponent(ceid)}`;
  const r = await fetch(url, {
    headers: { 'User-Agent': 'Mozilla/5.0 (compatible; RU7Dashboard/1.0)' },
    signal: AbortSignal.timeout(12000),
  });
  if (!r.ok) throw new Error(`Google News HTTP ${r.status}`);
  const xml = await r.text();
  return parseGoogleRssXml(xml, limit);
}

export function dedupeNewsItems(items) {
  const seen = new Set();
  return items.filter((it) => {
    const k = (it.title || '').replace(/\s*[-–|｜].*$/, '').replace(/\s+/g, ' ').trim().slice(0, 48).toLowerCase();
    if (!k || seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

// 不是新闻的模板页标题（CMC/CoinGecko 币价页、Yahoo/CNN/stocktwits 报价页、TradingView 财务指标页）
export const JUNK_TITLE_RE = /币价[，,]\s*图表|价格指数[、,]\s*实时图表|价格[、,]图表[、,]市值|Stock Quote Price and Forecast|Price,? Chart,? (?:and |& )?Market Cap|Live Price Chart|Price Today\b|Stock Price, Chart|Latest Stock Price|Stock Price, Analysis|Diluted shares outstanding|[–—-] (?:NASDAQ|NYSE|AMEX|OTC):[A-Z.]+\b/i;
export function filterSortNews(items, { maxAgeHours = 48, limit = 12 } = {}) {
  const cutoff = Date.now() - maxAgeHours * 3600000;
  return items
    .map((it) => ({ ...it, ts: it.ts || Date.parse(it.pubDate) || 0 }))
    .filter((it) => it.ts >= cutoff && !JUNK_TITLE_RE.test(String(it.title || '')))
    .sort((a, b) => b.ts - a.ts)
    .slice(0, limit);
}
