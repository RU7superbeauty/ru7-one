// Vercel serverless: Chat 邀请码校验
// POST /api/bot1/verify-invite  { code } → { ok:true } | 403 { ok:false, error }
//
// 邀请码来自环境变量 CHAT_INVITE_CODES（逗号分隔，可多个）。没配置时一律拒绝。
// 这里只做前端门禁；对话接口本身的访问控制需要在你自己的后端实现。
const MAX_LEN = 64;

function validCodes() {
  const raw = (process.env.CHAT_INVITE_CODES || '').trim();
  if (!raw) return [];
  return raw.split(',').map(s => s.trim()).filter(Boolean);
}

// 长度不同直接判否；等长时逐字符全比较，不提前 return，避免按前缀猜码
function sameCode(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Cache-Control', 'no-store');

  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'POST only' });

  try {
    let body = req.body;
    if (typeof body === 'string') { try { body = JSON.parse(body); } catch { body = {}; } }
    const code = String(body?.code ?? '').trim();

    if (!code) return res.status(400).json({ ok: false, error: '请输入邀请码' });
    if (code.length > MAX_LEN) return res.status(400).json({ ok: false, error: '邀请码格式不对' });

    const lower = code.toLowerCase();
    const hit = validCodes().some(c => sameCode(lower, c.toLowerCase()));
    if (!hit) return res.status(403).json({ ok: false, error: '邀请码错误，请重试' });

    return res.status(200).json({ ok: true, daily: 20 });
  } catch (err) {
    return res.status(500).json({ ok: false, error: '服务异常，请稍后再试' });
  }
}
