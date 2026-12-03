// Vercel serverless: Polymarket — multi-section market data
// GET /api/polymarket         → full dashboard (hot, movers, ending, crypto)
// GET /api/polymarket?q=trump → search by keyword
const GAMMA = 'https://gamma-api.polymarket.com';
const UA = 'Mozilla/5.0 (compatible; Ru7Bot/1.0)';

function parseMarket(m) {
  const prices = typeof m.outcomePrices === 'string' ? JSON.parse(m.outcomePrices) : (m.outcomePrices || []);
  const outcomes = typeof m.outcomes === 'string' ? JSON.parse(m.outcomes) : (m.outcomes || ['Yes', 'No']);
  const yPct = prices.length >= 2 ? Math.round((+prices[0]) * 100) : 50;
  return {
    question: m.question || '',
    slug: m.slug || '',
    image: m.image || '',
    yPct,
    nPct: 100 - yPct,
    volume24hr: +(m.volume24hr || 0),
    volumeTotal: +(m.volumeNum || 0),
    liquidity: +(m.liquidityNum || 0),
    endDate: m.endDateIso || m.endDate || '',
    startDate: m.startDateIso || m.startDate || '',
    outcomes,
    bestBid: +(m.bestBid || 0),
    bestAsk: +(m.bestAsk || 0),
    spread: (m.bestBid && m.bestAsk) ? +(m.bestAsk) - +(m.bestBid) : null,
    chg1d: m.oneDayPriceChange != null ? +(m.oneDayPriceChange) : null,
    chg1w: m.oneWeekPriceChange != null ? +(m.oneWeekPriceChange) : null,
    competitive: +(m.competitive || 0),
  };
}

const CRYPTO_KW = [
  'bitcoin','btc','ethereum','eth','solana','sol','crypto','cryptocurrency',
  'xrp','ripple','memecoin','meme coin','defi','nft','altcoin','alt coin',
  'dogecoin','doge','cardano','ada','polkadot','dot','avalanche','avax',
  'chainlink','link','polygon','matic','litecoin','ltc','uniswap','aave',
  'binance','bnb','coinbase','tron','trx','token','blockchain','web3',
  'stablecoin','usdt','usdc','tether','layer 2','l2','rollup','zk',
  'staking','mining','halving','etf','spot etf','bitcoin etf','eth etf',
  'sec crypto','shiba','pepe','bonk','wif','sui','aptos','apt','sei',
  'celestia','tia','jupiter','jup','ondo','pendle','eigenlayer','restaking',
  'ton','near','cosmos','atom','arbitrum','arb','optimism','base chain',
  'manta','mantle','blur','opensea','pump.fun','raydium','orca',
];

// Gamma full-text search (what polymarket.com's search box uses). Returns events → we flatten their markets.
async function searchGamma(q) {
  const r = await fetch(`${GAMMA}/public-search?q=${encodeURIComponent(q)}&limit_per_type=25`, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(10000) });
  if (!r.ok) throw new Error(`public-search HTTP ${r.status}`);
  const j = await r.json();
  const out = [];
  for (const ev of j?.events || []) for (const m of ev?.markets || []) if (m && m.active !== false && !m.closed) out.push(m);
  return out.map(parseMarket);
}
// Ultra-short-lived markets ("Bitcoin Up or Down - 9:50PM-9:55PM ET", "Bitcoin above ___ on September 5?") are
// intraday noise for a dashboard: they dominate 24h volume but resolve within minutes/hours.
const NOISE_RE = /\bUp or Down\b|\babove \$?[\d,.]+[kKmM]? on [A-Z][a-z]+ \d{1,2}\?/i;
const isNoise = m => NOISE_RE.test(m.question || '');

async function fetchGamma(params) {
  const url = `${GAMMA}/markets?${params}`;
  const r = await fetch(url, {
    headers: { 'User-Agent': UA },
    signal: AbortSignal.timeout(10000),
  });
  const raw = await r.json();
  return (Array.isArray(raw) ? raw : (raw?.markets || [])).map(parseMarket);
}

// 整词匹配：之前 includes() 子串匹配让 Mallorca(orca)、presidential(tia)、Bolsonaro 这类
// 网球/选举盘全进了「加密相关」。slug 里是连字符，先换成空格再按词边界匹配。
const CRYPTO_RE = new RegExp('(^|[^a-z0-9])(' + CRYPTO_KW.map(k => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')(?![a-z0-9])', 'i');
function isCrypto(m) {
  const txt = ((m.question || '') + ' ' + String(m.slug || '').replace(/-/g, ' ')).toLowerCase();
  return CRYPTO_RE.test(txt);
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cache-Control', 's-maxage=90, stale-while-revalidate=180');
  try {
    const q = (req.query?.q || '').trim().toLowerCase();

    const [mainBatch, cryptoBatch] = await Promise.all([
      fetchGamma('active=true&closed=false&limit=100&order=volume24hr&ascending=false'),
      fetchGamma('active=true&closed=false&limit=60&order=volume24hr&ascending=false&tag=crypto'),
    ]);

    const seen = new Set();
    const all = [];
    for (const m of [...mainBatch, ...cryptoBatch]) {
      const key = m.slug || m.question;
      if (seen.has(key)) continue;
      seen.add(key);
      all.push(m);
    }
    // 已结算/已到期的盘（Yes ≤1% 或 ≥99%、endDate 已过）没有信息量，从所有榜单剔除
    const nowTs = Date.now();
    const live = all.filter(m => {
      if (isNoise(m)) return false;
      const y = +m.yPct;
      if (Number.isFinite(y) && (y <= 1 || y >= 99)) return false;
      if (m.endDate) { const ed = new Date(m.endDate).getTime(); if (Number.isFinite(ed) && ed < nowTs) return false; }
      return true;
    });
    all.length = 0; all.push(...live);
    all.sort((a, b) => b.volume24hr - a.volume24hr);

    if (q) {
      // Search the whole Polymarket catalogue, not just the preloaded top-volume list; fall back to local filter.
      let filtered;
      try {
        const seenS = new Set(); const nowS = Date.now();
        filtered = (await searchGamma(q)).filter(m => {
          if (!m.slug || seenS.has(m.slug)) return false; seenS.add(m.slug);
          if (isNoise(m)) return false;
          const y = +m.yPct; if (Number.isFinite(y) && (y <= 1 || y >= 99)) return false;
          if (m.endDate) { const ed = new Date(m.endDate).getTime(); if (Number.isFinite(ed) && ed < nowS) return false; }
          return true;
        }).sort((a, b) => b.volume24hr - a.volume24hr).slice(0, 40);
      } catch {
        filtered = all.filter(m => (m.question || '').toLowerCase().includes(q) || (m.slug || '').toLowerCase().includes(q));
      }
      return res.status(200).json({
        search: filtered,
        query: q,
        stats: { totalMarkets: filtered.length, totalVol24h: filtered.reduce((s, m) => s + m.volume24hr, 0), totalLiquidity: filtered.reduce((s, m) => s + m.liquidity, 0) },
        ts: Date.now(),
      });
    }

    const now = Date.now();

    const hot = all.slice(0, 9);

    const movers = [...all]
      .filter(m => m.chg1d != null && m.volume24hr >= 100000)
      .sort((a, b) => Math.abs(b.chg1d) - Math.abs(a.chg1d))
      .slice(0, 10);

    const ending = all
      .filter(m => {
        if (!m.endDate) return false;
        const ed = new Date(m.endDate).getTime();
        const days = (ed - now) / 864e5;
        return days >= 0 && days <= 30;
      })
      .sort((a, b) => new Date(a.endDate).getTime() - new Date(b.endDate).getTime())
      .slice(0, 10);

    const crypto = all.filter(isCrypto)
      .sort((a, b) => b.volume24hr - a.volume24hr)
      .slice(0, 20);

    const liquid = [...all]
      .sort((a, b) => b.liquidity - a.liquidity)
      .slice(0, 20);

    const stats = {
      totalMarkets: all.length,
      totalVol24h: all.reduce((s, m) => s + m.volume24hr, 0),
      totalLiquidity: all.reduce((s, m) => s + m.liquidity, 0),
    };

    res.status(200).json({ hot, movers, ending, crypto, liquid, stats, ts: Date.now() });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
}
