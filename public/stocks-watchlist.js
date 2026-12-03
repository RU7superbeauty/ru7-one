/** RU7 美股观察池 — 供 /stocks 引用，约 400+ 标的 */
window.STOCKS_WATCH = {
  index: [
    'SPY', 'QQQ', 'IWM', 'DIA', 'VOO', 'VTI', 'RSP', 'MDY', 'IJH', 'IJR',
    '^VIX', '^TNX', '^GSPC', '^IXIC', '^DJI', '^RUT', '^NYA', '^FVX',
  ],
  etf: [
    'XLK', 'XLF', 'XLE', 'XLV', 'XLI', 'XLY', 'XLP', 'XLB', 'XLU', 'XLRE',
    'ARKK', 'ARKG', 'ARKW', 'SOXL', 'SOXS', 'TQQQ', 'SQQQ', 'SPXL', 'SPXS',
    'IBIT', 'GBTC', 'ETHA', 'BITO', 'GLD', 'SLV', 'USO', 'UNG', 'TLT', 'HYG',
    'SMH', 'XBI', 'KRE', 'XRT', 'ITB', 'GDX', 'GDXJ', 'EWY', 'FXI', 'KWEB',
  ],
  mag7: [
    'NVDA', 'AAPL', 'MSFT', 'GOOGL', 'GOOG', 'AMZN', 'META', 'TSLA', 'BRK-B',
    'AVGO', 'ORCL', 'ADBE', 'CRM', 'NFLX', 'AMD', 'INTC', 'QCOM', 'TXN',
    'AMAT', 'LRCX', 'KLAC', 'MU', 'ASML', 'TSM', 'IBM', 'CSCO', 'NOW', 'INTU',
    'UBER', 'ABNB', 'BKNG', 'ISRG', 'VRTX', 'REGN', 'SNPS', 'CDNS', 'MRVL',
  ],
  semis: [
    'MRVL', 'ARM', 'SMCI', 'ON', 'MCHP', 'NXPI', 'ADI', 'MPWR', 'SWKS', 'QRVO',
    'ENTG', 'TER', 'AMKR', 'WOLF', 'CRDO', 'LSCC', 'RMBS', 'SNDK', 'CRWV',
    'STM', 'GFS', 'UMC', 'ASX', 'MTSI', 'SLAB', 'SITM', 'ALGM', 'PI', 'FORM',
    'ACLS', 'CAMT', 'ONTO', 'MKSI', 'COHR', 'LITE', 'CIEN', 'AAOI', 'POET',
  ],
  software: [
    'SNOW', 'DDOG', 'NET', 'ZS', 'PANW', 'CRWD', 'FTNT', 'OKTA', 'MDB', 'TEAM',
    'WDAY', 'HUBS', 'VEEV', 'TYL', 'ADSK', 'ANSS', 'PTC', 'ROP', 'CDW', 'GDDY',
    'DOCU', 'ZM', 'U', 'PATH', 'AI', 'PLTR', 'BILL', 'PCTY', 'MANH', 'CPAY',
  ],
  finance: [
    'JPM', 'BAC', 'WFC', 'GS', 'MS', 'C', 'BLK', 'SCHW', 'AXP', 'V', 'MA',
    'PYPL', 'COIN', 'HOOD', 'SOFI', 'AFRM', 'UPST', 'SQ', 'COF', 'USB', 'PNC',
    'TFC', 'BK', 'STT', 'ICE', 'CME', 'MCO', 'SPGI', 'MSCI', 'CB', 'PGR', 'MET',
    'AIG', 'ALL', 'TRV', 'AFL', 'PRU', 'MMC', 'AON', 'WTW', 'FIS', 'FI', 'GPN',
  ],
  consumer: [
    'WMT', 'COST', 'TGT', 'HD', 'LOW', 'NKE', 'SBUX', 'MCD', 'KO', 'PEP',
    'DIS', 'CMG', 'LULU', 'DASH', 'MAR', 'HLT', 'YUM', 'DPZ', 'CMCSA', 'CHTR',
    'TJX', 'ROST', 'DG', 'DLTR', 'EL', 'PG', 'CL', 'KMB', 'MDLZ', 'KHC', 'GIS',
    'HSY', 'MNST', 'STZ', 'BF-B', 'TAP', 'PM', 'MO', 'CLX', 'CHD', 'CAG',
  ],
  energy: [
    'XOM', 'CVX', 'COP', 'SLB', 'EOG', 'OXY', 'MPC', 'VLO', 'PSX', 'HAL',
    'DVN', 'FANG', 'HES', 'BKR', 'KMI', 'WMB', 'OKE', 'TRGP', 'LNG', 'APA',
    'CTRA', 'MTDR', 'PR', 'CHRD', 'OVV', 'AR', 'RRC', 'SWN', 'EQT', 'CNX',
  ],
  bio: [
    'LLY', 'UNH', 'JNJ', 'PFE', 'MRNA', 'ABBV', 'BMY', 'AMGN', 'GILD', 'BIIB',
    'REGN', 'VRTX', 'ISRG', 'CVS', 'CI', 'HUM', 'ELV', 'CNC', 'MOH', 'DVA',
    'HCA', 'UHS', 'THC', 'GEHC', 'DXCM', 'IDXX', 'IQV', 'A', 'MTD', 'WAT',
    'ZBH', 'SYK', 'BSX', 'MDT', 'ABT', 'TMO', 'DHR', 'ILMN', 'EXAS', 'NBIX',
  ],
  industrial: [
    'BA', 'CAT', 'DE', 'GE', 'HON', 'UPS', 'FDX', 'LMT', 'RTX', 'NOC', 'GD',
    'MMM', 'EMR', 'ETN', 'PH', 'CMI', 'PCAR', 'FAST', 'ITW', 'ROK', 'AME',
    'IR', 'DOV', 'SWK', 'GNRC', 'JCI', 'CARR', 'OTIS', 'TT', 'WM', 'RSG',
    'CSX', 'UNP', 'NSC', 'DAL', 'UAL', 'LUV', 'AAL', 'UBER', 'LYFT', 'CPRT',
  ],
  reit: [
    'AMT', 'PLD', 'EQIX', 'SPG', 'O', 'WELL', 'PSA', 'DLR', 'VICI', 'AVB',
    'EQR', 'ESS', 'MAA', 'UDR', 'CPT', 'INVH', 'ARE', 'BXP', 'VTR', 'DOC',
  ],
  telecom: ['T', 'VZ', 'TMUS', 'CMCSA', 'CHTR', 'EA', 'TTWO', 'RBLX', 'MTCH'],
  china: [
    'BABA', 'JD', 'PDD', 'BIDU', 'NIO', 'XPEV', 'LI', 'BILI', 'TME', 'FUTU',
    'NTES', 'TCOM', 'VIPS', 'YUMC', 'ZTO', 'BEKE', 'EDU', 'TAL', 'KC', 'DQ',
  ],
  highvol: [
    'GME', 'AMC', 'RIVN', 'LCID', 'RDDT', 'APP', 'HIMS', 'CVNA', 'MSTR', 'SNAP',
    'ROKU', 'PINS', 'TTD', 'SHOP', 'GRAB', 'MELI', 'AFRM', 'UPST', 'OPEN', 'DNA',
    'IONQ', 'RGTI', 'QBTS', 'SMR', 'OKLO', 'RKLB', 'ASTS', 'SOUN', 'BBAI', 'BIGC',
  ],
  custom: [],
};

/** AI 概念篮子 — 跨组标签（非互斥分组），供 /stocks「AI概念」筛选 + 热力图瓦片。
 *  四簇：算力/GPU · 模型平台 · AI 软件应用 · AI 基建(电力/散热/核电) */
window.STOCKS_AI = [
  // 算力 / GPU / 半导体设备 / 光通信
  'NVDA', 'AMD', 'AVGO', 'MRVL', 'SMCI', 'DELL', 'ARM', 'TSM', 'MU', 'ASML',
  'LRCX', 'AMAT', 'KLAC', 'CRDO', 'ANET', 'COHR', 'LITE', 'CIEN', 'CRWV',
  // 模型 / 平台 / 超大盘
  'MSFT', 'GOOGL', 'META', 'AMZN', 'ORCL', 'PLTR', 'AI', 'TSLA',
  // AI 软件 / 应用
  'NOW', 'CRM', 'ADBE', 'SNOW', 'DDOG', 'APP', 'PATH',
  // AI 基建：电力 / 散热 / 核电
  'VRT', 'ETN', 'GEV', 'CEG', 'VST', 'NRG', 'TLN', 'SMR', 'OKLO',
];

/** 超大盘有序列表（按市值近似排序）— 供 /stocks「Top 市值」榜实时渲染 */
window.STOCKS_MEGACAP = [
  'NVDA', 'AAPL', 'MSFT', 'GOOGL', 'AMZN', 'META', 'AVGO', 'TSLA', 'BRK-B',
  'LLY', 'JPM', 'WMT', 'V', 'ORCL', 'MA', 'XOM', 'NFLX', 'COST', 'JNJ',
  'HD', 'PG', 'BAC', 'ABBV', 'CVX', 'KO', 'AMD', 'CRM', 'TSM', 'WFC',
];
