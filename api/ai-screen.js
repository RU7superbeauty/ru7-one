// Vercel: AI 问答 / 条件选股 — NL 问题或条件 → LLM → 对话式答案 + 相关标的。
// GET /api/ai-screen?q=低估值高股息的半导体  /  ?q=AVGO和MRVL哪个更值得买
// Provider via AI_PROVIDER (deepseek default | anthropic); needs the matching key. See _ai-json.js.
// 客户端拿到 symbols 后用本地已加载的实时报价落地展示（现价/涨跌）。
import { aiConfig, aiCompleteJson } from './_ai-json.js';

const SYSTEM = `你是美股 AI 助手，服务一个中文美股终端。用户输入一个问题或条件选股需求，你给出对话式回答，并列出相关美股标的。
只输出一个 JSON 对象（不要 markdown 代码块、不要多余文字）：
{
  "answer": "对该问题/条件的对话式回答（2-5句；条件选股就先说你的理解与筛选思路；对比/分析类就直接答）",
  "picks": [ { "symbol": "美股交易代码(大写,如 NVDA)", "reason": "≤25字，为何相关/符合" } ],
  "caveats": "若依赖实时数据(如'今日异动'、'最近被内部人增持')你无法核实，在此诚实说明"
}
规则：picks 给最相关的 3-15 只（纯分析/对比类可少或为空）；symbol 必须真实，不要编造；不提供投资建议，仅信息参考。`;

const EN_NOTE = `

LANGUAGE: write "answer", every pick "reason" and "caveats" in natural English for an English-speaking trader. "symbol" stays an uppercase US ticker.`;

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cache-Control', 's-maxage=3600, stale-while-revalidate=7200');

  const q = (req.query?.q || '').toString().trim().slice(0, 200);
  const lang = (req.query?.lang || 'zh').toString() === 'en' ? 'en' : 'zh';
  if (!q) { res.status(400).json({ ok: false, error: 'missing q' }); return; }

  const cfg = aiConfig();
  if (!cfg.key) {
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json({ ok: false, error: `${cfg.keyName} 未配置`,
      hint: `在 Vercel 项目 env 配置 ${cfg.keyName}（AI_PROVIDER=${cfg.provider}）后重新部署即可启用 AI 选股` });
    return;
  }

  try {
    const { json: result, provider, model } = await aiCompleteJson({ system: SYSTEM + (lang === 'en' ? EN_NOTE : ''), user: `问题/条件：${q}`, maxTokens: 1100 });
    const picks = (result.picks || [])
      .filter(p => p && p.symbol)
      .map(p => ({ symbol: String(p.symbol).toUpperCase().replace(/[^A-Z0-9.^-]/g, ''), reason: String(p.reason || '').slice(0, 60) }))
      .filter(p => p.symbol)
      .slice(0, 15);
    const answer = result.answer || result.interpreted || '';
    res.status(200).json({ ok: true, q, provider, model, ts: Date.now(), answer, interpreted: answer, picks, caveats: result.caveats || '' });
  } catch (e) {
    res.setHeader('Cache-Control', 'no-store');
    res.status(502).json({ ok: false, q, error: e.message });
  }
}
