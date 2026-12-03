// Vercel serverless: CoinAnk API proxy
// ⚠ 2026-09-03: upstream key expired (all routes return 401 {code:-4}); no frontend caller remains
//   (stocks.js ETF fallback moved to /api/coinglass?type=etf). Renew COINANK_API_KEY to revive, or delete this file.
// Auth via header: apikey: $COINANK_API_KEY
// GET /api/coinank?type=<route>&...params
//
// Routes mapped to upstream paths. Caller passes ?type=... and the rest of the
// query string is forwarded as upstream params (after whitelist + injection).

const BASE = 'https://open-api.coinank.com';
const UA = 'Mozilla/5.0 (compatible; ru7dashboard/1.0)';

// type → { path, defaults?, cacheSec? }
// `defaults` is merged into the query (caller params override).
// `cacheSec` controls Vercel edge cache TTL.
const ROUTES = {
  // ── Tab 1: 派生品全景 ──
  'oi-all':           { path: '/api/openInterest/all',                defaults: { baseCoin: 'BTC' },                                                                  cacheSec: 30 },
  'oi-rank':          { path: '/api/instruments/oiRank',              defaults: { sortBy: 'h24Change', sortType: 'desc', page: 1, size: 30 },                         cacheSec: 60 },
  'oi-by-ex':         { path: '/api/tickers/topOIByEx',               defaults: { baseCoin: 'BTC' },                                                                  cacheSec: 60 },
  'fr-current':       { path: '/api/fundingRate/current',             defaults: { type: 'USDT' },                                                                     cacheSec: 60 },
  'fr-accumulated':   { path: '/api/fundingRate/accumulated',         defaults: { type: 'USDT' },                                                                     cacheSec: 120 },
  'fr-weighted':      { path: '/api/fundingRate/getWeiFr',             defaults: { baseCoin: 'BTC', interval: '1d', size: 30 },                                        cacheSec: 300, needsEndTime: true },
  'fr-heatmap':       { path: '/api/fundingRate/frHeatmap',           defaults: { type: 'USDT', interval: '1D' },                                                     cacheSec: 300 },
  'ls-realtime':      { path: '/api/longshort/realtimeAll',           defaults: { baseCoin: 'BTC', interval: '4h' },                                                  cacheSec: 60 },
  'ls-rank':          { path: '/api/instruments/longShortRank',       defaults: { sortBy: 'longShortRatio', sortType: 'desc', page: 1, size: 30 },                    cacheSec: 60 },
  'liq-intervals':    { path: '/api/liquidation/allExchange/intervals', defaults: { baseCoin: 'BTC' },                                                                cacheSec: 60 },
  'liq-agg-history':  { path: '/api/liquidation/aggregated-history',  defaults: { baseCoin: 'BTC', interval: '4h', size: 30 },                                        cacheSec: 60, needsEndTime: true },
  'liq-rank':         { path: '/api/instruments/liquidationRank',     defaults: { sortBy: 'h24LiqUsd', sortType: 'desc' },                                            cacheSec: 60 },
  'vol-rank':         { path: '/api/instruments/volumeRank',          defaults: { sortBy: 'volUsd', sortType: 'desc' },                                               cacheSec: 60 },
  'price-rank':       { path: '/api/instruments/priceRank',           defaults: { sortBy: 'priceChangePercent', sortType: 'desc' },                                   cacheSec: 60 },

  // ── Tab 2: 巨鲸 & 大单 ──
  'hyper-top-pos':    { path: '/api/hyper/topPosition',               defaults: { sortBy: 'positionValue', sortType: 'desc', page: 1, size: 50 },                     cacheSec: 30 },
  'hyper-top-action': { path: '/api/hyper/topAction',                 defaults: {},                                                                                   cacheSec: 30 },
  'large-trades':     { path: '/api/trades/largeTrades',              defaults: { exchange: 'Binance', symbol: 'BTCUSDT', productType: 'SWAP', amount: 100000, size: 50 },  cacheSec: 30, needsEndTime: true },
  'fund-real':        { path: '/api/fund/fundReal',                   defaults: { productType: 'SWAP', page: 1, size: 30, sortBy: 'd1net', sortType: 'desc' },                  cacheSec: 60 },
  'cvd':              { path: '/api/marketOrder/getAggCvd',           defaults: { baseCoin: 'BTC', interval: '4h', size: 30, productType: 'SWAP', exchanges: '' },   cacheSec: 60, needsEndTime: true },

  // ── Tab 3: 宏观 / ETF / 指标 ──
  'etf-us-btc-list':  { path: '/api/etf/getUsBtcEtf',                 defaults: {},                                                                                   cacheSec: 600 },
  'etf-us-eth-list':  { path: '/api/etf/getUsEthEtf',                 defaults: {},                                                                                   cacheSec: 600 },
  'etf-us-btc-flow':  { path: '/api/etf/usBtcInflow',                 defaults: {},                                                                                   cacheSec: 600 },
  'etf-us-eth-flow':  { path: '/api/etf/usEthInflow',                 defaults: {},                                                                                   cacheSec: 600 },
  'etf-hk-flow':      { path: '/api/etf/hkEtfInflow',                 defaults: {},                                                                                   cacheSec: 600 },
  'ind-ahr999':       { path: '/api/indicator/getAhr999',             defaults: {},                                                                                   cacheSec: 1800 },
  'ind-cnn':          { path: '/api/indicator/getCnnEntity',          defaults: {},                                                                                   cacheSec: 1800 },
  'ind-altseason':    { path: '/api/indicator/getAltcoinSeason',      defaults: {},                                                                                   cacheSec: 1800 },
  'ind-puell':        { path: '/api/indicator/getPuellMultiple',      defaults: {},                                                                                   cacheSec: 3600 },
  'ind-btc-pi':       { path: '/api/indicator/getBtcPi',              defaults: {},                                                                                   cacheSec: 3600 },
  'ind-btc-mult':     { path: '/api/indicator/getBtcMultiplier',      defaults: {},                                                                                   cacheSec: 3600 },
  'ind-ma-heat':      { path: '/api/indicator/getMovingAvgHeatmap',   defaults: {},                                                                                   cacheSec: 3600 },
  'news':             { path: '/api/news/getNewsList',                defaults: { type: '1', lang: 'zh', page: 1, pageSize: 30, isPopular: false, search: '' },       cacheSec: 60 },
};

function cleanKey(v) {
  let s = (v || '').toString().trim();
  s = s.replace(/^["']|["']$/g, '');
  s = s.replace(/\\r\\n$/i, '').replace(/[\r\n]+$/g, '');
  return s;
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');

  const KEY = cleanKey(process.env.COINANK_API_KEY);
  if (!KEY) {
    res.status(500).json({ error: 'COINANK_API_KEY not configured' });
    return;
  }

  const type = req.query?.type;
  const route = ROUTES[type];
  if (!route) {
    res.status(400).json({ error: 'unknown type', available: Object.keys(ROUTES) });
    return;
  }

  // Build params: defaults < query overrides (whitelisted to non-internal keys)
  const params = { ...route.defaults };
  for (const [k, v] of Object.entries(req.query || {})) {
    if (k === 'type') continue;
    params[k] = v;
  }
  if (route.needsEndTime && !params.endTime) params.endTime = Date.now();

  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null) continue;
    qs.append(k, String(v));
  }
  const url = `${BASE}${route.path}?${qs.toString()}`;

  const ttl = route.cacheSec || 30;
  res.setHeader('Cache-Control', `s-maxage=${ttl}, stale-while-revalidate=${ttl * 2}`);

  try {
    const r = await fetch(url, {
      headers: { apikey: KEY, 'User-Agent': UA, Accept: 'application/json' },
      signal: AbortSignal.timeout(12000),
    });
    const ct = r.headers.get('content-type') || '';
    if (!ct.includes('application/json')) {
      const text = await r.text();
      res.status(r.status).json({ success: false, code: 'PROXY_NON_JSON', status: r.status, sample: text.slice(0, 200) });
      return;
    }
    const data = await r.json();
    res.status(200).json(data);
  } catch (e) {
    res.status(502).json({ success: false, code: 'PROXY_ERROR', message: String(e?.message || e) });
  }
}
