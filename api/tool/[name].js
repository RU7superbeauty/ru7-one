// REST adapter for shared tool implementations.
// GET /api/tool/{name}?arg1=...&arg2=...
//
// Coerces numeric-looking query params (so n=10 becomes a number, not "10").
// Returns the tool's JSON result directly, or { error } on failure.

// NOTE: mcp/tools.js is ESM-only (mcp/package.json sets "type":"module") while Vercel
// compiles this handler to CJS, so a static import becomes require() and throws
// ERR_REQUIRE_ESM at module load. It must be loaded via dynamic import() inside the handler.

const NUMERIC_RE = /^-?\d+(\.\d+)?$/;

function coerceArgs(query) {
  const out = {};
  for (const [k, v] of Object.entries(query || {})) {
    if (k === 'name') continue;
    if (Array.isArray(v)) { out[k] = v; continue; }
    if (typeof v === 'string' && NUMERIC_RE.test(v)) out[k] = Number(v);
    else out[k] = v;
  }
  return out;
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cache-Control', 's-maxage=30, stale-while-revalidate=60');

  const { HANDLERS } = await import('../../mcp/tools.js');
  const name = req.query?.name;
  const fn = HANDLERS[name];
  if (!fn) {
    res.setHeader('Cache-Control', 'no-store');
    return res.status(404).json({ error: 'unknown tool', available: Object.keys(HANDLERS) });
  }

  try {
    const args = coerceArgs(req.query);
    const result = await fn(args);
    return res.status(200).json(result);
  } catch (e) {
    res.setHeader('Cache-Control', 'no-store');
    return res.status(502).json({ error: e?.message || String(e), tool: name });
  }
}
