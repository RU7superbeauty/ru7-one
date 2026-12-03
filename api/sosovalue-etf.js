// Vercel: 美股 BTC/ETH 现货 ETF 资金流 — SoSoValue Open API。
// GET /api/sosovalue-etf   → { ok, btc:{date,netInflow}, eth:{date,netInflow} }
// Requires env SOSOVALUE_API_KEY（Demo 免费，20 次/分）。无 key 优雅降级。
const BASE = 'https://openapi.sosovalue.com/openapi/v1';

async function summary(symbol, key) {
  const url = `${BASE}/etfs/summary-history?symbol=${symbol}&country_code=US&limit=5`;
  const r = await fetch(url, { headers: { 'x-soso-api-key': key, Accept: 'application/json' }, signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new Error(`SoSoValue ${symbol} HTTP ${r.status}`);
  const j = await r.json();
  // 兼容多种包裹：data.list / data / list / 直接数组
  const arr = j?.data?.list || j?.data || j?.list || (Array.isArray(j) ? j : []);
  if (!Array.isArray(arr) || !arr.length) return null;
  // 取最近一条（按 date 降序首条）
  const sorted = arr.slice().sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));
  const top = sorted[0];
  const num = (...keys) => { for (const k of keys) if (top[k] != null) return Number(top[k]); return null; };
  return {
    date: (top.date || '').toString().slice(0, 10),
    netInflow: num('total_net_inflow', 'totalNetInflow', 'net_inflow', 'netInflow'),
    netAssets: num('total_net_assets', 'totalNetAssets', 'net_assets'),
    cumInflow: num('cum_net_inflow', 'cumNetInflow', 'cum_inflow'),
  };
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cache-Control', 's-maxage=900, stale-while-revalidate=3600');

  const key = process.env.SOSOVALUE_API_KEY;
  if (!key) {
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json({ ok: false, error: 'SOSOVALUE_API_KEY 未配置', hint: '配置 SOSOVALUE_API_KEY 后启用 SoSoValue ETF 资金流' });
    return;
  }

  try {
    const [btc, eth] = await Promise.allSettled([summary('BTC', key), summary('ETH', key)]);
    res.status(200).json({
      ok: true,
      btc: btc.status === 'fulfilled' ? btc.value : null,
      eth: eth.status === 'fulfilled' ? eth.value : null,
      source: 'sosovalue', ts: Date.now(),
    });
  } catch (e) {
    res.setHeader('Cache-Control', 'no-store');
    res.status(502).json({ ok: false, error: e.message });
  }
}
