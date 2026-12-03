// Vercel serverless: proxy Yahoo Finance quotes via v8 chart API
// GET /api/yahoo?s=^VIX,DX-Y.NYB,^TNX,SPY,QQQ,NVDA
// GET /api/yahoo?s=AAPL&range=5d&interval=1d  — includes sparkline closes
export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cache-Control', 's-maxage=60, stale-while-revalidate=120');
  try {
    const range = (req.query.range || '1d').toString();
    const interval = (req.query.interval || '1d').toString();
    // Include OHLC series whenever an explicit range is requested (incl. 1d intraday).
    const withChart = !!req.query.range;
    const symbols = (req.query.s || '^VIX').toString().split(',').map(s => s.trim()).filter(Boolean).slice(0, 50);
    const results = await Promise.allSettled(
      symbols.map(async (sym) => {
        const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?interval=${encodeURIComponent(interval)}&range=${encodeURIComponent(range)}`;
        const r = await fetch(url, {
          headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' },
          signal: AbortSignal.timeout(10000),
        });
        let data = await r.json();
        let result = data?.chart?.result?.[0];
        let meta = result?.meta;
        // Yahoo writes US share classes with a dash (BRK-B, BF-B); users type BRK.B. Retry once with the dash form.
        if (!meta && /^[A-Z]{1,5}\.[A-Z]$/.test(sym)) {
          const alt = sym.replace('.', '-');
          const r2 = await fetch(url.replace(encodeURIComponent(sym), encodeURIComponent(alt)), { headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' }, signal: AbortSignal.timeout(10000) });
          data = await r2.json(); result = data?.chart?.result?.[0]; meta = result?.meta;
          if (meta) meta.symbol = sym; // keep the caller's spelling so table rows still match
        }
        if (!meta) return null;
        const price = meta.regularMarketPrice;
        let prevClose = meta.chartPreviousClose || meta.previousClose;
        let chgPct = prevClose ? ((price - prevClose) / prevClose) * 100 : 0;
        let closes, timestamps, ohlc;
        if (withChart) {
          const quote = result?.indicators?.quote?.[0] || {};
          const rawO = quote.open || [], rawH = quote.high || [], rawL = quote.low || [],
                rawC = quote.close || [], rawV = quote.volume || [];
          const rawTs = result?.timestamp || [];
          const num = x => (x == null ? null : Number(x));
          closes = [];
          timestamps = [];
          ohlc = [];
          rawC.forEach((c, i) => {
            if (c == null) return;
            closes.push(Number(c));
            timestamps.push(rawTs[i] ?? null);
            ohlc.push({ t: rawTs[i] ?? null, o: num(rawO[i]), h: num(rawH[i]), l: num(rawL[i]), c: Number(c), v: num(rawV[i]) });
          });
          // chartPreviousClose is the close *before the requested range* → with range=5d/1mo it yields a
          // multi-day change, not today's. For daily+ bars, derive the true previous session close from the series.
          if (/^(1d|5d|1wk|1mo|3mo)$/.test(interval) && closes.length >= 2) {
            const dayOf = t => (t ? new Date(t * 1000).toISOString().slice(0, 10) : null);
            const lastIsCurrent = dayOf(timestamps[timestamps.length - 1]) === dayOf(meta.regularMarketTime);
            const pc = lastIsCurrent ? closes[closes.length - 2] : closes[closes.length - 1];
            if (pc) { prevClose = pc; chgPct = ((price - pc) / pc) * 100; }
          }
        }
        return {
          symbol: meta.symbol,
          regularMarketPrice: price,
          regularMarketChangePercent: chgPct,
          regularMarketDayHigh: meta.regularMarketDayHigh,
          regularMarketDayLow: meta.regularMarketDayLow,
          regularMarketVolume: meta.regularMarketVolume,
          fiftyTwoWeekHigh: meta.fiftyTwoWeekHigh,
          fiftyTwoWeekLow: meta.fiftyTwoWeekLow,
          previousClose: prevClose,
          shortName: meta.shortName || meta.longName,
          exchangeName: meta.fullExchangeName || meta.exchangeName,
          currency: meta.currency,
          closes,
          timestamps,
          ohlc,
        };
      })
    );
    const quotes = results
      .filter(r => r.status === 'fulfilled' && r.value)
      .map(r => r.value);
    // Return in same shape as old v7 response for dashboard compatibility
    res.status(200).json({ quoteResponse: { result: quotes } });
  } catch (err) {
    res.setHeader('Cache-Control', 'no-store');
    res.status(500).json({ error: err.message });
  }
}
