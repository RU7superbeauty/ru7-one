// FINRA Equity Short Interest (free public API)
// POST https://api.finra.org/data/group/otcMarket/name/EquityShortInterest

const ENDPOINT = 'https://api.finra.org/data/group/otcMarket/name/EquityShortInterest';

function parseCsv(text) {
  const lines = text.trim().split(/\r?\n/).filter(Boolean);
  if (lines.length < 2) return [];
  const headers = lines[0].split(',').map((h) => h.replace(/^"|"$/g, '').trim());
  return lines.slice(1).map((line) => {
    const cols = [];
    let cur = '';
    let inQ = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        inQ = !inQ;
        continue;
      }
      if (ch === ',' && !inQ) {
        cols.push(cur);
        cur = '';
        continue;
      }
      cur += ch;
    }
    cols.push(cur);
    const row = {};
    headers.forEach((h, i) => {
      row[h] = (cols[i] || '').replace(/^"|"$/g, '').trim();
    });
    return row;
  });
}

function num(v) {
  if (v == null || v === '') return null;
  const n = Number(String(v).replace(/,/g, ''));
  return Number.isFinite(n) ? n : null;
}

async function queryFinra(body) {
  const r = await fetch(ENDPOINT, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      // FINRA 默认 CSV；混用 Accept 易触发 400
      Accept: 'text/plain',
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(25000),
  });

  const raw = await r.text();
  if (!r.ok) throw new Error(`FINRA HTTP ${r.status}: ${raw.slice(0, 120)}`);

  const ct = (r.headers.get('content-type') || '').toLowerCase();
  if (ct.includes('json') || raw.trimStart().startsWith('[') || raw.trimStart().startsWith('{')) {
    const j = JSON.parse(raw);
    return Array.isArray(j) ? j : j?.data || [];
  }
  return parseCsv(raw);
}

function recentSettlementDates(n = 6) {
  const out = [];
  const d = new Date();
  // 双周结算：从最近周五往前推
  while (out.length < n) {
    if (d.getDay() === 5) {
      out.push(d.toISOString().slice(0, 10));
    }
    d.setDate(d.getDate() - 1);
  }
  return out;
}

export async function fetchShortInterest(symbol) {
  const sym = symbol.toUpperCase().replace(/[^A-Z.^-]/g, '');

  let rows = await queryFinra({
    compareFilters: [
      { compareType: 'EQUAL', fieldName: 'issueSymbolIdentifier', fieldValue: sym },
    ],
    limit: 8,
  });

  // 部分环境按 symbol 过滤为空，改按最近结算日拉全表再筛
  if (!rows.length) {
    for (const settle of recentSettlementDates(5)) {
      const batch = await queryFinra({
        compareFilters: [
          { compareType: 'EQUAL', fieldName: 'settlementDate', fieldValue: settle },
        ],
        limit: 15000,
      });
      const hit = batch.filter(
        (r) => String(r.issueSymbolIdentifier || '').toUpperCase() === sym,
      );
      if (hit.length) {
        rows = hit;
        break;
      }
    }
  }

  if (!rows.length) {
    return { ok: true, source: 'finra', symbol: sym, records: [], latest: null };
  }

  rows.sort((a, b) =>
    String(b.settlementDate || '').localeCompare(String(a.settlementDate || '')),
  );

  const latest = rows[0];
  const cur = num(latest.currentShortPositionQuantity);
  const prev = num(latest.previousShortPositionQuantity);
  const avgDaily = num(latest.averageDailyVolumeQuantity);
  const daysToCover =
    avgDaily && cur != null && avgDaily > 0 ? cur / avgDaily : num(latest.daysToCoverQuantity);

  return {
    ok: true,
    source: 'finra',
    symbol: sym,
    records: rows,
    latest: {
      settlementDate: latest.settlementDate,
      issueName: latest.issueName,
      currentShortPositionQuantity: cur,
      previousShortPositionQuantity: prev,
      changePercent: prev && cur != null && prev > 0 ? ((cur - prev) / prev) * 100 : null,
      averageDailyVolumeQuantity: avgDaily,
      daysToCover: daysToCover,
      marketCategoryCode: latest.marketCategoryCode,
    },
  };
}
