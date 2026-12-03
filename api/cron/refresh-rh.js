// Vercel Cron：每 30 分钟把 Robinhood 生态那几个接口在后台跑一遍，
// 让边缘缓存始终是热的 —— 读者永远不用等上游（这些上游一慢就是十几秒）。
//
// 为什么需要：/api/rhchain?type=tokens 缓存 10 分钟、holders 30 分钟、/api/ladder 15 分钟。
// 没人踩的时候缓存会过期，下一个访客就得站在原地等 CoinGecko / Robinscan / DexScreener 全跑一轮。
// 定时任务替他们等。
//
// 幂等、无副作用：只是 GET 自己的公开接口把缓存焐热，没有写操作，所以不加鉴权也无所谓。
const TARGETS = [
  '/api/rhchain?type=tokens',
  '/api/rhchain?type=holders',
  '/api/rhchain?type=activity',
  '/api/ladder',
];

export default async function handler(req, res) {
  const host = req.headers['x-forwarded-host'] || req.headers.host || 'ru7.one';
  const out = [];
  // 串行跑：这几个接口本来就会互相调用（ladder 会读 tokens），并发只会把上游打得更凶。
  for (const path of TARGETS) {
    const t0 = Date.now();
    try {
      const r = await fetch(`https://${host}${path}`, {
        headers: { 'User-Agent': 'ru7-cron' }, signal: AbortSignal.timeout(60000),
      });
      const j = await r.json().catch(() => ({}));
      out.push({ path, status: r.status, ms: Date.now() - t0, ok: j?.ok !== false, cache: r.headers.get('x-vercel-cache') });
    } catch (e) {
      out.push({ path, error: e.message, ms: Date.now() - t0 });
    }
  }
  res.setHeader('Cache-Control', 'no-store');
  return res.status(200).json({ ok: true, ts: Date.now(), warmed: out });
}
