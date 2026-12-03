// Vercel serverless: proxy Coinglass API v4 endpoints
// 每个 type 是独立的单次 CG 调用 + 独立 edge 缓存 TTL
// 前端分 4 个请求交错调用，彻底避免 rate limit 雪崩
const CG_BASE = 'https://open-api-v4.coinglass.com';
const HEADERS = key => ({
  'CG-API-KEY': key,
  'User-Agent': 'Mozilla/5.0 (compatible; RU7Dashboard/1.0)',
  'accept': 'application/json',
});

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const CG_GAP_MS = 500;

async function cgFetch(path, key) {
  const r = await fetch(`${CG_BASE}${path}`, { headers: HEADERS(key), signal: AbortSignal.timeout(10000) });
  const txt = await r.text();
  if (!r.ok) throw new Error(`CG HTTP ${r.status}: ${txt.slice(0, 200)}`);
  let j;
  try { j = JSON.parse(txt); } catch { throw new Error(`CG non-JSON: ${txt.slice(0, 200)}`); }
  if (j.code === '429') throw new Error('rate_limit');
  if (j.code === '401') throw new Error(`plan_required: ${j.msg || 'endpoint not in current API plan'}`);
  if (j.code !== '0') throw new Error(`CG API ${j.code}: ${j.msg || j.message || ''}`);
  return j.data;
}

function parseLiq(data) {
  return (Array.isArray(data) ? data : [])
    .filter(d => d.liquidation_usd_24h > 0)
    .sort((a, b) => b.liquidation_usd_24h - a.liquidation_usd_24h)
    .slice(0, 30)
    .map(d => ({
      symbol: d.symbol,
      liq24h: d.liquidation_usd_24h,
      long24h: d.long_liquidation_usd_24h,
      short24h: d.short_liquidation_usd_24h,
      liq4h: d.liquidation_usd_4h,
      long4h: d.long_liquidation_usd_4h,
      short4h: d.short_liquidation_usd_4h,
      liq1h: d.liquidation_usd_1h,
    }));
}

function parseOiEx(data, sym) {
  const list = (Array.isArray(data) ? data : [])
    .filter(d => d.exchange !== 'All' && d.open_interest_usd > 0)
    .sort((a, b) => b.open_interest_usd - a.open_interest_usd)
    .map(d => ({
      exchange: d.exchange,
      oiUsd: d.open_interest_usd,
      chg5m: d.open_interest_change_percent_5m,
      chg1h: d.open_interest_change_percent_1h,
      chg4h: d.open_interest_change_percent_4h,
      chg24h: d.open_interest_change_percent_24h,
    }));
  const all = (Array.isArray(data) ? data : []).find(d => d.exchange === 'All');
  return {
    symbol: sym,
    total: all ? {
      oiUsd: all.open_interest_usd,
      chg1h: all.open_interest_change_percent_1h,
      chg4h: all.open_interest_change_percent_4h,
      chg24h: all.open_interest_change_percent_24h,
    } : null,
    exchanges: list,
  };
}

function parseFr(data, sym) {
  const item = Array.isArray(data) ? data.find(d => d.symbol === sym) : null;
  if (!item) return { symbol: sym, list: [] };
  return {
    symbol: sym,
    list: (item.stablecoin_margin_list || [])
      .filter(d => d.funding_rate != null)
      .map(d => ({ exchange: d.exchange, rate: d.funding_rate, interval: d.funding_rate_interval || 8, nextTime: d.next_funding_time }))
      .sort((a, b) => a.rate - b.rate),
  };
}

function parseEtf(data) {
  return (Array.isArray(data) ? data : [])
    .filter(d => d.flow_usd != null && d.flow_usd !== 0)
    .slice(-7)
    .map(d => ({
      date: d.timestamp,
      flow: d.flow_usd,
      price: d.price_usd,
      etfs: (d.etf_flows || []).filter(e => e.flow_usd != null).map(e => ({ ticker: e.etf_ticker, flow: e.flow_usd })),
    }));
}

// 宏观 Tab 一次拉齐：服务端串行，全站共享 edge 缓存（HOBBYIST 30/min）
async function getMacro(key) {
  const errors = [];
  const frCoins = ['BTC', 'ETH', 'SOL', 'XRP', 'BNB'];
  let liqList = [];
  let oiBtc = null;
  const frRows = [];
  let etfRecent = null;

  try {
    liqList = parseLiq(await cgFetch('/api/futures/liquidation/coin-list?exchange=Binance', key));
  } catch (e) { errors.push({ type: 'liquidation', error: e.message }); }
  await sleep(CG_GAP_MS);

  try {
    oiBtc = parseOiEx(await cgFetch('/api/futures/open-interest/exchange-list?symbol=BTC', key), 'BTC');
  } catch (e) { errors.push({ type: 'oi-exchanges', error: e.message }); }
  await sleep(CG_GAP_MS);

  for (const coin of frCoins) {
    try {
      const fr = parseFr(await cgFetch(`/api/futures/funding-rate/exchange-list?symbol=${coin}`, key), coin);
      if (fr.list?.length) {
        const by = (ex) => {
          const it = fr.list.find((x) => (x.exchange || '').toLowerCase() === ex);
          return it ? +it.rate : null;
        };
        frRows.push({ coin, binance: by('binance'), bybit: by('bybit'), okx: by('okx'), bingx: by('bingx') });
      }
    } catch (e) { errors.push({ type: `funding-${coin}`, error: e.message }); }
    await sleep(CG_GAP_MS);
  }

  try {
    etfRecent = parseEtf(await cgFetch('/api/etf/bitcoin/flow-history', key));
  } catch (e) { errors.push({ type: 'etf', error: e.message }); }

  return {
    ts: Date.now(),
    liquidation: { list: liqList },
    oiBtc,
    crossFunding: frRows,
    etf: { recent: etfRecent },
    errors: errors.length ? errors : undefined,
  };
}

// 通用缓存策略：成功数据用长 edge cache；429 也缓存 60s 防 thundering herd
function setCache(res, ok, goodSec, staleSec) {
  if (ok) {
    res.setHeader('Cache-Control', `s-maxage=${goodSec}, stale-while-revalidate=${staleSec}`);
  } else {
    // 关键：429 也缓存 60s，防止全站用户同时打 CG → 雪崩
    res.setHeader('Cache-Control', 's-maxage=60, stale-while-revalidate=120');
  }
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');

  const key = process.env.CG_API_KEY;
  if (!key) {
    res.setHeader('Cache-Control', 'no-store');
    return res.status(500).json({ error: 'CG_API_KEY not configured' });
  }

  const { type, symbol, exchange } = req.query;

  try {
    // ── 爆仓（1 CG call, cache 90s）──
    if (type === 'liquidation') {
      const ex = exchange || 'Binance';
      const data = await cgFetch(`/api/futures/liquidation/coin-list?exchange=${ex}`, key);
      setCache(res, true, 90, 180);
      return res.status(200).json({ list: parseLiq(data), ts: Date.now() });
    }

    // ── OI 交易所分布（1 CG call, cache 120s）──
    if (type === 'oi-exchanges') {
      const sym = symbol || 'BTC';
      const data = await cgFetch(`/api/futures/open-interest/exchange-list?symbol=${sym}`, key);
      setCache(res, true, 120, 240);
      return res.status(200).json({ ...parseOiEx(data, sym), ts: Date.now() });
    }

    // ── 跨所费率（1 CG call, cache 120s）──
    if (type === 'funding-exchanges') {
      const sym = symbol || 'BTC';
      const data = await cgFetch(`/api/futures/funding-rate/exchange-list?symbol=${sym}`, key);
      setCache(res, true, 120, 240);
      return res.status(200).json({ ...parseFr(data, sym), ts: Date.now() });
    }

    // ── BTC ETF 流入（1 CG call, cache 600s — 变化慢）──
    if (type === 'etf') {
      const data = await cgFetch('/api/etf/bitcoin/flow-history', key);
      setCache(res, true, 600, 1200);
      return res.status(200).json({ recent: parseEtf(data), ts: Date.now() });
    }

    // ── 全币种 OI 汇总（1 CG call, cache 120s）──
    if (type === 'coins-markets') {
      const data = await cgFetch('/api/futures/coins-markets', key);
      setCache(res, true, 120, 240);
      const list = (Array.isArray(data) ? data : [])
        .filter(d => d.open_interest_amount_usd > 0)
        .sort((a, b) => b.open_interest_amount_usd - a.open_interest_amount_usd)
        .slice(0, 30)
        .map(d => ({
          symbol: d.symbol,
          oiUsd: d.open_interest_amount_usd,
          chg24h: d.open_interest_change_percent_24h ?? 0,
          price: d.price,
          priceChg24h: d.price_change_percent_24h ?? 0,
          vol24h: d.volume_24h_usd ?? 0,
        }));
      return res.status(200).json({ list, ts: Date.now() });
    }

    // ── 宏观 Tab 聚合（串行 8 次 CG 调用，cache 90s）──
    if (type === 'macro') {
      const data = await getMacro(key);
      setCache(res, true, 90, 180);
      return res.status(200).json(data);
    }

    // ── 已弃用：type=all ──
    if (type === 'all') {
      res.setHeader('Cache-Control', 'no-store');
      return res.status(200).json({ error: 'type=all deprecated; use type=macro or individual endpoints' });
    }

    return res.status(400).json({ error: `Unknown type: ${type}. Use: macro, liquidation, oi-exchanges, funding-exchanges, etf, coins-markets` });
  } catch (err) {
    // 429 或其他错误：缓存 60s 防雪崩
    setCache(res, false, 60, 120);
    return res.status(502).json({ error: err.message, type, ts: Date.now() });
  }
}
