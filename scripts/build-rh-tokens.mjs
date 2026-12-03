// 生成 Robinhood 链代币数据库：api/_rh-tokens.json
//
// 为什么要自己攒一份：这条链没有一个源是全的，而且仿盘极多 ——
//   · CoinGecko 有全量身份（769 个）但对多链币给全网数字，且不含链上新发的币
//   · Robinscan 有 isStock 与持有人数（253 个），但没有成交额，代币榜只给前 50
//   · GeckoTerminal 有池子（成交额/流动性/被什么计价），但翻页会限流、覆盖不稳
//   · 链上有 12 个叫 USDG 的合约、47 个符号存在重名，光看符号必然认错币
// 把三家拼起来、去掉仿盘、定好分类，落成一个静态文件，运行时只拉行情。
//
// 用法：node scripts/build-rh-tokens.mjs        （跑一次约 2 分钟，GT 会限流所以有间隔）
//      node scripts/build-rh-tokens.mjs --dry   （只打印统计，不写文件）
import fs from 'node:fs';
import path from 'node:path';

const OUT = path.join(import.meta.dirname, '..', 'api', '_rh-tokens.js');
const DRY = process.argv.includes('--dry');
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0 Safari/537.36';

// 生态币白名单：这条链上真正的协议/基础设施代币。
// 调研结论 —— 其实**只有 PONS**（发射台代币，$128M 日成交、8 万持有人）。
// 名字里带 Protocol / Finance / Labs 的那一长串（Sherwood Protocol、Robinhood Payments Protocol…）
// 全是发射台发的零成交玩具，不能按名字认。DEX 品牌名里也只有 pons 对得上真代币。
// 所以采用「反向白名单」：列出生态币，其余原生币一律算 Meme —— 新 Meme 天天出，追不过来。
const ECO = new Set(['PONS']);
// 仿股票：符号和价格都贴着一只真美股（HOOD $119 vs 股价 $117），但不是 Robinhood 发的股票代币，
// 名字没有「• Robinhood Token」后缀。按地址指定 —— 同符号的其他 meme 不能一并算进来。
const MIRROR = new Set(['0x32ac8c1d7672667d5ebdea22935f7b06fc8d496f']);
// 计价币 / Gas / 桥过来的资产：不算这条链「发」的币，单独归类
const INFRA = new Set(['USDG', 'WETH', 'ETH', 'USDC', 'USDT', 'USD1', 'DAI', 'USDE', 'CBBTC', 'WBTC', 'LINK', 'TAO', 'PENGU', 'PAXG', 'EURC', 'XAUT']);

const get = async (u, ms = 25000) => {
  const r = await fetch(u, { headers: { 'User-Agent': UA, accept: 'application/json' }, signal: AbortSignal.timeout(ms) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
};
const sleep = ms => new Promise(r => setTimeout(r, ms));
const db = new Map();
const put = (addr, patch) => {
  const a = (addr || '').toLowerCase();
  if (!a) return;
  db.set(a, { ...(db.get(a) || { address: a }), ...patch });
};

// 先把上一版读进来当底子。GeckoTerminal 动不动限流丢几页，若每次从零重建，
// 配对关系与成交额会跟着一起倒退（实测 20 个配对币缩到 9 个）。这份库要累积，不要归零。
try {
  // 文件是 `export default {...};` 的 JS 模块，读回来要把外壳剥掉
  const raw = fs.readFileSync(OUT, 'utf8');
  const prev = JSON.parse(raw.slice(raw.indexOf('export default ') + 15).replace(/;\s*$/, ''));
  for (const t of prev.tokens || []) {
    db.set(t.a, { address: t.a, symbol: t.s, name: t.n, cgId: t.cg, stockTicker: t.t,
      pairedWith: t.p, onPons: !!t.pons, isStock: t.k === 'stock', holders: t.h ?? null });
  }
  console.log('沿用上一版:', db.size, '（生成于', prev.generatedAt, '）');
} catch { console.log('没有上一版，从零建'); }

// ── CoinGecko：身份 ──
const cg = await get('https://api.coingecko.com/api/v3/coins/list?include_platform=true', 60000);
for (const c of cg) {
  if (!c.platforms?.robinhood) continue;
  put(c.platforms.robinhood, {
    cgId: c.id, symbol: (c.symbol || '').toUpperCase(), name: c.name,
    chains: Object.entries(c.platforms).filter(([k, v]) => k && v).length,
  });
}
console.log('CoinGecko:', db.size);

// ── Robinscan：isStock / 持有人数 ──
for (const [p, pages] of [['stocks', 6], ['tokens', 2]]) {
  for (let i = 1; i <= pages; i++) {
    try {
      const j = await get(`https://robinscan.io/api/${p}?page=${i}&pageSize=50`);
      for (const t of j.items || []) {
        put(t.address, {
          symbol: (t.symbol || '').toUpperCase(), name: t.name,
          isStock: !!t.isStock, stockTicker: t.stockTicker || null, holders: t.holderCount ?? null,
        });
      }
      if ((j.items || []).length < 50) break;
    } catch (e) { console.log('robinscan', p, i, e.message); }
    await sleep(400);
  }
}
console.log('+ Robinscan:', db.size);

// ── GeckoTerminal：池子（成交额 / 流动性 / 计价币 / 是否还在发射台曲线上）──
const quotedBy = new Map();
const paths = [
  ...Array.from({ length: 10 }, (_, i) => `networks/robinhood/pools?page=${i + 1}`),
  'networks/robinhood/dexes/pons-v2/pools?page=1&sort=h24_volume_usd_desc',
  'networks/robinhood/dexes/pons-dot-family/pools?page=1&sort=h24_volume_usd_desc',
  'networks/robinhood/new_pools?page=1',
];
for (const p of paths) {
  try {
    const j = await get(`https://api.geckoterminal.com/api/v2/${p}`, 15000);
    for (const x of j.data || []) {
      const a = (x.relationships?.base_token?.data?.id || '').replace('robinhood_', '').toLowerCase();
      const q = (x.relationships?.quote_token?.data?.id || '').replace('robinhood_', '').toLowerCase();
      if (!a) continue;
      const cur = db.get(a) || { address: a };
      put(a, {
        symbol: cur.symbol || (x.attributes?.name || '').split('/')[0].trim().toUpperCase(),
        vol24h: (cur.vol24h || 0) + (Number(x.attributes?.volume_usd?.h24) || 0),
        onPons: cur.onPons || (x.relationships?.dex?.data?.id || '').startsWith('pons'),
      });
      if (q) { const s = quotedBy.get(a) || new Set(); s.add(q); quotedBy.set(a, s); }
    }
  } catch (e) { console.log('GT', p.slice(0, 40), e.message); }
  await sleep(2500);   // GT 免费额度 ~30 次/分钟，别打太快
}
console.log('+ GeckoTerminal:', db.size);

// ── 持有人数：全量拉一遍存进库 ──
// 页面上的表要直接有值，不能等运行时现拉（Robinscan 榜单只覆盖 247 个，逐个补又慢）。
// 榜单先扫一遍，剩下的按地址逐个问 /api/tokens/{address}。
// ⚠ 间隔别小于 200ms：60ms 时 Robinscan 会静默丢请求，成功数反而更低。
{
  const bulk = new Set();
  for (const [path, pages] of [['stocks', 6], ['tokens', 2]]) {
    for (let i = 1; i <= pages; i++) {
      try {
        const jj = await get(`https://robinscan.io/api/${path}?page=${i}&pageSize=50`);
        for (const t of jj.items || []) {
          const a = (t.address || '').toLowerCase();
          if (a && t.holderCount != null) { put(a, { holders: t.holderCount }); bulk.add(a); }
        }
        if ((jj.items || []).length < 50) break;
      } catch (e) { console.log('holders bulk', path, i, e.message); }
      await sleep(300);
    }
  }
  // 榜单只覆盖 250 来个，剩下的要按地址逐个问 —— 单个 ~700ms，串行 650 个就是 10 分钟，
  // 中途一断这整轮（含前面 CoinGecko/GeckoTerminal 那几分钟）全白跑。
  // 所以逐个补那步拆到 scripts/fetch-rh-holders.mjs：并发 4、每 40 个落盘、断了接着跑。
  const rest = [...db.values()].filter(t => t.holders == null && t.address).length;
  console.log(`持有人数：榜单覆盖 ${bulk.size}，还缺 ${rest} 个 —— 跑 node scripts/fetch-rh-holders.mjs 补齐`);
  // 上一版已经拉到的持有人数别丢（prev 合并时带进来的）
}

// ── 定分类 ──
const stockAddr = new Set([...db.values()].filter(t => t.isStock || /•\s*Robinhood Token\s*$/i.test(t.name || '')).map(t => t.address));
for (const t of db.values()) {
  // 这次没抓到池子的，沿用上一版记过的配对关系
  const fresh = [...(quotedBy.get(t.address) || [])].filter(q => stockAddr.has(q)).map(q => db.get(q)?.symbol).filter(Boolean);
  const paired = fresh.length ? fresh : (t.pairedWith || []);
  const sym = t.symbol || '';
  t.pairedWith = paired.length ? [...new Set(paired)] : undefined;
  t.kind = stockAddr.has(t.address) ? 'stock'
    : INFRA.has(sym) ? 'infra'
      : MIRROR.has(t.address) ? 'mirror'
        : paired.length ? 'paired'
          : ECO.has(sym) ? 'eco' : 'meme';
}

// ── 仿盘去重 ──
// 链上 12 个合约都叫 USDG、47 个符号有重名，仿盘还刷出几十万「持有人」。
// 同符号里选一个当正主：先看有没有成交额，再看 CoinGecko 认不认，最后比持有人数。
const bySym = new Map();
for (const t of db.values()) {
  if (!t.symbol) continue;
  (bySym.get(t.symbol) || bySym.set(t.symbol, []).get(t.symbol)).push(t);
}
let dupes = 0;
for (const [, list] of bySym) {
  if (list.length < 2) continue;
  const rank = t => [(t.vol24h || 0) > 0 ? 1 : 0, t.cgId ? 1 : 0, t.holders || 0];
  list.sort((a, b) => { const A = rank(a), B = rank(b); return B[0] - A[0] || B[1] - A[1] || B[2] - A[2]; });
  list.slice(1).forEach(t => { t.dupe = true; dupes++; });
}

const tokens = [...db.values()].sort((a, b) => (b.vol24h || 0) - (a.vol24h || 0)).map(t => ({
  a: t.address, s: t.symbol || null, n: t.name || null, k: t.kind,
  ...(t.cgId ? { cg: t.cgId } : {}), ...(t.stockTicker ? { t: t.stockTicker } : {}),
  ...(t.pairedWith ? { p: t.pairedWith } : {}), ...(t.onPons ? { pons: 1 } : {}),
  // m = 这个币同时存在于别的链上（桥过来的）。核实上币时必须排掉：
  // 它们在这条链诞生前就在币安/Aster 上了，价格自然对得上，算进来等于同义反复。
  ...(t.chains > 1 ? { m: 1 } : {}), ...(t.holders != null ? { h: t.holders } : {}), ...(t.dupe ? { dupe: 1 } : {}),
}));
const stat = k => tokens.filter(t => t.k === k && !t.dupe).length;
const out = {
  generatedAt: new Date().toISOString(),
  note: '由 scripts/build-rh-tokens.mjs 生成，来源 CoinGecko + Robinscan + GeckoTerminal。只存身份与分类，行情运行时拉。',
  counts: { total: tokens.length, dupes, stock: stat('stock'), paired: stat('paired'), eco: stat('eco'), meme: stat('meme'), mirror: stat('mirror'), infra: stat('infra') },
  tokens,
};
console.log('\n=== 结果 ===');
console.log(out.counts);
if (!DRY) {
  const nl = String.fromCharCode(10);
  const head = [
    '// Robinhood 链代币数据库 —— 由 scripts/build-rh-tokens.mjs 生成，请勿手改。',
    '// 存的是身份、分类与持有人数（价格与成交额运行时拉）。',
    '// 写成 .js 而不是 .json：Vercel 打包对 fs 读文件的追踪不保险，import 模块才稳。',
    '',
  ].join(nl);
  fs.writeFileSync(OUT, head + 'export default ' + JSON.stringify(out) + ';' + nl);
  console.log('写入', OUT, Math.round(JSON.stringify(out).length / 1024) + 'KB');
}
