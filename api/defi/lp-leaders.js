// GET /api/defi/lp-leaders — pool + smart-money leaderboards built from a sampled
// scan of revert.finance's public LP position set (~707k rows, APR-sorted desc).
//
// Sampling band: we skip the first ~2k rows (annualised-IL noise, see _lp-common)
// and stop around 120k, below which realised fee APR falls under ~1%. Eight
// parallel pages of 3k ≈ 24k positions in ~12s; ~9% survive the quality filter.
//
// Cached 30 min at the edge (vercel.json) — the underlying medians move on the
// order of days, and a 5-min TTL here would multiply origin cost for no freshness.
import { fetchPage, hodl, num, median, pairOf, isMajorPair } from './_lp-common.js';

const OFFSETS = [2000, 8000, 16000, 26000, 40000, 60000, 85000, 120000];
const PAGE = 3000;

// Quality filter. Every clause exists because dropping it lets junk to the top:
//   in_range        — an out-of-range position earns nothing right now
//   !exited/!withdrawn — closed positions describe history, not an opportunity
//   fee_apr > 0     — excludes the "APR" that is purely impermanent loss
//   age >= 7        — a 2-day-old position annualises noise into 4-digit APRs
//   value >= 5000   — dust positions skew medians
function qualifies(r) {
  return (
    r && r.in_range === true && !r.exited && !r.has_withdrawn &&
    hodl(r, 'fee_apr') > 0 &&
    num(r.age) >= 7 &&
    num(r.underlying_value) >= 5000
  );
}

function aggregatePools(rows) {
  const by = new Map();
  for (const r of rows) {
    const k = `${r.network}|${r.exchange}|${r.pool}`;
    if (!by.has(k)) by.set(k, []);
    by.get(k).push(r);
  }
  const out = [];
  for (const [k, v] of by) {
    if (v.length < 3) continue; // one lucky LP is not a pool signal
    const [network, exchange, pool] = k.split('|');
    out.push({
      network, exchange, pool,
      pair: pairOf(v[0]),
      major: isMajorPair(v[0]),
      feeTier: v[0].fee_tier ? num(v[0].fee_tier) / 10000 : null,
      n: v.length,
      tvl: v.reduce((s, x) => s + num(x.underlying_value), 0),
      feeApr: median(v.map((x) => hodl(x, 'fee_apr'))),
      netApr: median(v.map((x) => hodl(x, 'apr'))),
      il: median(v.map((x) => hodl(x, 'il'))),
      age: median(v.map((x) => num(x.age))),
    });
  }
  return out.sort((a, b) => b.tvl - a.tvl);
}

function aggregateWallets(rows) {
  const by = new Map();
  for (const r of rows) {
    const a = r.real_owner;
    if (!a) continue;
    if (!by.has(a)) by.set(a, []);
    by.get(a).push(r);
  }
  const out = [];
  for (const [address, v] of by) {
    if (v.length < 2) continue;
    const majors = v.filter(isMajorPair).length;
    const pairs = [...new Set(v.map(pairOf))];
    out.push({
      address,
      n: v.length,
      tvl: v.reduce((s, x) => s + num(x.underlying_value), 0),
      feeApr: median(v.map((x) => hodl(x, 'fee_apr'))),
      il: median(v.map((x) => hodl(x, 'il'))),
      age: median(v.map((x) => num(x.age))),
      networks: [...new Set(v.map((x) => x.network))],
      pairs: pairs.slice(0, 4),
      pairCount: pairs.length,
      // A wallet running 200 meme pairs is a different animal from one running
      // three WETH/USDC ranges; the page filters on this rather than hiding it.
      style: majors / v.length >= 0.6 ? 'major' : 'degen',
    });
  }
  return out.sort((a, b) => b.tvl - a.tvl);
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cache-Control', 's-maxage=1800, stale-while-revalidate=3600');
  const t0 = Date.now();
  try {
    const pages = await Promise.allSettled(OFFSETS.map((o) => fetchPage(o, PAGE)));
    const rows = [];
    let failed = 0;
    for (const p of pages) {
      if (p.status === 'fulfilled') rows.push(...p.value);
      else failed++;
    }
    if (!rows.length) {
      res.status(502).json({ status: 'error', error: 'revert upstream unavailable' });
      return;
    }
    const good = rows.filter(qualifies);
    const pools = aggregatePools(good);
    const wallets = aggregateWallets(good);
    res.status(200).json({
      status: 'success',
      pools: pools.slice(0, 60),
      wallets: wallets.slice(0, 60),
      meta: {
        sampled: rows.length,
        qualified: good.length,
        pagesFailed: failed,
        poolsFound: pools.length,
        walletsFound: wallets.length,
        band: [OFFSETS[0], OFFSETS[OFFSETS.length - 1]],
        tookMs: Date.now() - t0,
      },
      ts: Date.now(),
    });
  } catch (e) {
    res.status(500).json({ status: 'error', error: e?.message || 'scan failed' });
  }
}
