// Vercel serverless: Binance Futures 持仓量 + 15 分钟变化
// GET /api/oi[?w=1h|4h|8h|12h|24h|48h] — 按 24h 成交额取前 200 个 USDT 永续；默认 15m 变化
//
// 以前只返回当前 OI，变化量靠前端存上一次快照做差 —— 页面开头 60 秒卡在「等待第二次刷新」，
// 而且 CDN 有 30s 缓存，两次轮询很可能拿到同一份快照导致 delta 全 0。
// 改用 openInterestHist（period=15m, limit=2）：一次请求同时拿到当前值和 15 分钟前的值，
// 服务端直接算出 oiChg，前端首屏即可渲染。
import { getTradFiSet } from "./_tradfi.js";
const FAPI = "https://fapi.binance.com";
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36";
const PERIOD = '15m';
// ?w=1h|4h|8h|12h|24h|48h：改用 period=1h 的历史序列，取 首条 vs 末条 做差（跨度正好 = 窗口）。
// 不用 4h/1d 这类大周期：Binance 的桶按 UTC 对齐，period=1d limit=2 算出来是「昨日收盘至今」而非真正 24h。
const WINDOWS = { '1h': 1, '4h': 4, '8h': 8, '12h': 12, '24h': 24, '48h': 48 };

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  const w = String(req.query?.w || '').toLowerCase();
  const hours = WINDOWS[w] || 0;
  const period = hours ? '1h' : PERIOD;
  const limit = hours ? hours + 1 : 2;
  const label = hours ? w : PERIOD;
  // 小时级窗口变化慢，缓存放长一点，200 个 symbol × 49 条的抓取别每 30 秒来一次
  res.setHeader('Cache-Control', hours >= 4 ? 's-maxage=300, stale-while-revalidate=600' : hours ? 's-maxage=120, stale-while-revalidate=300' : 's-maxage=30, stale-while-revalidate=60');
  try {
    const tickerRes = await fetch(`${FAPI}/fapi/v1/ticker/24hr`, {
      headers: { 'User-Agent': UA },
      signal: AbortSignal.timeout(8000),
    });
    const tradfi = await getTradFiSet();// 服务端剔代币化股票/商品，卡片「仅加密」不再靠前端兜底
    const tickers = await tickerRes.json();
    if (!Array.isArray(tickers)) throw new Error('Binance ticker returned: ' + JSON.stringify(tickers).slice(0, 200));
    const usdt = tickers
      .filter(t => t.symbol?.endsWith("USDT") && !t.symbol.includes("_") && !tradfi.has(t.symbol))
      .sort((a, b) => (+b.quoteVolume) - (+a.quoteVolume))
      .slice(0, 300);// 300 而不是 200：韩所候补 / 市值映射要覆盖到 24h 成交 >$1M 的长尾

    const BATCH = 50;
    const all = [];
    for (let i = 0; i < usdt.length; i += BATCH) {
      const batch = usdt.slice(i, i + BATCH);
      const results = await Promise.allSettled(
        batch.map(async (t) => {
          const price = +(t.lastPrice || 0);
          const base = {
            symbol: t.symbol.replace('USDT', ''),
            price,
            chg: +(t.priceChangePercent || 0),
          };
          const signal = AbortSignal.timeout ? AbortSignal.timeout(5000) : undefined;
          const r = await fetch(
            `${FAPI}/futures/data/openInterestHist?symbol=${t.symbol}&period=${period}&limit=${limit}`,
            { headers: { 'User-Agent': UA }, signal }
          );
          const d = await r.json();
          // 返回按时间升序，最后一条是最新
          if (Array.isArray(d) && d.length) {
            const last = d[d.length - 1];
            // 首条即窗口起点；新上市币种历史不足时跨度会短于窗口，标记 span 供前端判断
            const prev = d.length > 1 ? d[0] : null;
            const spanH = prev ? Math.round((last.timestamp - prev.timestamp) / 3600000) : 0;
            const oi = +(last.sumOpenInterest || 0);
            const oiValue = +(last.sumOpenInterestValue || 0) || oi * price;
            // openInterestHist 顺带给了 CMC 流通量，× 最新价 = 市值；首页韩所候补 / Alpha 待上合约的市值列就用它
            const supply = +(last.CMCCirculatingSupply || 0);
            // 变化量按合约张数算（sumOpenInterest），不用名义价值：名义价值含价格波动，
            // 币一拉 20% 名义价值就 +20%，会把涨幅榜当成 OI 增加榜。绝对变化按当前价折 USD。
            const prevOi = prev ? +(prev.sumOpenInterest || 0) : 0;
            const oiChg = prevOi > 0 ? ((oi - prevOi) / prevOi) * 100 : null;
            return {
              ...base,
              oi,
              oiValue,
              // oiChg = 窗口内持仓量（张数）变化 %，oiChgAbs = 张数变化 × 当前价（USD）
              oiChg: oiChg == null ? null : +oiChg.toFixed(3),
              oiChgAbs: prevOi > 0 ? (oi - prevOi) * price : null,
              supply: supply || null,
              mcap: supply > 0 ? supply * price : null,
              ...(hours ? { spanH } : {}),
            };
          }
          // 历史接口偶发失败时退回快照接口，只是没有变化量
          const r2 = await fetch(`${FAPI}/fapi/v1/openInterest?symbol=${t.symbol}`, {
            headers: { 'User-Agent': UA },
            signal: AbortSignal.timeout(5000),
          });
          const d2 = await r2.json();
          const oi = +(d2?.openInterest || 0);
          return { ...base, oi, oiValue: oi * price, oiChg: null, oiChgAbs: null };
        })
      );
      for (const r of results) {
        if (r.status === 'fulfilled' && r.value && r.value.oi > 0) all.push(r.value);
      }
    }

    res.status(200).json({
      symbols: all,
      ts: Date.now(),
      period: label,
      window: label,
      source: 'binance-futures',
    });
  } catch (err) {
    res.setHeader('Cache-Control', 'no-store');
    res.status(500).json({ error: err.message, symbols: [] });
  }
}
