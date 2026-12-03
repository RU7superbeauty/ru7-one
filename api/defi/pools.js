// GET /api/defi/pools — filtered DeFiLlama yields (smaller payload for mobile)
const LLAMA = 'https://yields.llama.fi/pools';
const UA = 'Mozilla/5.0 (compatible; Ru7Dashboard/1.0)';

// 只带前端真正会读的字段 —— 这个接口在移动端也要拉，多一个字段就是 4810 行的开销。
// sigma / count / apyMean30d 是可持续性评分的输入，之前被裁掉导致前端没法做风险评估：
//   sigma      APY 波动率
//   count      历史数据点数，约等于池子存在天数
//   apyMean30d 30 日均值，用来判断当前 APY 是不是短期尖峰
const PICK = [
  'chain', 'project', 'symbol', 'tvlUsd', 'apy', 'apyBase', 'apyReward',
  'stablecoin', 'ilRisk', 'exposure', 'pool', 'outlier',
  'sigma', 'count', 'apyMean30d',
];

function slim(p) {
  const o = {};
  for (const k of PICK) if (p[k] !== undefined) o[k] = p[k];
  // predictions 是嵌套对象，只取方向判定；概率和 binnedConfidence 前端用不上
  if (p.predictions && typeof p.predictions === 'object') {
    o.predClass = p.predictions.predictedClass || null;
  }
  return o;
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cache-Control', 's-maxage=120, stale-while-revalidate=300');
  try {
    const r = await fetch(LLAMA, {
      headers: { 'User-Agent': UA },
      signal: AbortSignal.timeout(25000),
    });
    if (!r.ok) {
      res.status(502).json({ status: 'error', error: 'DeFiLlama upstream ' + r.status });
      return;
    }
    const raw = await r.json();
    const list = Array.isArray(raw?.data) ? raw.data : [];
    const data = list
      .filter((p) => p && p.tvlUsd >= 100000 && p.apy > 0 && p.apy < 1000 && !p.outlier)
      .map(slim);
    res.status(200).json({ status: 'success', data, count: data.length, ts: Date.now() });
  } catch (e) {
    res.status(500).json({ status: 'error', error: e.message || 'fetch failed' });
  }
}
