// Vercel serverless: CEX flash earn activities aggregator
// GET /api/cex-earn → { activities: [...], total }
// Sources: web3daoge.com + exchange public APIs (Bybit, OKX, Binance, Gate.io)
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36';

function pctNum(s) {
  if (!s) return 0;
  const m = (s + '').match(/([\d.]+)/);
  return m ? parseFloat(m[1]) : 0;
}

// Normalize web3daoge row → unified format
function normDaoge(row) {
  return {
    platform: row['平台'] || '',
    coin: (row['币种'] || '').toUpperCase(),
    apy: row['年化（APY）'] || '',
    lock: row['是否锁仓'] || '',
    limit: row['单个账户限额'] || '',
    startTime: row['结束时间'] ? '' : '',  // daoge doesn't always have start
    endTime: row['结束时间'] || '',
    payTime: row['派息时间'] || '',
    link: row['理财链接'] || '',
    tutorial: row['教程链接'] || '',
    source: 'web3daoge',
  };
}

// Normalize exchange API items → unified format
function normExchange(platform, item) {
  return {
    platform,
    coin: (item.coin || '').toUpperCase(),
    apy: item.apy > 0 ? item.apy.toFixed(2) + '%' : '',
    lock: item.lock === 'flexible' ? '不锁仓' : (item.lock || ''),
    limit: item.minPurchase > 0 ? '最低 ' + item.minPurchase : '',
    startTime: '',
    endTime: '长期',
    payTime: '',
    link: '',
    tutorial: '',
    source: 'api',
    type: item.type || '',
    tierApy: item.tierApy || '',
  };
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cache-Control', 's-maxage=300, stale-while-revalidate=600');

  try {
    const results = await Promise.allSettled([
      // [0] web3daoge flash activities
      fetch('https://web3daoge.com/data.json?t=' + Date.now(), {
        headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(8000),
      }).then(r => r.json()),
      // [1] Bybit Flexible Savings
      fetch('https://api.bybit.com/v5/earn/product?category=FlexibleSaving&pageSize=100', {
        headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(10000),
      }).then(r => r.json()),
      // [2] OKX Simple Earn
      fetch('https://www.okx.com/api/v5/finance/savings/lending-rate-summary', {
        headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(10000),
      }).then(r => r.json()),
      // [3] Binance Simple Earn (flexible lending)
      fetch('https://www.binance.com/bapi/earn/v1/friendly/lending/daily/product/list?status=ALL&featured=ALL&current=1&size=50', {
        headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(10000),
      }).then(r => r.json()),
      // [4] Gate.io uni lending
      fetch('https://api.gateio.ws/api/v4/earn/uni/currencies', {
        headers: { 'User-Agent': UA, Accept: 'application/json' },
        signal: AbortSignal.timeout(10000),
      }).then(r => r.json()),
    ]);

    const activities = [];

    // Parse web3daoge
    const daogeData = results[0].status === 'fulfilled' ? results[0].value : null;
    if (Array.isArray(daogeData)) {
      daogeData.forEach(row => {
        if (row['平台'] && row['币种']) activities.push(normDaoge(row));
      });
    }

    // Parse Bybit
    const bbData = results[1].status === 'fulfilled' ? results[1].value : null;
    if (bbData?.result?.list) {
      bbData.result.list
        .filter(p => pctNum(p.estimateApr) > 0)
        .sort((a, b) => pctNum(b.estimateApr) - pctNum(a.estimateApr))
        .slice(0, 30)
        .forEach(p => activities.push(normExchange('Bybit', {
          coin: p.coin, apy: pctNum(p.estimateApr),
          tierApy: p.hasTieredApr ? 'tiered' : '', lock: 'flexible',
          minPurchase: +p.minStakeAmount || 0, type: 'Flexible Savings',
        })));
    }

    // Parse OKX
    const okxData = results[2].status === 'fulfilled' ? results[2].value : null;
    if (okxData?.data) {
      okxData.data
        .filter(p => +p.estRate > 0)
        .sort((a, b) => +b.estRate - +a.estRate)
        .slice(0, 30)
        .forEach(p => activities.push(normExchange('OKX', {
          coin: p.ccy, apy: +(+p.estRate * 100).toFixed(2), lock: 'flexible',
          minPurchase: 0, type: 'Simple Earn',
        })));
    }

    // Parse Binance (flexible lending)
    const bnData = results[3].status === 'fulfilled' ? results[3].value : null;
    if (bnData?.data) {
      (Array.isArray(bnData.data) ? bnData.data : [])
        .filter(p => +p.latestAnnualInterestRate > 0)
        .sort((a, b) => +b.latestAnnualInterestRate - +a.latestAnnualInterestRate)
        .slice(0, 30)
        .forEach(p => {
          const apy = +(+p.latestAnnualInterestRate * 100).toFixed(2);
          const tiers = p.tierAnnualInterestRateList;
          let tierApy = '';
          if (Array.isArray(tiers) && tiers.length > 1) {
            const rates = tiers.map(t => (+t.annualInterestRate * 100).toFixed(2));
            tierApy = rates[0] + '~' + rates[rates.length - 1] + '%';
          }
          activities.push(normExchange('Binance', {
            coin: p.asset || p.name, apy, tierApy, lock: 'flexible',
            minPurchase: +p.minPurchaseAmount || 0, type: 'Simple Earn',
          }));
        });
    }

    // Parse Gate.io
    const gateData = results[4].status === 'fulfilled' ? results[4].value : null;
    if (Array.isArray(gateData)) {
      gateData
        .filter(p => +p.max_rate > 0)
        .map(p => ({
          coin: (p.currency || '').toUpperCase(),
          apy: +(+p.max_rate * 8760 * 100).toFixed(2),
          lock: 'flexible', minPurchase: +p.min_lend_amount || 0,
          type: 'Uni Lending',
        }))
        .filter(p => p.apy > 0 && p.apy < 1000)
        .sort((a, b) => b.apy - a.apy)
        .slice(0, 30)
        .forEach(p => activities.push(normExchange('Gate.io', p)));
    }

    return res.status(200).json({ activities, total: activities.length });
  } catch (err) {
    res.setHeader('Cache-Control', 'no-store');
    return res.status(502).json({ error: err.message, activities: [], total: 0 });
  }
}
