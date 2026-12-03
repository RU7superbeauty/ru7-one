// SEC EDGAR helpers (free; requires descriptive User-Agent per SEC fair access)
// https://www.sec.gov/os/webmaster-faq#code-support

const TICKERS_URL = 'https://www.sec.gov/files/company_tickers.json';
const SUBMISSIONS = 'https://data.sec.gov/submissions';

let tickerMapCache = { at: 0, map: null };

function secHeaders() {
  const ua =
    process.env.SEC_EDGAR_UA ||
    'ru7dashboard (set SEC_EDGAR_UA to "app-name your@email")';
  return { 'User-Agent': ua, Accept: 'application/json' };
}

async function secFetch(url, ms = 12000) {
  const r = await fetch(url, {
    headers: secHeaders(),
    signal: AbortSignal.timeout(ms),
  });
  if (!r.ok) throw new Error(`SEC HTTP ${r.status}`);
  return r;
}

export async function tickerToCik(symbol) {
  const sym = symbol.toUpperCase().replace(/[^A-Z.^-]/g, '');
  const now = Date.now();
  if (!tickerMapCache.map || now - tickerMapCache.at > 86400000) {
    const r = await secFetch(TICKERS_URL, 20000);
    const raw = await r.json();
    const map = {};
    for (const row of Object.values(raw)) {
      if (row?.ticker) map[row.ticker.toUpperCase()] = String(row.cik_str).padStart(10, '0');
    }
    tickerMapCache = { at: now, map };
  }
  return tickerMapCache.map[sym] || null;
}

function accessionPath(accession) {
  return accession.replace(/-/g, '');
}

function filingArchiveUrl(cikNum, accession, doc) {
  const cik = String(parseInt(cikNum, 10));
  const acc = accessionPath(accession);
  return `https://www.sec.gov/Archives/edgar/data/${cik}/${acc}/${doc}`;
}

function viewerUrl(cikPadded, accession) {
  const acc = accession.replace(/-/g, '');
  return `https://www.sec.gov/cgi-bin/viewer?action=view&cik=${parseInt(cikPadded, 10)}&accession_number=${accession}&xbrl_type=v`;
}

export function listRecentFilings(submissions, forms, limit = 12) {
  const recent = submissions?.filings?.recent;
  if (!recent?.form) return [];
  const formSet = new Set(forms.map((f) => f.toUpperCase()));
  const out = [];
  for (let i = 0; i < recent.form.length && out.length < limit; i++) {
    const form = recent.form[i];
    const match = [...formSet].some((f) => form === f || form.startsWith(f));
    if (!match) continue;
    out.push({
      form,
      filingDate: recent.filingDate[i],
      reportDate: recent.reportDate?.[i],
      accessionNumber: recent.accessionNumber[i],
      primaryDocument: recent.primaryDocument[i],
    });
  }
  return out;
}

function parseForm4Xml(xml) {
  const owner =
    xml.match(/<rptOwnerName>([^<]+)/i)?.[1]?.trim() ||
    xml.match(/<rptOwnerCik>[^<]*<\/rptOwnerCik>\s*<rptOwnerName>([^<]+)/i)?.[1]?.trim();
  const transactions = [];
  const chunks = xml.split(/<nonDerivativeTransaction>/i).slice(1);
  for (const block of chunks.slice(0, 8)) {
    const code = block.match(/<transactionCode>([^<]+)/i)?.[1]?.trim();
    const shares = block.match(/<transactionShares>[\s\S]*?<value>([^<]+)/i)?.[1];
    const price = block.match(/<transactionPricePerShare>[\s\S]*?<value>([^<]+)/i)?.[1];
    const date = block.match(/<transactionDate>[\s\S]*?<value>([^<]+)/i)?.[1]?.trim();
    if (!code && !shares) continue;
    transactions.push({
      code: code || '—',
      shares: shares != null ? Number(shares) : null,
      price: price != null ? Number(price) : null,
      transactionDate: date,
    });
  }
  return { owner, transactions };
}

async function parseForm4Filing(cikPadded, filing) {
  const cikNum = parseInt(cikPadded, 10);
  const url = filingArchiveUrl(cikNum, filing.accessionNumber, filing.primaryDocument);
  try {
    const r = await secFetch(url, 10000);
    const xml = await r.text();
    const parsed = parseForm4Xml(xml);
    return {
      filingDate: filing.filingDate,
      accessionNumber: filing.accessionNumber,
      url,
      viewerUrl: viewerUrl(cikPadded, filing.accessionNumber),
      owner: parsed.owner,
      transactions: parsed.transactions,
    };
  } catch {
    return {
      filingDate: filing.filingDate,
      accessionNumber: filing.accessionNumber,
      url,
      viewerUrl: viewerUrl(cikPadded, filing.accessionNumber),
      owner: null,
      transactions: [],
      parseError: true,
    };
  }
}

export async function fetchForm4Insider(symbol, { parseLimit = 2, parseTimeoutMs = 8000 } = {}) {
  const cik = await tickerToCik(symbol);
  if (!cik) return { ok: false, error: 'ticker not in SEC company_tickers' };

  const subR = await secFetch(`${SUBMISSIONS}/CIK${cik}.json`);
  const submissions = await subR.json();
  const filings = listRecentFilings(submissions, ['4'], 20);

  const filingsMeta = filings.slice(0, 12).map((f) => ({
    filingDate: f.filingDate,
    accessionNumber: f.accessionNumber,
    viewerUrl: viewerUrl(cik, f.accessionNumber),
  }));

  const parseOne = (f) =>
    Promise.race([
      parseForm4Filing(cik, f),
      new Promise((_, reject) => {
        setTimeout(() => reject(new Error('form4 parse timeout')), parseTimeoutMs);
      }),
    ]);

  const parsedSettled = await Promise.allSettled(
    filings.slice(0, parseLimit).map((f) => parseOne(f)),
  );
  const parsed = parsedSettled
    .filter((r) => r.status === 'fulfilled')
    .map((r) => r.value);

  const insider = [];
  for (const p of parsed) {
    for (const t of p.transactions) {
      insider.push({
        name: p.owner || '—',
        transactionDate: t.transactionDate || p.filingDate,
        filingDate: p.filingDate,
        change: t.shares,
        transactionPrice: t.price,
        code: t.code,
        accessionNumber: p.accessionNumber,
        secUrl: p.viewerUrl,
      });
    }
    if (!p.transactions.length && p.owner) {
      insider.push({
        name: p.owner,
        transactionDate: p.filingDate,
        filingDate: p.filingDate,
        change: null,
        transactionPrice: null,
        code: '—',
        accessionNumber: p.accessionNumber,
        secUrl: p.viewerUrl,
      });
    }
  }

  insider.sort((a, b) => (b.transactionDate || '').localeCompare(a.transactionDate || ''));

  return {
    ok: true,
    source: 'sec-edgar',
    cik,
    companyName: submissions?.name,
    filings: filingsMeta,
    filingsParsed: parsed,
    insider: insider.slice(0, 24),
    parseErrors: parsedSettled.filter((r) => r.status === 'rejected').length,
  };
}

/** Recent 13F-HR filings that mention this ticker (institutional filers, not issuer). */
export async function fetch13FMentions(symbol, limit = 8) {
  const sym = symbol.toUpperCase().replace(/[^A-Z.^-]/g, '');
  const end = new Date().toISOString().slice(0, 10);
  const start = new Date(Date.now() - 200 * 86400000).toISOString().slice(0, 10);
  const url =
    `https://efts.sec.gov/LATEST/search-index?q=%22${encodeURIComponent(sym)}%22` +
    `&forms=13F-HR&dateRange=custom&startdt=${start}&enddt=${end}`;

  const r = await secFetch(url, 15000);
  const data = await r.json();
  const hits = data?.hits?.hits || [];

  const filings13f = hits.slice(0, limit).map((h) => {
    const s = h._source || {};
    const ids = s.adsh || s.accession_number || '';
    const acc = ids.includes('-') ? ids : ids.replace(/^(\d{10})(\d{2})(\d{6})$/, '$1-$2-$3');
    const cik = String(s.ciks?.[0] || s.cik || '').replace(/\D/g, '').padStart(10, '0');
    const cikNum = parseInt(cik, 10) || 0;
    return {
      form: s.form || '13F-HR',
      filingDate: (s.file_date || s.period_ending || '').slice(0, 10),
      reportDate: s.period_ending,
      accessionNumber: acc,
      cik,
      filerName: s.display_names?.[0] || s.entity_name || '—',
      viewerUrl: acc
        ? `https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&CIK=${cikNum}&type=13F&dateb=&owner=include&count=10`
        : null,
      searchUrl: `https://www.sec.gov/edgar/search/#/q=%22${encodeURIComponent(sym)}%22&forms=13F-HR`,
    };
  });

  return {
    ok: true,
    source: 'sec-edgar',
    symbol: sym,
    filings13f,
    note: '全文检索含该代码的 13F 申报',
  };
}

function parseInfotableBlock(block, symbol) {
  const sym = symbol.toUpperCase();
  const issuer = block.match(/<nameOfIssuer>([^<]+)/i)?.[1]?.trim() || '';
  const title = block.match(/<titleOfClass>([^<]+)/i)?.[1]?.trim() || '';
  const cusip = block.match(/<cusip>([^<]+)/i)?.[1]?.trim() || '';
  const value = block.match(/<value>([^<]+)/i)?.[1];
  const shares = block.match(/<sshPrnamt>([^<]+)/i)?.[1];
  const hay = `${issuer} ${title} ${cusip}`.toUpperCase();
  if (!hay.includes(sym) && !issuer.toUpperCase().includes(sym)) return null;
  return {
    issuer,
    titleOfClass: title,
    cusip,
    valueThousands: value != null ? Number(value) : null,
    shares: shares != null ? Number(shares) : null,
  };
}

async function parse13FInfotableHoldings(cikNum, accession, symbol) {
  const acc = accessionPath(accession);
  const indexUrl = `https://www.sec.gov/Archives/edgar/data/${cikNum}/${acc}/index.json`;
  try {
    const idxR = await secFetch(indexUrl, 12000);
    const index = await idxR.json();
    const items = index?.directory?.item;
    const list = Array.isArray(items) ? items : items ? [items] : [];
    const doc = list.find((i) => /infotable\.xml$/i.test(i?.name || ''));
    if (!doc?.name) return null;
    const xmlR = await secFetch(filingArchiveUrl(cikNum, accession, doc.name), 18000);
    const xml = await xmlR.text();
    const rows = [];
    for (const block of xml.split(/<infoTable>/i).slice(1)) {
      const row = parseInfotableBlock(block, symbol);
      if (row) rows.push(row);
    }
    return rows.length ? rows : null;
  } catch {
    return null;
  }
}

/** Top institutional holders from latest 13F infotable parses (L1.5). */
export async function fetch13FHoldings(symbol, { maxFilings = 4, maxHolders = 12 } = {}) {
  const sym = symbol.toUpperCase().replace(/[^A-Z.^-]/g, '');
  const mentions = await fetch13FMentions(sym, maxFilings);
  if (!mentions.ok || !mentions.filings13f?.length) {
    return { ok: true, source: 'sec-edgar', symbol: sym, holdings: [], note: '无 13F 命中' };
  }

  const holdings = [];
  for (const f of mentions.filings13f.slice(0, maxFilings)) {
    const cikRaw = String(f.cik || '').replace(/\D/g, '');
    const cikNum = parseInt(cikRaw, 10) || 0;
    const acc = f.accessionNumber;
    if (!cikNum || !acc) continue;
    const rows = await parse13FInfotableHoldings(cikNum, acc, sym);
    if (!rows?.length) continue;
    const best = rows.reduce((a, b) => ((b.valueThousands || 0) > (a.valueThousands || 0) ? b : a), rows[0]);
    holdings.push({
      filerName: f.filerName,
      filingDate: f.filingDate,
      reportDate: f.reportDate,
      shares: best.shares,
      valueUsd: best.valueThousands != null ? best.valueThousands * 1000 : null,
      issuer: best.issuer,
      viewerUrl: f.viewerUrl,
    });
    if (holdings.length >= maxHolders) break;
    await new Promise((r) => setTimeout(r, 180));
  }

  holdings.sort((a, b) => (b.valueUsd || 0) - (a.valueUsd || 0));

  return {
    ok: true,
    source: 'sec-edgar-infotable',
    symbol: sym,
    holdings,
    note: '13F 申报滞后约 45 天；值为申报日市值（千美元×1000）',
  };
}
