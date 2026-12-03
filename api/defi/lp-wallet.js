// GET /api/defi/lp-wallet?address=0x… — every LP position revert.finance has
// indexed for one wallet, with the fee / impermanent-loss / net decomposition
// and, where available, the price-range geometry needed to draw the position.
//
// TWO upstream routes, because neither covers everything:
//   /v1/positions/account/{addr}  — the rich one. Carries price_lower /
//     pool_price / price_upper (human-readable, no tick math), accrued fees in
//     USD, cost basis, 24h deltas, and performance against five different
//     bases. Also indexes MORE positions for a normal wallet (14 vs 11 on the
//     test address, mainnet + base rather than base alone) — but returns
//     nothing at all for the `robinhood` network.
//   /v1/positions?account={addr}  — the thin one. Fewer fields, no range
//     geometry, but it is the only one that sees Robinhood-chain positions.
// So: ask the rich one first, fall back to the thin one when it comes back
// empty, and tell the page which it got via `detail` rather than silently
// rendering an analysis view with half its inputs missing.
import { hodl, num, pairOf, isMajorPair, symbols, REVERT, UA } from './_lp-common.js';

const RICH = 'https://api.revert.finance/v1/positions/account/';
const ADDR = /^0x[a-fA-F0-9]{40}$/;
const PAGE = 100;
const MAX_PAGES = 3; // 300 positions is already more than the page can show

async function getJson(url, timeoutMs = 25000) {
  const r = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(timeoutMs) });
  if (!r.ok) throw new Error(`revert upstream ${r.status}`);
  return r.json();
}

// Range width as the LP set it: the geometric half-width, so a 0.0295–0.0334
// range reads as ±6.4% rather than an asymmetric pair of percentages.
// A full-range position spans MIN_TICK..MAX_TICK, which arrives as bounds like
// 2.9e-39 .. 3.4e+38. That is not a range anybody chose and a bar drawn for it
// is meaningless, so anything absurdly wide is reported as full-range instead.
const FULL_RANGE_PCT = 1000;

function rangeWidthPct(lo, hi) {
  if (!(lo > 0) || !(hi > lo)) return null;
  return (Math.sqrt(hi / lo) - 1) * 100;
}

// Where the pool currently trades inside the range, 0 = at the lower bound,
// 100 = at the upper. Values outside 0–100 mean the position is out of range
// and the sign says which side, which is what the bar needs to draw.
function pricePosition(lo, hi, now) {
  if (!(lo > 0) || !(hi > lo) || !(now > 0)) return null;
  return ((now - lo) / (hi - lo)) * 100;
}

function slimRich(r) {
  const [s0, s1] = symbols(r);
  const lo = num(r.price_lower), hi = num(r.price_upper), now = num(r.pool_price);
  const width = rangeWidthPct(lo, hi);
  const full = width == null || width > FULL_RANGE_PCT;
  const d = r.deltas_24h || {};
  return {
    pool: r.pool,
    nftId: r.nft_id,
    network: r.network,
    exchange: r.exchange,
    pair: pairOf(r),
    sym0: s0,
    sym1: s1,
    major: isMajorPair(r),
    feeTier: r.fee_tier ? num(r.fee_tier) / 10000 : null,
    value: num(r.underlying_value),
    inRange: r.in_range === true,
    exited: !!r.exited,
    withdrawn: !!r.has_withdrawn,
    age: num(r.age),
    feeApr: hodl(r, 'fee_apr'),
    netApr: hodl(r, 'apr'),
    roi: hodl(r, 'roi'),
    pnl: hodl(r, 'pnl'),
    il: hodl(r, 'il'),
    // ── range geometry (rich route only) ──
    priceLower: full ? null : lo || null,
    priceUpper: full ? null : hi || null,
    poolPrice: now || null,
    rangePct: full ? null : width,
    pricePos: full ? null : pricePosition(lo, hi, now),
    fullRange: full,
    // ── money actually collected, as opposed to an annualised rate ──
    feesUsd: num(r.fees_value),
    deposits: num(r.deposits_value),
    uncollected: num(r.uncollected_fees0) + num(r.uncollected_fees1) > 0,
    d24: { pnl: num(d.pnl), apr: num(d.apr), feeApr: num(d.fee_apr) },
    since: r.first_mint_ts || null,
  };
}

// The thin route has none of the geometry; keep the shape identical so the page
// renders one code path and simply finds the extra fields null.
function slimThin(r) {
  const [s0, s1] = symbols(r);
  return {
    pool: r.pool, nftId: r.nft_id, network: r.network, exchange: r.exchange,
    pair: pairOf(r), sym0: s0, sym1: s1, major: isMajorPair(r),
    feeTier: r.fee_tier ? num(r.fee_tier) / 10000 : null,
    value: num(r.underlying_value),
    inRange: r.in_range === true,
    exited: !!r.exited,
    withdrawn: !!r.has_withdrawn,
    age: num(r.age),
    feeApr: hodl(r, 'fee_apr'), netApr: hodl(r, 'apr'), roi: hodl(r, 'roi'),
    pnl: hodl(r, 'pnl'), il: hodl(r, 'il'),
    priceLower: null, priceUpper: null, poolPrice: null,
    rangePct: null, pricePos: null, fullRange: false,
    feesUsd: null, deposits: null, uncollected: false,
    d24: null, since: null,
  };
}

async function fetchRich(address) {
  const rows = [];
  let cursor = null, total = 0, exited = 0;
  for (let i = 0; i < MAX_PAGES; i++) {
    const url = `${RICH}${address}?limit=${PAGE}` + (cursor ? `&cursor=${encodeURIComponent(cursor)}` : '');
    const j = await getJson(url, 30000);
    const data = Array.isArray(j?.data) ? j.data : [];
    rows.push(...data);
    total = j?.pagination?.total_count ?? total;
    exited = j?.exited_count ?? exited;
    cursor = j?.pagination?.has_next ? j?.pagination?.next_cursor : null;
    if (!cursor) break;
  }
  return { rows, total, exited };
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cache-Control', 's-maxage=300, stale-while-revalidate=600');
  const address = String(req.query?.address || '').trim();
  if (!ADDR.test(address)) {
    res.status(400).json({ status: 'error', error: 'bad address' });
    return;
  }
  try {
    let detail = true, exitedCount = 0, capped = false, positions = [];

    const rich = await fetchRich(address).catch(() => null);
    if (rich && rich.rows.length) {
      exitedCount = rich.exited;
      capped = rich.total > rich.rows.length;
      positions = rich.rows.map(slimRich);
    } else {
      // Robinhood-chain wallets land here, as does anything the rich index has
      // not picked up yet.
      detail = false;
      const j = await getJson(`${REVERT}?account=${address}&limit=1000`);
      const raw = Array.isArray(j?.data) ? j.data : [];
      capped = raw.length >= 1000;
      positions = raw.map(slimThin);
    }
    // Airdropped phishing NFTs ("Claim Rewards" / "Uniswap-LP.org" and friends)
    // are indexed as positions and even carry a non-zero pnl, so the tell is the
    // cost basis: nobody ever deposited into them. A genuinely closed position
    // has deposits > 0. The thin route reports no basis at all (null), so this
    // only ever fires on the rich one.
    positions = positions.filter(
      (p) => p.value > 0 || p.feesUsd > 0 || p.deposits === null || p.deposits > 0
    );
    positions.sort((a, b) => b.value - a.value);

    // Open positions only for the headline — a wallet's closed history says
    // nothing about what its capital is earning right now.
    const open = positions.filter((p) => !p.exited && !p.withdrawn);
    const value = open.reduce((s, p) => s + p.value, 0);
    // Capital-weighted, not a plain mean: a $2k range at 400% must not outweigh
    // a $500k range at 12%.
    const wavg = (k) => (value > 0 ? open.reduce((s, p) => s + p[k] * p.value, 0) / value : 0);
    const feesUsd = open.reduce((s, p) => s + (p.feesUsd || 0), 0);

    res.status(200).json({
      status: 'success',
      address,
      detail,
      summary: {
        total: positions.length,
        open: open.length,
        inRange: open.filter((p) => p.inRange).length,
        value,
        feeApr: wavg('feeApr'),
        netApr: wavg('netApr'),
        roi: wavg('roi'),
        il: open.reduce((s, p) => s + p.il, 0),
        pnl: open.reduce((s, p) => s + p.pnl, 0),
        feesUsd: detail ? feesUsd : null,
        networks: [...new Set(open.map((p) => p.network))],
        pairs: [...new Set(open.map((p) => p.pair))].length,
        medianAge: open.length
          ? [...open.map((p) => p.age)].sort((a, b) => a - b)[open.length >> 1]
          : 0,
        exited: exitedCount,
      },
      positions: positions.slice(0, 300),
      truncated: positions.length > 300,
      capped,
      ts: Date.now(),
    });
  } catch (e) {
    res.status(500).json({ status: 'error', error: e?.message || 'lookup failed' });
  }
}
