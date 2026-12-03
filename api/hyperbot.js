export const config = { maxDuration: 30 };

const MCP_SSE = 'https://mcp.hyperbot.network/mcp/sse';
const MCP_MSG = 'https://mcp.hyperbot.network/mcp/message';

async function getSessionId() {
  const res = await fetch(MCP_SSE, {
    headers: { Accept: 'text/event-stream' },
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error('SSE ' + res.status);

  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = '';

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      const m = buf.match(/sessionId=([a-zA-Z0-9_-]+)/);
      if (m) return m[1];
    }
  } finally {
    reader.cancel().catch(() => {});
  }
  throw new Error('No sessionId in SSE stream');
}

async function callTool(sessionId, tool, args) {
  const res = await fetch(`${MCP_MSG}?sessionId=${sessionId}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      method: 'tools/call',
      params: { name: tool, arguments: args || {} },
      jsonrpc: '2.0',
      id: 1,
    }),
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) throw new Error('Tool call HTTP ' + res.status);

  const contentType = res.headers.get('content-type') || '';
  if (contentType.includes('text/event-stream')) {
    const reader = res.body.getReader();
    const dec = new TextDecoder();
    let buf = '';
    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
      }
    } finally {
      reader.cancel().catch(() => {});
    }
    const lines = buf.split('\n');
    for (const line of lines) {
      if (line.startsWith('data: ')) {
        try { return JSON.parse(line.slice(6)); } catch {}
      }
    }
    throw new Error('No valid data in SSE tool response');
  }

  return res.json();
}

function extractData(rpcResult) {
  if (rpcResult.result?.content) {
    for (const item of rpcResult.result.content) {
      if (item.type === 'text' && item.text) {
        try { return JSON.parse(item.text); } catch { return item.text; }
      }
    }
  }
  if (rpcResult.error) throw new Error(rpcResult.error.message || 'RPC error');
  return rpcResult.result;
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.status(200).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });

  const { tool, args } = req.body;
  if (!tool) return res.status(400).json({ error: 'tool required' });

  try {
    const sessionId = await getSessionId();
    const rpc = await callTool(sessionId, tool, args);
    const data = extractData(rpc);

    res.setHeader('Cache-Control', 's-maxage=15, stale-while-revalidate=30');
    res.status(200).json({ ok: true, data });
  } catch (err) {
    console.error('[hyperbot]', tool, err.message);
    res.setHeader('Cache-Control', 'no-store');
    res.status(502).json({ ok: false, error: err.message });
  }
}
