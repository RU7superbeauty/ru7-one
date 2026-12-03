// Shared health check logic — used by api/health.js (GET endpoint) and api/cron/health-check.js (cron)
// Underscore prefix: Vercel treats this as a private module, not a route

const CF_WORKER = process.env.SIGNALS_WORKER_URL || ''; // 信号 Worker（不在本仓库），未配置时跳过该项检查

const SIGNAL_CHECKS = [
  { type: 'mm-alerts',     maxAgeH: 5,   critical: true,  label: 'MM预警'   },
  { type: 'futures',       maxAgeH: 5,   critical: true,  label: '合约信号'  },
  { type: 's-tier',        maxAgeH: 12,  critical: true,  label: 'S-Tier信号' },
  { type: 'trade-picks',   maxAgeH: 25,  critical: false, label: '交易精选'  },
  { type: 'grid-scan',     maxAgeH: 25,  critical: false, label: '网格扫描'  },
  { type: 'macro-alerts',  maxAgeH: 25,  critical: false, label: '宏观预警'  },
  { type: 'market-alert',  maxAgeH: 25,  critical: false, label: '市场警报'  },
  { type: 'market-digest', maxAgeH: 25,  critical: false, label: '市场摘要'  },
  { type: 'backtest',      maxAgeH: 170, critical: false, label: '回测数据'  },
];

function extractTimestamp(data) {
  if (!data || typeof data !== 'object') return null;
  for (const key of ['timestamp', 'ts', 'updatedAt', 'generatedAt', 'time', 'date', 'lastCheck', 'checkedAt']) {
    const v = data[key];
    if (typeof v === 'number' && v > 1e12) return v;
    if (typeof v === 'string') {
      const n = Date.parse(v);
      if (!isNaN(n)) return n;
    }
  }
  if (data.latest) return extractTimestamp(data.latest);
  if (Array.isArray(data.alerts) && data.alerts[0]) return extractTimestamp(data.alerts[0]);
  return null;
}

function ageStr(ms) {
  const h = ms / 3600000;
  if (h < 1) return `${Math.round(ms / 60000)}min`;
  if (h < 24) return `${h.toFixed(1)}h`;
  return `${(h / 24).toFixed(1)}d`;
}

async function checkSignal({ type, maxAgeH, critical, label }) {
  if (!CF_WORKER) return { id: `sig-${type}`, label, status: 'ok', msg: '未配置 SIGNALS_WORKER_URL，跳过', ms: 0 };
  const t0 = Date.now();
  try {
    const r = await fetch(`${CF_WORKER}/api/signals/${type}`, { signal: AbortSignal.timeout(8000) });
    const ms = Date.now() - t0;
    if (r.status === 404) {
      return { id: `sig-${type}`, label, status: critical ? 'error' : 'warn', msg: '无数据', ms };
    }
    if (!r.ok) {
      return { id: `sig-${type}`, label, status: 'error', msg: `HTTP ${r.status}`, ms };
    }
    const data = await r.json();
    const ts = extractTimestamp(data);
    if (!ts) {
      const extra = type === 'macro-alerts' && Array.isArray(data?.alerts)
        ? `（${data.alerts.length} 条预警）`
        : '';
      return { id: `sig-${type}`, label, status: 'ok', msg: `数据可用${extra}`, ms };
    }
    const ageMs = Date.now() - ts;
    const maxAgeMs = maxAgeH * 3600000;
    if (ageMs > maxAgeMs * 2 && critical) {
      return { id: `sig-${type}`, label, status: 'error', msg: `已 ${ageStr(ageMs)} 未更新（阈值 ${maxAgeH}h）`, ms };
    }
    if (ageMs > maxAgeMs) {
      return { id: `sig-${type}`, label, status: 'warn', msg: `已 ${ageStr(ageMs)} 未更新（阈值 ${maxAgeH}h）`, ms };
    }
    return { id: `sig-${type}`, label, status: 'ok', msg: `${ageStr(ageMs)} 前更新`, ms };
  } catch (e) {
    return { id: `sig-${type}`, label, status: 'error', msg: e.name === 'TimeoutError' ? '请求超时' : e.message, ms: Date.now() - t0 };
  }
}

async function checkJsonApi(baseUrl, path, id, label, validate, init) {
  const t0 = Date.now();
  try {
    const r = await fetch(`${baseUrl}${path}`, { ...init, signal: AbortSignal.timeout(init?.method === 'POST' ? 15000 : 10000) });
    const ms = Date.now() - t0;
    if (!r.ok) return { id, label, status: 'error', msg: `HTTP ${r.status}`, ms };
    const d = await r.json();
    if (d?.error || d?.success === false) {
      return { id, label, status: 'error', msg: d.error || d.message || d.code || '上游错误', ms };
    }
    const result = validate(d);
    if (typeof result === 'object' && result.status) return { id, label, ...result, ms };
    return { id, label, status: 'ok', msg: String(result), ms };
  } catch (e) {
    return { id, label, status: 'error', msg: e.name === 'TimeoutError' ? '请求超时' : e.message, ms: Date.now() - t0 };
  }
}

async function checkAlphaApi(baseUrl) {
  return checkJsonApi(baseUrl, '/api/alpha', 'api-alpha', 'Alpha代币列表', (d) => {
    const arr = Array.isArray(d) ? d : d?.data ?? [];
    if (arr.length < 100) return { status: 'error', msg: `只有 ${arr.length} 条（预期 ≥100）` };
    return `${arr.length} 个代币`;
  });
}

async function checkBinanceApi(baseUrl) {
  return checkJsonApi(baseUrl, '/api/binance', 'api-binance', 'Binance行情', (d) => {
    if (!d?.spot && !d?.futures) return { status: 'error', msg: '缺少 spot/futures 字段' };
    const spotCount = Object.keys(d.spot ?? {}).length;
    if (spotCount < 50) return { status: 'error', msg: `现货对过少 (${spotCount})` };
    return `${spotCount} 现货对`;
  });
}

async function checkHlApi(baseUrl) {
  const get = await checkJsonApi(baseUrl, '/api/hl', 'api-hl-leaderboard', 'HL排行榜', (d) => {
    const rows = Array.isArray(d) ? d : d?.leaderboardRows ?? [];
    if (rows.length < 10) return { status: 'error', msg: `仅 ${rows.length} 条` };
    return `Top ${rows.length} 交易员`;
  });
  const post = await checkJsonApi(
    baseUrl,
    '/api/hl',
    'api-hl-meta',
    'HL合约行情',
    (d) => {
      const n = Array.isArray(d) && d[0]?.universe ? d[0].universe.length : 0;
      if (n < 50) return { status: 'error', msg: `仅 ${n} 个合约` };
      return `${n} 个永续`;
    },
    { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ type: 'metaAndAssetCtxs' }) },
  );
  return [get, post];
}

async function checkPolymarketApi(baseUrl) {
  return checkJsonApi(baseUrl, '/api/polymarket', 'api-polymarket', 'Polymarket', (d) => {
    const n = d?.stats?.totalMarkets ?? d?.hot?.length ?? 0;
    if (!n) return { status: 'warn', msg: '返回为空' };
    return `${n} 个市场`;
  });
}

async function checkYahooApi(baseUrl) {
  return checkJsonApi(baseUrl, '/api/yahoo?s=SPY', 'api-yahoo', 'Yahoo宏观', (d) => {
    const q = d?.quoteResponse?.result ?? d?.result ?? [];
    if (!q.length && !d?.SPY) return { status: 'error', msg: '无行情数据' };
    return 'SPY 等标的正常';
  });
}

async function checkOiApi(baseUrl) {
  return checkJsonApi(baseUrl, '/api/oi', 'api-oi', '持仓量 OI', (d) => {
    const n = d?.symbols?.length ?? 0;
    if (n < 50) return { status: 'error', msg: `仅 ${n} 个币种 OI` };
    return `${n} 个币种 OI`;
  });
}

async function checkPageReachable(baseUrl, path, label) {
  const t0 = Date.now();
  try {
    const r = await fetch(`${baseUrl}${path}`, { signal: AbortSignal.timeout(10000) });
    const ms = Date.now() - t0;
    if (!r.ok) return { id: `page-${label}`, label: `${label}页面`, status: 'error', msg: `HTTP ${r.status}`, ms };
    return { id: `page-${label}`, label: `${label}页面`, status: 'ok', msg: 'HTTP 200', ms };
  } catch (e) {
    return { id: `page-${label}`, label: `${label}页面`, status: 'error', msg: e.name === 'TimeoutError' ? '请求超时' : e.message, ms: Date.now() - t0 };
  }
}

async function checkPageJs(baseUrl, path, label) {
  const t0 = Date.now();
  try {
    const r = await fetch(`${baseUrl}${path}`, { signal: AbortSignal.timeout(10000) });
    const ms = Date.now() - t0;
    if (!r.ok) return { id: `page-${label}`, label: `${label}页面`, status: 'error', msg: `HTTP ${r.status}`, ms };
    const html = await r.text();
    const s1 = html.indexOf('<script>');
    const e1 = html.indexOf('</script>', s1);
    if (s1 === -1 || e1 === -1) {
      return { id: `page-${label}`, label: `${label}页面`, status: 'ok', msg: '无内联脚本', ms };
    }
    const script = html.slice(s1 + 8, e1);
    try {
      new Function(`(async()=>{ ${script} })()`);
      return { id: `page-${label}`, label: `${label}页面`, status: 'ok', msg: 'JS语法正常', ms };
    } catch (syntaxErr) {
      return { id: `page-${label}`, label: `${label}页面`, status: 'error', msg: `JS语法错误: ${syntaxErr.message.slice(0, 80)}`, ms };
    }
  } catch (e) {
    return { id: `page-${label}`, label: `${label}页面`, status: 'error', msg: e.name === 'TimeoutError' ? '请求超时' : e.message, ms: Date.now() - t0 };
  }
}

/**
 * Run all health checks in parallel.
 * @param {string} baseUrl - e.g. 'https://ru7.one'
 */
export async function runHealthChecks(baseUrl) {
  const [hlChecks, signalResults, alphaResult, binanceResult, polyResult, yahooResult, oiResult, holdersPage, indexPage, hyperPage] =
    await Promise.all([
      checkHlApi(baseUrl),
      Promise.all(SIGNAL_CHECKS.map((c) => checkSignal(c))),
      checkAlphaApi(baseUrl),
      checkBinanceApi(baseUrl),
      checkPolymarketApi(baseUrl),
      checkYahooApi(baseUrl),
      checkOiApi(baseUrl),
      checkPageJs(baseUrl, '/holders', 'holders'),
      checkPageReachable(baseUrl, '/', '首页'),
      checkPageJs(baseUrl, '/hyper', 'hyper'),
    ]);

  const checks = [
    ...signalResults,
    alphaResult,
    binanceResult,
    ...hlChecks,
    polyResult,
    yahooResult,
    oiResult,
    holdersPage,
    indexPage,
    hyperPage,
  ];

  const hasError = checks.some((c) => c.status === 'error');
  const hasWarn = checks.some((c) => c.status === 'warn');
  const status = hasError ? 'critical' : hasWarn ? 'degraded' : 'healthy';
  const failed = checks.filter((c) => c.status !== 'ok');
  const summary = failed.length === 0
    ? '所有数据正常'
    : failed.map((c) => `${c.label}: ${c.msg}`).join(' | ');

  return { status, checks, ts: Date.now(), summary };
}
