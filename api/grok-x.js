// Vercel: Grok X 舆情 — xAI Grok 读实时 X/Twitter，给个股舆情 + 情绪。
// GET /api/grok-x?symbol=NVDA
// Requires env XAI_API_KEY。可选 XAI_MODEL（默认 grok-4.3）。X 比新闻快，作前导信号。
const DEFAULT_MODEL = 'grok-4.3';

const SYSTEM = `你是美股社媒舆情分析助手，依据 X/Twitter 上的实时讨论判断某只美股的舆情。只输出一个 JSON 对象（不要 markdown、不要多余文字）：
{
  "sentiment": "看多" | "看空" | "中性",
  "heat": "高" | "中" | "低",
  "summary": "一句话概括当前 X 上的主导叙事（≤40字）",
  "bullets": ["2-4 条具体在讨论什么（催化剂/传闻/财报/大V观点），尽量具体"],
  "caveat": "若讨论稀少或信息可信度低，在此说明"
}
原则：只反映 X 上真实讨论，不编造；区分事实与传闻；舆情≠投资建议。`;

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cache-Control', 's-maxage=900, stale-while-revalidate=1800'); // 15m（X 变化快但控成本）

  const symbol = (req.query?.symbol || '').toString().toUpperCase().replace(/[^A-Z.^-]/g, '');
  if (!symbol) { res.status(400).json({ ok: false, error: 'missing symbol' }); return; }

  const key = process.env.XAI_API_KEY;
  if (!key) {
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json({ ok: false, symbol, error: 'XAI_API_KEY 未配置',
      hint: '在 Vercel 项目 env 配置 XAI_API_KEY 后重新部署即可启用 Grok X 舆情' });
    return;
  }
  const model = process.env.XAI_MODEL || DEFAULT_MODEL;

  try {
    // xAI Agent Tools API（/v1/responses + 服务端 x_search 工具，自动检索实时 X）
    const r = await fetch('https://api.x.ai/v1/responses', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        model,
        stream: false,
        instructions: SYSTEM,
        input: `总结最近 X/Twitter 上关于美股 $${symbol} 的舆情与情绪（只输出 JSON）。`,
        tools: [{ type: 'x_search' }],
      }),
      signal: AbortSignal.timeout(55000),
    });
    if (!r.ok) throw new Error(`xAI HTTP ${r.status}: ${(await r.text()).slice(0, 240)}`);
    const data = await r.json();
    // 解析 Responses API 输出文本
    let text = '';
    if (typeof data.output_text === 'string') text = data.output_text;
    else if (Array.isArray(data.output)) {
      text = data.output.flatMap(o => (o.content || []).filter(c => c.type === 'output_text' || typeof c.text === 'string').map(c => c.text || '')).join('');
    }
    text = (text || '').trim();
    const m = text.match(/\{[\s\S]*\}/);
    if (!m) throw new Error('Grok 未返回 JSON');
    const take = JSON.parse(m[0]);
    // 收集引用 URL（annotations / citations）
    const citations = [];
    if (Array.isArray(data.output)) data.output.forEach(o => (o.content || []).forEach(c => (c.annotations || []).forEach(a => { if (a.url) citations.push(a.url); })));
    if (Array.isArray(data.citations)) data.citations.forEach(u => citations.push(typeof u === 'string' ? u : u?.url));
    res.status(200).json({ ok: true, symbol, model, ts: Date.now(), take, citations: [...new Set(citations.filter(Boolean))].slice(0, 8) });
  } catch (e) {
    res.setHeader('Cache-Control', 'no-store');
    res.status(502).json({ ok: false, symbol, error: e.message });
  }
}
