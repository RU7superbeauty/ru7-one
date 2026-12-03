// Vercel: 上币阶梯 —— **只看 Robinhood 链上的币**，它们各自走到了哪一级。
// GET /api/ladder → { ok, ts, rungs, tokens, kinds, down }
//
// 这一页讲的是「自家链上发的币，能不能走进自家 App」，所以名单一律来自 Robinhood 链，
// BSC / Solana 上的币不在此列 —— 那是别的生态的事。
//
// 台阶：链上 → Aster 交易所 → 币安 Alpha → 币安永续合约 → 币安现货 → Robinhood 有行情页 → Robinhood 可交易
// 每一级都用该场所自己的公开上币列表判断，全部免 key：
//   Aster     fapi/sapi.asterdex.com exchangeInfo
//   币安      fapi/api.binance.com exchangeInfo；Alpha 走 bapi 的 alpha token list
//   Robinhood nummus.robinhood.com/currency_pairs
//     tradable（≈90 个）= App 里能真正下单；untradable/display_only（≈336 个）= 有行情页能看价但下不了单。
//     ⚠ 后者不是「上币候选池」：XMR、DASH 这些在美国合规上大概率永远不会开放，也躺在这一档。
//   链上      GeckoTerminal 的 robinhood 网络（池子口径）+ 本站 /api/rhchain 的代币化股票与 Meme 名单
//
// 代币分四类（这条链上确实是四种东西，混在一张表里没法看）：
//   stock  链上美股   —— Robinhood 自己发的股票代币，名字带「• Robinhood Token」
//   paired 与股票配对 —— 交易对的计价币是股票代币，如 ELONCOIN/SPCX、QMINI/NVDA、BULL/SPY
//   meme   纯 Meme    —— 本链原生 Meme 白名单
//   eco    生态币     —— 其余本链原生代币（PONS 这类协议/基础设施代币）
//
// 跨场所怎么认「是不是同一个币」—— 光对符号会大面积撞名，所以逐级用能拿到的最硬证据：
//   币安 Alpha        列表自带 contractAddress + chainName → **直接对 CA**
//   币安现货          bapi 的 getNetworkCoinAll 公布了 958 个币在 191 条网络上的充提合约地址
//                     → **对 CA**（现货要能充提，必须有合约）。顺带一个硬事实：那 191 条网络里
//                     **没有 Robinhood 链**，本链的币根本没法在币安充提。
//   币安永续合约       合约是现金结算的、可以不要充提合约，所以 CA 对不上也未必不是 →
//                     CA 命中 **或** onboardDate 晚于本链主网。实测当前同名的 5 个（BB 2024、ARC 2025-01、
//                     F、ON、CAP 2026-06-27）全部早于主网，两种口径都判 0。
//   Aster / Robinhood 这两家都不公布合约地址（Aster 的永续是合成标的，链上压根没有对应合约；
//                     Robinhood 的 nummus 接口只有 code/name/id）。改用**价格对照**：
//                     同名不同链的两个币，价格几乎不可能相同。链上价按**合约地址**取（GeckoTerminal
//                     tokens/multi），拿去比 Aster 的永续报价 / Robinhood App 的买卖中价，
//                     偏离 8% 以内判为同一个币。
//                     实测这招把每一个都判清楚了 —— Robinhood 上与本链同名的 29 个里只有 10 个是真的：
//                     PONS 0.3%、CASHCAT 0.8%、USDG 0.1%、VIRTUAL 0.0% 对得上；
//                     ARC 99.8%、LUX 92.4%、WIF 98.6%、LINK 38.8% 只是撞名。
//                     Aster 那边 AI 偏离 2.8%（是链上的 Artificial Inu，不是币安的 Sleepless AI），
//                     MEME 与 STONKS 偏离 ~100%，不是本链那个。
//                     ⚠ 别用 CoinGecko 的 /exchanges/aster/tickers 反查 —— 它没索引 Aster 的小币永续，
//                     会把这一整级错报成 0。
// 核实不通过的一律不计入台阶。
import RH_DB from './_rh-tokens.js';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0 Safari/537.36';
// Robinhood Chain 主网上线日。早于这天挂出的合约不可能是本链的币 —— 这是排掉同名撞车最硬的一条线。
const RH_CHAIN_LAUNCH = Date.parse('2026-07-01T00:00:00Z');
const GT = 'https://api.geckoterminal.com/api/v2';
const QUOTES = ['USDT', 'USDC', 'USD1', 'FDUSD', 'BUSD', 'TUSD', 'BTC', 'ETH', 'BNB', 'USD'];
// 计价币与桥过来的资产不是「这条链上发的币」，不参与阶梯
const SKIP = new Set(['USDT', 'USDC', 'USD1', 'FDUSD', 'BUSD', 'TUSD', 'DAI', 'USDG', 'USDE', 'PAXG',
  'WETH', 'ETH', 'WBTC', 'CBBTC', 'WBNB', 'EURC', 'XAUT', 'LINK', 'TAO', 'PENGU']);

async function j(url, ms = 9000, attempt = 0) {
  try {
    const r = await fetch(url, { headers: { 'User-Agent': UA, accept: 'application/json' }, signal: AbortSignal.timeout(ms) });
    if (!r.ok) { const e = new Error(`HTTP ${r.status}`); e.retry = r.status >= 500 || r.status === 429; throw e; }
    return r.json();
  } catch (e) {
    if (attempt < 1 && e.retry) { await new Promise(r => setTimeout(r, 600)); return j(url, ms, attempt + 1); }
    throw e;
  }
}
const settle = p => p.then(v => v).catch(() => null);
const num = v => (v == null || v === '' ? null : Number(v));
const addReason = (arr, scope, reason, extra = {}) => arr.push({ scope, reason, ...extra });
const pct = (a, b) => (b > 0 ? +((a / b) * 100).toFixed(2) : null);
function setCache(res, edgeSec, swrSec) {
  res.setHeader('Cache-Control', `s-maxage=${edgeSec}, stale-while-revalidate=${swrSec}`);
  res.setHeader('CDN-Cache-Control', `public, s-maxage=${edgeSec}`);
  res.setHeader('Vercel-CDN-Cache-Control', `public, s-maxage=${edgeSec}`);
}

// BTCUSDT → BTC。只切掉真正的计价币后缀，避免把 ASTER 这种以 ER 结尾的名字切坏。
function baseOf(symbol) {
  const s = (symbol || '').toUpperCase();
  for (const q of QUOTES) if (s.length > q.length && s.endsWith(q)) return s.slice(0, -q.length);
  return s;
}
// 合约的面值前缀要归一，否则 1000PEPE 会被当成一个独立的币。
const norm = s => (s || '').toUpperCase().replace(/^1000(?=[A-Z])/, '').replace(/^1M(?=[A-Z])/, '');
const setOf = (arr, f) => new Set(arr.filter(Boolean).map(x => norm(f(x))).filter(Boolean));
const cleanStockName = s => (s || '').replace(/\s*\?\s*Robinhood Token$/i, ' • Robinhood Token').trim();
async function dsMeta(addresses) {
  const out = new Map();
  const addrs = [...new Set((addresses || []).map(a => (a || '').toLowerCase()).filter(Boolean))];
  for (let i = 0; i < addrs.length; i += 30) {
    const chunk = addrs.slice(i, i + 30);
    const d = await settle(j(`https://api.dexscreener.com/tokens/v1/robinhood/${chunk.join(',')}`, 12000));
    for (const x of Array.isArray(d) ? d : []) {
      const a = (x.baseToken?.address || '').toLowerCase();
      if (!a) continue;
      const rec = {
        symbol: norm(x.baseToken?.symbol || ''),
        name: cleanStockName(x.baseToken?.name || '') || null,
        price: num(x.priceUsd),
        vol24h: num(x.volume?.h24),
        liq: num(x.liquidity?.usd),
      };
      const cur = out.get(a);
      if (!cur || (rec.vol24h || 0) > (cur.vol24h || 0)) out.set(a, rec);
    }
  }
  return out;
}
async function gtMeta(addresses) {
  const out = new Map();
  const addrs = [...new Set((addresses || []).map(a => (a || '').toLowerCase()).filter(Boolean))];
  for (let i = 0; i < addrs.length; i += 30) {
    const chunk = addrs.slice(i, i + 30);
    const d = await settle(j(`${GT}/networks/robinhood/tokens/multi/${chunk.join(',')}`, 12000));
    for (const x of d?.data || []) {
      const a = (x.attributes?.address || '').toLowerCase();
      if (!a) continue;
      const liq = num(x.attributes?.total_reserve_in_usd);
      const rec = {
        symbol: norm(x.attributes?.symbol || ''),
        name: cleanStockName(x.attributes?.name || '') || null,
        price: num(x.attributes?.price_usd),
        vol24h: num(x.attributes?.volume_usd?.h24),
        liq: liq > 0 ? liq : null,
      };
      const cur = out.get(a);
      if (!cur || (rec.vol24h || 0) > (cur.vol24h || 0)) out.set(a, rec);
    }
  }
  return out;
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  // 代币化股票与 Meme 名单从本站自己的接口拿：它已有 10 分钟边缘缓存，
  // 比在这里重复打一遍 CoinGecko 划算，也保证两处口径一致。
  const host = req.headers['x-forwarded-host'] || req.headers.host || 'ru7.one';
  try {
    const [asterP, asterS, alpha, bnP, bnS, rh, own, bnNet, asterPx, bnPx, hlR, upbitR, bithumbR, upbitBtc, boardsR, ...poolPages] = await Promise.all([
      settle(j('https://fapi.asterdex.com/fapi/v1/exchangeInfo')),
      settle(j('https://sapi.asterdex.com/api/v1/exchangeInfo')),
      settle(j('https://www.binance.com/bapi/defi/v1/public/wallet-direct/buw/wallet/cex/alpha/all/token/list', 12000)),
      settle(j('https://fapi.binance.com/fapi/v1/exchangeInfo', 12000)),
      settle(j('https://api.binance.com/api/v3/exchangeInfo?permissions=SPOT', 15000)),
      settle(j('https://nummus.robinhood.com/currency_pairs/', 12000)),
      settle(j(`https://${host}/api/rhchain?type=tokens&index=1`, 25000)),
      settle(j('https://www.binance.com/bapi/capital/v1/public/capital/getNetworkCoinAll', 20000)),
      settle(j('https://fapi.asterdex.com/fapi/v1/ticker/price', 12000)),
      settle(j('https://fapi.binance.com/fapi/v1/ticker/price', 12000)),
      // Hyperliquid 永续全量 + 行情（一次 POST 拿到 universe 和每个币的中间价）
      settle(fetch('https://api.hyperliquid.xyz/info', { method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ type: 'metaAndAssetCtxs' }), signal: AbortSignal.timeout(12000) }).then(r => (r.ok ? r.json() : null))),
      settle(j('https://api.upbit.com/v1/market/all?is_details=true', 12000)),
      settle(j('https://api.bithumb.com/public/ticker/ALL_KRW', 12000)),
      settle(j('https://api.upbit.com/v1/ticker?markets=KRW-BTC', 9000)),
      // 市值走 boards（约 4s）。持币数与 CT 热度不在这里取 —— 实测 6.8s / 17.3s，
      // 加进来这个函数必然超时。那两项由前端并行加载后合并，评分也在前端算（门槛由本接口的 gates 下发，保证一套口径）。
      settle(j(`https://${host}/api/rhchain?type=boards`, 12000)),
      // 名单来自 _rh-tokens.js（离线建好的数据库），池子只用来取实时成交额与流动性，
      // 所以翻 4 页够了 —— 省下的 GeckoTerminal 额度要留给下面按合约地址取价核实。
      ...[1, 2, 3, 4].map(n => settle(j(`${GT}/networks/robinhood/pools?page=${n}`))),
    ]);
    // GeckoTerminal 限流时会有几页直接没返回，链上代币数就悄悄缩水（实测 338 → 216），
    // 各级计数跟着一起缩。少了三分之一以上就把这一级标成不可靠，别让读者以为是真的变少了。
    const okPages = poolPages.filter(Boolean).length, wantPages = poolPages.length;
    const poolsThin = okPages < wantPages * 0.7;
    const pools = poolPages.filter(Boolean).flatMap(x => x.data || []);
    if (!pools.length && !(own?.stocks || []).length) throw new Error('链上代币名单取不到（GeckoTerminal 与本站接口都没返回）');

    // ── 名单：来自离线数据库，不再靠临时翻池子拼 ──
    // 好处有三：不会因为 GeckoTerminal 限流而缩水、分类是定好的、省下来的额度用来取价核实。
    // 排掉：仿盘(dupe)、计价币与 Gas(infra)、**桥过来的多链币(m)**。
    // 桥过来的那 38 个（APE、VIRTUAL、1INCH、LINK…）在这条链诞生前就在币安/Aster 上了，
    // 把它们算进「本链的币走到了那一级」纯属同义反复。
    const dbTokens = (RH_DB.tokens || []).filter(t => !t.dupe && t.s && t.k !== 'infra' && !t.m);
    const ownStocks = own?.stocks || [], ownMemes = own?.memes || [];
    // 本链所有「只在这条链上」的币的身份表：地址 → { id, name }
    const cgById = new Map((own?.cgIndex || []).map(x => [(x.address || '').toLowerCase(), x]));
    // 币安充提合约地址全集（跨所有网络）。本链的币若能在币安充提，地址一定在这里面。
    const bnContracts = new Set();
    for (const c of bnNet?.data || []) for (const n of c.networkList || []) {
      if (n.contractAddress) bnContracts.add(String(n.contractAddress).toLowerCase());
    }
    const bnHasRhNetwork = (bnNet?.data || []).some(c => (c.networkList || []).some(n => /robin|hood/i.test(String(n.network) + String(n.name || ''))));
    const stockAddrs = new Set(ownStocks.map(s => (s.address || '').toLowerCase()).filter(Boolean));
    const stockBy = new Map(ownStocks.map(s => [(s.address || '').toLowerCase(), s]));
    const memeAddrs = new Set(ownMemes.map(s => (s.address || '').toLowerCase()).filter(Boolean));
    const memeSyms = new Set(ownMemes.map(s => norm(s.symbol)));
    const nameBy = new Map([...ownStocks, ...ownMemes].map(s => [(s.address || '').toLowerCase(), s.name]));

    // ── 链上代币全集 ──
    // 先放本站已知的代币化股票与 Meme（成交额用 CoinGecko 的，口径与上面几张表一致），
    // 再用池子补上剩下的原生币 —— 只靠池子前几页会漏掉大半 Meme（只认出 3/17）。
    const tok = new Map();
    for (const x of dbTokens) {
      const sym = norm(x.s);
      if (!sym || SKIP.has(sym)) continue;
      tok.set(x.a, {
        symbol: sym, address: x.a, name: x.n || null, cgId: x.cg || null, dbKind: x.k,
        pairedWith: x.p, vol24h: 0, liq: 0, quotedBy: new Set(), syms: new Set([sym]),
        fieldSource: { name: x.n ? 'rh_db' : null, vol24h: null, liq: null, onchainPrice: null },
      });
    }
    // 代币化股票与 Meme 的成交额用本站接口的 CoinGecko 口径（与页面其他表一致）
    for (const x of [...ownStocks, ...ownMemes]) {
      const a = (x.address || '').toLowerCase();
      const cur = tok.get(a);
      if (cur) {
        cur.vol24h = x.volume24h || 0;
        if ((x.volume24h || 0) > 0) cur.fieldSource.vol24h = 'coingecko';
        cur.fromCg = true;
      }
    }
    for (const p of pools) {
      const a = p.attributes || {}, r = p.relationships || {};
      const addr = (r.base_token?.data?.id || '').replace('robinhood_', '').toLowerCase();
      const quote = (r.quote_token?.data?.id || '').replace('robinhood_', '').toLowerCase();
      const sym = norm((a.name || '').split('/')[0].trim());
      if (!addr || !sym || SKIP.has(sym)) continue;
      const cur = tok.get(addr) || {
        symbol: sym, address: addr, vol24h: 0, liq: 0, quotedBy: new Set(), syms: new Set(),
        fieldSource: { name: null, vol24h: null, liq: null, onchainPrice: null },
      };
      const poolSeenAt = Date.parse(a.pool_created_at || '');
      // 同一个合约在不同源下符号可能不一样（0x385f4f8a：CoinGecko 叫 AMC、池子名里叫 MEME），
      // 两个都记成别名，跟交易所对名单时任一命中都算。
      cur.syms.add(sym);
      // 已经有 CoinGecko 成交额的别再加池子的，会重复计
      const poolVol = num(a.volume_usd?.h24) || 0;
      const poolLiq = Math.max(0, num(a.reserve_in_usd) || 0);
      if (!cur.fromCg) {
        cur.vol24h += poolVol;
        if (poolVol > 0 && !cur.fieldSource.vol24h) cur.fieldSource.vol24h = 'geckoterminal';
      }
      cur.liq += poolLiq;
      if (poolLiq > 0 && !cur.fieldSource.liq) cur.fieldSource.liq = 'geckoterminal';
      if (!Number.isNaN(poolSeenAt) && poolSeenAt > 0) cur.poolSeenAt = Math.max(cur.poolSeenAt || 0, poolSeenAt);
      if (quote) cur.quotedBy.add(quote);
      tok.set(addr, cur);
    }
    // GeckoTerminal 限流或池子翻页不全时，流动性会大片空掉；补一轮 DexScreener 的 top 地址，
    // 至少把读者真正看到的前排币补齐。
    const dsFillTop = [...tok.values()]
      .sort((a, b) => (b.vol24h || 0) - (a.vol24h || 0))
      .slice(0, 180)
      .filter(t => !(t.liq > 0) || !(t.vol24h > 0) || !t.name)
      .map(t => t.address);
    const dsFill = await dsMeta(dsFillTop);
    for (const [addr, m] of dsFill) {
      const cur = tok.get(addr);
      if (!cur) continue;
      if (m.symbol) cur.syms.add(m.symbol);
      if (!cur.name && m.name) { cur.name = m.name; cur.fieldSource.name = 'dexscreener'; }
      if (!(cur.vol24h > 0) && m.vol24h > 0) { cur.vol24h = m.vol24h; cur.fieldSource.vol24h = 'dexscreener'; }
      if (!(cur.liq > 0) && m.liq > 0) { cur.liq = m.liq; cur.fieldSource.liq = 'dexscreener'; }
      tok.set(addr, cur);
    }
    // DexScreener 对极小池或新池覆盖会漏，剩余缺口再用 GeckoTerminal multi 按地址补一次。
    const gtFillTop = [...tok.values()]
      .sort((a, b) => (b.vol24h || 0) - (a.vol24h || 0))
      .slice(0, 120)
      .filter(t => !(t.liq > 0) || !(t.vol24h > 0) || !t.name)
      .map(t => t.address);
    const gtFill = await gtMeta(gtFillTop);
    for (const [addr, m] of gtFill) {
      const cur = tok.get(addr);
      if (!cur) continue;
      if (m.symbol) cur.syms.add(m.symbol);
      if (!cur.name && m.name) { cur.name = m.name; cur.fieldSource.name = 'geckoterminal'; }
      if (!(cur.vol24h > 0) && m.vol24h > 0) { cur.vol24h = m.vol24h; cur.fieldSource.vol24h = 'geckoterminal'; }
      if (!(cur.liq > 0) && m.liq > 0) { cur.liq = m.liq; cur.fieldSource.liq = 'geckoterminal'; }
      tok.set(addr, cur);
    }

    // ── 各场所在架名单 ──
    const chanOf = x => { const c = x.channel || ''; return c === '' || c === '{}' ? '' : c; };
    const asterAll = (asterP?.symbols || []).filter(x => x.status === 'TRADING');
    const aster = new Set([
      ...setOf(asterAll, x => x.baseAsset || baseOf(x.symbol)),
      ...setOf(asterS?.symbols || [], x => x.baseAsset || baseOf(x.symbol)),
    ]);
    // 主网之后才在 Aster 挂出来的符号 —— 这批才可能是本链的币
    const asterPost = setOf(asterAll.filter(x => (x.onboardDate || x.createTime || 0) > RH_CHAIN_LAUNCH), x => x.baseAsset || baseOf(x.symbol));
    // Aster 的股票频道（nasdaq / hkstock / krstock / astock / forex）—— 用来兜底认链上美股
    const asterTradfi = setOf(asterAll.filter(x => chanOf(x) !== ''), x => x.baseAsset || baseOf(x.symbol));
    const alphaRows = (alpha?.data || []).filter(x => x.symbol);
    const bnAlpha = setOf(alphaRows, x => x.symbol);
    const alphaRhAddr = new Set(alphaRows.filter(x => /robin/i.test(x.chainName || '')).map(x => (x.contractAddress || '').toLowerCase()));
    const bnPerpAll = (bnP?.symbols || []).filter(x => x.contractType === 'PERPETUAL' && x.status === 'TRADING' && x.underlyingType === 'COIN');
    const bnPerp = setOf(bnPerpAll, x => x.baseAsset);
    const bnPerpPost = setOf(bnPerpAll.filter(x => (x.onboardDate || 0) > RH_CHAIN_LAUNCH), x => x.baseAsset);
    const bnSpot = setOf((bnS?.symbols || []).filter(x => x.status === 'TRADING'), x => x.baseAsset);
    // ── Hyperliquid：universe 给在架名单，assetCtxs 给中间价（同一个数组下标对应）──
    const hlUni = Array.isArray(hlR) && hlR[0]?.universe ? hlR[0].universe : [];
    const hlCtx = Array.isArray(hlR) && Array.isArray(hlR[1]) ? hlR[1] : [];
    const hl = setOf(hlUni.filter(x => !x.isDelisted), x => x.name);
    const hlPrice = new Map();
    hlUni.forEach((u, i) => { const px = Number(hlCtx[i]?.midPx ?? hlCtx[i]?.markPx); if (px > 0) hlPrice.set(norm(u.name), px); });
    // ── 韩所：Upbit / Bithumb 的 KRW 盘。报价是韩元，用 BTC 两边价折出汇率再换成美元，
    //    否则没法跟链上美元价比对，也就只能停在「同名未核实」。──
    const bithumbData = bithumbR?.data || {};
    const btcKrw = Number(upbitBtc?.[0]?.trade_price) || Number(bithumbData.BTC?.closing_price) || 0;
    const btcUsd = Number((Array.isArray(bnPx) ? bnPx : []).find(x => x.symbol === 'BTCUSDT')?.price) || 0;
    const usdKrw = btcKrw > 0 && btcUsd > 0 ? btcKrw / btcUsd : 0;
    const upbitSyms = ((Array.isArray(upbitR) ? upbitR : []) || []).filter(x => String(x.market || '').startsWith('KRW-'))
      .map(x => String(x.market).slice(4));
    const bithumbSyms = Object.keys(bithumbData).filter(k => k !== 'date');
    const kr = new Set([...setOf(upbitSyms, x => x), ...setOf(bithumbSyms, x => x)]);
    const krVenue = new Map();
    setOf(upbitSyms, x => x).forEach(k => krVenue.set(k, 'Upbit'));
    setOf(bithumbSyms, x => x).forEach(k => krVenue.set(k, krVenue.has(k) ? 'Upbit+Bithumb' : 'Bithumb'));
    // Bithumb 的 ALL_KRW 一次就带了全部收盘价；Upbit 独有的币下面按需补
    const krPrice = new Map();
    if (usdKrw > 0) for (const k of bithumbSyms) { const p = Number(bithumbData[k]?.closing_price); if (p > 0) krPrice.set(norm(k), p / usdKrw); }
    const rhRows = (rh?.results || []).filter(x => x.asset_currency?.code);
    const rhSpot = setOf(rhRows.filter(x => x.tradability === 'tradable'), x => x.asset_currency.code);
    const rhQuoted = setOf(rhRows, x => x.asset_currency.code);

    // Aster 在主网后挂出、但我们名单里还没有的符号 —— 多半是链上成交额靠后、池子榜盖不到的新币
    // （STONKBROKER、STONKS 这种）。逐个去 Robinscan 按符号解析出本链地址。
    // ⚠ 必须**严格比对返回的 symbol**：链上有个垃圾合约（0xae2df3c1…）把几千个 ticker 拼成自己的
    // symbol，任何查询都能命中它；查不到时 Robinscan 返回 {kind:'none'}。
    // Robinscan 也会限流，所以串行 + 间隔，最多补 6 个，失败就跳过。
    const known = new Set([...tok.values()].flatMap(t => [...(t.syms || [])]));
    // 按 Aster 上线时间从新到旧补：本链的热 Meme 都是刚挂上去的，越新越可能是这条链的
    const asterWhen = new Map();
    for (const x of asterAll) {
      const k = norm(x.baseAsset || baseOf(x.symbol));
      asterWhen.set(k, Math.max(asterWhen.get(k) || 0, x.onboardDate || x.createTime || 0));
    }
    const missing = [...asterPost].filter(sym => !known.has(sym) && !SKIP.has(sym))
      .sort((a, b) => (asterWhen.get(b) || 0) - (asterWhen.get(a) || 0)).slice(0, 10);
    for (const sym of missing) {
      const r = await settle(j(`https://robinscan.io/api/search?q=${encodeURIComponent(sym)}`, 7000));
      const addr = (r?.address || '').toLowerCase();
      if (!addr || norm(r.symbol || '') !== sym) continue;
      const cur = tok.get(addr) || {
        symbol: sym, address: addr, vol24h: 0, liq: 0, quotedBy: new Set(), syms: new Set(),
        fieldSource: { name: null, vol24h: null, liq: null, onchainPrice: null },
      };
      cur.syms.add(sym);
      tok.set(addr, cur);
      await new Promise(res => setTimeout(res, 250));
    }

    // ── 价格核对：同名不同链的币，价格几乎不可能相同 ──
    // 链上价按**合约地址**取（GeckoTerminal 一次最多 30 个），只查有同名嫌疑的那些，省额度。
    const asterPrice = new Map((Array.isArray(asterPx) ? asterPx : []).map(x => [norm(baseOf(x.symbol)), Number(x.price)]));
    const bnPerpPrice = new Map((Array.isArray(bnPx) ? bnPx : []).map(x => [norm(baseOf(x.symbol)), Number(x.price)]));
    const rhPair = new Map();   // 符号 → Robinhood 的报价 id
    for (const x of rhRows) { const k = norm(x.asset_currency.code); if (!rhPair.has(k)) rhPair.set(k, x.id); }
    // 候选按「Robinhood 优先」排：它那边只有个位数、价值最高，而 Aster 有 565 个报价，
    // 按插入顺序切前 60 会把 Robinhood 的候选整个挤出去（踩过一次，那一级全成了 0）。
    const hitRh = t => [...(t.syms || [t.symbol])].some(a => rhPair.has(a));
    const hitAster = t => [...(t.syms || [t.symbol])].some(a => asterPrice.has(a));
    const hitHl = t => [...(t.syms || [t.symbol])].some(a => hl.has(a));
    const hitKr = t => [...(t.syms || [t.symbol])].some(a => kr.has(a));
    const all = [...tok.values()];
    // 凡是跟任一场所撞了符号的，都必须真去取链上价比一次 —— 只对上符号就摆一个「待核实」
    // 等于把判断丢给读者。上限提到 200（GT 一次 30 个地址、7 批；RH 一次 25 个 id、8 批），
    // 实测撞名的一共 127 个，全覆盖得到。
    const collides = t => hitRh(t) || hitAster(t) || hitHl(t) || hitKr(t);
    const suspects = [...all.filter(collides)].sort((a, b) => (b.vol24h || 0) - (a.vol24h || 0)).slice(0, 200);
    // 链上价走 GeckoTerminal 的 tokens/multi（一次 30 个地址）。
    // ⚠ 别用 CoinGecko 的 simple/token_price 批量：免费版一次只收 1 个地址，塞 5 个就 400（error_code 10012），
    // 60 个候选要发 60 次请求，配额撑不住。它只适合兜底问一两个。
    // 取链上价：**必须是链上池子价**（GeckoTerminal 按合约地址）。
    // ⚠ 别用 CoinGecko 的 coins/markets：多链币它给的是**全网价**，拿去比交易所报价必然一致，
    // 核实就成了同义反复（我就这么把 APE、VIRTUAL、1INCH 误判成「本链的币上了 Aster」）。
    // ⚠ 也别用 simple/token_price 批量：免费版一次只收 1 个地址，塞 5 个就 400（error_code 10012）。
    // 主源用 DexScreener：免费、300 次/分钟、按合约地址批量（30 个/次），比 GeckoTerminal 稳得多
    // —— GT 的额度这一整个函数里已经被翻池子用掉了，取价时必然 429（线上实测 onchain:0）。
    const onchainPrice = new Map();
    const dsSus = await dsMeta(suspects.map(t => t.address));
    for (const [addr, m] of dsSus) {
      const cur = tok.get(addr);
      if (m.price > 0 && !onchainPrice.has(addr)) {
        onchainPrice.set(addr, m.price);
        if (cur) cur.fieldSource.onchainPrice = 'dexscreener';
      }
      if (!cur) continue;
      if (!cur.name && m.name) cur.name = m.name;
      if (!cur.name && m.name) cur.fieldSource.name = 'dexscreener';
      if (!(cur.vol24h > 0) && m.vol24h > 0) { cur.vol24h = m.vol24h; cur.fieldSource.vol24h = 'dexscreener'; }
      if (!(cur.liq > 0) && m.liq > 0) { cur.liq = m.liq; cur.fieldSource.liq = 'dexscreener'; }
      tok.set(addr, cur);
    }
    // DexScreener 没覆盖到的再问 GeckoTerminal
    const noPx = suspects.filter(t => !onchainPrice.has(t.address)).slice(0, 30);
    if (noPx.length) {
      const g = await settle(j(`${GT}/networks/robinhood/tokens/multi/${noPx.map(t => t.address).join(',')}`, 12000));
      for (const x of g?.data || []) {
        const px = Number(x.attributes?.price_usd);
        const addr = (x.attributes?.address || '').toLowerCase();
        if (px > 0 && !onchainPrice.has(addr)) {
          onchainPrice.set(addr, px);
          const hit = tok.get(addr);
          if (hit) hit.fieldSource.onchainPrice = 'geckoterminal';
        }
        const cur = tok.get(addr);
        if (!cur) continue;
        const liq = num(x.attributes?.total_reserve_in_usd);
        const vol24h = num(x.attributes?.volume_usd?.h24);
        const nm = cleanStockName(x.attributes?.name || '');
        const sym = norm(x.attributes?.symbol || '');
        if (sym) cur.syms.add(sym);
        if (!cur.name && nm) { cur.name = nm; cur.fieldSource.name = 'geckoterminal'; }
        if (!(cur.vol24h > 0) && vol24h > 0) { cur.vol24h = vol24h; cur.fieldSource.vol24h = 'geckoterminal'; }
        if (!(cur.liq > 0) && liq > 0) { cur.liq = liq; cur.fieldSource.liq = 'geckoterminal'; }
        tok.set(addr, cur);
      }
    }
    // Robinhood 的报价接口是公开的（无需鉴权），一次可以批量问多个 pair
    const rhPrice = new Map();
    // ⚠ 一次问太多会 400，实测 25 个 id 稳，所以分块
    const wantIds = [...new Set(suspects.map(t => [...(t.syms || [t.symbol])].map(a => rhPair.get(a)).find(Boolean)).filter(Boolean))];
    for (let i = 0; i < wantIds.length; i += 25) {
      const q = await settle(j(`https://api.robinhood.com/marketdata/forex/quotes/?ids=${wantIds.slice(i, i + 25).join(',')}`, 12000));
      for (const x of q?.results || []) {
        const mid = (Number(x.ask_price) + Number(x.bid_price)) / 2;
        if (mid > 0) rhPrice.set(x.id, mid);
      }
    }
    // Upbit 独有、Bithumb 没有的币，单独批量补一次报价（一次最多问 100 个 market）
    if (usdKrw > 0) {
      const need = [...new Set(suspects.flatMap(t => [...(t.syms || [t.symbol])]).filter(a => kr.has(a) && !krPrice.has(a)))].slice(0, 200);
      for (let i = 0; i < need.length; i += 100) {
        const q = await settle(j(`https://api.upbit.com/v1/ticker?markets=${need.slice(i, i + 100).map(x => 'KRW-' + x).join(',')}`, 9000));
        for (const x of (Array.isArray(q) ? q : [])) { const p = Number(x.trade_price); if (p > 0) krPrice.set(norm(String(x.market).slice(4)), p / usdKrw); }
      }
    }
    // 偏离 8% 以内算同一个币：永续有升贴水、链上有滑点，几个点很正常；不是同一个币时偏离都在 90% 以上。
    const closeEnough = (a, b) => a > 0 && b > 0 && Math.abs(a - b) / Math.max(a, b) < 0.08;

    // ── 分类与定级 ──
    // 分类以数据库为准（离线建的时候已经把四类定好了），池子里新发现的配对关系可以就地升级。
    const kindOf = t => {
      if (t.dbKind === 'stock' || stockAddrs.has(t.address) || asterTradfi.has(t.symbol)) return 'stock';
      if (t.dbKind === 'paired' || [...t.quotedBy].some(q => stockAddrs.has(q))) return 'paired';
      if (t.dbKind === 'mirror') return 'mirror';
      return t.dbKind === 'eco' ? 'eco' : 'meme';
    };
    // 名字用 CoinGecko 的身份表补齐（池子发现的币在股票/Meme 名单里没有，比如 PONS）

    const tokens = [...tok.values()].map(t => {
      const cg = cgById.get(t.address);
      const ownName = nameBy.get(t.address);
      const name = ownName || cg?.name || t.name || null;
      const nameSource = ownName ? 'rhchain_tokens' : (cg?.name ? 'coingecko' : (t.fieldSource?.name || (t.name ? 'rh_db' : 'none')));
      const paired = [...new Set([...t.quotedBy].filter(q => stockAddrs.has(q)).map(q => stockBy.get(q)?.symbol).filter(Boolean))];
      const alias = [...(t.syms || new Set([t.symbol]))];
      const any = set => alias.some(a => set.has(a));
      const symOn = { aster: any(aster), bnAlpha: any(bnAlpha), bnPerp: any(bnPerp), bnSpot: any(bnSpot), rh: any(rhQuoted), hl: any(hl), kr: any(kr) };
      // Robinhood 也不公布合约地址 → 拿它 App 的买卖中价跟链上价比。
      // 比名字靠谱得多：ARC 名字都叫 ARC，但价格差 99.8%，显然不是同一个币。
      const rhId = alias.map(a => rhPair.get(a)).find(Boolean);
      const priceOk = closeEnough(rhPrice.get(rhId), onchainPrice.get(t.address));
      // 两边价格都拿到了才算「核过」；缺一边就是判不了，不能当成「不是」
      const rhJudged = rhPrice.get(rhId) > 0 && onchainPrice.get(t.address) > 0;
      return {
        symbol: t.symbol, address: t.address, cgId: cg?.id || null, kind: kindOf(t), name,
        aliases: alias.length > 1 ? alias : undefined,
        vol24h: t.vol24h || null, liq: t.liq || null,
        poolSeenAt: t.poolSeenAt ? new Date(t.poolSeenAt).toISOString() : null,
        fieldSource: {
          name: nameSource,
          vol24h: t.fieldSource?.vol24h || ((t.vol24h || 0) > 0 ? 'unknown' : 'none'),
          liq: t.fieldSource?.liq || ((t.liq || 0) > 0 ? 'unknown' : 'none'),
          onchainPrice: t.fieldSource?.onchainPrice || (onchainPrice.get(t.address) > 0 ? 'unknown' : 'none'),
        },
        pairedWith: paired.length ? paired : undefined,
        // reached：核实过的才算。币安三档全部按合约地址对，Robinhood 按符号+全名，Aster 待下一步用 CoinGecko 身份核。
        reached: {
          onchain: true,
          bnAlpha: alphaRhAddr.has(t.address),
          // 合约是现金结算的，可以没有充提合约 → 要么 CA 命中，要么价格对得上。
          // 实测 2026-09-06 币安刚上 PONS 永续：报价 0.8961 vs 链上 0.8861，偏离 1.1%，
          // 是同一个币 —— 第一个从这条链走到币安合约的。
          bnPerp: symOn.bnPerp && (bnContracts.has(t.address)
            || alias.some(a => closeEnough(bnPerpPrice.get(a), onchainPrice.get(t.address)))),
          // 现货要能充提，必须对得上合约地址
          bnSpot: symOn.bnSpot && bnContracts.has(t.address),
          // Aster 上的 MU、SNDK 是它自己的股票永续，跟本链那个股票代币不是一个东西，别算进来
          // 拿链上价（按合约地址）跟 Aster 的永续报价比，对得上才算
          aster: kindOf(t) !== 'stock' && symOn.aster
            && alias.some(a => closeEnough(asterPrice.get(a), onchainPrice.get(t.address))),
          // 价格核不了的（链上没价或 Aster 没报价）才落到「无法判定」
          rhQuoted: symOn.rh && priceOk,
          rhSpot: any(rhSpot) && priceOk,
          // Hyperliquid 与韩所同样按「链上价 vs 场所报价」核，核不过就是没上
          hl: kindOf(t) !== 'stock' && symOn.hl
            && alias.some(a => closeEnough(hlPrice.get(a), onchainPrice.get(t.address))),
          kr: kindOf(t) !== 'stock' && symOn.kr
            && alias.some(a => closeEnough(krPrice.get(a), onchainPrice.get(t.address))),
        },
        // sameName：只对上符号但比价没通过 = 别人家的同名币。留着只为「别买错」那张表，
        // 不再当成「待核实」摆在台阶上。
        sameName: symOn,
        krVenue: symOn.kr ? (alias.map(a => krVenue.get(a)).find(Boolean) || null) : null,
      };
    }).sort((a, b) => (b.vol24h || 0) - (a.vol24h || 0));
    // 数据库里会保留很多历史地址（防止源端限流时名单回退），台阶计数只看「仍有活跃迹象」的币：
    // 近 24h 有成交、池子里还有流动性，或在目标交易所/Robinhood 已能核实。
    const isActive = t => (t.vol24h || 0) > 0 || (t.liq || 0) > 0
      || t.reached.aster || t.reached.bnAlpha || t.reached.bnPerp || t.reached.bnSpot
      || t.reached.rhQuoted || t.reached.rhSpot || t.reached.hl || t.reached.kr;
    const activeTokens = tokens.filter(isActive);
    const shown = activeTokens.length ? activeTokens : tokens;

    const count = f => shown.filter(f).length;
    const down = [!aster.size && 'aster', !hl.size && 'hl', !bnAlpha.size && 'bnAlpha', !bnPerp.size && 'bnPerp',
      !bnSpot.size && 'bnSpot', !kr.size && 'kr', !rhQuoted.size && 'rhQuoted', !own?.ok && 'stocks'].filter(Boolean);
    // 阶梯不是一条直线：币安那一路（Aster → Alpha → 永续 → 现货）和 Robinhood App 那一路
    // （有行情页 → 可交易）互不依赖，两条都从「链上」这个基线分出去。以前串成一条，
    // 结果「币安现货 0 个」后面接「Robinhood 5 个」—— 漏斗往上走，转化率还得除以 0。
    // 每一级只有「核过」和「没上」两种结果。以前还有 maybe / unverified 两栏，
    // 那是把「我没去查」当成一种状态摆给读者看 —— 现在撞名的币全部真去比价（见 suspects），
    // 比不过就是别人家的同名币，只进「别买错」那张表，不在台阶上占位。
    const rungs = [
      { key: 'onchain', track: 'base', prev: null, label: 'Robinhood 链上', count: shown.length, source: '近 24h 有成交/流动性或已核实到某个场所' },
      { key: 'aster', track: 'cex', prev: 'onchain', label: 'Aster', count: count(t => t.reached.aster), source: '链上价与 Aster 永续报价比对' },
      { key: 'hl', track: 'cex', prev: 'onchain', label: 'Hyperliquid', count: count(t => t.reached.hl), source: '链上价与 HL 永续中间价比对' },
      { key: 'bnAlpha', track: 'cex', prev: 'aster', label: '币安 Alpha', count: count(t => t.reached.bnAlpha), source: '按合约地址核实' },
      { key: 'bnPerp', track: 'cex', prev: 'bnAlpha', label: '币安永续', count: count(t => t.reached.bnPerp), source: '按合约地址或报价核实' },
      { key: 'bnSpot', track: 'cex', prev: 'bnPerp', label: '币安现货', count: count(t => t.reached.bnSpot), source: '按合约地址核实' },
      { key: 'kr', track: 'cex', prev: 'bnSpot', label: '韩所', count: count(t => t.reached.kr), source: 'Upbit / Bithumb 的韩元价按 BTC 汇率折成美元后与链上价比对' },
      { key: 'rhQuoted', track: 'rh', prev: 'onchain', label: 'RH 有行情页', count: count(t => t.reached.rhQuoted), source: '链上价与 App 报价比对' },
      { key: 'rhSpot', track: 'rh', prev: 'rhQuoted', label: 'RH 可交易', count: count(t => t.reached.rhSpot), source: 'App 里能真正买入' },
    ];
    // 转化率必须按「上一级那批币里有几个也在这一级」算，不能拿两级的总数相除 ——
    // 各级的名单不是层层包含的：UP 在币安 Alpha 但从没上 Aster，XMR / LIT 在币安永续
    // 但不在 Alpha。拿 4 比 10、3 比 4 会算出 40% / 75% 这种假转化。
    const at = k => (k === 'onchain' ? shown : shown.filter(t => t.reached[k]));
    const funnel = rungs.map(r => {
      if (!r.prev) return { key: r.key, track: r.track, prev: null, count: r.count, fromPrev: r.count, conversionFromPrevPct: 100, dropFromPrev: 0, skippedPrev: 0 };
      const prevSet = new Set(at(r.prev).map(t => t.address));
      const cur = at(r.key);
      const fromPrev = cur.filter(t => prevSet.has(t.address)).length;
      return {
        key: r.key, track: r.track, prev: r.prev, count: r.count, fromPrev,
        conversionFromPrevPct: pct(fromPrev, prevSet.size),
        dropFromPrev: Math.max(0, prevSet.size - fromPrev),
        // 没经过上一级就出现在这一级的：可能跳级上的，也可能上一级早就下架了
        skippedPrev: cur.length - fromPrev,
      };
    });
    // 两条路各自的进度。原来只有一个 0-6 的分数，把「RH 有行情页」排在「币安现货」之上，
    // 等于声称要先上币安现货才轮到 Robinhood —— 不成立。
    const cexScore = t => t.reached.kr ? 5 : t.reached.bnSpot ? 4 : t.reached.bnPerp ? 3 : t.reached.bnAlpha ? 2 : (t.reached.aster || t.reached.hl) ? 1 : 0;
    const rhStage = t => t.reached.rhSpot ? 2 : t.reached.rhQuoted ? 1 : 0;
    const CEX_LABEL = { 1: '永续 DEX', 2: '币安 Alpha', 3: '币安永续', 4: '币安现货', 5: '韩所' };
    const RH_LABEL = { 1: 'RH 行情', 2: 'RH 可交易' };
    const stageLabel = t => [CEX_LABEL[cexScore(t)], RH_LABEL[rhStage(t)]].filter(Boolean).join(' + ') || '仅链上';
    // 排序用的单一分数：这页的终点是「App 里能不能买到」，Robinhood 那一路权重高一点
    const stageScore = t => cexScore(t) + rhStage(t) * 2;
    const now = Date.now();
    const recentMs = 48 * 3600 * 1000;
    // 代币化美股不进「进阶/滞后」榜：它们是 Robinhood 自己发的股票代币，Aster 核实时就按类型排除、
    // 币安和 App 的加密列表里也不会有，按定义走不了这条阶梯 —— 原来 NVDA / SPY / SPCX 这些成交额
    // 最大的股票代币把「高成交低进阶」整张卡占满，真正该看的 meme 全被挤掉。
    const climbable = shown.filter(t => t.kind !== 'stock');
    const advanced = climbable.filter(t => stageScore(t) > 0 && t.poolSeenAt && now - Date.parse(t.poolSeenAt) <= recentMs)
      .sort((a, b) => (stageScore(b) - stageScore(a)) || ((b.vol24h || 0) - (a.vol24h || 0))).slice(0, 8)
      .map(t => ({ symbol: t.symbol, kind: t.kind, vol24h: t.vol24h || 0, stage: stageScore(t), stageLabel: stageLabel(t), poolSeenAt: t.poolSeenAt }));
    // 池深 < $10k 的都是刷量克隆池（实测 24h $22M 成交、池深 $2.98），不进这张卡
    const stalled = climbable.filter(t => stageScore(t) <= 1 && (t.vol24h || 0) > 0 && (t.liq || 0) >= 10000)
      .sort((a, b) => (b.vol24h || 0) - (a.vol24h || 0)).slice(0, 8)
      .map(t => ({ symbol: t.symbol, kind: t.kind, vol24h: t.vol24h || 0, stage: stageScore(t), stageLabel: stageLabel(t) }));
    const collision = shown.map(t => ({ t, c: Object.values(t.sameName || {}).filter(Boolean).length }))
      .filter(x => x.c >= 2).sort((a, b) => b.c - a.c || (b.t.vol24h || 0) - (a.t.vol24h || 0)).slice(0, 8)
      .map(x => ({ symbol: x.t.symbol, kind: x.t.kind, vol24h: x.t.vol24h || 0, sameNameHits: x.c }));
    // ── 近期进阶：用各场所自己公布的上架时间算，不靠我们自己存快照（没有持久化存储，
    //    而且这样还能回溯）。Robinhood App 不公布上架时间，那一路只能按池子首见时间近似。──
    const onboardOf = sym => {
      const a = asterAll.find(x => norm(x.baseAsset || baseOf(x.symbol)) === sym);
      const b = bnPerpAll.find(x => norm(x.baseAsset) === sym);
      return Math.max(Number(a?.onboardDate || a?.createTime || 0), Number(b?.onboardDate || 0)) || null;
    };
    const recentDays = 30;
    const advancedFeed = shown.filter(t => cexScore(t) > 0).map(t => {
      const at = [...(t.aliases || [t.symbol])].map(onboardOf).filter(Boolean).sort((x, y) => y - x)[0] || null;
      return { symbol: t.symbol, kind: t.kind, vol24h: t.vol24h || 0, stage: cexScore(t), stageLabel: CEX_LABEL[cexScore(t)] || '', at };
    }).filter(x => x.at && Date.now() - x.at <= recentDays * 86400000).sort((a, b) => b.at - a.at).slice(0, 10);
    const holderMap = {};   // 持币数由前端补（本接口取它要 6.8 秒）
    const ctMap = new Map(); // CT 热度同理（17.3 秒）
    const boardMap = new Map(((boardsR?.tokens) || []).map(x => [x.address, x]));
    // ═══ 上币可能性 v2：两道门，两套标准 ═══════════════════════════════════
    // v1 用一套权重排所有币，是错的。深挖之后有四条结论推翻了它：
    //
    // ① 样本污染：名义上「已上交易所」的 13 个里有 4 个不是从这条链毕业的 ——
    //    LSK/POWR 是桥过来的现成币，UP 在币安 Alpha 的上架日是 2026-05-26、LIT 是 2025-12-23，
    //    都早于本链 2026-07-01 上线。剔掉后真毕业生只有 9 个，池深中位数从 $1.09M 掉到 $732K。
    // ② 反向因果：上架 >14 天的毕业生池深中位 $2.77M，≤14 天的只有 $560K —— 差 5 倍。
    //    也就是说**池深有很大一部分是上市之后长出来的**，拿它当预测因子是自己骗自己。
    //    持币地址没有这个问题（16.2K vs 16.9K，基本一样）→ 持币才是真正的领先指标。
    // ③ 指标冗余：池深与市值的对数相关 0.85（基本是一回事），池深与持币只有 0.28（互相独立）。
    //    所以池深和市值不能各给一份权重叠加。
    // ④ 两道门的标准完全不同。拿币安 Alpha 自己公布的 676 个在架币做外部参照（样本大两个数量级）：
    //      · 上链→上第一个场所这道门：持币地址提升 9.5 倍（干净样本 n=9），成交额只有 1.7 倍
    //      · Alpha→币安 CEX 这道门：市值提升 2.33 倍、已进 CEX 的市值中位 $33.9M vs 没进的 $2.87M，
    //        而持币地址只有 1.15 倍 —— 到这一级持币已经不重要了，看的是体量
    //      · 还有时间：在 Alpha 待了 >180 天的转化率 19.5%，<30 天只有 7.1%。
    //        本链 5 个 Alpha 币全是 2026-09-02~09 才上的 —— 「币安现货 0 个」是时候未到，不是不合格。
    // ⑤ 口径差异：币安自己量的数跟我们链上量的不一样（CASHCAT 币安记 $12.45M 流动性 / 11.17 万持币，
    //    我们链上量到 $4.5M / 1.62 万）。决定权在币安那套数，所以这里额外给出「在 Alpha 在架币里排第几」。
    const alphaPop = alphaRows.map(x => ({
      liq: +x.liquidity || null, holders: +x.holders || null, mcap: +x.marketCap || null,
      vol: +x.volume24h || null, cex: !!x.listingCex, at: +x.listingTime || null,
    }));
    const pctileOf = key => {
      const sorted = alphaPop.map(x => x[key]).filter(v => v != null && isFinite(v) && v > 0).sort((a, b) => a - b);
      return v => {
        if (v == null || !isFinite(v) || !sorted.length) return null;
        let lo = 0, hi = sorted.length;
        while (lo < hi) { const mid = (lo + hi) >> 1; if (sorted[mid] < v) lo = mid + 1; else hi = mid; }
        return Math.round((lo / sorted.length) * 100);
      };
    };
    const alphaPct = { liq: pctileOf('liq'), holders: pctileOf('holders'), mcap: pctileOf('mcap'), vol: pctileOf('vol') };
    // 两道门各自的门槛与权重。门槛用「已经过了这道门的那批币的 25 分位」，权重按实测提升度给。
    const GATES = {
      first: {  // 还没上任何交易所 → 下一步是永续 DEX（Aster / Hyperliquid）或币安 Alpha
        label: '上第一个交易所', base: 5.7, note: '干净样本 n=9，本链毕业生',
        bars: {
          holders: { bar: 9600,   w: 35, label: '持币地址', lift: 9.5, note: '唯一没有反向因果的指标' },
          mcap:    { bar: 8.3e6,  w: 20, label: '市值', lift: 7.0 },
          liq:     { bar: 440000, w: 15, label: '池深', lift: 5.1, note: '有一半是上市后长出来的，已调低权重' },
          ageD:    { bar: 11,     w: 10, label: '币龄(天)', lift: null },
          ct:      { bar: 2,      w: 20, label: 'CT 热度', lift: null, note: '链上看不到的独立信号' },
        },
      },
      cex: {    // 已经在币安 Alpha → 下一步是币安永续/现货
        label: '从 Alpha 进币安 CEX', base: 17.6, note: '外部样本 n=676，币安 Alpha 全体在架币',
        bars: {
          mcap:    { bar: 16.5e6, w: 45, label: '市值', lift: 2.33, note: '这道门几乎只看体量' },
          vol24h:  { bar: 9500,   w: 15, label: '24h 成交', lift: 1.28 },
          liq:     { bar: 53700,  w: 15, label: '流动性', lift: 1.20 },
          holders: { bar: 8300,   w: 15, label: '持币地址', lift: 1.15, note: '到这一级已经不太重要' },
          ct:      { bar: 2,      w: 10, label: 'CT 热度', lift: null },
        },
      },
    };
    // ═══ 各场所公布的规则 ═══════════════════════════════════════════════════
    // 2026-09-14 调研。有的场所把门槛写在文档里，那就直接用它，不必再拿统计反推；
    // 没写的（币安 Alpha 官方明说「不接受用户的代币推荐」、无任何公开门槛）才用实证。
    const VENUE_RULES = {
      aster: {
        venue: 'Aster', kind: 'published', src: 'AOS-2 / AOS-1（docs.asterdex.com）',
        must: [
          { k: 'mcapMin', v: 1e7, text: '流通市值 ≥ $1,000 万（申请时）' },
          { k: 'prereq', text: '代币须已在币安 Alpha 或 Tier 2 交易所上市' },
          { k: 'stake', text: '质押 100 万 ASTER，锁 4 年，不可提前赎回（投票被否则全额退还）' },
        ],
        note: 'Aster 的资格线直接引用币安地位，现货上币费也按「是否已在币安 Alpha」分档（2 万 / 5 万 USDT）。所以它是币安 Alpha 的下游，不是平行选项。上线走验证人投票，T+1。',
      },
      hl: {
        venue: 'Hyperliquid', kind: 'published-vague', src: '官方 FAQ',
        must: [{ k: 'demand', text: '官方原话只有一句：“Perps listings are based on community request and organic demand”' }],
        note: '没有申请表、没有费用、没有评分标准。新标的一律 3 倍杠杆、仅逐仓，站稳了再逐级提杠杆 —— 杠杆档位就是事实上的公开评分卡。对这道门，CT 讨论热度不是辅助信号，它就是机制本身。',
      },
      bnAlpha: {
        venue: '币安 Alpha', kind: 'discretionary', src: '官方 FAQ / 2025-04 上币信息公告',
        must: [{ k: 'none', text: '无任何公开定量门槛。官方明示「目前我们不接受用户的代币推荐」' }],
        note: '只给了质性维度：项目基本面与表现、代币经济、技术风险、团队背景与合规审查。所以这道门只能用统计反推 —— 本页拿它自己公布的 676 个在架币做参照系。另注：常被引用的「17% 毕业到现货」是在拿过空投的子集上算的，全样本约 8~10%。',
      },
      kr: {
        venue: '韩所（Upbit / Bithumb）', kind: 'published', src: 'DAXA《가상자산 거래지원 모범사례》2024-07 施行、2025-06 大修',
        must: [
          { k: 'community', v: 100000, text: 'meme 类：在线社区成员 < 10 万 → 形式不合格' },
          { k: 'txs', v: 1000000, text: 'meme 类：主网交易/合约数 < 100 万 → 形式不合格' },
          { k: 'young', v: 50000, text: '发行未满一年的改测：前 30 天累计交易 < 5 万 → 形式不合格' },
        ],
        note: '唯一的现实路径是豁免条款：在 2 个「合格海外市场」交易满 6 个月，可整体绕过 meme 社区规模测试。但 DAXA 承诺过的合格市场名单至今没公布。另有僵尸币季度复查：市值低于 40 亿韩元连续两季即进下架流程。',
      },
      rhSpot: {
        venue: 'Robinhood App', kind: 'none', src: 'FY2025 10-K',
        must: [{ k: 'committee', text: '没有公开框架、没有申请表。10-K 里只说 Crypto Listing Frameworks 是「内部政策」，由上币委员会自由裁量' }],
        note: '成文的唯一红线是证券属性，且会连坐「具有类似特征的其他资产」。纽约另受 NYDFS 约束：流通量低于总量 35%、交易所自发币、桥接币不得自认证。CASHCAT 走通过一次，路径是深度原生流动性 + 成为该链旗舰文化资产 + 先上 Bitstamp（Robinhood 旗下）—— 只有一个样本，别过拟合。',
      },
    };
    // ═══ 历史基础概率：发射台出身的币到底上得了哪 ═══════════════════════════
    // 2026-09-14 调研，从币安 2253 条公告原始语料 + 各所 instruments/announcements API 重建，
    // 不是引用二手文章（这个统计没人发表过）。
    const LISTING_HISTORY = {
      note: '「发射台出身」指在 bonding curve 上发出来的币，不含发射台自己的平台币（PUMP/VIRTUAL/PONS）。',
      bnSpot: { n: 11, since: '全部历史', detail: 'pump.fun 2 个（ACT、PNUT，同在 2024-11-11，此后 23 个月再没有）· four.meme 6 个 · Flap 2 个 · Virtuals 1 个' },
      bnPerp: { n: 18, since: '全部历史', detail: '仅 pump.fun 一家就有约 18 个 —— 永续的可及性大约是现货的 9 倍' },
      kr:     { n: 2,  since: '全部历史', detail: 'Upbit 只上过 MOODENG（2025-07-03，KRW）和 USELESS（2026-09-08，仅 BTC/USDT）' },
      coinbase: { n: 5, since: '全部历史', detail: 'MOODENG、PNUT、FARTCOIN、TROLL、USELESS' },
      insight: 'BNB 链系发射台（four.meme + Flap）拿走了 11 个币安现货名额里的 8 个 —— 决定能不能上的是发射台在不在交易所自己的漏斗里，不是代币质量。Robinhood 链 2026-09-08 起已接入币安 Alpha 2.0（可充提），这是本链最有价值的一个位置变化。',
      pons: 'PONS 作为本链发射台的平台币，2026-09-06 已上币安永续，峰值市值约 $6.91 亿 —— 平台币比它发出来的任何币都更容易到 CEX。',
    };
    const ageDays = t => (t.poolSeenAt ? (Date.now() - Date.parse(t.poolSeenAt)) / 86400000 : null);
    const gateOf = t => (t.reached.bnAlpha ? 'cex' : 'first');
    const NEXT_OF = t => (t.reached.bnAlpha ? (!t.reached.bnPerp ? '币安永续' : !t.reached.bnSpot ? '币安现货' : '韩所')
      : (!t.reached.aster && !t.reached.hl) ? '永续 DEX（Aster / Hyperliquid）' : '币安 Alpha');
    function hardBlocks(t) {
      const liq = t.liq || 0, vol = t.vol24h || 0, age = ageDays(t);
      const turn = liq > 0 ? vol / liq : null;
      const out = [];
      if (turn != null && turn > 20) out.push({ k: 'wash', why: `换手 ${turn.toFixed(0)} 倍（成交÷池深）。毕业生的中位数是 1.1，没毕业的 75 分位是 18.7 —— 这是刷量不是热度` });
      if (liq > 0 && liq < 50000) out.push({ k: 'thin', why: `池深只有 ${Math.round(liq / 1000)}K，撑不起一个交易所盘口` });
      if (age != null && age < 3) out.push({ k: 'young', why: `开池才 ${age.toFixed(1)} 天。9 个毕业生开池到上架的中位数是 34 天` });
      return { blocks: out, turn };
    }
    const climbable2 = shown.filter(t => t.kind !== 'stock');
    const scored = climbable2.map(t => {
      const g = gateOf(t);
      const { blocks, turn } = hardBlocks(t);
      const b = boardMap.get(t.address) || {};
      const raw = { liq: t.liq || 0, vol24h: t.vol24h || 0, mcap: b.mcap ?? null, ageD: ageDays(t), holders: null, ct: null };
      return { t, gate: g, blocks, turn, raw,
        alpha: { liq: alphaPct.liq(raw.liq), mcap: alphaPct.mcap(raw.mcap), vol: alphaPct.vol(raw.vol24h) } };
    });
    const candidates2 = scored
      .filter(x => !x.blocks.length && !(x.t.reached.bnPerp || x.t.reached.bnSpot || x.t.reached.kr))
      .sort((a, b) => (b.raw.mcap || 0) - (a.raw.mcap || 0))
      .slice(0, 50)
      .map(x => ({ symbol: x.t.symbol, address: x.t.address, kind: x.t.kind, gate: x.gate, next: NEXT_OF(x.t),
        vol24h: x.t.vol24h || 0, liq: x.t.liq || 0, turn: x.turn, raw: x.raw, alphaPct: x.alpha,
        // Aster 把门槛写在 AOS-2 里了：流通市值 ≥ $1000 万，而且要求先在币安 Alpha 或 Tier 2 上市。
        // 这是公布的规则，不用再统计反推 —— 直接标出来它过没过。
        asterRule: { mcapOk: x.raw.mcap != null ? x.raw.mcap >= 1e7 : null, prereqOk: !!(x.t.reached.bnAlpha) },
        already: ['aster', 'hl', 'bnAlpha'].filter(k => x.t.reached[k]) }));
    const ruledOut = scored
      .filter(x => x.blocks.length && (x.t.vol24h || 0) >= 500000)
      .sort((a, b) => (b.t.vol24h || 0) - (a.t.vol24h || 0))
      .slice(0, 8)
      .map(x => ({ symbol: x.t.symbol, vol24h: x.t.vol24h || 0, liq: x.t.liq || 0, why: x.blocks[0].why, all: x.blocks.map(b => b.k) }));
    // Alpha→CEX 这道门的时间事实：本链的币全是 9 月初才上 Alpha 的
    const alphaRh = alphaRows.filter(x => /robin/i.test(x.chainName || ''))
      .map(x => ({ symbol: x.symbol, at: +x.listingTime || null, score: +x.score || null, cex: !!x.listingCex,
        liq: +x.liquidity || null, holders: +x.holders || null, mcap: +x.marketCap || null }))
      .sort((a, b) => (b.at || 0) - (a.at || 0));
    const alphaAgeConv = (function () {
      const withAt = alphaPop.filter(x => x.at);
      const bucket = (lo, hi) => { const g = withAt.filter(x => { const d = (Date.now() - x.at) / 86400000; return d >= lo && d < hi; }); return { n: g.length, cex: g.filter(x => x.cex).length }; };
      return { d30: bucket(0, 30), d90: bucket(30, 90), d180: bucket(90, 180), older: bucket(180, 1e9) };
    })();
    const partialReasons = [];
    if (poolsThin) addReason(partialReasons, 'pool_pages', 'insufficient_pool_coverage', { ok: okPages, want: wantPages });
    if (down.includes('stocks')) addReason(partialReasons, 'stocks', 'rhchain_tokens_unavailable');
    if (down.includes('aster')) addReason(partialReasons, 'aster', 'listing_feed_unavailable');
    if (down.includes('bnAlpha')) addReason(partialReasons, 'bnAlpha', 'listing_feed_unavailable');
    if (down.includes('bnPerp')) addReason(partialReasons, 'bnPerp', 'listing_feed_unavailable');
    if (down.includes('bnSpot')) addReason(partialReasons, 'bnSpot', 'listing_feed_unavailable');
    if (down.includes('rhQuoted')) addReason(partialReasons, 'robinhood', 'listing_feed_unavailable');
    if (onchainPrice.size < Math.max(6, Math.ceil(suspects.length * 0.5))) {
      addReason(partialReasons, 'onchain_price', 'low_price_coverage', { covered: onchainPrice.size, suspects: suspects.length });
    }
    const data = {
      ok: true, ts: Date.now(), scope: 'robinhood-chain',
      rungs,
      funnel,
      kinds: {
        stock: count(t => t.kind === 'stock'), paired: count(t => t.kind === 'paired'),
        meme: count(t => t.kind === 'meme'), eco: count(t => t.kind === 'eco'), mirror: count(t => t.kind === 'mirror'),
      },
      tokens: shown,
      coverage: { active: shown.length, universe: tokens.length },
      candidates: candidates2,
      ruledOut,
      gates: GATES,
      venueRules: VENUE_RULES,
      listingHistory: LISTING_HISTORY,
      alphaRef: { n: alphaPop.length, rhOnAlpha: alphaRh, ageConversion: alphaAgeConv,
        pct: { liq: [53700, 220600, 837400], holders: [6300, 19800, 53700], mcap: [457100, 5.62e6, 25.4e6] } },
      advancedFeed,
      recentDays,
      signals: { board: boardMap.size, scoredOnClient: ['holders', 'ct'] },
      venues: { hl: hl.size, kr: kr.size, usdKrw: usdKrw || null },
      progress: {
        newlyAdvanced: advanced,
        highVolumeLowProgress: stalled,
        collisionRisk: collision,
      },
      quality: {
        coverage: {
          active: shown.length,
          universe: tokens.length,
          volKnown: count(t => (t.vol24h || 0) > 0),
          liqKnown: count(t => (t.liq || 0) > 0),
        },
        sourceMix: {
          identity: 'rh_db + rhchain(cg_index)',
          volume24h: 'coingecko|dexscreener|geckoterminal',
          liquidity: 'dexscreener|geckoterminal',
          onchainPrice: 'dexscreener>geckoterminal',
          listings: 'asterdex|binance|robinhood',
        },
        partialReasons,
        stale: { isStale: false },
      },
      // 一个硬事实：币安支持充提的 191 条网络里没有 Robinhood 链，本链的币在币安根本无法充提。
      bnHasRhNetwork,
      // 核实用到的三组报价各拿到多少 —— 上游限流时这些会掉到 0，页面据此把对应台阶标成「判不了」，
      // 而不是显示一个看起来像真的 0。
      verify: { suspects: suspects.length, onchain: onchainPrice.size, aster: asterPrice.size, robinhood: rhPrice.size },
      dbAt: RH_DB.generatedAt,
      down,
      poolPages: { ok: okPages, want: wantPages },
    };
    setCache(res, data.down.length ? 120 : 900, data.down.length ? 1800 : 86400);
    return res.status(200).json(data);
  } catch (e) {
    setCache(res, 30, 60);
    return res.status(200).json({
      ok: false, error: e.message, ts: Date.now(),
      quality: {
        coverage: {},
        sourceMix: {},
        partialReasons: [{ scope: 'ladder', reason: 'all_sources_unavailable', message: String(e.message || e) }],
        stale: { isStale: false, at: Date.now() },
      },
    });
  }
}
