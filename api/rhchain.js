// Vercel: Robinhood Chain (Arbitrum Orbit L2, chainId 4663) — tokenized stocks + chain activity.
// GET /api/rhchain?type=tokens    → { ok, ts, stocks:[...], others:[...], counts }
// GET /api/rhchain?type=activity  → { ok, ts, chain:{...}, series:[{date,count}], live:{...} }
// Blockscout needs a browser User-Agent (else Cloudflare challenge HTML). Pagination is cursor-based:
// forward next_page_params verbatim, drop nulls, serialize booleans as true/false.
// `transactions_today` on Blockscout is a stale counter (usually = last full day) → live rate is sampled from RPC.
import crypto from 'node:crypto';
import RH_DB from './_rh-tokens.js';

const BS = 'https://robinhoodchain.blockscout.com/api/v2';
// GeckoTerminal 索引了 Robinhood 链（network id 'robinhood'），免费无 key。
// 毕业路径整条链路只用它，所以 Blockscout 挂着的时候这张卡照常出。
const GT = 'https://api.geckoterminal.com/api/v2';
const RPC = 'https://rpc.mainnet.chain.robinhood.com';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0 Safari/537.36';
const CHAIN_ID = 4663;
const num = v => (v == null || v === '' ? null : Number(v));
const activeCount = rows => rows.filter(t => (t.price || 0) > 0 || (t.volume24h || 0) > 0 || (t.mcap || 0) > 0).length;
const errMsg = e => String(e?.message || e || 'unknown');
const addReason = (arr, scope, reason, extra = {}) => arr.push({ scope, reason, ...extra });
const withStaleQuality = (data, stale) => ({
  ...data,
  quality: {
    ...(data?.quality || {}),
    stale: { ...(data?.quality?.stale || { isStale: false }), ...stale },
  },
});
function setCache(res, edgeSec, swrSec) {
  res.setHeader('Cache-Control', `s-maxage=${edgeSec}, stale-while-revalidate=${swrSec}`);
  res.setHeader('CDN-Cache-Control', `public, s-maxage=${edgeSec}`);
  res.setHeader('Vercel-CDN-Cache-Control', `public, s-maxage=${edgeSec}`);
}
// 原生 Meme 白名单改为数据库驱动：由脚本聚合 CoinGecko + Robinscan + GeckoTerminal 后离线产出，
// 能覆盖大部分新币，避免手工维护 10 来个符号导致名单过窄。
const RH_MEME_FALLBACK = ['CASHCAT', 'AI', 'SHRUB', 'GOOSE', 'AMC', 'CHUMP', 'BONER', 'MICRODUCK',
  'PIPEDOG', 'TENDIES', 'HMM', 'MOO', 'JOHN', 'IF', 'YOLO', 'ROBINCAT'];
const RH_MEME_ROWS = (RH_DB?.tokens || []).filter(t => t?.k === 'meme' && !t.dupe && !t.m && t.s && t.a);
const RH_MEME_SYMBOLS = new Set(RH_MEME_ROWS.map(t => String(t.s).toUpperCase()));
const RH_MEME_ADDRESSES = new Set(RH_MEME_ROWS.map(t => String(t.a).toLowerCase()));
if (!RH_MEME_SYMBOLS.size) RH_MEME_FALLBACK.forEach(s => RH_MEME_SYMBOLS.add(s));
// GreenHood 与 Robinhood Markets 股票代币都使用 HOOD，必须按合约区分。
RH_MEME_ADDRESSES.add('0xdaa8f3f54c66e9be2c44c1b6b566cbd07229ced3');

// Blockscout throws intermittent 500s → one retry with a short backoff. A *timeout* is retried only
// when the caller already knows the host is answering (`retryTimeout`): when Blockscout is down it
// times out on everything, and a blind retry just doubles what the reader waits before the error.
async function bs(path, ms = 8000, opts = {}) {
  const { retryTimeout = false, attempt = 0 } = opts;
  try {
    const r = await fetch(`${BS}${path}`, { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(ms) });
    const ct = r.headers.get('content-type') || '';
    if (!r.ok || !ct.includes('json')) { const e = new Error(`Blockscout ${path.split('?')[0]} HTTP ${r.status}`); e.retry = r.status >= 500; throw e; }
    return r.json();
  } catch (e) {
    if (attempt < 1 && (e.retry || (e.name === 'TimeoutError' && retryTimeout))) {
      await new Promise(r => setTimeout(r, 800));
      return bs(path, ms, { ...opts, attempt: attempt + 1 });
    }
    throw e;
  }
}
// Last good payload per type (survives while the function instance is warm) → served with stale:true on upstream failure.
const lastGood = {};

// ── 持久快照（R2，S3 兼容接口）─────────────────────────────────────────────
// 为什么需要：边缘缓存是按机房分的，`lastGood` 又只活在温实例里。冷缓存 + 上游全挂时
// （2026-09-05 Blockscout 停了几小时）这两层都兜不住，页面只能报错。最后一份完整数据
// 落到 R2，抓不到时读回来，标 stale 发出去。
// 为什么手写签名：本仓库 `installCommand: echo skip` 且没有 package.json，装不了 aws-sdk；
// R2 的 S3 接口只要 SigV4，Node 自带 crypto 够用。
// 四个 env 缺任意一个整段就是空操作，行为与没有这段完全一致。
const R2 = {
  account: process.env.R2_ACCOUNT_ID,
  key: process.env.R2_ACCESS_KEY_ID,
  secret: process.env.R2_SECRET_ACCESS_KEY,
  bucket: process.env.R2_BUCKET,
};
const r2Ready = () => !!(R2.account && R2.key && R2.secret && R2.bucket);
const sha256hex = b => crypto.createHash('sha256').update(b).digest('hex');
const hmac = (k, d) => crypto.createHmac('sha256', k).update(d).digest();

// AWS SigV4 over R2 (region 固定 'auto'，service 's3')。签名头必须按字母序，且发出去的每个
// 被签名头都要真的带上；host 不显式设置（undici 不让改），签名里用 URL 自带的 host。
// 与 botocore 的输出逐字节对齐过，见 scratchpad/sigv4-r2.test。
export function r2Sign(method, host, path, body, amz, secret, accessKey) {
  const date = amz.slice(0, 8);
  const hash = sha256hex(body == null ? '' : body);
  const pairs = [
    ...(body == null ? [] : [['content-type', 'application/json']]),
    ['host', host],
    ['x-amz-content-sha256', hash],
    ['x-amz-date', amz],
  ];
  const signedHeaders = pairs.map(([k]) => k).join(';');
  const canonical = [method, path, '', ...pairs.map(([k, v]) => `${k}:${v}`), '', signedHeaders, hash].join('\n');
  const scope = `${date}/auto/s3/aws4_request`;
  const toSign = ['AWS4-HMAC-SHA256', amz, scope, sha256hex(canonical)].join('\n');
  const signingKey = ['auto', 's3', 'aws4_request'].reduce(hmac, hmac('AWS4' + secret, date));
  const sig = crypto.createHmac('sha256', signingKey).update(toSign).digest('hex');
  return { hash, authorization: `AWS4-HMAC-SHA256 Credential=${accessKey}/${scope}, SignedHeaders=${signedHeaders}, Signature=${sig}` };
}

async function r2Fetch(method, key, body) {
  const host = `${R2.account}.r2.cloudflarestorage.com`;
  const path = `/${R2.bucket}/${key}`;
  const amz = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const { hash, authorization } = r2Sign(method, host, path, body, amz, R2.secret, R2.key);
  return fetch(`https://${host}${path}`, {
    method,
    headers: {
      'x-amz-date': amz,
      'x-amz-content-sha256': hash,
      Authorization: authorization,
      ...(body == null ? {} : { 'content-type': 'application/json' }),
    },
    body: body == null ? undefined : body,
    signal: AbortSignal.timeout(6000),
  });
}

const snapKey = type => `snapshots/rhchain-${type}.json`;

// 快照读写都不该影响主流程：失败只记一行日志。
async function snapshotPut(type, data) {
  if (!r2Ready()) return;
  try {
    const r = await r2Fetch('PUT', snapKey(type), JSON.stringify(data));
    if (!r.ok) console.warn(`[rhchain] R2 put ${type} → HTTP ${r.status}`);
  } catch (e) { console.warn(`[rhchain] R2 put ${type} failed: ${e.message}`); }
}
async function snapshotGet(type) {
  if (!r2Ready()) return null;
  try {
    const r = await r2Fetch('GET', snapKey(type));
    if (!r.ok) return null;
    const d = await r.json();
    return d && d.ok ? d : null;
  } catch (e) { console.warn(`[rhchain] R2 get ${type} failed: ${e.message}`); return null; }
}
async function rpc(method, params = []) {
  const r = await fetch(RPC, { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }), signal: AbortSignal.timeout(8000) });
  const j = await r.json();
  if (j.error) throw new Error(j.error.message || 'rpc error');
  return j.result;
}

// ── 代币数据：CoinGecko + GeckoTerminal（已弃用 Blockscout）──────────────────
// 弃用理由：Blockscout 2026-09-05~06 连续 503/403，且覆盖更差 —— 它的名称搜索只翻到 193 只
// 代币化股票，CoinGecko 有 253 只，还带发行方全名。
// 两家的分工来自一个硬事实：**CoinGecko 对多链币给的是全网数字**（LINK 横跨 88 条链，
// 它报的市值是全网 89 亿，不是这条链上的几千刀）。所以：
//   · 代币化股票 → CoinGecko。253 只全部只存在于 robinhood 一条链，CG 的价格市值就是链上的
//     （实测 SPY 市值 $17.43M，与链上口径一致）。
//   · 生态 Meme / 其他链上资产 → GeckoTerminal。池子口径天然是本链的，跨链币也不会串。
// 两家都没有持有地址数 —— 那是 Blockscout 独有的，弃用后这列不再显示。
const unesc = x => (x || '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");

const CG = 'https://api.coingecko.com/api/v3';
let cgCooldownUntil = 0;
async function cg(path, ms = 20000) {
  if (Date.now() < cgCooldownUntil) throw new Error('CoinGecko 冷却中（上次 429）');
  const r = await fetch(`${CG}${path}`, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(ms) });
  if (r.status === 429) { cgCooldownUntil = Date.now() + 60000; throw new Error('CoinGecko 429 限流'); }
  if (!r.ok) throw new Error(`CoinGecko ${path.split('?')[0]} HTTP ${r.status}`);
  return r.json();
}

// CoinGecko 出「只存在于这条链上」的代币：代币化股票与本链原生 Meme。
// /coins/list 一次 3.4MB、约 2s，但整个响应有 10 分钟边缘缓存，一小时也就跑几次，
// 换来的是全量名单加发行方全名 —— Blockscout 的名称搜索只翻得到 193 只，这里有 253 只。
// ⚠ ids 不能一次塞太多：274 个 → URL 10.5KB → CoinGecko 回 414 URI Too Large（整批静默丢光）。
// 实测 140 个（URL 5.4KB）稳，且比切 100 少发一次请求 —— CoinGecko 对机房 IP 限流比较凶，
// 线上出现过三块里挂一块、名单从 193 只缩到 145 只，所以每块失败还会重试一次。
async function cgTokens() {
  const list = await cg('/coins/list?include_platform=true');
  const rows = (list || [])
    .filter(c => c.platforms?.robinhood)
    // 只保留仅存在于本链的：多链币在 CG 上是全网口径（LINK 横跨 88 条链，报的是全网 89 亿市值），
    // 混进来市值会差几个数量级。那些资产交给 GeckoTerminal 的池子口径。
    .filter(c => Object.entries(c.platforms).filter(([k, v]) => k && v).length === 1)
    .map(c => ({ id: c.id, symbol: (c.symbol || '?').toUpperCase(), name: c.name || '', address: (c.platforms.robinhood || '').toLowerCase() }));
  const isStock = r => /•\s*Robinhood Token\s*$/i.test(r.name);
  const isMeme = r => RH_MEME_SYMBOLS.has(r.symbol) || RH_MEME_ADDRESSES.has(r.address);
  // 只给需要的两类拉行情，别为无关代币烧配额。
  const stockRows = rows.filter(isStock);
  const memeRows = rows.filter(r => !isStock(r) && isMeme(r));
  if (!stockRows.length && !memeRows.length) throw new Error('CoinGecko 未返回 Robinhood 链代币');
  const mk = new Map();
  const fetchMarkets = async rows => {
    let missed = 0;
    for (let i = 0; i < rows.length; i += 140) {
      const ids = rows.slice(i, i + 140).map(r => r.id).join(',');
      const url = `/coins/markets?vs_currency=usd&per_page=250&ids=${encodeURIComponent(ids)}`;
      let m = null;
      for (let attempt = 0; attempt < 3 && !m; attempt++) {
        m = await cg(url).catch(() => null);
        if (!m && attempt < 2) await new Promise(r => setTimeout(r, 1200 * (attempt + 1)));
      }
      // 一块挂掉会让名单少上百只而毫无痕迹 —— 记下来，让上层标 partial、缩短缓存下次去补。
      if (!m) { missed++; continue; }
      for (const x of m) mk.set(x.id, x);
    }
    return missed;
  };
  // 股票与 Meme 分开抓：Meme 分块偶发失败时，不该把股票表也判成 partial。
  const [missedStocks, missedMemes] = await Promise.all([fetchMarkets(stockRows), fetchMarkets(memeRows)]);
  const map = r => {
    const m = mk.get(r.id) || {};
    return {
      symbol: r.symbol, name: r.name, address: r.address,
      price: m.current_price ?? null, supply: m.circulating_supply ?? null,
      mcap: m.market_cap || m.fully_diluted_valuation || null,
      volume24h: m.total_volume ?? null, holders: null, icon: m.image || null,
      ...(isStock(r) ? { issuer: r.name.split('•')[0].trim() } : {}),
    };
  };
  const byVol = (a, b) => (b.volume24h || 0) - (a.volume24h || 0);
  const priced = f => rows.filter(f).map(r => ({ id: r.id, ...map(r) })).filter(t => t.price != null).sort(byVol);
  // 股票不按「有价」过滤：CoinGecko 某块没回来（429 冷却时三次重试都会秒失败）时，这些地址交给下游 DexScreener / GT 补价，
  // 否则 NVDA / SPY 这种成交最大的会整块从表里消失。
  const stocks = rows.filter(isStock).map(r => ({ id: r.id, ...map(r) })).sort(byVol);
  const memes = priced(r => !isStock(r) && isMeme(r));
  // index = 本链所有「只在这条链上」的币的身份表（id / 符号 / 名字 / 地址），不含行情。
  // /api/ladder 靠它把池子里发现的币认出来（PONS 这种不在股票也不在 Meme 名单里），
  // 并且拿 CoinGecko 的 id 去核实它到底有没有在 Aster、币安上架 —— 只靠符号会大面积撞名。
  const index = rows.map(r => ({ id: r.id, symbol: r.symbol, name: r.name, address: r.address }));
  return { stocks, memes, index, missed: { stocks: missedStocks, memes: missedMemes } };
}

// 只翻 3 页：这条路只负责「其他链上资产」的前 20 名和 CoinGecko 挂掉时的兜底，
// 而 GeckoTerminal 免费额度只有 ~30 次/分钟，同一个页面上阶梯那边还要花 2 次。
// ── DexScreener：链上原生币的行情来源 ──────────────────────────────────────
// 为什么非它不可：CoinGecko 只收录了这条链很小一部分 —— 数据库里 515 个 Meme，
// 它认识且有行情的只有 17 个，靠它出表就永远只有那 17 行。
// DexScreener 按合约地址批量查（30 个/次、300 次/分钟、免 key），链上有池子就有价。
// 一个币可能有多个池：成交额累加，价格与涨跌取流动性最深的那个池。
async function dsTokens(addrs) {
  const out = new Map();
  for (let i = 0; i < addrs.length; i += 30) {
    const chunk = addrs.slice(i, i + 30);
    let rows = null;
    try {
      const r = await fetch(`https://api.dexscreener.com/tokens/v1/robinhood/${chunk.join(',')}`, {
        headers: { 'User-Agent': UA, accept: 'application/json' }, signal: AbortSignal.timeout(10000),
      });
      if (r.ok) rows = await r.json();
    } catch { /* 单块失败不影响其它块 */ }
    for (const pair of Array.isArray(rows) ? rows : []) {
      const a = (pair.baseToken?.address || '').toLowerCase();
      if (!a) continue;
      const cur = out.get(a) || { symbol: (pair.baseToken?.symbol || '').toUpperCase(), name: pair.baseToken?.name || '', address: a,
        volume24h: 0, liq: 0, price: null, chg24h: null, mcap: null,
        // 榜单与综合评分要用的细项：分档成交、买卖笔数、多周期涨跌、池子个数、币龄
        vol1h: 0, vol6h: 0, liqAll: 0, buys24h: 0, sells24h: 0, buys1h: 0, sells1h: 0, txns24h: 0, pools: 0,
        chg1h: null, chg6h: null, pairAt: null, dex: null };
      cur.volume24h += Number(pair.volume?.h24) || 0;
      cur.vol1h += Number(pair.volume?.h1) || 0;
      cur.vol6h += Number(pair.volume?.h6) || 0;
      cur.buys24h += Number(pair.txns?.h24?.buys) || 0;
      cur.sells24h += Number(pair.txns?.h24?.sells) || 0;
      cur.buys1h += Number(pair.txns?.h1?.buys) || 0;
      cur.sells1h += Number(pair.txns?.h1?.sells) || 0;
      cur.pools += 1;
      const liq = Number(pair.liquidity?.usd) || 0;
      cur.liqAll += liq;
      const at = Number(pair.pairCreatedAt) || null;
      if (at && (cur.pairAt == null || at < cur.pairAt)) cur.pairAt = at;   // 币龄按最早的池子算
      // 价格与涨跌取流动性最深的那个池，别被几百块的小池带偏
      if (liq >= cur.liq || cur.price == null) {
        cur.liq = Math.max(cur.liq, liq);
        cur.price = Number(pair.priceUsd) || cur.price;
        cur.chg24h = pair.priceChange?.h24 != null ? Number(pair.priceChange.h24) : cur.chg24h;
        cur.chg1h = pair.priceChange?.h1 != null ? Number(pair.priceChange.h1) : cur.chg1h;
        cur.chg6h = pair.priceChange?.h6 != null ? Number(pair.priceChange.h6) : cur.chg6h;
        cur.dex = pair.dexId || cur.dex;
      }
      cur.mcap = cur.mcap ?? (Number(pair.marketCap) || Number(pair.fdv) || null);
      out.set(a, cur);
    }
  }
  for (const v of out.values()) v.txns24h = v.buys24h + v.sells24h;
  return out;
}

async function gtTokens(pages = 3) {
  const ps = await Promise.all(Array.from({ length: pages }, (_, i) => gt(`/networks/robinhood/pools?page=${i + 1}`).catch(() => null)));
  const addrs = [...new Set(ps.filter(Boolean).flatMap(x => (x.data || [])
    .map(p => (p.relationships?.base_token?.data?.id || '').replace('robinhood_', ''))).filter(Boolean))];
  if (!addrs.length) throw new Error('GeckoTerminal 无池子返回');
  const chunks = [];
  for (let i = 0; i < addrs.length; i += 30) chunks.push(addrs.slice(i, i + 30));   // multi 接口一次最多 30 个
  const got = await Promise.all(chunks.map(c => gt(`/networks/robinhood/tokens/multi/${c.join(',')}`).catch(() => null)));
  return got.filter(Boolean).flatMap(x => (x.data || []).map(t => {
    const a = t.attributes || {};
    const supply = a.normalized_total_supply != null ? Number(a.normalized_total_supply) : null;
    const price = gtNum(a.price_usd);
    return {
      symbol: (a.symbol || '?').toUpperCase(), name: unesc(a.name), address: a.address, price, supply,
      mcap: gtNum(a.market_cap_usd) ?? (supply != null && price != null ? supply * price : gtNum(a.fdv_usd)),
      volume24h: gtNum(a.volume_usd?.h24), liq: gtNum(a.total_reserve_in_usd), holders: null, icon: a.image_url || null, reputation: null,
    };
  }));
}

async function gtTokensByAddr(addrs) {
  const out = new Map();
  const uniq = [...new Set((addrs || []).map(a => (a || '').toLowerCase()).filter(Boolean))];
  for (let i = 0; i < uniq.length; i += 30) {
    const chunk = uniq.slice(i, i + 30);
    const d = await gt(`/networks/robinhood/tokens/multi/${chunk.join(',')}`).catch(() => null);
    for (const t of d?.data || []) {
      const a = t.attributes || {};
      const addr = (a.address || '').toLowerCase();
      if (!addr) continue;
      const supply = a.normalized_total_supply != null ? Number(a.normalized_total_supply) : null;
      const price = gtNum(a.price_usd);
      const rec = {
        symbol: (a.symbol || '?').toUpperCase(),
        name: unesc(a.name),
        address: addr,
        price,
        supply,
        mcap: gtNum(a.market_cap_usd) ?? (supply != null && price != null ? supply * price : gtNum(a.fdv_usd)),
        volume24h: gtNum(a.volume_usd?.h24),
        liq: gtNum(a.total_reserve_in_usd),
      };
      const cur = out.get(addr);
      if (!cur || (rec.liq || 0) > (cur.liq || 0)) out.set(addr, rec);
    }
  }
  return out;
}
const hasNum = v => Number.isFinite(v) && v > 0;
const hasText = v => typeof v === 'string' && v.trim() !== '';
function fillTokenFields(base, dsRec, gtRec, baseSource) {
  const row = { ...base, address: (base.address || '').toLowerCase() };
  const pickNum = (key, fallback = null) => {
    if (hasNum(row[key])) return [row[key], baseSource];
    if (hasNum(dsRec?.[key])) return [dsRec[key], 'dexscreener'];
    if (hasNum(gtRec?.[key])) return [gtRec[key], 'geckoterminal'];
    return [fallback, 'none'];
  };
  const pickText = key => {
    if (hasText(row[key])) return [row[key], baseSource];
    if (hasText(dsRec?.[key])) return [dsRec[key], 'dexscreener'];
    if (hasText(gtRec?.[key])) return [gtRec[key], 'geckoterminal'];
    return [null, 'none'];
  };
  const [name, nameSrc] = pickText('name');
  const [price, priceSrc] = pickNum('price');
  const [vol, volSrc] = pickNum('volume24h');
  const [liq, liqSrc] = pickNum('liq', null);
  const [supply] = pickNum('supply');
  let [mcap, mcapSrc] = pickNum('mcap');
  if (!hasNum(mcap) && hasNum(price) && hasNum(supply)) {
    mcap = price * supply;
    mcapSrc = 'derived';
  }
  const symbol = hasText(row.symbol) ? row.symbol.toUpperCase() : (dsRec?.symbol || gtRec?.symbol || '?').toUpperCase();
  return {
    ...row,
    symbol,
    name: name || row.name || symbol,
    price: hasNum(price) ? price : null,
    volume24h: hasNum(vol) ? vol : null,
    mcap: hasNum(mcap) ? mcap : null,
    liq: hasNum(liq) ? liq : null,
    supply: hasNum(supply) ? supply : row.supply ?? null,
    issuer: row.issuer || ((name || '').includes('•') ? String(name).split('•')[0].trim() : row.issuer),
    fieldSource: {
      name: nameSrc,
      price: priceSrc,
      volume24h: volSrc,
      mcap: mcapSrc,
      liq: liqSrc,
    },
  };
}
async function yahooQuotes(symbols) {
  const out = new Map();
  const uniq = [...new Set((symbols || []).map(s => (s || '').toUpperCase()).filter(s => /^[A-Z.]{1,8}$/.test(s)))];
  for (let i = 0; i < uniq.length; i += 80) {
    const batch = uniq.slice(i, i + 80);
    if (!batch.length) continue;
    try {
      const r = await fetch(`https://query1.finance.yahoo.com/v7/finance/quote?symbols=${batch.join(',')}`, {
        headers: { accept: 'application/json' },
        signal: AbortSignal.timeout(12000),
      });
      if (!r.ok) continue;
      const j = await r.json();
      for (const q of j?.quoteResponse?.result || []) {
        const sym = String(q.symbol || '').toUpperCase();
        const px = Number(q.regularMarketPrice);
        if (sym && Number.isFinite(px) && px > 0) out.set(sym, px);
      }
    } catch {
      // 单批失败不影响主流程；洞察允许降级
    }
  }
  return out;
}

// 把一串已映射的代币分成三张表。Blockscout 那条路有持有人数可用来压仿盘，
// 没有持有人数可用来压仿盘，只能靠名字后缀与本链 Meme 地址库。
function classify(list) {
  const best = (map, key, t) => { const cur = map.get(key); if (!cur || (t.volume24h || 0) > (cur.volume24h || 0)) map.set(key, t); };
  const bySym = new Map();
  for (const t of list) {
    if (!/•\s*Robinhood Token\s*$/i.test(t.name || '')) continue;
    if (t.reputation && t.reputation !== 'ok') continue;
    if (t.price == null) continue;
    best(bySym, t.symbol, { ...t, issuer: (t.name || '').split('•')[0].trim() });
  }
  const stocks = [...bySym.values()].sort((a, b) => (b.volume24h || 0) - (a.volume24h || 0));
  const memeByAddr = new Map();
  for (const t of list) {
    const sym = (t.symbol || '').toUpperCase(), addr = (t.address || '').toLowerCase();
    // AMC 这种符号两边都有（A Meme Coin 与 AMC Entertainment 的股票代币）。之前靠「持有人多者胜」
    // 侥幸挑对，GT 兜底没有持有人数就会挑错 —— 直接按名字后缀把股票代币排除掉。
    if (/•\s*Robinhood Token\s*$/i.test(t.name || '')) continue;
    if (!RH_MEME_SYMBOLS.has(sym) && !RH_MEME_ADDRESSES.has(addr)) continue;
    if (t.reputation && t.reputation !== 'ok') continue;
    if (t.price == null) continue;
    best(memeByAddr, addr || sym, t);
  }
  const memes = [...memeByAddr.values()].sort((a, b) => (b.volume24h || 0) - (a.volume24h || 0));
  const memeAddrs = new Set(memes.map(t => (t.address || '').toLowerCase()));
  // 「其他链上资产」那张表已从页面下线（整栏都是桥过来的 USDG/WETH，与本页要讲的事无关），
  // 但 classify 仍返回它：CoinGecko 挂掉时这条 GT 路径要顶上股票与 Meme 两张表，顺带算出来不花额外成本。
  const others = list
    .filter(t => !/Robinhood Token/i.test(t.name || '') && !memeAddrs.has((t.address || '').toLowerCase()) && t.price != null)
    .sort((a, b) => (b.volume24h || 0) - (a.volume24h || 0))
    .slice(0, 20);
  return { stocks, memes, others };
}

async function tokens() {
  // 两家并行：CoinGecko 出代币化股票与生态 Meme，GeckoTerminal 在它挂掉时顶上。
  // 任意一家挂了，另一家那部分照常渲染；GT 还能在 CG 挂掉时顶上股票表（覆盖变窄，会标 partial）。
  // 数据库里的本链原生币（Meme / 生态币 / 与股票配对），按建库时的成交额排序取前 360 个
  // —— 12 次 DexScreener 请求，够覆盖所有有量的，再往后都是零成交的长尾。
  const nativeAddrs = (RH_DB.tokens || [])
    .filter(t => !t.dupe && !t.m && t.a && ['meme', 'eco', 'paired'].includes(t.k))
    .slice(0, 360).map(t => t.a);
  const [cgR, gtR, dsR] = await Promise.allSettled([cgTokens(), gtTokens(), dsTokens(nativeAddrs)]);
  const cgOut = cgR.status === 'fulfilled' ? cgR.value : { stocks: [], memes: [], index: [], missed: { stocks: 0, memes: 0 } };
  const gtList = gtR.status === 'fulfilled' ? gtR.value : [];
  const alt = classify(gtList);
  const ds = dsR.status === 'fulfilled' ? dsR.value : new Map();
  // 三家全空才算真挂。DexScreener 一家就够出 Meme 表，
  // CoinGecko 限流时不该连带把这张表也废掉。
  if (!cgOut.stocks.length && !cgOut.memes.length && !gtList.length && !ds.size) {
    throw new Error(cgR.reason?.message || gtR.reason?.message || dsR.reason?.message || '上游都不可用');
  }
  // 每张表各自选源：CoinGecko 覆盖更全，拿不到就退到 GeckoTerminal 的池子口径。
  // 「其他链上资产」永远走 GT —— 那一栏几乎都是跨链币，CG 会给全网数字。
  const src = {
    stocks: cgOut.stocks.length ? 'coingecko' : (alt.stocks.length ? 'geckoterminal' : 'none'),
    memes: 'pending',   // 下面按实际用了哪家覆盖
    others: alt.others.length ? 'geckoterminal' : 'none',
  };
  const stocks0 = cgOut.stocks.length ? cgOut.stocks : alt.stocks;
  // 生态 Meme 表 = 数据库里的原生币 × DexScreener 行情。
  // CoinGecko 认识的那些优先用它的数字（市值口径更准），其余全靠 DexScreener 的池子价。
  const dbBy = new Map((RH_DB.tokens || []).map(t => [t.a, t]));
  const cgByAddr = new Map(cgOut.memes.map(m => [(m.address || '').toLowerCase(), m]));
  const dsMemes = [...ds.entries()].map(([addr, d]) => {
    const cg = cgByAddr.get(addr), meta = dbBy.get(addr);
    return cg ? { ...cg, liq: d.liq, kind: meta?.k || cg.kind || 'meme', baseSource: 'coingecko' } : {
      symbol: (meta?.s || d.symbol || '?').toUpperCase(), name: meta?.n || d.name || '', address: addr,
      price: d.price, supply: null, mcap: d.mcap, volume24h: d.volume24h, liq: d.liq, chg24h: d.chg24h,
      holders: null, icon: null, kind: meta?.k || 'meme', baseSource: 'dexscreener',
    };
  }).filter(t => t.price != null).sort((a, b) => (b.volume24h || 0) - (a.volume24h || 0));
  const memes0 = dsMemes.length ? dsMemes : (cgOut.memes.length ? cgOut.memes.map(m => ({ ...m, baseSource: 'coingecko' })) : alt.memes.map(m => ({ ...m, baseSource: 'geckoterminal' })));
  src.memes = dsMemes.length ? 'dexscreener' : (cgOut.memes.length ? 'coingecko' : (alt.memes.length ? 'geckoterminal' : 'none'));
  const stockAddrs = stocks0.map(x => (x.address || '').toLowerCase()).filter(Boolean);
  const memeAddrs = memes0.map(x => (x.address || '').toLowerCase()).filter(Boolean).slice(0, 260);
  const [dsStockR, gtFillR] = await Promise.allSettled([
    stockAddrs.length ? dsTokens(stockAddrs) : Promise.resolve(new Map()),
    (stockAddrs.length || memeAddrs.length) ? gtTokensByAddr([...new Set([...stockAddrs, ...memeAddrs])]) : Promise.resolve(new Map()),
  ]);
  const dsStocks = dsStockR.status === 'fulfilled' ? dsStockR.value : new Map();
  const gtByAddr = new Map();
  const putGt = rec => {
    const addr = (rec?.address || '').toLowerCase();
    if (!addr) return;
    const cur = gtByAddr.get(addr);
    if (!cur || (rec.liq || 0) > (cur.liq || 0)) gtByAddr.set(addr, rec);
  };
  gtList.forEach(putGt);
  if (gtFillR.status === 'fulfilled') for (const rec of gtFillR.value.values()) putGt(rec);
  const stocks = stocks0
    .map(s => fillTokenFields(s, dsStocks.get((s.address || '').toLowerCase()), gtByAddr.get((s.address || '').toLowerCase()), src.stocks))
    .filter(t => t.price != null)
    .sort((a, b) => (b.volume24h || 0) - (a.volume24h || 0));
  const DS_EXTRA = ['vol1h', 'vol6h', 'liqAll', 'buys24h', 'sells24h', 'buys1h', 'sells1h', 'txns24h', 'pools', 'chg1h', 'chg6h', 'chg24h', 'pairAt', 'dex'];
  const memes = memes0
    .map(m => {
      const addr = (m.address || '').toLowerCase();
      const d = ds.get(addr);
      const row = fillTokenFields(m, d, gtByAddr.get(addr), m.baseSource || src.memes);
      const { baseSource, ...rest } = row;
      // 榜单与综合评分要的细项：fillTokenFields 只认价格/成交/市值/池深那几个字段，其余从 DexScreener 原记录补
      if (d) for (const k of DS_EXTRA) if (d[k] != null && rest[k] == null) rest[k] = d[k];
      return rest;
    })
    .filter(t => t.price != null)
    .sort((a, b) => (b.volume24h || 0) - (a.volume24h || 0));
  const others = alt.others;   // 前端已不展示，保留给 /api/ladder 之外的调用方
  // 退到 GT 出这两张表就算 partial：它只看得到有活跃池的代币，名单会窄很多。
  // CoinGecko 有分块没回来也算 partial：名单会静悄悄少几十只，缓存 TTL 缩短让下次去补。
  const partial = [
    (src.stocks !== 'coingecko' || cgOut.missed?.stocks) && 'stocks',   // 'none' 也算残缺：0 只股票绝不能当完整结果缓存/写快照
    // Meme 表现在走 DexScreener；只有退到别家（覆盖窄很多）才算残缺，
    // CoinGecko 少回几块已经不影响这张表了。
    (src.memes !== 'dexscreener') && 'memes',
  ].filter(Boolean);
  const partialReasons = [];
  if (cgR.status !== 'fulfilled') addReason(partialReasons, 'coingecko', 'unavailable', { message: errMsg(cgR.reason) });
  if (gtR.status !== 'fulfilled') addReason(partialReasons, 'geckoterminal', 'unavailable', { message: errMsg(gtR.reason) });
  if (dsR.status !== 'fulfilled') addReason(partialReasons, 'dexscreener', 'unavailable', { message: errMsg(dsR.reason) });
  if (dsStockR.status !== 'fulfilled') addReason(partialReasons, 'stocks', 'dexscreener_fill_unavailable', { message: errMsg(dsStockR.reason) });
  if (gtFillR.status !== 'fulfilled') addReason(partialReasons, 'fill', 'geckoterminal_fill_unavailable', { message: errMsg(gtFillR.reason) });
  if (src.stocks === 'geckoterminal') addReason(partialReasons, 'stocks', 'fallback_to_geckoterminal');
  if (src.stocks === 'none') addReason(partialReasons, 'stocks', 'no_source');
  if (src.memes === 'geckoterminal') addReason(partialReasons, 'memes', 'fallback_to_geckoterminal');
  if (src.memes === 'coingecko') addReason(partialReasons, 'memes', 'fallback_to_coingecko');
  if (cgOut.missed?.stocks) addReason(partialReasons, 'stocks', 'coingecko_chunk_missed', { chunks: cgOut.missed.stocks });
  if (src.memes !== 'dexscreener' && cgOut.missed?.memes) addReason(partialReasons, 'memes', 'coingecko_chunk_missed', { chunks: cgOut.missed.memes });
  const topShare = (rows, n = 3) => {
    const sum = rows.reduce((a, t) => a + (t.volume24h || 0), 0);
    if (!(sum > 0)) return null;
    const top = rows.slice(0, n).reduce((a, t) => a + (t.volume24h || 0), 0);
    return +(top / sum * 100).toFixed(2);
  };
  const fieldMix = (rows, key) => rows.reduce((acc, r) => {
    const srcKey = r.fieldSource?.[key] || 'none';
    acc[srcKey] = (acc[srcKey] || 0) + 1;
    return acc;
  }, {});
  const quoteMap = await yahooQuotes(stocks.map(s => s.symbol));
  const premRows = stocks.map(s => {
    const ref = quoteMap.get((s.symbol || '').toUpperCase());
    if (!(ref > 0) || !(s.price > 0)) return null;
    return (s.price / ref - 1) * 100;
  }).filter(v => Number.isFinite(v));
  const premBins = { discountGt5: 0, discount1to5: 0, fairPlusMinus1: 0, premium1to5: 0, premiumGt5: 0 };
  for (const v of premRows) {
    if (v <= -5) premBins.discountGt5++;
    else if (v < -1) premBins.discount1to5++;
    else if (v <= 1) premBins.fairPlusMinus1++;
    else if (v <= 5) premBins.premium1to5++;
    else premBins.premiumGt5++;
  }
  const holderKnownStocks = stocks.filter(s => dbBy.get((s.address || '').toLowerCase())?.h != null).length;
  const holderKnownMemes = memes.filter(s => dbBy.get((s.address || '').toLowerCase())?.h != null).length;

  const sum = k => stocks.reduce((a, t) => a + (t[k] || 0), 0);
  const memeSum = k => memes.reduce((a, t) => a + (t[k] || 0), 0);
  return { ok: true, ts: Date.now(), chainId: CHAIN_ID, stocks, memes, others,
    partial: partial.length ? partial : undefined,
    sources: src,
    cgIndex: cgOut.index || [],
    quality: {
      coverage: {
        stocks: { active: activeCount(stocks), total: stocks.length },
        memes: { active: activeCount(memes), total: memes.length },
        others: { active: activeCount(others), total: others.length },
      },
      sourceMix: {
        stocks: { table: src.stocks, price: fieldMix(stocks, 'price'), volume24h: fieldMix(stocks, 'volume24h'), mcap: fieldMix(stocks, 'mcap'), liq: fieldMix(stocks, 'liq') },
        memes: { table: src.memes, price: fieldMix(memes, 'price'), volume24h: fieldMix(memes, 'volume24h'), mcap: fieldMix(memes, 'mcap'), liq: fieldMix(memes, 'liq') },
        others: { table: src.others },
      },
      partialReasons,
      stale: { isStale: false },
    },
    insights: {
      memeConcentration: {
        top1VolumeSharePct: topShare(memes, 1),
        top3VolumeSharePct: topShare(memes, 3),
        top10VolumeSharePct: topShare(memes, 10),
      },
      stockLiquidityConcentration: {
        top3VolumeSharePct: topShare(stocks, 3),
        top10VolumeSharePct: topShare(stocks, 10),
      },
      premiumDistribution: {
        covered: premRows.length,
        total: stocks.length,
        avgPremiumPct: premRows.length ? +(premRows.reduce((a, b) => a + b, 0) / premRows.length).toFixed(3) : null,
        bins: premBins,
      },
      holderCoverage: {
        stocks: { known: holderKnownStocks, total: stocks.length, ratioPct: stocks.length ? +(holderKnownStocks / stocks.length * 100).toFixed(2) : null },
        memes: { known: holderKnownMemes, total: memes.length, ratioPct: memes.length ? +(holderKnownMemes / memes.length * 100).toFixed(2) : null },
        alerts: [
          ...(holderKnownStocks < Math.max(10, Math.floor(stocks.length * 0.15)) ? ['stock_holders_coverage_low'] : []),
          ...(holderKnownMemes < Math.max(10, Math.floor(memes.length * 0.15)) ? ['meme_holders_coverage_low'] : []),
        ],
      },
      coverageSnapshot: {
        stocks: activeCount(stocks),
        memes: activeCount(memes),
      },
    },
    counts: {
      stocks: stocks.length, searched: cgOut.stocks.length, holders: sum('holders'),
      mcap: sum('mcap'), volume24h: sum('volume24h'), memes: memes.length,
      memeHolders: memeSum('holders'), memeMcap: memeSum('mcap'), memeVolume24h: memeSum('volume24h'),
    } };
}

// ── 持有地址数 ────────────────────────────────────────────────────────────
// CoinGecko 与 GeckoTerminal 都不给这个字段，Etherscan V2 的 61 条链不含 4663，
// Routescan 对这条链返回 chain not supported。能拿到的只有两家链上浏览器：
//   Robinscan（robinscan.io/api）—— 主源。203 只股票代币 + 前 50 名代币，每条自带 holderCount，
//     5~6 次请求拿全，比 Blockscout 稳得多。与 Blockscout 交叉核对过 10 个重叠代币，无一差异超 15%
//     （CASHCAT 107,607 vs 107,479、NVDA 109,965 vs 109,120）。
//   Blockscout —— 兜底。它 2026-09 连续 503/403，只在 Robinscan 没给出结果时才走。
// 仍然单独成一个端点：前端并行拉、回来再补进表格，两家都挂也只是这一列显示「—」。
// 缓存拉得比行情长 —— 持有人数变化慢。
async function bsTokenPages(initial, carry, maxPages, deadline) {
  const seen = new Map();
  let params = new URLSearchParams(initial), truncated = false;
  for (let i = 0; i < maxPages; i++) {
    const left = deadline - Date.now();
    if (left < 1500) { truncated = true; break; }
    let page;
    // 第一页超时说明上游整个不通，重试只会让等待翻倍；后面的页已知它活着，值得重试。
    try { page = await bs(`/tokens?${params}`, Math.min(8000, Math.max(2000, Math.floor(left / 2))), { retryTimeout: seen.size > 0 }); }
    catch (e) { if (!seen.size) throw e; truncated = true; break; }
    let added = 0;
    for (const t of page.items || []) {
      const a = (t.address_hash || '').toLowerCase();
      if (a && !seen.has(a)) { seen.set(a, num(t.holders_count)); added++; }
    }
    const np = page.next_page_params;
    if (!np || !added) break;
    params = new URLSearchParams(carry);
    for (const [k, v] of Object.entries(np)) if (v != null) params.set(k, String(v));
  }
  return { map: seen, truncated };
}

// Robinscan 的分页上限是 50，超了直接 400。
// 榜单只有「全部股票 + 代币前 50」，Meme 基本不在里面（实测 17 个只覆盖到 1 个），
// 所以还要按地址逐个补 —— /api/tokens/{address} 单查也带 holderCount，实测连查不限流。
async function robinscanHolders() {
  const out = {};
  const grab = async (path, pages) => {
    for (let p = 1; p <= pages; p++) {
      const r = await fetch(`https://robinscan.io/api/${path}?page=${p}&pageSize=50`, {
        headers: { 'User-Agent': UA, accept: 'application/json' }, signal: AbortSignal.timeout(9000),
      });
      if (!r.ok) throw new Error(`Robinscan ${path} HTTP ${r.status}`);
      const j = await r.json();
      for (const t of j.items || []) {
        const a = (t.address || '').toLowerCase();
        if (a && t.holderCount != null) out[a] = t.holderCount;
      }
      if ((j.items || []).length < 50) break;
    }
  };
  await Promise.all([grab('stocks', 5), grab('tokens', 2)]);
  if (!Object.keys(out).length) throw new Error('Robinscan 未返回持有人数');

  // 榜单没覆盖到的按地址逐个补。⚠ 优先级要对着**页面真正显示的那批**来：
  // 数据库里有 544 个 Meme，若只按「是 Meme」排序，60 个名额会被没人看的币占满
  // （实测这么干只补上 2/17）。所以先补生态 Meme 白名单里的那 17 个，再补生态币与配对币。
  const shown = t => RH_MEME_SYMBOLS.has((t.s || '').toUpperCase()) || RH_MEME_ADDRESSES.has(t.a);
  const pri = t => (shown(t) ? 0 : t.k === 'eco' || t.k === 'paired' ? 1 : 2);
  // ⚠ 别贪快：间隔 60ms 时 Robinscan 会静默丢请求（成功数反而从 307 掉到 287），200ms 才稳。
  // 所以只补页面真正显示的那二十几个，不做大范围补齐。
  const want = (RH_DB.tokens || [])
    .filter(t => !t.dupe && t.a && !out[t.a] && pri(t) < 2)
    .sort((a, b) => pri(a) - pri(b))
    .slice(0, 25);
  let filled = 0, failed = 0;
  for (const t of want) {
    try {
      const r = await fetch(`https://robinscan.io/api/tokens/${t.a}`, {
        headers: { 'User-Agent': UA, accept: 'application/json' }, signal: AbortSignal.timeout(6000),
      });
      if (!r.ok) continue;
      const j = await r.json();
      if (j?.holderCount != null) { out[t.a] = j.holderCount; filled++; }
    } catch { failed++; }
    await new Promise(res => setTimeout(res, 200));
  }
  console.log(`[rhchain] holders 逐个补齐 ${filled}/${want.length}，失败 ${failed}`);
  return out;
}

async function holders() {
  // 先试 Robinscan，它挂了才回落 Blockscout。
  try {
    const out = await robinscanHolders();
    // 数据库里存的那份当垫底：某个币这次没查到时，先显示上一次的值，别让格子空着。
    // 它每次重建数据库时刷新（scripts/build-rh-tokens.mjs），比空白有用。
    let seeded = 0;
    for (const t of RH_DB.tokens || []) if (t.h != null && out[t.a] == null) { out[t.a] = t.h; seeded++; }
    return { ok: true, ts: Date.now(), chainId: CHAIN_ID, source: 'robinscan', count: Object.keys(out).length, seeded, holders: out,
      quality: {
        coverage: { known: Object.keys(out).length, seeded },
        sourceMix: { holders: 'robinscan', seeded: seeded ? 'rh_db' : 'none' },
        partialReasons: [],
        stale: { isStale: false },
      },
    };
  } catch (e) { console.warn(`[rhchain] Robinscan holders failed: ${e.message}`); }
  const deadline = Date.now() + 20000;
  const [stockR, listR] = await Promise.allSettled([
    bsTokenPages({ q: 'Robinhood Token' }, {}, 6, deadline),
    bsTokenPages({ type: 'ERC-20' }, { type: 'ERC-20' }, 3, deadline),
  ]);
  const out = {};
  let truncated = false;
  for (const r of [stockR, listR]) {
    if (r.status !== 'fulfilled') { truncated = true; continue; }
    if (r.value.truncated) truncated = true;
    for (const [addr, n] of r.value.map) if (n != null) out[addr] = n;
  }
  if (!Object.keys(out).length) throw new Error(stockR.reason?.message || listR.reason?.message || 'Blockscout 无返回');
  return { ok: true, ts: Date.now(), chainId: CHAIN_ID, source: 'blockscout', partial: truncated || undefined, count: Object.keys(out).length, holders: out,
    quality: {
      coverage: { known: Object.keys(out).length, seeded: 0 },
      sourceMix: { holders: 'blockscout' },
      partialReasons: truncated ? [{ scope: 'blockscout', reason: 'pagination_truncated' }] : [],
      stale: { isStale: false },
    },
  };
}

// ── Pons 毕业路径 ─────────────────────────────────────────────────────────
// Pons 是 Robinhood 链上的发币台：新币先在联合曲线上交易，储备满 4.2 ETH 就自动关掉曲线、
// 把储备和剩余供应迁进 Uniswap V4 —— 那一刻叫「毕业」。
// 基准数字来自 Bitquery 对 2026-08-03 ~ 09-03 的统计，是引用不是本站计算，前端要标注来源。
const PONS_REF = {
  thresholdEth: 4.2,
  created: 207893, graduated: 3228,          // 该窗口内发币数 / 毕业数 → 1.55%
  halfWithinMin: 4, mostWithinHour: 6 / 6,   // 一半 4 分钟内毕业，六分之五在 1 小时内
  medianDrawdownPct: -85, aboveOpenShare: 0.1,
  curveVolumeUsd: 736e6, postVolumeUsd: 2.14e9,
  source: 'Bitquery', window: '2026-08-03 – 2026-09-03',
};

// GeckoTerminal 免费额度约 30 次/分钟。撞到 429 就立刻重试是浪费 —— 限的是每分钟配额，
// 不是瞬时并发。所以 429 不重试，改为整个实例冷却一分钟，期间直接跳过 GT。
let gtCooldownUntil = 0;
const gtReady = () => Date.now() > gtCooldownUntil;
async function gt(path, ms = 8000, opts = {}) {
  const { attempt = 0 } = opts;
  if (!gtReady()) throw new Error('GeckoTerminal 冷却中（上次 429）');
  try {
    const r = await fetch(`${GT}${path}`, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(ms) });
    if (r.status === 429) { gtCooldownUntil = Date.now() + 60000; throw new Error('GeckoTerminal 429 限流'); }
    if (!r.ok) { const e = new Error(`GeckoTerminal ${path.split('?')[0]} HTTP ${r.status}`); e.retry = r.status >= 500; throw e; }
    return r.json();
  } catch (e) {
    if (attempt < 1 && e.retry) { await new Promise(r => setTimeout(r, 700)); return gt(path, ms, { attempt: attempt + 1 }); }
    throw e;
  }
}

const gtNum = v => (v == null || v === '' ? null : Number(v));
function gtPool(p) {
  const a = p.attributes || {}, r = p.relationships || {};
  const tx = a.transactions?.h24 || {};
  return {
    address: a.address, name: a.name, dex: r.dex?.data?.id || '',
    base: (r.base_token?.data?.id || '').replace('robinhood_', ''),
    created: a.pool_created_at,
    price: gtNum(a.base_token_price_usd), quoteUsd: gtNum(a.quote_token_price_usd),
    // V4 池的 reserve_in_usd 偶尔是负数（GT 侧口径问题），当缺失处理，别把负流动性画出去。
    fdv: gtNum(a.fdv_usd), liq: gtNum(a.reserve_in_usd) > 0 ? gtNum(a.reserve_in_usd) : null,
    vol24h: gtNum(a.volume_usd?.h24), vol1h: gtNum(a.volume_usd?.h1),
    chg1h: gtNum(a.price_change_percentage?.h1), chg24h: gtNum(a.price_change_percentage?.h24),
    buys24h: tx.buys ?? null, sells24h: tx.sells ?? null, buyers24h: tx.buyers ?? null,
  };
}

async function pons() {
  // new_pools 是「最新建的池」的水管，每页 20 条。Robinhood 链上每分钟就有几十个新币，
  // 所以三页只覆盖几分钟 —— 只能拿来算速率，绝不能当成 24h 计数。
  const [pages, curveJ] = await Promise.all([
    Promise.all([1, 2, 3].map(n => gt(`/networks/robinhood/new_pools?page=${n}`).catch(() => null))),
    gt('/networks/robinhood/dexes/pons-v2/pools?page=1&sort=h24_volume_usd_desc').catch(() => null),
  ]);
  const pools = pages.filter(Boolean).flatMap(j => (j.data || []).map(gtPool));
  if (!pools.length) throw new Error('GeckoTerminal 无返回');

  // 发币速率：窗口取样本里最早到最晚的实际间隔，不做任何外推。
  const launches = pools.filter(x => x.dex.startsWith('pons') && x.created);
  const t = launches.map(x => Date.parse(x.created)).sort((a, b) => a - b);
  const windowSec = t.length > 1 ? Math.round((t[t.length - 1] - t[0]) / 1000) : null;
  const perMin = windowSec > 0 ? +(launches.length / (windowSec / 60)).toFixed(1) : null;

  // 毕业候选 = 新出现的 Uniswap V4 池。回查该代币有没有 Pons 池来确认确实是毕业迁过来的
  // （别人手动建的 V4 池也会出现在这里），顺带算出在曲线上待了多久。
  // 同一个币会有多个费率档的 V4 池，按代币去重，留成交额最大的那个。
  const byBase = new Map();
  for (const x of pools.filter(y => y.dex === 'uniswap-v4-robinhood' && y.base)) {
    const cur = byBase.get(x.base);
    if (!cur || (x.vol24h || 0) > (cur.vol24h || 0)) byBase.set(x.base, x);
  }
  const cands = [...byBase.values()].slice(0, 8);
  const graduated = await Promise.all(cands.map(async c => {
    let ponsAt = null;
    try {
      const j = await gt(`/networks/robinhood/tokens/${c.base}/pools`);
      const ps = (j.data || []).map(gtPool).filter(x => x.dex.startsWith('pons') && x.created);
      if (ps.length) ponsAt = Math.min(...ps.map(x => Date.parse(x.created)));
    } catch {}
    return { ...c, confirmed: ponsAt != null, curveMin: ponsAt ? Math.max(0, Math.round((Date.parse(c.created) - ponsAt) / 60000)) : null };
  }));

  const curve = (curveJ?.data || []).map(gtPool).slice(0, 10);
  const ethUsd = pools.find(x => x.quoteUsd > 100)?.quoteUsd || null;
  return {
    ok: true, ts: Date.now(), chainId: CHAIN_ID, source: 'geckoterminal',
    launches: { sampled: launches.length, windowSec, perMin, since: t.length ? new Date(t[0]).toISOString() : null },
    curve, graduated,
    ref: { ...PONS_REF, thresholdUsd: ethUsd ? PONS_REF.thresholdEth * ethUsd : null, ethUsd },
    quality: {
      coverage: { launchesSampled: launches.length, graduatedCandidates: graduated.length, curveRows: curve.length },
      sourceMix: { launches: 'geckoterminal', graduated: 'geckoterminal' },
      partialReasons: [],
      stale: { isStale: false },
    },
  };
}

async function liveRunRate(head) {
  const WINDOW = 12000; // ~20 min at ~100ms blocks
  const lo = Math.max(1, head - WINDOW);
  const [hb, lb] = await Promise.all([rpc('eth_getBlockByNumber', ['0x' + head.toString(16), false]), rpc('eth_getBlockByNumber', ['0x' + lo.toString(16), false])]);
  const dt = parseInt(hb.timestamp, 16) - parseInt(lb.timestamp, 16);
  if (!(dt > 0)) return null;
  const SAMPLES = 6, step = Math.floor((head - lo) / SAMPLES) || 1;
  const got = await Promise.allSettled(Array.from({ length: SAMPLES }, (_, i) => rpc('eth_getBlockByNumber', ['0x' + (lo + i * step).toString(16), false])));
  const counts = got.filter(x => x.status === 'fulfilled' && Array.isArray(x.value?.transactions)).map(x => x.value.transactions.length);
  if (!counts.length) return null;
  const txPerBlock = counts.reduce((a, b) => a + b, 0) / counts.length;
  const blocksPerSec = (head - lo) / dt;
  return { windowSec: dt, blocksPerSec, txPerBlock, txPerDay: blocksPerSec * 86400 * txPerBlock };
}

// Robinscan（robinscan.io/api）—— 2026-09 起 Blockscout 对服务器端请求返回 Cloudflare 挑战页，统计与日序列改从这里拿。
// /api/stats：totalAddresses / totalTransactions / txCount24h(滚动 24h) / avgBlockTimeMs；/api/stats/daily：按日 txCount（索引从 2026-09-06 起，之前的日子是 0）。
// ── 链的钱：DefiLlama 收了 Robinhood Chain 的费用/收入口径（chain 名就叫 "Robinhood Chain"）──
//   /overview/fees/<chain>                    → 全链手续费（这条链上所有协议收的），protocols[] 带 category
//   /overview/fees/<chain>?dataType=dailyRevenue → 收入口径（手续费里真正归协议/链自己的那部分）
//   /overview/dexs/<chain>                    → DEX 成交额，拿来量化活跃度
// 名为 "Robinhood Chain" 且 category='Chain' 的那个 protocol = 链自己（排序器）的收入。
// 单个响应约 400KB，DefiLlama 一天才更新一次 → 实例内存缓存 15 分钟，别每次边缘回源都去拉三份。
const LLAMA = 'https://api.llama.fi';
const LLAMA_CHAIN = encodeURIComponent('Robinhood Chain');
let _econ = { ts: 0, data: null };
async function llamaEcon() {
  if (_econ.data && Date.now() - _econ.ts < 900000) return _econ.data;
  const q = path => fetch(`${LLAMA}${path}`, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(15000) })
    .then(r => (r.ok ? r.json() : null)).catch(() => null);
  const NC = 'excludeTotalDataChart=true&excludeTotalDataChartBreakdown=true';
  const [fees, rev, dex] = await Promise.all([
    q(`/overview/fees/${LLAMA_CHAIN}?${NC}`),
    q(`/overview/fees/${LLAMA_CHAIN}?excludeTotalDataChartBreakdown=true&dataType=dailyRevenue`),
    q(`/overview/dexs/${LLAMA_CHAIN}?${NC}`),
  ]);
  if (!fees && !rev) return null;
  const three = o => ({ d1: num(o?.total24h), d7: num(o?.total7d), d30: num(o?.total30d) });
  const revBy = new Map(((rev && rev.protocols) || []).map(p => [p.name, p]));
  const feeList = (fees && fees.protocols) || [];
  const self = feeList.find(p => p.category === 'Chain' && /robinhood/i.test(p.name || ''));
  const lps = feeList.filter(p => p.category === 'Launchpad');
  const sum = (arr, pick) => arr.reduce((a, p) => a + (num(pick(p)) || 0), 0);
  const lpRev = lps.map(p => revBy.get(p.name)).filter(Boolean);
  const data = {
    source: 'defillama', at: Date.now(),
    fees: three(fees),                                         // 全链手续费
    revenue: three(rev),                                       // 全链收入
    chain: three(revBy.get(self?.name) || self),               // 链自己（排序器）的收入
    chainFees: three(self),
    dex: three(dex),
    change: { d1: num(fees?.change_1d), d7: num(fees?.change_7dover7d), d30: num(fees?.change_30dover30d) },
    launchpads: {
      n: lps.length,
      live: lps.filter(p => (num(p.total24h) || 0) > 0).length,
      fees: { d1: sum(lps, p => p.total24h), d7: sum(lps, p => p.total7d), d30: sum(lps, p => p.total30d) },
      revenue: { d1: sum(lpRev, p => p.total24h), d7: sum(lpRev, p => p.total7d), d30: sum(lpRev, p => p.total30d) },
      top: lps.sort((a, b) => (num(b.total30d) || 0) - (num(a.total30d) || 0)).slice(0, 6).map(p => {
        const r = revBy.get(p.name) || {};
        return { name: p.name, fee1: num(p.total24h), fee30: num(p.total30d), rev1: num(r.total24h), rev30: num(r.total30d) };
      }),
    },
    // 全链日收入曲线，最近 30 天，给活跃度那排当走势图
    chart: (((rev && rev.totalDataChart) || []).slice(-30)).map(x => [x[0], num(x[1]) || 0]),
  };
  _econ = { ts: Date.now(), data };
  return data;
}

async function robinscanStats() {
  const h = { headers: { 'User-Agent': UA, accept: 'application/json' }, signal: AbortSignal.timeout(8000) };
  const [stats, daily] = await Promise.all([
    fetch('https://robinscan.io/api/stats', h).then(r => (r.ok ? r.json() : null)).catch(() => null),
    fetch('https://robinscan.io/api/stats/daily', h).then(r => (r.ok ? r.json() : null)).catch(() => null),
  ]);
  return { stats: stats && typeof stats === 'object' ? stats : null, daily: Array.isArray(daily) ? daily : null };
}
async function activity() {
  // Blockscout and the RPC fail independently — Blockscout was down for hours on 2026-09-05 while the
  // RPC answered in ~1s. Live throughput and head block come from the RPC, so keep serving those and
  // leave the Blockscout-only fields empty rather than blanking the whole card.
  const [stats, chart, head, rs] = await Promise.all([
    bs('/stats').catch(() => null),
    bs('/stats/charts/transactions').catch(() => null),
    rpc('eth_blockNumber').catch(() => null),
    robinscanStats().catch(() => ({ stats: null, daily: null })),
  ]);
  const econ = await llamaEcon().catch(() => null);
  if (!stats && !rs.stats && head == null) throw new Error('Blockscout、Robinscan 与链上 RPC 同时无响应');
  const st = stats || {};
  const today = new Date().toISOString().slice(0, 10);
  const bsSeries = (chart?.chart_data || []).map(d => ({ date: d.date, count: num(d.transactions_count) || 0 }));
  const rsSeries = (rs.daily || []).map(d => ({ date: String(d.day || '').slice(0, 10), count: num(d.txCount) || 0 })).filter(d => d.date && d.count > 0);
  const seriesSrc = bsSeries.length ? 'blockscout' : rsSeries.length ? 'robinscan' : 'none';
  const series = (bsSeries.length ? bsSeries : rsSeries).sort((a, b) => a.date.localeCompare(b.date)).filter(d => d.date < today).slice(-30);
  const lastFull = series[series.length - 1] || null;
  const headN = head ? parseInt(head, 16) : num(st.total_blocks);
  let live = null; try { if (headN) live = await liveRunRate(headN); } catch {}
  const avg = a => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
  const a7 = avg(series.slice(-7).map(d => d.count)), a30 = avg(series.map(d => d.count));
  const rst = rs.stats || {};
  const statsSrc = stats ? 'blockscout' : rs.stats ? 'robinscan' : 'none';
  const partial = [statsSrc === 'none' && 'stats', seriesSrc === 'none' && 'series', !econ && 'econ'].filter(Boolean);
  const partialReasons = [];
  if (!stats) addReason(partialReasons, 'stats', rs.stats ? 'blockscout_unavailable_using_robinscan' : 'blockscout_unavailable');
  if (!chart) addReason(partialReasons, 'series', rsSeries.length ? 'blockscout_unavailable_using_robinscan' : 'blockscout_unavailable');
  if (!econ) addReason(partialReasons, 'econ', 'defillama_unavailable');
  return { ok: true, ts: Date.now(), chainId: CHAIN_ID,
    partial: partial.length ? partial : undefined,
    // 没有 /stats 时出块间隔从 RPC 采样反推，别让「网络」那格整格空掉。
    chain: { head: headN, avgBlockTimeMs: num(st.average_block_time) ?? num(rst.avgBlockTimeMs) ?? (live?.blocksPerSec ? 1000 / live.blocksPerSec : null),
      gas: st.gas_prices || null, totalAddresses: num(st.total_addresses) ?? num(rst.totalAddresses), totalTx: num(st.total_transactions) ?? num(rst.totalTransactions),
      tx24h: num(rst.txCount24h),   // Robinscan 的滚动 24h 交易数（与「上一完整日」口径不同，前端单独标）
      txTodayCounter: num(st.transactions_today), txTodayStale: !!(lastFull && num(st.transactions_today) === lastFull.count), lastFullDay: lastFull },
    series, avg7: a7, avg30: a30, live, econ,
    quality: {
      coverage: { seriesDays: series.length, hasStats: !!stats, hasLive: !!live },
      sourceMix: {
        head: head != null ? 'rpc' : 'blockscout',
        live: 'rpc',
        series: seriesSrc,
        stats: statsSrc,
        econ: econ ? 'defillama' : 'none',
      },
      partialReasons,
      stale: { isStale: false },
    },
  };
}

// ═══ 榜单 + 综合评分：这条链上「可交易的币」到底该看哪些 ═══════════════════
// 一家数据源看不全，这里并了四家（各自补对方拿不到的东西）：
//   GeckoTerminal /pools          分页按 24h 成交排 → 每个池 6 个时间档的成交额、买卖笔数、
//                                 **独立买家/卖家地址数**、以及 m5…h24 的涨跌。独立地址数是关键：
//                                 笔数能刷，独立地址刷起来贵得多，两者的比值直接暴露机器人盘。
//   GeckoTerminal /trending_pools GT 自己的热门排名，直接当「热门」榜，不自己造轮子
//   GeckoTerminal /new_pools      新池 → 早期发现
//   Robinscan /api/tokens         持币地址数、转账数、verified/flagged 标记（这几项只有链浏览器有）
//   本地 RH_DB                    币种分类（meme / eco / paired / stock）
// 不做历史对比（用户明确不要），所有口径都是当前快照。
const RS = 'https://robinscan.io/api';
const GT_BUCKETS = ['m5', 'm15', 'm30', 'h1', 'h6', 'h24'];
// 基础设施币不算「可交易的原生资产」：报价币、稳定币、包装币
const BOARD_SKIP = new Set(['WETH', 'USDG', 'USDC', 'USDT', 'ETH', 'WBTC', 'DAI', 'USDE', 'FRAX']);

function gtPoolFull(p) {
  const a = p.attributes || {}, r = p.relationships || {};
  const n = v => (v == null || v === '' ? null : Number(v));
  const vol = {}, tx = {}, chg = {};
  for (const b of GT_BUCKETS) {
    vol[b] = n(a.volume_usd?.[b]) || 0;
    const t = a.transactions?.[b] || {};
    tx[b] = { buys: +t.buys || 0, sells: +t.sells || 0, buyers: +t.buyers || 0, sellers: +t.sellers || 0 };
    chg[b] = n(a.price_change_percentage?.[b]);
  }
  return {
    pool: a.address, name: a.name, dex: (r.dex?.data?.id || ''),
    base: (r.base_token?.data?.id || '').replace('robinhood_', '').toLowerCase(),
    quote: (r.quote_token?.data?.id || '').replace('robinhood_', '').toLowerCase(),
    createdAt: a.pool_created_at ? Date.parse(a.pool_created_at) : null,
    price: n(a.base_token_price_usd), mcap: n(a.market_cap_usd) || n(a.fdv_usd),
    liq: n(a.reserve_in_usd) > 0 ? n(a.reserve_in_usd) : 0,
    vol, tx, chg,
  };
}
// 把同一个币的多个池合并成一行：成交/笔数/地址数相加，价格与涨跌取最深的池
function foldPools(pools) {
  const m = new Map();
  for (const p of pools) {
    if (!p.base) continue;
    let t = m.get(p.base);
    if (!t) {
      t = { address: p.base, liq: 0, deepest: 0, pools: 0, price: null, mcap: null, createdAt: null, dex: null, name: '',
        vol: Object.fromEntries(GT_BUCKETS.map(b => [b, 0])), tx: Object.fromEntries(GT_BUCKETS.map(b => [b, { buys: 0, sells: 0, buyers: 0, sellers: 0 }])), chg: {} };
      m.set(p.base, t);
    }
    t.pools++; t.liq += p.liq;
    for (const b of GT_BUCKETS) {
      t.vol[b] += p.vol[b];
      for (const k of ['buys', 'sells', 'buyers', 'sellers']) t.tx[b][k] += p.tx[b][k];
    }
    if (p.createdAt && (t.createdAt == null || p.createdAt < t.createdAt)) t.createdAt = p.createdAt;
    if (p.liq >= t.deepest) { t.deepest = p.liq; t.price = p.price ?? t.price; t.chg = p.chg; t.dex = p.dex || t.dex; t.name = p.name || t.name; }
    if (t.mcap == null && p.mcap) t.mcap = p.mcap;
  }
  return m;
}
async function robinscanTokens(pages = 6) {
  const out = new Map();
  const got = await Promise.all(Array.from({ length: pages }, (_, i) =>
    fetch(`${RS}/tokens?page=${i + 1}&pageSize=50`, { headers: { 'User-Agent': UA, accept: 'application/json' }, signal: AbortSignal.timeout(9000) })
      .then(r => (r.ok ? r.json() : null)).catch(() => null)));
  for (const j of got) for (const t of (j?.items || [])) {
    const a = (t.address || '').toLowerCase(); if (!a) continue;
    out.set(a, { symbol: (t.symbol || '').toUpperCase(), name: t.name || '', holders: t.holderCount ?? null, transfers: t.transferCount ?? null,
      mcap: t.marketCapUsd ?? null, vol24h: t.volume24hUsd ?? null, price: t.priceUsd ?? null, chg24h: t.priceChange24h ?? null,
      isStock: !!t.isStock, verified: !!t.verified, flagged: !!t.flagged, icon: t.iconUrl || null });
  }
  return out;
}
// 百分位：同一批币里排第几，0..1。绝对值没法跨指标相加，先转成排名。
function pctRank(vals) {
  const sorted = vals.filter(v => v != null && isFinite(v)).sort((a, b) => a - b);
  return v => {
    if (v == null || !isFinite(v) || !sorted.length) return 0;
    let lo = 0, hi = sorted.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (sorted[mid] < v) lo = mid + 1; else hi = mid; }
    return sorted.length > 1 ? lo / (sorted.length - 1) : 1;
  };
}
const clamp01 = v => (v < 0 ? 0 : v > 1 ? 1 : v);

// GT 一旦 429 会冷却 60 秒，期间整批明细（独立买家卖家、六个时间档）全没。
// 这些数据分钟级别变化不大，留一份 20 分钟的实例内存副本，冷却期直接沿用，页面不至于降级成只有成交额。
let _gtBoards = { ts: 0, pools: [], trend: [], fresh: [] };
async function boards() {
  const POOL_PAGES = 6;
  // 基础盘用 DexScreener 扫本链原生币全量（RH_DB 里的 meme/eco/paired，约 300+），
  // GeckoTerminal 只负责给成交活跃的那批补细节（六个时间档 + 独立买家卖家）。
  // 只用 GT 的话范围只有 ~87 个（它按池子分页，翻不完），会把大半个链漏掉。
  const nativeAddrs = (RH_DB.tokens || [])
    .filter(t => !t.dupe && !t.m && t.a && ['meme', 'eco', 'paired'].includes(t.k))
    .slice(0, 360).map(t => t.a);
  // ⚠ GeckoTerminal 免费档一次并发打 8 个会 429（实测「热门」整榜被打空，还会连累 60 秒冷却）。
  // 所以：先要最值钱的 trending / new_pools，再把分页的池子列表串行错开 150ms。
  // Robinscan 与 DexScreener 是另外两家，不受 GT 限流影响，照常并行。
  const side = Promise.all([robinscanTokens(10).catch(() => new Map()), dsTokens(nativeAddrs).catch(() => new Map())]);
  const trendR = await gt('/networks/robinhood/trending_pools?page=1', 9000).catch(() => null);
  const newR = await gt('/networks/robinhood/new_pools?page=1', 9000).catch(() => null);
  const poolPages = [];
  for (let i = 0; i < POOL_PAGES; i++) {
    poolPages.push(await gt(`/networks/robinhood/pools?page=${i + 1}&sort=h24_volume_usd_desc`, 9000).catch(() => null));
    if (i < POOL_PAGES - 1) await new Promise(r => setTimeout(r, 150));
  }
  const [rs, ds] = await side;
  let rawPools = poolPages.filter(Boolean).flatMap(x => (x.data || []).map(gtPoolFull));
  let trendPools = ((trendR?.data) || []).map(gtPoolFull).filter(p => p.base);
  let newPools = ((newR?.data) || []).map(gtPoolFull).filter(p => p.base);
  // GT 这轮没给（多半是 429 冷却），拿 20 分钟内的上一份顶上
  const gtFresh = Date.now() - _gtBoards.ts < 1200000;
  let gtReused = false;
  if (!rawPools.length && gtFresh && _gtBoards.pools.length) { rawPools = _gtBoards.pools; gtReused = true; }
  if (!trendPools.length && gtFresh && _gtBoards.trend.length) { trendPools = _gtBoards.trend; gtReused = true; }
  if (!newPools.length && gtFresh && _gtBoards.fresh.length) { newPools = _gtBoards.fresh; gtReused = true; }
  if (rawPools.length || trendPools.length) _gtBoards = { ts: gtReused ? _gtBoards.ts : Date.now(), pools: rawPools, trend: trendPools, fresh: newPools };
  const trendOrder = trendPools.map(p => p.base).filter(Boolean);
  
  const folded = foldPools([...rawPools, ...newPools, ...trendPools]);

  if (!rawPools.length && !trendPools.length && !ds.size) throw new Error('GeckoTerminal 与 DexScreener 同时无返回');
  const dbBy = new Map((RH_DB.tokens || []).map(t => [t.a, t]));
  const isStockName = n => /•\s*Robinhood Token\s*$/i.test(n || '');
  const rows = [];
  for (const addr of new Set([...ds.keys(), ...folded.keys()])) {
    const g = folded.get(addr), d = ds.get(addr) || {}, meta = dbBy.get(addr), r = rs.get(addr) || {};
    const symbol = (r.symbol || meta?.s || d.symbol || (g?.name || '').split('/')[0].trim() || '?').toUpperCase();
    const name = r.name || meta?.n || d.name || '';
    // 代币化美股有自己的一块，这里只放链上原生资产。三处来源都查一遍，漏一个就会混进 CRCL 这种。
    if (BOARD_SKIP.has(symbol) || r.isStock || meta?.k === 'stock' || isStockName(name) || isStockName(d.name)) continue;
    const vol24h = (g?.vol.h24 || 0) || d.volume24h || r.vol24h || 0;
    const liq = (g?.liq || 0) || d.liq || 0;
    const mcap = g?.mcap ?? d.mcap ?? r.mcap ?? null;
    // 门槛：池深 < $5k 或 24h 成交 < $1k 的不进榜。链上几千个粉尘合约，
    // 不挡住的话「真实度 85%」这种靠 14 笔交易刷出来的分数会排到综合榜前五。
    if (liq < 5000 || vol24h < 1000) continue;
    const tx24 = g?.tx.h24, tx1 = g?.tx.h1;
    const uniq24 = tx24 ? tx24.buyers + tx24.sellers : null;
    const cnt24 = tx24 ? tx24.buys + tx24.sells : (d.txns24h || null);
    const chg = g?.chg || { h1: d.chg1h ?? null, h6: d.chg6h ?? null, h24: d.chg24h ?? null };
    rows.push({
      address: addr, symbol, name, kind: meta?.k || 'meme',
      price: g?.price ?? d.price ?? r.price ?? null, mcap, liq, pools: g?.pools || d.pools || null,
      vol24h, vol1h: (g?.vol.h1 ?? d.vol1h) || 0, vol6h: (g?.vol.h6 ?? d.vol6h) || 0,
      chg: { m5: chg.m5 ?? null, m30: chg.m30 ?? null, h1: chg.h1 ?? null, h6: chg.h6 ?? null, h24: chg.h24 ?? null },
      holders: r.holders ?? null, transfers: r.transfers ?? null,
      buyers24h: tx24 ? tx24.buyers : null, sellers24h: tx24 ? tx24.sellers : null,
      buys24h: tx24 ? tx24.buys : (d.buys24h ?? null), sells24h: tx24 ? tx24.sells : (d.sells24h ?? null),
      txns24h: cnt24,
      ageH: g?.createdAt ? Math.round((Date.now() - g.createdAt) / 3600000) : (d.pairAt ? Math.round((Date.now() - d.pairAt) / 3600000) : null),
      dex: g?.dex || d.dex || null, verified: !!r.verified, flagged: !!r.flagged,
      gt: !!g,                                                     // 有没有 GT 的细粒度数据
      turn: mcap > 0 ? vol24h / mcap : null,
      // 独立买家占独立参与者的比例。没有 GT 数据时退回买卖笔数比（弱一档，会标出来）
      demand: uniq24 > 0 ? tx24.buyers / uniq24
        : (d.buys24h + d.sells24h > 0 ? d.buys24h / (d.buys24h + d.sells24h) : null),
      real: uniq24 != null && cnt24 > 0 ? uniq24 / cnt24 : null,   // 独立地址 ÷ 成交笔数，极低 = 机器人对敲
      surge: vol24h > 0 ? (((g?.vol.h1 ?? d.vol1h) || 0) * 24) / vol24h : null,
    });
  }
  // 同名不同合约（富贵 / CHINAPAD 各有两三个）：留池子最深的那个，其余标记出来，别在榜里挤两行
  const bySym = new Map();
  for (const r of rows.sort((a, b) => (b.liq || 0) - (a.liq || 0))) {
    const prev = bySym.get(r.symbol);
    if (!prev) bySym.set(r.symbol, r); else { prev.dupes = (prev.dupes || 0) + 1; r.shadow = true; }
  }
  const main = rows.filter(r => !r.shadow);

  // ── 综合评分：各项转百分位再加权。缺的项用中位数补，免得没有 GT 明细的币被白白扣分 ──
  const pDepth = pctRank(main.map(r => r.liq));
  const pVol = pctRank(main.map(r => r.vol24h));
  const pTurn = pctRank(main.map(r => (r.turn == null ? null : Math.min(r.turn, 3))));
  const pHold = pctRank(main.map(r => r.holders));
  const med = arr => { const v = arr.filter(x => x != null && isFinite(x)).sort((a, b) => a - b); return v.length ? v[Math.floor(v.length / 2)] : 0; };
  const medDemand = med(main.map(r => r.demand)), medReal = med(main.map(r => r.real)), medHold = med(main.map(r => r.holders));
  for (const r of main) {
    const c = r.chg || {};
    const mom = clamp01((c.h24 > 0 ? 0.4 : 0) + (c.h6 > 0 ? 0.25 : 0) + (c.h1 > 0 ? 0.2 : 0) + (c.m30 > 0 ? 0.15 : 0));
    const demandRaw = r.demand == null ? medDemand : r.demand;
    const realRaw = r.real == null ? medReal : r.real;
    const parts = {
      depth: +(pDepth(r.liq) * 18).toFixed(1),
      volume: +(pVol(r.vol24h) * 15).toFixed(1),
      turnover: +(pTurn(r.turn == null ? null : Math.min(r.turn, 3)) * 10).toFixed(1),
      demand: +(clamp01((demandRaw - 0.35) / 0.3) * 15).toFixed(1),
      momentum: +(mom * 14).toFixed(1),
      surge: +(clamp01(((r.surge == null ? 1 : r.surge) - 0.5) / 2.5) * 12).toFixed(1),
      holders: +(pHold(r.holders == null ? medHold : r.holders) * 10).toFixed(1),
      real: +(clamp01((realRaw - 0.05) / 0.45) * 6).toFixed(1),
    };
    r.parts = parts;
    r.score = +Object.values(parts).reduce((a, b) => a + b, 0).toFixed(1);
  }
  const byAddr = new Map(main.map(r => [r.address, r]));
  const top = (arr, n = 30) => arr.slice(0, n).map(r => r.address);
  const boardsOut = {
    // 综合榜比别的榜多一道门槛：池深 $2.5 万 + 24h 成交 $2 万。低于这个的靠几百笔交易
    // 就能把动能和真实度刷满，会盖过池子深几百倍的大币
    score: top([...main].filter(r => r.liq >= 25000 && r.vol24h >= 20000).sort((a, b) => b.score - a.score)),
    // GT 的热门榜拿不到时退回自己算：起量 × 动能 × 成交，标在 sources.hot 里
    hot: trendOrder.length
      ? top([...new Set(trendOrder)].map(a => byAddr.get(a)).filter(Boolean))
      : top([...main].filter(r => r.vol24h >= 10000)
          .sort((a, b) => ((b.surge || 0) * 2 + (b.parts?.momentum || 0) / 7 + (b.parts?.volume || 0) / 10)
                        - ((a.surge || 0) * 2 + (a.parts?.momentum || 0) / 7 + (a.parts?.volume || 0) / 10))),
    vol: top([...main].sort((a, b) => b.vol24h - a.vol24h)),
    mcap: top([...main].filter(r => r.mcap > 0).sort((a, b) => b.mcap - a.mcap)),
    holders: top([...main].filter(r => r.holders != null).sort((a, b) => b.holders - a.holders)),
    // 换手要有市值底：几万块市值的币一笔就能刷出几百倍换手，没有参考意义
    turnover: top([...main].filter(r => r.turn != null && (r.mcap || 0) >= 2e5).sort((a, b) => b.turn - a.turn)),
    fresh: top([...main].filter(r => r.ageH != null && r.ageH <= 72).sort((a, b) => b.vol24h - a.vol24h), 20),
  };
  const keep = new Set(Object.values(boardsOut).flat());
  const tokens = main.filter(r => keep.has(r.address));
  const partialReasons = [];
  if (poolPages.some(x => !x)) addReason(partialReasons, 'pools', 'geckoterminal_page_missing', { ok: poolPages.filter(Boolean).length, want: POOL_PAGES });
  if (!trendR) addReason(partialReasons, 'hot', 'geckoterminal_trending_unavailable');
  if (!newR) addReason(partialReasons, 'fresh', 'geckoterminal_new_pools_unavailable');
  if (!rs.size) addReason(partialReasons, 'holders', 'robinscan_unavailable');
  if (!ds.size) addReason(partialReasons, 'universe', 'dexscreener_unavailable');
  return {
    ok: true, ts: Date.now(), chainId: CHAIN_ID,
    universe: main.length, scanned: rows.length, tokens, boards: boardsOut,
    gtCoverage: main.filter(r => r.gt).length,
    weights: { depth: 18, volume: 15, turnover: 10, demand: 15, momentum: 14, surge: 12, holders: 10, real: 6 },
    floors: { liq: 5000, vol24h: 1000, turnoverMcap: 2e5, scoreLiq: 25000, scoreVol: 20000 },
    gtReused,
    sources: { universe: ds.size ? 'dexscreener' : 'geckoterminal', detail: gtReused ? 'geckoterminal-cached' : 'geckoterminal', hot: trendPools.length ? (trendR ? 'geckoterminal-trending' : 'geckoterminal-trending-cached') : 'fallback-surge', fresh: newR ? 'geckoterminal-new' : 'none', holders: rs.size ? 'robinscan' : 'none' },
    quality: { coverage: { scanned: rows.length, scored: main.length, withDetail: main.filter(r => r.gt).length, robinscan: rs.size }, partialReasons, stale: { isStale: false } },
  };
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  const type = (req.query.type || 'tokens').toString();
  // 身份索引只给 /api/ladder 用（?index=1）。剥离放在响应边界做，而不是在 tokens() 里：
  // lastGood 与 R2 快照都只按 type 存，若按变体生成不同 payload，带索引那份会被当成缓存发给浏览器
  // （gzip 10KB → 55KB，线上真漏过）。
  const withIndex = req.query.index === '1';
  const trim = d => (withIndex || !d || !d.cgIndex ? d : { ...d, cgIndex: undefined });
  const fn = type === 'tokens' ? tokens : type === 'activity' ? activity : type === 'holders' ? holders : type === 'pons' ? pons : type === 'boards' ? boards : null;
  if (!fn) return res.status(400).json({ ok: false, error: 'unknown type', available: ['tokens', 'activity', 'holders', 'pons', 'boards'] });
  try {
    const data = await fn();
    // 只抓到半份时才去读 R2：正常路径不为兜底多花一次往返。
    const mem = lastGood[type];
    const snap = data.partial ? await snapshotGet(type) : null;
    const prev = mem || snap;
    const prevSource = mem ? 'memory' : (snap ? 'snapshot' : 'none');
    // 上游降速时这次可能只抓到半份（193 只变 100 只）。手上还有一份完整快照就发那份，
    // 短 TTL 让下一次继续去补，总好过让表在读者眼前缩水。
    // tokens：股票名单缺块时按地址从上一份补齐（标 fieldSource.price='snapshot'），而不是整份换旧快照 —— 旧快照可能更短也更旧。
    if (type === 'tokens' && Array.isArray(data.stocks) && (data.partial || []).includes('stocks') && prev?.stocks?.length) {
      const have = new Set(data.stocks.map(x => (x.address || '').toLowerCase()));
      const add = prev.stocks.filter(x => !have.has((x.address || '').toLowerCase())).map(x => ({ ...x, fieldSource: { ...(x.fieldSource || {}), price: 'snapshot' } }));
      if (add.length) {
        data.stocks = [...data.stocks, ...add].sort((a, b) => (b.volume24h || 0) - (a.volume24h || 0));
        data.mergedFromPrev = add.length;
        if (data.counts) data.counts.stocks = data.stocks.length;
        if (data.quality?.coverage?.stocks) data.quality.coverage.stocks = { active: activeCount(data.stocks), total: data.stocks.length };
      }
    }
    const keepPrev = type !== 'tokens' && data.partial && prev && !prev.partial && (prev.stocks?.length || 0) >= (data.stocks?.length || 0);
    if (!data.partial || !prev) lastGood[type] = data;
    if (!data.partial) await snapshotPut(type, data);
    // A long stale window matters more than the TTL here: past the first fetch the edge answers
    // instantly and revalidates behind the reader, so nobody but a cold cache waits on Blockscout.
    // 持有人数变化慢，缓存拉到半小时，少去打那个本来就不稳的上游。
    const fresh = type === 'tokens' ? 600 : type === 'holders' ? 1800 : type === 'pons' ? 180 : type === 'boards' ? 300 : 120;
    setCache(res, data.partial ? 60 : fresh, data.partial ? 600 : 86400);
    if (keepPrev) {
      return res.status(200).json(trim(withStaleQuality(
        { ...prev, stale: true, staleError: '上游降速，本次只取到部分数据，先沿用上一份完整快照' },
        {
          isStale: true,
          source: prevSource,
          reason: 'partial_replaced_with_previous_full',
          at: Date.now(),
        },
      )));
    }
    return res.status(200).json(trim(withStaleQuality(data, { isStale: false, at: Date.now() })));
  } catch (e) {
    const mem = lastGood[type];
    const snap = await snapshotGet(type);
    const fallback = mem || snap;
    const fbSource = mem ? 'memory' : (snap ? 'snapshot' : 'none');
    if (fallback) {
      setCache(res, 60, 600);
      return res.status(200).json(trim(withStaleQuality(
        { ...fallback, stale: true, staleError: e.message },
        { isStale: true, source: fbSource, reason: errMsg(e), at: Date.now() },
      )));
    }
    // 负缓存 30s：上游挂着的时候别让每个访客都自己去等一遍超时。
    // 必须发 200 —— Vercel 的 CDN 不缓存 5xx，发 502 的话每次都是 MISS，负缓存等于没有。
    // 前端认的是 body 里的 ok:false，不是状态码。
    setCache(res, 30, 60);
    const msg = /abort|timeout/i.test(e.message || '') ? 'Blockscout 无响应（上游超时）' : e.message;
    return res.status(200).json({
      ok: false, unavailable: true, error: msg, ts: Date.now(),
      quality: {
        coverage: {},
        sourceMix: {},
        partialReasons: [{ scope: type, reason: 'all_sources_unavailable', message: msg }],
        stale: { isStale: false, at: Date.now() },
      },
    });
  }
}
