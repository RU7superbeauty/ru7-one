// Yahoo quoteSummary — short interest fallback when FINRA filter returns empty
export async function fetchYahooShortStats(symbol) {
  const sym = symbol.toUpperCase().replace(/[^A-Z.^-]/g, '');
  const url = `https://query1.finance.yahoo.com/v10/finance/quoteSummary/${encodeURIComponent(sym)}?modules=defaultKeyStatistics`;
  const r = await fetch(url, {
    headers: { 'User-Agent': 'Mozilla/5.0 (compatible; ru7dashboard/1.0)' },
    signal: AbortSignal.timeout(12000),
  });
  if (!r.ok) throw new Error(`Yahoo stats HTTP ${r.status}`);
  const data = await r.json();
  const ks = data?.quoteSummary?.result?.[0]?.defaultKeyStatistics;
  if (!ks) return { ok: false, error: 'no key statistics' };

  const pct = ks.shortPercentOfFloat?.raw ?? ks.shortPercentOfFloat;
  const shares = ks.sharesShort?.raw ?? ks.sharesShort;

  return {
    ok: true,
    source: 'yahoo',
    symbol: sym,
    latest: {
      settlementDate: ks.dateShortInterest?.fmt || ks.dateShortInterest || null,
      shortPercentOfFloat: pct != null ? pct * (pct < 1 ? 100 : 1) : null,
      currentShortPositionQuantity: shares,
      daysToCover: ks.shortRatio?.raw ?? ks.shortRatio,
      issueName: sym,
    },
  };
}
