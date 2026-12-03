// Vercel: 推特持仓蒸馏 — Grok 蒸馏（2026-09-05 起按用户要求固定用 Grok）。
// GET /api/kol-portfolio?handle=xiaomustock
// 路径 1（优先）：6551 opentwitter 抓真实时间线 → Grok 蒸馏（带原推引用）。需 TWITTER_TOKEN + XAI_API_KEY。
// 路径 2（回退）：6551 不可用（无 token / 401 / 无推文）或输入中文显示名 → Grok x_search 直接检索并蒸馏。
// 只有 XAI_API_KEY 缺失时才退到 _ai-json.js 的默认 LLM（DeepSeek），并在 mode 里标明。
import { aiCompleteJson, aiConfig } from './_ai-json.js';

const DEFAULT_MODEL = 'grok-4.3';
const SIX_BASE = 'https://ai.6551.io/open';
let sixDisabledUntil = 0;

const SYSTEM = `你是"推特持仓蒸馏"助手。提炼给定 X 用户的发帖中明确提及/表态的**美股**标的及仓位倾向，给出依据（引用其原话要点）。只基于给定内容，不臆造；若不涉个股，在 caveat 说明。
只输出一个 JSON 对象（不要 markdown）：
{ "person":"显示名或账号", "summary":"≤40字 概括其近期整体仓位风格/方向",
  "holdings":[{ "symbol":"美股代码(大写)", "name":"公司简称", "stance":"看多"|"看空"|"持有"|"关注"|"已清", "conviction":"高"|"中"|"低", "reason":"≤30字 依据/原话要点", "lastSeen":"约何时" }],
  "caveat":"" }
规则：只收录美股(含中概 ADR)；symbol 用真实交易代码；按表态强度/近期程度排序；最多 20 个。`;

async function six(path, body, token) {
  const r = await fetch(`${SIX_BASE}/${path}`, {
    method: 'POST', headers: { Authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify(body), signal: AbortSignal.timeout(20000),
  });
  if (!r.ok) throw new Error(`6551 ${path} HTTP ${r.status}`);
  return r.json();
}
const unwrap = j => j?.data || j?.tweets || j?.list || j?.result || (Array.isArray(j) ? j : []);

// Grok /v1/responses；tools 为可选（组合模式不需 x_search，回退模式用 x_search）
async function grok(key, model, instructions, input, useXSearch) {
  const body = { model, stream: false, instructions, input };
  if (useXSearch) body.tools = [{ type: 'x_search' }];
  const r = await fetch('https://api.x.ai/v1/responses', {
    method: 'POST', headers: { Authorization: `Bearer ${key}`, 'content-type': 'application/json' },
    body: JSON.stringify(body), signal: AbortSignal.timeout(60000),
  });
  if (!r.ok) throw new Error(`xAI HTTP ${r.status}: ${(await r.text()).slice(0, 200)}`);
  const data = await r.json();
  let text = '';
  if (typeof data.output_text === 'string') text = data.output_text;
  else if (Array.isArray(data.output)) text = data.output.flatMap(o => (o.content || []).filter(c => c.type === 'output_text' || typeof c.text === 'string').map(c => c.text || '')).join('');
  const m = (text || '').trim().match(/\{[\s\S]*\}/);
  if (!m) throw new Error('Grok 未返回 JSON');
  return JSON.parse(m[0]);
}

function normHoldings(parsed) {
  return (parsed.holdings || []).filter(h => h && h.symbol).map(h => ({
    symbol: String(h.symbol).toUpperCase().replace(/[^A-Z0-9.^-]/g, ''),
    name: String(h.name || '').slice(0, 30), stance: h.stance || '关注',
    conviction: h.conviction || '中', reason: String(h.reason || '').slice(0, 60), lastSeen: String(h.lastSeen || '').slice(0, 20),
  })).filter(h => h.symbol).slice(0, 20);
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  // 默认边缘缓存 1h；带 nc=（重新蒸馏）时不缓存，强制重跑
  res.setHeader('Cache-Control', req.query?.nc ? 'no-store' : 's-maxage=3600, stale-while-revalidate=7200');

  const handle = (req.query?.handle || '').toString().replace(/^@+/, '').replace(/[^\w一-鿿぀-ヿ.\- ]/g, '').trim().slice(0, 40);
  if (!handle) { res.status(400).json({ ok: false, error: 'missing handle' }); return; }

  const twToken = process.env.TWITTER_TOKEN;
  const xKey = process.env.XAI_API_KEY;
  const model = process.env.XAI_MODEL || DEFAULT_MODEL;
  const isHandle = /^[A-Za-z0-9_]{1,15}$/.test(handle);
  const notes = [];

  try {
    // 路径 1：真实时间线 + Grok 蒸馏
    if (twToken && isHandle && Date.now() >= sixDisabledUntil) {
      try {
        const tweetsR = await six('twitter_user_tweets', { username: handle, maxResults: 40, product: 'Latest', includeRetweets: false }, twToken);
        const tweets = unwrap(tweetsR).filter(t => t && t.text);
        if (!tweets.length) throw new Error('opentwitter 未取到推文（用户名/额度）');
        const t0 = tweets[0] || {};
        const person = t0.userName || t0.userScreenName ? `${t0.userName || ''}${t0.userScreenName ? ` @${t0.userScreenName}` : ''}`.trim() : handle;
        const corpus = tweets.slice(0, 40).map((t, i) => `[${i + 1}] ${(t.createdAt || '').toString().slice(0, 10)}: ${t.text.replace(/\s+/g, ' ').slice(0, 280)}`).join('\n');
        const userMsg = `用户 @${handle} 最近推文如下，蒸馏其美股持仓观点（只输出 JSON）：\n${corpus}`;
        let parsed, mode, usedModel;
        if (xKey) { parsed = await grok(xKey, model, SYSTEM, userMsg, false); mode = 'opentwitter+grok'; usedModel = model; }
        else { const r = await aiCompleteJson({ system: SYSTEM, user: userMsg, maxTokens: 1500 }); parsed = r.json; mode = `opentwitter+${r.provider}`; usedModel = r.model; notes.push('XAI_API_KEY 未配置，蒸馏退到默认 LLM'); }
        const citations = tweets.slice(0, 8).map(t => `https://x.com/${handle}/status/${t.id || t.tweetId || ''}`).filter(u => !u.endsWith('/'));
        res.status(200).json({ ok: true, handle, person, mode, model: usedModel, ts: Date.now(),
          summary: parsed.summary || '', holdings: normHoldings(parsed), caveat: parsed.caveat || '', citations, notes });
        return;
      } catch (e) {
        // 6551 挂了（token 过期 401 / 限额 / 无推文）→ 不报错，退到 Grok x_search
        notes.push(`opentwitter 不可用（${e.message}），已改用 Grok x_search`);
        if (String(e.message || '').includes('HTTP 402')) {
          // 熔断 30 分钟，避免每次都先撞 402 增加等待时间
          sixDisabledUntil = Date.now() + 30 * 60 * 1000;
          notes.push('opentwitter 402 熔断 30 分钟，期间直接走 Grok x_search');
        }
        if (!xKey) throw e;
      }
    } else if (twToken && isHandle && Date.now() < sixDisabledUntil) {
      notes.push('opentwitter 熔断中，已跳过并直接走 Grok x_search');
    }
    // 路径 2：Grok x_search 直接检索
    if (!xKey) {
      res.setHeader('Cache-Control', 'no-store');
      res.status(200).json({ ok: false, handle, error: 'XAI_API_KEY 未配置', hint: '蒸馏页固定用 Grok：在 Vercel 配 XAI_API_KEY（可选 XAI_MODEL，默认 grok-4.3）' });
      return;
    }
    const parsed = await grok(xKey, model, SYSTEM, `检索 X 用户「${handle}」(尝试 from:${handle} 及同名账号) 最近发帖，蒸馏其美股持仓观点（只输出 JSON）。`, true);
    if (notes.length) res.setHeader('Cache-Control', 's-maxage=600, stale-while-revalidate=1200'); // 回退结果缓存短一点，token 修好后尽快回到路径 1
    res.status(200).json({ ok: true, handle, person: parsed.person || handle, mode: 'grok-xsearch', model, ts: Date.now(),
      summary: parsed.summary || '', holdings: normHoldings(parsed), caveat: parsed.caveat || '', citations: [], notes });
  } catch (e) {
    res.setHeader('Cache-Control', 'no-store');
    if (e.code === 'NO_KEY') { res.status(200).json({ ok: false, handle, error: `${e.keyName} 未配置`, hint: '组合蒸馏需要一个 LLM key（默认 DeepSeek）' }); return; }
    res.status(502).json({ ok: false, handle, error: e.message });
  }
}
