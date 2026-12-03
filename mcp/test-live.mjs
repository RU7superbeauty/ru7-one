// Live smoke test for tools.js — fires every tool against RU7_API_BASE (default http://localhost:3000)
// Run:  node test-live.mjs
// Set:  RU7_API_BASE=http://localhost:3000  to point at vercel dev instead.

import { HANDLERS } from './tools.js';

const tests = [
  ['market_overview',     { symbol: 'BTC' }],
  ['market_overview',     { symbol: 'ETH' }],
  ['derivatives_rank',    { metric: 'oi', direction: 'up', n: 5 }],
  ['derivatives_rank',    { metric: 'funding', n: 5 }],
  ['funding_anomalies',   { threshold: 0.001, n: 5 }],
  ['liquidations',        { symbol: 'BTC' }],
  ['cycle_indicators',    {}],
  ['whale_activity',      { scope: 'whale' }],
  ['hyperliquid_whales',  { scope: 'positions', n: 5 }],
  ['klines',              { symbol: 'BTC', interval: '4h', limit: 24 }],
  ['alpha_anomalies',     { min_volume_usd: 100000, n: 5 }],
  ['korean_premium',      { fx_krw_per_usd: 1380 }],
  ['etf_flows',           { asset: 'btc', region: 'us' }],
  ['macro_indicators',    {}],
  ['news_headlines',      { query: 'BTC', n: 3 }],
  ['yield_opportunities', { source: 'defi', asset: 'USDC', n: 5 }],
  ['polymarket_markets',  { n: 5 }],
  ['netflow_rank',        { direction: 'in', n: 5 }],
];

const stats = { ok: 0, fail: 0, slow: 0, empty: 0 };

function brief(v) {
  if (v == null) return 'null';
  const s = JSON.stringify(v);
  return s.length > 110 ? s.slice(0, 110) + '…' : s;
}

function summarise(name, r) {
  if (r == null) return 'null';
  if (name === 'market_overview') {
    return `price=${r.price_futures} chg=${r.change_24h_pct}% fr=${r.funding_rate} fg=${r.fear_greed}`;
  }
  if (name === 'cycle_indicators') {
    return Object.keys(r).filter(k => k !== 'ts').map(k => `${k}=${r[k]?.error ? 'ERR' : 'OK'}`).join(' ');
  }
  if (name === 'klines') {
    return `${r.count || r.candles?.length || 0} candles`;
  }
  if (name === 'korean_premium') {
    return `upbit=₩${r.btc_upbit_krw} bnb=$${r.btc_binance_usd} prem=${r.premium_pct?.toFixed?.(2) ?? '?'}%`;
  }
  if (Array.isArray(r.rows)) return `${r.rows.length} rows`;
  if (Array.isArray(r.items)) return `${r.items.length} items`;
  if (Array.isArray(r.markets)) return `${r.markets.length} markets`;
  return brief(r);
}

console.log(`[smoke] BASE=${process.env.RU7_API_BASE || 'http://localhost:3000'}`);
console.log(`[smoke] running ${tests.length} tools…\n`);

for (const [name, args] of tests) {
  const argstr = Object.entries(args).map(([k,v]) => `${k}=${v}`).join(',');
  const tag = `${name}(${argstr})`.padEnd(55);
  process.stdout.write(`  ${tag} `);
  const t0 = Date.now();
  try {
    const r = await HANDLERS[name](args);
    const dt = Date.now() - t0;
    const sum = summarise(name, r);
    const slow = dt > 3000 ? ' ⚠SLOW' : '';
    const empty = sum === 'null' || sum === '0 rows' || sum === '0 items' ? ' ⚠EMPTY' : '';
    if (slow) stats.slow++;
    if (empty) stats.empty++;
    console.log(`✓ ${String(dt).padStart(5)}ms${slow}${empty}  ${sum}`);
    stats.ok++;
  } catch (e) {
    const dt = Date.now() - t0;
    console.log(`✗ ${String(dt).padStart(5)}ms  ${e.message}`);
    stats.fail++;
  }
}

console.log(`\n[smoke] done: ${stats.ok}/${tests.length} ok, ${stats.fail} fail, ${stats.slow} slow(>3s), ${stats.empty} empty`);
process.exit(stats.fail > 0 ? 1 : 0);
