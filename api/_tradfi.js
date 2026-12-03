// 共享：Binance Futures exchangeInfo 的 underlyingType 打标。
// COIN = 加密；EQUITY / HK_EQUITY / KR_EQUITY / CN_EQUITY / COMMODITY / INDEX / PREMARKET = 代币化股票·商品·指数。
// 这些占全合约成交额约 25%，排行类接口（oi / netflow / lsratio）在服务端直接剔除，
// 不再依赖前端 state.tradfi 兜底（卡片写着「仅加密」却靠前端过滤，口径不干净）。
// exchangeInfo 极少变动，warm 实例内缓存 1h；拿不到就沿用旧缓存，再不行返回空集（前端仍有硬编码名单兜底）。
export const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36';
const FAPI = 'https://fapi.binance.com';

let _cache = { ts: 0, set: null, interval: null };

async function refresh() {
  const r = await fetch(`${FAPI}/fapi/v1/exchangeInfo`, {
    headers: { 'User-Agent': UA },
    signal: AbortSignal.timeout(8000),
  });
  const d = await r.json();
  if (!Array.isArray(d?.symbols)) throw new Error('exchangeInfo malformed');
  const set = new Set();
  for (const s of d.symbols) {
    const ut = s.underlyingType;
    if (ut && ut !== 'COIN') set.add(s.symbol);
  }
  _cache = { ..._cache, ts: Date.now(), set };
  return set;
}

/** 返回非加密标的的完整 symbol 集合（如 'SOXLUSDT'）。失败时返回旧缓存或空 Set。 */
export async function getTradFiSet() {
  if (_cache.set && Date.now() - _cache.ts < 3600_000) return _cache.set;
  try {
    return await refresh();
  } catch {
    return _cache.set || new Set();
  }
}

/** 资金费率结算周期（小时）：fundingInfo 只列非默认（非 8h）的 symbol，没列出的按 8h。缓存 1h。 */
export async function getFundingIntervals() {
  if (_cache.interval && Date.now() - _cache.ts < 3600_000) return _cache.interval;
  try {
    const r = await fetch(`${FAPI}/fapi/v1/fundingInfo`, {
      headers: { 'User-Agent': UA },
      signal: AbortSignal.timeout(6000),
    });
    const d = await r.json();
    const m = new Map();
    if (Array.isArray(d)) for (const x of d) if (x.symbol && x.fundingIntervalHours) m.set(x.symbol, +x.fundingIntervalHours);
    _cache.interval = m;
    return m;
  } catch {
    return _cache.interval || new Map();
  }
}

/** 按 24h 成交额取前 N 个加密 USDT 永续（已剔代币化股票/商品）。 */
export async function topCryptoUsdt(n = 20) {
  const [tickRes, tf] = await Promise.all([
    fetch(`${FAPI}/fapi/v1/ticker/24hr`, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(8000) }).then(r => r.json()),
    getTradFiSet(),
  ]);
  if (!Array.isArray(tickRes)) throw new Error('Binance ticker returned: ' + JSON.stringify(tickRes).slice(0, 200));
  return tickRes
    .filter(t => t.symbol?.endsWith('USDT') && !t.symbol.includes('_') && !tf.has(t.symbol))
    .sort((a, b) => (+b.quoteVolume) - (+a.quoteVolume))
    .slice(0, n);
}
