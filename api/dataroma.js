// Vercel: Dataroma 超级投资者持仓 — 哪些知名机构/大佬持有该票 + 近期增减。
// GET /api/dataroma?symbol=AVGO
// 免费抓取 dataroma.com（13F 季度数据），无需 key。
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36';

function stripTags(s) { return String(s || '').replace(/<[^>]+>/g, ' ').replace(/&#8201;?/g, '').replace(/&amp;/g, '&').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim(); }
function toNum(s) { const n = Number(String(s || '').replace(/[,$\s]/g, '')); return isNaN(n) ? null : n; }
// "Add 24.66%" / "Reduce 11.91%" / "Buy" / "Sell" / "" → { dir, label, pct }
function parseActivity(s) {
  const t = stripTags(s);
  if (!t) return { dir: 'hold', label: '—', pct: null };
  const m = t.match(/([\d.]+)%/);
  const pct = m ? Number(m[1]) : null;
  const up = /add|buy/i.test(t), down = /reduce|sell/i.test(t);
  return { dir: up ? 'up' : down ? 'down' : 'hold', label: t, pct };
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cache-Control', 's-maxage=21600, stale-while-revalidate=86400'); // 6h / 24h SWR (13F 季度更新)

  const symbol = (req.query?.symbol || '').toString().toUpperCase().replace(/[^A-Z.^-]/g, '');
  if (!symbol) { res.status(400).json({ ok: false, error: 'missing symbol' }); return; }

  try {
    const r = await fetch(`https://www.dataroma.com/m/stock.php?sym=${encodeURIComponent(symbol)}`, {
      headers: { 'User-Agent': UA, Accept: 'text/html' }, signal: AbortSignal.timeout(15000),
    });
    if (!r.ok) throw new Error(`dataroma HTTP ${r.status}`);
    const html = await r.text();

    // grab the holders table (the one with "Portfolio Manager")
    const tables = html.match(/<table[\s\S]*?<\/table>/gi) || [];
    const tbl = tables.find(t => /Portfolio Manager/i.test(t));
    if (!tbl) { res.status(200).json({ ok: true, symbol, holders: [], count: 0, note: 'dataroma 无该票超投持仓记录' }); return; }

    const rows = [...tbl.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)];
    const holders = [];
    for (const row of rows) {
      const cells = [...row[1].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)].map(m => m[1]);
      if (cells.length < 6) continue;
      const manager = stripTags(cells[1]);
      if (!manager || /Portfolio Manager/i.test(manager)) continue; // skip header
      holders.push({
        manager,
        pctPortfolio: toNum(stripTags(cells[2])),
        activity: parseActivity(cells[3]),
        shares: toNum(stripTags(cells[4])),
        value: toNum(stripTags(cells[5])),
      });
    }
    res.status(200).json({ ok: true, symbol, count: holders.length, holders, source: 'dataroma', ts: Date.now() });
  } catch (e) {
    res.setHeader('Cache-Control', 'no-store');
    res.status(502).json({ ok: false, symbol, error: e.message });
  }
}
