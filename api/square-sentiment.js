// Vercel: Binance Square 情绪 — 直接调广场的公开 hashtag 接口（无需浏览器/Worker/服务器），30 分钟边缘缓存。
// GET /api/square-sentiment → { timestamp, feed:{posts,uniqueCoins,botPct}, overall:{label,score,bull,bear}, coins:[...], method }
// 口径：
//   · 币种池 = 核心 6 币 + Binance 永续 24h 成交额前 10 + 涨幅前 6（成交 ≥ $20M，剔代币化股票），≤ 20 个
//   · 每个币拉 #TICKER 标签页「最新」20 帖：情绪用中英文词典打分（只算疑似真人帖），bot 用默认用户名 + 低浏览量识别
//   · 热度 = 发帖速度（最新 20 帖跨越的时间换算成 帖/小时）；mentions = 估算的 24h 帖数。官方 contentCount7days 不可靠，仅兜底
//   · 帖子自带 tendency=1（作者标看涨）额外 +1
const SQ = 'https://www.binance.com/bapi/composite/v4/friendly/pgc/content/queryByHashtag';
const UA = { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0 Safari/537.36', Accept: 'application/json', clienttype: 'web', lang: 'zh-CN' };
const CORE = ['BTC', 'ETH', 'BNB', 'SOL', 'XRP', 'DOGE'];
const BULL = ['做多', '看涨', '拉盘', '起飞', '暴涨', '翻倍', '抄底', '梭哈', '多单', '买入', '加仓', '突破', '利好', '反弹', '上涨', '拉升', '启动', '牛市', '底部', '入场', '建仓', '开多', '要涨', '新高', 'long', 'bullish', 'buy', 'moon', 'pump', 'breakout', 'reversal', 'bottom', 'accumulate', 'ath'];
const BEAR = ['做空', '看跌', '暴跌', '爆仓', '割肉', '跑路', '崩盘', '砸盘', '空单', '卖出', '减仓', '破位', '利空', '下跌', '瀑布', '熊市', '顶部', '清仓', '止损', '开空', '被套', '亏损', '腰斩', '归零', '出货', 'short', 'bearish', 'sell', 'dump', 'crash', 'liquidat', 'rug', 'scam', '诈骗', '骗局'];

function sentiment(text, tendency) {
  const t = String(text || '').toLowerCase(); let bull = 0, bear = 0;
  for (const w of BULL) if (t.includes(w)) bull++;
  for (const w of BEAR) if (t.includes(w)) bear++;
  if (+tendency === 1) bull++;
  return { score: bull - bear, bull, bear };
}
const isBotName = (name, user) => /^Square-Creator-[a-f0-9]+$/i.test(user || '') && (!name || name === user || /^Square-Creator-/i.test(name));

async function hashtagPosts(coin) {
  const r = await fetch(`${SQ}?hashtag=%23${encodeURIComponent(coin)}&pageIndex=1&pageSize=20&orderBy=LATEST`, { headers: UA, signal: AbortSignal.timeout(9000) });
  if (!r.ok) throw new Error(`square HTTP ${r.status}`);
  const j = await r.json();
  if (j?.code !== '000000') throw new Error(`square code ${j?.code}`);
  const fd = j.data?.feedData; const items = Array.isArray(fd) ? fd : Object.keys(fd || {}).filter(k => /^\d+$/.test(k)).map(k => fd[k]);
  const meta = j.data?.hashtag || {};
  const posts = items.map(v => ({ id: v.id, author: v.authorName || '', user: v.username || '', content: String(v.content || v.title || '').slice(0, 400), views: +v.viewCount || 0, likes: +v.likeCount || 0, date: v.date ? (+String(v.date).slice(0, 10)) * 1000 : null, tendency: v.tendency, verified: v.authorVerificationType === 1, link: v.webLink || `https://www.binance.com/zh-CN/square/post/${v.id}` }));
  // bot 二次判定：同一作者在样本里 ≥3 帖且均浏览 <200
  const byAuthor = {}; for (const p of posts) { const k = p.user || p.author; if (!k) continue; (byAuthor[k] ||= { n: 0, v: 0 }); byAuthor[k].n++; byAuthor[k].v += p.views; }
  for (const p of posts) { const a = byAuthor[p.user || p.author]; p.bot = isBotName(p.author, p.user) || (a && a.n >= 3 && a.v / a.n < 200); }
  return { posts, heat7d: +meta.contentCount7days || 0, contentCount: +meta.contentCount || 0 };
}

async function coinPool() {
  const pool = [...CORE];
  try {
    const r = await fetch(`${process.env.RU7_API_BASE || (process.env.VERCEL_URL ? 'https://' + process.env.VERCEL_URL : 'http://localhost:3000')}/api/binance`, { signal: AbortSignal.timeout(12000) }); const d = await r.json();
    const t = (d?.tickers || []).filter(x => x.symbol.endsWith('USDT') && !x.ut).map(x => ({ c: x.symbol.replace('USDT', '').replace(/^1000/, ''), vol: +x.quoteVolume, chg: +x.priceChangePercent }));
    for (const x of [...t].sort((a, b) => b.vol - a.vol).slice(0, 10)) if (!pool.includes(x.c)) pool.push(x.c);
    for (const x of t.filter(x => x.vol >= 2e7).sort((a, b) => b.chg - a.chg).slice(0, 6)) if (!pool.includes(x.c)) pool.push(x.c);
  } catch {}
  return pool.filter(c => /^[A-Z0-9]{2,12}$/.test(c)).slice(0, 20);
}
async function mapLimit(items, limit, fn) { const out = new Array(items.length); let i = 0; await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => { while (i < items.length) { const k = i++; try { out[k] = await fn(items[k]); } catch (e) { out[k] = { error: e.message }; } } })); return out; }
const label = s => (s > 0 ? 'BULLISH' : s < 0 ? 'BEARISH' : 'NEUTRAL');
let lastGood = null;

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  try {
    const pool = await coinPool();
    const got = await mapLimit(pool, 5, hashtagPosts);
    const coins = []; let allPosts = 0, allBots = 0, totBull = 0, totBear = 0, failed = [];
    pool.forEach((c, i) => {
      const g = got[i]; if (!g || g.error || !g.posts) { failed.push(c); return; }
      const human = g.posts.filter(p => !p.bot); let bull = 0, bear = 0, score = 0;
      for (const p of human) { const s = sentiment(p.content, p.tendency); score += s.score; if (s.score > 0) bull++; else if (s.score < 0) bear++; }
      const bots = g.posts.length - human.length; allPosts += g.posts.length; allBots += bots; totBull += bull; totBear += bear;
      const top = [...human].sort((a, b) => b.views - a.views)[0];
      const newest = g.posts.map(p => p.date).filter(Boolean); const span = newest.length > 1 ? (Math.max(...newest) - Math.min(...newest)) / 60000 : null; // 20 帖跨越的分钟数 → 越小越热
      // 热度 = 发帖速度：样本 20 帖跨越的时间 → 帖/小时（官方 contentCount7days 对多数标签不可靠，仅作兜底）
      const perHour = span != null && span > 0 ? +(g.posts.length / (span / 60)).toFixed(1) : null;
      coins.push({ symbol: c, mentions: perHour != null ? Math.round(perHour * 24) : g.heat7d, perHour, heat7d: g.heat7d, sample: g.posts.length, spanMin: span == null ? null : Math.round(span), botPct: g.posts.length ? +(bots / g.posts.length * 100).toFixed(1) : 0,
        sentiment: { label: label(score), score, bullish: bull, bearish: bear, neutral: human.length - bull - bear },
        top: top ? { content: top.content.slice(0, 120), views: top.views, author: top.author, link: top.link } : null, drill: null });
    });
    if (!coins.length) throw new Error('square unreachable: ' + failed.join(','));
    coins.sort((a, b) => (b.perHour || 0) - (a.perHour || 0));
    const overallScore = totBull - totBear;
    const out = { timestamp: Date.now(), source: 'binance-square hashtag LATEST', feed: { posts: allPosts, uniqueCoins: coins.length, botPct: allPosts ? +(allBots / allPosts * 100).toFixed(1) : 0, failed },
      overall: { label: label(overallScore), score: overallScore, bull: totBull, bear: totBear }, coins,
      method: '情绪=最新 20 帖词典打分（仅真人帖，作者标看涨 +1）；热度=发帖速度（帖/小时，由最新 20 帖时间跨度换算）；Bot=默认用户名或同作者≥3 帖且均浏览<200' };
    lastGood = out;
    res.setHeader('Cache-Control', req.query?.nc ? 'no-store' : 's-maxage=1800, stale-while-revalidate=3600');
    return res.status(200).json(out);
  } catch (e) {
    res.setHeader('Cache-Control', 'no-store');
    if (lastGood) return res.status(200).json({ ...lastGood, stale: true, staleError: e.message });
    return res.status(502).json({ ok: false, error: e.message });
  }
}
