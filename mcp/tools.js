// ru7-market shared tool implementations.
// Single source of truth for both stdio MCP (mcp/server.js) and
// HTTP REST (api/tool/[name].js).

const DEFAULT_BASE = 'http://localhost:3000'; // 指向你自己的部署：RU7_API_BASE=https://your-domain
const DEFAULT_TIMEOUT_MS = 15000;

export function getConfig() {
  return {
    BASE: process.env.RU7_API_BASE || DEFAULT_BASE,
    TIMEOUT_MS: +(process.env.RU7_TIMEOUT_MS || DEFAULT_TIMEOUT_MS),
  };
}

export async function fetchJson(path, params = {}) {
  const { BASE, TIMEOUT_MS } = getConfig();
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null || v === '') continue;
    qs.append(k, String(v));
  }
  const url = `${BASE}${path}${qs.toString() ? '?' + qs.toString() : ''}`;
  const r = await fetch(url, {
    headers: { Accept: 'application/json', 'User-Agent': 'ru7-tools/0.1' },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!r.ok) throw new Error(`${path} → HTTP ${r.status}`);
  return r.json();
}

// Coinank responses come in several shapes:
//   {success, data: <T>}                          — single wrap
//   {success, data: {list: [...]}}                — list wrap
//   {success, data: {success, data: {list: [...]}}} — double wrap (oi-rank etc.)
//   {success, data: {timeList:[...], valueList:[...]}} — time-series indicators
// This unwrap peels at most two layers and prefers `list` arrays when present.
function unwrap(d) {
  if (!d || typeof d !== 'object') return d;
  let cur = d;
  for (let i = 0; i < 2 && cur && typeof cur === 'object' && cur.data !== undefined; i++) {
    cur = cur.data;
  }
  if (cur && typeof cur === 'object' && Array.isArray(cur.list)) return cur.list;
  return cur;
}

// ── Tool implementations ──────────────────────────────────────────

async function marketOverview({ symbol = 'BTC' }) {
  const base = String(symbol).toUpperCase().replace(/USDT$/, '');
  const pair = base + 'USDT';

  const [bn, cnn] = await Promise.all([
    fetchJson('/api/binance'),
    fetchJson('/api/coinank', { type: 'ind-cnn' }).catch(() => null),
  ]);

  const t = (bn.tickers || []).find(x => x.symbol === pair);
  const f = (bn.funding || []).find(x => x.symbol === pair);
  const s = (bn.spot || []).find(x => x.symbol === pair);

  // ind-cnn returns { timeList:[ms], cnnValueList:[number], priceList:[number] } —
  // a Fear & Greed time series. Take the latest point.
  const fgRaw = cnn ? unwrap(cnn) : null;
  let fearGreed = null;
  if (fgRaw && typeof fgRaw === 'object') {
    const series = fgRaw.cnnValueList ?? fgRaw.valueList;
    if (Array.isArray(series) && series.length) {
      fearGreed = series[series.length - 1];
    } else {
      fearGreed = fgRaw.value ?? fgRaw.score ?? fgRaw.now ?? fgRaw.current ?? null;
    }
  }

  return {
    symbol: base,
    price_futures: t ? +t.lastPrice : null,
    price_spot: s ? +s.lastPrice : null,
    change_24h_pct: t ? +t.priceChangePercent : null,
    volume_24h_usd: t ? +t.quoteVolume : null,
    high_24h: t ? +t.highPrice : null,
    low_24h: t ? +t.lowPrice : null,
    funding_rate: f ? +f.lastFundingRate : null,
    fear_greed: fearGreed,
    ts: Date.now(),
  };
}

async function derivativesRank({ metric, direction = 'up', n = 20 }) {
  const map = {
    oi:        { type: 'oi-rank',    sortBy: 'h24Change' },
    funding:   { type: 'fr-current', sortBy: null },
    volume:    { type: 'vol-rank',   sortBy: 'volUsd' },
    longshort: { type: 'ls-rank',    sortBy: 'longShortRatio' },
    liq:       { type: 'liq-rank',   sortBy: 'h24LiqUsd' },
    price:     { type: 'price-rank', sortBy: 'priceChangePercent' },
  };
  const cfg = map[metric];
  if (!cfg) throw new Error(`unknown metric "${metric}". choose: ${Object.keys(map).join(', ')}`);

  const size = Math.min(Math.max(+n || 20, 1), 50);
  const params = { type: cfg.type, size };
  if (cfg.sortBy) {
    params.sortBy = cfg.sortBy;
    params.sortType = direction === 'down' ? 'asc' : 'desc';
  }

  const raw = await fetchJson('/api/coinank', params);
  const list = unwrap(raw);
  const rows = Array.isArray(list) ? list.slice(0, size) : [];

  return { metric, direction, count: rows.length, rows, ts: Date.now() };
}

async function fundingAnomalies({ threshold = 0.0005, n = 30 }) {
  const bn = await fetchJson('/api/binance');
  const fr = (bn.funding || []).map(f => ({
    symbol: f.symbol.replace(/USDT$/, ''),
    rate: +f.lastFundingRate,
  }));
  const max = Math.min(+n || 30, 100);
  const positive = fr.filter(x => x.rate > threshold).sort((a, b) => b.rate - a.rate).slice(0, max);
  const negative = fr.filter(x => x.rate < -threshold).sort((a, b) => a.rate - b.rate).slice(0, max);

  return {
    threshold,
    positive_extremes: positive,
    negative_extremes: negative,
    counts: { positive: positive.length, negative: negative.length, total_pairs: fr.length },
    ts: Date.now(),
  };
}

async function liquidations({ symbol = 'BTC', interval = '4h' }) {
  const base = String(symbol).toUpperCase().replace(/USDT$/, '');
  const [intervalsRaw, rankRaw] = await Promise.all([
    fetchJson('/api/coinank', { type: 'liq-intervals', baseCoin: base }),
    fetchJson('/api/coinank', { type: 'liq-rank', size: 20 }),
  ]);
  return {
    symbol: base,
    interval,
    detail: unwrap(intervalsRaw),
    market_rank_top20: unwrap(rankRaw),
    ts: Date.now(),
  };
}

async function cycleIndicators() {
  const types = ['ind-ahr999', 'ind-cnn', 'ind-altseason', 'ind-puell', 'ind-btc-pi', 'ind-btc-mult', 'ind-ma-heat'];
  const settled = await Promise.allSettled(
    types.map(t => fetchJson('/api/coinank', { type: t }))
  );
  const out = { ts: Date.now() };
  types.forEach((t, i) => {
    const key = t.replace(/^ind-/, '');
    const r = settled[i];
    out[key] = r.status === 'fulfilled' ? unwrap(r.value) : { error: String(r.reason?.message || r.reason) };
  });
  return out;
}

async function whaleActivity({ scope = 'whale' }) {
  const valid = ['whale', 'gas', 'exchange-flow', 'stable-flow'];
  if (!valid.includes(scope)) throw new Error(`scope must be one of: ${valid.join(', ')}`);
  return await fetchJson('/api/whale', { type: scope });
}

async function hyperliquidWhales({ scope = 'positions', n = 30 }) {
  const map = { positions: 'hyper-top-pos', actions: 'hyper-top-action' };
  const type = map[scope];
  if (!type) throw new Error(`scope must be: positions | actions`);
  const size = Math.min(Math.max(+n || 30, 1), 50);
  const raw = await fetchJson('/api/coinank', { type, size });
  const list = unwrap(raw);
  return { scope, rows: Array.isArray(list) ? list.slice(0, size) : list, ts: Date.now() };
}

async function klines({ symbol = 'BTC', interval = '1h', limit = 24, market = 'futures' }) {
  const lim = Math.min(Math.max(+limit || 24, 1), 200);
  const sym = String(symbol).toUpperCase();

  if (sym.includes(',')) {
    const raw = await fetchJson('/api/klines', { symbols: sym, interval, limit: lim });
    return { mode: 'batch', interval, ...raw };
  }

  const pair = sym.endsWith('USDT') ? sym : sym + 'USDT';
  const raw = await fetchJson('/api/klines', { symbol: pair, interval, limit: lim, market });

  if (Array.isArray(raw)) {
    return {
      symbol: pair, interval, market, count: raw.length,
      candles: raw.map(k => ({ t: +k[0], o: +k[1], h: +k[2], l: +k[3], c: +k[4], v: +k[5] })),
      ts: Date.now(),
    };
  }
  return raw;
}

async function alphaAnomalies({ chain, min_volume_usd = 100000, n = 30 }) {
  const raw = await fetchJson('/api/alpha');
  let list = unwrap(raw);
  if (!Array.isArray(list)) list = [];

  let filtered = list;
  if (chain) {
    const c = String(chain).toLowerCase();
    filtered = filtered.filter(t =>
      (t.chainName || t.chain || t.chainId || '').toString().toLowerCase().includes(c)
    );
  }
  filtered = filtered.filter(t => {
    const v = +(t.volume24h || t.tradingVolumeUsd24h || t.volumeUsd24h || t.quoteVolume || 0);
    return v >= min_volume_usd;
  });
  filtered.sort((a, b) => {
    const ca = Math.abs(+(a.priceChange24h || a.percentChange24h || a.priceChangePercent || 0));
    const cb = Math.abs(+(b.priceChange24h || b.percentChange24h || b.priceChangePercent || 0));
    return cb - ca;
  });

  return {
    chain: chain || 'all',
    min_volume_usd,
    count: filtered.length,
    rows: filtered.slice(0, Math.min(+n || 30, 100)),
    ts: Date.now(),
  };
}

async function koreanPremium({ fx_krw_per_usd } = {}) {
  const [upbit, binance] = await Promise.all([
    fetchJson('/api/kr-exchange', { s: 'upbit-price' }),
    fetchJson('/api/binance'),
  ]);
  const btcKrw = +(upbit?.btcKrw || 0);
  const btcUsd = +((binance.tickers || []).find(t => t.symbol === 'BTCUSDT')?.lastPrice || 0);
  const krwPerUsdImplied = btcUsd > 0 ? btcKrw / btcUsd : null;

  let premiumPct = null;
  if (fx_krw_per_usd && krwPerUsdImplied) {
    premiumPct = ((krwPerUsdImplied / +fx_krw_per_usd) - 1) * 100;
  }

  return {
    btc_upbit_krw: btcKrw,
    btc_binance_usd: btcUsd,
    krw_per_usd_implied: krwPerUsdImplied,
    fx_krw_per_usd_input: fx_krw_per_usd ?? null,
    premium_pct: premiumPct,
    note: premiumPct === null
      ? 'Pass fx_krw_per_usd (real KRW/USD, currently ~1380 mid-2025) to get premium_pct directly.'
      : null,
    ts: Date.now(),
  };
}

async function etfFlows({ asset = 'btc', region = 'us', kind = 'flow' } = {}) {
  const a = String(asset).toLowerCase();
  const r = String(region).toLowerCase();
  const k = String(kind).toLowerCase();

  let type;
  if (r === 'hk') type = 'etf-hk-flow';
  else if (k === 'list') type = a === 'eth' ? 'etf-us-eth-list' : 'etf-us-btc-list';
  else type = a === 'eth' ? 'etf-us-eth-flow' : 'etf-us-btc-flow';

  const raw = await fetchJson('/api/coinank', { type });
  return { asset: a, region: r, kind: k, data: unwrap(raw), ts: Date.now() };
}

async function macroIndicators({ symbols } = {}) {
  const defaultSyms = '^VIX,DX-Y.NYB,^TNX,^IRX,GC=F,CL=F,^GSPC,^IXIC,BTC-USD';
  const s = symbols || defaultSyms;
  const raw = await fetchJson('/api/yahoo', { s });
  return { requested: s.split(',').map(x => x.trim()), quotes: raw?.quoteResponse?.result || [], ts: Date.now() };
}

async function newsHeadlines({ query = '加密货币 比特币', n = 5 } = {}) {
  const limit = Math.min(Math.max(+n || 5, 1), 10);
  const raw = await fetchJson('/api/news', { q: query, n: limit });
  return { query, items: raw?.items || [], ts: Date.now() };
}

async function yieldOpportunities({ source = 'both', min_apy, min_tvl_usd = 1_000_000, asset, n = 30 } = {}) {
  const out = { source, ts: Date.now() };
  const want_defi = source === 'defi' || source === 'both';
  const want_cex = source === 'cex' || source === 'both';
  const tasks = [];
  if (want_defi) tasks.push(['defi', fetchJson('/api/defi/pools')]);
  if (want_cex) tasks.push(['cex', fetchJson('/api/cex-earn')]);

  const settled = await Promise.allSettled(tasks.map(([, p]) => p));
  settled.forEach((res, i) => {
    const [key] = tasks[i];
    if (res.status !== 'fulfilled') {
      out[key] = { error: String(res.reason?.message || res.reason) };
      return;
    }
    if (key === 'defi') {
      let list = Array.isArray(res.value?.data) ? res.value.data : [];
      list = list.filter(p => +p.tvlUsd >= min_tvl_usd);
      if (asset) { const a = String(asset).toUpperCase(); list = list.filter(p => (p.symbol || '').toUpperCase().includes(a)); }
      if (min_apy != null) list = list.filter(p => +p.apy >= +min_apy);
      list.sort((a, b) => +b.apy - +a.apy);
      out.defi = list.slice(0, n);
    } else {
      let list = Array.isArray(res.value?.activities) ? res.value.activities : [];
      if (asset) { const a = String(asset).toUpperCase(); list = list.filter(x => (x.coin || '').toUpperCase().includes(a)); }
      out.cex = list.slice(0, n);
    }
  });
  return out;
}

async function polymarketMarkets({ query, n = 20 } = {}) {
  const raw = await fetchJson('/api/polymarket', query ? { q: query } : {});
  const max = Math.min(Math.max(+n || 20, 1), 60);
  if (Array.isArray(raw)) return { query: query || null, markets: raw.slice(0, max), ts: Date.now() };
  if (raw && typeof raw === 'object') {
    const out = { query: query || null, ts: Date.now() };
    for (const [k, v] of Object.entries(raw)) out[k] = Array.isArray(v) ? v.slice(0, max) : v;
    return out;
  }
  return raw;
}

async function netflowRank({ direction = 'in', n = 20 } = {}) {
  const raw = await fetchJson('/api/netflow');
  let symbols = Array.isArray(raw?.symbols) ? raw.symbols : [];
  symbols = symbols.filter(x => x && Number.isFinite(+x.netFlow));
  if (direction === 'in') symbols.sort((a, b) => +b.netFlow - +a.netFlow);
  else if (direction === 'out') symbols.sort((a, b) => +a.netFlow - +b.netFlow);
  else symbols.sort((a, b) => Math.abs(+b.netFlow) - Math.abs(+a.netFlow));
  const max = Math.min(Math.max(+n || 20, 1), 50);
  return { direction, count: symbols.length, rows: symbols.slice(0, max), ts: Date.now() };
}

async function thropSignal({ type } = {}) {
  if (!type) throw new Error('type required (try "onchain" / "derivatives" / "sentiment" / "technical")');
  const raw = await fetchJson(`/api/sig/${encodeURIComponent(String(type))}`);
  return { type, signal: raw, ts: Date.now() };
}

// ── Public surface ─────────────────────────────────────────────────

export const TOOLS = [
  {
    name: 'market_overview',
    description: 'Compact real-time snapshot for one symbol: futures+spot price, 24h change, 24h volume, funding rate, market fear/greed index. Call this first whenever the user asks how a coin is doing, or before any deeper analysis.',
    inputSchema: { type: 'object', properties: { symbol: { type: 'string', description: 'Base symbol e.g. "BTC", "ETH", "SOL". Defaults to BTC.' } } },
  },
  {
    name: 'derivatives_rank',
    description: 'Top-ranked Binance-futures symbols by a derivatives metric. Use to find what is anomalous right now across the market.',
    inputSchema: {
      type: 'object',
      properties: {
        metric: { type: 'string', enum: ['oi', 'funding', 'volume', 'longshort', 'liq', 'price'], description: 'oi=open-interest 24h change · funding=current rate · volume=24h USD · longshort=ratio · liq=24h liquidation · price=24h change %' },
        direction: { type: 'string', enum: ['up', 'down'], description: 'up=highest values, down=lowest' },
        n: { type: 'number', description: 'Rows (1–50, default 20)' },
      },
      required: ['metric'],
    },
  },
  {
    name: 'funding_anomalies',
    description: 'Binance-futures symbols whose funding rate exceeds a magnitude threshold.',
    inputSchema: { type: 'object', properties: { threshold: { type: 'number', description: 'Default 0.0005' }, n: { type: 'number', description: 'Max per side, default 30' } } },
  },
  {
    name: 'liquidations',
    description: 'Aggregated liquidation data for one symbol plus top-20 market rank.',
    inputSchema: { type: 'object', properties: { symbol: { type: 'string' }, interval: { type: 'string', description: '"1h"|"4h"|"1d", default 4h' } } },
  },
  {
    name: 'cycle_indicators',
    description: 'All major cycle/sentiment indicators in one call: AHR999, Fear&Greed, Altcoin Season, Puell, Pi-Cycle, BTC Multiplier, MA Heatmap.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'whale_activity',
    description: 'On-chain whale activity: large transfers, gas, multi-exchange ETH flow, stablecoin mint/burn.',
    inputSchema: { type: 'object', properties: { scope: { type: 'string', enum: ['whale', 'gas', 'exchange-flow', 'stable-flow'] } } },
  },
  {
    name: 'hyperliquid_whales',
    description: 'Top Hyperliquid positions or recent large position actions.',
    inputSchema: { type: 'object', properties: { scope: { type: 'string', enum: ['positions', 'actions'] }, n: { type: 'number' } } },
  },
  {
    name: 'klines',
    description: 'OHLCV candles for single symbol; comma list → batch closes only.',
    inputSchema: { type: 'object', properties: { symbol: { type: 'string' }, interval: { type: 'string' }, limit: { type: 'number' }, market: { type: 'string', enum: ['futures', 'spot', 'alpha'] } } },
  },
  {
    name: 'alpha_anomalies',
    description: 'Binance Alpha tokens ranked by 24h price change, filterable by chain + min volume.',
    inputSchema: { type: 'object', properties: { chain: { type: 'string' }, min_volume_usd: { type: 'number' }, n: { type: 'number' } } },
  },
  {
    name: 'korean_premium',
    description: 'Korea premium: BTC on Upbit (KRW) vs Binance (USD). Pass fx_krw_per_usd for premium_pct.',
    inputSchema: { type: 'object', properties: { fx_krw_per_usd: { type: 'number' } } },
  },
  {
    name: 'etf_flows',
    description: 'US/HK spot crypto-ETF net flows or per-issuer listing.',
    inputSchema: { type: 'object', properties: { asset: { type: 'string', enum: ['btc', 'eth'] }, region: { type: 'string', enum: ['us', 'hk'] }, kind: { type: 'string', enum: ['flow', 'list'] } } },
  },
  {
    name: 'macro_indicators',
    description: 'TradFi context: VIX, DXY, US yields, gold, oil, S&P, Nasdaq, BTC via Yahoo Finance.',
    inputSchema: { type: 'object', properties: { symbols: { type: 'string', description: 'Comma-separated Yahoo symbols, optional' } } },
  },
  {
    name: 'news_headlines',
    description: 'Recent (last 2 days) Chinese crypto news via Google News RSS.',
    inputSchema: { type: 'object', properties: { query: { type: 'string' }, n: { type: 'number' } } },
  },
  {
    name: 'yield_opportunities',
    description: 'DeFi pools + CEX flexible-earn, filtered and sorted by APY.',
    inputSchema: { type: 'object', properties: { source: { type: 'string', enum: ['defi', 'cex', 'both'] }, asset: { type: 'string' }, min_apy: { type: 'number' }, min_tvl_usd: { type: 'number' }, n: { type: 'number' } } },
  },
  {
    name: 'polymarket_markets',
    description: 'Polymarket prediction markets: top by 24h volume or keyword search.',
    inputSchema: { type: 'object', properties: { query: { type: 'string' }, n: { type: 'number' } } },
  },
  {
    name: 'netflow_rank',
    description: 'Binance-futures top symbols by taker net flow (aggressor buy − sell).',
    inputSchema: { type: 'object', properties: { direction: { type: 'string', enum: ['in', 'out', 'abs'] }, n: { type: 'number' } } },
  },
  {
    name: 'throp_signal',
    description: 'Pull a processed signal from the Throp Signal System pipelines.',
    inputSchema: { type: 'object', properties: { type: { type: 'string', description: 'pipeline name' } }, required: ['type'] },
  },
];

export const HANDLERS = {
  market_overview: marketOverview,
  derivatives_rank: derivativesRank,
  funding_anomalies: fundingAnomalies,
  liquidations,
  cycle_indicators: cycleIndicators,
  whale_activity: whaleActivity,
  hyperliquid_whales: hyperliquidWhales,
  klines,
  alpha_anomalies: alphaAnomalies,
  korean_premium: koreanPremium,
  etf_flows: etfFlows,
  macro_indicators: macroIndicators,
  news_headlines: newsHeadlines,
  yield_opportunities: yieldOpportunities,
  polymarket_markets: polymarketMarkets,
  netflow_rank: netflowRank,
  throp_signal: thropSignal,
};
