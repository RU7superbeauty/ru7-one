// Vercel serverless: Chat 邀请码校验
// POST /api/bot1/verify-invite  { code } → { ok:true } | 403 { ok:false, error }
//
// 背景：前端 unlockChat() 一直在打这个地址，但它以前既没有 Vercel 函数、vercel.json 也没有
// 转发到 Worker（Worker 的 api.ts 只放行 /bot1/chat），所以线上恒 404 —— 任何邀请码都解不开，
// 而且前端把 404 显示成「邀请码错误，请重试」，看起来像是码不对。
//
// 码的来源：Vercel 环境变量 CHAT_INVITE_CODES（逗号分隔，可多个）。
// 没配时回退到 'ru7vip' —— 这是这个功能最早硬编码在 index.html 里的那个码（git 历史 CHAT_CODE），
// 保证已经拿到码的人不会被这次修复挡在门外。
//
// 注意这只是「软门」：/api/bot1/chat 在 Worker 侧并不校验 inviteCode（实测空码/假码都能正常回答），
// 前端 flag 也在 localStorage 里。真正的访问控制得在 Worker 里做。
const FALLBACK_CODES = ['ru7vip'];
const MAX_LEN = 64;

function validCodes() {
  const raw = (process.env.CHAT_INVITE_CODES || '').trim();
  if (!raw) return FALLBACK_CODES;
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
