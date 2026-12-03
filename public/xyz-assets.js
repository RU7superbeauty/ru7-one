// trade.xyz (Hyperliquid HIP-3) 传统资产合约的分类表。index.html 和 hyperliquid.html 共用。
//
// 用精确匹配，不用前缀正则。原来 hyperliquid.html 的正则没有结尾锚点，导致 /^(KO)/ 把 KORU
// (韩国3倍多ETF) 判成可乐、/^(NOK)/ 把诺基亚判成挪威克朗、/^(KO)/ 之外还有 /^(LI)/ 命中
// LITE、/^(PLT)/ 差点命中 PLTR。上游 meta.universe 不含任何分类字段，只能本地维护。
//
// trade.xyz 是拍卖制上新，每周都有新市场，所以表一定会滞后 —— 靠 xyzClassify 的杠杆兜底
// 兜住新增的个股，兜不住的落到"其他"，不要假装认识。

(function () {
  const CAT_LABEL = { index: '指数', stock: '股票', commodity: '商品', forex: '外汇', other: '其他' };
  const CAT_COLOR = { index: 'var(--mint)', stock: 'var(--yellow)', commodity: 'var(--orange)', forex: '#a78bfa', other: 'var(--text3)' };

  const A = {
    // ── 指数 / ETF ──
    SP500: ['index', '标普500'], XYZ100: ['index', 'XYZ100指数'], NIFTY: ['index', '印度Nifty50'],
    IBOV: ['index', '巴西IBOV'], JP225: ['index', '日经225'], KR200: ['index', '韩国200'],
    VIX: ['index', '恐慌指数'], VOL: ['index', '波动率'],
    EWY: ['index', '韩国ETF'], EWJ: ['index', '日本ETF'], EWT: ['index', '台湾ETF'], EWZ: ['index', '巴西ETF'],
    KORU: ['index', '韩国3倍多ETF'], SMH: ['index', '半导体ETF'], SOXL: ['index', '半导体3倍多ETF'],
    XLE: ['index', '能源ETF'], MAGS: ['index', '美股七雄ETF'], URNM: ['index', '铀矿ETF'],
    LYTE: ['index', '算力ETF'], NCLD: ['index', '云算力ETF'],

    // ── 大宗商品 ──
    GOLD: ['commodity', '黄金'], SILVER: ['commodity', '白银'], PLATINUM: ['commodity', '铂金'],
    PALLADIUM: ['commodity', '钯金'], COPPER: ['commodity', '铜'], ALUMINIUM: ['commodity', '铝'],
    URANIUM: ['commodity', '铀'], CL: ['commodity', 'WTI原油'], BRENTOIL: ['commodity', '布伦特原油'],
    NATGAS: ['commodity', '天然气'], TTF: ['commodity', '欧洲天然气'],
    CORN: ['commodity', '玉米'], WHEAT: ['commodity', '小麦'],
    DRAM: ['commodity', '内存现货价'], H100: ['commodity', 'H100算力价'],

    // ── 外汇 ──
    EUR: ['forex', '欧元/美元'], JPY: ['forex', '美元/日元'], GBP: ['forex', '英镑/美元'],
    KRW: ['forex', '美元/韩元'], DXY: ['forex', '美元指数'],

    // ── 美股 ──
    AAPL: ['stock', 'Apple'], AMD: ['stock', 'AMD'], AMZN: ['stock', 'Amazon'], AVGO: ['stock', 'Broadcom'],
    AMAT: ['stock', '应用材料'], AAOI: ['stock', 'Applied Opto'], ARM: ['stock', 'Arm'], ASML: ['stock', 'ASML'],
    BE: ['stock', 'Bloom Energy'], BB: ['stock', '黑莓'], BX: ['stock', '黑石'],
    COIN: ['stock', 'Coinbase'], COST: ['stock', 'Costco'], CRCL: ['stock', 'Circle'],
    CRWD: ['stock', 'CrowdStrike'], CRWV: ['stock', 'CoreWeave'], DELL: ['stock', '戴尔'],
    DKNG: ['stock', 'DraftKings'], EBAY: ['stock', 'eBay'], GEV: ['stock', 'GE Vernova'],
    GME: ['stock', 'GameStop'], GOOGL: ['stock', 'Google'], HIMS: ['stock', 'Hims'],
    HOOD: ['stock', 'Robinhood'], IBM: ['stock', 'IBM'], INTC: ['stock', 'Intel'], IREN: ['stock', 'IREN'],
    LITE: ['stock', 'Lumentum'], LLY: ['stock', '礼来'], META: ['stock', 'Meta'], MRNA: ['stock', 'Moderna'],
    MRVL: ['stock', 'Marvell'], MSFT: ['stock', 'Microsoft'], MSTR: ['stock', 'MicroStrategy'],
    MU: ['stock', '美光'], NBIS: ['stock', 'Nebius'], NET: ['stock', 'Cloudflare'], NFLX: ['stock', 'Netflix'],
    NOK: ['stock', '诺基亚'], NOW: ['stock', 'ServiceNow'], NVDA: ['stock', '英伟达'], ORCL: ['stock', 'Oracle'],
    PLTR: ['stock', 'Palantir'], QCOM: ['stock', '高通'], RDDT: ['stock', 'Reddit'], RIVN: ['stock', 'Rivian'],
    RKLB: ['stock', 'Rocket Lab'], SNDK: ['stock', 'SanDisk'], TSLA: ['stock', 'Tesla'],
    USAR: ['stock', 'USA稀土'], WDC: ['stock', '西部数据'], ZM: ['stock', 'Zoom'],

    // ── 亚洲股 ──
    BABA: ['stock', '阿里巴巴'], TSM: ['stock', '台积电'], SKHX: ['stock', 'SK海力士'], SKHY: ['stock', 'SK海力士'],
    SMSN: ['stock', '三星'], SOFTBANK: ['stock', '软银'], HYUNDAI: ['stock', '现代'], KIOXIA: ['stock', '铠侠'],
    IBIDEN: ['stock', '揖斐电'], GIGADEV: ['stock', '兆易创新'], CXMT: ['stock', '长鑫存储'],

    // ── pre-IPO ──
    SPCX: ['stock', 'SpaceX (pre-IPO)'], CBRS: ['stock', 'Cerebras (pre-IPO)'],
    UNITREE: ['stock', '宇树科技 (pre-IPO)'], MINIMAX: ['stock', 'MiniMax (pre-IPO)'],
    ZHIPU: ['stock', '智谱AI (pre-IPO)'],
  };

  // trade.xyz 上单一个股的最大杠杆统一是 10x，指数/ETF/外汇/商品都在 20x 以上。
  // 拿它兜底新上线的个股，但标记 inferred，界面上要显示成推断而不是确定。
  function xyzClassify(name, maxLeverage) {
    const sym = String(name || '').replace(/^xyz:/i, '').toUpperCase();
    const hit = A[sym];
    if (hit) return { cat: hit[0], label: hit[1], inferred: false };
    if (+maxLeverage === 10) return { cat: 'stock', label: sym, inferred: true };
    return { cat: 'other', label: sym, inferred: false };
  }

  window.XYZ_ASSETS = A;
  window.XYZ_CAT_LABEL = CAT_LABEL;
  window.XYZ_CAT_COLOR = CAT_COLOR;
  window.xyzClassify = xyzClassify;
})();
