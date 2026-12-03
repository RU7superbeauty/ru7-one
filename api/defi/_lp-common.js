// Shared helpers for the /lp page endpoints. Upstream is revert.finance's public
// (unauthenticated) positions API — the same data revert.finance/lpagent surface.
//
// Two things about the upstream shape drive every decision below:
//   1. It is GLOBALLY SORTED BY APR DESC and only honours limit/offset/network/account.
//      offset=0 is therefore NOT a sample, it is the extreme tail: sub-day positions
//      whose "APR" is impermanent loss annualised (apr ≈ il, fee_apr = 0).
//   2. `performance.hodl` is measured against holding the two tokens instead —
//      so `il` is already the LP-vs-HODL gap and `fee_apr` is the only field that
//      represents actual fee income. Rank on fee_apr, never on apr.
export const REVERT = 'https://api.revert.finance/v1/positions';
export const UA = 'Mozilla/5.0 (compatible; Ru7Dashboard/1.0)';

// Blue-chip set — used to split "主流对" LPs from the meme-pair LP bots, which
// otherwise own the top of every leaderboard on position count alone.
export const MAJORS = new Set([
  'WETH', 'ETH', 'USDC', 'USDT', 'DAI', 'WBTC', 'CBBTC', 'TBTC', 'USDG', 'USDS',
  'WSTETH', 'RETH', 'WEETH', 'CBETH', 'SOL', 'LINK', 'UNI', 'AERO', 'HYPE', 'AAVE',
  'USDE', 'SUSDE', 'FRAX', 'LUSD', 'GHO', 'PYUSD', 'USDBC', 'WELL', 'OP', 'ARB',
]);

export function num(v) {
  const n = typeof v === 'number' ? v : parseFloat(v);
  return Number.isFinite(n) ? n : 0;
}

export function hodl(r, k) {
  const p = r?.performance?.hodl;
  return p ? num(p[k]) : 0;
}

export function symbols(r) {
  const t = r?.tokens || {};
  const a = t[r?.token0]?.symbol || '?';
  const b = t[r?.token1]?.symbol || '?';
  return [a, b];
}

export function pairOf(r) {
  return symbols(r).join('/');
}

export function isMajorPair(r) {
  const [a, b] = symbols(r);
  return MAJORS.has(a.toUpperCase()) && MAJORS.has(b.toUpperCase());
}

export function median(arr) {
  if (!arr.length) return 0;
  const s = [...arr].sort((x, y) => x - y);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

export async function fetchPage(offset, limit, timeoutMs = 40000) {
  const url = `${REVERT}?limit=${limit}&offset=${offset}`;
  const r = await fetch(url, {
    headers: { 'User-Agent': UA },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!r.ok) throw new Error(`revert ${r.status} @${offset}`);
  const j = await r.json();
  return Array.isArray(j?.data) ? j.data : [];
}
