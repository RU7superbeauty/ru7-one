// US equity fundamentals — free sources first, Finnhub optional enrich
// GET /api/us-fundamentals?symbol=MRVL
//
// Sources:
//   SEC EDGAR     — Form 4 insider, 13F filing index
//   Alpha Vantage — quarterly EPS (ALPHA_VANTAGE_API_KEY)
//   FINRA         — equity short interest
//   Finnhub       — analyst consensus + metric fallback (FINNHUB_API_KEY)

import { fetchForm4Insider, fetch13FMentions, fetch13FHoldings } from './_sec-edgar.js';
import { fetchShortInterest } from './_finra-short.js';
import { fetchYahooShortStats } from './_yahoo-short.js';
import { fetchEarnings, fetchOverview } from './_alphavantage.js';

const FH_BASE = 'https://finnhub.io/api/v1';

async function finnhub(path, key) {
  const url = `${FH_BASE}${path}${path.includes('?') ? '&' : '?'}token=${key}`;
  const r = await fetch(url, {
    headers: { 'User-Agent': 'ru7dashboard/1.0' },
    signal: AbortSignal.timeout(12000),
  });
  if (!r.ok) throw new Error(`Finnhub HTTP ${r.status}`);
  return r.json();
}

function fromDate(days) {
  return new Date(Date.now() - days * 86400000).toISOString().slice(0, 10);
}

async function fetchEarningsCalendar(symbol, key) {
  const sym = symbol.toUpperCase().replace(/[^A-Z.^-]/g, '');
  const from = new Date().toISOString().slice(0, 10);
  const to = new Date(Date.now() + 100 * 86400000).toISOString().slice(0, 10);
  const data = await finnhub(
    `/calendar/earnings?from=${from}&to=${to}&symbol=${encodeURIComponent(sym)}`,
    key,
  );
  const rows = (data?.earningsCalendar || []).filter((e) => e.symbol === sym);
  rows.sort((a, b) => String(a.date).localeCompare(String(b.date)));
  const next = rows[0] || null;
  return {
    ok: true,
    source: 'finnhub',
    symbol: sym,
    next: next
      ? {
          date: next.date,
          epsEstimate: next.epsEstimate,
          revenueEstimate: next.revenueEstimate,
          quarter: next.quarter,
          year: next.year,
        }
      : null,
    calendar: rows.slice(0, 4),
  };
}

function buildRevenueEarnings(fhEarn, avEarn) {
  const rows = [];
  const push = (r) => {
    if (r.revenueActual == null && r.revenueEstimate == null) return;
    rows.push(r);
  };
  if (Array.isArray(fhEarn)) {
    fhEarn.slice(0, 8).forEach((e) => {
      push({
        period: e.period || `${e.year}-Q${e.quarter}`,
        revenueActual: e.revenueActual ?? e.actualRevenue ?? null,
        revenueEstimate: e.revenueEstimate ?? e.estimateRevenue ?? null,
        surprisePercent: e.revenueSurprisePercent ?? null,
        source: 'finnhub',
      });
    });
  }
  if (!rows.length && avEarn?.ok && avEarn.earnings?.length) {
    avEarn.earnings.forEach((e) => {
      if (e.revenueActual != null || e.revenueEstimate != null) {
        push({
          period: e.period || e.date,
          revenueActual: e.revenueActual,
          revenueEstimate: e.revenueEstimate,
          surprisePercent: e.revenueSurprisePercent,
          source: 'alpha-vantage',
        });
      }
    });
  }
  return rows;
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cache-Control', 's-maxage=600, stale-while-revalidate=1800');

  const symbol = (req.query?.symbol || '').toString().toUpperCase().replace(/[^A-Z.^-]/g, '');
  if (!symbol) {
    res.status(400).json({ ok: false, error: 'missing symbol' });
    return;
  }

  const fhKey = process.env.FINNHUB_API_KEY;
  const parseForm4 = req.query?.parse === '1' || req.query?.parse === 'true';
  const form4ParseLimit = parseForm4 ? 1 : 0;

  try {
    const [secInsiderR, sec13fR, sec13fHoldR, finraR, fhRecR, fhMetricsR, fhEarnR, fhInsiderR, fhCalR] =
      await Promise.allSettled([
        fetchForm4Insider(symbol, { parseLimit: form4ParseLimit, parseTimeoutMs: 9000 }),
        fetch13FMentions(symbol, 6),
        fetch13FHoldings(symbol, { maxFilings: 3, maxHolders: 10 }),
        fetchShortInterest(symbol),
        fhKey
          ? finnhub(`/stock/recommendation?symbol=${encodeURIComponent(symbol)}`, fhKey)
          : Promise.resolve(null),
        fhKey
          ? finnhub(`/stock/metric?symbol=${encodeURIComponent(symbol)}&metric=all`, fhKey)
          : Promise.resolve(null),
        fhKey
          ? finnhub(`/stock/earnings?symbol=${encodeURIComponent(symbol)}`, fhKey)
          : Promise.resolve(null),
        fhKey
          ? finnhub(
              `/stock/insider-transactions?symbol=${encodeURIComponent(symbol)}&from=${fromDate(120)}`,
              fhKey,
            )
          : Promise.resolve(null),
        fhKey ? fetchEarningsCalendar(symbol, fhKey) : Promise.resolve(null),
      ]);

    const avEarnR = await fetchEarnings(symbol)
      .then((v) => ({ status: 'fulfilled', value: v }))
      .catch((e) => ({ status: 'rejected', reason: e }));
    await new Promise((r) => setTimeout(r, 1200));
    const avOverviewR = await fetchOverview(symbol)
      .then((v) => ({ status: 'fulfilled', value: v }))
      .catch((e) => ({ status: 'rejected', reason: e }));

    const pick = (r) => (r.status === 'fulfilled' ? r.value : null);
    const secInsider = pick(secInsiderR);
    const sec13f = pick(sec13fR);
    const sec13fHold = pick(sec13fHoldR);
    const avEarn = pick(avEarnR);
    const avOverview = pick(avOverviewR);
    const finra = pick(finraR);
    const fhCal = pick(fhCalR);
    const fhRec = pick(fhRecR);
    const fhMetrics = pick(fhMetricsR);
    const fhEarn = pick(fhEarnR);
    const fhInsider = pick(fhInsiderR);

    const sources = [];

    let earnings = null;
    let earningsSource = null;
    if (avOverview?.ok && avOverview.overview) {
      sources.push('alpha-vantage-overview');
    }
    if (fhCal?.ok && fhCal.next) sources.push('finnhub-calendar');

    if (avEarn?.ok && avEarn.earnings?.length) {
      earnings = avEarn.earnings;
      earningsSource = 'alpha-vantage';
      sources.push('alpha-vantage');
    } else if (Array.isArray(fhEarn) && fhEarn.length) {
      earnings = fhEarn;
      earningsSource = 'finnhub';
      sources.push('finnhub');
    }

    let insider = null;
    let insiderSource = null;
    if (secInsider?.ok && secInsider.insider?.length) {
      insider = secInsider.insider;
      insiderSource = 'sec-edgar';
      sources.push('sec-edgar');
    } else if (secInsider?.ok && secInsider.filings?.length) {
      insiderSource = 'sec-edgar';
      sources.push('sec-edgar');
    } else if (fhInsider) {
      const raw = Array.isArray(fhInsider) ? fhInsider : fhInsider?.data || [];
      if (raw.length) {
        insider = raw;
        insiderSource = 'finnhub';
        sources.push('finnhub');
      }
    }

    let shortInterest = null;
    let shortSource = null;
    if (finra?.ok && finra.latest) {
      shortInterest = finra;
      shortSource = 'finra';
      sources.push('finra');
    } else {
      const yShort = await fetchYahooShortStats(symbol).catch(() => null);
      if (yShort?.ok && yShort.latest) {
        shortInterest = yShort;
        shortSource = 'yahoo';
        sources.push('yahoo-short');
      }
    }

    const filings13f = sec13f?.ok ? sec13f.filings13f : [];
    if (filings13f.length) sources.push('sec-edgar-13f');
    const holdings13f = sec13fHold?.ok ? sec13fHold.holdings || [] : [];
    if (holdings13f.length) sources.push('sec-edgar-13f-holdings');

    const recommendation = Array.isArray(fhRec) && fhRec.length ? fhRec : null;
    if (recommendation) sources.push('finnhub');

    const metrics = fhMetrics || null;
    if (metrics) sources.push('finnhub');

    const warnings = [];
    const settleWarn = (name, r) => {
      if (r.status === 'rejected') {
        warnings.push({ source: name, message: String(r.reason?.message || r.reason) });
        return;
      }
      const v = r.value;
      if (v && v.ok === false) warnings.push({ source: name, message: v.error || 'failed' });
    };
    settleWarn('sec-edgar', secInsiderR);
    settleWarn('sec-edgar-13f', sec13fR);
    settleWarn('sec-edgar-13f-holdings', sec13fHoldR);
    settleWarn('finra', finraR);
    if (avEarn && !avEarn.ok && avEarn.error) {
      warnings.push({ source: 'alpha-vantage', message: avEarn.error });
    }
    if (avOverview && !avOverview.ok && avOverview.error) {
      warnings.push({ source: 'alpha-vantage-overview', message: avOverview.error });
    }
    if (secInsider?.ok && !secInsider.insider?.length && secInsider.parseErrors) {
      warnings.push({
        source: 'sec-edgar',
        message: 'Form 4 申报已列出；XML 解析超时，可点 SEC 链接查看原文',
      });
    }
    if (!fhKey) {
      warnings.push({
        source: 'finnhub',
        message: 'FINNHUB_API_KEY 未配置：分析师共识不可用',
      });
    }

    res.status(200).json({
      ok: true,
      symbol,
      ts: Date.now(),
      sources: [...new Set(sources)],
      earnings,
      earningsSource,
      earningsNext: fhCal?.ok ? fhCal.next : null,
      earningsNextSource: fhCal?.ok && fhCal.next ? 'finnhub' : null,
      overview: avOverview?.ok ? avOverview.overview : null,
      overviewSource: avOverview?.ok ? 'alpha-vantage' : null,
      insider,
      insiderSource,
      shortInterest,
      shortSource,
      filings13f,
      holdings13f,
      holdings13fNote: sec13fHold?.note || null,
      revenueEarnings: buildRevenueEarnings(fhEarn, avEarn),
      recommendation,
      recommendationSource: recommendation ? 'finnhub' : null,
      metrics,
      metricsSource: metrics ? 'finnhub' : null,
      form4Filings: secInsider?.ok ? secInsider.filings : [],
      secMeta: secInsider?.ok
        ? { cik: secInsider.cik, companyName: secInsider.companyName }
        : null,
      warnings,
      hints: {
        sec: 'SEC_EDGAR_UA 可选，默认已设；遵守 sec.gov 访问频率',
        alphaVantage: 'ALPHA_VANTAGE_API_KEY — 免费约 25 次/天',
        finnhub: 'FINNHUB_API_KEY — 分析师共识与 metric 补充',
      },
    });
  } catch (e) {
    res.setHeader('Cache-Control', 'no-store');
    res.status(502).json({ ok: false, symbol, error: e.message });
  }
}
