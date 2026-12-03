// Vercel serverless: 大户动向 / 链上资金流
// GET /api/whale?type=whale|gas|exchange-flow|stable-flow|bundle
// whale = 合约主动买卖净额 + OI +（可选）交易所 ETH/稳定币流向合成（Whale Alert 已下线）
// Requires env: ETHERSCAN_API_KEY（chain 部分）；合约部分仅需 Binance 公开接口

const ETHERSCAN_V2 = 'https://api.etherscan.io/v2/api';

// 2026-11-05 再换一轮（上一轮 10-16 选的 Binance 14 / OKX 0xA7EF 到 10 月底又休眠了，卡片又回到永远「无大额」）。
// 本轮方法：Blockscout 的 OLI 标签库拉四家全部标注地址 → 逐个测近 6h/24h 链上流水；币安的提现/归集钱包
// OLI 没标注，是顺着 Binance 28 与 Gas Supplier 的转账链找到的（6h 内各 1,300-2,400 ETH 流水，可信）。
// 实测 6h 流水（2026-11-05 05:40 UTC）：
//   binance  0xd918… 提现热钱包 out 1,402 ETH / in 2,359 ETH；0x690c… 充值归集 in 1,498 ETH；Binance 28 零星
//   okx      OKX: Hot Wallet 3 out 280 / in 486 ETH；OKX 207 out 606 / in 10,642 ETH
//   kraken   Kraken 246 out 224 ETH；Kraken 245 零星（Kraken 的 ETH 主热钱包没找到，覆盖偏低，宁缺毋假）
//   coinbase Coinbase 5 out 3,824 ETH；Coinbase: Miscellaneous out 90 / in 47 ETH（原 Coinbase 10 已休眠，删）
// 同一家内部互转（提现钱包 ← 归集钱包）在下面聚合时剔除，不然会同时记成一笔流入和一笔流出。
// 休眠判定法：Blockscout /api/v2/addresses/<addr>/transactions?filter=from 看 newest 时间戳；再掉队就照此再换。
const EXCHANGE_WALLETS = {
  binance:  ['0xd9188a1f280d81558ec2c9879800163dfc02aa51', '0x690c3eebf6ee237f00fc96f9766282f096c191cc', '0x5a52E96BAcdaBb82fd05763E25335261B270Efcb'], // 提现热钱包 / 充值归集 / Binance 28
  coinbase: ['0xb5d85CBf7cB3EE0D56b3bB207D5Fc4B82f43F511', '0xa090e606e30bd747d4e6245a1517ebe430f0057e'], // Coinbase 5 / Coinbase: Miscellaneous
  okx:      ['0xa9ac43f5b5e38155a288d1a01d2cbc4478e14573', '0x0003b5aa5e30e97fcc596bb5d0f3a75255e08d4e'], // OKX: Hot Wallet 3 / OKX 207
  kraken:   ['0xd2dd7b597fd2435b6db61ddf48544fd931e6869f', '0x7dafba1d69f6c01ae7567ffd7b046ca03b706f83'], // Kraken 246 / 245
};
// Etherscan 只能按最近 N 笔取，热钱包流水极快（币安 50 笔 ≈ 几分钟），所以
// 「6 小时窗口」必须按实际拿到的最老一笔来定，并把覆盖时长回传给前端。
const FLOW_WINDOW_SEC = 6 * 3600;
const FLOW_PAGE = 1500;        // Etherscan 单页上限 10000；1500 对币安热钱包约覆盖数小时
const FLOW_MIN_COVER_SEC = 2 * 3600; // 覆盖不足 2h 不出方向信号
function coverLabel(sec) {
  if (!isFinite(sec) || sec <= 0) return '0 分钟';
  if (sec < 3600) return Math.round(sec / 60) + ' 分钟';
  return (sec / 3600).toFixed(1).replace(/\.0$/, '') + ' 小时';
}
let _tfCache = { ts: 0, set: null };
// 非加密永续（代币化股票/商品/指数）集合，来自 Binance exchangeInfo.underlyingType，1h 缓存
async function getTradFiSet() {
  if (_tfCache.set && Date.now() - _tfCache.ts < 3600_000) return _tfCache.set;
  try {
    const r = await fetch('https://fapi.binance.com/fapi/v1/exchangeInfo', { headers: BN_HDR, signal: AbortSignal.timeout(8000) });
    const d = await r.json();
    const set = new Set();
    for (const x of d?.symbols || []) if (x.underlyingType && x.underlyingType !== 'COIN') set.add(x.symbol);
    if (set.size) _tfCache = { ts: Date.now(), set };
    return set;
  } catch { return _tfCache.set || new Set(); }
}

const STABLECOIN_CONTRACTS = {
  USDT: '0xdAC17F958D2ee523a2206206994597C13D831ec7',
  USDC: '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48',
};

async function fetchJSON(url, timeout = 10000) {
  const r = await fetch(url, { signal: AbortSignal.timeout(timeout) });
  return r.json();
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function cleanKey(v) {
  let s = (v || '').toString().trim();
  s = s.replace(/^["']|["']$/g, '');
  s = s.replace(/\\r\\n$/i, '').replace(/[\r\n]+$/g, '');
  return s;
}

// Etherscan fetch with 1 retry. Distinguishes a legit empty result
// (status "0" + array result, e.g. "No transactions found") from a real
// failure (rate-limit "NOTOK" returns result as a string, or a throw).
// Returns the parsed body on success, or null after both attempts fail.
// Etherscan free tier is ~5 rps shared by every concurrent invocation (whale / exchange-flow / stable-flow
// are requested together by the page) → "Max rate limit reached" is common. Retry up to 3× with backoff.
async function fetchEtherscan(url, timeout = 10000) {
  const delays = [400, 900, 1600];
  for (let attempt = 0; attempt <= delays.length; attempt++) {
    try {
      const data = await fetchJSON(url, timeout);
      if (data && (data.status === '1' || (data.status === '0' && Array.isArray(data.result)))) return data;
      const msg = String(data?.result || data?.message || '');
      if (!/rate limit|Max calls|busy/i.test(msg) && attempt >= 1) break; // real errors: stop after one retry
    } catch { /* fall through to retry */ }
    if (attempt < delays.length) await sleep(delays[attempt] + Math.floor(Math.random() * 200));
  }
  return null;
}

// Run async tasks with bounded concurrency to stay under Etherscan's
// free-tier ~5 rps. Preserves input order in the result array.
async function mapLimit(items, limit, fn) {
  const results = new Array(items.length);
  let cursor = 0;
  async function worker() {
    while (cursor < items.length) {
      const idx = cursor++;
      results[idx] = await fn(items[idx], idx);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

// ── 大户动向 v2：Whale Alert 已下线，改用站内已有数据合成 ──
// 合约主动买卖净额（Taker）+ BTC/ETH 持仓量变化 +（可选）链上交易所 ETH/稳定币流向
const BN_HDR = { 'User-Agent': 'Mozilla/5.0 (compatible; RU7Dashboard/1.0)' };

async function getFuturesTakerPulse() {
  const tickerRes = await fetch('https://fapi.binance.com/fapi/v1/ticker/24hr', {
    headers: BN_HDR,
    signal: AbortSignal.timeout(8000),
  });
  const tickers = await tickerRes.json();
  if (!Array.isArray(tickers)) throw new Error('Binance ticker failed');

  const tradfi = await getTradFiSet();
  const usdt = tickers
    .filter((t) => t.symbol?.endsWith('USDT') && !t.symbol.includes('_') && !tradfi.has(t.symbol)) // 剔代币化股票/商品
    .sort((a, b) => (+b.quoteVolume) - (+a.quoteVolume))
    .slice(0, 50);

  const results = [];
  const BATCH = 40;
  for (let i = 0; i < usdt.length; i += BATCH) {
    const batch = usdt.slice(i, i + BATCH);
    const settled = await Promise.allSettled(
      batch.map(async (t) => {
        const r = await fetch(
          `https://fapi.binance.com/fapi/v1/klines?symbol=${t.symbol}&interval=4h&limit=7`,
          { headers: BN_HDR, signal: AbortSignal.timeout(5000) },
        );
        const klines = await r.json();
        if (!Array.isArray(klines) || !klines.length) return null;
        const closed = klines.slice(0, -1).slice(-6);
        if (!closed.length) return null;
        let quoteVol = 0;
        let takerBuyVol = 0;
        for (const k of closed) {
          quoteVol += +k[7] || 0;
          takerBuyVol += +k[10] || 0;
        }
        const netFlow = 2 * takerBuyVol - quoteVol;
        return {
          symbol: t.symbol.replace('USDT', ''),
          netFlow,
          netFlowPct: quoteVol > 0 ? (netFlow / quoteVol) * 100 : 0,
          quoteVol,
          chg: +(t.priceChangePercent || 0),
        };
      }),
    );
    for (const s of settled) if (s.status === 'fulfilled' && s.value) results.push(s.value);
  }
  return results;
}

async function getOiDelta(symbol) {
  try {
    const r = await fetch(
      `https://fapi.binance.com/futures/data/openInterestHist?symbol=${symbol}&period=1h&limit=7`,
      { headers: BN_HDR, signal: AbortSignal.timeout(6000) },
    );
    const rows = await r.json();
    if (!Array.isArray(rows) || rows.length < 2) return null;
    // 变化率按合约张数（sumOpenInterest）算，名义价值含价格波动会把涨跌当成 OI 增减
    const first = +rows[0].sumOpenInterest || 0;
    const last = +rows[rows.length - 1].sumOpenInterest || 0;
    const lastUsd = +rows[rows.length - 1].sumOpenInterestValue || 0;
    if (!first) return null;
    return {
      symbol: symbol.replace('USDT', ''),
      oiUsd: lastUsd,
      oiChgPct: ((last - first) / first) * 100,
      windowHours: rows.length - 1,
    };
  } catch {
    return null;
  }
}

function fmtM(v) {
  const n = Math.abs(v);
  if (n >= 1e9) return (v / 1e9).toFixed(2) + 'B';
  if (n >= 1e6) return (v / 1e6).toFixed(1) + 'M';
  if (n >= 1e3) return (v / 1e3).toFixed(0) + 'K';
  return String(Math.round(v));
}

async function getWhalePulse() {
  const [takerRes, btcOi, ethOi] = await Promise.allSettled([
    getFuturesTakerPulse(),
    getOiDelta('BTCUSDT'),
    getOiDelta('ETHUSDT'),
  ]);

  if (takerRes.status !== 'fulfilled') {
    throw new Error(takerRes.reason?.message || 'taker pulse failed');
  }
  const symbols = takerRes.value;
  const buyPressure = [...symbols].filter((s) => s.netFlow > 0).sort((a, b) => b.netFlow - a.netFlow).slice(0, 8);
  const sellPressure = [...symbols].filter((s) => s.netFlow < 0).sort((a, b) => a.netFlow - b.netFlow).slice(0, 8);
  const btc = symbols.find((s) => s.symbol === 'BTC') || null;
  const eth = symbols.find((s) => s.symbol === 'ETH') || null;
  const oi = {
    btc: btcOi.status === 'fulfilled' ? btcOi.value : null,
    eth: ethOi.status === 'fulfilled' ? ethOi.value : null,
  };

  // 合约侧合成偏向（链上 ETH/稳定币由前端叠到已有 exchange-flow / stable-flow）
  let score = 0;
  const reasons = [];
  if (btc) {
    if (btc.netFlow > 80_000_000) { score += 2; reasons.push(`BTC主动买 $${fmtM(btc.netFlow)}`); }
    else if (btc.netFlow < -80_000_000) { score -= 2; reasons.push(`BTC主动卖 $${fmtM(Math.abs(btc.netFlow))}`); }
    else if (btc.netFlow > 30_000_000) { score += 1; reasons.push(`BTC偏多 $${fmtM(btc.netFlow)}`); }
    else if (btc.netFlow < -30_000_000) { score -= 1; reasons.push(`BTC偏空 $${fmtM(Math.abs(btc.netFlow))}`); }
  }
  if (eth) {
    if (eth.netFlow > 40_000_000) { score += 1; reasons.push(`ETH主动买 $${fmtM(eth.netFlow)}`); }
    else if (eth.netFlow < -40_000_000) { score -= 1; reasons.push(`ETH主动卖 $${fmtM(Math.abs(eth.netFlow))}`); }
  }
  if (oi.btc && Math.abs(oi.btc.oiChgPct) >= 1.5) {
    if (oi.btc.oiChgPct > 0 && btc?.netFlow > 0) { score += 1; reasons.push(`BTC持仓+${oi.btc.oiChgPct.toFixed(1)}%且主动买`); }
    else if (oi.btc.oiChgPct > 0 && btc?.netFlow < 0) { score -= 1; reasons.push(`BTC持仓+${oi.btc.oiChgPct.toFixed(1)}%但主动卖`); }
    else if (oi.btc.oiChgPct < -1.5) { reasons.push(`BTC持仓${oi.btc.oiChgPct.toFixed(1)}%`); }
  }

  const bias = score >= 2 ? 'bullish' : score <= -2 ? 'bearish' : 'neutral';
  const netTaker = (btc?.netFlow || 0) + (eth?.netFlow || 0);

  return {
    ts: Date.now(),
    windowHours: 24,
    source: 'ru7-composite',
    unavailable: false,
    version: 2,
    futures: {
      window: '24h-rolling-taker',
      btc,
      eth,
      oi,
      buyPressure,
      sellPressure,
      scanned: symbols.length,
    },
    signal: {
      bias,
      score,
      netFlowUSD: netTaker,
      signals: reasons.slice(0, 6),
    },
    summary: {
      total: buyPressure.length + sellPressure.length,
      toExchangeUSD: Math.round(Math.max(0, -netTaker)),
      toExchangeCount: sellPressure.length,
      fromExchangeUSD: Math.round(Math.max(0, netTaker)),
      fromExchangeCount: buyPressure.length,
      mintUSD: 0,
      burnUSD: 0,
    },
    transactions: [],
  };
}

// ── Etherscan: Gas oracle ──
async function getGas(key) {
  const data = await fetchJSON(`${ETHERSCAN_V2}?chainid=1&module=gastracker&action=gasoracle&apikey=${key}`);
  if (data?.status !== '1') throw new Error(data?.result || data?.message || 'etherscan gas fetch failed');
  return {
    low: parseFloat(data.result.SafeGasPrice),
    avg: parseFloat(data.result.ProposeGasPrice),
    high: parseFloat(data.result.FastGasPrice),
    baseFee: parseFloat(data.result.suggestBaseFee || 0),
  };
}

// ── Etherscan: Multi-exchange ETH flow ──
async function getExchangeFlow(key) {
  const perExchange = {};
  const entries = Object.entries(EXCHANGE_WALLETS);
  const now = Date.now() / 1000;

  // 每家：各地址各拉最近 FLOW_PAGE 笔，实际覆盖 = now - 最老一笔；窗口 = min(6h, 各地址覆盖的最小值)
  await mapLimit(entries, 2, async ([name, addrs]) => {
    const perAddr = [];
    for (const addr of addrs) {
      const data = await fetchEtherscan(`${ETHERSCAN_V2}?chainid=1&module=account&action=txlist&address=${addr}&startblock=0&endblock=99999999&page=1&offset=${FLOW_PAGE}&sort=desc&apikey=${key}`);
      if (!data || !Array.isArray(data.result)) { perAddr.push(null); continue; }
      const list = data.result;
      const oldest = list.length ? parseInt(list[list.length - 1].timeStamp) : now;
      // 拿满一页说明还有更老的没取到 → 覆盖只到最老一笔；没拿满说明 6h 内全在这了
      const coverSec = list.length >= FLOW_PAGE ? Math.max(0, now - oldest) : FLOW_WINDOW_SEC;
      perAddr.push({ addr: addr.toLowerCase(), list, coverSec });
    }
    if (perAddr.every((x) => !x)) { perExchange[name] = { ok: false, error: 'fetch_failed' }; return; }
    const okAddr = perAddr.filter(Boolean);
    const coverSec = Math.min(FLOW_WINDOW_SEC, ...okAddr.map((x) => x.coverSec));
    const txs = [];
    let inflow = 0, outflow = 0;
    const own = new Set(addrs.map((a) => a.toLowerCase()));
    const seenHash = new Set();
    for (const { addr, list } of okAddr) {
      for (const tx of list) {
        if (now - parseInt(tx.timeStamp) > coverSec) continue;
        if (tx.isError === '1') continue;
        // 同一家内部互转（归集 → 提现钱包）不是用户资金进出；同一笔也会出现在两个地址的列表里，只记一次
        if (own.has((tx.from || '').toLowerCase()) && own.has((tx.to || '').toLowerCase())) continue;
        if (seenHash.has(tx.hash)) continue;
        seenHash.add(tx.hash);
        const valueETH = parseInt(tx.value) / 1e18;
        if (!(valueETH >= 10)) continue;
        const isInflow = (tx.to || '').toLowerCase() === addr;
        if (isInflow) inflow += valueETH; else outflow += valueETH;
        txs.push({ hash: tx.hash, valueETH: Math.round(valueETH), isInflow, timestamp: parseInt(tx.timeStamp) });
      }
    }
    txs.sort((a, b) => b.timestamp - a.timestamp);
    perExchange[name] = { ok: true, transactions: txs.slice(0, 40), txCount: txs.length, coverSec: Math.round(coverSec), coverLabel: coverLabel(coverSec), partialAddr: okAddr.length < addrs.length, inflowETH: Math.round(inflow), outflowETH: Math.round(outflow), netFlowETH: Math.round(outflow - inflow) };
  });

  // Totals only aggregate exchanges that fetched successfully, so a failed
  // source doesn't masquerade as "zero flow".
  let totalInflow = 0, totalOutflow = 0;
  const covers = [];
  for (const ex of Object.values(perExchange)) {
    if (ex && ex.ok) { totalInflow += ex.inflowETH; totalOutflow += ex.outflowETH; covers.push(ex.coverSec); }
  }
  const failed = entries.map(([n]) => n).filter((n) => !perExchange[n]?.ok);
  const coverSec = covers.length ? Math.min(...covers) : 0;
  const coverOk = coverSec >= FLOW_MIN_COVER_SEC;
  // 阈值按 6h 定的 500 ETH，窗口短就按比例缩
  const thr = Math.max(100, 500 * coverSec / FLOW_WINDOW_SEC);

  return {
    ts: Date.now(),
    windowHours: +(coverSec / 3600).toFixed(2),
    coverage: { sec: Math.round(coverSec), label: coverLabel(coverSec), short: !coverOk, minSec: FLOW_MIN_COVER_SEC },
    perExchange,
    totalInflowETH: Math.round(totalInflow),
    totalOutflowETH: Math.round(totalOutflow),
    totalNetFlowETH: Math.round(totalOutflow - totalInflow),
    failed,
    partial: failed.length > 0,
    signal: !coverOk ? 'neutral' : totalInflow > totalOutflow + thr ? 'bearish' : totalOutflow > totalInflow + thr ? 'bullish' : 'neutral',
    note: !coverOk ? `链上数据只覆盖近 ${coverLabel(coverSec)}，不足 ${coverLabel(FLOW_MIN_COVER_SEC)}，不出方向` : null,
  };
}

// ── Etherscan: Stablecoin flow via exchange hot-wallet token transfers ──
async function getStableFlow(key) {
  const perToken = { USDT: { ok: true, toExchangeUSD: 0, fromExchangeUSD: 0, transactions: [] }, USDC: { ok: true, toExchangeUSD: 0, fromExchangeUSD: 0, transactions: [] } };
  const jobs = [];
  for (const [exName, addrs] of Object.entries(EXCHANGE_WALLETS)) {
    for (const addr of addrs) {
      for (const [symbol, contract] of Object.entries(STABLECOIN_CONTRACTS)) {
        jobs.push({ exName, addr, symbol, contract });
      }
    }
  }
  const covers = [];

  await mapLimit(jobs, 2, async ({ exName, addr, symbol, contract }) => {
    const data = await fetchEtherscan(`${ETHERSCAN_V2}?chainid=1&module=account&action=tokentx&address=${addr}&contractaddress=${contract}&page=1&offset=${FLOW_PAGE}&sort=desc&apikey=${key}`);
    if (!data || !Array.isArray(data.result)) { perToken[symbol].ok = false; return; }

    const now = Date.now() / 1000;
    const bucket = perToken[symbol];
    const addrLow = addr.toLowerCase();
    const list = data.result;
    const oldest = list.length ? parseInt(list[list.length - 1].timeStamp) : now;
    const coverSec = Math.min(FLOW_WINDOW_SEC, list.length >= FLOW_PAGE ? Math.max(0, now - oldest) : FLOW_WINDOW_SEC);
    covers.push(coverSec);

    for (const tx of list) {
      if (now - parseInt(tx.timeStamp) > coverSec) continue;
      const usd = parseInt(tx.value) / 1e6;
      if (usd < 100_000) continue;
      const toAddr = (tx.to || '').toLowerCase();
      const fromAddr = (tx.from || '').toLowerCase();
      const isIn = toAddr === addrLow;
      const isOut = fromAddr === addrLow;
      if (isIn) bucket.toExchangeUSD += usd;
      else if (isOut) bucket.fromExchangeUSD += usd;
      else continue;
      bucket.transactions.push({
        hash: tx.hash,
        exchange: exName,
        valueUSD: Math.round(usd),
        direction: isIn ? 'to_exchange' : 'from_exchange',
        timestamp: parseInt(tx.timeStamp),
      });
    }
  });

  for (const sym of Object.keys(perToken)) {
    const b = perToken[sym];
    b.toExchangeUSD = Math.round(b.toExchangeUSD);
    b.fromExchangeUSD = Math.round(b.fromExchangeUSD);
    b.transactions.sort((a, c) => c.timestamp - a.timestamp);
  }

  let totalIn = 0, totalOut = 0;
  for (const t of Object.values(perToken)) {
    if (t && t.ok) { totalIn += t.toExchangeUSD; totalOut += t.fromExchangeUSD; }
  }
  const failed = Object.keys(perToken).filter((s) => !perToken[s]?.ok);
  // 覆盖取各地址×币种里最短的那个；窗口短就不出方向，阈值也按比例缩
  const coverSec = covers.length ? Math.min(...covers) : 0;
  const coverOk = coverSec >= FLOW_MIN_COVER_SEC;
  const thr = Math.max(2_000_000, 10_000_000 * coverSec / FLOW_WINDOW_SEC);
  for (const sym of Object.keys(perToken)) perToken[sym].transactions = perToken[sym].transactions.slice(0, 40);

  return {
    ts: Date.now(),
    windowHours: +(coverSec / 3600).toFixed(2),
    coverage: { sec: Math.round(coverSec), label: coverLabel(coverSec), short: !coverOk, minSec: FLOW_MIN_COVER_SEC },
    perToken,
    totalToExchangeUSD: Math.round(totalIn),
    totalFromExchangeUSD: Math.round(totalOut),
    netFlowUSD: Math.round(totalOut - totalIn),
    failed,
    partial: failed.length > 0,
    signal: !coverOk ? 'neutral' : totalIn > totalOut + thr ? 'bearish' : totalOut > totalIn + thr ? 'bullish' : 'neutral',
    note: !coverOk ? `链上数据只覆盖近 ${coverLabel(coverSec)}，不足 ${coverLabel(FLOW_MIN_COVER_SEC)}，不出方向` : null,
  };
}

async function getOnchainBundle(etherscanKey) {
  const [exchangeFlow, whale] = await Promise.all([
    getExchangeFlow(etherscanKey),
    getWhalePulse(),
  ]);
  await sleep(200);
  const stableFlow = await getStableFlow(etherscanKey);
  return { whale, exchangeFlow, stableFlow, ts: Date.now() };
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cache-Control', 's-maxage=120, stale-while-revalidate=300');

  const { type } = req.query;

  try {
    switch (type) {
      case 'whale': {
        // Whale Alert 已下线 → 合约主动买卖净额 + BTC/ETH 持仓变化
        res.setHeader('Cache-Control', 's-maxage=60, stale-while-revalidate=180');
        return res.json(await getWhalePulse());
      }

      case 'gas': {
        const key = cleanKey(process.env.ETHERSCAN_API_KEY);
        if (!key) return res.status(500).json({ error: 'ETHERSCAN_API_KEY not configured' });
        return res.json(await getGas(key));
      }

      case 'exchange-flow': {
        const key = cleanKey(process.env.ETHERSCAN_API_KEY);
        if (!key) return res.status(500).json({ error: 'ETHERSCAN_API_KEY not configured' });
        return res.json(await getExchangeFlow(key));
      }

      case 'stable-flow': {
        const key = cleanKey(process.env.ETHERSCAN_API_KEY);
        if (!key) return res.status(500).json({ error: 'ETHERSCAN_API_KEY not configured' });
        return res.json(await getStableFlow(key));
      }

      case 'bundle': {
        const esKey = cleanKey(process.env.ETHERSCAN_API_KEY);
        if (!esKey) return res.status(500).json({ error: 'ETHERSCAN_API_KEY not configured' });
        res.setHeader('Cache-Control', 's-maxage=120, stale-while-revalidate=300');
        return res.json(await getOnchainBundle(esKey));
      }

      default:
        return res.status(400).json({ error: 'Invalid type. Use: whale, gas, exchange-flow, stable-flow, bundle' });
    }
  } catch (e) {
    return res.status(500).json({ error: e.message });
  }
}
