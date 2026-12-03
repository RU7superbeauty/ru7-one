// Vercel: EN→ZH title translation for the Polymarket page (replaces the unofficial Google endpoint, which now 429s
// and is unreachable from mainland China).
// GET /api/translate?texts=<line1>%0A<line2>...   (≤ 40 lines, ≤ 6 KB) → { ok, zh:[...] } aligned with input order
// Uses the site's default LLM (DeepSeek via _ai-json.js). Edge-cached 24h per distinct text set, so repeat visitors
// with the same top markets cost nothing.
import { aiCompleteJson } from './_ai-json.js';

const SYSTEM = `你是金融术语翻译。把给定的英文预测市场标题逐条翻成简洁的简体中文，保留人名/机构/币种代码/数字/日期原样，不解释不扩写。
只输出一个 JSON 对象：{"zh":["…","…"]}，数组长度与输入行数完全一致、顺序一致。`;

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  const raw = (req.query?.texts || '').toString();
  const lines = raw.split('\n').map(s => s.trim()).filter(Boolean).slice(0, 40);
  if (!lines.length) return res.status(400).json({ ok: false, error: 'texts required' });
  if (raw.length > 6000) return res.status(413).json({ ok: false, error: 'too long' });
  try {
    const { json, provider, model } = await aiCompleteJson({ system: SYSTEM, user: lines.map((l, i) => `${i + 1}. ${l}`).join('\n'), maxTokens: 2000 });
    let zh = Array.isArray(json?.zh) ? json.zh.map(s => String(s ?? '').replace(/^\d+[.、]\s*/, '').trim()) : [];
    if (zh.length !== lines.length) throw new Error(`length mismatch ${zh.length}/${lines.length}`);
    res.setHeader('Cache-Control', 's-maxage=86400, stale-while-revalidate=604800');
    return res.status(200).json({ ok: true, zh, provider, model });
  } catch (e) {
    res.setHeader('Cache-Control', 'no-store');
    return res.status(200).json({ ok: false, error: e.message, zh: lines }); // graceful: caller shows English
  }
}
