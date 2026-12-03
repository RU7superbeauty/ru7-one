// GET /api/sig/{type} → 信号 Worker 的代理。
//
// 信号（trade-picks / s-tier / market-digest …）由一个独立的后端产出，不在本仓库。
// 配了 SIGNALS_WORKER_URL 就把请求转给 `${SIGNALS_WORKER_URL}/api/signals/{type}`；
// 没配就明确返回 not_configured，前端据此显示「未配置」而不是一片空白。
const TYPE_RE = /^[a-z0-9-]{1,40}$/;

export const config = { maxDuration: 20 };

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'GET') return res.status(405).json({ error: 'method_not_allowed' });

  const base = (process.env.SIGNALS_WORKER_URL || '').trim().replace(/\/+$/, '');
  if (!base) {
    res.setHeader('Cache-Control', 'no-store');
    return res.status(503).json({
      error: 'not_configured',
      message: '信号服务未配置：部署你自己的信号后端，并设置环境变量 SIGNALS_WORKER_URL',
    });
  }

  const { type, ...rest } = req.query || {};
  if (!TYPE_RE.test(String(type || ''))) return res.status(400).json({ error: 'bad_type' });

  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(rest)) qs.append(k, Array.isArray(v) ? v[0] : String(v));
  const url = `${base}/api/signals/${type}${qs.toString() ? '?' + qs : ''}`;

  try {
    const r = await fetch(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(12000) });
    const body = await r.text();
    res.setHeader('Content-Type', r.headers.get('content-type') || 'application/json; charset=utf-8');
    return res.status(r.status).send(body);
  } catch (e) {
    res.setHeader('Cache-Control', 'no-store');
    return res.status(502).json({ error: 'upstream_failed', message: e.message });
  }
}
