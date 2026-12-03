// Vercel: 期权 GEX / gamma 墙 — Polygon 期权快照聚合。
// GET /api/polygon-gex?symbol=AVGO[&expiry=2026-06-06]
// Requires env POLYGON_API_KEY（需 Polygon 期权权限）。无 key 优雅降级。
const BASE = 'https://api.polygon.io';

async function pg(path, key) {
  const url = `${BASE}${path}${path.includes('?') ? '&' : '?'}apiKey=${key}`;
  const r = await fetch(url, { signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new Error(`Polygon HTTP ${r.status}: ${(await r.text()).slice(0, 160)}`);
  return r.json();
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cache-Control', 's-maxage=300, stale-while-revalidate=900');

  const symbol = (req.query?.symbol || '').toString().toUpperCase().replace(/[^A-Z.^-]/g, '');
  if (!symbol) { res.status(400).json({ ok: false, error: 'missing symbol' }); return; }

  const key = process.env.POLYGON_API_KEY;
  if (!key) {
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json({ ok: false, symbol, error: 'POLYGON_API_KEY 未配置',
      hint: '在 Vercel 项目 env 配置 POLYGON_API_KEY（需 Polygon 期权权限）后重新部署即可启用期权 GEX' });
    return;
  }

  const expiry = (req.query?.expiry || '').toString().match(/^\d{4}-\d{2}-\d{2}$/) ? req.query.expiry : '';

  try {
    let path = `/v3/snapshot/options/${encodeURIComponent(symbol)}?limit=250`;
    if (expiry) path += `&expiration_date=${expiry}`;
    const data = await pg(path, key);
    const results = data?.results || [];
    if (!results.length) { res.status(200).json({ ok: true, symbol, expiry, spot: null, strikes: [], note: '无期权快照（代码/到期或权限）' }); return; }

    const spot = results.find(r => r.underlying_asset?.price)?.underlying_asset?.price ?? null;
    // 按行权价聚合 call/put 的 gamma×OI
    const byStrike = {};
    let callGexSum = 0, putGexSum = 0, callOI = 0, putOI = 0, ivSum = 0, ivN = 0;
    for (const c of results) {
      const k = c.details?.strike_price, type = c.details?.contract_type;
      const gamma = c.greeks?.gamma ?? 0, oi = c.open_interest ?? 0;
      const iv = c.implied_volatility ?? c.greeks?.implied_volatility;
      if (iv != null && iv > 0) { ivSum += iv; ivN++; }
      if (k == null || !type) continue;
      const gex = gamma * oi * 100 * (spot || 1); // 简化 GEX 贡献
      byStrike[k] = byStrike[k] || { strike: k, callGex: 0, putGex: 0, callOI: 0, putOI: 0 };
      if (type === 'call') { byStrike[k].callGex += gex; byStrike[k].callOI += oi; callGexSum += gex; callOI += oi; }
      else { byStrike[k].putGex += gex; byStrike[k].putOI += oi; putGexSum += gex; putOI += oi; }
    }
    const putCallRatio = callOI > 0 ? putOI / callOI : null;
    const avgIv = ivN ? ivSum / ivN : null;
    let strikes = Object.values(byStrike).sort((a, b) => a.strike - b.strike);
    // 只保留 ±20% 现价范围（更相关）
    if (spot) strikes = strikes.filter(s => Math.abs(s.strike - spot) / spot <= 0.2);
    const callWall = strikes.reduce((m, s) => (s.callGex > (m?.callGex ?? -1) ? s : m), null);
    const putWall = strikes.reduce((m, s) => (s.putGex > (m?.putGex ?? -1) ? s : m), null);
    const netGex = callGexSum - putGexSum;

    res.status(200).json({
      ok: true, symbol, expiry: expiry || '(全到期)', spot,
      netGex, netGexSign: netGex >= 0 ? 'positive' : 'negative',
      callWall: callWall ? callWall.strike : null,
      putWall: putWall ? putWall.strike : null,
      putCallRatio: putCallRatio != null ? Math.round(putCallRatio * 1000) / 1000 : null,
      avgIv: avgIv != null ? Math.round(avgIv * 10000) / 10000 : null,
      avgIvPct: avgIv != null ? Math.round(avgIv * 1000) / 10 : null,
      totalCallOI: callOI,
      totalPutOI: putOI,
      strikes: strikes.map(s => ({ strike: s.strike, callGex: Math.round(s.callGex), putGex: Math.round(s.putGex), callOI: s.callOI, putOI: s.putOI })),
      source: 'polygon',
      darkPoolNote: '暗池成交需 FINRA ATS / SqueezeMetrics 等 L2 数据源，本接口未覆盖',
      ts: Date.now(),
    });
  } catch (e) {
    res.setHeader('Cache-Control', 'no-store');
    res.status(502).json({ ok: false, symbol, error: e.message });
  }
}
