// /api/bot1/chat → AI 对话后端的代理。
//
// 对话后端（带行情上下文的 LLM 服务）不在本仓库。配了 SIGNALS_WORKER_URL 就把
// POST 转给 `${SIGNALS_WORKER_URL}/api/bot1/chat`；没配就返回 not_configured。
//
//   GET  → { configured: boolean }   前端用它决定显示聊天框还是「未配置」提示
//   POST → 原样转发请求体与响应
export const config = { maxDuration: 40 };

const NOT_CONFIGURED = {
  zh: 'AI 对话未配置：部署你自己的对话后端，并设置环境变量 SIGNALS_WORKER_URL',
  en: 'AI chat is not configured: deploy your own chat backend and set SIGNALS_WORKER_URL',
};

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Cache-Control', 'no-store');
  if (req.method === 'OPTIONS') return res.status(204).end();

  const base = (process.env.SIGNALS_WORKER_URL || '').trim().replace(/\/+$/, '');
  if (req.method === 'GET') return res.status(200).json({ configured: !!base });
  if (req.method !== 'POST') return res.status(405).json({ error: 'method_not_allowed' });

  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch { body = {}; } }
  if (!body || typeof body !== 'object') body = {};

  if (!base) {
    return res.status(503).json({ code: 'not_configured', error: NOT_CONFIGURED[body.lang === 'en' ? 'en' : 'zh'] });
  }

  try {
    const headers = { 'Content-Type': 'application/json' };
    const fwd = req.headers['x-forwarded-for'];
    if (fwd) headers['X-Forwarded-For'] = Array.isArray(fwd) ? fwd[0] : fwd;
    const r = await fetch(`${base}/api/bot1/chat`, {
      method: 'POST', headers, body: JSON.stringify(body), signal: AbortSignal.timeout(35000),
    });
    const text = await r.text();
    res.setHeader('Content-Type', r.headers.get('content-type') || 'application/json; charset=utf-8');
    return res.status(r.status).send(text);
  } catch (e) {
    return res.status(502).json({ code: 'upstream_failed', error: `对话后端请求失败: ${e.message}` });
  }
}
