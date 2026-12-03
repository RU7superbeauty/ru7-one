// Vercel serverless: 单币 30 天 OI + 资金费率 + 价格 历史（Binance Futures 免 key）
// GET /api/futhist?symbol=BTC[&days=30]
//
// openInterestHist 只保留最近 30 天，period=4h × 180 根正好 30 天；
// fundingRate 用 startTime 取 30 天（8h 结算 = 90 条，4h 结算 = 180 条，1h 结算 = 720 条，limit 给 1000）；
// klines 4h × 180 根做价格叠加。三路并发，一次 3 个上游调用，边缘缓存 10 分钟。
import { UA, getFundingIntervals } from './_tradfi.js';

const FAPI = 'https://fapi.binance.com';

async function getJ(path) {
  const r = await fetch(`${FAPI}${path}`, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(8000) });
  const d = await r.json();
  if (!Array.isArray(d)) throw new Error(`${path.split('?')[0]}: ${JSON.stringify(d).slice(0, 120)}`);
  return d;
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  const q = req.query || {};
  const base = String(q.symbol || 'BTC').toUpperCase().replace(/USDT$/, '');
  const sym = base + 'USDT';
  const days = Math.min(30, Math.max(3, parseInt(q.days, 10) || 30));
  const bars = days * 6; // 4h 粒度
  const since = Date.now() - days * 86400_000;

  try {
    const [oiR, frR, kR, ivMap] = await Promise.all([
      getJ(`/futures/data/openInterestHist?symbol=${sym}&period=4h&limit=${bars}`),
      getJ(`/fapi/v1/fundingRate?symbol=${sym}&startTime=${since}&limit=1000`),
      getJ(`/fapi/v1/klines?symbol=${sym}&interval=4h&limit=${bars}`),
      getFundingIntervals(),
    ]);
    const oi = oiR.map(x => [+x.timestamp, +x.sumOpenInterest || 0, +x.sumOpenInterestValue || 0]);
    const fr = frR.map(x => [+x.fundingTime, +x.fundingRate || 0]);
    const px = kR.map(k => [+k[0], +k[4]]);
    const last = px[px.length - 1];
    const frIntervalH = ivMap.get(sym) || 8;
    // 摘要：当前 OI、30 天最高/最低、费率近 7 天均值（折成 8h 口径）与年化
    const oiUsd = oi.length ? oi[oi.length - 1][2] : 0;
    const oiMax = oi.reduce((m, x) => Math.max(m, x[2]), 0);
    const oiMin = oi.reduce((m, x) => (x[2] > 0 ? Math.min(m, x[2]) : m), Infinity);
    const fr7 = fr.filter(x => x[0] > Date.now() - 7 * 86400_000);
    const frAvg7 = fr7.length ? fr7.reduce((s, x) => s + x[1], 0) / fr7.length : 0;
    const frAvg7_8h = frAvg7 * (8 / frIntervalH);
    res.setHeader('Cache-Control', 's-maxage=600, stale-while-revalidate=1200');
    res.status(200).json({
      symbol: base, days, frIntervalH,
      price: last ? last[1] : null,
      oi, fr, px,
      summary: {
        oiUsd, oiMax, oiMin: isFinite(oiMin) ? oiMin : 0,
        oiPctOfMax: oiMax > 0 ? +(oiUsd / oiMax * 100).toFixed(1) : null,
        frAvg7: +frAvg7.toFixed(6),
        frAvg7_8h: +frAvg7_8h.toFixed(6),
        frApr: +(frAvg7_8h * 3 * 365 * 100).toFixed(2), // 年化 %（8h × 3 × 365）
        frLast: fr.length ? fr[fr.length - 1][1] : null,
      },
      ts: Date.now(), source: 'binance-futures',
    });
  } catch (err) {
    res.setHeader('Cache-Control', 'no-store');
    res.status(500).json({ error: err.message });
  }
}
