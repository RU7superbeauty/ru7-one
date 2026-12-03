// Vercel serverless (sin1): proxy Binance + Bybit market data — bypasses geo-block
// GET /api/binance            → { tickers, funding, spot }
//   tickers/funding 里的非加密标的（代币化美股/韩股/商品/指数）带 ut 字段标记 underlyingType，
//   加密标的无此字段。前端用它把 TradFi 永续从加密排行榜里剔出去。
// GET /api/binance?mode=cex   → { binance: {coin: rate}, bybit: {coin: rate} }
// GET /api/binance?mode=earn  → { exchanges: { Bybit: [...], OKX: [...] }, total }
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36';

// ── TradFi 永续识别 ──
// Binance exchangeInfo 自带 underlyingType：COIN=加密，EQUITY/HK_EQUITY/KR_EQUITY/CN_EQUITY/
// COMMODITY/INDEX/PREMARKET=代币化股票·商品·指数。这些占全合约成交额约 25%，不剔除会污染
// 涨幅/成交额/OI/净流排行。exchangeInfo 极少变动，warm 实例内缓存 1h。
let _eiCache = { ts: 0, map: null };
async function getTradFiMap() {
  if (_eiCache.map && Date.now() - _eiCache.ts < 3600_000) return _eiCache.map;
  try {
    const r = await fetch('https://fapi.binance.com/fapi/v1/exchangeInfo', {
      headers: { 'User-Agent': UA },
      signal: AbortSignal.timeout(8000),
    });
    const d = await r.json();
    if (!Array.isArray(d?.symbols)) return _eiCache.map;
    const map = new Map();
    for (const s of d.symbols) {
      const ut = s.underlyingType;
      if (ut && ut !== 'COIN') map.set(s.symbol, ut);
    }
    if (map.size) _eiCache = { ts: Date.now(), map };
    return map;
  } catch {
    return _eiCache.map; // 拿不到就沿用旧缓存（可能为 null，前端有硬编码名单兜底）
  }
}

// Helper: parse percentage strings like "8.66%" → 8.66
function pctNum(s) {
  if (!s) return 0;
  const m = (s + '').match(/([\d.]+)/);
  return m ? parseFloat(m[1]) : 0;
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');

  const mode = req.query?.mode;

  // ── Single-symbol 24hr ticker (coin page; browser must not hit Binance directly — geo-blocked in CN) ──
  if (mode === 'ticker') {
    const symbol = (req.query.symbol || '').toString().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (!symbol) return res.status(400).json({ error: 'symbol required' });
    res.setHeader('Cache-Control', 's-maxage=30, stale-while-revalidate=60');
    const UA = { 'User-Agent': 'Mozilla/5.0 (compatible; ru7dashboard/1.0)' };
    for (const [market, url] of [['spot', `https://api.binance.com/api/v3/ticker/24hr?symbol=${symbol}`], ['futures', `https://fapi.binance.com/fapi/v1/ticker/24hr?symbol=${symbol}`]]) {
      try {
        const r = await fetch(url, { headers: UA, signal: AbortSignal.timeout(6000) });
        if (!r.ok) continue;
        const t = await r.json();
        if (!t?.lastPrice) continue;
        return res.status(200).json({ market, symbol, lastPrice: t.lastPrice, priceChangePercent: t.priceChangePercent, quoteVolume: t.quoteVolume, highPrice: t.highPrice, lowPrice: t.lowPrice, volume: t.volume });
      } catch {}
    }
    res.setHeader('Cache-Control', 's-maxage=60');
    return res.status(404).json({ error: 'not_found', symbol });
  }

  // ── CEX Earn Products ──
  if (mode === 'earn') {
    res.setHeader('Cache-Control', 's-maxage=300, stale-while-revalidate=600');
    try {
      const exchanges = {};
      const results = await Promise.allSettled([
        // [0] Bybit Flexible Savings
        fetch('https://api.bybit.com/v5/earn/product?category=FlexibleSaving&pageSize=100', {
          headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(10000),
        }).then(r => r.json()),
        // [1] OKX Simple Earn lending rates
        fetch('https://www.okx.com/api/v5/finance/savings/lending-rate-summary', {
          headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(10000),
        }).then(r => r.json()),
        // [2] Binance staking APR via public page data (fallback: static known rates)
        fetch('https://www.binance.com/bapi/composite/v1/public/market/hot-coins?currency=USD&type=EARN&pageSize=50', {
          headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(10000),
        }).then(r => r.json()),
        // [3] Gate.io earn products (public, no auth needed)
        fetch('https://api.gateio.ws/api/v4/earn/uni/currencies', {
          headers: { 'User-Agent': UA, Accept: 'application/json' },
          signal: AbortSignal.timeout(10000),
        }).then(r => r.json()),
        // [4] HTX earn via public market data
        fetch('https://api.htx.com/market/tickers', {
          headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(10000),
        }).then(r => r.json()),
      ]);

      // Parse Bybit — estimateApr is string like "8.66%"
      const bbData = results[0].status === 'fulfilled' ? results[0].value : null;
      if (bbData?.result?.list) {
        exchanges['Bybit'] = bbData.result.list
          .filter(p => pctNum(p.estimateApr) > 0)
          .sort((a, b) => pctNum(b.estimateApr) - pctNum(a.estimateApr))
          .slice(0, 40)
          .map(p => ({
            coin: p.coin || '',
            apy: pctNum(p.estimateApr),
            tierApy: p.hasTieredApr ? 'tiered' : '',
            minPurchase: +p.minStakeAmount || 0,
            lock: 'flexible',
            type: 'Flexible Savings',
          }));
      }

      // Parse OKX — estRate is annualized rate as string like "0.01" meaning 1%
      const okxData = results[1].status === 'fulfilled' ? results[1].value : null;
      if (okxData?.data) {
        exchanges['OKX'] = okxData.data
          .filter(p => +p.estRate > 0)
          .sort((a, b) => +b.estRate - +a.estRate)
          .slice(0, 40)
          .map(p => ({
            coin: p.ccy || '',
            apy: +(+p.estRate * 100).toFixed(2),
            tierApy: '',
            minPurchase: 0,
            lock: 'flexible',
            type: 'Simple Earn',
          }));
      }

      // Parse Binance hot earn coins (if available)
      const bnData = results[2].status === 'fulfilled' ? results[2].value : null;
      if (bnData?.data) {
        const earnCoins = (Array.isArray(bnData.data) ? bnData.data : [])
          .filter(p => p.annualRate > 0 || p.maxAnnualRate > 0)
          .sort((a, b) => (b.maxAnnualRate || b.annualRate || 0) - (a.maxAnnualRate || a.annualRate || 0))
          .slice(0, 40)
          .map(p => ({
            coin: p.asset || p.symbol || '',
            apy: +((p.maxAnnualRate || p.annualRate || 0) * 100).toFixed(2),
            tierApy: p.annualRate && p.maxAnnualRate && p.annualRate !== p.maxAnnualRate
              ? (p.annualRate * 100).toFixed(2) + '~' + (p.maxAnnualRate * 100).toFixed(2) + '%' : '',
            minPurchase: 0,
            lock: 'flexible',
            type: 'Simple Earn',
          }));
        if (earnCoins.length > 0) exchanges['Binance'] = earnCoins;
      }

      // Parse Gate.io uni currencies — max_rate is hourly rate, annualize × 8760
      const gateData = results[3].status === 'fulfilled' ? results[3].value : null;
      if (Array.isArray(gateData)) {
        exchanges['Gate.io'] = gateData
          .filter(p => +p.max_rate > 0)
          .map(p => ({
            coin: (p.currency || '').toUpperCase(),
            apy: +(+p.max_rate * 8760 * 100).toFixed(2), // hourly → annual %
            tierApy: '',
            minPurchase: +p.min_lend_amount || 0,
            lock: 'flexible',
            type: 'Uni Lending (max)',
          }))
          .filter(p => p.apy > 0 && p.apy < 1000) // filter unreasonable
          .sort((a, b) => b.apy - a.apy)
          .slice(0, 40);
      }

      // Filter out exchanges with no data
      Object.keys(exchanges).forEach(k => {
        if (!exchanges[k] || exchanges[k].length === 0) delete exchanges[k];
      });

      const total = Object.values(exchanges).reduce((s, arr) => s + arr.length, 0);
      return res.status(200).json({ exchanges, total });
    } catch (err) {
      res.setHeader('Cache-Control', 'no-store');
      return res.status(502).json({ error: err.message, exchanges: {}, total: 0 });
    }
  }

  // Cross-exchange funding comparison mode
  if (mode === 'cex') {
    res.setHeader('Cache-Control', 's-maxage=30, stale-while-revalidate=60');
    try {
      const [bnRes, bbRes] = await Promise.all([
        fetch('https://fapi.binance.com/fapi/v1/premiumIndex', {
          headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(8000),
        }),
        fetch('https://api.bybit.com/v5/market/tickers?category=linear', {
          headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(8000),
        }),
      ]);
      const [bnData, bbData] = await Promise.all([bnRes.json(), bbRes.json()]);
      const binance = {};
      if (Array.isArray(bnData)) {
        bnData.forEach(f => {
          if (f.symbol?.endsWith('USDT') && !f.symbol.includes('_'))
            binance[f.symbol.replace('USDT', '')] = +f.lastFundingRate;
        });
      }
      const bybit = {};
      (bbData?.result?.list || []).forEach(t => {
        if (t.symbol?.endsWith('USDT'))
          bybit[t.symbol.replace('USDT', '')] = +t.fundingRate;
      });
      return res.status(200).json({ binance, bybit });
    } catch (err) {
      res.setHeader('Cache-Control', 'no-store');
      return res.status(502).json({ error: err.message, binance: {}, bybit: {} });
    }
  }

  // Default: Binance market data
  res.setHeader('Cache-Control', 's-maxage=20, stale-while-revalidate=40');
  try {
    const [futTickerRes, frRes, spotRes, tfMap] = await Promise.all([
      fetch('https://fapi.binance.com/fapi/v1/ticker/24hr', {
        headers: { 'User-Agent': UA },
        signal: AbortSignal.timeout(8000),
      }),
      fetch('https://fapi.binance.com/fapi/v1/premiumIndex', {
        headers: { 'User-Agent': UA },
        signal: AbortSignal.timeout(8000),
      }),
      fetch('https://api.binance.com/api/v3/ticker/24hr', {
        headers: { 'User-Agent': UA },
        signal: AbortSignal.timeout(8000),
      }),
      getTradFiMap(),
    ]);
    const [futTickers, funding, spotTickers] = await Promise.all([
      futTickerRes.json(), frRes.json(), spotRes.json(),
    ]);
    // ut 只在非加密标的上出现（EQUITY / KR_EQUITY / COMMODITY / INDEX …），前端据此拆分
    const ut = (sym) => (tfMap ? tfMap.get(sym) : null);
    const tickers = Array.isArray(futTickers)
      ? futTickers
          .filter(t => t.symbol?.endsWith('USDT') && !t.symbol.includes('_'))
          .map(({ symbol, lastPrice, priceChangePercent, quoteVolume, highPrice, lowPrice }) => {
            const u = ut(symbol);
            return u
              ? { symbol, lastPrice, priceChangePercent, quoteVolume, highPrice, lowPrice, ut: u }
              : { symbol, lastPrice, priceChangePercent, quoteVolume, highPrice, lowPrice };
          })
      : [];
    const filteredFunding = Array.isArray(funding)
      ? funding
          .filter(f => f.symbol?.endsWith('USDT') && !f.symbol.includes('_'))
          .map(({ symbol, lastFundingRate }) => {
            const u = ut(symbol);
            return u ? { symbol, lastFundingRate, ut: u } : { symbol, lastFundingRate };
          })
      : [];
    const spot = Array.isArray(spotTickers)
      ? spotTickers
          .filter(t => t.symbol?.endsWith('USDT'))
          .map(({ symbol, lastPrice }) => ({ symbol, lastPrice }))
      : [];
    res.status(200).json({ tickers, funding: filteredFunding, spot });
  } catch (err) {
    res.setHeader('Cache-Control', 'no-store');
    res.status(500).json({ error: err.message, tickers: [], funding: [], spot: [] });
  }
}
