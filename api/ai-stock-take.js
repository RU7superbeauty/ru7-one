// Vercel: AI 个股研判 (L1) — aggregates this deployment's own data, asks an LLM for a Chinese take.
// GET /api/ai-stock-take?symbol=NVDA
// Provider via AI_PROVIDER (deepseek default | anthropic); needs the matching key. See _ai-json.js.
// Cached at the edge per symbol (s-maxage) so each symbol costs ~1 model call per TTL window.
import { aiConfig, aiCompleteJson } from './_ai-json.js';

const UA = 'Mozilla/5.0 (compatible; ru7dashboard/1.0)';

const SYSTEM = `你是一名严谨的美股交易研判助手，为一个中文加密/美股终端服务。你只依据给定的结构化数据做判断，不臆造数字，不提供投资建议（仅作信息参考）。
输出必须是一个 JSON 对象（不要 markdown 代码块、不要多余文字），字段：
{
  "direction": "看多" | "看空" | "观望",
  "conviction": "高" | "中" | "低",
  "summary": "一句话核心研判（≤40字）",
  "thesis": ["2-4 条支撑该方向的关键逻辑，每条引用具体数据"],
  "risks": ["1-3 条会证伪该方向的风险"],
  "levels": { "support": "关键支撑位或区间(可含说明)", "resistance": "关键阻力位或区间" }
}
判断原则：综合价格相对均线/52周位置的技术面、估值与增长质量、分析师共识、做空拥挤度、内部人交易方向、财报 surprise 与下次财报临近度。数据缺失就明确说"数据不足"，不要硬编。`;

const EN_NOTE = `

LANGUAGE: write every free-text field (summary, thesis, risks, levels) in natural English for an English-speaking trader. Keep the enum values for "direction" and "conviction" exactly as specified above (in Chinese) — the client keys its colours off them.`;

function num(x) { return x == null || isNaN(+x) ? null : +x; }
function sma(arr, p) { if (arr.length < p) return null; let s = 0; for (let i = arr.length - p; i < arr.length; i++) s += arr[i]; return s / p; }
function pct(a, b) { return (a != null && b) ? ((a - b) / b * 100) : null; }
function r2(x) { return x == null ? null : Math.round(x * 100) / 100; }

async function getJson(url) {
  try {
    const r = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(20000) });
    return r.ok ? await r.json() : null;
  } catch { return null; }
}

// Build a compact, model-friendly digest from yahoo + us-fundamentals.
function buildDigest(symbol, yahoo, fund) {
  const q = yahoo?.quoteResponse?.result?.[0] || null;
  const closes = (q?.closes || []).map(Number).filter(v => !isNaN(v));
  const price = num(q?.regularMarketPrice) ?? (closes.length ? closes[closes.length - 1] : null);
  const ma20 = sma(closes, 20), ma50 = sma(closes, 50);
  const w52h = num(q?.fiftyTwoWeekHigh), w52l = num(q?.fiftyTwoWeekLow);
  const tech = {
    price: r2(price),
    chgVs20dMA: r2(pct(price, ma20)),
    chgVs50dMA: r2(pct(price, ma50)),
    chg5d: closes.length > 5 ? r2(pct(price, closes[closes.length - 6])) : null,
    chg20d: closes.length > 20 ? r2(pct(price, closes[closes.length - 21])) : null,
    pctOf52wRange: (w52h != null && w52l != null && w52h > w52l) ? r2((price - w52l) / (w52h - w52l) * 100) : null,
    week52: (w52l != null && w52h != null) ? `${r2(w52l)}–${r2(w52h)}` : null,
  };
  const o = fund?.overview || null;
  const valuation = o ? {
    forwardPE: num(o.forwardPe), trailingPE: num(o.pe), peg: num(o.peg),
    grossMargin: o.grossMargin != null ? r2(o.grossMargin * 100) : null,
    operatingMargin: o.operatingMargin != null ? r2(o.operatingMargin * 100) : null,
    revenueGrowthYoY: o.revenueGrowthYoy != null ? r2(o.revenueGrowthYoy * 100) : null,
    earningsGrowthYoY: o.earningsGrowthYoy != null ? r2(o.earningsGrowthYoy * 100) : null,
    analystTarget: num(o.analystTarget),
  } : null;
  const rec = fund?.recommendation?.[0] || null;
  const analyst = rec ? { strongBuy: rec.strongBuy, buy: rec.buy, hold: rec.hold, sell: rec.sell, strongSell: rec.strongSell, period: rec.period } : null;
  const si = fund?.shortInterest?.latest || null;
  const short = si ? {
    pctOfFloat: num(si.shortPercentOfFloat), daysToCover: num(si.daysToCover),
    changePercent: num(si.changePercent), settlementDate: si.settlementDate,
  } : null;
  const insiderNet = (fund?.insider || []).slice(0, 20).reduce((s, t) => s + (num(t.change) || 0), 0);
  const insider = (fund?.insider || []).length ? { recentNetShares: insiderNet, txCount: fund.insider.length } : null;
  const earnings = (fund?.earnings || []).slice(0, 4).map(e => ({
    period: e.period || e.date, actual: e.actual, estimate: e.estimate, surprisePct: e.surprisePercent,
  }));
  const next = fund?.earningsNext ? { date: fund.earningsNext.date, epsEstimate: fund.earningsNext.epsEstimate } : null;
  return {
    symbol, name: q?.shortName || '', exchange: q?.exchangeName || '',
    technical: tech, valuation, analystConsensus: analyst,
    shortInterest: short, insider, earningsHistory: earnings, nextEarnings: next,
  };
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cache-Control', 's-maxage=21600, stale-while-revalidate=43200'); // 6h fresh / 12h SWR

  const symbol = (req.query?.symbol || '').toString().toUpperCase().replace(/[^A-Z.^-]/g, '');
  const lang = (req.query?.lang || 'zh').toString() === 'en' ? 'en' : 'zh';
  if (!symbol) { res.status(400).json({ ok: false, error: 'missing symbol' }); return; }

  // key-check up front so we don't waste data fetches when AI isn't configured
  const cfg = aiConfig();
  if (!cfg.key) {
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json({ ok: false, symbol, error: `${cfg.keyName} 未配置`,
      hint: `在 Vercel 项目 env 配置 ${cfg.keyName}（AI_PROVIDER=${cfg.provider}）后重新部署即可启用 AI 研判` });
    return;
  }

  try {
    const proto = (req.headers['x-forwarded-proto'] || 'https').toString().split(',')[0];
    const host = (req.headers['x-forwarded-host'] || req.headers.host).toString();
    const base = `${proto}://${host}`;
    const [yahoo, fund] = await Promise.all([
      getJson(`${base}/api/yahoo?s=${encodeURIComponent(symbol)}&range=6mo&interval=1d`),
      getJson(`${base}/api/us-fundamentals?symbol=${encodeURIComponent(symbol)}`),
    ]);
    if (!yahoo?.quoteResponse?.result?.length) {
      res.setHeader('Cache-Control', 'no-store');
      res.status(200).json({ ok: false, symbol, error: '无价格数据，无法研判' });
      return;
    }
    const digest = buildDigest(symbol, yahoo, fund);
    const { json: take, provider, model } = await aiCompleteJson({
      system: SYSTEM + (lang === 'en' ? EN_NOTE : ''),
      user: `请基于以下结构化数据给出研判（只输出 JSON）：\n${JSON.stringify(digest)}`,
      maxTokens: 1024,
    });
    res.status(200).json({ ok: true, symbol, provider, model, ts: Date.now(), take, digest });
  } catch (e) {
    res.setHeader('Cache-Control', 'no-store');
    res.status(502).json({ ok: false, symbol, error: e.message });
  }
}
