// Alpha Vantage — earnings (free tier ~25 req/day)
// https://www.alphavantage.co/documentation/#earnings

const BASE = 'https://www.alphavantage.co/query';

async function avGet(functionName, symbol, key) {
  const sym = symbol.toUpperCase().replace(/[^A-Z.^-]/g, '');
  const url = `${BASE}?function=${functionName}&symbol=${encodeURIComponent(sym)}&apikey=${key}`;
  const r = await fetch(url, { signal: AbortSignal.timeout(15000) });
  if (!r.ok) throw new Error(`Alpha Vantage HTTP ${r.status}`);
  const data = await r.json();
  if (data.Note || data.Information) {
    return { ok: false, error: data.Note || data.Information, rateLimited: true };
  }
  if (data['Error Message']) {
    return { ok: false, error: data['Error Message'] };
  }
  return { ok: true, data };
}

export async function fetchEarnings(symbol) {
  const key = process.env.ALPHA_VANTAGE_API_KEY;
  if (!key) {
    return { ok: false, error: 'ALPHA_VANTAGE_API_KEY not configured' };
  }

  const res = await avGet('EARNINGS', symbol, key);
  if (!res.ok) return res;
  const data = res.data;
  const sym = symbol.toUpperCase().replace(/[^A-Z.^-]/g, '');

  const quarterly = (data.quarterlyEarnings || []).slice(0, 8).map((e) => ({
    period: e.fiscalDateEnding,
    date: e.reportedDate,
    actual: e.reportedEPS != null ? Number(e.reportedEPS) : null,
    estimate: e.estimatedEPS != null ? Number(e.estimatedEPS) : null,
    surprise: e.surprise != null ? Number(e.surprise) : null,
    surprisePercent: e.surprisePercentage != null ? Number(e.surprisePercentage) : null,
  }));

  return {
    ok: true,
    source: 'alpha-vantage',
    symbol: sym,
    earnings: quarterly,
  };
}

function num(v) {
  if (v == null || v === '' || v === 'None') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

export async function fetchOverview(symbol) {
  const key = process.env.ALPHA_VANTAGE_API_KEY;
  if (!key) {
    return { ok: false, error: 'ALPHA_VANTAGE_API_KEY not configured' };
  }
  const res = await avGet('OVERVIEW', symbol, key);
  if (!res.ok) return res;
  const o = res.data;
  const sym = symbol.toUpperCase().replace(/[^A-Z.^-]/g, '');
  const rev = num(o.RevenueTTM);
  const gp = num(o.GrossProfitTTM);
  return {
    ok: true,
    source: 'alpha-vantage',
    symbol: sym,
    overview: {
      name: o.Name,
      sector: o.Sector,
      industry: o.Industry,
      marketCap: num(o.MarketCapitalization),
      pe: num(o.PERatio),
      forwardPe: num(o.ForwardPE),
      peg: num(o.PEGRatio),
      epsTtm: num(o.DilutedEPSTTM),
      profitMargin: num(o.ProfitMargin),
      operatingMargin: num(o.OperatingMarginTTM),
      revenueGrowthYoy: num(o.QuarterlyRevenueGrowthYOY),
      earningsGrowthYoy: num(o.QuarterlyEarningsGrowthYOY),
      grossMargin: rev && gp ? gp / rev : null,
      analystTarget: num(o.AnalystTargetPrice),
      beta: num(o.Beta),
      dividendYield: num(o.DividendYield),
      latestQuarter: o.LatestQuarter,
      operatingCashflowTtm: num(o.OperatingCashflowTTM),
      freeCashFlow: num(o.FreeCashFlow ?? o.FreeCashFlowTTM),
    },
  };
}
