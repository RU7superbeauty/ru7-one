// Vercel: Robinhood 链上代币的 CT（Crypto Twitter）讨论热度 — Grok 的 x_search 实测，不是猜。
// GET /api/rh-ct          → { ok, ts, model, window, tokens:[{symbol, address, heat, mentions, accounts, stance, why, urls}], missing:[...] }
// GET /api/rh-ct?nc=1     → 绕过缓存重跑
//
// 为什么非 Grok 不可：这条链上的币在 CoinGecko / DexScreener 上都没有社交指标，
// 而「有没有人在聊」恰恰是交易所决定上不上币时最看重的东西之一，链上数据里完全看不到。
//
// ⚠ 符号歧义是这件事最大的坑：AI / MEME / PONS / BLAST / DELTA 这些符号在别的链上都有大票同名币，
// 直接搜 $AI 会把 Sleepless AI 的讨论算进来。所以 prompt 里给全名 + 合约前缀 + 「Robinhood 链」
// 这三个约束。⚠ 但约束不能写死成「分不清就给 0」—— 实测那样 Grok 会整批返回 0（PONS/HOOKR 明明有十来条讨论）。
const DEFAULT_MODEL = 'grok-4.3';
const CACHE_SEC = 1800;          // Grok 一次不便宜，半小时一跑，一天 ≈ 48 次
const MAX_TOKENS = 28;

const SYSTEM = `你在给一个加密交易看板测量「某个币在 X（Twitter）上有没有人聊」。
下面给你的币全部发行在 **Robinhood Chain**（Arbitrum Orbit L2，chainId 4663）上，多数是这条链上的 meme 或生态币。
这条链此刻在 X 上是有人讨论的（farming meta、发射台、上币），所以「全部给 0」几乎一定是搜漏了，不是事实。

检索办法：对每个币分别试 \`$符号\`、\`符号 Robinhood\`、\`符号 RH chain\`、以及它的全名；
这条链的语境词还有 Pons、hookr.fun、Robinhood Chain、RH chain、Robinhood App 上币。

符号撞名要处理，但别因噎废食：$AI、$MEME、$PONS、$BLAST、$DELTA、$PEPE 这些在别的链上也有同名币。
判断办法是看帖子上下文是不是这条链的盘（提到 Robinhood 链 / 发射台 / 合约地址 / 同帖出现本链其他币）。
**搜到了就如实报，只有确实一条都搜不到时才给 0**；把握不大的用 confidence 标出来，而不是直接归零。

每个币给：
- symbol：原样回传，不要改
- heat：0-5 整数。0=确实搜不到；1=零星几条；2=有人在聊；3=小范围热议；4=明显在扩散；5=刷屏
- mentions：近 24h 实际搜到的相关帖子数（整数）
- accounts：帐号 handle，最多 3 个，不带 @
- stance："bull" | "bear" | "mixed" | "none"
- confidence："high"（确定是本链那个币）| "medium" | "low"（可能混入同名币）
- why：≤30 字中文，说清热度从哪来；搜不到就写「近 24h 未搜到」
- urls：1-2 条真实原帖 URL

另外给 trending：**你在检索中实际看到的、这条链上被讨论最多的 ticker**，最多 6 个，按热度排，
不限于我给的名单（格式 [{"symbol":"","why":"≤20字"}]）。

只输出一个 JSON 对象，不要 markdown：
{"tokens":[{"symbol":"","heat":0,"mentions":0,"accounts":[],"stance":"none","confidence":"medium","why":"","urls":[]}],"trending":[{"symbol":"","why":""}]}`;

let lastGood = null;

async function xai(key, body, ms = 58000) {
  const r = await fetch('https://api.x.ai/v1/responses', {
    method: 'POST', headers: { Authorization: `Bearer ${key}`, 'content-type': 'application/json' },
    body: JSON.stringify(body), signal: AbortSignal.timeout(ms),
  });
  const text = await r.text();
  if (!r.ok) { const e = new Error(`xAI HTTP ${r.status}: ${text.slice(0, 300)}`); e.status = r.status; throw e; }
  return JSON.parse(text);
}
function parseOut(data) {
  let text = '';
  if (typeof data.output_text === 'string') text = data.output_text;
  else if (Array.isArray(data.output)) text = data.output.flatMap(o => (o.content || []).filter(c => c.type === 'output_text' || typeof c.text === 'string').map(c => c.text || '')).join('');
  const m = (text || '').trim().match(/\{[\s\S]*\}/);
  if (!m) throw new Error('Grok 未返回 JSON');
  return JSON.parse(m[0]);
}
// Grok 给的 x.com/status/<id> 缺用户名段，X 打不开 → 统一成 x.com/i/status/<id>
const fixUrl = u => String(u || '').trim()
  .replace(/^https?:\/\/(?:www\.)?(?:x|twitter)\.com\/(?:i\/web\/|i\/)?status(?:es)?\/(\d{10,25}).*$/i, 'https://x.com/i/status/$1')
  .replace(/^https?:\/\/(?:www\.)?twitter\.com\//i, 'https://x.com/');
const okUrl = u => typeof u === 'string' && /^https?:\/\/x\.com\/(i\/status\/\d+|[A-Za-z0-9_]{1,15}\/status\/\d+)/i.test(u);
const clean = s => String(s ?? '').replace(/\s+/g, ' ').trim();

// 问哪些币：拿 boards 那份（已经按综合分挑过、排掉了代币化股票与基础设施币）。
// 优先给「池深 × 持币地址」靠前的 —— 这页要的是「可能被交易所看上的币」，
// 不是当天被拉起来的那几个，后者本来就不该进上币候选。
async function pickTokens(host) {
  const r = await fetch(`https://${host}/api/rhchain?type=boards`, { signal: AbortSignal.timeout(25000) });
  if (!r.ok) throw new Error(`boards HTTP ${r.status}`);
  const b = await r.json();
  if (!b?.ok) throw new Error(b?.error || 'boards 无返回');
  const rank = t => (t.liq || 0) ** 0.5 * Math.log10(10 + (t.holders || 0)) * Math.log10(10 + (t.vol24h || 0));
  return (b.tokens || [])
    .filter(t => (t.liq || 0) >= 20000 && (t.vol24h || 0) >= 5000)
    .sort((a, b2) => rank(b2) - rank(a))
    .slice(0, MAX_TOKENS)
    .map(t => ({ symbol: t.symbol, address: t.address, name: t.name || '', liq: t.liq || 0, vol24h: t.vol24h || 0, holders: t.holders ?? null }));
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  const key = process.env.XAI_API_KEY;
  const model = process.env.XAI_MODEL || DEFAULT_MODEL;
  const host = req.headers['x-forwarded-host'] || req.headers.host || 'ru7.one';
  try {
    if (!key) throw new Error('缺少 XAI_API_KEY');
    const picks = await pickTokens(host);
    if (!picks.length) throw new Error('没有够格的币可问');
    // 一次塞 28 个符号，Grok 不会逐个去搜（实测整批返回 0）。拆成 14 个一批并发，各自搜各自的。
    const fmtList = arr => arr.map(t => `- ${t.symbol}｜全名「${t.name || t.symbol}」｜合约 ${t.address.slice(0, 10)}…${t.address.slice(-4)}`).join(String.fromCharCode(10));
    const batches = [];
    for (let i = 0; i < picks.length; i += 14) batches.push(picks.slice(i, i + 14));
    const results = await Promise.allSettled(batches.map(b => xai(key, {
      model, stream: false, instructions: SYSTEM,
      input: `现在是 ${new Date().toISOString()}。下面 ${b.length} 个币都在 Robinhood Chain 上，逐个去 X 上搜一遍并给出近 24 小时的真实讨论热度（只输出 JSON）：
${fmtList(b)}`,
      tools: [{ type: 'x_search' }],
    }).then(parseOut)));
    const okParts = results.filter(r => r.status === 'fulfilled').map(r => r.value);
    if (!okParts.length) throw new Error(results[0]?.reason?.message || '所有批次都失败');
    const parsed = { tokens: okParts.flatMap(p => (Array.isArray(p.tokens) ? p.tokens : [])),
      trending: okParts.flatMap(p => (Array.isArray(p.trending) ? p.trending : [])) };
    const bySym = new Map(picks.map(t => [t.symbol.toUpperCase(), t]));
    const seen = new Set();
    const tokens = (Array.isArray(parsed.tokens) ? parsed.tokens : []).map(x => {
      const sym = clean(x.symbol).toUpperCase();
      const meta = bySym.get(sym);
      if (!meta || seen.has(sym)) return null;
      seen.add(sym);
      const heat = Math.max(0, Math.min(5, Math.round(+x.heat || 0)));
      return {
        symbol: meta.symbol, address: meta.address, name: meta.name,
        heat, mentions: Math.max(0, Math.round(+x.mentions || 0)),
        accounts: (Array.isArray(x.accounts) ? x.accounts : []).map(a => clean(a).replace(/^@/, '')).filter(Boolean).slice(0, 3),
        stance: ['bull', 'bear', 'mixed', 'none'].includes(x.stance) ? x.stance : 'none',
        confidence: ['high', 'medium', 'low'].includes(x.confidence) ? x.confidence : 'medium',
        why: clean(x.why).slice(0, 80),
        urls: (Array.isArray(x.urls) ? x.urls : []).map(fixUrl).filter(okUrl).slice(0, 2),
      };
    }).filter(Boolean).sort((a, b) => (b.heat - a.heat) || (b.mentions - a.mentions));
    // Grok 没回的币按「没讨论」处理，别让前端以为是缺数据
    const missing = picks.filter(t => !seen.has(t.symbol.toUpperCase())).map(t => t.symbol);
    const out = {
      ok: true, ts: Date.now(), model, window: '24h', source: 'grok x_search',
      asked: picks.length, batches: batches.length, tokens, missing,
      // Grok 自己在检索中看到的本链热门 ticker —— 不限于我们问的名单，常能抓到还没进榜的新币
      trending: (function () {
        const seenT = new Set(); const out = [];
        for (const x of parsed.trending || []) {
          const sym = clean(x.symbol).toUpperCase().replace(/^\$/, '');
          if (!sym || seenT.has(sym)) continue;
          seenT.add(sym); out.push({ symbol: sym, why: clean(x.why).slice(0, 50) });
        }
        return out.slice(0, 8);
      })(),
      note: '只统计能确认指向 Robinhood 链上那个币的帖子；把握不大的用 confidence 标出来，不直接归零。trending 是 Grok 检索中实际看到的本链热门 ticker，不限于我们问的名单。',
    };
    lastGood = out;
    // ⚠ 只设 Cache-Control 不够：实测每次请求都是 MISS，等于每次都去跑一遍 Grok。
    // Vercel 认的是 CDN-Cache-Control / Vercel-CDN-Cache-Control 这两个。
    if (req.query?.nc) { res.setHeader('Cache-Control', 'no-store'); } else {
      res.setHeader('Cache-Control', `s-maxage=${CACHE_SEC}, stale-while-revalidate=${CACHE_SEC * 2}`);
      res.setHeader('CDN-Cache-Control', `public, s-maxage=${CACHE_SEC}`);
      res.setHeader('Vercel-CDN-Cache-Control', `public, s-maxage=${CACHE_SEC}`);
    }
    return res.status(200).json(out);
  } catch (e) {
    res.setHeader('Cache-Control', 'no-store');
    if (lastGood) return res.status(200).json({ ...lastGood, stale: true, staleError: e.message });
    return res.status(200).json({ ok: false, unavailable: true, error: e.message, ts: Date.now() });
  }
}
