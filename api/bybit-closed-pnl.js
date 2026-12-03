/**
 * GET /api/bybit-closed-pnl?limit=20
 * Bybit V5 已平仓盈亏（USDT 线性），需 Vercel 环境变量：
 *   BYBIT_API_KEY, BYBIT_API_SECRET
 * 可选：BYBIT_TESTNET=true
 *
 * 注意：部署在公网时，他人可访问本路径看到该 API Key 对应账户的已平仓摘要；
 * 若介意，请在 Vercel 侧做访问限制或使用独立只读子账户。
 */

import { createHmac } from 'crypto';

const RECV_WINDOW = '5000';

function sign(apiKey, apiSecret, timestamp, paramStr) {
  const str = timestamp + apiKey + RECV_WINDOW + paramStr;
  return createHmac('sha256', apiSecret).update(str).digest('hex');
}

export const config = { maxDuration: 20 };

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  if (req.method === 'OPTIONS') {
    res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    return res.status(204).end();
  }
  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'method_not_allowed' });
  }

  const apiKey = process.env.BYBIT_API_KEY;
  const apiSecret = process.env.BYBIT_API_SECRET;
  if (!apiKey || !apiSecret) {
    return res.status(503).json({
      error: 'not_configured',
      message: '请在 Vercel 环境变量中配置 BYBIT_API_KEY 与 BYBIT_API_SECRET',
    });
  }

  const testnet = process.env.BYBIT_TESTNET === 'true' || process.env.BYBIT_TESTNET === '1';
  const base = testnet ? 'https://api-testnet.bybit.com' : 'https://api.bybit.com';

  let limit = parseInt(req.query?.limit, 10);
  if (Number.isNaN(limit) || limit < 1) limit = 20;
  limit = Math.min(limit, 50);

  const params = new URLSearchParams({
    category: 'linear',
    limit: String(limit),
  });
  const paramStr = params.toString();
  const url = `${base}/v5/position/closed-pnl?${paramStr}`;
  const ts = Date.now().toString();
  const sig = sign(apiKey, apiSecret, ts, paramStr);

  try {
    const r = await fetch(url, {
      method: 'GET',
      headers: {
        'X-BAPI-API-KEY': apiKey,
        'X-BAPI-TIMESTAMP': ts,
        'X-BAPI-RECV-WINDOW': RECV_WINDOW,
        'X-BAPI-SIGN': sig,
      },
      signal: AbortSignal.timeout(12000),
    });
    const j = await r.json();
    if (j.retCode !== 0) {
      return res.status(502).json({
        error: 'bybit',
        retCode: j.retCode,
        retMsg: j.retMsg || 'unknown',
      });
    }
    const list = (j.result?.list || []).map((p) => ({
      symbol: p.symbol,
      side: p.side,
      qty: +p.qty,
      entry: +p.avgEntryPrice,
      exit: +p.avgExitPrice,
      closedPnl: +p.closedPnl,
      updatedTime: +p.updatedTime,
      createdTime: +p.createdTime,
    }));
    res.setHeader('Cache-Control', 'private, s-maxage=30, stale-while-revalidate=60');
    return res.status(200).json({ trades: list, count: list.length });
  } catch (e) {
    return res.status(502).json({ error: 'fetch_failed', message: e.message || String(e) });
  }
}
