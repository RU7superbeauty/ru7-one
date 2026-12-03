// Vercel: 综合热点 · 今日叙事 — Grok(x_search) 只扫用户指定的 KOL 名单（DEFAULT_KOLS / env HOT_KOLS）近 12h 的发帖，提炼正在被交易的叙事。
// GET /api/hot-digest            → 边缘缓存 30 分钟（一天 ≈ 48 次 Grok 调用）
// GET /api/hot-digest?nc=1       → 绕过缓存强制重跑
// 输出：{ ok, ts, model, narratives:[{title, why, market, stance, heat, tickers:[{sym,market}], sources:[url]}], fading:[{title, why}], caveat }
// 需 XAI_API_KEY（可选 XAI_MODEL，默认 grok-4.3）。失败时返回实例内存中的上一份成功结果（stale:true）。
// 2026-11-05 起 Grok 路径默认关闭（env HOT_DIGEST_GROK=1 才开），主路 = 下面的 opentwitter + DeepSeek。
// 2026-09-17 兜底：Grok 不可用（额度 403 / 超时 / 空结果）时，用 6551 opentwitter 逐个拉 KOL 时间线 → 默认 LLM（_ai-json.js，DeepSeek）蒸馏。
//   需 TWITTER_TOKEN；输出 source:'opentwitter+<provider>'，fallback:{provider,model,kolsOk,kolsFailed,tweets,hours,ms}，notes[] 说明为何走了兜底。
import { aiCompleteJson } from './_ai-json.js';
const DEFAULT_MODEL = 'grok-4.3';
const SIX_BASE = 'https://ai.6551.io/open';

const SYSTEM = `你是"综合热点"编辑，服务一个以加密货币交易为主的中文社区（他们也看美股，但美股只是背景）。任务：检索 X/Twitter 近 12 小时的讨论，提炼"此刻正在被交易的叙事"，以币圈为绝对主体。
要求：
1. 输出 6 条叙事，按这个配比：至少 4 条加密（可覆盖：主流币方向、板块/叙事轮动、meme/新币、链上或交易所异动、ETF/机构资金、永续市场拥挤度），最多 1 条宏观（只在它明显影响加密时才给），最多 1 条美股（只在它与加密联动时才给，如 COIN/MSTR/HOOD/矿股/代币化股票）。加密条目排在最前。
2. 每条给：title（≤18 字的中文叙事标题）、title_en（同义英文标题 ≤60 字符）、why（≤60 字中文：为什么现在被炒、触发点是什么）、why_en（why 的英文版 ≤160 字符）、market（"crypto"|"us"|"macro"）、stance（"bull"|"bear"|"mixed"）、heat（1-5 整数，5=全网刷屏）、tickers（相关标的 1-4 个，{sym:交易代码大写, market:"crypto"|"us"}；加密用现货代码如 BTC/SOL/HYPE，美股用 ticker 如 COIN）、sources（2-3 条 X 原帖 URL）。
3. 另给 fading：1-3 条"昨天热、今天明显退潮"的加密叙事，各含 title、title_en、why（≤40 字）、why_en。
4. 兼顾中文与英文帐号（中文币圈 KOL 与英文 CT 都要看）；区分事实与传闻，传闻在 why 里注明"传闻"；不编造 URL。
5. caveat：一句话中文说明本期数据局限（如 X 讨论偏散户、缺链上验证）；caveat_en：其英文版。
只输出一个 JSON 对象，不要 markdown、不要多余文字：
{"narratives":[{"title":"","title_en":"","why":"","why_en":"","market":"crypto","stance":"bull","heat":3,"tickers":[{"sym":"","market":"crypto"}],"sources":[""]}],"fading":[{"title":"","title_en":"","why":"","why_en":""}],"caveat":"","caveat_en":""}`;

let lastGood = null;

// 默认扫描的 X 账号名单（中英文加密 / 美股 KOL）。可用环境变量 HOT_KOLS 整份覆盖（逗号分隔，如 HOT_KOLS=handle1,handle2）。
// x_search 的 allowed_x_handles 单次上限可能是 10 个 → 自动分批再合并。
const DEFAULT_KOLS = ['YeruiZhang', 'EnHeng456', 'blknoiz06', 'traderpow', 'CookerFlips', '0xAA_Science', 'cryptobraveHQ', 'BroLeon', 'jason60704294', 'ai_9684xtpa',
  'EleveResearch', 'silverfang88', '3ethtomoon', 'connectfarm1', 'daidaibtc', '1kbxx', 'wallstreet0name', 'OuYangZhuaiBai', 'playrisk', '_forab',
  'woody168888', 'dongbimao', 'degentradinglsd', 'thankucrypto', 'Pathusa', 'degeneratenews', 'brc20niubi', 'AnselFang', 'wolfyxbt', 'RoaringKitty',
  'BitCloutCat', 'theunipcs', 'BTCdayu',
  'zemummy1', 'yuren477', 'NRenjoy8', 'xiaomustock', 'btc7875', 'Btc_kking', 'xy_xtony', 'Jingxin147741',
  'picklecat', 'gajria', 'crypto0xxxm'];
const kols = () => (process.env.HOT_KOLS ? process.env.HOT_KOLS.split(',') : DEFAULT_KOLS).map(h => h.trim().replace(/^@/, '')).filter(Boolean);

const MERGE_SYSTEM = `你是"综合热点"主编。下面是几组分别从不同 KOL 子集提炼出的叙事 JSON。请去重合并成最终一份：
1. 相同/相近叙事合并为一条，title 取最清楚的，why 综合各组信息（≤60 字），title_en / why_en 同步给出英文版，tickers 取并集（≤4），sources 取并集（≤3，保留原 URL 不改），heat 取各组最大值（若多组同时提到则 +1，上限 5），stance 以多数为准，冲突则 "mixed"。
2. 最终 6 条，加密优先排前，宏观其次，美股最后；fading 合并去重 ≤3 条（含 title_en/why_en）；caveat 与 caveat_en 各一句话。
只输出一个 JSON 对象，格式与输入组相同：{"narratives":[...],"fading":[...],"caveat":""}`;

async function xai(key, body, ms = 58000) {
  const r = await fetch('https://api.x.ai/v1/responses', { method: 'POST', headers: { Authorization: `Bearer ${key}`, 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(ms) });
  const text = await r.text();
  if (!r.ok) { const e = new Error(`xAI HTTP ${r.status}: ${text.slice(0, 300)}`); e.status = r.status; e.body = text; throw e; }
  return JSON.parse(text);
}
function parseOut(data) {
  let text = '';
  if (typeof data.output_text === 'string') text = data.output_text;
  else if (Array.isArray(data.output)) text = data.output.flatMap(o => (o.content || []).filter(c => c.type === 'output_text' || typeof c.text === 'string').map(c => c.text || '')).join('');
  const m = (text || '').trim().match(/\{[\s\S]*\}/);
  if (!m) throw new Error('Grok 未返回 JSON');
  const cites = [];
  if (Array.isArray(data.output)) data.output.forEach(o => (o.content || []).forEach(c => (c.annotations || []).forEach(a => { if (a.url) cites.push(a.url); })));
  if (Array.isArray(data.citations)) data.citations.forEach(u => cites.push(typeof u === 'string' ? u : u?.url));
  return { parsed: JSON.parse(m[0]), cites: [...new Set(cites.filter(Boolean))] };
}
// 一批 KOL → 一份叙事 JSON
async function grokBatch(key, model, handles) {
  const list = handles.map(h => '@' + h).join(' ');
  return parseOut(await xai(key, {
    model, stream: false, instructions: SYSTEM,
    input: `现在是 ${new Date().toISOString()}。只检索以下 X 帐号近 12 小时的发帖（不要看其他帐号）：${list}。提炼他们此刻在交易/讨论的叙事与退潮叙事，sources 必须是这些帐号的原帖 URL（只输出 JSON）。`,
    tools: [{ type: 'x_search', allowed_x_handles: handles }],
  }));
}
// 全部 KOL：先试一次性传入；上游若拒绝（handles 上限）则按 10 个一批并发，再用一次无工具调用合并
async function grok(key, model) {
  const H = kols();
  if (!H.length) return legacyGrok(key, model);
  try { return await grokBatch(key, model, H); }
  catch (e) { if (!(e.status === 400 && /allowed_x_handles|handles|maximum|at most/i.test(e.body || e.message))) throw e; }
  const batches = []; for (let i = 0; i < H.length; i += 10) batches.push(H.slice(i, i + 10));
  const parts = (await Promise.allSettled(batches.map(b => grokBatch(key, model, b)))).filter(r => r.status === 'fulfilled').map(r => r.value);
  if (!parts.length) throw new Error('all KOL batches failed');
  if (parts.length === 1) return parts[0];
  const merged = parseOut(await xai(key, { model, stream: false, instructions: MERGE_SYSTEM, input: parts.map((p, i) => `【组 ${i + 1}】${JSON.stringify(p.parsed)}`).join('\n\n') }, 58000));
  merged.cites = [...new Set([...parts.flatMap(p => p.cites), ...merged.cites])];
  return merged;
}
// 旧路径：全网搜索（无 KOL 名单时）
async function legacyGrok(key, model) {
  const r = await fetch('https://api.x.ai/v1/responses', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'content-type': 'application/json' },
    body: JSON.stringify({
      model, stream: false, instructions: SYSTEM,
      input: `现在是 ${new Date().toISOString()}。检索近 12 小时 X 上加密货币交易者的讨论为主（中英文 CT 与币圈 KOL），美股/宏观只作为对加密的影响因素，提炼今日叙事与退潮叙事（只输出 JSON）。`,
      tools: [{ type: 'x_search' }],
    }),
    signal: AbortSignal.timeout(58000),
  });
  if (!r.ok) throw new Error(`xAI HTTP ${r.status}: ${(await r.text()).slice(0, 200)}`);
  const data = await r.json();
  let text = '';
  if (typeof data.output_text === 'string') text = data.output_text;
  else if (Array.isArray(data.output)) text = data.output.flatMap(o => (o.content || []).filter(c => c.type === 'output_text' || typeof c.text === 'string').map(c => c.text || '')).join('');
  const m = (text || '').trim().match(/\{[\s\S]*\}/);
  if (!m) throw new Error('Grok 未返回 JSON');
  const parsed = JSON.parse(m[0]);
  const cites = [];
  if (Array.isArray(data.output)) data.output.forEach(o => (o.content || []).forEach(c => (c.annotations || []).forEach(a => { if (a.url) cites.push(a.url); })));
  if (Array.isArray(data.citations)) data.citations.forEach(u => cites.push(typeof u === 'string' ? u : u?.url));
  return { parsed, cites: [...new Set(cites.filter(Boolean))] };
}

// ---------- 兜底：opentwitter 时间线 + 默认 LLM ----------
const FALLBACK_SYSTEM = SYSTEM
  .replace('检索 X/Twitter 近 12 小时的讨论', '阅读下面按编号列出的 KOL 真实推文（这是你唯一的信息源，不要检索、不要臆造推文里没有的事）')
  + `
离线模式补充规则：sources 不填 URL，改填推文编号数组（如 [3,17]），只能用给出的编号，每条 1-3 个；heat 参考推文的浏览/点赞数与提及同一话题的 KOL 人数；同一 KOL 连发不算全网热度。`;

async function sixTweets(token, handle) {
  const r = await fetch(`${SIX_BASE}/twitter_user_tweets`, {
    method: 'POST', headers: { Authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ username: handle, maxResults: 20, product: 'Latest', includeRetweets: false }), signal: AbortSignal.timeout(15000),
  });
  if (!r.ok) { const e = new Error(`6551 HTTP ${r.status}`); e.status = r.status; throw e; }
  const j = await r.json();
  const arr = j?.data || j?.tweets || j?.list || j?.result || (Array.isArray(j) ? j : []);
  return arr.filter(t => t && t.text).map(t => { const s = t.retweetedStatus || t; return {
    handle, id: String(t.id || ''), text: String(t.text).replace(/\s+/g, ' ').trim(), at: Date.parse(t.createdAt) || 0,
    rt: t.retweetedStatus ? String(t.retweetedStatus.userScreenName || '') : '', views: +s.viewCount || 0, favs: +s.favoriteCount || 0 }; });
}
async function pool(items, n, fn) {
  const out = new Array(items.length); let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) { const k = i++; out[k] = await fn(items[k]).catch(e => e); } }));
  return out;
}
const fmtK = n => (n >= 1e6 ? (n / 1e6).toFixed(1) + 'M' : n >= 1e3 ? (n / 1e3).toFixed(0) + 'k' : String(n | 0));
async function opentwitter(token, budgetMs) {
  const H = kols(), t0 = Date.now();
  if (!H.length) throw new Error('无 KOL 名单');
  const res = await pool(H, 12, h => sixTweets(token, h));
  const errs = res.filter(r => r instanceof Error);
  if (errs.length === H.length) throw new Error(`opentwitter 全部失败：${errs[0].message}`);
  const all = res.filter(r => !(r instanceof Error)).flat();
  let hours = 12, win = all.filter(t => t.at >= Date.now() - 12 * 3600e3);
  if (win.length < 20) { hours = 24; win = all.filter(t => t.at >= Date.now() - 24 * 3600e3); }
  if (win.length < 5) throw new Error(`opentwitter 近 24h 只拿到 ${win.length} 条推文`);
  const byH = new Map(); win.forEach(t => { if (!byH.has(t.handle)) byH.set(t.handle, []); byH.get(t.handle).push(t); });
  let picked = [...byH.values()].flatMap(a => a.sort((x, y) => (y.views + y.favs * 20) - (x.views + x.favs * 20)).slice(0, 8));
  picked.sort((a, b) => b.at - a.at); picked = picked.slice(0, 160);
  const corpus = picked.map((t, i) => `[${i + 1}] @${t.handle}${t.rt ? ` RT @${t.rt}` : ''} ${new Date(t.at).toISOString().slice(5, 16).replace('T', ' ')}Z 👁${fmtK(t.views)} ❤${fmtK(t.favs)}: ${t.text.slice(0, 220)}`).join('\n');
  const left = Math.max(20000, budgetMs - (Date.now() - t0) - 3000);
  const { json, provider, model } = await aiCompleteJson({ system: FALLBACK_SYSTEM, maxTokens: 3000, timeoutMs: left,
    user: `现在是 ${new Date().toISOString()}。以下是 ${byH.size} 位 KOL 近 ${hours} 小时的 ${picked.length} 条推文，提炼此刻被交易的叙事与退潮叙事（只输出 JSON，sources 用推文编号）：\n${corpus}` });
  const urlOf = n => { const t = picked[n - 1]; return t && t.id ? `https://x.com/${t.handle}/status/${t.id}` : null; };
  const toUrls = arr => [...new Set((Array.isArray(arr) ? arr : [arr]).flatMap(x => {
    if (typeof x === 'number') return [urlOf(x)];
    const str = String(x ?? ''); if (/^https?:/.test(str)) return [str];
    return (str.match(/\d+/g) || []).map(d => urlOf(+d)); }).filter(Boolean))];
  (Array.isArray(json.narratives) ? json.narratives : []).forEach(n => { n.sources = toUrls(n.sources); });
  return { parsed: json, meta: { provider, model, kolsOk: byH.size, kolsFailed: errs.length, tweets: picked.length, hours, ms: Date.now() - t0 } };
}

const clean = s => String(s ?? '').replace(/\s+/g, ' ').trim();
function normalize(parsed, cites) {
  // Grok 常给 x.com/status/<id>（缺用户名段，X 打不开）→ 统一成 x.com/i/status/<id>，这种写法不需要用户名
  const fixUrl = u => String(u || '').trim()
    .replace(/^https?:\/\/(?:www\.)?(?:x|twitter)\.com\/(?:i\/web\/|i\/)?status(?:es)?\/(\d{10,25}).*$/i, 'https://x.com/i/status/$1')
    .replace(/^https?:\/\/(?:www\.)?twitter\.com\//i, 'https://x.com/');
  const okUrl = u => typeof u === 'string' && /^https?:\/\/x\.com\/(i\/status\/\d+|[A-Za-z0-9_]{1,15}\/status\/\d+)/i.test(u);
  const narratives = (Array.isArray(parsed.narratives) ? parsed.narratives : []).slice(0, 6).map(n => ({
    title: clean(n.title).slice(0, 40),
    title_en: clean(n.title_en).slice(0, 80) || undefined,
    why: clean(n.why).slice(0, 140),
    why_en: clean(n.why_en).slice(0, 220) || undefined,
    market: ['crypto', 'us', 'macro'].includes(n.market) ? n.market : 'crypto',
    stance: ['bull', 'bear', 'mixed'].includes(n.stance) ? n.stance : 'mixed',
    heat: Math.min(5, Math.max(1, Math.round(+n.heat || 3))),
    tickers: (Array.isArray(n.tickers) ? n.tickers : []).slice(0, 4).map(t => ({ sym: clean(t?.sym).toUpperCase().replace(/[^A-Z0-9.^-]/g, '').slice(0, 10), market: t?.market === 'us' ? 'us' : 'crypto' })).filter(t => t.sym),
    sources: [...new Set((Array.isArray(n.sources) ? n.sources : []).map(fixUrl).filter(okUrl))].slice(0, 3),
  })).filter(n => n.title);
  // 模型没把 URL 放进 sources 时，用 annotations 里的引用补齐
  const ord = { crypto: 0, macro: 1, us: 2 };
  narratives.sort((a, b) => (ord[a.market] - ord[b.market]) || (b.heat - a.heat));
  const spare = [...new Set(cites.map(fixUrl).filter(okUrl))];
  narratives.forEach(n => { if (!n.sources.length && spare.length) n.sources = spare.splice(0, 2); });
  const fading = (Array.isArray(parsed.fading) ? parsed.fading : []).slice(0, 3).map(f => ({ title: clean(f.title).slice(0, 40), title_en: clean(f.title_en).slice(0, 80) || undefined, why: clean(f.why).slice(0, 100), why_en: clean(f.why_en).slice(0, 160) || undefined })).filter(f => f.title);
  return { narratives, fading, caveat: clean(parsed.caveat).slice(0, 160), caveat_en: clean(parsed.caveat_en).slice(0, 240) || undefined };
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  const key = process.env.XAI_API_KEY, model = process.env.XAI_MODEL || DEFAULT_MODEL, twToken = process.env.TWITTER_TOKEN;
  const started = Date.now(), notes = [];
  const short = m => String(m || '').replace(/:\s*\{[\s\S]*$/, '').slice(0, 120);
  let out = null;
  // 路径 1：Grok x_search 扫 KOL 名单
  // 2026-11-05：Grok Live Search 按来源计费太贵，默认下线；要重开设 env HOT_DIGEST_GROK=1。
  // 默认直接走路径 2（opentwitter 时间线 + DeepSeek 蒸馏），不再每次先吃一个 xAI 403。
  const grokOn = process.env.HOT_DIGEST_GROK === '1';
  if (!grokOn) notes.push('Grok 已下线（成本），直接走 opentwitter');
  else if (!key) notes.push('XAI_API_KEY 未配置');
  else {
    try {
      const { parsed, cites } = await grok(key, model);
      const o = { ok: true, ts: Date.now(), model, source: kols().length ? 'x_search:kol' : 'x_search', kols: kols(), ...normalize(parsed, cites) };
      if (!o.narratives.length) throw new Error('Grok 返回空叙事');
      out = o;
    } catch (e) { notes.push(`Grok 不可用：${short(e.message)}`); }
  }
  // 路径 2：opentwitter 时间线 + 默认 LLM（Grok 快速失败才来得及；Grok 已耗到 58s 超时则放弃）
  if (!out) {
    const budget = 115000 - (Date.now() - started);
    if (!twToken) notes.push('TWITTER_TOKEN 未配置，无兜底');
    else if (budget < 45000) notes.push('剩余时间不足，跳过 opentwitter 兜底');
    else {
      try {
        const r = await opentwitter(twToken, budget);
        const o = { ok: true, ts: Date.now(), model: `${r.meta.model} · opentwitter`, source: `opentwitter+${r.meta.provider}`, kols: kols(), ...normalize(r.parsed, []), fallback: r.meta };
        if (!o.narratives.length) throw new Error('兜底蒸馏返回空叙事');
        out = o;
      } catch (e) { notes.push(`opentwitter 兜底失败：${short(e.message)}`); }
    }
  }
  if (out) {
    out.notes = notes; lastGood = out;
    res.setHeader('Cache-Control', req.query?.nc ? 'no-store' : 's-maxage=1800, stale-while-revalidate=3600');
    return res.status(200).json(out);
  }
  res.setHeader('Cache-Control', 'no-store');
  const error = notes.join('；') || 'unknown';
  if (lastGood) return res.status(200).json({ ...lastGood, stale: true, staleError: error });
  return res.status(502).json({ ok: false, error });
}
