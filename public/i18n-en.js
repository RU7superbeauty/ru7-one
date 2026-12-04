/* ru7.one — English layer for the copy that lives inside the render functions
   (card titles, hints, table headers, badges, toasts) instead of in I18N.
   The Chinese stays the source of truth: we translate the rendered DOM and keep
   each original around, so switching back to 中文 is a restore rather than a
   re-render. Cards re-render every 60s, so a MutationObserver re-applies the
   pass to whatever comes back. */
(function () {
  'use strict';

  // Whole-string matches (text nodes + title / placeholder / aria-label).
  var EXACT = {
    // ── /lp — LP market making ──
    'LP 做市': 'LP Market Making',
    '给交易对提供流动性、赚手续费的那门生意': 'Providing liquidity to a trading pair and collecting the fees',
    '查钱包': 'Check a wallet',
    '某个地址做市是赚是亏': 'is this address up or down on market making',
    '找池子': 'Find a pool',
    '哪些池子的手续费是真收到的': 'which pools actually paid their fees',
    '跟聪明钱': 'Follow the smart money',
    '谁在做市上持续赚钱': 'who keeps making money doing this',
    '看它每个仓位价格跑没跑出区间、手续费收了多少、被无常损失吃掉多少': 'For every position: whether the price has drifted out of range, what it collected in fees, and what impermanent loss took back',
    '查询': 'Look up',
    '粘贴钱包地址 0x…（回车查询）': 'Paste a wallet address 0x… (Enter to run)',
    '已存地址': 'Saved',
    '移除': 'Remove',
    '每个仓位': 'Positions',
    '收到的手续费': 'Fees collected',
    '无常损失': 'Impermanent loss',
    '其他收益': 'Other income',
    '真正赚到的钱': 'What it actually made',
    '相对什么都不做、直接拿着两个币': 'versus doing nothing and just holding the two tokens',
    '激励代币、复投等': 'incentive tokens, compounding',
    '正在做市的钱': 'Capital in the market',
    '价格还在区间内': 'Price still in range',
    '做了多久': 'Running for',
    '按资金加权的年化': 'annualised, capital-weighted',
    '池子': 'Pool',
    '价格区间': 'Price range',
    '规模': 'Size',
    '收到手续费': 'Fees collected',
    '真正赚到': 'Actually made',
    '持仓': 'Age',
    '全区间': 'full range',
    '已关闭': 'closed',
    '还开着': 'Open',
    '跑出区间': 'Out of range',
    '不如直接持币': 'Behind holding',
    '全部': 'All',
    '没有符合该筛选的仓位': 'Nothing matches that filter',
    '只看这些': 'Show them',
    '这些池子里正在做市的钱，实际收到了多少手续费': 'What the capital making markets in these pools has actually collected',
    '主流币对': 'Blue-chip pairs',
    '链 / 交易所': 'Chain / DEX',
    '仓位数': 'Positions',
    '样本内资金': 'Sampled capital',
    '手续费年化': 'Fee APR',
    '真实收益': 'Net return',
    '中位持仓': 'Median age',
    '迷因': 'Meme',
    '本轮采样没有符合条件的池子': 'No pool in this sample met the criteria',
    '点任意一行，直接查这个地址的每个仓位': 'Click any row to open that address',
    '做主流币对': 'Blue-chip LPs',
    '做迷因币': 'Meme-coin LPs',
    '地址': 'Address',
    '类型': 'Type',
    '主要池子': 'Main pools',
    '迷因币': 'Meme coins',
    '本轮采样没有符合条件的地址': 'No address in this sample met the criteria',
    '同类工具': 'Other tools like this',
    '本页数据来自 revert 的公开接口，真要动手操作还是回原站': 'This page runs on revert’s public API — go back to the source sites to actually do anything',
    '仓位分析 · 无常损失': 'Position analytics · impermanent loss',
    '已接入本页': 'Powering this page',
    '聪明钱包追踪 · 复制建仓': 'Smart-money tracking · copy positions',
    '榜单能力已自建': 'Leaderboard rebuilt here',
    '全链池子扫描 · 高阶策略': 'Cross-chain pool scanner · advanced strategies',
    '接口需鉴权 · 未接入': 'API needs auth · not integrated',
    '车头与巨鲸情报 · 防 rug': 'Caller & whale intel · rug avoidance',
    '后端需登录 · 只能跳转': 'Backend needs login · link only',
    '地址格式不对，需要完整的 42 位 0x 地址': 'That is not a valid address — a full 42-character 0x address is required',
    'revert 没有收录这个地址的做市仓位。它可能从没做过市，或者只用了 revert 没覆盖的交易所。': 'revert has not indexed any market-making position for this address. It may never have provided liquidity, or only on venues revert does not cover.',
    '仓位过多，只显示规模最大的 300 个。': 'Too many positions — showing the 300 largest.',

    // ── status / loading ──
    '加载中': 'Loading',
    '加载中...': 'Loading...',
    '刷新中...': 'Refreshing...',
    '实时': 'Live',
    '数据延迟': 'Data lag',
    '数据异常': 'Feed error',
    '所有数据正常': 'All feeds healthy',
    '暂无数据': 'No data',
    '无数据': 'No data',
    '无结果': 'No results',

    // ── top bar / mobile nav (the mobile nav is parsed after applyLangUI runs,
    //    so setTxt() never reaches it) ──
    '市场': 'Market',
    '信号': 'Signals',
    '宏观': 'Macro',
    '主导航': 'Main navigation',
    '通知设置': 'Notification settings',
    '切换到夜间': 'Switch to dark',
    '切换到日间': 'Switch to light',
    '点击查看数据状态详情': 'Click for feed status detail',

    // ── data-source strip ──
    '合约/现货': 'Perp/Spot',
    '恐贪': 'F&G',
    '净流': 'Net flow',
    '韩所': 'Korea',

    // ── macro strip ──
    '恐贪指数': 'Fear & Greed',
    'BTC 资金费率': 'BTC Funding',
    '合约总成交 24h': 'Perp Volume 24h',
    'USDT 永续 · 仅加密': 'USDT perps · crypto only',
    'BTC 合约成交占比': 'BTC Volume Share',
    '占加密合约成交量': 'of crypto perp volume',
    '多付空': 'Longs pay shorts',
    '空付多': 'Shorts pay longs',
    '中性': 'Neutral',
    '极度恐惧': 'Extreme Fear',
    '恐惧': 'Fear',
    '偏恐惧': 'Mild Fear',
    '贪婪': 'Greed',
    '高度贪婪': 'High Greed',
    '极度贪婪': 'Extreme Greed',

    // ── market section toggles ──
    '合约': 'Perps',
    '衍生品': 'Derivatives',

    // ── Alpha ──
    'Alpha 数据': 'Alpha Data',
    '数据来源: Binance Alpha API': 'Source: Binance Alpha API',
    'Binance Alpha 异动代币': 'Binance Alpha Movers',
    '换手 = 24h成交额/流通市值，橙色 >100% 表示资金反复进出 · 积分倍数 / 空投 / TGE 状态来自 Alpha API · 点表头排序':
      'Turnover = 24h volume / circulating market cap; orange >100% means money cycling in and out · points multiplier / airdrop / TGE status from the Alpha API · click a header to sort',
    '搜索...': 'Search...',
    'Alpha 观察区': 'Alpha Crossover',
    'Alpha 代币同时出现在 Binance 合约/现货的进度 · A=Alpha F=合约 S=现货':
      'How far Alpha tokens have moved onto Binance perps/spot · A=Alpha F=Perp S=Spot',
    'Alpha 成交 Top 20': 'Alpha Volume Top 20',
    'Alpha 代币 24h 成交额排行': 'Alpha tokens by 24h volume',
    'Alpha 热力图': 'Alpha Heatmap',
    '面积 = 成交额 · 颜色 = 24h涨跌': 'Area = volume · color = 24h change',
    '空投': 'Airdrop',
    '已毕业': 'Graduated',
    '待上现货': 'Pending spot',
    '仅现货': 'Spot only',

    // ── table headers ──
    '币种': 'Symbol',
    '成交量': 'Volume',
    '换手': 'Turnover',
    '市值': 'Mkt Cap',
    '积分/空投': 'Points/Airdrop',
    '进度': 'Progress',
    '费率': 'Funding',

    // ── Korean exchanges ──
    '韩所数据': 'Korean Exchanges',
    'Upbit · Bithumb KRW 对标 Binance': 'Upbit · Bithumb KRW vs Binance',
    '韩所候补': 'Korea Pipeline',
    '韩溢价': 'Kimchi Premium',
    '有 BN 合约但还没上 Upbit / Bithumb 的币（24h Vol > $1M）':
      'Coins with Binance perps not yet listed on Upbit / Bithumb (24h vol > $1M)',
    '韩所大涨跌': 'Korea Movers',
    'BN + 韩所双上市 · 24h 涨跌幅超过 3%': 'Listed on Binance and a Korean exchange · 24h move over 3%',
    '韩所 API 未返回数据，等待下次刷新...': 'Korean exchange API returned nothing, waiting for the next refresh...',
    '无 |24h%| > 3% 的双市场异动': 'No dual-listed name moving more than 3% in 24h',
    '新上韩所!': 'New Korean listing!',
    '韩所新上币': 'New Korean listing',

    // ── futures ──
    '合约数据': 'Futures Data',
    '数据来源: Binance Futures USDT永续': 'Source: Binance Futures USDT perps',
    '资金费率异常': 'Funding Rate Extremes',
    '费率 > 0 = 多头付空头（做多拥挤），< 0 = 空头付多头（做空拥挤）':
      'Rate > 0 = longs pay shorts (crowded long), < 0 = shorts pay longs (crowded short)',
    '多头拥挤 TOP 25 — 费率为正，做多成本高': 'Crowded longs TOP 25 — positive funding, longs pay to hold',
    '空头拥挤 TOP 25 — 费率为负，做空成本高': 'Crowded shorts TOP 25 — negative funding, shorts pay to hold',
    '合约涨幅 Top 20': 'Perp Gainers Top 20',
    '24h USDT永续 涨幅排行（排除BTC/ETH）· 百分数 = 24h 区间位置，绿≥80% 收在高位、红≤20% 冲高回落':
      '24h USDT perp gainers (BTC/ETH excluded) · % = position in the 24h range, green ≥80% holding near the high, red ≤20% faded off the high',
    '合约交易额 Top 20': 'Perp Volume Top 20',
    '24h USDT永续 成交额（USDT）排行 · 百分数 = 24h 区间位置，绿≥80% 收在高位、红≤20% 收在低位':
      '24h USDT perp volume (USDT) ranking · % = position in the 24h range, green ≥80% near the high, red ≤20% near the low',
    '放量不涨 · 蓄势': 'Volume Up, Price Flat · Accumulation',
    '当前无放量滞涨标的': 'No volume-up / price-flat names right now',
    '代币化股票 · 商品 Top 15': 'Tokenized Stocks · Commodities Top 15',
    '已从加密排行榜剔除，单独在此列出 · 按 24h 成交额':
      'Removed from the crypto rankings and listed separately · by 24h volume',
    'OI 增加 Top 15': 'OI Gainers Top 15',
    '大涨': 'Gainers',
    '大跌': 'Losers',
    'OI 减少 Top 15': 'OI Decliners Top 15',
    '主动买入净额 Top 15': 'Taker Buy Net Top 15',
    '主动卖出净额 Top 15': 'Taker Sell Net Top 15',
    '合约 Taker 主动买 − 主动卖，非交易所资金流 · 近 24h（4h×6 滚动）':
      'Perp taker buys − taker sells, not exchange flows · last 24h (4h × 6 rolling)',
    '合约 Taker 主动卖 − 主动买，非交易所资金流 · 近 24h（4h×6 滚动）':
      'Perp taker sells − taker buys, not exchange flows · last 24h (4h × 6 rolling)',
    '近 24h': 'Last 24h',
    '24h 区间位置：0%=最低价 100%=最高价': 'Position in the 24h range: 0% = the low, 100% = the high',

    // ── tokenized stock / commodity tags ──
    '股': 'Stock',
    '港股': 'HK',
    '韩股': 'KR',
    'A股': 'A-share',
    '商品': 'Cmdty',
    '指数': 'Index',
    '盘前': 'Pre-mkt',

    // ── derivatives (Coinglass) ──
    '衍生品数据': 'Derivatives Data',
    '爆仓 · 跨所费率': 'Liquidations · Cross-Exchange Funding',
    '爆仓/跨所费率: Coinglass (Binance 口径) · 聚合 OI: Binance Futures':
      'Liquidations / cross-exchange funding: Coinglass (Binance basis) · aggregate OI: Binance Futures',
    '爆仓分布': 'Liquidations',
    'Coinglass · Binance 口径 24h 爆仓 · 绿=多头爆仓 · 红=空头爆仓':
      'Coinglass · 24h liquidations, Binance basis · green = longs liquidated · red = shorts liquidated',
    '24h 爆仓 TOP 币种': 'Top liquidated coins, 24h',
    '合约持仓 OI Top 20': 'Open Interest Top 20',
    'Binance Futures 合约持仓总量排行 · 24h 价格变化': 'Binance Futures open interest ranking · 24h price change',
    'BTC OI 交易所分布': 'BTC OI by Exchange',
    'BTC 合约持仓在各交易所的分布 · 占比 · 24h 变化': 'BTC open interest by exchange · share · 24h change',
    '跨所费率对比': 'Funding Across Exchanges',
    '同一币种不同交易所实时资金费率': 'Live funding for the same coin across exchanges',
    '同一币种不同交易所实时资金费率 · 已统一折算到 8h 口径（Hyperliquid 每 1h 结算、Binance 部分币 4h，角标为原始周期） · Δ = 跨所最大价差':
      'Live funding for the same coin across exchanges · normalized to an 8h basis (Hyperliquid settles hourly, some Binance pairs every 4h; superscript = native interval) · Δ = widest cross-exchange spread',
    'Alpha 待上合约': 'Alpha · Not Yet on Binance Futures',
    '还没上 Binance 合约的 Alpha 代币 · 按 Alpha 24h 成交额排 · 已上 Bybit / OKX / Hyperliquid / Aster / Bitget 永续的标出来（同名撞名用价格对照剔除，偏差 8% 内才算）· 换手 = 成交额/市值':
      'Alpha tokens without a Binance perp yet · ranked by Alpha 24h turnover · tagged when a perp already trades on Bybit / OKX / Hyperliquid / Aster / Bitget (ticker collisions filtered by price, within 8%) · turnover = volume / market cap',
    'Alpha 成交额': 'Alpha volume', '其他所合约': 'Perps elsewhere', '市值': 'Mkt cap',
    '多空比 · 大户持仓': 'Long/Short Ratio · Top Traders',
    'Binance 成交额前 20 币 · 1h 口径 · 多空比 >1 = 多头占优 · 大户 = 保证金余额前 20% 账户 · 「大户持仓」按名义价值，最接近主力方向':
      'Top 20 Binance pairs by turnover · 1h basis · ratio > 1 = longs dominate · top traders = top 20% by margin balance · "position" ratio is by notional, the closest read on where size sits',
    '按大户持仓': 'By top-trader position', '按散户': 'By retail', '按 Taker': 'By taker', '大户 vs 散户': 'Top vs retail',
    '大户持仓': 'Top position', '大户账户': 'Top accounts', '散户账户': 'All accounts', 'Taker 买/卖': 'Taker buy/sell', '大户−散户': 'Top − retail',
    '每格 = 多空比 · 多头占比 · 24h 变化 · 24h 走势（横线 = 1）。「大户−散户」为正且扩大 = 大户比散户更偏多（散户追空时大户在接多）。':
      'Each cell = ratio · long share · 24h change · 24h trend (line = 1). "Top − retail" positive and widening = top traders are longer than retail (retail chasing shorts while size buys).',
    'OI · 资金费率 30 天': 'OI · Funding, 30 days',
    'Binance USDT 永续 · 4h 粒度 · 上图 OI 名义价值（面积）叠加价格（线），OI 涨价不涨 = 对手盘在加仓 · 下图每期结算费率':
      'Binance USDT perps · 4h bars · top: OI notional (area) over price (line); OI up with flat price = the other side is adding · bottom: funding per settlement',
    '爆仓地图 · 估算': 'Liquidation Map · Estimate',
    'Binance 近 21 天逐小时 OI 增量 × 常见杠杆档推算存量仓位的爆仓价 · 青=现价下方多单 · 橙=现价上方空单 · 模型估算非精确账本 · ':
      'Hourly Binance OI increments over ~21 days × common leverage tiers → liquidation prices of surviving positions · cyan = longs below spot · orange = shorts above spot · a model, not a ledger · ',
    'Hyperliquid 实仓版 →': 'Hyperliquid, real positions →',
    '其他币': 'Other', '现价': 'Spot', '下方 5% / 10% 多单': 'Longs within −5% / −10%', '上方 5% / 10% 空单': 'Shorts within +5% / +10%',

    // ── search / watchlist / toasts ──
    '股票/商品': 'Stock/Cmdty',
    '现货': 'Spot',
    '仅链上': 'On-chain only',
    '成交额': 'Volume',
    '资金费率': 'Funding',
    '已切换自选': 'Watchlist updated',
    '★ 自选': '★ Watch',
    '自选': 'Watchlist',
    '导出CSV': 'Export CSV',
    '浏览器不支持通知': 'Notifications not supported',
    '通知已关闭（刷新重置）': 'Notifications off (resets on reload)',
    '通知已开启': 'Notifications on',
    '通知被拒绝': 'Notifications blocked',
    '点击表格中的 ★ 添加自选（数据存在浏览器本地，无需登录）': 'Click ★ in table rows to add symbols to watchlist (stored in your browser, no login required)',

    // ── price alert modal ──
    '设置价格提醒': 'Set Price Alert',
    '方向': 'Direction',
    '涨到 ≥': 'Rises to ≥',
    '跌到 ≤': 'Falls to ≤',
    '目标价': 'Target price',
    '取消': 'Cancel',
    '确认': 'Confirm',
    '请填写完整': 'Fill in every field',
    '无活跃提醒': 'No active alerts',
    '价格提醒': 'Price alert',

    // ── ETF flow badges ──
    '流入': 'Inflow',
    '流出': 'Outflow',
    '净流入': 'Net inflow',
    '净流出': 'Net outflow',

    // ── welcome modal ──
    'RU7 Dashboard': 'RU7 Dashboard',
    '开始探索 →': 'Start exploring →',
    '已复制!': 'Copied!',
    '点击复制': 'Click to copy',

    // ── common nav / actions (multi-page) ──
    '返回': 'Back',
    '返回首页': 'Back Home',
    '返回交易日记': 'Back to Journal',
    '查询': 'Search',
    '搜索': 'Search',
    '刷新': 'Refresh',
    '全市场': 'All Markets',
    '市场概览': 'Market Overview',
    '传统资产': 'Traditional Assets',
    '鲸鱼情报': 'Whale Intel',
    '深度分析': 'Deep Analysis',
    '全市场行情': 'Market Quotes',
    '链上资金流': 'On-chain Flow',
    '资金费率历史': 'Funding History',
    '聪明钱动向': 'Smart Money Flow',
    '套利机会': 'Arbitrage Opportunities',
    '跨所费率对比': 'Cross-Exchange Funding',
    '加载爆仓数据...': 'Loading liquidation data...',
    '加载资金流数据...': 'Loading flow data...',
    '加载费率历史...': 'Loading funding history...',
    '加载聪明钱数据...': 'Loading smart-money data...',
    '加载跨所数据...': 'Loading cross-exchange data...',
    '加载行情...': 'Loading market quotes...',
    '切换到此 tab 自动拉取...': 'Switch to this tab to auto-load...',
    '切换到此 tab 自动拉取排行榜...': 'Switch to this tab to auto-load rankings...',
    '需要先加载巨鲸数据...': 'Load whale data first...',

    // ── hyper page ──
    'Hyperliquid 数据仪表板': 'Hyperliquid Dashboard',
    '市场概览 · 传统资产 · 鲸鱼情报 · 深度分析': 'Market Overview · Traditional Assets · Whale Intel · Deep Analysis',
    '全市场持仓量 (OI)': 'Total Market OI',
    '平均资金费 / 8H': 'Average Funding / 8H',
    '市场涨跌': 'Market Breadth',
    '涨跌排行榜': 'Price Change Ranking',
    '资金费极值': 'Funding Extremes',
    '涨跌幅': 'Price Change',
    '全市场': 'All Markets',
    '大宗商品': 'Commodities',
    '全市场行情': 'All-Market Quotes',
    'OI 变化': 'OI Change',
    '成交量变化': 'Volume Change',
    '输入币种...': 'Enter symbol...',
    '价差↓': 'Spread↓',
    'HL费率': 'HL Funding',
    '连接失败': 'Connection failed',
    'API 连接失败': 'API connection failed',
    '格式异常': 'Invalid format',
    '口径切换中...': 'Switching scope...',
    '等待大额成交数据加载...': 'Waiting for large-trade data...',
    '该分类暂无合约': 'No contracts in this category',
    '行情数据未加载': 'Market data not loaded',
    'Top30持仓: 等待数据': 'Top30 positions: waiting for data',
    '全样本多空: 等待数据': 'Full-sample L/S: waiting for data',
    '买入': 'Buy',
    '卖出': 'Sell',
    '大户持仓排行（多空分榜）': 'Whale Positions Ranking (Long/Short Split)',
    '高杠杆 TOP100': 'High Leverage TOP100',
    '多头持仓 TOP100（按仓位）': 'Long Positions TOP100 (by size)',
    '空头持仓 TOP100（按仓位）': 'Short Positions TOP100 (by size)',
    '浮盈 TOP50': 'Top 50 Unrealized PnL',
    '浮亏 TOP50': 'Top 50 Unrealized Loss',
    '鲸鱼情报（Top200地址样本）': 'Whale Intel (Top-200 Address Sample)',
    '巨鲸变动（2h）': 'Whale Trades (2h)',
    '多空对比（全样本）': 'Long/Short Comparison (full sample)',
    '巨鲸持仓 Top30': 'Whale Positions Top 30',
    '加载巨鲸变动...': 'Loading whale trades...',
    '等待持仓数据...': 'Waiting for position data...',
    '大额成交': 'Large Trades',
    '拉取大额成交...': 'Loading large trades...',
    '传统资产合约': 'Traditional Asset Contracts',
    '加载 XYZ 传统资产...': 'Loading XYZ traditional assets...',
    '爆仓热力图（估算 + 样本实仓）': 'Liquidation Heatmap (model + sampled real positions)',
    '非全市场精确分布': 'Not an exact full-market distribution',
    'OI变化追踪': 'OI Flow Tracking',
    '排行榜 TOP 交易员': 'Top Trader Leaderboard',
    '多空汇总': 'Long/Short Summary',
    '持仓明细': 'Position Details',
    '加载中...': 'Loading...',
    '加载中': 'Loading',
    'LOADING 计算中...': 'LOADING calculating...',
    '计算中...': 'Calculating...',

    // ── holders page ──
    '链上分析': 'On-chain Analysis',
    '代币供应分布 · 鲸鱼持仓 · 链上数据入口': 'Token supply distribution · whale holdings · on-chain entry points',
    '输入代币名称或合约地址 (如 bitcoin, uniswap, 0x...)': 'Enter token name or contract (e.g. bitcoin, uniswap, 0x...)',
    '输入代币名称查看供应分布、市值数据、链上分析入口': 'Search a token to view supply distribution, market metrics, and on-chain links',
    'Alpha 综合热门': 'Alpha Highlights',
    'DEX 链上活动': 'DEX On-chain Activity',
    '供应分布': 'Supply Distribution',
    '流通: --': 'Circulating: --',
    '锁仓/未流通: --': 'Locked / Non-circulating: --',
    '市场指标': 'Market Metrics',
    '链上深度分析': 'Deep On-chain Links',
    '持仓分布': 'Holder Distribution',
    '交易日记': 'Trading Journal',
    '链上数据 · 持仓分析 · Binance Alpha': 'On-chain data · holder analysis · Binance Alpha',
    '数据状态': 'Data status',
    '连接状态': 'Connection status',

    // ── polymarket page ──
    '预测市场': 'Prediction Markets',
    'Polymarket 预测市场': 'Polymarket Prediction Markets',
    '全球事件概率定价 · 热门交易 · 实时赔率': 'Global event probabilities · hot markets · live odds',
    '搜索预测市场 (如 trump, bitcoin, iran, world cup...)': 'Search prediction markets (e.g. trump, bitcoin, iran, world cup...)',
    '活跃市场 (Top 100)': 'Active Markets (Top 100)',
    '总流动性': 'Total Liquidity',
    'Polymarket 官网': 'Polymarket Website',
    '全部市场': 'All Markets',
    '排行榜': 'Leaderboard',
    '活跃': 'Active',
    '即将结束': 'Ending Soon',
    '流动性': 'Liquidity',
    '已结束': 'Ended',
    '今天': 'Today',
    '搜索:': 'Search:',
    '个结果': 'results',

    // ── stocks page ──
    '美股': 'US Equities',
    '终端': 'Terminal',
    '双视图': 'Dual View',
    '代码 / 命令 / 自然语言': 'Ticker / command / natural language',
    '市场交易时段': 'Market session',
    '自然语言选股 / 问板块 / 例：存储概念股有哪些？AVGO 和 MRVL 哪个强？': 'Natural-language screener / sector query / e.g. storage names, AVGO vs MRVL?',
    '提问': 'Ask',
    '大V 持仓蒸馏': 'KOL Portfolio Distillation',
    'Robinhood 生态': 'Robinhood Ecosystem',
    '全部页面': 'All pages',
    '美股终端': 'US Stocks Terminal',
    '宏观 · 宽度 · 板块 · 个股 F9 · AI 选股': 'Macro · breadth · sectors · F9 · AI screener',
    '代币化美股折溢价 · Robinhood Chain 活跃度 · HOOD': 'Tokenized-stock premium · Robinhood Chain activity · HOOD',
    '加密': 'Crypto',
    '合约行情 · 排行榜 · 大户持仓': 'Perps quotes · leaderboard · whale positions',
    'Polymarket 盘口 · 成交量': 'Polymarket books · volume',
    '更新日志': 'Changelog',
    '站点变更记录': 'Site change log',
    '美股终端视图': 'US terminal views',
    '导览页': 'Discovery',
    '宏观 · 宽度 · 板块 · 观察池 · 快讯': 'Macro · breadth · sectors · watchlist · news',
    '个股 F9': 'Single stock F9',
    'K 线 · 期权 GEX · 财报 · AI 研判': 'Candles · options GEX · earnings · AI take',
    '读 X 推文 · Grok 解析持仓观点': 'Reads X posts · Grok distills positions',
    '代币化美股折溢价 · 链上活跃度 · HOOD': 'Tokenized-stock premium · chain activity · HOOD',
    '站内其他页面': 'Other pages',
    '加密行情 · 信号 · 宏观': 'Crypto quotes · signals · macro',
    '合约行情 · 排行榜': 'Perps quotes · leaderboard',
    'Polymarket 盘口': 'Polymarket books',
    '持仓 · 资金流': 'Holdings · flows',
    '链上代币化美股折溢价 · 私募股权代币 · Robinhood Chain 活跃度 · HOOD': 'On-chain tokenized-stock premium · private-equity tokens · Robinhood Chain activity · HOOD',
    'Robinhood Chain 链上数据 · Blockscout / RPC · 美股实时价 Yahoo': 'Robinhood Chain on-chain data · Blockscout / RPC · live US quotes via Yahoo',
    'HOOD 母公司': 'HOOD (parent)',
    'Robinhood Chain 活跃度': 'Robinhood Chain Activity',
    'RPC 实测': 'RPC sampled',
    '代币化美股折溢价': 'Tokenized Stock Premium / Discount',
    '链上价 vs 美股实时价 · 盘后与周末链上价即市场预期': 'On-chain price vs live US quote · after hours and weekends the on-chain price is the market expectation',
    '全部': 'All',
    '溢价 >1%': 'Premium >1%',
    '折价 >1%': 'Discount >1%',
    '私募/无参照': 'Private / no reference',
    '24h 成交 Top': 'Top 24h volume',
    '其他链上资产': 'Other On-chain Assets',
    '非 Robinhood 发行 · 按链上市值': 'Not issued by Robinhood · by on-chain market cap',
    'HOOD 现价': 'HOOD price',
    '近 1 月': 'Last 1M',
    '52 周区间位置': '52-week range position',
    '深入': 'Dive in',
    'HOOD 详情 →': 'HOOD details →',
    'K 线 · 期权 · AI 研判': 'Candles · options · AI take',
    '实时吞吐（RPC 采样）': 'Live throughput (RPC sampled)',
    '近 30 日交易数': 'Tx count, last 30 days',
    '网络': 'Network',
    '代币化标的': 'Tokenized assets',
    '24h 链上成交': '24h on-chain volume',
    '平均折溢价': 'Avg premium',
    '折溢价中位数': 'Median premium',
    '今日速读': 'TODAY IN ONE READ',
    'Robinhood Chain 收入与活跃度': 'Robinhood Chain revenue & activity',
    '链自己赚多少 · 发射台赚多少 · 链上有多热': 'what the chain earns, what the launchpads earn, how busy it is',
    'DefiLlama + RPC': 'DefiLlama + RPC',
    '口径说明': 'Methodology',
    '数据来源与计算口径': 'Data sources & definitions',
    '有成交': 'Traded',
    '链上可交易的币': 'Tradeable tokens on this chain',
    '只在 Robinhood 链上发的原生币 · 多个口径各排一张榜 · 综合评分见表尾口径': 'Native tokens issued on Robinhood Chain · one board per metric · scoring defined below the table',
    '加载榜单…': 'Loading boards…',
    '链上的股票代币比真股票贵还是便宜 · 按 24h 成交额 · 点表头改排序': 'Are the tokens dearer or cheaper than the shares · by 24h volume · click a header to sort',
    '加载链上活跃度…': 'Loading chain activity…',
    '显示全部列': 'Show all columns',
    '精简列': 'Fewer columns',
    '溢价 / 折价 >1%': 'Premium / discount >1%',
    '美股报价加载中…': 'Loading US quotes…',
    '链上价': 'On-chain',
    '美股价': 'US quote',
    '折溢价': 'Prem/Disc',
    '24h 成交': '24h vol',
    '链上市值': 'On-chain mcap',
    '持有地址': 'Holders',
    '原生资产': 'Native assets',
    '持有地址中位数': 'Median holders',
    '持有地址数来自 Robinscan。链上喷射空投很便宜，地址数极高但几乎没有成交的币不代表有那么多真实持有人，这一列要和成交额一起看': 'Holder counts come from Robinscan. Spraying an airdrop on-chain is cheap, so a coin with a huge address count but almost no volume does not have that many real holders — read this column alongside volume',
    '链上原生资产': 'Chain-native assets',
    '加载链上原生资产…': 'Loading chain-native assets…',
    '只在 Robinhood 链上发的币，不含桥过来的 · 纯 Meme / 生态币 / 与股票配对 · 按 24h 成交额 · 点表头改排序': 'Issued on Robinhood Chain only, bridged coins excluded · pure memes / ecosystem / stock-paired · by 24h volume · click a header to re-sort',
    '暂无符合口径的原生资产': 'No native assets match this filter',
    '链上行情源不可用，这次没取全，稍后自动重试': 'On-chain price sources are unavailable — this did not load, retrying shortly',
    'DexScreener 不可用，这份数据来自 GeckoTerminal 的池子口径：只覆盖有活跃池的代币，名单会窄很多': 'DexScreener is unavailable, so this comes from GeckoTerminal pool data — only tokens with active pools, a much shorter list',
    'DexScreener 不可用，这份数据来自 CoinGecko：它只收录了这条链上很小一部分代币，名单会窄很多': 'DexScreener is unavailable, so this comes from CoinGecko, which indexes only a small slice of this chain — a much shorter list',
    '无参照': 'No ref',
    '代币': 'Token',
    '名称': 'Name',
    '价格': 'Price',
    '无符合条件的标的': 'No matching assets',
    '加载 HOOD…': 'Loading HOOD…',
    '加载链上活跃度…': 'Loading chain activity…',
    '加载代币化股票…': 'Loading tokenized stocks…',
    '合约': 'Contract',
    '同名但不是同一个币': 'Same ticker, different coin',
    '按合约地址核实': 'Verified by contract address',
    '按 CoinGecko 币种身份核实': 'Verified against CoinGecko coin identity',
    '按代币符号 + 币种全名核实': 'Verified on ticker + full coin name',
    // ── 上币阶梯改成只看 Robinhood 链之后的文案 ──
    '链上美股': 'On-chain US stock',
    '与股票配对': 'Paired with a stock',
    '纯 Meme': 'Pure meme',
    '仿股票': 'Stock mirror',
    '符号和价格都贴着真美股但不是 Robinhood 发的': 'ticker and price track a real US stock, but not issued by Robinhood',
    '生态币': 'Ecosystem token',
    '名称 / 配对': 'Name / paired with',
    '链上流动性': 'On-chain liquidity',
    '别处的同名标的': 'Same ticker elsewhere',
    '这一类暂时没有币': 'No tokens in this group right now',
    '有活跃交易池的币': 'Tokens with a live pool',
    '同名标的，未逐个核实': 'Same ticker, not verified one by one',
    '按合约地址精确匹配': 'Matched exactly by contract address',
    '按 24h 链上成交额排': 'Ranked by 24h on-chain volume',
    'Robinhood 自己发的股票代币，名字带「• Robinhood Token」': 'Stock tokens issued by Robinhood, named “… • Robinhood Token”',
    '交易对的计价币是股票代币，比如 RIM/TSLA、CRIME/DJT —— 这条链独有的玩法': 'Quoted against a stock token — RIM/TSLA, CRIME/DJT. Nowhere else does this',
    '本链原生 Meme，不含桥过来的同名币': 'Memes native to this chain, bridged same-ticker coins excluded',
    '其余本链原生代币，PONS 这类协议与基础设施代币': 'Everything else native to the chain — protocol and infrastructure tokens like PONS',
    // ── /stocks — 上币阶梯改写后的说人话文案 ──
    'Robinhood 有行情页': 'Robinhood: price only',
    'Robinhood 有行情页 · 不能买': 'Priced on Robinhood, not buyable',
    '币安已有 · Robinhood 完全没有': 'On Binance, absent from Robinhood',
    'Robinhood 链上的币爬到哪一级了': 'How far Robinhood-chain tokens have climbed',
    '自家链上发的币，有没有走进自家 App': 'Do the tokens on their own chain make it into their own app?',
    '一个币从链上一路走到 Robinhood 能买，中间要过几道关': 'The gates a token passes on its way from a DEX pool to being buyable in Robinhood',
    '各交易所公开上币列表': 'Public listing lists from each venue',
    '只在 Robinhood 链上发的 Meme 币，不含桥过来的 · 按 24h 成交额 · 点表头改排序': 'Memes issued natively on Robinhood Chain, bridged assets excluded · ranked by 24h volume · click a header to re-rank',
    '链上的股票代币比真股票贵还是便宜 · 按 24h 成交额 · 点表头改排序': 'Whether the on-chain stock token trades above or below the real stock · ranked by 24h volume · click a header to re-rank',
    '桥过来的币与稳定币，不是 Robinhood 发的 · 按 24h 成交额 · 点表头改排序': 'Bridged assets and stablecoins, not issued by Robinhood · ranked by 24h volume · click a header to re-rank',
    '这条链自己跑得怎么样 · Arbitrum Orbit L2 · chainId 4663': 'How the chain itself is running · Arbitrum Orbit L2 · chainId 4663',
    'Robinhood 自家的链、链上资产，以及一个币离上 Robinhood 现货还有多远': 'Robinhood’s own chain, what trades on it, and how far a token is from being buyable in the app',
    'Robinhood App 里有行情页，但下不了单': 'Has a price page in the Robinhood app, but no order button',
    '不等于快上了 —— XMR、DASH 这类合规上基本不会开放的也在这档': 'not a waiting room — XMR and DASH, which US rules keep off the table, sit here too',
    '币安有，Robinhood 里连行情页都没有': 'On Binance, not even a price page on Robinhood',
    '按币安 24h 成交额排，规模越大越可能进 Robinhood 的视野': 'ranked by Binance 24h volume — size is what gets Robinhood’s attention',
    '进了币安 Alpha，还没有永续合约': 'On Binance Alpha, no perpetual yet',
    'Alpha 是币安钱包里的早期档，有合约才算真正上量': 'Alpha is the early tier inside Binance Wallet; a perp is what brings real size',
    '上了 Aster，币安一档都没进': 'On Aster, absent from every Binance tier',
    'Aster 上币比币安快，这里是最上游的候选池': 'Aster lists faster than Binance — this is the upstream pool',
    '链上有交易池的代币': 'Tokens with a live pool',
    '在架合约与现货': 'Listed perps and spot',
    '币安钱包里的早期币': 'Early tokens in Binance Wallet',
    '能开合约的币': 'Tokens with a perp',
    '能现货买卖的币': 'Tokens you can spot trade',
    'App 里能看价，不能下单': 'Price visible in-app, no orders',
    'App 里能真正买入': 'Actually buyable in-app',
    'Blockscout 不可用': 'Blockscout unavailable',
    '加载中…': 'Loading…',
    '各代币地址数加总': 'Sum of per-token holder counts',
    'CoinGecko + Yahoo': 'CoinGecko + Yahoo',
    '换手最高': 'Highest turnover',
    '流动性': 'Liquidity',
    '类型': 'Type',
    '币股': 'Tokenized stock',
    '股票': 'Stock',
    '外汇商品': 'FX / commodity',
    '加密货币': 'Crypto',
    'Aster 交易所': 'Aster exchange',
    '币安永续合约': 'Binance perps',
    'Robinhood 已收录': 'Robinhood listed',
    'CoinGecko 不可用，这份数据来自 GeckoTerminal 的池子口径：只覆盖有活跃池的代币，名单会窄很多': 'CoinGecko is unavailable, so this comes from GeckoTerminal pool data — only tokens with active pools, a much shorter list',
    'GeckoTerminal 兜底': 'GeckoTerminal fallback',
    'GeckoTerminal 兜底 + Yahoo': 'GeckoTerminal fallback + Yahoo',
    '暂无来源': 'No source',
    'Blockscout 不可用，这份数据来自 GeckoTerminal：只覆盖有活跃池的代币，且没有持有地址数': 'Blockscout is down, so this comes from GeckoTerminal: only tokens with active pools, and no holder counts',
    // ── /stocks — 上币阶梯 ──
    '上币阶梯': 'Listing Ladder',
    // 阶梯改成两条并列的路之后的文案
    '按合约地址取链上价，与 Aster 报价对照': 'On-chain price by contract address, checked against the Aster quote',
    '按合约地址取链上价，与 App 报价对照': 'On-chain price by contract address, checked against the in-app quote',
    '按合约地址或报价核实': 'Verified by contract address or quote',
    '近 24h 有成交/流动性或已核实到交易所': 'Traded or liquid in the last 24h, or already verified on a venue',
    '只统计 Robinhood 链上的币，别的链不算。每一格是这些币里有多少个走到了那一级 —— 链上谁都能发，能在 Robinhood App 里真正买到的是个位数。 交易所那一路和 Robinhood App 那一路是并列的两条，都从「链上」分出去，互不为前提。': 'Counts Robinhood-chain tokens only — no other chain. Each box is how many of them reached that gate: anyone can deploy on-chain, while the number actually buyable in the Robinhood app is single digits. The exchange track and the Robinhood app track run in parallel, both branching off the on-chain baseline; neither is a prerequisite for the other.',
    '交易所一路': 'Exchange track',
    'Robinhood App 一路': 'Robinhood app track',
    '别人家的所，跟 Robinhood 收不收无关': 'Third-party venues — no bearing on whether Robinhood lists it',
    '这页真正的终点': 'the endpoint this page is about',
    '基线样本': 'Baseline sample',
    '币安永续': 'Binance perps',
    'RH 行情': 'RH priced',
    '没经过上一级就出现在这一级：可能是跳级上的，也可能上一级已经下架': 'Present here without clearing the previous gate — either it skipped a step or the previous listing is gone',
    '链上 → Aster → 币安 Alpha/合约 → Robinhood 现货': 'On-chain → Aster → Binance Alpha/perps → Robinhood spot',
    '多所公开接口': 'Public venue APIs',
    '加载上币阶梯…': 'Loading listing ladder…',
    'Robinhood 已收录 · 还不能买': 'On Robinhood, not yet buyable',
    '币安已有 · Robinhood 未收录': 'On Binance, not on Robinhood',
    '币安 Alpha 已有 · 无永续合约': 'On Binance Alpha, no perp yet',
    'Aster 已有 · 币安未上': 'On Aster, not yet on Binance',
    'Robinhood 链原生走到哪一级': 'How far Robinhood-chain natives have climbed',
    '只认链上实测与 Robinhood 自家收录': 'Only on-chain presence and Robinhood\u2019s own listing are claimed',
    'Robinhood 链上': 'Robinhood chain',
    '币安 Alpha': 'Binance Alpha',
    '币安合约': 'Binance perps',
    '币安现货': 'Binance spot',
    'Robinhood 收录': 'Robinhood listed',
    'Robinhood 可交易': 'Robinhood tradable',
    'RH 收录': 'RH listed',
    'RH 可交易': 'RH tradable',
    '同名标的': 'Same ticker elsewhere',
    '这一档暂时没有候选': 'No candidates in this step right now',
    '上币阶梯暂不可用': 'Listing ladder unavailable',
    '离真正上现货只差开放交易这一步': 'one switch away from real spot trading',
    '按币安 24h 成交额排，越大越可能被下一批收录': 'ranked by Binance 24h volume — the bigger ones tend to be listed next',
    'Alpha 是币安的早期档，有合约才算真正上量': 'Alpha is Binance\u2019s early tier; a perp is what brings real size',
    'Aster 常常比币安早，这里是最上游的候选池': 'Aster often lists before Binance — this is the upstream pool',
    'Blockscout 无响应（上游超时）': 'Blockscout not responding (upstream timeout)',
    '上游 Blockscout 超时，生态 Meme 这次没取到，稍后自动重试': 'Blockscout timed out — no ecosystem memes this round, it will retry shortly',
    '上游 Blockscout 超时，代币化股票这次没取全，稍后自动重试': 'Blockscout timed out — the tokenized stock list did not come back in full, it will retry shortly',
    'Robinhood Chain 原生资产 · 按 24h 成交额 · 点表头改排序': 'Robinhood Chain native assets · ranked by 24h volume · click a header to re-rank',
    '非 Robinhood 发行 · 按 24h 成交额 · 点表头改排序': 'Not issued by Robinhood · ranked by 24h volume · click a header to re-rank',
    '链上价 vs 美股实时价 · 按 24h 成交额 · 点表头改排序': 'On-chain price vs live US quote · ranked by 24h volume · click a header to re-rank',

    // ── /stocks — Robinhood 生态 · 聪明钱工具箱 ──
    '聪明钱工具箱': 'Smart-Money Toolbox',
    '展开台阶明细表': 'Show ladder detail table',
    '每个币在各级的核实情况 · 默认只看池深 ≥ $100k 的': 'Per-token verification at each rung · liquidity ≥ $100k by default',
    '聪明钱工具箱与口径说明': 'Smart-money toolbox & methodology',
    '站外工具 · 数据来源与计算口径': 'External tools · data sources & definitions',
    '近 24h 交易数': '24h transactions',
    'Robinscan 滚动 24h 计数': 'Robinscan rolling 24h count',
    'Blockscout 与 Robinscan 都没给出': 'Neither Blockscout nor Robinscan returned it',
    '日序列暂无来源': 'No daily series source',
    '钱包监控 → 鲸鱼确认 → Fomo 情绪 → 执行': 'Wallet tracking → whale confirmation → Fomo sentiment → execution',
    '外部工具': 'External',
    '钱包监控': 'Wallet tracking',
    '圈出带身份的聪明钱，别从匿名地址堆里找': 'Start from named smart money rather than a pile of anonymous addresses',
    '鲸鱼确认': 'Whale confirmation',
    '看大户是集中加仓还是在派发': 'Check whether the large holders are accumulating or distributing',
    'Fomo 数据': 'Fomo data',
    '车头喊单与情绪温度，判断进场节奏': 'Caller calls and sentiment heat set the entry timing',
    '执行': 'Execute',
    '三层都对得上再动手': 'Act only when all three layers line up',
    'KOL 钱包 · 实时订单流': 'KOL wallets · live order flow',
    '带身份的 KOL 钱包名单，外加实时大额订单流。直接看「谁在买」，比同时盯一堆匿名地址效率高得多。': 'Named KOL wallets plus a live large-order feed. Seeing who is buying beats watching a wall of anonymous addresses.',
    '外部站点 · 未接入本页': 'External site · not integrated here',
    'RH / Pons 活跃钱包库': 'RH / Pons active wallet list',
    '500+ 地址 · 带标签': '500+ addresses · tagged',
    '500 多个活跃地址，逐个标了 early / whale / smart / insider。按标签分层，拿来补充自己的聪明钱监控池。': 'Over 500 active addresses, each tagged early / whale / smart / insider. Layer them by tag to extend your own smart-money watchlist.',
    'Notion 表 · 手动维护': 'Notion table · hand-maintained',
    'Fomo Top100 钱包': 'Fomo Top 100 wallets',
    'Top 名单 · 扩池用': 'Top list · widen the pool',
    'Fomo 侧整理的 Top100 钱包名单，和上面的地址库互为补充，用来扩监控池而不是单独下判断。': 'A Top 100 wallet list from the Fomo side. It complements the address library above — use it to widen the pool, not to call a trade on its own.',
    '外部名单 · 未接入本页': 'External list · not integrated here',
    'RH Chain 鲸鱼资金': 'RH Chain whale flows',
    '专看 Robinhood Chain 的鲸鱼资金：哪些币被大户集中持有、最近在加仓还是减仓、24h / 7d 资金变化。低市值币特别适合拿它做第一轮筛选。': 'Robinhood Chain whale flows only: which tokens large holders are concentrated in, whether they are adding or trimming, and the 24h / 7d change. Especially good as a first pass on low-cap names.',
    '同口径的链上市值 / 持有地址，本页「生态 Meme」已有': 'The same on-chain mcap / holder counts are already in the Ecosystem Memes table above',
    'Fomo 数据监控': 'Fomo data monitor',
    '盘面看板': 'Market dashboard',
    '第三方搭的 Fomo 数据监控面板，用来看 Fomo 上正在发酵的标的与资金动向。': 'A third-party dashboard on Fomo data — what is heating up there and where the money is going.',
    '外部看板 · 未接入本页': 'External dashboard · not integrated here',
    '车头喊单 · 直接执行': 'Caller calls · direct execution',
    '海内外车头和阴谋集团的持仓喊单基本都在这里跟，本身又是社交跨链交易 App，看完可以直接下单。链接是 ChainMaxi_Joe 的主页，换 handle 即可跟别人。': 'Where callers and coordinated groups, local and overseas, post their positions — and a social cross-chain trading app, so you can act on it in place. The link opens ChainMaxi_Joe; swap the handle to follow anyone else.',
    '公开接口全 401 · 只能跳转': 'Public API returns 401 throughout · link-out only',
    '工具本身只是基础，边际在筛选顺序：先用钱包监控圈候选，再用鲸鱼资金确认不是单人拉盘，最后看 Fomo 情绪定进场节奏 —— 三层里有一层对不上就放掉。第四步没有独立工具 —— fomo.family 本身是交易 App，第三步看完就在那里下单。这些站点都在站外，本页不代理其数据。': 'The tools are just the base layer; the edge is the order you run them in — wallet tracking to shortlist, whale flows to confirm it is not one address pumping, Fomo sentiment to time the entry. If any of the three disagrees, drop the name. Step 4 has no tool of its own: fomo.family is itself a trading app, so you place the order right where step 3 ends. All of these are third-party sites; this page does not proxy their data.',
    'Fomo 情绪': 'Fomo sentiment',
    '三份名单互补，不是重复：身份 + 订单流、带标签的地址库、扩池用的 Top 名单': 'Three complementary lists, not three copies: identity + order flow, a tagged address library, and a Top list to widen the pool',
    '确认不是单个地址在拉盘': 'Confirm it is not a single address doing the pumping',
    '车头喊单与情绪温度，定进场节奏': 'Caller calls and sentiment heat — this sets the entry timing',
    '兼 STEP 4 · 直接下单': 'also step 4 · place the order here',
    '三层都对得上再动手 —— fomo.family 本身就是交易 App，没有额外工具': 'Act only when all three layers agree — fomo.family is itself a trading app, so there is no extra tool here',
    '口径：链上价与市值来自 Blockscout（供应量 × 链上价）；折溢价 = 链上价 / 美股实时价 − 1，美股休市时按最新收盘价。链上 tx/日为向 RPC 采样近 20 分钟区块实测折算，不使用 Blockscout 的当日计数器（该值为陈旧缓存）。持有人数为链上地址数，非 Robinhood 用户数。': 'Method: on-chain price and market cap from Blockscout (supply × on-chain price); premium = on-chain price / live US quote − 1, using the last close when US markets are shut. Tx/day is measured by sampling ~20 minutes of recent blocks via RPC rather than the stale Blockscout daily counter. Holder counts are on-chain addresses, not Robinhood users.',
    '读取 X 推文 · Grok 解析观点 · 匹配实时行情': 'Read X posts · Grok thesis parsing · mapped to live quotes',
    '进入 →': 'Open →',
    '宏观': 'Macro',
    '加载宏观…': 'Loading macro...',
    '市场宽度': 'Market Breadth',
    '观察池涨跌家数': 'Advancers/decliners in watchlist',
    '板块热力': 'Sector Heatmap',
    'SPDR 行业 ETF · 点击进 F9': 'SPDR sector ETFs · click to open F9',
    '加载板块…': 'Loading sectors...',
    '五榜速览': 'Five-board Snapshot',
    '涨 / 跌 / 量 / 热议 / 市值': 'Up / Down / Volume / Buzz / Market Cap',
    '涨幅榜': 'Top Gainers',
    '跌幅榜': 'Top Losers',
    '成交榜': 'Top Volume',
    '热议榜': 'Top Buzz',
    '市场快讯': 'Market Headlines',
    '加载快讯…': 'Loading headlines...',
    '现货观察池': 'Spot Watchlist',
    '分组筛选 · 点击进 F9': 'Group filters · click for F9',
    '美股现货': 'US Spot Watchlist',
    '主题AI股': 'AI Theme',
    '指数': 'Indices',
    '行业ETF': 'Sector ETFs',
    '科技巨头': 'Mega Tech',
    '半导体': 'Semiconductors',
    '软件': 'Software',
    '金融': 'Financials',
    '消费': 'Consumer',
    '能源': 'Energy',
    '医药': 'Healthcare',
    '工业': 'Industrials',
    '中概': 'China ADRs',
    '高波动': 'High Vol',
    '我的自选': 'My Watchlist',
    '搜索': 'Search',
    '加载观察池…': 'Loading watchlist...',
    'Hyperliquid XYZ 永续': 'Hyperliquid XYZ Perps',
    '24/7 链上合约': '24/7 on-chain perps',
    'XYZ 永续合约': 'XYZ Perpetual Contracts',
    '股票': 'Stocks',
    '商品': 'Commodities',
    '外汇': 'FX',
    '其他': 'Other',
    '加载 HL XYZ…': 'Loading HL XYZ...',
    '本周财报': 'This Week Earnings',
    '观察池内 · 未来 7 天': 'Watchlist only · next 7 days',
    '加载财报日历…': 'Loading earnings calendar...',
    '美股 BTC / ETH ETF 资金流': 'US BTC/ETH ETF Flows',
    '日净流入 / 累计 / AUM': 'Daily net flow / cumulative / AUM',
    'Hyperliquid 数据仪表板 →': 'Hyperliquid Dashboard →',
    '返回交易日记 →': 'Back to Journal →',
    '走势': 'Trend',
    '资料': 'Profile',
    '财务': 'Financials',
    '筹码': 'Positioning',
    '期权': 'Options',
    'AI 研判': 'AI Take',
    'K 线': 'Candles',
    '加载走势…': 'Loading chart...',
    '现货 vs HL XYZ 基差': 'Spot vs HL XYZ Basis',
    '概览 / 估值': 'Overview / Valuation',
    '分析师共识': 'Analyst Consensus',
    'X 舆情': 'X Sentiment',
    '个股新闻': 'Company News',
    '近 2 周 · 点击标题': 'Last 2 weeks · click a headline',
    '输入代码后加载…': 'Load after entering a ticker...',
    '财报 vs 预期': 'Earnings vs Expectations',
    '做空数据': 'Short Interest',
    '内部人交易': 'Insider Trades',
    '超级投资者持仓': 'Super Investor Holdings',
    '如 Buffett / Ackman 等': 'e.g. Buffett / Ackman',
    '13F 机构持仓': '13F Institutional Holdings',
    '期权 GEX / Gamma 墙': 'Options GEX / Gamma Wall',
    '近 ±20% 行权价聚合': 'Aggregated across strikes within ±20%',
    'AI 研判': 'AI Take',
    '结构化多空 · 需配置 LLM Key': 'Structured long/short view · requires LLM key',
    '输入代码后生成…': 'Generate after entering a ticker...',
    '输入 X 用户名（如 xiaomustock）': 'Enter X username (e.g. xiaomustock)',
    '蒸馏': 'Distill',
    '示例：': 'Examples:',
    '输入 X 用户名，蒸馏近期推文中的持仓观点': 'Enter an X username to distill recent portfolio views',
    '输入邀请码解锁 AI 对话功能': 'Enter an invite code to unlock AI chat',
    '每日免费 20 条，UTC 00:00 重置': '20 free messages per day, reset at 00:00 UTC',
    '获取邀请码': 'Get invite code',
    '输入消息开始对话': 'Type a message to start chatting',
    '发送': 'Send',

    // ── extra hyper runtime strings ──
    '连接失败': 'Connection failed',
    'API 连接失败': 'API connection failed',
    '格式异常': 'Invalid response format',
    '正费率': 'positive funding',
    '负费率': 'negative funding',
    '上涨': 'up',
    '下跌': 'down',
    '口径切换中...': 'Switching metric scope...',
    '等待大额成交数据加载...': 'Waiting for large-trade data...',
    '买入金额': 'Buy volume',
    '卖出金额': 'Sell volume',
    '净流入': 'Net inflow',
    '地址': 'Address',
    '方向': 'Side',
    '金额': 'Amount',
    '时间': 'Time',
    '等待持仓数据收集...': 'Collecting position data...',
    '持仓': 'positions',
    '多头 PnL': 'Long PnL',
    '空头 PnL': 'Short PnL',
    '持仓数': 'Position count',
    '总仓位': 'Total position size',
    '总浮盈亏': 'Total unrealized PnL',
    '均杠杆': 'Avg leverage',
    '持仓额': 'Position size',
    '盈亏': 'PnL',
    '开仓价': 'Entry',
    '标记价': 'Mark',
    '杠杆': 'Leverage',
    '拉取市场成交 + 鲸鱼交易...': 'Loading market trades + whale fills...',
    '大额成交加载失败 — 请点击右上角刷新': 'Large-trade load failed — click refresh',
    '成交额': 'Volume',
    '从排行榜收集大户持仓...': 'Collecting whale positions from leaderboard...',
    '正在拉取排行榜...': 'Loading leaderboard...',
    '排行榜返回空数据': 'Leaderboard returned empty data',
    '持仓加载失败': 'Position load failed',
    '爆仓数据加载失败': 'Liquidation data load failed',
    '持仓数据未收集': 'Position data not collected',
    '浮盈亏': 'Unrealized PnL',
    '浮盈': 'Unrealized gain',
    '浮亏': 'Unrealized loss',
    '高杠杆': 'High leverage',
    '多头持仓': 'Long positions',
    '空头持仓': 'Short positions',
    '数据收集中，请稍等...': 'Collecting data, please wait...',
    '样本金额': 'sample notional',
    '样本+费率': 'sample + funding',
    '资金费率': 'funding',
    '当前价': 'Mark price',
    '多单爆仓估算': 'Estimated long liquidations',
    '空单爆仓估算': 'Estimated short liquidations',
    '样本与参数': 'Samples & parameters',
    '置信度': 'Confidence',
    '高': 'High',
    '中': 'Medium',
    '低': 'Low',
    '峰': 'Peak',
    '多单密度 低→高': 'Long density low→high',
    '空单密度 低→高': 'Short density low→high',
    '◆ = 样本实仓   ░ = OI动态模型估算': '◆ = sampled real positions   ░ = OI dynamic estimate',
    '仓位': 'positions',
    '距爆%': 'Distance to liq %',
    '估算方法:': 'Method:',
    '亮色柱': 'Bright bars',
    '浅色柱': 'Light bars',
    '合约': 'Contract',
    '当前OI': 'Current OI',
    '变化%': 'Change %',
    '幅度': 'Magnitude',

    // ── holders runtime strings ──
    '今天': 'Today',
    '昨天': 'Yesterday',
    '天前': 'd ago',
    '买': 'buy',
    '卖': 'sell',
    '暂无数据': 'No data',
    '流动性': 'Liquidity',
    '市值': 'Market cap',
    '建池时间': 'Pool age',
    '所有交易对': 'All pairs',
    '对': 'pairs',
    '加载 Alpha 热门...': 'Loading Alpha highlights...',
    '次': 'times',
    '加载失败': 'Load failed',
    '未找到匹配的代币，请尝试输入合约地址': 'No matching token found. Try a contract address.',
    '查询中...': 'Searching...',
    '未找到该合约地址，请确认链和地址正确': 'Contract not found. Please verify chain and address.',
    'CoinGecko 返回': 'CoinGecko returned',
    '来源: DexScreener': 'Source: DexScreener',
    '合约:': 'Contract:',
    '排名 #': 'Rank #',
    '换手率:': 'Turnover:',
    '流通:': 'Circulating:',
    '总量:': 'Max supply:',
    '总供应:': 'Total supply:',
    'K线详情页': 'Chart details',
    '已上 CEX': 'Listed on CEX',
    '持仓人数': 'Holder count',
    '24h 最高': '24h high',
    '24h 最低': '24h low',
    '24h 交易笔数': '24h trades',
    '上线时间': 'Listed',
    '链': 'Chain',
    '持仓排行': 'Holder ranking',
    '锁仓': 'Locked',
    '蜜罐检测': 'Honeypot check',
    '做空数据': 'Short data',
    '内部人交易': 'Insider trading',
    '超级投资者持仓': 'Super investor holdings',
    '期权 GEX / Gamma 墙': 'Options GEX / Gamma wall',
    'AI 研判': 'AI Take',
    '数据正常': 'Data healthy',
    '数据延迟': 'Data delayed',
    '数据异常': 'Data error',
    '所有数据正常': 'All feeds healthy',
    '数据状态': 'Data status',

    // ── polymarket runtime strings ──
    '预测市场热搜榜': 'Prediction Market Buzz Ranking',
    '实时 · 基于 Polymarket 24h 成交': 'Live · based on Polymarket 24h volume',
    '热门交易': 'Hot Markets',
    '24h 成交量排名': 'Ranked by 24h volume',
    '价格异动': 'Biggest Price Moves',
    '1d 变化幅度最大': 'Largest 1d changes',
    '即将结束': 'Ending Soon',
    '30天内到期': 'Expiring within 30 days',
    '加密相关': 'Crypto-related',
    '深度流动性': 'Deep Liquidity',
    '流动性排名': 'Ranked by liquidity',
    '未找到': 'No markets found',
    '相关市场': 'matching markets',
    '加载失败:': 'Load failed:',

    // ── stocks runtime strings ──
    '加载中': 'Loading',
    '加载中…': 'Loading...',
    'Top 市值': 'Top Market Cap',
    '新闻': 'News',
    'REIT': 'REIT',
    '返回导览': 'Back to Discovery',
    '概览 / 估值': 'Overview / Valuation',
    '分析师共识': 'Analyst Consensus',
    '输入代码后加载…': 'Load after entering ticker...',
    '财报 vs 预期': 'Earnings vs Expectations',
    '13F 机构持仓': '13F Institutional Holdings',
    '输入代码后生成…': 'Generate after entering ticker...',
    '结构化多空 · 需配置 LLM Key': 'Structured long/short view · requires LLM key',
    'X 用户名（如 xiaomustock）': 'X username (e.g. xiaomustock)'
    ,
    // ── stocks advanced runtime strings ──
    'ETF 资金流暂不可用（SoSoValue 未配 key）': 'ETF flow unavailable (SoSoValue key missing)',
    '备用数据源': 'Fallback source',
    '48 小时内暂无市场快讯': 'No market headlines in the last 48 hours',
    '按时间排序': 'sorted by time',
    '利差 10Y-13W': '10Y-13W spread',
    '曲线': 'curve',
    '上涨 / 下跌': 'Advancers / Decliners',
    '涨跌比 A/D': 'A/D Ratio',
    '平均涨跌': 'Average Change',
    '有效报价 / 平盘': 'Valid quotes / Flat',
    'AI 概念': 'AI Theme',
    '股': 'shares',
    '提及': 'mentions',
    '池内': 'in watchlist',
    '代码': 'Ticker',
    '分组': 'Group',
    '现价': 'Last',
    '涨跌%': 'Change %',
    '52W区间': '52W Range',
    '无匹配': 'No matches',
    '筛选': 'Filter',
    '排序': 'Sort',
    '蒸馏中…': 'Distilling...',
    '读取失败': 'Read failed',
    '加载追踪列表…': 'Loading watchlist...',
    '你的系统暂不支持图片上传。': 'Your current system does not support image upload.',
    '资金流': 'Flow',
    '净流入 / 累计 / AUM': 'Net flow / Cumulative / AUM',
    '观望': 'Neutral',
    '信心': 'Conviction',
    '支撑逻辑': 'Bull case',
    '风险 / 证伪': 'Risks / Invalidation',
    '支撑': 'Support',
    '阻力': 'Resistance',
    '数据不足': 'Insufficient data',
    '多头排列': 'Bullish alignment',
    '空头排列': 'Bearish alignment',
    '短期偏多': 'Short-term bullish',
    '短期偏空': 'Short-term bearish',
    '震荡': 'Range-bound',
    '柱': 'Hist',
    '无走势数据': 'No chart data',
    '需 AV Key': 'AV key required',
    '毛利率 (TTM)': 'Gross Margin (TTM)',
    '营业利润率': 'Operating Margin',
    '收入增速 YoY': 'Revenue Growth YoY',
    '盈利增速 YoY': 'Earnings Growth YoY',
    '经营现金流 TTM': 'Operating Cash Flow TTM',
    '自由现金流': 'Free Cash Flow',
    '分析师目标价': 'Analyst Target',
    '周期': 'Period',
    '分析师共识暂无免费源': 'No free source for analyst consensus',
    '下次财报': 'Next earnings',
    '天后': 'days',
    '季度': 'Quarter',
    'EPS实际': 'EPS Actual',
    'EPS预期': 'EPS Est.',
    '实际': 'Actual',
    '预期': 'Estimate',
    '历史季度 EPS 实际 vs 预期': 'Historical quarterly EPS actual vs estimate',
    '无财报数据': 'No earnings data',
    '结算日': 'Settlement',
    '空头股数': 'Short interest',
    '占流通比': '% of float',
    '较前一期': 'vs previous',
    '回补天数': 'Days to cover',
    '做空比例 (Float)': 'Short % of float',
    '市值': 'Market cap',
    '无做空公开数据': 'No public short-interest data',
    '日期': 'Date',
    '内部人': 'Insider',
    '码': 'Code',
    '价': 'Price',
    '申报日': 'Filing date',
    '链接': 'Link',
    '近期无 Form 4 披露': 'No recent Form 4 filings',
    '等待持仓数据收集...': 'Waiting for position data collection...',
    '全市场暂无 ≥$10K 鲸鱼成交': 'No whale trades ≥$10K across markets',
    '暂无鲸鱼成交': 'No whale trades',
    '载入中': 'Loading',
    '未配置': 'Not configured',
    '数据': 'Data',
    'BTC 分析': 'BTC Analysis',
    '今日宏观': 'Today Macro',
    '费率异常': 'Funding Extremes',
    'Alpha 热点': 'Alpha Highlights',
    'MM 分析': 'MM Analysis',
    '请输入邀请码': 'Please enter invite code',
    '验证中...': 'Verifying...',
    '邀请码错误，请重试': 'Invalid invite code, please try again',
    '网络错误，请稍后再试': 'Network error, please try again later',
    '解锁': 'Unlock',
    '请先输入邀请码': 'Please enter invite code first',
    '今日对话额度已用完，分享推特可获得额外 +10 条': 'Daily chat quota used up, share on X to get +10 extra',
    '思考中...': 'Thinking...',
    '今日额度已用完': 'Daily quota used up',
    '请求失败': 'Request failed',
    '信号数据加载中...': 'Loading signal data...',
    '加载信号中…': 'Loading signals...',
    '暂无信号数据': 'No signal data',
    '矛盾': 'Mixed',
    '同一个币同时出现吸筹/拉盘类与出货/砸盘类标签，方向不明确': 'This coin carries both accumulation/markup and distribution/dump labels — direction unclear',
    '未配置信号服务': 'Signal service not configured',
    '信号服务未配置 · 需自行部署并设置 SIGNALS_WORKER_URL': 'Signal service not configured · deploy your own and set SIGNALS_WORKER_URL',
    'AI 对话未配置': 'AI chat is not configured',
    '需自行部署对话后端，并设置环境变量 SIGNALS_WORKER_URL': 'Deploy your own chat backend and set the SIGNALS_WORKER_URL environment variable',
    '暂无摘要数据': 'No summary data',
    '市场平稳，未触发极端信号': 'Market is calm, no extreme signals triggered',
    '监控：OI异动 · 费率极端 · 清算潮 · 巨量成交': 'Monitoring: OI spikes · funding extremes · liquidation waves · large trades',
    '上期:': 'Previous:',
    '当前无新信号，以下为上一期推荐': 'No new signals this cycle, showing previous picks',
    '⚡ 仅看板 — 低门槛信号': '⚡ Dashboard-only — low-friction signals',
    '暂无做市商异动信号': 'No market-maker anomaly signals',
    '最近检查': 'Last checked',
    '多头过热': 'Longs overheated',
    '空头过热': 'Shorts overheated',
    '平静': 'Calm',
    '正常': 'Normal',
    '偏高': 'Elevated',
    '高位': 'High',
    '极度恐慌': 'Extreme panic',
    '强势': 'Strong',
    '偏强': 'Mildly strong',
    '弱势': 'Weak',
    '紧缩': 'Tight',
    '偏紧': 'Mildly tight',
    '宽松': 'Loose',
    '在囤货': 'Accumulating',
    '在出货': 'Distributing',
    '源失败': 'Source failures',
    '部分数据源失败：': 'Partial source failures:',
    '获取失败': 'Fetch failed',
    'XYZ 数据获取失败': 'Failed to fetch XYZ data',
    '收益数据加载失败，请稍后重试': 'Failed to load yield data, please retry later',
    'DeFiLlama 数据暂不可用': 'DeFiLlama data unavailable',
    '等待费率数据...': 'Waiting for funding data...',
    '暂无 ETH 质押数据': 'No ETH staking data',
    '无宏观异常数据': 'No macro anomaly data',
    '暂无新闻': 'No news',
    'Yahoo 加载失败:': 'Yahoo load failed:',
    '宏观加载失败': 'Macro load failed',
    '等待观察池…': 'Waiting for watchlist...',
    '财报日历不可用': 'Earnings calendar unavailable',
    'XYZ 不可用': 'XYZ unavailable',
    '热议数据加载中': 'Loading buzz data',
    '选股失败': 'Screening failed',
    '蒸馏失败': 'Distillation failed',
    '加载新闻…': 'Loading news...',
    '加载期权 GEX…': 'Loading options GEX...',
    '研判请求失败：': 'Analysis request failed:',
    '研判不可用': 'Analysis unavailable',
    '加载超投持仓…': 'Loading super-investor holdings...',
    '加载…': 'Loading...',
    '加载数据源…': 'Loading data sources...',
    '需配置 FINNHUB_API_KEY': 'FINNHUB_API_KEY required',
    'SEC 申报索引（明细解析超时）': 'SEC filing index (detail parsing timed out)',

    // ── batch: dict_tabs.json ──
    '社交热搜': 'Social Trending',
    '市场摘要': 'Market Digest',
    '合约异动': 'Futures Movers',
    '做市商异动': 'MM Activity',
    'Alpha 异动': 'Alpha Movers',
    'S-Tier 极端信号': 'S-Tier Extremes',
    '网格推荐': 'Grid Picks',
    '大户动向': 'Whale Moves',
    '资金动向': 'On-chain Flows',
    '回测绩效': 'Backtest Performance',
    '市场 · 按 24h 成交 × 深度 排序': 'Market · ranked by 24h volume × depth',
    '深度': 'Depth',
    '总持仓量': 'Total OI',
    '拥挤度 Top': 'Crowding Top',
    '持仓量 ÷ 24h 成交，倍数越高=仓位越沉、换手越低': 'OI ÷ 24h volume; higher = heavier positioning, lower turnover',
    '股票 / 商品的永续': 'perps on stocks / commodities',
    '24h 涨跌': '24h chg',
    '持仓量 OI': 'Open interest',
    '资金费·年化': 'Funding · APR',
    'OI ÷ 成交': 'OI ÷ vol',
    '资金费最高': 'Highest funding',
    '多头付费，多头拥挤': 'longs pay; crowded long',
    '资金费最低': 'Lowest funding',
    '空头付费，空头拥挤': 'shorts pay; crowded short',
    '成交 ≥$1M': 'vol ≥ $1M',
    '名词：持仓量 OI = 未平仓合约名义价值（美元）；资金费·年化 = 8 小时费率 × 3 × 365；拥挤度 = 持仓量 ÷ 24h 成交额。': 'Glossary: OI = notional value of open contracts (USD); Funding APR = 8h rate × 3 × 365; crowding = OI ÷ 24h volume.',
    'Aster DEX 情绪': 'Aster DEX Sentiment',
    'Aster 数据暂不可用': 'Aster data unavailable',
    '持仓量 Top（加密）': 'Top OI (crypto)',
    '拥挤度 Top（OI / 24h 成交，越高越沉）': 'Crowding (OI / 24h volume; higher = heavier)',
    '传统资产合约（股票 / 商品）': 'TradFi perps (stocks / commodities)',
    '资金费极值 / 涨跌榜 ▾': 'Funding extremes / movers ▾',
    '费率最高（多付空）': 'Highest funding (longs pay)',
    '费率最低（空付多）': 'Lowest funding (shorts pay)',
    '24h 涨幅 / 跌幅': '24h gainers / losers',
    '多头付费 · 偏多拥挤': 'longs paying · crowded long',
    '空头付费 · 偏空拥挤': 'shorts paying · crowded short',
    '费率中性': 'funding neutral',
    '股/商品': 'stock/cmdty',
    '今日叙事': 'Today’s Narratives',
    '来源 X · Grok 提炼 · 每 30 分钟': 'From X · distilled by Grok · every 30 min',
    '今日叙事由 Grok 从 X 讨论中提炼 · 下方数据面用于验证': 'Narratives distilled by Grok from X · data boards below for verification',
    '正在从 X 提炼今日叙事…': 'Distilling today’s narratives from X…',
    '正在重新从 X 提炼…（约 30 秒）': 'Re-distilling from X… (~30s)',
    '今日叙事暂不可用': 'Narratives unavailable',
    'Hyperliquid 热门': 'Hyperliquid Hot',
    '头条': 'Headlines',
    '分歧': 'Mixed',
    '退潮：': 'Fading: ',
    '资金费极值（年化）': 'Funding extremes (annualized)',
    '显示的是上一期结果，本期提炼失败': 'showing the previous run; this run failed',
    'Hyperliquid 暂不可用': 'Hyperliquid unavailable',
    '综合热点': 'Hot Topics',
    '热点': 'Hot',
    '本页': 'This page',
    'RU7 AI 对话 · 需邀请码': 'RU7 AI chat · invite code',
    '加密 · 美股 · 预测市场 · 头条 — 一页看完今天在炒什么': 'Crypto · US stocks · prediction markets · headlines — what is being traded today, on one page',
    '加密涨跌榜': 'Crypto Movers',
    '加密热搜': 'Crypto Trending',
    '美股热议榜': 'US Stock Buzz',
    '预测市场热搜': 'Prediction Market Hot',
    '加密头条': 'Crypto Headlines',
    '美股头条': 'US Market Headlines',
    '涨幅 Top': 'Top gainers',
    '跌幅 Top': 'Top losers',
    '成交额 Top': 'Top volume',
    '行情暂不可用': 'Quotes unavailable',
    '热搜暂不可用': 'Trending unavailable',
    '热议榜暂不可用': 'Buzz ranking unavailable',
    '预测市场暂不可用': 'Prediction markets unavailable',
    '暂无近 48h 头条': 'No headlines in the last 48h',
    '口径：加密涨跌榜 = Binance USDT 永续、24h 成交额 ≥ $20M、剔除代币化股票/商品/指数；加密热搜 = CoinGecko Trending；美股热议 = Reddit/WSB 提及数；预测市场 = Polymarket 24h 成交排序；头条 = Google News 近 48h。每 5 分钟刷新。': 'Method: crypto movers = Binance USDT perps with 24h volume ≥ $20M, excluding tokenized stocks/commodities/indices; crypto trending = CoinGecko; US buzz = Reddit/WSB mentions; prediction markets = Polymarket by 24h volume; headlines = Google News, last 48h. Refreshes every 5 minutes.',
    '信号命中率': 'Signal Hit Rate',
    '信号族': 'Family',
    '累计 24h': 'Lifetime 24h',
    '累计样本': 'Lifetime n',
    '正期望形态：': 'Positive-EV patterns: ',
    '负期望形态：': 'Negative-EV patterns: ',
    '做空信号': 'Short signals',
    '早期信号': 'Early signals',
    '市场警报': 'Market alerts',
    '做市商预警': 'MM alerts',
    '方向准确率，基准线 50%；|涨跌|<1% 不计入。数据来自信号系统的真实回判，非回测拟合。': 'Direction accuracy, baseline 50%; moves under 1% excluded. Real forward outcomes from the signal system, not a backtest fit.',
    '胜率': 'Win rate',
    '信号数': 'Signals',
    '检查中...': 'Checking...',
    '推荐': 'Picks',
    '网格候选': 'Grid candidates',
    '跨源共振': 'Cross-source overlap',
    '🐋大户': '🐋Whales',
    '在存入': 'depositing',
    '在提币': 'withdrawing',
    'OI 增幅 TOP': 'Top OI gainers',
    '热门合约': 'Hot perps',
    '查看更多 ▾': 'More ▾',
    '暴涨': 'Surging',
    '暴跌': 'Plunging',
    '新铸造': 'Newly minted',
    '无大额': 'No large flows',
    '看跌信号': 'Bearish signal',
    '看涨信号': 'Bullish signal',
    '大户在出货 — 大量资产转入交易所，可能准备抛售': 'Whales are distributing — large amounts moved onto exchanges, possible selling ahead',
    '大户在囤货 — 大量资产转出交易所，可能长期持有': 'Whales are accumulating — large amounts moved off exchanges, likely holding',
    '转入交易所(可能要卖)': 'To exchange (possible sell)',
    '转出交易所(可能要拿)': 'Off exchange (likely holding)',
    '交易所资金平衡': 'Exchange flows balanced',
    '各交易所的ETH存取没有明显倾向': 'No clear bias in ETH deposits or withdrawals across exchanges',
    '4大交易所 ETH 存取 (>50 ETH)': 'ETH deposits / withdrawals at the four major exchanges (>50 ETH)',
    '流出·未完整': 'Outflow · partial',
    '流入·未完整': 'Inflow · partial',
    '平均资金费 / 1H': 'Avg funding / 1H',
    '当期费率/1H（HL 每小时结算）': 'current funding/1H (HL settles hourly)',
    '近 15m 持仓量增幅（按合约张数，剔除价格波动） · 仅加密': 'OI increase over 15m (by contracts, price-neutral) · crypto only',
    '近 15m 持仓量降幅（按合约张数，剔除价格波动） · 仅加密': 'OI decrease over 15m (by contracts, price-neutral) · crypto only',
    '🟡 币安': '🟡 Binance',
    '💰 稳定币流向': '💰 Stablecoin flows',
    '大额链上转账': 'large on-chain transfers',
    'USDT + USDC 大额链上转账': 'Large USDT + USDC on-chain transfers',
    '最近无大额稳定币进出交易所 — 安静': 'No large stablecoin exchange flows recently — quiet',
    '资金在涌入交易所': 'Funds flowing into exchanges',
    '资金在流出交易所': 'Funds flowing out of exchanges',
    'ETH流入交易所 — 可能有人准备卖出，注意短期抛压': 'ETH flowing to exchanges — someone may be preparing to sell, watch for short-term pressure',
    'ETH流出交易所 — 有人在提币自持，短期抛压小': 'ETH flowing off exchanges — coins moving to self-custody, less short-term pressure',
    '稳定币进出基本平衡': 'Stablecoin inflows and outflows roughly balanced',
    '— 新钱入场，利好': '— new money entering, bullish',
    '0-25 极度恐惧 / 75-100 极度贪婪': '0-25 extreme fear / 75-100 extreme greed',
    'VIX 恐慌指数': 'VIX Volatility Index',
    '<15 平静 / 19.5-25 偏高 / ≥25 高位 / ≥35 极度恐慌': '<15 calm / 19.5-25 elevated / ≥25 high / ≥35 panic',
    'DXY 美元指数': 'DXY Dollar Index',
    '>105 强势压制加密 / <100 弱势利好加密': '>105 strong dollar pressures crypto / <100 weak dollar helps crypto',
    'US10Y 美债收益率': 'US10Y Treasury Yield',
    '>4.5% 紧缩环境 / <3.5% 宽松环境': '>4.5% tight conditions / <3.5% easy conditions',
    'BTC 价格': 'BTC Price',
    '24h 涨跌幅': '24h change',
    '>0.03% 多头拥挤 / <-0.03% 空头拥挤': '>0.03% crowded long / <-0.03% crowded short',
    'BTC ETF 净流入': 'BTC ETF Net Flow',
    '最近交易日 BTC 现货 ETF 净流入/流出': 'Latest session net flow for BTC spot ETFs',
    'ETF 7日累计': 'ETF 7-Day Total',
    '近7个交易日 BTC ETF 净流入累计': 'Cumulative BTC ETF net flow over the last 7 sessions',
    '加密泡泡图': 'Crypto Bubbles',
    'Top 100 · 气泡大小 = 成交量 · 颜色 = 24h 涨跌': 'Top 100 · bubble size = volume · color = 24h change',
    '美股 · 大宗 · 韩日指数': 'US equities · commodities · Korea & Japan indices',
    '日经': 'Nikkei',
    '宏观环境': 'Macro Regime',
    '过去 24h 无宏观异常': 'No macro anomalies in the last 24h',
    '宏观突发新闻': 'Macro Headlines',
    '偏多积极': 'Mildly bullish',
    '偏空谨慎': 'Mildly bearish',
    '24H 成交额': '24H Volume',
    '平均资金费': 'Avg funding',
    '平均资金费 / 8H': 'Avg funding / 8H',
    '做多/做空': 'Long/Short',
    '合约数': 'Perps',
    'XYZ 衍生品': 'XYZ Derivatives',
    'XYZ 合约': 'XYZ Perps',
    '一眼总结': 'At a Glance',
    '交易倾向': 'Trade Bias',
    '五因子规则打分': '5-factor rule score',
    '非投资建议 · 样本口径 · 自担风险': 'Not investment advice · sample-based · at your own risk',
    '规则生成 · 随数据刷新': 'Rule-based · refreshes with data',
    '大户样本 = 排行榜 Top 地址 + 大额成交地址，非全市场': 'Whale sample = leaderboard top addresses + large-trade addresses, not market-wide',
    '等待数据…': 'Waiting for data…',
    '加密永续': 'Crypto perps',
    '美股/商品/外汇': 'Equities / commodities / FX',
    '大额交易': 'Large Trades',
    '巨鲸仓位': 'Whale Positions',
    '爆仓热力': 'Liquidation Heat',
    '排序:': 'Sort:',
    '涨跌幅': 'Change',
    '资金费': 'Funding',
    '分类:': 'Category:',
    '最小:': 'Min:',
    '多头付费': 'Longs pay',
    '空头付费': 'Shorts pay',
    '24H成交': '24H volume',
    '资金费/8H': 'Funding/8H',
    '搜索合约...': 'Search perps...',
    '邀请码由站点部署者配置': 'Invite codes are set by the site operator',
    'RU7 AI 助手': 'RU7 AI Assistant',
    '清空': 'Clear',
    '分享推特 +10': 'Share on X +10',
    '邀请码': 'Invite code',
    '问点什么...': 'Ask something...',
    'USDT 最优': 'Best USDT',
    'ETH 质押': 'ETH Staking',
    '费率中位数': 'Median funding',
    'DeFi 池': 'DeFi pools',
    '更新于': 'Updated',
    '闲置资金去哪': 'Where Idle Cash Goes',
    '稳定币 × 平台利率对比 · CEX 活期 vs DeFi(TVL≥$1M，已按保守年化取值并剔除可持续性 <50 分的池子)': 'Stablecoin rates by venue · CEX flexible savings vs DeFi (TVL ≥ $1M, conservative APY, pools scoring under 50 on sustainability removed)',
    '费率套利机会': 'Funding Arbitrage',
    '做空合约收 funding + 现货 earn · 主数字已按双边资本占用(1.5x)折算 · 费率为当期 8h 外推，会均值回归 · 仅看成交额 > $5M': 'Short the perp to collect funding + earn on spot · headline number already adjusted for capital on both legs (1.5x) · funding is the current 8h rate extrapolated and will mean-revert · only names with volume > $5M',
    '费率年化': 'Funding APR',
    '最优 Earn': 'Best earn',
    '合计年化': 'Combined APR',
    'Earn 来源': 'Earn venue',
    '策略': 'Strategy',
    'DeFi 收益排行': 'DeFi Yield Ranking',
    '全链 DeFi 协议收益': 'DeFi protocol yields across chains',
    '本金': 'Principal',
    '全部类型': 'All types',
    '稳定币': 'Stablecoin',
    '单币质押': 'Single-asset staking',
    'LP 池': 'LP pools',
    '不限可持续性': 'Any sustainability',
    '一般以上 ≥55': 'Fair and up ≥55',
    '较稳以上 ≥70': 'Solid and up ≥70',
    '很稳 ≥85': 'Stable ≥85',
    '排序默认用': 'Sorted by',
    '保守年化': 'conservative APY',
    '（当前 APY 与 30 日均值取较小者），并过滤掉': '(the lower of the current APY and the 30-day average), filtering out',
    '可持续性 <55 分': 'sustainability under 55',
    '币种 / 协议': 'Asset / protocol',
    '30日均值': '30-day avg',
    '可持续性': 'Sustainability',
    '资金池': 'TVL',
    '类型 / 风险': 'Type / risk',
    '收益构成': 'Yield mix',
    '操作': 'Action',
    'ETH 质押收益对比': 'ETH Staking Comparison',
    '主流 LST / LRT 协议': 'Major LST / LRT protocols',
    '协议': 'Protocol',
    '协议名称': 'Protocol',
    '币种 · 链': 'Asset · chain',
    '年化收益率': 'APY',
    '调整本金金额': 'Adjust principal',
    '日收益': 'Daily',
    'USD/天': 'USD/day',
    '月收益': 'Monthly',
    'USD/月': 'USD/month',
    '年收益': 'Yearly',
    'USD/年': 'USD/year',
    '⚠️ 日/月收益按复利折算（非年化直接除以 365/12）。加密货币投资存在风险，请自行做好研究 (DYOR)。': '⚠️ Daily and monthly figures are compounded, not the APY divided by 365 or 12. Crypto carries risk — do your own research (DYOR).',
    '🎯 查看 DeFiLlama 详情页': '🎯 View on DeFiLlama',
    '搜索协议/币种...': 'Search protocol or asset...',
    '计算': 'Calc',
    '接近均值': 'Near average',
    '无IL': 'No IL',
    '有IL': 'Has IL',
    '单币': 'Single asset',
    '做空+存币': 'Short perp + earn',
    '模型预测下行': 'model projects decline',
    '历史不足90天': 'under 90 days of history',
    '历史不足30天': 'under 30 days of history',
    '波动偏高': 'elevated volatility',
    '波动高': 'high volatility',
    '有无常损失': 'impermanent loss risk',
    '各项指标正常': 'All metrics normal',
    '费率极端': 'funding extremes',
    '清算潮': 'liquidation waves',
    '巨量成交': 'volume spikes',
    'OI异动': 'OI moves',
    '偏多': 'mildly bullish',
    '偏空': 'mildly bearish',
    '偏弱': 'soft',
    '降杠杆': 'cut leverage',
    '美债紧缩': 'tight Treasury yields',
    'BTC快涨': 'BTC ripping',
    'BTC快跌': 'BTC dumping',
    '🐋鲸鱼净流入': '🐋 whale net inflow',
    '🐋鲸鱼净流出': '🐋 whale net outflow',
    '数据源：SoSoValue': 'Source: SoSoValue',

    // ── batch: dict_hyper.json ──
    '← 返回': '← Back',
    '← 返回看板': '← Back to dashboard',
    '← 返回交易日记': '← Back to the journal',
    '← 返回导览': '← Back to overview',
    '↻ 刷新': '↻ Refresh',
    '数据来源:': 'Source:',
    '· RU7 Dashboard': '· RU7 Dashboard',
    '(永续合约行情/OI/资金费/成交/持仓) +': '(perp quotes / OI / funding / trades / positions) +',
    '(传统资产) +': '(traditional assets) +',
    '(跨所费率) · 爆仓热力图: OI×动态杠杆分布(7d样本)+维持保证金阶梯+样本实仓 · 鲸鱼成交: 排行榜TOP15 · 行情90s/成交120s/持仓180s/跨所60s/聪明钱180s': '(cross-exchange funding) · Liquidation heat: OI × dynamic leverage distribution (7d sample) + maintenance-margin tiers + sampled live positions · Whale trades: leaderboard TOP15 · quotes 90s / trades 120s / positions 180s / cross-exchange 60s / smart money 180s',
    '交易员': 'Traders',
    '占比': 'Share',
    '规模': 'Size',
    '波动率': 'Volatility',
    '恐慌指数': 'VIX',
    '套利方向': 'Arb direction',
    '最大价差': 'Max spread',
    '最高费率 (多头付费)': 'Highest funding (longs pay)',
    '最低费率 (空头付费)': 'Lowest funding (shorts pay)',
    '涨幅 TOP5': 'Top 5 gainers',
    '跌幅 TOP5': 'Top 5 losers',
    '爆仓价': 'Liq price',
    '涨 /': 'Up /',
    '跌': 'Down',
    '下次刷新后显示变化': 'Changes appear after the next refresh',
    '按杠杆档位推断，分类表未收录': 'Inferred from the leverage tier — not in the category table',
    'OI排行 (当前值)': 'OI ranking (current)',
    '· 当前分位:': '· current percentile:',
    '· 最低:': '· low:',
    '· 最高:': '· high:',
    '鲸鱼成交 (2h)': 'Whale trades (2h)',
    '当期费率/8H': 'current funding/8H',
    '日内涨跌(UTC0起)': 'intraday change (from 00:00 UTC)',
    '永续合约': 'Perps',
    '=模型估算；该图为风险区间参考，非全市场精确分布。最大杠杆 40x。': '= model estimate. This chart is a risk-range reference, not an exact market-wide distribution. Max leverage 40x.',
    '维持保证金使用阶梯区间 0.45~1.35%，并按仓位规模动态映射；再用高斯核平滑成连续密度。': 'Maintenance margin uses the 0.45~1.35% tier range, mapped dynamically by position size, then smoothed into a continuous density with a Gaussian kernel.',
    '无合约': 'No contracts',
    '他': 'Other',
    '指': 'Index',
    '商': 'Cmdty',
    '汇': 'FX',
    '股?': 'Stock?',
    '指?': 'Index?',
    '商?': 'Cmdty?',
    '汇?': 'FX?',
    '他?': 'Other?',
    'H100算力价': 'H100 compute price',
    '云算力ETF': 'Cloud compute ETF',
    '算力ETF': 'Compute ETF',
    '内存现货价': 'Memory spot price',
    '半导体3倍多ETF': 'Semis 3x long ETF',
    '半导体ETF': 'Semis ETF',
    '能源ETF': 'Energy ETF',
    '铀矿ETF': 'Uranium miners ETF',
    '美股七雄ETF': 'Mag 7 ETF',
    '台湾ETF': 'Taiwan ETF',
    '日本ETF': 'Japan ETF',
    '巴西ETF': 'Brazil ETF',
    '韩国ETF': 'Korea ETF',
    '韩国3倍多ETF': 'Korea 3x long ETF',
    '印度Nifty50': 'India Nifty 50',
    '巴西IBOV': 'Brazil IBOV',
    '日经225': 'Nikkei 225',
    '韩国200': 'KOSPI 200',
    '标普500': 'S&P 500',
    '美元指数': 'Dollar index',
    '欧元/美元': 'EUR/USD',
    '美元/日元': 'USD/JPY',
    '美元/韩元': 'USD/KRW',
    '英镑/美元': 'GBP/USD',
    'WTI原油': 'WTI crude',
    '布伦特原油': 'Brent crude',
    '天然气': 'Natural gas',
    '欧洲天然气': 'European natural gas',
    '黄金': 'Gold',
    '白银': 'Silver',
    '钯金': 'Palladium',
    '铂金': 'Platinum',
    '铜': 'Copper',
    '铝': 'Aluminum',
    '铀': 'Uranium',
    '小麦': 'Wheat',
    '玉米': 'Corn',
    'USA稀土': 'USA rare earths',
    '台积电': 'TSMC',
    '三星': 'Samsung',
    'SK海力士': 'SK Hynix',
    '现代': 'Hyundai',
    '美光': 'Micron',
    '英伟达': 'Nvidia',
    '高通': 'Qualcomm',
    '应用材料': 'Applied Materials',
    '西部数据': 'Western Digital',
    '铠侠': 'Kioxia',
    '长鑫存储': 'CXMT',
    '兆易创新': 'GigaDevice',
    '揖斐电': 'Ibiden',
    '软银': 'SoftBank',
    '诺基亚': 'Nokia',
    '黑莓': 'BlackBerry',
    '戴尔': 'Dell',
    '礼来': 'Eli Lilly',
    '黑石': 'Blackstone',
    '阿里巴巴': 'Alibaba',
    '宇树科技 (pre-IPO)': 'Unitree (pre-IPO)',
    '智谱AI (pre-IPO)': 'Zhipu AI (pre-IPO)',

    // ── batch: dict_pages.json ──
    '10Y − 13W 国债收益率差': '10Y − 13W Treasury spread',
    '10Y/13W/SPY · 60s 刷新': '10Y/13W/SPY · 60s refresh',
    'Finnhub + Google · 近 48h': 'Finnhub + Google · last 48h',
    'Grok 检索近期 X · 非投资建议': 'Grok scans recent X · not investment advice',
    '读取 X 推文 · Grok 解析 · 匹配实时行情': 'Reads X posts · parsed by Grok · matched to live quotes',
    'Revenue预期': 'Revenue est.',
    '总 AUM': 'Total AUM',
    '成交额 ▼': 'Volume ▼',
    '涨跌% ▼': 'Change % ▼',
    '最近净流入': 'Latest net flow',
    '累计净流入': 'Cumulative net flow',
    '美股 BTC ETF': 'US BTC ETFs',
    '美股 ETH ETF': 'US ETH ETFs',
    '刚刚': 'just now',
    '首页': 'Home',
    '链上': 'On-chain',
    '预测': 'Predictions',
    '问': 'Ask',
    '看板': 'Dashboard',
    '公用': 'Utilities',
    '医疗': 'Health',
    '可选消费': 'Cons. disc.',
    '必需消费': 'Cons. staples',
    '地产': 'Real estate',
    '科技': 'Tech',
    '材料': 'Materials',
    '通信': 'Comms',
    '@EnHeng456 恩恒': '@EnHeng456',
    '@EnHeng456 嗯哼': '@EnHeng456',
    '@xiaomustock 小木': '@xiaomustock',
    '@xiaomustock 川沐': '@xiaomustock',
    '24h 成交额': '24h volume',
    'AI 分析': 'AI analysis',
    '🤖 RU7 AI 分析': '🤖 RU7 AI analysis',
    '正在分析...': 'Analyzing...',
    '重新分析': 'Re-run analysis',
    'Binance合约': 'Binance perps',
    'USDT 永续合约': 'USDT perpetual',
    'K线图表': 'Price chart',
    '多周期数据': 'Multi-timeframe',
    '1小时': '1h',
    '4小时': '4h',
    '日线': '1D',
    '周线': '1W',
    '开盘': 'Open',
    '收盘': 'Close',
    '最高': 'High',
    '最低': 'Low',
    '净流入/出': 'Net flow',
    '持仓量 (OI)': 'Open interest (OI)',
    '多头付空头': 'Longs pay shorts',
    '空头付多头': 'Shorts pay longs',
    '相关币种': 'Related coins',
    '☆ 自选': '☆ Watch',
    '全球事件预测 · 概率定价 · 实时赔率': 'Global event markets · probability pricing · live odds',
    'hotTag · Score · 活跃笔数': 'hotTag · Score · active transfers',
    '暂无明显方向': 'No clear direction',
    '大户暂时没有大动作，市场相对平静': 'No big whale moves for now — the market is relatively calm',
    '— 资金离场': '— money leaving',
    '从交易所提出(在囤)': 'Off exchange (accumulating)',
    '平衡': 'Balanced',
    '中性环境': 'Neutral regime',
    '正常仓位': 'normal sizing',
    '多': 'Long',
    '空': 'Short',
    '的池子。DeFiLlama 的 APY 是瞬时快照，LP 池常因单笔大额交易冲高数十倍，按标价年化排序会把这类池子全顶到最前面。': 'pools. DeFiLlama\'s APY is an instantaneous snapshot: a single large trade can spike an LP pool tens of times over, and sorting by the quoted APY would push exactly those pools to the top.',

    // ── batch: dict_changelog.json ──
    'RU7 更新日志': 'RU7 Changelog',
    '系统更新日志': 'System Changelog',
    'MoltBot + RU7 Dashboard 版本记录': 'Release history for MoltBot + the RU7 Dashboard',
    '核心变更：': 'Key change:',
    '新建': 'New',
    '删除': 'Removed',
    'LLM Trading Brain + 记忆宫殿 + Dashboard 实盘面板': 'LLM Trading Brain + Memory Palace + live dashboard panel',
    '全新 LLM 交易大脑——DeepSeek/Grok 驱动主观交易决策，配合空间化记忆宫殿持续进化，实时展示在信号面板': 'A new LLM trading brain — DeepSeek/Grok drive discretionary decisions, a spatial memory palace keeps it evolving, and everything shows up live on the signal panel',
    '— LLM 交易大脑核心，替代纯量化规则': '— the LLM trading core, replacing purely quantitative rules',
    '数据收集: 账户余额、持仓、Bybit 涨跌幅榜、6551.IO 新闻、OI/费率微观结构、Grok CT 情绪': 'Data collected: account balance, positions, the Bybit movers board, 6551.IO news, OI and funding microstructure, Grok CT sentiment',
    '安全网: $50 最大仓位 / 5x 杠杆 / 8 仓上限 / LLM 输出校验': 'Safety net: $50 max position / 5x leverage / 8 positions max / LLM output validation',
    '5 分钟循环，自动教训生成 + 策略自演化': 'A 5-minute loop with automatic lesson generation and strategy self-evolution',
    '记忆宫殿 (Memory Palace)': 'Memory Palace',
    '— 受 MemPalace 启发的空间化记忆': '— spatial memory inspired by MemPalace',
    '三翼: Coins（币种记忆）/ Catalysts（催化剂分类）/ Patterns（模式识别）': 'Three wings: Coins (per-symbol memory) / Catalysts (catalyst taxonomy) / Patterns (pattern recognition)',
    '分层加载 L0→L1→L2，避免 token 爆炸': 'Tiered loading L0→L1→L2 to keep token use from exploding',
    '自动归档 + 元认知统计（胜率/PnL/最赚最亏）': 'Automatic archiving plus meta-cognitive stats (win rate, PnL, best and worst trades)',
    'Dashboard Brain 面板': 'Dashboard Brain panel',
    '信号 tab 新增 🧠 Trading Brain 实盘卡片': 'The Signals tab gets a 🧠 Trading Brain live card',
    '实时展示: 权益 / 持仓 / 胜率 / 累计PnL / LLM思考 / 操作记录': 'Live view: equity / positions / win rate / cumulative PnL / LLM reasoning / action log',
    '数据源: VPS Brain API (:8899) → Vercel rewrite 代理': 'Source: VPS Brain API (:8899) proxied through a Vercel rewrite',
    'Moltbot 语音 + 保活': 'Moltbot voice + keep-alive',
    'Moltbot 新增 Groq Whisper 语音转文字，支持语音指令': 'Moltbot gains Groq Whisper speech-to-text, so voice commands work',
    '同时保活 Brain + Brain API': 'Keeps both the Brain and the Brain API alive',
    '统一信号 Eval 框架': 'Unified signal eval framework',
    '为所有信号源接入 AutoResearch 风格的 eval 反馈闭环，实现准确率自动追踪': 'Every signal source now feeds an AutoResearch-style eval loop, so accuracy is tracked automatically',
    '统一 Eval 追踪引擎': 'Unified eval tracking engine',
    '— 统一的信号准确率追踪框架': '— one framework for tracking signal accuracy',
    '每条信号记录入场价、预期方向、宏观环境标签（F&G 恐贪指数）': 'Each signal records its entry price, expected direction and macro-regime tag (the F&G index)',
    '4h / 24h 自动回查 Binance 实际价格，判定方向正确性': 'At 4h and 24h it re-checks the actual Binance price to score direction',
    '按 模式类型 / 等级(A/B/C) / 宏观环境(fear/neutral/greed) / 币种 四维统计': 'Stats along four axes: pattern type, tier (A/B/C), macro regime (fear/neutral/greed) and symbol',
    '每日自动推送全景准确率报告到 Telegram': 'A full accuracy report is pushed to Telegram daily',
    '数据上传 R2，看板可展示': 'Data is uploaded to R2 so the dashboard can render it',
    '5 个信号源接入追踪': 'Five signal sources wired into tracking',
    '信号源': 'Signal source',
    '追踪内容': 'What is tracked',
    '方向判定': 'Direction call',
    '洗盘/插针/阶梯/出货 → 4h/24h 方向': 'Shakeout / wick / ladder / distribution → 4h and 24h direction',
    '洗盘+阶梯=多，出货=空': 'Shakeout + ladder = long, distribution = short',
    'S1-S5 极端信号 → 4h/24h 准确率': 'S1–S5 extreme signals → 4h and 24h accuracy',
    'S5 反转=多，其余=空': 'S5 reversal = long, everything else = short',
    'A 级(双源确认) vs B 级(单源) 对比': 'Tier A (two sources) vs tier B (single source)',
    '全部做多信号': 'All long signals',
    '暴涨后回落? 暴跌后续跌?': 'Does a spike fade? Does a crash keep falling?',
    '逆向验证': 'Contrarian check',
    '推荐的网格币是否维持震荡': 'Whether recommended grid coins keep ranging',
    '均值回归': 'Mean reversion',
    'ru7dashboard 修复': 'ru7dashboard fixes',
    '添加 cron 配置 — 健康检查定时触发 + Telegram 告警': 'Added cron config — scheduled health checks plus Telegram alerts',
    '死代码 rewrite（被同名 serverless 函数覆盖）': 'dead rewrite (shadowed by a serverless function of the same name)',
    '修复 R2 挂载状态检测轮询': 'Fixed the R2 mount-status polling',
    '交易信号微观化重构': 'Trading signals rebuilt around microstructure',
    '用微观结构评分替代宏观 regime 判断': 'Microstructure scoring replaces the macro-regime call',
    '信号系统': 'Signal system',
    '移除宏观上下文依赖（SPY/VIX/DXY/Grok），移除 K 线形态(F3)和新闻情绪(F6)因子': 'Dropped the macro-context dependency (SPY/VIX/DXY/Grok) and removed the candlestick (F3) and news-sentiment (F6) factors',
    '新增 HL vs Binance 资金费率背离信号 (F8)': 'Added an HL vs Binance funding divergence signal (F8)',
    '新增社交热度因子：daily-hot.json 热门币排名 (F6)': 'Added a social-heat factor: the daily-hot.json trending ranking (F6)',
    '固定阈值 BULL_MIN=75 / BEAR_MAX=25，不再随 regime 浮动': 'Fixed thresholds BULL_MIN=75 / BEAR_MAX=25 instead of floating with the regime',
    '稳定性修复': 'Stability fixes',
    '修复 cron 自动更新：': 'Fixed the cron auto-update:',
    '修复 utils 导出缺失（fetchSignal、isRWAToken）导致脚本崩溃': 'Fixed missing utils exports (fetchSignal, isRWAToken) that crashed the scripts',
    '修复 cron-daily 未 source .env 导致 XAI_API_KEY 不可用': 'Fixed cron-daily not sourcing .env, which left XAI_API_KEY unavailable',
    'Alpha 过滤 + 数据安全': 'Alpha filtering + data safety',
    'Alpha→Futures 预测过滤 RWA/股票代币（SPY、NVDA 等不再误入候选）': 'Alpha→Futures predictions now filter out RWA and equity tokens (no more SPY or NVDA in the candidate list)',
    '数据收集器安全阀：cron 中断 >48h 恢复时不再批量清空数据': 'Safety valve in the collector: recovering from a >48h cron outage no longer wipes data in bulk',
    'CEX 理财产品实时化': 'Live CEX earn products',
    'Gate.io Uni Lending API（日利率 x365 年化）': 'Gate.io Uni Lending API (daily rate × 365)',
    'Bybit Flexible Savings / OKX Simple Earn 借贷利率接入': 'Wired in Bybit Flexible Savings and OKX Simple Earn lending rates',
    'Binance Simple Earn 公开 API（活期产品）': 'Binance Simple Earn public API (flexible products)',
    '爆仓热力图科学化': 'A more rigorous liquidation heatmap',
    'Log-Normal 杠杆分布模型（中位数 4x），多空比从资金费率推导': 'Log-normal leverage distribution (median 4x), with the long/short ratio derived from funding',
    '高斯核密度平滑：离散点 → 连续密度曲线': 'Gaussian kernel smoothing: discrete points → a continuous density curve',
    '双层显示：浅色=模型估算，亮色=真实鲸鱼爆仓价': 'Two layers: pale = model estimate, bright = real whale liquidation prices',
    'Hyperliquid 监控系统': 'Hyperliquid monitoring',
    '完整的 Hyperliquid 链上监控体系': 'A full on-chain monitoring stack for Hyperliquid',
    '做市商预警 3.0': 'Market-maker alerts 3.0',
    '预警分级 A/B/C 体系，A 级精简推送群聊': 'A/B/C alert tiers, with tier A pushed to the group in condensed form',
    '技术面交叉验证（支撑/阻力 + 做市行为）': 'Technical cross-checks (support and resistance plus market-making behavior)',
    '数据新鲜度自动校验，陈旧币跳过': 'Automatic freshness checks — stale symbols are skipped',
    '统一操盘简报': 'Unified trading brief',
    'Signal Brief — 合并技术面 + 资金面双路信号': 'Signal Brief — merges the technical and flow signal tracks',
    'A 级双源确认 / B 级单路高置信分级推送': 'Tier A needs two sources; tier B is a single high-confidence track',
    'BTC 上下文评分 + 情绪修正器': 'BTC context scoring plus a sentiment modifier',
    'Market Digest + 宏观预警': 'Market Digest + macro alerts',
    'Market Digest — 跨源资金面信号汇总': 'Market Digest — flow signals aggregated across sources',
    'Macro Alert — VIX/DXY/F&G 突变检测 + 宏观新闻聚合': 'Macro Alert — VIX/DXY/F&G shock detection plus macro news aggregation',
    'S-Tier 极端信号检测（5 种复合模式）': 'S-Tier extreme-signal detection (five composite patterns)',

    // ── batch: dict_atoms.json ──
    '宏观预警': 'Macro Alerts',
    '收集中...': 'collecting...',
    '多所ETH净流入': 'ETH inflows across exchanges',
    '多所ETH净流出': 'ETH outflows across exchanges',
    '近 2 天无相关中文新闻': 'No related news in the last 2 days',
    '无相关新闻': 'No related news',
    'RU7 · 美股终端': 'RU7 · US Equities Terminal',
    'RU7 Dashboard — 预测市场': 'RU7 Dashboard — Prediction Markets',
    'RU7 Dashboard — 链上分析': 'RU7 Dashboard — On-chain Analysis',
    '更新日志 — RU7': 'Changelog — RU7',
    'Hyperliquid 数据仪表板 — RU7': 'Hyperliquid Dashboard — RU7',

    // ── batch: dict_names.json ──,

    // ── batch: dict_gap.json ──
    '多头': 'Longs',
    '空头': 'Shorts',
    'XYZ100指数': 'XYZ100 Index',
    '股票?': 'Stock?',
    '输入代码后加载...': 'Enter a ticker to load',
    '蒸馏不准？重跑一次': 'Distillation off? Run it again',
    '↻ 重新蒸馏': '↻ Re-distill',
    '未从其发帖蒸馏出美股标的': 'No US tickers distilled from their posts',
    '公司': 'Company',
    '立场': 'Stance',
    '依据': 'Basis',
    '当日': 'Today',
    '看多': 'Bullish',
    '看空': 'Bearish',
    '持有': 'Holding',
    '已清': 'Exited',
    '标的': 'names',
    '· 持仓量 ÷ 24h 成交，倍数越高=仓位越沉、换手越低': '· OI ÷ 24h volume; higher = heavier positioning, lower turnover',
    '· 股票 / 商品的永续': '· perps on stocks / commodities',
    '· 多头付费，多头拥挤': '· longs pay; crowded long',
    '· 空头付费，空头拥挤': '· shorts pay; crowded short',
    '· 成交 ≥$1M': '· vol ≥ $1M',
    '标的代码': 'Symbol',

    // ── batch: dict_session.json ──
    '盘中': 'Open',
    '盘后': 'After-hours',
    '休市': 'Closed',
    '已收盘': 'market closed',
    '周末': 'weekend',

    // ── batch: dict_read.json ──
    '今日异动解读': 'Today\'s Outliers',
    '分析中...': 'Analyzing...',
    '解读失败': 'Read failed',

    // ── batch: dict_sm.json ──
    '多空对比（单标的）': 'Long/short (single asset)',
    'Top30 Trader 多空比（同一标的）': 'Top30 trader long/short ratio (same asset)',
    '扩展池': 'extended pool',

    // ── batch: dict_sm2.json ──
    '金额比': 'by notional',
    '条数比': 'by count'
  };

  // Strings assembled with live values. Anchored, so a partial match never fires.
  var RULES = [
    // ── /lp ──
    [/^(\d+) 个仓位$/, '$1 positions'],
    [/^(\d+) 个仓位 · 另有 (\d+) 个已关闭$/, '$1 positions · $2 more closed'],
    [/^(\d+)% 的仓位还在收手续费$/, '$1% still collecting fees'],
    [/^(\d+) 个交易对 · (.+)$/, '$1 pairs · $2'],
    [/^开仓至今 · 年化 (\S+)$/, 'since opening · $1 a year'],
    [/^年化 (\S+)$/, '$1 a year'],
    [/^合 (\S+) · 年化 (\S+)$/, '$1 on capital · $2 a year'],
    [/^(\d+) 个池子$/, '$1 pools'],
    [/^(\d+) 个地址$/, '$1 addresses'],
    [/^查询失败：(.+)$/, 'Lookup failed: $1'],
    [/^榜单加载失败：(.+)$/, 'Leaderboard failed to load: $1'],

    [/^近 (\S+)h 量比 ≥ (\S+) 且价格滞涨（±(\S+)%）· 量比 = 近 \S+h 成交额 \/ 前 (\S+)h 同期均额$/,
      'Volume ratio ≥ $2 over the last $1h with price flat (±$3%) · ratio = last $1h volume / average of the prior $4h'],
    [/^(\d+) \/ 扫描 (\d+)$/, '$1 / scanned $2'],
    [/^\.\.\. 还有 (\d+) 个$/, '... $1 more'],
    [/^(\d+) 个$/, '$1'],
    [/^USDT 永续 · 仅加密（股票商品另 (.+?)）$/, 'USDT perps · crypto only (stocks & commodities add $1)'],
    [/^24h 总爆仓 (.+)$/, 'Total 24h liquidations $1'],
    [/^多头 (\$.+)$/, 'Longs $1'],
    [/^空头 (\$.+)$/, 'Shorts $1'],
    [/^多 (\d+%)$/, 'Long $1'],
    [/^空 (\d+%)$/, 'Short $1'],
    [/^BTC 合约总持仓 (.+)$/, 'Total BTC open interest $1'],
    [/^全网 · 前 10 所 (.+)$/, 'all venues · top 10 $1'],
    [/^(\d+) 家交易所热钱包 ETH 存取（≥10 ETH(.*)）$/, 'Hot-wallet ETH deposits / withdrawals at $1 exchanges (≥10 ETH$2)'],
    [/^ · 覆盖近 (.+)$/, ' · last $1'],
    [/^USDT \+ USDC ≥\$10 万 进出交易所热钱包(.*)$/, 'USDT + USDC ≥$100K in / out of exchange hot wallets$1'],
    [/^⚠ 链上数据只覆盖到近 (.+)，不足以判方向，本卡不计入宏观 Regime$/, '⚠ On-chain data only covers the last $1 — too short to call a direction; excluded from the macro regime'],
    [/^(.+) 交易日 BTC 现货 ETF 净流入\/流出（T\+1 结算） · ⚠ IBIT 尚未报数，当日未完整$/, '$1 session BTC spot ETF net flow (T+1) · ⚠ IBIT not yet reported, day incomplete'],
    [/^近 (\S+) 持仓量增幅（按合约张数，剔除价格波动） · 仅加密$/, 'OI increase over $1 (by contracts, price-neutral) · crypto only'],
    [/^近 (\S+) 持仓量降幅（按合约张数，剔除价格波动） · 仅加密$/, 'OI decrease over $1 (by contracts, price-neutral) · crypto only'],
    [/^24h 高: (\S+) \/ 低: (\S+)$/, '24h high: $1 / low: $2'],
    [/^已复制: (.+)$/, 'Copied: $1'],
    [/^Alpha 新增: (.+)$/, 'New on Alpha: $1'],
    [/^Alpha 新增$/, 'New on Alpha'],
    [/^已导出 (.+)$/, 'Exported $1'],
    [/^已设置 (.+)$/, 'Alert set: $1'],
    [/^(\S+) 已涨到 (\S+) \(目标 (\S+)\)$/, '$1 rose to $2 (target $3)'],
    [/^(\S+) 已跌到 (\S+) \(目标 (\S+)\)$/, '$1 fell to $2 (target $3)'],
    [/^(\d+)天后$/, '$1d'],
    [/^全市场暂无 ≥\$(\S+) 鲸鱼成交$/, 'No whale trades ≥$$1 in all markets'],
    [/^无 (\S+) 持仓$/, 'No $t1 positions'],
    [/^Top(\d+)\/(\d+) (\S+)仓位(?: · (\S+))?$/, 'Top$1/$2 $t3 positions$4'],
    [/^2h事件样本 (\d+) 笔\(≥\$(\S+)\)$/, '2h event sample: $1 trades (≥$$2)'],
    [/^全样本多空 (\d+) 仓位 \/ (\d+) 地址$/, 'Full-sample L/S: $1 positions / $2 addresses'],
    [/^地址池 (\d+)（榜单(\d+) \+ 成交(\d+)），开始查持仓\.\.\.$/, 'Address pool $1 (leaderboard $2 + tape $3), loading positions...'],
    [/^查询持仓 (\d+)\/(\d+) · (\d+) 条持仓 · (\d+) 条爆仓线$/, 'Querying positions $1/$2 · $3 positions · $4 liq lines'],
    [/^搜索: \"(.+)\"$/, 'Search: "$1"'],
    [/^搜索: \"(.+)\" (.+)$/, 'Search: "$1" $2'],
    [/^(\d+) 个合约$/, '$1 contracts'],
    [/^Top(\d+)\/(\d+) (.+)$/, 'Top$1/$2 $3'],
    [/^没有 ≥ (.+) 的成交$/, 'No trades ≥ $1'],
    [/^大额成交加载失败: (.+)$/, 'Large-trade load failed: $1'],
    [/^持仓加载失败: (.+)$/, 'Position load failed: $1'],
    [/^爆仓数据加载失败: (.+)$/, 'Liquidation-data load failed: $1'],
    [/^加载失败: (.+)$/, 'Load failed: $1'],
    [/^查询持仓 (\d+)\/(\d+) · (\d+) 条持仓 · (\d+) 条爆仓线$/, 'Querying positions $1/$2 · $3 positions · $4 liq lines'],
    [/^地址池 (\d+)（榜单(\d+) \+ 成交(\d+)），开始查持仓\.\.\.$/, 'Address pool $1 (leaderboard $2 + tape $3), loading positions...'],
    [/^(.+) 无价格数据$/, '$1 has no price data'],
    [/^无 (.+) 数据$/, 'No $1 data'],
    [/^无 (.+) 持仓$/, 'No $t1 positions'],
    [/^暂无(.+)持仓$/, 'No $t1 positions'],
    [/^Top30\/(\d+) (多头|空头)仓位(?: · (.+))?$/, 'Top30/$1 $t2 positions$3'],
    [/^(\d+)笔\(24h缓存\)$/, '$1 trades (24h cache)'],
    [/^(\d+)源 · (.+) · (\d+)笔\(24h缓存\)$/, '$1 sources · $2 · $3 trades (24h cache)'],
    [/^搜索预测市场 \((.+)\)$/, 'Search prediction markets ($1)'],
    [/^(\d+)天后$/, '$1d'],
    [/^(\d+)次$/, '$1 times'],
    [/^(\d+\.?\d*)w次$/, '$1w times'],
    [/^(\d+)k次$/, '$1k times'],
    [/^流通: (.+)$/, 'Circulating: $1'],
    [/^总供应: (.+)$/, 'Total supply: $1'],
    [/^总量: (.+)$/, 'Max supply: $1'],
    [/^合约: (.+)$/, 'Contract: $1'],
    [/^排名 #(\d+)$/, 'Rank #$1'],
    [/^24h 总爆仓 (.+)$/, 'Total 24h liquidations $1'],
    [/^近 (\d+)h · (.+) · 按时间排序$/, 'Last $1h · $2 · sorted by time'],
    [/^Top (\d+) 持仓$/, 'Top $1 holdings'],
    [/^Top (\d+) 集中度$/, 'Top $1 concentration'],
    [/^(\d+) \/ 池内 (\d+)$/, '$1 / in watchlist $2'],
    [/^(\S+) 研判生成中…（首次约 (\d+)[–-](\d+) 秒）$/, '$1 analysis in progress... (first run usually $2-$3s)'],
    [/^研判请求失败：(.+)$/, 'Analysis request failed: $1'],
    [/^加载失败: (.+)$/, 'Load failed: $1'],
    [/^未找到 \"(.+)\" 相关市场$/, 'No markets found for "$1"'],
    [/^CoinGecko 返回 (\d+)$/, 'CoinGecko returned $1'],
    [/^配置 ALPHA_VANTAGE_API_KEY（(\d+)次\/天）$/, 'Configure ALPHA_VANTAGE_API_KEY ($1 calls/day)'],
    [/^(\d+) 天后$/, '$1 days'],
    [/^Top10\/(\d+) (.+)$/, 'Top10/$1 $2']
    ,[/^请求失败: (.+)$/, 'Request failed: $1']
    ,[/^请求失败 (.+)$/, 'Request failed $1']
    ,[/^(.+)加载失败: (.+)$/, '$t1 load failed: $2']
    ,[/^(.+)加载失败$/, '$t1 load failed']
    ,[/^(.+)获取失败$/, 'Failed to fetch $t1']
    ,[/^(.+)服务暂时不可用（(\d+)），请稍后再试$/, '$t1 service temporarily unavailable ($2), please try again later']
    ,[/^(.+)暂时不可用$/, '$t1 temporarily unavailable']
    ,[/^(.+)暂不可用$/, '$t1 unavailable']
    ,[/^(.+)未加载$/, '$t1 not loaded']
    ,[/^等待(.+)\.\.\.$/, 'Waiting for $t1...']
    ,[/^加载(.+)\.\.\.$/, 'Loading $t1...']
    ,[/^暂无(.+)数据$/, 'No $t1 data']
    ,[/^暂无(.+)$/, 'No $t1']
    ,[/^(.+)异常$/, '$t1 error']
    ,[/^网络错误，请稍后再试$/, 'Network error, please try again later']
    ,[/^邀请码错误，请重试$/, 'Invalid invite code, please retry']
    ,[/^邀请码服务暂时不可用（(\d+)），请稍后再试$/, 'Invite service temporarily unavailable ($1), please try again later']
    ,[/^无宏观异常数据$/, 'No macro anomaly data']
    ,[/^暂无新闻$/, 'No news']
    ,[/^源失败 (\d+)$/, 'Source failures $1']
    ,[/^部分数据源失败：(.+)$/, 'Partial source failures: $1']
    ,[/^连接失败: (.+)$/, 'Connection failed: $1']
    ,[/^Yahoo 加载失败: (.+)$/, 'Yahoo load failed: $1']
    ,[/^研判请求失败：(.+)$/, 'Analysis request failed: $1']
    ,[/^(\d+)分钟前$/, '$1m ago']
    ,[/^(\d+)小时前$/, '$1h ago'],
    // ── batch: rules_tabs.json ──
    [/^(\d+)天前$/, '$1d ago'],
    [/^(\d+)秒前$/, '$1s ago'],
    [/^检查(\d+)小时前$/, 'checked $1h ago'],
    [/^检查(\d+)分钟前$/, 'checked $1m ago'],
    [/^(\d+)h窗口$/, '$1h window'],
    [/^(\d+)币$/, '$1 coins'],
    [/^(\d+)个$/, '$1'],
    [/^(\d+)笔$/, '$1 transfers'],
    [/^(\d+)分$/, '$1 pts'],
    [/^(\d+)\/(\d+)天$/, '$1/$2 d'],
    [/^多(\d+)$/, 'Long $1'],
    [/^空(\d+)$/, 'Short $1'],
    [/^合约 (\d+)$/, 'Perps $1'],
    [/^震荡(\d+)\/(\d+)$/, 'Choppy $1/$2'],
    [/^趋势(\d+)\/(\d+)$/, 'Trending $1/$2'],
    [/^跨源共振 \((\d+)\)$/, 'Cross-source overlap ($1)'],
    [/^大幅异动 \((\d+)\)$/, 'Big movers ($1)'],
    [/^共(\d+)个异动$/, '$1 alerts total'],
    [/^展开全部 (\d+) 个 ▾$/, 'Expand all $1 ▾'],
    [/^查看全部 (\d+) 个 ▾$/, 'View all $1 ▾'],
    [/^查看具体转账记录 \((\d+)笔\)$/, 'View the transfers ($1)'],
    [/^还有 (\d+) 笔\.\.\.$/, '$1 more...'],
    [/^过去(\d+)小时 (\d+) 笔大额转账 \(>\$100万\)$/, 'Last $1h: $2 large transfers (>$1M)'],
    [/^卖 (\$\S+)$/, 'Sell $1'],
    [/^囤 (\$\S+)$/, 'Hoard $1'],
    [/^出货多于囤货 (\$\S+)$/, 'Distribution exceeds accumulation by $1'],
    [/^囤货多于出货 (\$\S+)$/, 'Accumulation exceeds distribution by $1'],
    [/^💵 新增 (\$\S+) 稳定币$/, '💵 $1 new stablecoins'],
    [/^💵\s*新增\s+(\$\S+)\s*稳定币\s*—\s*新钱入场，利好$/, '💵 $1 new stablecoins — new money entering, bullish'],
    [/^💵\s*新增\s+(\$\S+)\s*稳定币$/, '💵 $1 new stablecoins'],
    [/^🔥\s*销毁\s+(\$\S+)\s*稳定币\s*—\s*资金离场$/, '🔥 $1 stablecoins burned — money leaving'],
    [/^🔥\s*销毁\s+(\$\S+)\s*稳定币\s*—\s*money leaving$/, '🔥 $1 stablecoins burned — money leaving'],
    [/^🔥\s*销毁\s+(\$\S+)\s*稳定币$/, '🔥 $1 stablecoins burned'],
    [/^(\$\S+)\s*稳定币流出交易所\s*—\s*可能在囤U等机会$/, '$1 stablecoins leaving exchanges — likely waiting in stables for opportunities'],
    [/^(\$\S+)\s*稳定币流入交易所\s*—\s*可能提高短期卖压$/, '$1 stablecoins entering exchanges — may increase short-term sell pressure'],
    [/^入(\d+) \/ 出(\d+) ETH$/, 'In $1 / out $2 ETH'],
    [/^入交易所 (\$\S+) \/ 出交易所 (\$\S+)$/, 'To exchanges $1 / off exchanges $2'],
    [/^([+-][\d.]+%)\/格$/, '$1/grid'],
    [/^监控：(.+)$/, 'Watching: $t1'],
    [/^置信度 高 \((\d+)\)$/, 'Confidence high ($1)'],
    [/^置信度 中 \((\d+)\)$/, 'Confidence medium ($1)'],
    [/^置信度 低 \((\d+)\)$/, 'Confidence low ($1)'],
    [/^做多([A-Z]{2,5}) 做空([A-Z]{2,5})$/, 'Long $1 / short $2'],
    [/^综合评分 ([+-]?\d+)$/, 'Composite score $1'],
    [/^多空倾向 ([+-]?\d+)\s*$/, 'Long/short bias $1'],
    [/^恐贪 (\d+) (\S+)$/, 'F&G $1 $t2'],
    [/^波动率 ([\d.]+) (\S+)$/, 'Volatility $1 $t2'],
    [/^美元 ([\d.]+) (\S+)$/, 'Dollar $1 $t2'],
    [/^美债10年 (\S+) (\S+)$/, 'US 10Y $1 $t2'],
    [/^风险偏高 — (.+)$/, 'Elevated risk — $t1'],
    [/^风险偏低 — (.+)$/, 'Low risk — $t1'],
    [/^挤空反弹（空头爆仓 (\S+) vs 多头 (\S+)）$/, 'Short squeeze (shorts liquidated $1 vs longs $2)'],
    [/^多头挤压（多头爆仓 (\S+) vs 空头 (\S+)）$/, 'Long squeeze (longs liquidated $1 vs shorts $2)'],
    [/^(\S+) (-?[\d.]+%)$/, '$t1 $2'],
    [/^名义 ([\d.]+%) · (\$\S+) → (\$[\d.]+)\/年$/, 'Nominal $1 · $2 → $3/yr'],
    [/^(\$[\d.]+[KMB]?)\/年 · (\$[\d.]+[KMB]?)\/天$/, '$1/yr · $2/day'],
    [/^基础 ([\d.]+%)$/, 'Base $1'],
    [/^激励 ([\d.]+%) \(占(\d+%)\)$/, 'Incentives $1 ($2 of APY)'],
    [/^激励占 (\d+%)$/, 'incentives are $1 of APY'],
    [/^当前标价 ([\d.]+%)$/, 'Quoted now $1'],
    [/^现价是30日均值 ([\d.]+)倍$/, 'current is $1× the 30-day average'],
    [/^(\d+) 一般$/, '$1 fair'],
    [/^(\d+) 较稳$/, '$1 solid'],
    [/^(\d+) 很稳$/, '$1 stable'],
    [/^(\d+) 偏弱$/, '$1 weak'],
    [/^([\d.]+x) 尖峰$/, '$1 spike'],
    [/^([\d.]+x) 偏低$/, '$1 below avg'],
    [/^更新于 (\S+)$/, 'Updated $1'],
    [/^数据源：(.+)$/, 'Source: $1'],
    [/^综合 (4h|24h) · 近(\d+)天$/, 'All $1 · last $2d'],
    [/^样本 · 近(\d+)天$/, 'Samples · last $1d'],
    [/^近(\d+)天 (4h|24h)$/, 'Last $1d $2'],
    [/^最佳 · (.+)$/, 'Best · $1'],
    [/^名词：(.+)来源 Aster DEX 公开接口，OI 覆盖成交额前 (\d+) 个合约，2 分钟刷新。$/, 'Glossary: OI = notional value of open contracts (USD); Funding APR = 8h rate × 3 × 365; crowding = OI ÷ 24h volume. Source: Aster DEX public API, OI covers top $2 contracts by volume, 2-min refresh.'],
    [/^总持仓量 (.+)$/, 'Total OI $1'],
    [/^正费率占比 (\S+) · (.+)$/, 'Positive-funding share $1 · $2'],
    [/^来源：Aster DEX 公开接口 · OI 覆盖成交额前 (\d+) 个合约 · 2 分钟刷新$/, 'Source: Aster DEX public API · OI covers top $1 contracts by volume · 2-min refresh'],
    [/^热度 (\d)\/5$/, 'Heat $1/5'],
    [/^(\d+) 只$/, '$1 assets'],
    [/^(\d+) 只 · 上游不可用，显示快照$/, '$1 assets · upstream down, showing a snapshot'],
    [/^(\d+) 只有美股参照$/, '$1 with US reference'],
    [/^(\d+) 只活跃且有美股参照$/, '$1 active with US reference'],
    [/^(\d+) 个 24h 成交超 \$1k · 已排除同名仿盘与跨链资产，仿股票单独标注$/, '$1 with 24h volume over $$1k · same-ticker copycats and bridged assets excluded, stock mirrors tagged separately'],
    [/^(\d+) 个币超 1000 地址 · 最多 (\S+) (\S+)$/, '$1 coins with 1,000+ holders · most $2 $3'],
    [/^(\d+) 个币超 1000 地址$/, '$1 coins with 1,000+ holders'],
    [/^全部 (\d+)$/, 'All $1'],
    [/^纯 Meme (\d+)$/, 'Pure memes $1'],
    [/^与股票配对 (\d+)$/, 'Stock-paired $1'],
    [/^生态币 (\d+)$/, 'Ecosystem $1'],
    [/^仿股票 (\d+)$/, 'Stock mirrors $1'],
    [/^展开全部 (\d+) 个$/, 'Show all $1'],
    [/^收起，只看前 (\d+)$/, 'Collapse to top $1'],
    [/^整体换手 (.+?) · 持有地址 (.+)$/, 'Turnover $1 · holders $2'],
    [/^整体换手 (.+)$/, 'Turnover $1'],
    [/^链上市值 (.+)$/, 'On-chain mcap $1'],
    [/^链上代币数据暂不可用：(.+)$/, 'On-chain token data unavailable: $1'],
    [/^(\d+) 个 · (.+)$/, '$1 · $2'],
    [/^上币阶梯暂不可用：(.+)$/, 'Listing ladder unavailable: $1'],
    [/^转化 (.+?) · 掉队 (\d+)$/, '$1 advanced · $2 stalled'],
    [/^转化 (.+)$/, '$1 advanced'],
    [/^没经过上一级 (\d+)$/, '$1 without the previous gate'],
    [/^另有 (\d+) 个无法判定$/, '$1 more unverifiable'],
    [/^同名未核实 (\d+)$/, '$1 same-ticker, unverified'],
    [/^链上活跃度暂不可用：(.+)$/, 'Chain activity unavailable: $1'],
    [/(.*) · Blockscout 暂不可用，仅 RPC 实测$/, '$1 · Blockscout down, RPC sampling only'],
    [/^上游超时，这份名单可能不全，稍后自动补齐$/, 'Upstream timed out — this list may be incomplete and will fill in shortly'],
    [/^(\d+) 个交易日$/, '$1 trading days'],
    [/^上一完整日 (\S+)$/, 'Last full day $1'],
    [/^数据来源：(.+)$/, 'Source: $1'],
    // ── batch: rules_hyper.json ──
    [/^(\d+)多$/, '$1 long'],
    [/^(\d+)空$/, '$1 short'],
    [/^(\d+)% 上涨$/, '$1% up'],
    [/^(\d+)% 下跌$/, '$1% down'],
    [/^(\d+)条 · (\d+)天$/, '$1 rows · $2d'],
    [/^(\d+) 正费率$/, '$1 positive funding'],
    [/^(\d+) 负费率$/, '$1 negative funding'],
    [/^(\d+) 笔$/, '$1 trades'],
    [/^(\d+)交易员 · (\S+)$/, '$1 traders · $2'],
    [/^(\d+)日统计 · 平均:$/, '$1-day stats · avg:'],
    [/^· 正费率 (\d+)次 \/ 负费率 (\d+)次$/, '· positive funding $1× / negative $2×'],
    [/^鲸鱼实仓 (\$\S+)$/, 'Whale live positions $1'],
    [/^鲸鱼实际爆仓位 \(距当前价最近 · (\d+)Position\)$/, 'Actual whale liquidation levels (closest to spot · $1 positions)'],
    [/^OI \$(\S+) · 多(\d+)%\/空(\d+)% \(样本金额\)$/, 'OI $$1 · long $2% / short $3% (sample notional)'],
    [/^=样本实仓爆仓价（(\d+)仓位），$/, '= sampled live-position liq prices ($1 positions),'],
    [/^Address(\d+) · 杠杆样本(\d+) · 中位([\d.]+x) · MM (\S+) \(均值(\S+)\)$/, 'Addresses $1 · leverage sample $2 · median $3 · MM $4 (avg $5)'],
    [/^Top100\/(\d+) 高杠杆 \(收集中\.\.\.\)$/, 'Top100/$1 high leverage (collecting...)'],
    [/^最近更新: 行情 (\S+)$/, 'Last update: quotes $1'],
    [/^成交 (\S+)$/, 'trades $1'],
    [/^(\d+)仓位\/(\d+)地址\(榜单(\d+)\+成交(\d+)\)$/, '$1 positions / $2 addresses (leaderboard $3 + tape $4)'],
    [/^24H量≥\$1M\((\d+)币\)$/, '24H volume ≥$1M ($1 coins)'],
    [/^基于当前OI\((\S+)\)，杠杆分布优先使用最近7天样本（(\d+)条）拟合对数正态，样本不足回退默认参数。$/, 'Against current OI ($1), the leverage distribution is fitted as a lognormal from the last 7 days of samples ($2 rows); default parameters are used when samples are thin.'],
    [/^多空拆分优先使用该币种样本持仓金额（样本金额，样本(\d+)），不足时再参考资金费率\((\S+)\)。$/, 'The long/short split uses sampled position notional for this coin (sample $1); when that is thin it falls back to the funding rate ($2).'],
    [/^(\d+) 条$/, '$1 items'],
    [/^(\d+)提及$/, '$1 mentions'],
    [/^([\d.]+[KMB])股$/, '$1 sh'],
    [/^(\d+) 标的$/, '$1 names'],
    [/^距开盘 (\S+)$/, 'Opens in $1'],
    [/^距收盘 (\S+)$/, 'Closes in $1'],
    [/^数据拉取：(.+)$/, 'Fetched $1'],
    [/^更新 (\S+)$/, 'Updated $1'],
    [/^Finnhub 本周财报 · 池内 (\d+) 场 · 点击进 F9$/, 'Finnhub earnings this week · $1 in the watchlist · click through to F9'],
    [/^(.+?) ([+-][\d.]+%)$/, '$t1 $2'],
    [/^(\S+) ([+-]?[\d.]+%)$/, '$t1 $2'],
    [/^流动性 (\$\S+)$/, 'Liquidity $1'],
    [/^池内 (\d+) 场$/, '$1 in the watchlist'],
    // ── batch: rules_atoms.json ──
    [/^🔥 销毁 (\$\S+) 稳定币$/, '🔥 $1 stablecoins burned'],
    [/^💵 销毁 (\$\S+) 稳定币$/, '💵 $1 stablecoins burned'],
    [/^(.+) — RU7 Dashboard$/, '$t1 — RU7 Dashboard'],
    [/^RU7 Dashboard — (.+)$/, 'RU7 Dashboard — $t1'],
    // ── batch: rules_src.json ──
    [/^地址(\d+)$/, 'Addresses $1'],
    [/^杠杆样本(\d+)$/, 'leverage sample $1'],
    [/^中位([\d.]+)x$/, 'median $1x'],
    [/^MM ([\d.]+~[\d.]+%) \(均值([\d.]+%)\)$/, 'MM $1 (avg $2)'],
    [/^鲸鱼实际爆仓位 \(距当前价最近 · (\d+)仓位\)$/, 'Actual whale liquidation levels (closest to spot · $1 positions)'],
    [/^(\$[\d.,]+[KMB]?)\s*稳定币流出交易所\s*—\s*可能在囤U等机会(?:\s*)$/, '$1 stablecoins left exchanges — likely waiting in stables for opportunities'],
    [/^(\$[\d.,]+[KMB]?)\s*稳定币流入交易所\s*—\s*可能提高短期卖压(?:\s*)$/, '$1 stablecoins moved onto exchanges — short-term sell pressure may rise'],
    [/^(\d+)仓位$/, '$1 positions'],
    [/^(\d+)地址$/, '$1 addresses'],
    // ── batch: rules_gap.json ──
    [/^价差 ([\d.]+%)$/, 'Spread $1'],
    [/^(\d+) 个标的$/, '$1 names'],
    [/^([\d.]+)w次$/, '$1w times'],
    [/^([\d.]+)k次$/, '$1k times'],
    [/^24H量≥\$(\S+)\((\d+)币\)$/, '24H volume ≥$$1 ($2 coins)'],
    // ── batch: rules_session.json ──
    [/^距盘前 (\S+)$/, 'pre-market in $1'],
    [/^距收盘后 (\S+)$/, 'after-hours ends in $1'],
    // ── batch: rules_sm.json ──
    [/^(\d+)交易员\(扩展池\)$/, '$1 traders (extended pool)'],
    [/^(\d+)交易员$/, '$1 traders'],
    [/^(\S+)（Top(\d+)）$/, '$1 (Top$2)'],
    [/^（条数比 ([\d.]+%)）$/, '(by count $1)'],
    [/^（金额比 ([\d.]+%)）$/, '(by notional $1)'],
    // ── batch: rules_sm2.json ──
    [/^中性环境 — (.+)$/, 'Neutral regime — $t1'],
    [/^金额比 ([\d.]+%)$/, 'by notional $1'],
    [/^条数比 ([\d.]+%)$/, 'by count $1']
  ];
  // Fallback phrase replacements for mixed/runtime copy that fails exact/rules.
  var PHRASES = [
    ['加载中', 'Loading'],
    ['加载', 'Loading'],
    ['等待', 'Waiting for'],
    ['新增', 'new'],
    ['销毁', 'burned'],
    ['失败', 'failed'],
    ['错误', 'error'],
    ['异常', 'error'],
    ['超时', 'timeout'],
    ['重试', 'retry'],
    ['不可用', 'unavailable'],
    ['未加载', 'not loaded'],
    ['暂无', 'No'],
    ['稳定币', 'stablecoins'],
    ['数据', 'data'],
    ['请稍后再试', 'please try again later'],
    ['刷新中', 'Refreshing'],
    ['检查中', 'Checking'],
    ['市场', 'Market'],
    ['信号', 'Signals'],
    ['宏观', 'Macro'],
    ['链上分析', 'On-chain Analysis'],
    ['预测市场', 'Prediction Markets'],
    ['实时行情监控', 'Live Market Monitor'],
    ['交易信号', 'Trading Signals'],
    ['一站式信号摘要', 'Unified signal digest'],
    ['快速捕捉机会', 'Quick opportunity detection'],
    ['胜率', 'Win Rate'],
    ['盈亏', 'PnL'],
    ['信号数', 'Signals'],
    ['宏观环境', 'Macro Environment'],
    ['过去 24h 无宏观异常', 'No macro anomalies in the last 24h'],
    ['宏观突发新闻', 'Macro Breaking News'],
    ['做多/做空', 'Long/Short'],
    ['全市场持仓量', 'Total Market OI'],
    ['市场涨跌', 'Market Breadth'],
    ['涨跌排行榜', 'Price Change Ranking'],
    ['资金费极值', 'Funding Extremes'],
    ['涨跌幅', 'Price Change'],
    ['全市场行情', 'All-Market Quotes'],
    ['OI 变化', 'OI Change'],
    ['成交量变化', 'Volume Change'],
    ['输入币种', 'Enter symbol'],
    ['价差', 'Spread'],
    ['多头', 'Long'],
    ['空头', 'Short'],
    ['持仓', 'Positions'],
    ['仓位', 'Position'],
    ['地址', 'Address'],
    ['币种', 'Symbol'],
    ['方向', 'Side'],
    ['金额', 'Amount'],
    ['时间', 'Time'],
    ['买入', 'Buy'],
    ['卖出', 'Sell'],
    ['个合约', ' contracts'],
    ['口径切换中', 'Switching scope'],
    ['该分类暂无合约', 'No contracts in this category'],
    ['行情数据未加载', 'Market data not loaded'],
    ['Top30持仓: 等待数据', 'Top30 positions: waiting for data'],
    ['全样本多空: 等待数据', 'Full-sample L/S: waiting for data'],
    ['加密永续', 'Crypto Perps'],
    ['美股/商品/外汇', 'Stocks/Commodities/FX'],
    ['大额交易', 'Large Trades'],
    ['巨鲸仓位', 'Whale Positions'],
    ['爆仓热力', 'Liquidation Heatmap'],
    ['排序', 'Sort'],
    ['分类', 'Category'],
    ['股票', 'Stocks'],
    ['商品', 'Commodities'],
    ['外汇', 'FX'],
    ['指数', 'Indices'],
    ['其他', 'Other'],
    ['切换到此 tab 自动拉取', 'Switch to this tab to auto-load'],
    ['需要先加载巨鲸数据', 'Load whale data first'],
    ['输入邀请码解锁 AI 对话功能', 'Enter invite code to unlock AI chat'],
    ['每日免费 20 条，UTC 00:00 重置', '20 free messages/day, resets at 00:00 UTC'],
    ['获取邀请码', 'Get invite code'],
    ['输入消息开始对话', 'Type a message to start chat'],
    ['发送', 'Send'],
    ['点击复制', 'Click to copy'],
    ['收益与套利', 'Yield & Arbitrage'],
    ['闲置资金对比', 'Idle capital comparison'],
    ['费率套利', 'Funding arbitrage'],
    ['费率中位数', 'Median Funding'],
    ['套利机会', 'Arbitrage Opportunities'],
    ['DeFi 池', 'DeFi Pools'],
    ['更新于', 'Updated'],
    ['闲置资金去哪', 'Where to park idle capital'],
    ['费率套利机会', 'Funding Arbitrage Opportunities'],
    ['DeFi 收益排行', 'DeFi Yield Rankings'],
    ['全链 DeFi 协议收益', 'Cross-chain DeFi Protocol Yields'],
    ['全部类型', 'All Types'],
    ['稳定币', 'Stablecoins'],
    ['单币质押', 'Single Staking'],
    ['池', 'Pools'],
    ['不限可持续性', 'No Sustainability Filter'],
    ['一般以上', 'Moderate+'],
    ['较稳以上', 'Stable+'],
    ['很稳', 'Very Stable'],
    ['保守年化', 'Conservative APY'],
    ['30日均值', '30d Mean'],
    ['可持续性', 'Sustainability'],
    ['资金池', 'TVL'],
    ['类型 / 风险', 'Type / Risk'],
    ['收益构成', 'Yield Composition'],
    ['操作', 'Action'],
    ['设置价格提醒', 'Set Price Alert'],
    ['方向', 'Direction'],
    ['涨到 ≥', 'Rises to >='],
    ['跌到 ≤', 'Falls to <='],
    ['目标价', 'Target Price'],
    ['取消', 'Cancel'],
    ['确认', 'Confirm'],
    ['开始探索', 'Start exploring']
  ];

  // Prose: fragment-by-fragment translation reads badly across inline <span>s,
  // so these blocks are swapped whole.
  var BLOCKS = [
    ['.lp-intro',
      'What a market maker earns comes down to two things: the <span class="em">fees collected</span>, minus <span class="em">impermanent loss</span> (when the price moves, the pool automatically swaps your two tokens toward the worse-performing side — that shortfall is impermanent loss). What is left is <span class="em">what you actually made</span>. Every number on this page has <b>already happened</b> — none of it is one day of trading multiplied by 365.'],
    ['.lp-try',
      'Paste any address to see <b>every one of its market-making positions</b>: where the price currently sits inside the range, how much that position has collected in fees to date, how much impermanent loss took back, and whether it came out ahead. You can also open the <b>Follow the smart money</b> tab and click any row to look that address up.'],
    ['.lp-wal-note',
      '<b>How to read this table.</b> A <b>blue-chip LP</b> provides liquidity in large pools like WETH/USDC or WBTC/WETH, where the fees come from genuine trading volume — those are the ones worth studying. <b>Meme-coin LPs</b> are mostly scripted bots running hundreds of positions across new tokens: triple-digit fee APRs, but the turnover is brutal and any single pool can go to zero. Interesting to watch, not to copy. <b>Sampled capital</b> counts only positions whose price is still inside the range and that have been open for at least 7 days.'],
    ['#lpToolRevert',
      'The established attribution tool for market-making positions: fees, impermanent loss, net return, auto-compounding. This page is built on its public API.'],
    ['#lpToolAgent',
      'Tracks profitable market-making addresses and lets you open the same positions in one click. The smart-money table above is the same idea rebuilt here — but LP Agent can place the trade, this page only finds the people.'],
    ['#lpToolVfat',
      'Scans every farm and pool across chains and chains yield routes together — the workhorse for serious LPs. Its API requires auth, so the pool table above covers only the venues revert indexes.'],
    ['#lpToolFomo',
      'A social cross-chain trading app for watching what callers and whales are actually doing — useful for judging whether a new pool is worth entering or about to get rugged.'],
    ['.wm-story',
      '<p><span class="hl">RU7 Dashboard</span> is an open-source crypto + US-equity market dashboard: live prices, derivatives data, on-chain analytics, prediction markets and AI chat.</p>' +
      '<p>All data comes from public APIs or keys configured by whoever deploys it. <span class="hl">Information only — not investment advice.</span></p>'],
        ['.earn-note',
      'Sorted by <b>conservative APY</b> (the lower of the current APY and the 30-day average), with <b>pools scoring under 55 on sustainability</b> filtered out. ' +
      'The DeFiLlama APY is an instantaneous snapshot: one large trade can spike an LP pool tens of times over, and sorting by the quoted APY would push exactly those pools to the top. ' +
      'Sustainability combines the incentive share, APY volatility (sigma), how far the current value sits from the 30-day average, the projected direction from the model, impermanent loss, pool size and length of history. ' +
      'Daily and monthly figures are compounded, not the APY divided by 365 or 12.'],
    ['.data-src[data-i18n-hyper-src="1"]',
      'Data source: <a href="https://api.hyperliquid.xyz" target="_blank">Hyperliquid L1 API</a> (perpetual market data / OI / funding / trades / positions) + <a href="https://app.xyz.exchange" target="_blank">XYZ HIP-3 DEX</a> (traditional assets) + <a href="https://fapi.binance.com" target="_blank">Binance</a> / <a href="https://api.bybit.com" target="_blank">Bybit</a> (cross-exchange funding) · Liquidation heatmap: OI × dynamic leverage distribution (7d sample) + maintenance-margin tiers + sampled real positions · Whale trades: leaderboard top 15 · refresh cadence: quotes 90s / trades 120s / positions 180s / cross-exchange 60s / smart money 180s<br><span id="dataSrcInfo" style="color:var(--text3)"></span>']
  ];

  var ATTRS = ['title', 'placeholder', 'aria-label'];
  var SORT_ARROW = /( [↑↓])$/;
  // Coin symbols can be Chinese themselves (Alpha lists tokens like 人生K线),
  // so never touch a node that is holding a symbol.
  var SYM_SEL = '[data-sym],.sym,.sr-sym,.wl-sym,.kc-sym,.al-sym,.cg-oi-sym,.bp-sym,.s[onclick],.fr>span.s,.vr>span.s,.read-sym';
  // …except in a header row, where the same classes carry column labels.
  var HEAD_SEL = '.kr-hd,thead,.cd-h,.cg-fund-hd';
  // Content, not copy: news headlines, chat, LLM answers, KOL posts, market
  // questions, trending rows, coin names. A dictionary must never rewrite these
  // — half-translating a Chinese headline is worse than leaving it alone.
  var DATA_SEL = [
    '.ni-title', '.nw-t',                      // news headlines
    '.cm:not(.system)',                        // chat turns (system notices are ours)
    '#aiContent', '.ai-content', '.ai-sum',    // LLM prose
    '.kol-sum-t', '.kr-name', '.kr-reason',    // KOL distillation output
    '#screenResult',                           // AI screener answer
    '.hr-zh', '.hr-en', '.mkt-q', '.mq',       // prediction-market questions
    '.pb-sym'                                  // on-chain token symbols
  ].join(',');
  var SKIP_TAGS = { SCRIPT: 1, STYLE: 1, CANVAS: 1 };
  // A textarea's text is the user's own value — translate its placeholder, never
  // its contents.
  var TEXT_ONLY_SKIP = { TEXTAREA: 1 };
  // 汉字 + 全角标点。全角括号/顿号出现在英文界面同样刺眼(BTC（Top30）),
  // 而且审计口径本来就把它们算进来 —— 两边必须一致,否则又是一个盲区。
  var HAS_CJK = /[一-鿿　-〿！-･]/;

  var origText = new WeakMap();  // text node -> Chinese original
  var origAttr = new WeakMap();  // element   -> { attr: Chinese original }
  var origHtml = new WeakMap();  // element   -> Chinese innerHTML
  var lang = 'zh';
  var origTitle = null;
  var observer = null;
  var busy = false;

  // $1..$9 = raw capture, $t1..$t9 = capture translated recursively. A rule whose
  // $tN capture has no translation counts as no match, so a more specific rule
  // further down still gets its turn.
  function expand(tpl, m) {
    var failed = false;
    // '$$' 是字面美元符：规则里写 '$$1k' 要得到 '$1k'，不加这条会被当成 '$' + 第 1 组 → '$3k'
    var out = tpl.replace(/\$\$|\$t(\d)|\$(\d)/g, function (all, ti, pi) {
      if (all === '$$') return '$';
      if (ti) {
        var v = m[+ti];
        var t = v == null ? null : phrase(v);
        if (t == null) { failed = true; return all; }
        return t;
      }
      return m[+pi] == null ? '' : m[+pi];
    });
    return failed ? null : out;
  }

  // A generic rule can match before a specific one and leave Chinese behind
  // (e.g. /^Top(\d+)\/(\d+) (.+)$/ on "Top100/1408 高杠杆"). Keep scanning for a
  // rule that translates the whole thing, and only fall back to the partial.
  function byRule(s) {
    var partial = null;
    for (var i = 0; i < RULES.length; i++) {
      var m = RULES[i][0].exec(s);
      if (!m) continue;
      var out = expand(RULES[i][1], m);
      if (out == null) continue;
      if (!HAS_CJK.test(out)) return out;
      if (partial == null) partial = out;
    }
    return partial;
  }

  // Composites joined with " · " (pool sustainability reasons, regime summaries)
  // are combinatorial — translate them piece by piece instead of listing every
  // mix. A segment with no entry is left as it is: a Chinese source name beside
  // an English clause still beats an all-Chinese line, and the audit still
  // flags whatever is left.
  var SEPS = [' · ', '，', ', ', ' + '];
  function bySegments(s) {
    for (var i = 0; i < SEPS.length; i++) {
      var sep = SEPS[i];
      if (s.indexOf(sep) < 0) continue;
      var parts = s.split(sep);
      var all = true, changed = false;
      var out = parts.map(function (p) {
        if (!HAS_CJK.test(p)) return p;          // timestamps, tickers, counts
        var t = phrase(p.trim());
        if (t == null) { all = false; return p; }
        changed = true;
        return t;
      });
      if (!changed) all = false;
      // every piece must have an entry — a partly-translated line is a bug,
      // not a feature (it also hid missing entries from the audit)
      if (all) return out.join(sep === '，' ? ', ' : sep);
    }
    return null;
  }

  // Last resort: substring swaps. Only accepted when the result has NO Chinese
  // left — a half-swapped news headline would read worse than the original.
  var UI_SHELL_RE = /加载|等待|失败|错误|异常|不可用|未加载|暂无|重试|超时|点击|刷新|切换|排序|分类|设置|确认|取消|输入|稳定币流入交易所|稳定币流出交易所|新钱入场|资金离场/;
  // RETIRED (kept for reference, intentionally not called): word-by-word
  // substring swapping cannot tell UI copy from content, so it mangled news
  // headlines, KOL posts and LLM answers. Missing copy now surfaces in the
  // audit as untranslated instead of being half-rewritten.
  function bySubstring(s) {
    if (!UI_SHELL_RE.test(s)) return null;
    var mixed = s;
    var hit = false;
    for (var j = 0; j < PHRASES.length; j++) {
      var from = PHRASES[j][0];
      if (mixed.indexOf(from) !== -1) {
        mixed = mixed.split(from).join(PHRASES[j][1]);
        hit = true;
      }
    }
    if (!hit || mixed === s) return null;
    if (HAS_CJK.test(mixed) && !/失败|错误|异常|不可用|加载|等待|暂无|重试|超时/.test(s)) return null;
    return mixed;
  }

  // HTML puts newlines and indentation inside text nodes, so a paragraph in the
  // markup rarely equals the dictionary key byte for byte. Match on collapsed
  // whitespace as a second pass.
  var NORM = null;
  function normKey(s) { return s.replace(/\s+/g, ' ').trim(); }
  function buildNorm() {
    NORM = {};
    for (var k in EXACT) {
      if (!Object.prototype.hasOwnProperty.call(EXACT, k)) continue;
      var n = normKey(k);
      if (n !== k && !Object.prototype.hasOwnProperty.call(NORM, n)) NORM[n] = EXACT[k];
      else if (!Object.prototype.hasOwnProperty.call(NORM, n)) NORM[n] = EXACT[k];
    }
  }

  function phrase(s) {
    if (!s) return null;
    if (Object.prototype.hasOwnProperty.call(EXACT, s)) return EXACT[s];
    if (NORM == null) buildNorm();
    var nk = normKey(s);
    if (nk !== s && Object.prototype.hasOwnProperty.call(NORM, nk)) return NORM[nk];
    var out = byRule(s);
    if (out != null) return out;
    return bySegments(s);
  }

  function translate(s) {
    if (!s) return null;
    var lead = s.match(/^\s*/)[0];
    var tail = s.match(/\s*$/)[0];
    var body = s.slice(lead.length, s.length - tail.length);
    if (!body || !HAS_CJK.test(body)) return null;
    var arrow = '';
    var m = body.match(SORT_ARROW);
    if (m) { arrow = m[1]; body = body.slice(0, -arrow.length); }
    var out = phrase(body);
    return out == null ? null : lead + out + arrow + tail;
  }

  // Holds a live coin symbol → its text is data, not copy (attributes are still
  // ours: the ★ button's title lives on the same element).
  function isSymHolder(el) {
    try { return el.matches(SYM_SEL) && !el.closest(HEAD_SEL); } catch (e) { return false; }
  }

  function doText(node) {
    var raw = origText.has(node) ? origText.get(node) : node.nodeValue;
    var out = translate(raw);
    if (out == null || out === node.nodeValue) return;
    if (!origText.has(node)) origText.set(node, raw);
    node.nodeValue = out;
  }

  function doAttrs(el) {
    for (var i = 0; i < ATTRS.length; i++) {
      var a = ATTRS[i];
      if (!el.hasAttribute(a)) continue;
      var store = origAttr.get(el);
      var raw = (store && store[a] != null) ? store[a] : el.getAttribute(a);
      var out = translate(raw);
      if (out == null || out === el.getAttribute(a)) continue;
      if (!store) { store = {}; origAttr.set(el, store); }
      if (store[a] == null) store[a] = raw;
      el.setAttribute(a, out);
    }
  }

  function isDataNode(el) {
    try { return el.matches(DATA_SEL) || !!el.closest(DATA_SEL); } catch (e) { return false; }
  }

  function walk(node) {
    if (!node) return;
    if (node.nodeType === 3) {
      if (node.parentElement && isDataNode(node.parentElement)) return;
      doText(node);
      return;
    }
    if (node.nodeType !== 1 || SKIP_TAGS[node.tagName]) return;
    if (isDataNode(node)) return;
    doAttrs(node);
    if (TEXT_ONLY_SKIP[node.tagName]) return;
    if (isSymHolder(node)) {
      // The node's own text is the coin symbol (can be Chinese: 人生K线), but its
      // child elements are copy — the tokenized-stock cards put a category badge
      // inside the symbol span. Recurse into elements, leave direct text alone.
      for (var sn = node.firstChild; sn; sn = sn.nextSibling) {
        if (sn.nodeType === 1) walk(sn);
      }
      return;
    }
    for (var n = node.firstChild; n; n = n.nextSibling) {
      if (n.nodeType === 3) doText(n);
      else if (n.nodeType === 1) walk(n);
    }
  }

  function doBlocks() {
    for (var i = 0; i < BLOCKS.length; i++) {
      var el = document.querySelector(BLOCKS[i][0]);
      if (!el || el.innerHTML === BLOCKS[i][1]) continue;
      if (!origHtml.has(el)) origHtml.set(el, el.innerHTML);
      el.innerHTML = BLOCKS[i][1];
    }
  }

  function restoreAll(root) {
    var w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, null);
    var n = root;
    do {
      if (n.nodeType === 3) {
        if (origText.has(n)) n.nodeValue = origText.get(n);
      } else if (n.nodeType === 1) {
        var store = origAttr.get(n);
        if (store) for (var a in store) if (store[a] != null) n.setAttribute(a, store[a]);
      }
    } while ((n = w.nextNode()));
    for (var i = 0; i < BLOCKS.length; i++) {
      var el = document.querySelector(BLOCKS[i][0]);
      if (el && origHtml.has(el)) el.innerHTML = origHtml.get(el);
    }
  }

  function observe() {
    observer.observe(document.body, {
      childList: true, subtree: true, characterData: true,
      attributes: true, attributeFilter: ATTRS
    });
  }

  function run(nodes) {
    if (busy) return;
    busy = true;
    if (observer) observer.disconnect();
    try {
      for (var i = 0; i < nodes.length; i++) walk(nodes[i]);
      doBlocks();
    } catch (e) { console.warn('[i18n]', e); }
    if (observer && lang === 'en') observe();
    busy = false;
  }

  function onMutations(records) {
    if (lang !== 'en' || busy) return;
    var todo = [];
    for (var i = 0; i < records.length; i++) {
      var r = records[i];
      if (r.type === 'childList') {
        for (var j = 0; j < r.addedNodes.length; j++) todo.push(r.addedNodes[j]);
      } else if (r.target) {
        todo.push(r.target);
      }
    }
    if (todo.length) run(todo);
  }

  function apply(next) {
    var prev = lang;
    lang = (next === 'en') ? 'en' : 'zh';
    // Text can be swapped in place, but Chinese *data* (news headlines, LLM
    // answers) has to be re-fetched in the new language — pages listen for this.
    if (prev !== lang && typeof document !== 'undefined' && document.dispatchEvent) {
      try {
        document.dispatchEvent(new CustomEvent('ru7:langchange', { detail: { lang: lang } }));
      } catch (e) {}
    }
    if (!document.body) {
      // called from <head> — wait for a body to sweep
      document.addEventListener('DOMContentLoaded', function () { apply(lang); });
      return;
    }
    if (lang === 'en') {
      if (!observer) observer = new MutationObserver(onMutations);
      // the tab title counts too (index.html sets its own via I18N)
      if (origTitle == null) origTitle = document.title;
      var t = translate(origTitle);
      if (t != null) document.title = t;
      run([document.body]);
    } else {
      if (origTitle != null) document.title = origTitle;
      if (observer) observer.disconnect();
      busy = true;
      try { restoreAll(document.body); } catch (e) { console.warn('[i18n]', e); }
      busy = false;
    }
  }

  function detectPreferredLang() {
    try {
      var p = (location.pathname || '').toLowerCase();
      if (p === '/en' || p.indexOf('/en/') === 0) return 'en';
      if (p === '/zh' || p.indexOf('/zh/') === 0) return 'zh';
      var q = new URLSearchParams(location.search).get('lang');
      if (q === 'en' || q === 'zh') return q;
      var s = localStorage.getItem('ru7.lang');
      if (s === 'en' || s === 'zh') return s;
    } catch (e) {}
    return 'zh';
  }

  // The first sweep runs from init() when available. This DOMContentLoaded hook
  // is a resilient fallback so translation still works if the page init flow fails.
  document.addEventListener('DOMContentLoaded', function () {
    var pref = detectPreferredLang();
    if (pref === 'en') {
      apply('en');
      try {
        var btn = document.getElementById('langBtn');
        if (btn) btn.textContent = '中文';
      } catch (e) {}
    } else if (lang === 'en') {
      run([document.body]);
    }
  });

  window.RU7I18N = {
    apply: apply,
    t: translate,
    lang: function () { return lang; },
    // isEN() reflects the applied language; prefEN() answers "does this reader
    // want English" even before the first sweep, so a fetch fired during page
    // init still asks the API/LLM for English.
    isEN: function () { return lang === 'en' || detectPreferredLang() === 'en'; },
    prefEN: function () { return detectPreferredLang() === 'en'; },
    dict: EXACT,
    rules: RULES
  };
})();
