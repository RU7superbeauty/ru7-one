// Vercel serverless: Binance 永续「爆仓地图」估算（Coinglass liquidation-map 同类思路，免 key）
// GET /api/liqmap?symbol=BTC
//
// 思路：爆仓位 = 开仓价 × (1 ∓ 1/杠杆 ± 维持保证金率)。我们没有逐仓数据，但有逐小时 OI 与价格：
//   1. 取近 500 根 1h K 线 + 同粒度 OI 历史（Binance 只留 30 天，500h ≈ 21 天）。
//   2. 每根 K 线：先用本根 high/low 把已经打到爆仓价的旧仓位清掉（视为已被爆）。
//   3. 再对齐 OI：若剩余仓位张数 < 本根 OI，差额视为本根新开仓，按 Taker 买卖占比拆多/空，
//      按常见杠杆档 {5,10,20,25,50,100} 的经验权重摊到各爆仓价；若剩余 > 本根 OI，所有仓位等比缩减（主动平仓）。
//   4. 最终存活仓位 Σ张数 == 当前 OI，按爆仓价分桶，得到现价下方多单爆仓密度 / 上方空单爆仓密度。
// 这是模型估算（杠杆分布是假设、Taker 占比是近似），用于看「哪一带爆仓密集」，不是精确账本。
import { UA } from './_tradfi.js';

const FAPI = 'https://fapi.binance.com';
const LEV = [[5, 0.08], [10, 0.27], [20, 0.25], [25, 0.15], [50, 0.15], [100, 0.10]];
// 幸存降档用的杠杆阶梯（含比 5x 更低的档，给「扛过暴跌」的仓位落脚）
const TIERS = [100, 50, 25, 20, 10, 5, 3, 2, 1.5];
const liqOf = (side, entry, lev, mmr) => side === 'L' ? entry * (1 - 1 / lev + mmr) : entry * (1 + 1 / lev - mmr);
const ROWS = 120;

async function getJ(path) {
  const r = await fetch(`${FAPI}${path}`, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(9000) });
  const d = await r.json();
  if (!Array.isArray(d)) throw new Error(`${path.split('?')[0]}: ${JSON.stringify(d).slice(0, 120)}`);
  return d;
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  const q = req.query || {};
  const base = String(q.symbol || 'BTC').toUpperCase().replace(/USDT$/, '');
  const sym = base + 'USDT';
  const mmr = base === 'BTC' || base === 'ETH' ? 0.004 : 0.01;

  try {
    const [kl, oiH] = await Promise.all([
      getJ(`/fapi/v1/klines?symbol=${sym}&interval=1h&limit=500`),
      getJ(`/futures/data/openInterestHist?symbol=${sym}&period=1h&limit=500`),
    ]);
    if (kl.length < 24 || oiH.length < 24) throw new Error('history too short');
    const oiByTs = new Map(oiH.map(x => [+x.timestamp, +x.sumOpenInterest || 0]));
    // 对齐：OI 的 timestamp 是该小时桶的起点，与 K 线 openTime 相同；没对上的 K 线跳过
    const candles = [];
    for (const k of kl) {
      const t = +k[0];
      if (!oiByTs.has(t)) continue;
      const quote = +k[7] || 0, takerBuyQuote = +k[10] || 0;
      candles.push({
        t, high: +k[2], low: +k[3], close: +k[4],
        oi: oiByTs.get(t),
        buyFrac: quote > 0 ? Math.min(0.9, Math.max(0.1, takerBuyQuote / quote)) : 0.5,
      });
    }
    if (candles.length < 24) throw new Error('aligned history too short');

    // lots: {side:'L'|'S', liq, qty(张), lev}
    let lots = [];
    let liqLongQty = 0, liqShortQty = 0; // 回溯期内被模型判定已爆的张数（用于校准信息）
    const first = candles[0];
    const openLots = (price, qty, buyFrac) => {
      const lq = qty * buyFrac, sq = qty * (1 - buyFrac);
      for (const [lev, w] of LEV) {
        if (lq > 0) lots.push({ side: 'L', entry: price, liq: liqOf('L', price, lev, mmr), qty: lq * w, lev });
        if (sq > 0) lots.push({ side: 'S', entry: price, liq: liqOf('S', price, lev, mmr), qty: sq * w, lev });
      }
    };
    // 初始存量：回溯起点的 OI 不可能全在一根 K 线上开的，摊到前 3 天（72 根）的收盘价上，
    // 否则 5x/10x 档会在单一价位堆出假尖峰（实测 BTC 一根 481M 的柱子就是这么来的）
    const SEED = Math.min(72, Math.max(1, Math.floor(candles.length / 4)));
    for (let j = 0; j < SEED; j++) openLots(candles[j].close, first.oi / SEED, candles[j].buyFrac);
    for (let i = 1; i < candles.length; i++) {
      const c = candles[i];
      // 1) 本根 high/low 扫过的仓位视为已爆。但模型爆仓量不能超过真实 OI 降幅（+2% 容差，允许同根有新开仓抵消）：
      //    假设的杠杆分布比真实的激进时，暴跌一根会把一大片仓位判死，下一步对齐 OI 又把差额全堆回当根收盘价，
      //    形成单价位假尖峰。超出配额的「本该被爆」仓位视为低杠杆幸存：按各自开仓价逐档降杠杆重算爆仓价，
      //    直到爆仓价落在本根极值之外（开仓价不同，自然散开，不会再堆成一桶）。
      const prevOi = candles[i - 1].oi;
      let budget = Math.max(0, prevOi - c.oi) + 0.02 * prevOi;
      const hitL = [], hitS = [], keep = [];
      for (const l of lots) {
        if (l.side === 'L' && c.low <= l.liq) hitL.push(l);
        else if (l.side === 'S' && c.high >= l.liq) hitS.push(l);
        else keep.push(l);
      }
      // 价格先碰到的先爆：多单爆仓价高的先、空单爆仓价低的先
      hitL.sort((a, b) => b.liq - a.liq); hitS.sort((a, b) => a.liq - b.liq);
      const hits = c.close < candles[i - 1].close ? [...hitL, ...hitS] : [...hitS, ...hitL];
      for (const l of hits) {
        if (budget > 0) {
          const q = Math.min(l.qty, budget); budget -= q;
          if (l.side === 'L') liqLongQty += q; else liqShortQty += q;
          if (q >= l.qty) continue;
          l.qty -= q;
        }
        let ti = TIERS.indexOf(l.lev); if (ti < 0) ti = TIERS.findIndex(t => t < l.lev) - 1;
        let ok = false;
        while (++ti < TIERS.length) {
          const nl = liqOf(l.side, l.entry, TIERS[ti], mmr);
          if (l.side === 'L' ? nl < c.low : nl > c.high) { l.lev = TIERS[ti]; l.liq = nl; ok = true; break; }
        }
        if (!ok) { l.lev = TIERS[TIERS.length - 1]; l.liq = l.side === 'L' ? c.low * 0.9 : c.high * 1.1; }
        keep.push(l);
      }
      lots = keep;
      // 2) 对齐 OI
      const have = lots.reduce((s, l) => s + l.qty, 0);
      if (c.oi > have * 1.0005) {
        openLots(c.close, c.oi - have, c.buyFrac);
      } else if (c.oi < have && have > 0) {
        const f = c.oi / have;
        for (const l of lots) l.qty *= f;
      }
      // 合并过细的 lot 防止数组无限增长：每 48 根按 (side, 价格桶 0.1%) 合并一次
      if (i % 48 === 0 && lots.length > 4000) {
        const m = new Map();
        for (const l of lots) {
          const key = l.side + ':' + l.lev + ':' + Math.round(Math.log(l.liq) / 0.001);
          const e = m.get(key);
          if (e) { e.qty += l.qty; } else m.set(key, { ...l });
        }
        lots = [...m.values()];
      }
    }

    const cur = candles[candles.length - 1];
    const price = cur.close;
    // 价格区间：现价 ±25%，再按仓位分布收窄到有数据的范围（至少 ±8%）
    const liqPx = lots.map(l => l.liq);
    let lo = Math.max(price * 0.75, Math.min(...liqPx, price * 0.92));
    let hi = Math.min(price * 1.25, Math.max(...liqPx, price * 1.08));
    const step = (hi - lo) / ROWS;
    const longB = new Array(ROWS).fill(0), shortB = new Array(ROWS).fill(0);
    let outLong = 0, outShort = 0;
    for (const l of lots) {
      const usd = l.qty * l.liq;
      const idx = Math.floor((l.liq - lo) / step);
      if (idx < 0 || idx >= ROWS) { if (l.side === 'L') outLong += usd; else outShort += usd; continue; }
      if (l.side === 'L') longB[idx] += usd; else shortB[idx] += usd;
    }
    const sumRange = (arr, from, to) => arr.reduce((s, v, i) => { const p = lo + (i + 0.5) * step; return p >= from && p <= to ? s + v : s; }, 0);
    const near = {
      long5: sumRange(longB, price * 0.95, price), long10: sumRange(longB, price * 0.90, price),
      short5: sumRange(shortB, price, price * 1.05), short10: sumRange(shortB, price, price * 1.10),
    };
    const peaks = (arr) => arr.map((v, i) => ({ price: +(lo + (i + 0.5) * step).toPrecision(6), usd: v }))
      .filter(x => x.usd > 0).sort((a, b) => b.usd - a.usd).slice(0, 3);
    const totalLong = longB.reduce((s, v) => s + v, 0) + outLong;
    const totalShort = shortB.reduce((s, v) => s + v, 0) + outShort;

    res.setHeader('Cache-Control', 's-maxage=300, stale-while-revalidate=600');
    res.status(200).json({
      symbol: base, price, mmr, rows: ROWS, lo, hi, step,
      long: longB.map(v => Math.round(v)), short: shortB.map(v => Math.round(v)),
      totals: { long: Math.round(totalLong), short: Math.round(totalShort), oiUsd: Math.round(cur.oi * price) },
      near: Object.fromEntries(Object.entries(near).map(([k, v]) => [k, Math.round(v)])),
      peaks: { long: peaks(longB), short: peaks(shortB) },
      backtest: { hours: candles.length, liqLongUsd: Math.round(liqLongQty * price), liqShortUsd: Math.round(liqShortQty * price) },
      lev: LEV, ts: Date.now(), source: 'binance-futures-model',
    });
  } catch (err) {
    res.setHeader('Cache-Control', 'no-store');
    res.status(500).json({ error: err.message });
  }
}
