const ALPHA_URL='/api/alpha?slim=1',YAHOO_URL='/api/yahoo',FNG_URL='/api/fng',BINANCE_URL='/api/binance',REFRESH_MS=60000,FNG_CACHE_MS=300000;
// (2026-09-05) removed unused direct fapi.binance.com constant — all Binance data goes through /api/*
const RWA_BASES=new Set(['SPY','QQQ','NVDA','TSLA','AAPL','MSFT','GOOGL','AMZN','META','AMD','NFLX','COIN','MSTR','PLTR','IWM','DIA','BABA','INTC','PYPL','SQ','UBER','ABNB','XAU','XAG','XPT','XPD','CL','BRT','BRN','NG','HG','WTI','MU','TSM','AVGO','HOOD','EWY','EWZ','FXI','ARKK','TQQQ','SQQQ','SOXL','SOXS']);
const BLOCKED_SYMS=new Set(['BTG','BTGUSDT','ALPACA','ALPACAUSDT','ALPHA','ALPHAUSDT','BNX','BNXUSDT','FTM','FTMUSDT','MATIC','MATICUSDT','OM','OMUSDT','LIT','LITUSDT']);
// 非加密标的（代币化美股/韩股/商品/指数永续）判定。
// 主口径：/api/binance 用 Binance exchangeInfo.underlyingType 打的 ut 标记 → state.tradfi（171 个）。
// RWA_BASES 只是兜底：手维护的名单跟不上上新速度，曾漏掉 137 个（SNDK/SKHYNIX/ADBE/COPPER…），
// 直接把股票塞进了加密涨幅榜、成交额榜、OI 榜和韩所候补。
function isRWA(sym){const u=(sym||'').toUpperCase().replace(/USDT$/,'');if(state.tradfi&&state.tradfi.has(u))return true;return RWA_BASES.has(u)||(u.endsWith('ON')&&RWA_BASES.has(u.slice(0,-2)));}
function isBlocked(sym){return BLOCKED_SYMS.has((sym||'').toUpperCase().replace('USDT',''))||BLOCKED_SYMS.has((sym||'').toUpperCase());}

// futures = 仅加密永续（所有排行榜/KPI 用这个）；futuresAll = 含代币化股票商品（搜索 + TradFi 卡片用）
// tradfi = 非加密标的的 base 集合，来自 /api/binance 的 ut 标记
let state={alpha:[],alphaAll:[],futures:[],futuresAll:[],spot:[],funding:[],fundingAll:[],fng:null,fngTs:0,upbit:new Set(),bithumb:new Set(),tradfi:new Set()};
let alphaSort={col:'chg',dir:-1},chainFilter='ALL',crossSort={col:'vol',dir:-1},gridSort={col:'score',dir:-1},krSort={col:'vol',dir:-1};
let paused=false,timer=null,countdown=REFRESH_MS/1000,countdownTimer=null,currentTab='market',dataLoaded=false;
let chatHistory=[],chatBusy=false;
const SIG_CACHE_KEY='sigCache',SIG_CACHE_TTL_MS=2*3600*1000;
let _sigCacheExpired=false,_sigCacheAgeMs=0,_sigFetchFailed=[],_sigNotConfigured=false;
let sigData={picks:null,bt:null,stier:null,grid:null,mm:null,square:null};
try{
  const _sc=JSON.parse(localStorage.getItem(SIG_CACHE_KEY));
  if(_sc&&typeof _sc==='object'){
    // 兼容旧格式（直接存 data）和新格式（{savedAt,data}）
    const savedAt=+(_sc.savedAt||0);
    const data=(_sc.data&&typeof _sc.data==='object')?_sc.data:_sc;
    _sigCacheAgeMs=savedAt?Date.now()-savedAt:Infinity;
    _sigCacheExpired=!savedAt||_sigCacheAgeMs>SIG_CACHE_TTL_MS;
    if(!_sigCacheExpired&&data&&typeof data==='object')sigData={...sigData,...data};
  }
}catch{}
let _activeSyms=null,_activeSymsTs=0;
let _ds={binance:{ts:0,ok:false},alpha:{ts:0,ok:false},fng:{ts:0,ok:false},oi:{ts:0,ok:false},netflow:{ts:0,ok:false},kr:{ts:0,ok:false}};
function renderDataStatus(){
  const now=Date.now();
  const srcs=[{k:'binance',l:'合约/现货'},{k:'alpha',l:'Alpha'},{k:'fng',l:'恐贪'},{k:'oi',l:'OI'},{k:'netflow',l:'净流'},{k:'kr',l:'韩所'}];
  let html='';
  for(const s of srcs){
    const{ts,ok}=_ds[s.k];
    const age=ts?now-ts:Infinity;
    const clr=!ts?'#555':!ok?'var(--red)':age>300000?'var(--red)':age>150000?'var(--yellow)':'var(--mint)';
    const t=ts?new Date(ts+8*3600000).toISOString().slice(11,16):'--';
    html+=`<span style="display:inline-flex;align-items:center;gap:3px;background:var(--surface);border:1px solid var(--border);border-radius:4px;padding:2px 7px;font-size:10px;color:var(--text2)"><span style="width:5px;height:5px;border-radius:50%;background:${clr};flex-shrink:0"></span>${s.l}&thinsp;<span style="color:var(--text3)">${t}</span></span>`;
  }
  const el=document.getElementById('dsStrip');if(el)el.innerHTML=html;
}

function fP(n){const v=+n;if(isNaN(v))return'N/A';if(v>=1000)return v.toLocaleString('en',{maximumFractionDigits:0});if(v>=1)return v.toFixed(2);if(v>=0.01)return v.toFixed(4);if(v>=0.0001)return v.toFixed(6);return v.toPrecision(3)}
function fV(n){const v=+n;if(isNaN(v))return'0';if(v>=1e9)return(v/1e9).toFixed(1)+'B';if(v>=1e6)return(v/1e6).toFixed(1)+'M';if(v>=1e3)return(v/1e3).toFixed(1)+'K';return v.toFixed(0)}
function fC(n){const v=+n;return isNaN(v)?'N/A':`${v>=0?'+':''}${v.toFixed(2)}%`}
function cls(n){return+n>=0?'pos':'neg'}
function esc(s){return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;')}
// 把值安全地放进内联事件属性里的 JS 实参位置：先转成 JS 字符串字面量，再做 HTML 转义。
// 用法：onclick="fn(${jsArg(x)})" —— 不要再手写外层引号。
function jsArg(s){return esc(JSON.stringify(String(s??'')))}

// ══ 界面偏好（简洁模式 / 上次 tab / 分区折叠 / 信号聚焦），全部落 localStorage ══
const LS_TAB='ru7.tab',LS_COMPACT='ru7.compact',LS_MKSEC='ru7.mkSections',LS_SIGFOCUS='ru7.sigFocus';
const LS_LANG='ru7.lang';
const MK_SECTIONS=['alpha','kr','fut']; // 'deriv' 已并入 fut（2026-09-22）
// 只看重点时保留的卡片，其余隐藏
const SIG_CORE_KEEP=new Set(['sc-stier','sc-picks','sc-grid','sc-perf']);

function lsGet(k,fb){try{const v=localStorage.getItem(k);return v==null?fb:v}catch{return fb}}
function lsSet(k,v){try{localStorage.setItem(k,v)}catch{}}

const I18N={
  zh:{
    htmlLang:'zh-CN',
    title:'RU7 Dashboard',
    brandTitle:'RU7 Dashboard',
    tabMarket:'市场',
    tabSignal:'信号',
    tabMacro:'宏观',
    tabHot:'综合热点',
    tabDefi:'DeFi',
    tabChat:'Chat',
    navHolders:'链上分析',
    navPoly:'预测市场',
    searchPh:'搜索币种... /',
    compact:'简洁',
    compactTitle:'切换简洁模式',
    pause:'暂停',
    resume:'继续',
    langBtn:'EN',
    pwaBtn:'App',
    pwaTitle:'安装到桌面',
    marketBannerTitle:'实时行情监控',
    marketBannerSub:'每 60 秒自动刷新 · Binance / Alpha / F&G',
    signalBannerTitle:'交易信号',
    signalBannerSub:'一站式信号摘要 · 快速捕捉机会',
    sigAll:'全部信号',
    sigCore:'只看重点',
    sigHint:'重点 = S-Tier / 精选 / 网格 / 表现',
    macroBannerTitle:'宏观监控',
    macroBannerSub:'Regime 判断 · VIX · F&G · DXY · 美债 · 美股 · 宏观快讯',
    defiBannerTitle:'收益与套利',
    defiBannerSub:'闲置资金对比 · 费率套利 · DeFi收益排行 · ETH质押 · 数据来源 DeFiLlama + CEX API',
    mobNav:'主导航',
    mobMarket:'市场',
    mobSignal:'信号',
    mobMacro:'宏观',
    mobHot:'热点',
    mobDefi:'DeFi',
    mobChat:'Chat'
  },
  en:{
    htmlLang:'en',
    title:"RU7 Dashboard",
    brandTitle:"RU7 Dashboard",
    tabMarket:'Market',
    tabSignal:'Signals',
    tabMacro:'Macro',
    tabHot:'Hot',
    tabDefi:'DeFi',
    tabChat:'Chat',
    navHolders:'On-chain Analysis',
    navPoly:'Prediction Markets',
    searchPh:'Search symbols... /',
    compact:'Compact',
    compactTitle:'Toggle compact mode',
    pause:'Pause',
    resume:'Resume',
    langBtn:'中文',
    pwaBtn:'App',
    pwaTitle:'Install App',
    marketBannerTitle:'Live Market Dashboard',
    marketBannerSub:'Auto-refresh every 60s · Binance / Alpha / F&G Index',
    signalBannerTitle:'Trading Signals',
    signalBannerSub:'Unified signal overview · Spot opportunities faster',
    sigAll:'All Signals',
    sigCore:'Key Signals',
    sigHint:'Key = S-Tier / Picks / Grid / Performance',
    macroBannerTitle:'Macro Dashboard',
    macroBannerSub:'Regime · VIX · F&G · DXY · US Treasuries · US Equities · Macro Headlines',
    defiBannerTitle:'Yield & Arbitrage',
    defiBannerSub:'Idle capital comparison · Funding-rate arbitrage · DeFi yield rankings · ETH staking · Source: DeFiLlama + CEX APIs',
    mobNav:'Main navigation',
    mobMarket:'Market',
    mobSignal:'Signals',
    mobMacro:'Macro',
    mobHot:'Hot',
    mobDefi:'DeFi',
    mobChat:'Chat'
  }
};
let uiLang='zh';
function tLang(k){return(I18N[uiLang]&&I18N[uiLang][k])||(I18N.zh[k]??k)}
function setTxt(id,key){const el=document.getElementById(id);if(el)el.textContent=tLang(key)}
function _stripLangPrefix(path){if(path==='/en'||path.startsWith('/en/'))return path.slice(3)||'/';if(path==='/zh'||path.startsWith('/zh/'))return path.slice(3)||'/';return path||'/'}
function _withLangPrefix(path,lang){const base=_stripLangPrefix(path);return lang==='en'?(base==='/'?'/en':'/en'+base):base}
function _isInternalUrl(u){return u.origin===location.origin}
function _patchInternalAnchors(lang){
  document.querySelectorAll('a[href]').forEach(a=>{
    const raw=a.getAttribute('href');
    if(!raw||raw.startsWith('javascript:')||raw.startsWith('mailto:')||raw.startsWith('tel:')||raw.startsWith('#'))return;
    try{
      const u=new URL(raw,location.origin);
      if(!_isInternalUrl(u))return;
      if(u.pathname.startsWith('/api/'))return;
      if(/\.[a-z0-9]+$/i.test(u.pathname))return;
      u.pathname=_withLangPrefix(u.pathname,lang);
      u.searchParams.delete('lang');
      a.setAttribute('href',u.pathname+(u.search||'')+(u.hash||''));
    }catch{}
  });
}
function applyLangUI(){
  document.documentElement.setAttribute('lang',tLang('htmlLang'));
  document.title=tLang('title');
  setTxt('brandTitle','brandTitle');
  setTxt('tabBtn-market','tabMarket');setTxt('tabBtn-signal','tabSignal');setTxt('tabBtn-macro','tabMacro');setTxt('tabBtn-hot','tabHot');setTxt('tabBtn-defi','tabDefi');setTxt('tabBtn-chat','tabChat');
  setTxt('navHoldersLink','navHolders');setTxt('navPolyLink','navPoly');
  const search=document.getElementById('globalSearch');if(search)search.placeholder=tLang('searchPh');
  const compactBtn=document.getElementById('compactBtn');if(compactBtn){compactBtn.textContent=tLang('compact');compactBtn.title=tLang('compactTitle')}
  const pauseBtn=document.getElementById('pauseBtn');if(pauseBtn)pauseBtn.textContent=paused?tLang('resume'):tLang('pause');
  const pwaBtn=document.getElementById('pwaBtn');if(pwaBtn){pwaBtn.textContent=tLang('pwaBtn');pwaBtn.title=tLang('pwaTitle');}
  setTxt('langBtn','langBtn');
  setTxt('marketBannerTitle','marketBannerTitle');setTxt('marketBannerSub','marketBannerSub');
  setTxt('signalBannerTitle','signalBannerTitle');setTxt('signalBannerSub','signalBannerSub');
  setTxt('sigBtn-all','sigAll');setTxt('sigBtn-core','sigCore');setTxt('signalFocusHint','sigHint');
  setTxt('macroBannerTitle','macroBannerTitle');setTxt('macroBannerSub','macroBannerSub');
  setTxt('defiBannerTitle','defiBannerTitle');setTxt('defiBannerSub','defiBannerSub');
  const mobNav=document.getElementById('mobNav');if(mobNav)mobNav.setAttribute('aria-label',tLang('mobNav'));
  setTxt('mobLbl-market','mobMarket');setTxt('mobLbl-signal','mobSignal');setTxt('mobLbl-macro','mobMacro');setTxt('mobLbl-defi','mobDefi');setTxt('mobLbl-chat','mobChat');
  _patchInternalAnchors(uiLang);
  try{updatePwaBtn();}catch{}
  // 卡片标题/表头/提示语写死在 render 里，交给 i18n-en.js 扫 DOM（它自带 MutationObserver，兜住 60s 重渲染）
  try{window.RU7I18N&&window.RU7I18N.apply(uiLang);}catch(e){console.warn('[i18n]',e);}
}
function initLang(){
  const p=(location.pathname||'').toLowerCase();
  const q=new URLSearchParams(location.search).get('lang');
  if(p==='/en'||p.startsWith('/en/'))uiLang='en';
  else if(p==='/zh'||p.startsWith('/zh/'))uiLang='zh';
  else if(q==='en'||q==='zh')uiLang=q;
  else uiLang=lsGet(LS_LANG,'zh');
  if(uiLang!=='en'&&uiLang!=='zh')uiLang='zh';
  lsSet(LS_LANG,uiLang);
  try{
    const u=new URL(location.href);
    u.pathname=_withLangPrefix(u.pathname,uiLang);
    u.searchParams.delete('lang');
    history.replaceState(null,'',u.toString());
  }catch{}
  applyLangUI();
}
function setLang(lang){
  uiLang=(lang==='en')?'en':'zh';
  lsSet(LS_LANG,uiLang);
  try{
    const u=new URL(location.href);
    u.pathname=_withLangPrefix(u.pathname,uiLang);
    u.searchParams.delete('lang');
    history.replaceState(null,'',u.toString());
  }catch{}
  applyLangUI();
}
function toggleLang(){setLang(uiLang==='zh'?'en':'zh')}
// 文案能就地替换，数据（新闻标题/LLM 回答）得换语言重新拉
document.addEventListener('ru7:langchange',()=>{
  try{
    fetchJ(newsUrl()).then(d=>renderMacroNews(d)).catch(()=>{});
  }catch(e){}
});

function applyCompactMode(on){
  document.querySelector('.main')?.classList.toggle('compact',on);
  document.getElementById('compactBtn')?.classList.toggle('on',on);
}
function toggleCompactMode(){
  const on=!(document.querySelector('.main')?.classList.contains('compact'));
  applyCompactMode(on);lsSet(LS_COMPACT,on?'1':'0');
}

function readMkSections(){
  const raw=lsGet(LS_MKSEC,null);
  if(!raw)return new Set(MK_SECTIONS);
  const kept=raw.split(',').filter(s=>MK_SECTIONS.includes(s));
  // 全关会得到一个空白页面，视为未设置
  return kept.length?new Set(kept):new Set(MK_SECTIONS);
}
function applyMkSections(set){
  for(const s of MK_SECTIONS){
    const on=set.has(s);
    const sec=document.getElementById('mkSec-'+s);if(sec)sec.hidden=!on;
    const btn=document.getElementById('mkBtn-'+s);if(btn){btn.classList.toggle('on',on);btn.classList.toggle('off',!on);}
  }
}
function toggleMarketSection(name){
  if(!MK_SECTIONS.includes(name))return;
  const set=readMkSections();
  if(set.has(name)){if(set.size<=1)return;set.delete(name);}else set.add(name);
  applyMkSections(set);lsSet(LS_MKSEC,[...set].join(','));
}

function applySignalFocus(mode){
  const core=mode==='core';
  document.querySelectorAll('.sig-cards .sc').forEach(el=>{
    el.classList.toggle('sig-focus-hide',core&&!SIG_CORE_KEEP.has(el.id));
  });
  document.getElementById('sigBtn-all')?.classList.toggle('on',!core);
  document.getElementById('sigBtn-core')?.classList.toggle('on',core);
}
function setSignalFocus(mode){applySignalFocus(mode);lsSet(LS_SIGFOCUS,mode);}

function restoreUiPrefs(){
  applyCompactMode(lsGet(LS_COMPACT,'0')==='1');
  applyMkSections(readMkSections());
  applySignalFocus(lsGet(LS_SIGFOCUS,'all'));
}

// skipHooks: 只切界面、不触发该 tab 的数据加载（init 首次进入时用，见 init 里的说明）
function switchTab(tab,skipHooks){
  currentTab=tab;
  document.querySelectorAll('.tabs button,.mob-nav button[data-tab]').forEach(b=>b.classList.remove('on'));
  document.querySelectorAll('.panel').forEach(p=>p.classList.remove('on'));
  const btn=document.getElementById('tabBtn-'+tab)||document.getElementById('mobBtn-'+tab)||document.querySelector(`.tabs button[onclick*="${tab}"]`);
  if(btn)btn.classList.add('on');
  const panel=document.getElementById('tab-'+tab);
  if(panel)panel.classList.add('on');
  location.hash=tab;
  try{localStorage.setItem(LS_TAB,tab);}catch{}
  if(skipHooks)return;
  try{
    if(dataLoaded&&tab==='macro')refreshMacro();
    if(dataLoaded&&tab==='market')fetchAllSparklines();
    repaintCanvases();   // 面板刚变可见,补上隐藏期间没画成的 canvas
    if(tab==='signal')refreshSignals();
    if(tab==='hot')refreshHot();
    if(tab==='hl')initHL();
    if(tab==='chat'){checkChatGate();if(isChatUnlocked())document.getElementById('chatInput').focus();}
  }catch(e){console.error('switchTab error:',e);}
}

// 同一个 URL 的请求在飞行中时共用同一个 promise —— 首屏多个模块同时要 /api/binance、/api/oi
// 时会重复打同一个接口（实测 70 秒内 /api/binance 6 次、/api/alpha 3 次）。
const _inflight=new Map();
async function fetchJ(url,ms=12000){
  const hit=_inflight.get(url);
  if(hit)return hit;
  const p=(async()=>{try{const r=await fetch(url,{signal:AbortSignal.timeout(ms)});return r.ok?await r.json():null}catch{return null}})()
    .finally(()=>{_inflight.delete(url)});
  _inflight.set(url,p);
  return p;
}

let _krTs=0;
async function fetchKrWithFallback(proxyUrl,directUrl){
  let d=await fetchJ(proxyUrl);
  if(!d)d=await fetchJ(directUrl);
  return d;
}
async function fetchKoreanMarkets(){
  if(Date.now()-_krTs<120000)return;// cache 2min
  try{
    const[uRes,bRes]=await Promise.allSettled([
      fetchKrWithFallback('/api/kr-exchange?s=upbit','https://api.upbit.com/v1/market/all?is_details=true'),
      fetchKrWithFallback('/api/kr-exchange?s=bithumb','https://api.bithumb.com/public/ticker/ALL_KRW')
    ]);
    if(uRes.status==='fulfilled'&&Array.isArray(uRes.value)){
      state.upbit=new Set();
      for(const m of uRes.value)if(m.market?.startsWith('KRW-'))state.upbit.add(m.market.replace('KRW-','').toUpperCase());
    }
    if(bRes.status==='fulfilled'&&bRes.value?.status==='0000'){
      state.bithumb=new Set();
      for(const k of Object.keys(bRes.value.data))if(k!=='date')state.bithumb.add(k.toUpperCase());
    }
    _krTs=Date.now();
    _ds.kr={ts:Date.now(),ok:state.upbit.size>0||state.bithumb.size>0};renderDataStatus();
    console.log('[Korean]','Upbit:',state.upbit.size,'Bithumb:',state.bithumb.size);
  }catch(e){_ds.kr={ts:Date.now(),ok:false};renderDataStatus();console.warn('fetchKoreanMarkets error:',e);}
}

async function ensureActiveSyms(){
  if(_activeSyms&&Date.now()-_activeSymsTs<1800000)return;// cache 30min
  // Derive active symbols from already-proxied futures data if available
  // 只从已到手的行情推导，不再单独打一次 /api/binance —— 首屏那次重复请求就是这里来的
  // （首屏 _activeSyms 为 null 时 isActive() 一律返回 true，本轮不过滤，下一轮就有名单了）
  if(state.futuresAll.length>0){
    _activeSyms=new Set(state.futuresAll.map(t=>t.symbol));
    _activeSymsTs=Date.now();
  }
}
function isActive(symbol){return _activeSyms?_activeSyms.has(symbol):true;}

// 已下架的现货对仍会返回下架瞬间的冻结价。这个价格不再更新，跟永续价格越走越远，
// 会污染 Alpha 毕业判定和 Alpha/现货 价差过滤。用同名永续做基准把它们剔掉。
const SPOT_STALE_DEV=0.2;
function filterStaleSpot(spot,tickers){
  const perp=new Map();
  for(const t of tickers||[])perp.set(t.symbol,+t.lastPrice);
  const dropped=[];
  const kept=spot.filter(s=>{
    const p=perp.get(s.symbol),v=+s.lastPrice;
    if(!isFinite(p)||!isFinite(v)||p<=0||v<=0)return true;// 没有对应永续就无法判断，保留
    if(Math.abs(v-p)/p>SPOT_STALE_DEV){dropped.push(s.symbol.replace('USDT',''));return false;}
    return true;
  });
  if(dropped.length)console.warn('[spot] 剔除已下架现货冻结价:',dropped.join(', '));
  return kept;
}

async function refreshAll(){
  const t0=Date.now();
  document.getElementById('status').innerHTML='<span class="d"></span>刷新中...';
  ensureActiveSyms();// non-blocking, graceful degrade if slow
  const[alphaRes,bnRes,fngRes]=await Promise.allSettled([fetchJ(ALPHA_URL),fetchJ(BINANCE_URL),(Date.now()-state.fngTs>FNG_CACHE_MS)?fetchJ(FNG_URL):Promise.resolve(null)]);
  const alphaRaw=alphaRes.status==='fulfilled'?alphaRes.value:null;
  if(alphaRaw){const arr=alphaRaw?.code==='000000'?alphaRaw.data:(Array.isArray(alphaRaw)?alphaRaw:[]);state.alphaAll=arr;const bySymbol=new Map();for(const t of arr){if(t.offline||t.cexOffDisplay||isRWA(t.symbol))continue;const sym=(t.symbol||'').toUpperCase();const prev=bySymbol.get(sym);if(!prev||+(t.marketCap||0)>+(prev.marketCap||0))bySymbol.set(sym,t);}state.alpha=[...bySymbol.values()];}
  if(bnRes.status==='fulfilled'&&bnRes.value?.tickers){
    const d=bnRes.value;
    const tickerSet=new Set((d.tickers||[]).map(t=>t.symbol));
    _activeSyms=tickerSet;
    _activeSymsTs=Date.now();
    // ut 标记来自 exchangeInfo.underlyingType，只出现在非加密标的上
    const tf=new Set();for(const t of d.tickers)if(t.ut)tf.add(t.symbol.replace(/USDT$/,''));
    if(tf.size)state.tradfi=tf;// 上游偶发拿不到标记时沿用上一轮，别清空
    state.futuresAll=d.tickers.filter(t=>!isBlocked(t.symbol)&&tickerSet.has(t.symbol));
    state.fundingAll=(d.funding||[]).filter(f=>!isBlocked(f.symbol)&&tickerSet.has(f.symbol));
    state.futures=state.futuresAll.filter(t=>!isRWA(t.symbol));// 排行榜/KPI 只看加密
    state.funding=state.fundingAll.filter(f=>!isRWA(f.symbol));
    state.spot=filterStaleSpot((d.spot||[]).filter(t=>!isBlocked(t.symbol)),d.tickers);
  }
  const fngData=fngRes.status==='fulfilled'?fngRes.value:null;
  if(fngData?.data?.[0]){state.fng=fngData.data[0];state.fngTs=Date.now();}
  _ds.binance={ts:Date.now(),ok:state.futures.length>0};
  _ds.alpha={ts:Date.now(),ok:state.alpha.length>0};
  _ds.fng={ts:Date.now(),ok:!!state.fng};
  renderDataStatus();
  try{renderMacro();renderAlpha();renderCross();renderAlphaPending();renderFunding();renderMmVolume();renderMmAmount();renderAlphaVolTop();renderAlphaTreemap();renderTradFi();detectNewAlpha();}catch(e){console.error('[render]',e);}
  // Phase B async fetches (fire-and-forget, don't block refresh)
  fetchKoreanMarkets().then(()=>{renderKorean();detectNewKrListings();calcKoreanPremium();}).catch(()=>{});
  fetchOI();fetchNetFlow();fetchCoinglass();fetchVolFlat();fetchLsRatio();fetchFutHist();fetchLiqMap();fetchPerpList();
  dataLoaded=true;
  if(currentTab==='signal')refreshSignals();
  if(currentTab==='macro')refreshMacro();
  // Extra features
  renderWatchlist();checkPriceAlerts();updateTabBadges();
  // 火花线只服务市场页的两张合约榜，不在该页时没必要每轮都拉
  if(currentTab==='market'||!_sparkEverRun){_sparkEverRun=true;fetchAllSparklines();}
  const ms=Date.now()-t0;
  _lastRefreshTs=Date.now();
  const bjTime=new Date(Date.now()+8*3600000).toISOString().replace('T',' ').slice(11,19);
  document.getElementById('status').innerHTML=`<span class="d"></span>${bjTime} (${ms}ms)`;
  countdown=REFRESH_MS/1000;
}

function renderMacro(){
  if(state.fng){const v=+state.fng.value;const el=document.getElementById('fng');el.textContent=v;el.style.color=v<=25?'var(--red)':v<=45?'var(--yellow)':v>=75?'var(--green)':'var(--white)';document.getElementById('fngLabel').textContent=state.fng.value_classification||'';}
  const btc=state.futures.find(t=>t.symbol==='BTCUSDT');
  if(btc){document.getElementById('btcPrice').textContent='$'+(+btc.lastPrice).toLocaleString('en',{maximumFractionDigits:0});const chg=+btc.priceChangePercent;const el=document.getElementById('btcChange');el.textContent=fC(chg)+' 24h';el.className='s '+cls(chg);}
  const btcFr=state.funding.find(f=>f.symbol==='BTCUSDT');
  if(btcFr){const fr=+btcFr.lastFundingRate*100;const el=document.getElementById('btcFR');el.textContent=fr.toFixed(4)+'%';el.style.color=fr>0.05?'var(--red)':fr<-0.05?'var(--green)':'var(--white)';document.getElementById('btcFRNote').textContent=fr>0?'多付空':fr<0?'空付多':'中性';}
  let totalVol=0,btcVol=0;for(const t of state.futures){const v=+t.quoteVolume||0;totalVol+=v;if(t.symbol==='BTCUSDT')btcVol=v;}
  document.getElementById('totalVol').textContent='$'+fV(totalVol);
  if(totalVol>0)document.getElementById('btcDom').textContent=(btcVol/totalVol*100).toFixed(1)+'%';
  // 剔出去的代币化股票/商品成交额单独标出来，别让它凭空消失
  const tfVol=state.futuresAll.reduce((s2,t)=>s2+(state.tradfi.has(t.symbol.replace(/USDT$/,''))?(+t.quoteVolume||0):0),0);
  const tvNote=document.getElementById('totalVolNote');
  if(tvNote)tvNote.textContent=tfVol>0?`USDT 永续 · 仅加密（股票商品另 $${fV(tfVol)}）`:'USDT 永续 · 仅加密';
}

// 换手率 = 24h成交额 / 流通市值。实测中位数仅 1%，P95 才 23%，
// 所以 30% 已经算异常活跃，100% 以上是明显的资金反复进出。
function alphaTurnover(t){
  const v=+(t.volume24h||0),m=+(t.marketCap||0);
  return(v>0&&m>0)?v/m:null;
}
function alphaTurnHtml(t){
  const r=alphaTurnover(t);
  if(r==null)return'<td class="n" style="color:var(--text3)">-</td>';
  const pct=r*100;
  const cls=r>1?'turn-hot':r>0.3?'turn-warn':'';
  const txt=pct>=100?pct.toFixed(0)+'%':pct>=10?pct.toFixed(0)+'%':pct.toFixed(1)+'%';
  return`<td class="n ${cls}">${txt}</td>`;
}
// 积分倍数权重最高，其次空投、TGE，用于排序
function alphaStatusRank(t){
  const mp=+(t.mulPoint||1);
  return(mp>1?mp*100:0)+(t.onlineAirdrop?10:0)+(t.onlineTge?5:0);
}
function alphaStatusHtml(t){
  const mp=+(t.mulPoint||1);let s='';
  if(mp>1)s+=`<span class="badge badge-mul">${mp}x</span>`;
  if(t.onlineAirdrop)s+='<span class="badge badge-air">空投</span>';
  if(t.onlineTge)s+='<span class="badge badge-tge">TGE</span>';
  return`<td>${s||'<span style="color:var(--text3)">-</span>'}</td>`;
}

function renderAlpha(){
  const search=(document.getElementById('alphaSearch')?.value||'').toUpperCase();
  const CHAIN_MAP={'BNB SMART CHAIN':'BSC','BSC':'BSC','ETHEREUM':'ETH','SOLANA':'SOL','BASE':'BASE','ARBITRUM':'ARB','SUI':'SUI'};
  let items=state.alpha.filter(t=>{if(chainFilter!=='ALL'){const cn=(CHAIN_MAP[(t.chainName||'').toUpperCase()]||t.chainName||'').toUpperCase();if(cn!==chainFilter)return false;}if(search&&!(t.symbol||'').toUpperCase().includes(search))return false;return true;});
  const spotSet=new Set();for(const s of state.spot)spotSet.add(s.symbol.replace('USDT',''));
  items.sort((a,b)=>{let va,vb;switch(alphaSort.col){case'sym':return alphaSort.dir*(a.symbol||'').localeCompare(b.symbol||'');case'price':va=+(a.price||0);vb=+(b.price||0);break;case'chg':va=+(a.percentChange24h||0);vb=+(b.percentChange24h||0);break;case'vol':va=+(a.volume24h||0);vb=+(b.volume24h||0);break;case'mcap':va=+(a.marketCap||0);vb=+(b.marketCap||0);break;case'turn':va=alphaTurnover(a)??-1;vb=alphaTurnover(b)??-1;break;case'stat':va=alphaStatusRank(a);vb=alphaStatusRank(b);break;default:va=0;vb=0;}return alphaSort.dir*(va-vb);});
  document.getElementById('alphaCount').textContent=items.length+'';
  let html='<table><thead><tr>';
  const cols=[{key:'sym',label:'币种',cls:''},{key:'price',label:'价格',cls:'n'},{key:'chg',label:'24h%',cls:'n'},{key:'vol',label:'成交量',cls:'n'},{key:'turn',label:'换手',cls:'n'},{key:'mcap',label:'市值',cls:'n'},{key:'stat',label:'积分/空投',cls:''}];
  for(const c of cols){const arrow=alphaSort.col===c.key?(alphaSort.dir>0?' ↑':' ↓'):'';html+=`<th class="${c.cls}" onclick="sortAlpha('${c.key}')">${c.label}${arrow}</th>`;}
  html+='</tr></thead><tbody>';
  for(const t of items.slice(0,50)){const chg=+(t.percentChange24h||0);const absChg=Math.abs(chg);const rowCls=absChg>20?(chg>0?'glow-g':'glow-r'):'';const chainShort=CHAIN_MAP[(t.chainName||'').toUpperCase()]||(t.chainName||'').slice(0,5);const graduated=spotSet.has((t.symbol||'').toUpperCase());const sym=(t.symbol||'').toUpperCase();const tCA=jsArg(t.contractAddress||'');const tCN=jsArg(CHAIN_MAP[(t.chainName||'').toUpperCase()]||(t.chainName||''));html+=`<tr class="${rowCls}"><td>${starHtml(sym)}<span class="sym" onclick="openTV(${jsArg(sym)},${tCA},${tCN})" oncontextmenu="event.preventDefault();copySymbol(${jsArg(sym)})">${esc(t.symbol)}</span><span class="badge badge-chain">${esc(chainShort)}</span>${graduated?'<span class="badge badge-spot">Spot</span>':''}</td><td class="n">$${fP(t.price)}</td><td class="n ${cls(chg)}">${fC(chg)}</td><td class="n">$${fV(+(t.volume24h||0))}</td>${alphaTurnHtml(t)}<td class="n">${t.marketCap?'$'+fV(+(t.marketCap)):'-'}</td>${alphaStatusHtml(t)}</tr>`;}
  html+='</tbody></table>';
  document.getElementById('alphaBody').innerHTML=html;
}
function sortAlpha(col){if(alphaSort.col===col)alphaSort.dir*=-1;else{alphaSort.col=col;alphaSort.dir=col==='sym'?1:-1;}renderAlpha();}
function filterChain(el){document.querySelectorAll('.ct').forEach(b=>b.classList.remove('on'));el.classList.add('on');chainFilter=el.dataset.chain;renderAlpha();}

function renderCross(){
  const futMap=new Map();for(const t of state.futures)futMap.set(t.symbol.replace('USDT',''),t);
  const spotMap=new Map();for(const t of state.spot)spotMap.set(t.symbol.replace('USDT',''),t);
  const frMap=new Map();for(const f of state.funding)frMap.set(f.symbol.replace('USDT',''),+f.lastFundingRate);
  let items=[];
  for(const alpha of state.alpha){
    const sym=(alpha.symbol||'').toUpperCase();
    const inFut=futMap.has(sym),inSpot=spotMap.has(sym);
    if(!inFut&&!inSpot)continue;
    const ft=futMap.get(sym),st=spotMap.get(sym);
    const fr=frMap.get(sym)||0;
    const futPrice=ft?+ft.lastPrice:0,spotPrice=st?+st.lastPrice:0,alphaPrice=+(alpha.price||0);
    // 过滤：Alpha 价格与合约价格差 >20% → 同名不同项目
    if(futPrice&&alphaPrice&&Math.abs((alphaPrice-futPrice)/futPrice)>0.2)continue;
    // 过滤：Alpha 价格与现货价格差 >50% → 同名不同项目（PEPE/BTG 等假匹配）
    if(!inFut&&spotPrice&&alphaPrice&&Math.abs((alphaPrice-spotPrice)/spotPrice)>0.5)continue;
    const price=futPrice||spotPrice||alphaPrice;
    items.push({sym,futPrice:price,fr,chg:ft?+ft.priceChangePercent:st?+st.priceChangePercent:0,vol:ft?+ft.quoteVolume:st?+st.quoteVolume:0,inFut,inSpot,markets:(inFut?1:0)+(inSpot?1:0)+1});
  }
  items.sort((a,b)=>{if(crossSort.col==='vol'||crossSort.col===''){const mDiff=b.markets-a.markets;if(mDiff!==0)return mDiff;}let va,vb;switch(crossSort.col){case'sym':return crossSort.dir*(a.sym||'').localeCompare(b.sym||'');case'price':va=a.futPrice;vb=b.futPrice;break;case'fr':va=a.fr;vb=b.fr;break;case'chg':va=a.chg;vb=b.chg;break;case'vol':va=a.vol;vb=b.vol;break;case'mkt':va=a.markets;vb=b.markets;break;default:va=a.vol;vb=b.vol;}return crossSort.dir*(va-vb);});
  const graduated=items.filter(c=>c.inFut&&c.inSpot).length;
  const pending=items.filter(c=>c.inFut&&!c.inSpot).length;
  document.getElementById('crossCount').textContent=`${graduated} 已毕业 / ${pending} 待上现货`;
  const cols=[{key:'sym',label:'币种',cls:''},{key:'mkt',label:'进度',cls:'n'},{key:'price',label:'价格',cls:'n'},{key:'fr',label:'费率',cls:'n'},{key:'chg',label:'24h%',cls:'n'}];
  let html='<table><thead><tr>';
  for(const c of cols){const arrow=crossSort.col===c.key?(crossSort.dir>0?' ↑':' ↓'):'';html+=`<th class="${c.cls}" onclick="sortCross('${c.key}')">${c.label}${arrow}</th>`;}
  html+='</tr></thead><tbody>';
  for(const c of items.slice(0,30)){const frPct=(c.fr*100).toFixed(4);const frCls=c.fr>0.0003?'pos':c.fr<-0.0003?'neg':'';const stage=c.inFut&&c.inSpot?'已毕业':c.inFut?'待上现货':'仅现货';const stageColor=c.inFut&&c.inSpot?'var(--mint)':c.inFut?'var(--orange)':'var(--text3)';html+=`<tr><td><span class="sym" onclick="openTV(${jsArg(c.sym)})" oncontextmenu="event.preventDefault();copySymbol(${jsArg(c.sym)})">${esc(c.sym)}</span></td><td class="n"><span class="badge badge-on">A</span><span class="badge ${c.inFut?'badge-on':'badge-off'}">F</span><span class="badge ${c.inSpot?'badge-on':'badge-off'}">S</span> <span style="font-size:9px;color:${stageColor};margin-left:2px">${stage}</span></td><td class="n">$${fP(c.futPrice)}</td><td class="n ${frCls}">${frPct}%</td><td class="n ${cls(c.chg)}">${fC(c.chg)}</td></tr>`;}
  html+='</tbody></table>';
  document.getElementById('crossBody').innerHTML=html;
}
function sortCross(col){if(crossSort.col===col)crossSort.dir*=-1;else{crossSort.col=col;crossSort.dir=col==='sym'?1:-1;}renderCross();}

function renderFunding(){
  const items=state.funding.map(f=>({sym:f.symbol.replace('USDT',''),fr:+f.lastFundingRate,chg:0})).filter(f=>!f.sym.includes('_')&&!isRWA(f.sym)&&!isBlocked(f.sym));
  const futMap=new Map();for(const t of state.futures)futMap.set(t.symbol.replace('USDT',''),+t.priceChangePercent);for(const f of items)f.chg=futMap.get(f.sym)||0;
  const longs=[...items].filter(f=>f.fr>0).sort((a,b)=>b.fr-a.fr).slice(0,25);
  const shorts=[...items].filter(f=>f.fr<0).sort((a,b)=>a.fr-b.fr).slice(0,25);
  const maxFr=Math.max(...longs.map(f=>f.fr),...shorts.map(f=>Math.abs(f.fr)),0.001);
  let html='<div style="display:grid;grid-template-columns:1fr 1fr;gap:0"><div style="border-right:1px solid var(--border)"><div style="padding:6px 10px;font-size:9px;color:var(--text3);font-weight:600">多头拥挤 TOP 25 — 费率为正，做多成本高</div>';
  for(const f of longs){const pct=(f.fr/maxFr*100).toFixed(0);html+=`<div class="fr"><span class="s">${esc(f.sym)}</span><div class="bw"><div class="b" style="width:${pct}%;background:var(--green)"></div></div><span class="fv pos">${(f.fr*100).toFixed(4)}%</span><span class="fc ${cls(f.chg)}">${fC(f.chg)}</span></div>`;}
  html+='</div><div><div style="padding:6px 10px;font-size:9px;color:var(--text3);font-weight:600">空头拥挤 TOP 25 — 费率为负，做空成本高</div>';
  for(const f of shorts){const pct=(Math.abs(f.fr)/maxFr*100).toFixed(0);html+=`<div class="fr"><span class="s">${esc(f.sym)}</span><div class="bw"><div class="b" style="width:${pct}%;background:var(--red)"></div></div><span class="fv neg">${(f.fr*100).toFixed(4)}%</span><span class="fc ${cls(f.chg)}">${fC(f.chg)}</span></div>`;}
  html+='</div></div>';document.getElementById('fundingBody').innerHTML=html;
}

// 24h 区间位置：0% = 贴着最低价，100% = 贴着最高价。
// 同样的涨幅，收在高位是突破、收在低位是冲高回落，光看 24h% 区分不出来。
function rangePos(t){
  const h=+t.highPrice,l=+t.lowPrice,c=+t.lastPrice;
  if(!isFinite(h)||!isFinite(l)||!isFinite(c)||h<=l)return null;
  return Math.max(0,Math.min(1,(c-l)/(h-l)));
}
function posHtml(p){
  if(p==null)return'<span class="pz">-</span>';
  const v=Math.round(p*100);
  const color=v>=80?'var(--green)':v<=20?'var(--red)':'var(--text2)';
  return`<span class="pz" style="color:${color}" title="24h 区间位置：0%=最低价 100%=最高价">${v}%</span>`;
}

function renderMmVolume(){
  const SKIP=new Set(['BTC','ETH']);
  const items=state.futures.map(t=>({sym:t.symbol.replace('USDT',''),chg:+t.priceChangePercent,vol:+t.quoteVolume,pos:rangePos(t)})).filter(t=>!t.sym.includes('_')&&!SKIP.has(t.sym)&&!isRWA(t.sym)&&!isBlocked(t.sym)&&isFinite(t.chg)).sort((a,b)=>b.chg-a.chg).slice(0,20);
  const maxChg=Math.max(...items.map(t=>Math.abs(t.chg)),1);let html='';
  items.forEach((t,i)=>{const pct=Math.min(100,(Math.abs(t.chg)/maxChg*100)).toFixed(0);html+=`<div class="vr">${starHtml(t.sym)}<span class="rk">${i+1}</span><span class="s" style="cursor:pointer" onclick="openTV(${jsArg(t.sym)})">${esc(t.sym)}</span><div class="bw"><div class="b" style="width:${pct}%;background:${t.chg>=0?'var(--green)':'var(--red)'}"></div><span class="bl">${fC(t.chg)}</span></div>${posHtml(t.pos)}<span class="vc">$${fV(t.vol)}</span></div>`;});
  document.getElementById('mmVolBody').innerHTML=html;
}
function renderMmAmount(){
  const items=state.futures.map(t=>({sym:t.symbol.replace('USDT',''),vol:+t.quoteVolume,chg:+t.priceChangePercent,pos:rangePos(t)})).filter(t=>!t.sym.includes('_')&&!isRWA(t.sym)&&!isBlocked(t.sym)).sort((a,b)=>b.vol-a.vol).slice(0,20);
  const maxVol=items[0]?.vol||1;let html='';
  items.forEach((t,i)=>{const pct=(t.vol/maxVol*100).toFixed(0);html+=`<div class="vr">${starHtml(t.sym)}<span class="rk">${i+1}</span><span class="s" style="cursor:pointer" onclick="openTV(${jsArg(t.sym)})">${esc(t.sym)}</span><div class="bw"><div class="b" style="width:${pct}%;background:${t.chg>=0?'var(--green)':'var(--red)'}"></div><span class="bl">$${fV(t.vol)}</span></div>${posHtml(t.pos)}<span class="vc ${cls(t.chg)}">${fC(t.chg)}</span></div>`;});
  document.getElementById('mmAmtBody').innerHTML=html;
}
// ═══ 放量不涨（蓄势）═══
// 量比 = 近 4h 成交额 / 前 20h 的同期均额；价格窗口内几乎没动 = 有人在收货但不拉价。
// 涨幅榜是结果，这张是原因端 —— 服务端 /api/volflat 算，前端只负责画。
let _vfData=null,_vfTs=0;
async function fetchVolFlat(){
  if(Date.now()-_vfTs<180000&&_vfData)return;// 服务端缓存 180s，前端同步节流
  const d=await fetchJ('/api/volflat',20000);
  if(!d||d.error)return;
  _vfData=d;_vfTs=Date.now();
  renderVolFlat();
}
function renderVolFlat(){
  const el=document.getElementById('vfBody');if(!el||!_vfData)return;
  const rows=_vfData.accum||[];
  const p=_vfData.params||{};
  const hint=document.getElementById('vfHint');
  if(hint&&p.win)hint.textContent=`近 ${p.win}h 量比 ≥ ${p.min} 且价格滞涨（±${p.flat}%）· 量比 = 近 ${p.win}h 成交额 / 前 ${p.base}h 同期均额`;
  document.getElementById('vfCount').textContent=rows.length?`${rows.length} / 扫描 ${_vfData.scanned||0}`:'0';
  if(!rows.length){el.innerHTML='<div class="ld">当前无放量滞涨标的</div>';return;}
  const maxR=rows[0]?.volRatio||1;
  let html='';
  rows.slice(0,15).forEach((r,i)=>{
    const pct=Math.min(100,(r.volRatio/maxR*100)).toFixed(0);
    html+=`<div class="vr">${starHtml(r.symbol)}<span class="rk">${i+1}</span><span class="s" style="cursor:pointer" onclick="openTV(${jsArg(r.symbol)})">${esc(r.symbol)}</span><div class="bw"><div class="b" style="width:${pct}%;background:var(--mint)"></div><span class="bl">${r.volRatio.toFixed(1)}x</span></div><span class="vc ${cls(r.chgWin)}">${fC(r.chgWin)}</span></div>`;
  });
  el.innerHTML=html;
}

// ═══ 代币化股票/商品永续 ═══
// 这些被 isRWA() 从加密榜里剔掉了，但成交额占全合约约四分之一，单列一张卡免得信息凭空消失
function renderTradFi(){
  const el=document.getElementById('tfBody');if(!el)return;
  const items=state.futuresAll
    .map(t=>({sym:t.symbol.replace(/USDT$/,''),vol:+t.quoteVolume||0,chg:+t.priceChangePercent||0,ut:t.ut||''}))
    .filter(t=>state.tradfi.has(t.sym)&&t.vol>0)
    .sort((a,b)=>b.vol-a.vol);
  const cnt=document.getElementById('tfCount');
  if(cnt)cnt.textContent=items.length?`${items.length} 个`:'--';
  if(!items.length){el.innerHTML='<div class="ld">暂无数据</div>';return;}
  const top=items.slice(0,15);const maxVol=top[0]?.vol||1;
  const UT={EQUITY:'股',HK_EQUITY:'港股',KR_EQUITY:'韩股',CN_EQUITY:'A股',COMMODITY:'商品',INDEX:'指数',PREMARKET:'盘前'};
  let html='';
  top.forEach((t,i)=>{
    const pct=(t.vol/maxVol*100).toFixed(0);
    const tag=UT[t.ut]||'TradFi';
    html+=`<div class="vr"><span class="rk">${i+1}</span><span class="s">${esc(t.sym)}<span class="badge badge-chain" style="margin-left:3px">${esc(tag)}</span></span><div class="bw"><div class="b" style="width:${pct}%;background:${t.chg>=0?'var(--green)':'var(--red)'}"></div><span class="bl">$${fV(t.vol)}</span></div><span class="vc ${cls(t.chg)}">${fC(t.chg)}</span></div>`;
  });
  el.innerHTML=html;
}
function renderAlphaVolTop(){
  const items=state.alpha.map(t=>({sym:(t.symbol||'').toUpperCase(),vol:+(t.volume24h||0),chg:+(t.percentChange24h||0)})).filter(t=>t.vol>0).sort((a,b)=>b.vol-a.vol).slice(0,20);
  const maxVol=items[0]?.vol||1;let html='';
  items.forEach((t,i)=>{const pct=(t.vol/maxVol*100).toFixed(0);html+=`<div class="vr">${starHtml(t.sym)}<span class="rk">${i+1}</span><span class="s" style="cursor:pointer" onclick="openTV(${jsArg(t.sym)})">${esc(t.sym)}</span><div class="bw"><div class="b" style="width:${pct}%;background:${t.chg>=0?'var(--green)':'var(--red)'}"></div><span class="bl">$${fV(t.vol)}</span></div><span class="vc ${cls(t.chg)}">${fC(t.chg)}</span></div>`;});
  document.getElementById('mmAlphaVolBody').innerHTML=html;
}

// ═══ Korean Exchange Listing ═══
// Binance 合约的 1000PEPE / 1000SHIB / 1000000MOG / 1MBABYDOGE 这类倍数符号，在韩所是 PEPE / SHIB / MOG / BABYDOGE
// —— 比对上市名单前先剥掉倍数前缀，否则已上韩所的币会一直挂在「候补」里
function krBase(sym){const m=/^(1000000|1000|1M)(?=[A-Z])/.exec(sym||'');return m?sym.slice(m[0].length):sym;}
let krMoverDir='up';
function setKrMoverDir(d){if(d!=='up'&&d!=='down'||d===krMoverDir)return;krMoverDir=d;try{renderKorean();}catch(e){console.warn('renderKorean',e);}}
function renderKorean(){
  const uS=state.upbit,bS=state.bithumb;
  if(!uS.size&&!bS.size){document.getElementById('krPendingBody').innerHTML='<div class="ld" style="color:var(--text3)">韩所 API 未返回数据，等待下次刷新...</div>';return;}
  document.getElementById('kr-upbit').textContent=uS.size;
  document.getElementById('kr-bithumb').textContent=bS.size;
  const kS=new Set([...uS,...bS]);
  const futSet=new Set();for(const t of state.futures)futSet.add(t.symbol.replace('USDT',''));
  const spotSet=new Set();for(const t of state.spot)spotSet.add(t.symbol.replace('USDT',''));
  const futMap=new Map();for(const t of state.futures)futMap.set(t.symbol.replace('USDT',''),t);
  const alphaMap=new Map();for(const a of state.alpha)alphaMap.set((a.symbol||'').toUpperCase(),a);

  // Pending Korean listing: BN futures, not on any KR exchange, vol > $1M
  let pending=[];
  for(const t of state.futures){
    const sym=t.symbol.replace('USDT','');
    if(sym.includes('_')||kS.has(sym)||kS.has(krBase(sym))||isRWA(sym)||isBlocked(sym))continue;
    if(+t.quoteVolume<1e6)continue;
    pending.push({sym,price:+t.lastPrice,chg:+t.priceChangePercent,vol:+t.quoteVolume,mcap:mcapOf(sym,alphaMap),isAlpha:alphaMap.has(sym),isSpot:spotSet.has(sym)});
  }
  pending.sort((a,b)=>{
    switch(krSort.col){
      case 'sym': return krSort.dir*(a.sym||'').localeCompare(b.sym||'');
      case 'price': return krSort.dir*((+a.price||0)-(+b.price||0));
      case 'chg': return krSort.dir*((+a.chg||0)-(+b.chg||0));
      case 'mcap': return krSort.dir*((+a.mcap||0)-(+b.mcap||0));
      case 'vol':
      default: return krSort.dir*((+a.vol||0)-(+b.vol||0));
    }
  });
  document.getElementById('kr-pending').textContent=pending.length;
  document.getElementById('krPendingCount').textContent=pending.length+'';

  const krColDefs=[{key:'sym',label:'币种',cls:'kc-sym'},{key:'price',label:'价格',cls:'kc-price'},{key:'chg',label:'24h%',cls:'kc-chg'},{key:'vol',label:'成交量',cls:'kc-vol'},{key:'mcap',label:'市值',cls:'kc-mcap'}];
  let html='<div class="kr-grid"><div class="kr-hd"><div class="kc-rk">#</div>';
  for(const c of krColDefs){const arrow=krSort.col===c.key?(krSort.dir>0?' ↑':' ↓'):'';html+=`<div class="${c.cls}" style="cursor:pointer" onclick="sortKr('${c.key}')">${c.label}${arrow}</div>`;}
  html+='</div>';
  for(const[i,r]of pending.slice(0,30).entries()){
    let tags='';
    if(r.isAlpha)tags+='<span class="badge" style="background:rgba(234,179,8,.12);color:var(--yellow);font-size:9px;padding:1px 5px;border-radius:3px;margin-left:4px">Alpha</span>';
    if(r.isSpot)tags+='<span class="badge" style="background:rgba(34,197,94,.12);color:var(--green);font-size:9px;padding:1px 5px;border-radius:3px;margin-left:4px">Spot</span>';
    html+=`<div class="kr-row"><div class="kc-rk">${i+1}</div><div class="kc-sym">${starHtml(r.sym)}<span class="sym" onclick="openTV(${jsArg(r.sym)})">${esc(r.sym)}</span>${tags}</div><div class="kc-price">$${fP(r.price)}</div><div class="kc-chg ${cls(r.chg)}">${fC(r.chg)}</div><div class="kc-vol">$${fV(r.vol)}</div><div class="kc-mcap">${r.mcap>0?'$'+fV(r.mcap):'--'}</div></div>`;
  }
  html+='</div>';
  if(pending.length>30)html+=`<div style="padding:6px 10px;font-size:10px;color:var(--text3)">... 还有 ${pending.length-30} 个</div>`;
  document.getElementById('krPendingBody').innerHTML=html;

  // BN + Korean movers: on both markets, 24h% > +3 (大涨) 或 < -3 (大跌)，两组分开排，不再按绝对值混排
  let movers=[];
  for(const t of state.futures){
    const sym=t.symbol.replace('USDT','');
    const kb=kS.has(sym)?sym:krBase(sym);
    if(!kS.has(kb)||isBlocked(sym))continue;
    const chg=+t.priceChangePercent;
    if(Math.abs(chg)<=3)continue;
    movers.push({sym,price:+t.lastPrice,chg,vol:+t.quoteVolume,mcap:mcapOf(sym,alphaMap),onUpbit:uS.has(kb),onBithumb:bS.has(kb)});
  }
  const upN=movers.filter(m=>m.chg>0).length,downN=movers.length-upN;
  movers=movers.filter(m=>krMoverDir==='up'?m.chg>0:m.chg<0);
  movers.sort((a,b)=>krMoverDir==='up'?b.chg-a.chg:a.chg-b.chg);
  document.getElementById('krMoversCount').textContent='涨 '+upN+' · 跌 '+downN;
  document.querySelectorAll('.kr-dir').forEach(b=>b.classList.toggle('on',b.dataset.d===krMoverDir));
  let mHtml='';
  if(movers.length){
    mHtml='<div class="kr-grid"><div class="kr-hd"><div class="kc-rk">#</div><div class="kc-sym">币种</div><div class="kc-price">价格</div><div class="kc-chg">24h%</div><div class="kc-vol">成交量</div><div class="kc-mcap">市值</div><div class="kc-ex">韩所</div></div>';
    for(const[i,r]of movers.slice(0,15).entries()){
      let ex='';
      if(r.onUpbit)ex+='<span class="badge" style="background:rgba(67,124,255,.12);color:#437CFF;font-size:9px;padding:1px 5px;border-radius:3px;margin-right:2px">Upbit</span>';
      if(r.onBithumb)ex+='<span class="badge" style="background:rgba(255,165,0,.12);color:#FFA500;font-size:9px;padding:1px 5px;border-radius:3px">Bithumb</span>';
      mHtml+=`<div class="kr-row"><div class="kc-rk">${i+1}</div><div class="kc-sym"><span class="sym" onclick="openTV(${jsArg(r.sym)})" style="cursor:pointer">${esc(r.sym)}</span></div><div class="kc-price">$${fP(r.price)}</div><div class="kc-chg ${cls(r.chg)}">${fC(r.chg)}</div><div class="kc-vol">$${fV(r.vol)}</div><div class="kc-mcap">${r.mcap>0?'$'+fV(r.mcap):'--'}</div><div class="kc-ex">${ex}</div></div>`;
    }
    mHtml+='</div>';
  }else{mHtml='<div class="ld" style="padding:20px">无 24h '+(krMoverDir==='up'?'涨幅 > 3%':'跌幅 > 3%')+' 的双市场币种</div>';}
  document.getElementById('krMoversBody').innerHTML=mHtml;

}
function sortKr(col){if(krSort.col===col)krSort.dir*=-1;else{krSort.col=col;krSort.dir=col==='sym'?1:-1;}renderKorean();}

function detectNewKrListings(){
  const KEY='ru7-kr-list';const prev=JSON.parse(localStorage.getItem(KEY)||'{}');
  const pvU=new Set(prev.upbit||[]),pvB=new Set(prev.bithumb||[]);
  const nU=[...state.upbit].filter(s=>pvU.size>0&&!pvU.has(s));
  const nB=[...state.bithumb].filter(s=>pvB.size>0&&!pvB.has(s)&&!nU.includes(s));
  localStorage.setItem(KEY,JSON.stringify({upbit:[...state.upbit],bithumb:[...state.bithumb],ts:Date.now()}));
  const el=document.getElementById('krNewAlert');
  if(nU.length||nB.length){
    let h='<div style="background:rgba(34,197,94,.08);border:1px solid rgba(34,197,94,.2);border-radius:6px;padding:8px 12px;margin-bottom:8px;font-size:12px"><b style="color:var(--green)">新上韩所!</b> ';
    for(const s of nU)h+=`<b>${esc(s)}</b> → Upbit `;
    for(const s of nB)h+=`<b>${esc(s)}</b> → Bithumb `;
    el.innerHTML=h+'</div>';
    pushNotif('韩所新上币',nU.concat(nB).join(', '));
  }else{el.innerHTML='';}
}

// ═══ Phase B: OI / NetFlow / Trending ═══
let _oiPrev=null,_trendTs=0,_oiPeriod='15m';
// OI 增减表时间窗：15m（默认，服务端旧口径）/ 1h / 4h / 8h / 12h / 24h / 48h，记在 localStorage
const OI_WINS=['15m','1h','4h','8h','12h','24h','48h'],LS_OIWIN='ru7.oiWin';
let _oiWin=(()=>{const v=lsGet(LS_OIWIN,'15m');return OI_WINS.includes(v)?v:'15m'})();
function syncOiWinBtns(){document.querySelectorAll('.oi-win').forEach(b=>b.classList.toggle('on',b.dataset.w===_oiWin));}
function setOiWin(w){
  if(!OI_WINS.includes(w)||w===_oiWin)return;
  _oiWin=w;lsSet(LS_OIWIN,w);syncOiWinBtns();
  document.getElementById('oiUpBody').innerHTML='<div class="ld">加载中...</div>';
  document.getElementById('oiDownBody').innerHTML='<div class="ld">加载中...</div>';
  fetchOI();
}

async function fetchOI(){
  try{
    const win=_oiWin;
    const data=await fetchJ(win==='15m'?'/api/oi':'/api/oi?w='+win);
    if(win!==_oiWin)return; // 等待期间用户又切了窗口，丢弃这份过期结果
    _ds.oi={ts:Date.now(),ok:!!(data?.symbols?.length)};renderDataStatus();
    if(!data?.symbols?.length)return;
    // 小时窗口：新上市币历史不足、跨度不满窗口的剔除，避免「上市 3 小时涨 900%」霸榜
    const needH=win==='15m'?0:parseInt(win,10);
    const rows=data.symbols.filter(s=>!isBlocked(s.symbol)&&!isRWA(s.symbol)&&(!needH||s.spanH==null||s.spanH>=needH));
    // 市值映射（CMC 流通量 × 价格）：韩所候补 / 大涨跌 / Alpha 待上合约的市值列靠它；首次拿到后把韩所补渲染一次
    const hadMcap=_mcapMap.size;for(const s of data.symbols){if(s.mcap>0)_mcapMap.set(s.symbol,s.mcap);}
    if(!hadMcap&&_mcapMap.size&&(state.upbit.size||state.bithumb.size)){try{renderKorean();}catch(e){}}
    syncOiWinBtns();
    _oiPeriod=data.period||'15m';
    // 服务端已经带了 oiChg（openInterestHist 算的 15 分钟变化）→ 首屏直接渲染
    const hasServerChg=rows.some(s=>s.oiChg!=null);
    let deltas=[];
    if(hasServerChg){
      deltas=rows.filter(s=>s.oiChg!=null&&isFinite(s.oiChg)).map(s=>({sym:s.symbol,delta:s.oiChgAbs??s.oiChg,deltaPct:s.oiChg,oiValue:s.oiValue,chg:s.chg}));
    }else if(_oiPrev&&win==='15m'){
      // 兜底：老口径，前端两次快照做差
      const curr=new Map(rows.map(s=>[s.symbol,{oi:s.oi,oiValue:s.oiValue,chg:s.chg}]));
      for(const[sym,s]of curr){const prev=_oiPrev.get(sym);if(prev&&prev.oiValue>0){const d=s.oiValue-prev.oiValue;const dp=d/prev.oiValue*100;if(isFinite(dp))deltas.push({sym,delta:d,deltaPct:dp,oiValue:s.oiValue,chg:s.chg});}}
    }
    if(deltas.length){
      const up=deltas.filter(d=>d.deltaPct>0).sort((a,b)=>b.deltaPct-a.deltaPct).slice(0,15);
      const down=deltas.filter(d=>d.deltaPct<0).sort((a,b)=>a.deltaPct-b.deltaPct).slice(0,15);
      renderOI(up,down);
      document.getElementById('oiRow').style.display='';
    }
    if(win==='15m')_oiPrev=new Map(rows.map(s=>[s.symbol,{oi:s.oi,oiValue:s.oiValue,chg:s.chg}]));
  }catch(e){_ds.oi={ts:Date.now(),ok:false};renderDataStatus();console.warn('fetchOI error:',e);}
}
function renderOI(up,down){
  const maxUp=up[0]?.deltaPct||1;const maxDown=Math.abs(down[0]?.deltaPct||1);
  let hUp='';up.forEach((d,i)=>{const pct=Math.min(100,(d.deltaPct/maxUp*100)).toFixed(0);hUp+=`<div class="vr"><span class="rk">${i+1}</span><span class="s">${esc(d.sym)}</span><div class="bw"><div class="b" style="width:${pct}%;background:var(--green)"></div><span class="bl">+${d.deltaPct.toFixed(1)}%</span></div><span class="vc">${fV(d.oiValue)}</span></div>`;});
  let hDown='';down.forEach((d,i)=>{const pct=Math.min(100,(Math.abs(d.deltaPct)/maxDown*100)).toFixed(0);hDown+=`<div class="vr"><span class="rk">${i+1}</span><span class="s">${esc(d.sym)}</span><div class="bw"><div class="b" style="width:${pct}%;background:var(--red)"></div><span class="bl">${d.deltaPct.toFixed(1)}%</span></div><span class="vc">${fV(d.oiValue)}</span></div>`;});
  document.getElementById('oiUpBody').innerHTML=hUp||'<div class="ld">暂无数据</div>';
  document.getElementById('oiDownBody').innerHTML=hDown||'<div class="ld">暂无数据</div>';
  // 口径标注：现在是服务端算的近 N 分钟持仓变化，不再是「两次刷新之间」
  document.querySelectorAll('.oi-hint').forEach(el=>{const t=el.dataset.tpl;if(t)el.textContent=t.replace('{p}',_oiPeriod);});
}

async function fetchNetFlow(){
  try{
    const data=await fetchJ('/api/netflow');
    _ds.netflow={ts:Date.now(),ok:!!(data?.symbols?.length)};renderDataStatus();
    if(!data?.symbols?.length)return;
    const results=data.symbols.filter(s=>!isBlocked(s.symbol)&&!isRWA(s.symbol)&&isFinite(s.netFlow));
    const inflow=results.filter(s=>s.netFlow>0).sort((a,b)=>b.netFlow-a.netFlow).slice(0,15);
    const outflow=results.filter(s=>s.netFlow<0).sort((a,b)=>a.netFlow-b.netFlow).slice(0,15);
    renderNetFlow(inflow,outflow);
    document.getElementById('netflowRow').style.display='';
  }catch(e){_ds.netflow={ts:Date.now(),ok:false};renderDataStatus();console.warn('fetchNetFlow error:',e);}
}
function renderNetFlow(inflow,outflow){
  const maxIn=inflow[0]?.netFlow||1;const maxOut=Math.abs(outflow[0]?.netFlow||1);
  let hIn='';inflow.forEach((d,i)=>{const pct=Math.min(100,(d.netFlow/maxIn*100)).toFixed(0);hIn+=`<div class="vr"><span class="rk">${i+1}</span><span class="s">${esc(d.symbol)}</span><div class="bw"><div class="b" style="width:${pct}%;background:var(--green)"></div><span class="bl">$${fV(d.netFlow)}</span></div><span class="vc ${cls(d.chg)}">${fC(d.chg)}</span></div>`;});
  let hOut='';outflow.forEach((d,i)=>{const pct=Math.min(100,(Math.abs(d.netFlow)/maxOut*100)).toFixed(0);hOut+=`<div class="vr"><span class="rk">${i+1}</span><span class="s">${esc(d.symbol)}</span><div class="bw"><div class="b" style="width:${pct}%;background:var(--red)"></div><span class="bl">-$${fV(Math.abs(d.netFlow))}</span></div><span class="vc ${cls(d.chg)}">${fC(d.chg)}</span></div>`;});
  document.getElementById('netInBody').innerHTML=hIn||'<div class="ld">无数据</div>';
  document.getElementById('netOutBody').innerHTML=hOut||'<div class="ld">无数据</div>';
}

function detectNewAlpha(){const KEY='ru7-alpha-list';const prev=JSON.parse(localStorage.getItem(KEY)||'[]');const prevSet=new Set(prev);const curr=state.alpha.map(t=>(t.symbol||'').toUpperCase());if(prev.length>0){const added=curr.filter(s=>!prevSet.has(s));if(added.length>0){showNotif(`Alpha 新增: ${added.join(', ')}`);pushNotif('Alpha 新增',added.join(', '));}}localStorage.setItem(KEY,JSON.stringify(curr));}

async function refreshMacro(){
  if(state.fng){const v=+state.fng.value;document.getElementById('mc-fng-val').textContent=v;document.getElementById('mc-fng-bar').style.width=v+'%';const color=v<=25?'var(--red)':v<=45?'var(--yellow)':v>=75?'var(--green)':'var(--mint)';document.getElementById('mc-fng-bar').style.background=color;const label=v<=10?'极度恐惧':v<=25?'恐惧':v<=45?'偏恐惧':v<=55?'中性':v<=75?'贪婪':v<=90?'高度贪婪':'极度贪婪';document.getElementById('mc-fng-badge').textContent=label;document.getElementById('mc-fng-badge').style.color=color;}
  const btc=state.futures.find(t=>t.symbol==='BTCUSDT');
  if(btc){const price=+btc.lastPrice;const chg=+btc.priceChangePercent;document.getElementById('mc-btc-val').textContent='$'+price.toLocaleString('en',{maximumFractionDigits:0});document.getElementById('mc-btc-bar').style.width='60%';document.getElementById('mc-btc-bar').style.background=chg>=0?'var(--green)':'var(--red)';document.getElementById('mc-btc-badge').textContent=fC(chg);document.getElementById('mc-btc-badge').style.color=chg>=0?'var(--green)':'var(--red)';document.getElementById('mc-btc-note').textContent=`24h 高: $${(+btc.highPrice).toLocaleString('en',{maximumFractionDigits:0})} / 低: $${(+btc.lowPrice).toLocaleString('en',{maximumFractionDigits:0})}`;}
  const btcFr=state.funding.find(f=>f.symbol==='BTCUSDT');
  if(btcFr){const fr=+btcFr.lastFundingRate*100;document.getElementById('mc-btcfr-val').textContent=fr.toFixed(4)+'%';const c=fr>0.03?'var(--red)':fr<-0.03?'var(--green)':'var(--text2)';document.getElementById('mc-btcfr-bar').style.width=Math.min(Math.abs(fr)/0.1*100,100)+'%';document.getElementById('mc-btcfr-bar').style.background=c;const l=fr>0.05?'多头过热':fr>0.03?'多头拥挤':fr<-0.05?'空头过热':fr<-0.03?'空头拥挤':'中性';document.getElementById('mc-btcfr-badge').textContent=l;document.getElementById('mc-btcfr-badge').style.color=c;}
  const yahooData=await fetchJ(`${YAHOO_URL}?s=${encodeURIComponent('^VIX,DX-Y.NYB,^TNX')}`);
  if(yahooData?.quoteResponse?.result){for(const q of yahooData.quoteResponse.result){const sym=q.symbol,price=q.regularMarketPrice,chg=q.regularMarketChangePercent;
    if(sym==='^VIX'&&price){document.getElementById('mc-vix-val').textContent=price.toFixed(2);const pct=Math.min(price/50*100,100);const c=price<15?'var(--green)':price<19.5?'var(--yellow)':price<25?'var(--yellow)':price<35?'var(--red)':'var(--mint)';document.getElementById('mc-vix-bar').style.width=pct+'%';document.getElementById('mc-vix-bar').style.background=c;const l=price<15?'平静':price<19.5?'正常':price<25?'偏高':price<35?'高位':'极度恐慌';document.getElementById('mc-vix-badge').textContent=l;document.getElementById('mc-vix-badge').style.color=c;}
    if(sym==='DX-Y.NYB'&&price){document.getElementById('mc-dxy-val').textContent=price.toFixed(2);const pct=Math.min(Math.max((price-95)/15*100,0),100);const c=price>105?'var(--yellow)':price<100?'var(--green)':'var(--text2)';document.getElementById('mc-dxy-bar').style.width=pct+'%';document.getElementById('mc-dxy-bar').style.background=c;const l=price>105?'强势':price>103?'偏强':price<100?'弱势':'中性';document.getElementById('mc-dxy-badge').textContent=l+' '+(chg>=0?'+':'')+chg?.toFixed(2)+'%';document.getElementById('mc-dxy-badge').style.color=c;}
    if(sym==='^TNX'&&price){const rate=price;document.getElementById('mc-us10y-val').textContent=rate.toFixed(3)+'%';const pct=Math.min(Math.max((rate-2)/3*100,0),100);const c=rate>4.5?'var(--red)':rate<3.5?'var(--green)':'var(--text2)';document.getElementById('mc-us10y-bar').style.width=pct+'%';document.getElementById('mc-us10y-bar').style.background=c;const l=rate>4.5?'紧缩':rate>4?'偏紧':rate<3.5?'宽松':'中性';document.getElementById('mc-us10y-badge').textContent=l+' '+(chg>=0?'+':'')+chg?.toFixed(2)+'%';document.getElementById('mc-us10y-badge').style.color=c;}
  }}
  renderHeatmap();
  refreshMacroExtra();
  fetchEtfFlow();
}

// ═══ Crypto Bubbles (interactive Canvas physics) ═══
let _bubbles=[],_bubCtx=null,_bubW=0,_bubH=0,_bubAnim=0,_bubMouse={x:-999,y:-999,down:false,drag:null};
function bubbleColor(pct){
  const t=Math.max(-10,Math.min(10,pct))/10;
  if(t>=0)return `rgb(${Math.round(20+10*t)},${Math.round(60+130*t)},${Math.round(40+50*t)})`;
  const a=Math.abs(t);return `rgb(${Math.round(60+170*a)},${Math.round(30+20*a)},${Math.round(30+15*a)})`;
}
function initBubbles(){
  const el=document.getElementById('bubbles');if(!el||!state.futures.length)return;
  // Setup canvas
  const dpr=window.devicePixelRatio||1;
  const _w=el.clientWidth|0,_h=parseInt(getComputedStyle(el).height)|0;
  if(!_w||!_h){_bubDirty=true;return;}   // 同热力图:隐藏时别按假宽度画
  _bubDirty=false;
  _bubW=_w;_bubH=_h;
  let cvs=el.querySelector('canvas');
  if(!cvs){el.innerHTML='';cvs=document.createElement('canvas');el.appendChild(cvs);}
  cvs.width=_bubW*dpr;cvs.height=_bubH*dpr;cvs.style.width=_bubW+'px';cvs.style.height=_bubH+'px';
  _bubCtx=cvs.getContext('2d');_bubCtx.scale(dpr,dpr);
  // Build data — filter out RWA/commodities, blocked, zero-vol, stablecoins
  const BUBBLE_SKIP=new Set(['PAXG','USDCUSDT','TUSDUSDT','BUSDUSDT','USDPUSDT','FDUSDUSDT']);
  const items=state.futures.filter(t=>t.symbol?.endsWith('USDT')&&!t.symbol.includes('_')&&!isBlocked(t.symbol)&&!isRWA(t.symbol.replace('USDT',''))&&!BUBBLE_SKIP.has(t.symbol)&&!BUBBLE_SKIP.has(t.symbol.replace('USDT','')))
    .map(t=>({sym:t.symbol.replace('USDT',''),chg:+t.priceChangePercent||0,vol:+t.quoteVolume||0,price:+t.lastPrice||0}))
    .filter(t=>t.vol>5000000&&t.price>0).sort((a,b)=>b.vol-a.vol).slice(0,100);
  if(!items.length)return;
  // Log-based sizing — even distribution instead of power-law
  const logMax=Math.log(items[0].vol),logMin=Math.log(items[items.length-1].vol);
  const logRange=logMax-logMin||1;
  const minR=16;const maxR=Math.min(_bubW,_bubH)*0.16;
  function calcR(vol){return minR+(maxR-minR)*((Math.log(vol)-logMin)/logRange);}
  const cx=_bubW/2,cy=_bubH/2;
  // Reuse positions if count matches, else reinit
  if(_bubbles.length!==items.length){
    _bubbles=items.map((d,i)=>{const a=i*2.4,dist=20+i*4;return{...d,r:calcR(d.vol),x:cx+Math.cos(a)*dist,y:cy+Math.sin(a)*dist,vx:0,vy:0,fill:bubbleColor(d.chg),cc:d.chg>=0?'#4ade80':'#f87171'};});
  }else{
    for(let i=0;i<items.length;i++){const d=items[i],b=_bubbles[i];b.sym=d.sym;b.chg=d.chg;b.vol=d.vol;b.price=d.price;b.r=calcR(d.vol);b.fill=bubbleColor(d.chg);b.cc=d.chg>=0?'#4ade80':'#f87171';}
  }
  // Mouse events
  let _bubDragMoved=false;
  cvs.onmousedown=cvs.ontouchstart=e=>{e.preventDefault();const p=getPos(e,cvs);_bubMouse.down=true;_bubMouse.x=p.x;_bubMouse.y=p.y;_bubDragMoved=false;
    for(const b of _bubbles){const dx=p.x-b.x,dy=p.y-b.y;if(dx*dx+dy*dy<b.r*b.r){_bubMouse.drag=b;break;}}};
  cvs.onmousemove=cvs.ontouchmove=e=>{const p=getPos(e,cvs);_bubMouse.x=p.x;_bubMouse.y=p.y;
    if(_bubMouse.drag){_bubDragMoved=true;_bubMouse.drag.x=p.x;_bubMouse.drag.y=p.y;_bubMouse.drag.vx=0;_bubMouse.drag.vy=0;}};
  cvs.onmouseup=cvs.ontouchend=e=>{
    if(_bubMouse.drag&&!_bubDragMoved){
      // Click without drag = show popup
      showBubPopup(_bubMouse.drag,_bubMouse.drag.x,_bubMouse.drag.y);
    }else{hideBubPopup();}
    if(_bubMouse.drag){const b=_bubMouse.drag;if(_bubDragMoved){b.vx=(Math.random()-.5)*2;b.vy=(Math.random()-.5)*2;}}
    _bubMouse.down=false;_bubMouse.drag=null;_bubMouse.x=-999;};
  cvs.onmouseleave=()=>{_bubMouse.down=false;_bubMouse.drag=null;_bubMouse.x=-999;};
  // Start animation
  if(!_bubAnim){_bubAnim=requestAnimationFrame(tickBubbles);}
}
function getPos(e,cvs){const r=cvs.getBoundingClientRect();const t=e.touches?e.touches[0]:e;return{x:t.clientX-r.left,y:t.clientY-r.top};}
function tickBubbles(){
  _bubAnim=requestAnimationFrame(tickBubbles);
  if(!_bubCtx||!_bubbles.length)return;
  const W=_bubW,H=_bubH,cx=W/2,cy=H/2;
  // Physics step
  for(let i=0;i<_bubbles.length;i++){
    for(let j=i+1;j<_bubbles.length;j++){
      const a=_bubbles[i],b=_bubbles[j];let dx=b.x-a.x,dy=b.y-a.y;
      const dist=Math.sqrt(dx*dx+dy*dy)||0.1;const gap=a.r+b.r+2;
      if(dist<gap){const f=(gap-dist)/dist*0.3;dx*=f;dy*=f;
        if(_bubMouse.drag!==a){a.vx-=dx;a.vy-=dy;}
        if(_bubMouse.drag!==b){b.vx+=dx;b.vy+=dy;}
      }
    }
  }
  // Mouse push (when hovering, not dragging)
  if(_bubMouse.x>0&&!_bubMouse.drag){
    for(const b of _bubbles){const dx=b.x-_bubMouse.x,dy=b.y-_bubMouse.y;const d=Math.sqrt(dx*dx+dy*dy)||1;
      if(d<b.r+30){const f=Math.min(3,(b.r+30-d)*0.15);b.vx+=dx/d*f;b.vy+=dy/d*f;}}}
  for(const b of _bubbles){
    if(_bubMouse.drag===b)continue;
    b.vx+=(cx-b.x)*0.0008;b.vy+=(cy-b.y)*0.0008;// gravity
    b.vx*=0.92;b.vy*=0.92;// damping
    b.x+=b.vx;b.y+=b.vy;
    if(b.x<b.r){b.x=b.r;b.vx*=-0.5;}if(b.x>W-b.r){b.x=W-b.r;b.vx*=-0.5;}
    if(b.y<b.r){b.y=b.r;b.vy*=-0.5;}if(b.y>H-b.r){b.y=H-b.r;b.vy*=-0.5;}
  }
  // Render
  const ctx=_bubCtx;ctx.clearRect(0,0,W,H);
  for(const b of _bubbles){
    ctx.beginPath();ctx.arc(b.x,b.y,b.r,0,Math.PI*2);ctx.fillStyle=b.fill;ctx.fill();
    ctx.strokeStyle='rgba(255,255,255,0.06)';ctx.lineWidth=1;ctx.stroke();
    // Highlight ring
    ctx.beginPath();ctx.arc(b.x,b.y,b.r-1,Math.PI*1.7,Math.PI*2.1);ctx.strokeStyle='rgba(255,255,255,0.12)';ctx.lineWidth=2;ctx.stroke();
    // Text
    const symSz=b.r>50?16:b.r>35?13:b.r>25?11:b.r>18?9:7;
    const chgSz=b.r>35?12:b.r>25?10:b.r>18?8:6;
    ctx.fillStyle='#fff';ctx.font=`800 ${symSz}px -apple-system,sans-serif`;ctx.textAlign='center';ctx.textBaseline='middle';
    ctx.shadowColor='rgba(0,0,0,0.6)';ctx.shadowBlur=3;
    ctx.fillText(b.sym,b.x,b.y-symSz*0.35);
    ctx.fillStyle=b.cc;ctx.font=`700 ${chgSz}px -apple-system,sans-serif`;ctx.fillText(fC(b.chg),b.x,b.y+symSz*0.5);
    ctx.shadowBlur=0;
  }
}
function renderHeatmap(){initBubbles();}

// ═══ Chat Gate & Quota ═══
// Invite code validated server-side via /api/bot1/verify-invite (hashed, rotatable).
const CHAT_DAILY=20,CHAT_BONUS=0;
function chatDay(){return new Date(Date.now()+8*3600000).toISOString().slice(0,10);}
function getChatQuota(){
  const d=chatDay(),stored=JSON.parse(localStorage.getItem('ru7_chat')||'{}');
  if(stored.day!==d){stored.day=d;stored.used=0;stored.bonus=false;localStorage.setItem('ru7_chat',JSON.stringify(stored));}
  return stored;
}
function chatRemaining(){const q=getChatQuota();const max=CHAT_DAILY+(q.bonus?CHAT_BONUS:0);return Math.max(0,max-q.used);}
function useChatQuota(){const q=getChatQuota();q.used++;localStorage.setItem('ru7_chat',JSON.stringify(q));updateQuotaUI();}
function updateQuotaUI(serverRem){
  const q=getChatQuota(),max=CHAT_DAILY+(q.bonus?CHAT_BONUS:0);
  const rem=serverRem!=null?serverRem:Math.max(0,max-q.used);
  const pct=max>0?(rem/max*100):0;
  document.getElementById('cqText').textContent=`${rem}/${max}`;
  document.getElementById('cqFill').style.width=pct+'%';
  document.getElementById('cqFill').style.background=rem<=3?'var(--red)':rem<=6?'var(--yellow)':'var(--mint)';
  const btn=document.querySelector('.cq-btn');
  if(btn)btn.style.display=q.bonus?'none':'';
}
function isChatUnlocked(){return localStorage.getItem('ru7_chat_code')==='ok';}
function getChatInviteCode(){
  const saved=(localStorage.getItem('ru7_chat_invite_code')||'').trim();
  if(saved)return saved;
  const el=document.getElementById('gateCode');
  return el&&el.value?el.value.trim():'';
}
async function unlockChat(){
  const inputEl=document.getElementById('gateCode');
  const errEl=document.getElementById('gateErr');
  const btn=document.querySelector('.gate-btn');
  const code=(inputEl?.value||'').trim();
  if(!code){errEl.textContent='请输入邀请码';return;}
  errEl.textContent='';
  if(btn){btn.disabled=true;btn.textContent='验证中...';}
  try{
    const res=await fetch('/api/bot1/verify-invite',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({code}),signal:AbortSignal.timeout(15000)});
    const data=await res.json().catch(()=>({}));
    if(res.ok&&data.ok){
      localStorage.setItem('ru7_chat_code','ok');
      localStorage.setItem('ru7_chat_invite_code',code);
      document.getElementById('chatGate').style.display='none';
      updateQuotaUI();
    }else{
      // 区分「码不对」和「校验服务挂了」—— 以前接口 404 也照样显示「邀请码错误」，
      // 排查时会被误导成码的问题
      if(res.status===403||res.status===400)errEl.textContent=data.error||'邀请码错误，请重试';
      else errEl.textContent=`邀请码服务暂时不可用（${res.status}），请稍后再试`;
      inputEl.select();
      localStorage.removeItem('ru7_chat_code');
      localStorage.removeItem('ru7_chat_invite_code');
    }
  }catch(err){
    errEl.textContent='网络错误，请稍后再试';
  }finally{
    if(btn){btn.disabled=false;btn.textContent='解锁';}
  }
}
// 对话后端同样不在本仓库：GET /api/bot1/chat 返回 { configured }。没配时门禁改成说明，不再让人白输邀请码。
let _chatConfigured=null;
async function probeChatBackend(){
  if(_chatConfigured!==null)return _chatConfigured;
  try{const r=await fetch('/api/bot1/chat',{signal:AbortSignal.timeout(8000)});const j=await r.json();_chatConfigured=j.configured!==false;}catch{_chatConfigured=true;}
  if(_chatConfigured===false){
    const gate=document.getElementById('chatGate'),box=gate&&gate.querySelector('.gate-box');
    if(box){gate.style.display='';box.innerHTML='<h3>RU7 AI Chat</h3><p>AI 对话未配置</p><p>需自行部署对话后端，并设置环境变量 SIGNALS_WORKER_URL</p>';}
  }
  return _chatConfigured;
}
function checkChatGate(){
  probeChatBackend();
  if(_chatConfigured===false)return;
  if(isChatUnlocked()){document.getElementById('chatGate').style.display='none';updateQuotaUI();}
}
function twitterBonus(){
  const chatPath=_withLangPrefix('/',uiLang)+'#chat';
  const text=encodeURIComponent('RU7 Dashboard — 加密市场数据 + AI 对话，免费试用\n'+location.origin+chatPath);
  const url=`https://x.com/intent/tweet?text=${text}`;
  window.open(url,'_blank','width=600,height=400');
  // Grant bonus after share intent opened
  const q=getChatQuota();q.bonus=true;localStorage.setItem('ru7_chat',JSON.stringify(q));
  updateQuotaUI();
  addChatMsg('system',`已解锁额外 ${CHAT_BONUS} 条对话额度，感谢分享！`);
}

// Chat
function addChatMsg(role,text,meta){const el=document.createElement('div');el.className=`cm ${role}`;el.textContent=text;if(meta){const m=document.createElement('div');m.className='mm2';m.textContent=meta;el.appendChild(m);}document.getElementById('chatMessages').appendChild(el);el.scrollIntoView({behavior:'smooth'});}
async function sendChat(){
  if(!isChatUnlocked()){document.getElementById('chatGate').style.display='';return;}
  const inviteCode=getChatInviteCode();if(!inviteCode){document.getElementById('chatGate').style.display='';addChatMsg('system','请先输入邀请码');return;}
  if(chatRemaining()<=0){addChatMsg('system','今日对话额度已用完，分享推特可获得额外 +10 条');return;}
  const input=document.getElementById('chatInput');const msg=input.value.trim();if(!msg||chatBusy)return;chatBusy=true;document.getElementById('chatSend').disabled=true;input.value='';addChatMsg('user',msg);chatHistory.push({role:'user',content:msg});useChatQuota();const typ=document.createElement('div');typ.className='cm bot';typ.textContent='思考中...';typ.id='typing';document.getElementById('chatMessages').appendChild(typ);typ.scrollIntoView({behavior:'smooth'});
  const outMsg=isEN()?msg+' (Please answer in English.)':msg;
  try{const res=await fetch('/api/bot1/chat',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({message:outMsg,history:chatHistory.slice(-10),inviteCode,lang:isEN()?'en':'zh'}),signal:AbortSignal.timeout(35000)});typ.remove();const data=await res.json();
  if(res.status===429){addChatMsg('system',data.error||'今日额度已用完');updateQuotaUI(0);}
  else if(data.response){chatHistory.push({role:'assistant',content:data.response});addChatMsg('bot',data.response,`${data.model}${data.processingMs!=null?' | '+(data.processingMs/1000).toFixed(1)+'s':''}${data.marketData?' | 含市场数据':''}`);if(data.remaining!=null)updateQuotaUI(data.remaining);}
  else{addChatMsg('system',data.error||'请求失败');}}catch(err){typ?.remove();addChatMsg('system',`请求失败: ${err.message}`);}
  chatBusy=false;document.getElementById('chatSend').disabled=false;}
const QUICK_EN={'BTC 现在怎么看？':'How does BTC look right now?','今日宏观面如何？':'How is the macro picture today?','哪些币资金费率异常？':'Which coins have extreme funding rates?','Alpha 有什么值得关注的？':'Anything worth watching on Binance Alpha?','做市商操盘模式怎么看？':'What do the market-maker patterns look like?'};
function quickChat(msg){const m=isEN()?(QUICK_EN[msg]||msg):msg;document.getElementById('chatInput').value=m;sendChat();}
function clearChat(){chatHistory=[];document.getElementById('chatMessages').innerHTML='<div class="cm system">输入消息开始对话</div>';}
function chatKeydown(e){if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();sendChat();}}

// ═══ Signal Tab ═══
function renderAllSignals(){try{renderSignalOverview();}catch(e){console.error('[overview]',e);}try{renderDigest();}catch(e){console.error('[digest]',e);}try{renderSTier();}catch(e){console.error('[stier]',e);}try{renderBtPerf();}catch(e){console.error('[perf]',e);}try{renderPicks();}catch(e){console.error('[picks]',e);}try{renderMmAlerts();}catch(e){console.error('[mm]',e);}try{renderFutures();}catch(e){console.error('[futures]',e);}try{renderAlphaAlert();}catch(e){console.error('[alpha]',e);}try{renderSquareSentiment();}catch(e){console.error('[square]',e);}try{renderGrid();}catch(e){console.error('[grid]',e);}try{renderWhale();}catch(e){console.error('[whale]',e);}try{renderOnchain();}catch(e){console.error('[onchain]',e);}try{renderAster();}catch(e){console.error('[aster]',e);}if(_sigNotConfigured){try{renderSigNotConfigured();}catch(e){console.error('[sig-nc]',e);}}}
// 信号页共用的质量口径（汇总条与卡片必须一致）
const _pickStopPct=p=>(p&&p.stop&&p.price)?Math.abs(p.stop-p.price)/p.price*100:0;
const _pickOk=p=>(p?.activeFactors||0)>=2&&_pickStopPct(p)>=1;           // Trade Picks：因子≥2 且止损≥1%
const _alphaReal=t=>(+t?.mcap||0)>=1e6||(+t?.vol||0)>=5e5;                 // Alpha 异动：剔灰尘盘
function renderSignalOverview(){
  const el=document.getElementById('sig-overview');if(!el)return;
  const en=isEN();
  // 缓存过期或本轮拉取失败时先告警，避免把旧信号当实时信号
  let warn='';
  if(_sigCacheExpired){
    const h=Math.max(1,Math.round((_sigCacheAgeMs||0)/3600000));
    warn+=`<span class="so-item" style="border-color:rgba(239,68,68,.35)"><span class="so-lbl" style="color:var(--red)">缓存已过期 (${h}h)</span></span>`;
  }
  if(_sigNotConfigured){
    warn+=`<span class="so-item" style="border-color:rgba(234,179,8,.35)"><span class="so-lbl" style="color:var(--yellow)">信号服务未配置 · 需自行部署并设置 SIGNALS_WORKER_URL</span></span>`;
  }
  if(_sigFetchFailed.length){
    warn+=`<span class="so-item" style="border-color:rgba(234,179,8,.35)"><span class="so-lbl" style="color:var(--yellow)">源失败 ${_sigFetchFailed.length}</span></span>`;
  }
  const pAll=sigData.picks?.latest?.picks||[];const p=pAll.filter(_pickOk);let longs=0,shorts=0;for(const x of p){if(x.direction==='LONG'||(x.compositeScore>=68))longs++;else shorts++;}
  const stier=sigData.stier?.signals?.length||0;const mm=sigData.mm?.alerts?.length||0;const grid=sigData.grid?.top15?.length||0;
  const dig=sigData.digest;const cross=dig?.crossSignals?.length||0;const alphaG=(sigData.alphaAlert?.gainers||[]).filter(_alphaReal).length;const alphaL=(sigData.alphaAlert?.losers||[]).filter(_alphaReal).length;
  const squareLabel=sigData.square?.overall?.label||'';
  if(!p.length&&!mm&&!grid&&!cross&&!alphaG&&!alphaL&&!warn){el.innerHTML='<span class="so-lbl">加载信号中…</span>';return;}
  let h='';
  if(p.length||pAll.length)h+=`<span class="so-item"><span class="so-lbl">推荐</span><span class="so-num" style="color:var(--green)">多${longs}</span><span class="so-num" style="color:var(--red)">空${shorts}</span>${pAll.length>p.length?`<span class="so-num" style="color:var(--text3);font-weight:400">候选${pAll.length-p.length}</span>`:''}</span>`;
  if(stier)h+=`<span class="so-item"><span class="so-lbl">极端</span><span class="so-num" style="color:var(--red)">${stier}</span></span>`;
  if(mm)h+=`<span class="so-item"><span class="so-lbl">做市商异动</span><span class="so-num">${mm}</span></span>`;
  if(grid)h+=`<span class="so-item"><span class="so-lbl">网格候选</span><span class="so-num">${grid}</span></span>`;
  if(cross)h+=`<span class="so-item"><span class="so-lbl">跨源共振</span><span class="so-num" style="color:var(--green)">${cross}</span></span>`;
  if(alphaG||alphaL)h+=`<span class="so-item"><span class="so-lbl">Alpha</span><span class="so-num" style="color:var(--green)">📈${alphaG}</span><span class="so-num" style="color:var(--red)">📉${alphaL}</span></span>`;
  if(squareLabel){const sqTone=squareLabel==='BULLISH'?{txt:en?'Square Bullish':'Square偏多',cl:'var(--green)'}:squareLabel==='BEARISH'?{txt:en?'Square Bearish':'Square偏空',cl:'var(--red)'}:{txt:en?'Square Neutral':'Square中性',cl:'var(--yellow)'};h+=`<span class="so-item"><span class="so-lbl">${en?'Social Sentiment':'社交情绪'}</span><span class="so-num" style="color:${sqTone.cl}">${sqTone.txt}</span></span>`;}
  const whaleSig=sigData.whale?.signal;if(whaleSig&&whaleSig.bias!=='neutral'){const wCl=whaleSig.bias==='bullish'?'color:var(--green)':'color:var(--red)';h+=`<span class="so-item"><span class="so-lbl">🐋大户</span><span class="so-num" style="${wCl}">${whaleSig.bias==='bullish'?(en?'Buy pressure':'偏多'):(en?'Sell pressure':'偏空')}</span></span>`;}
  el.innerHTML=(warn?h+warn:h)||'<span class="so-lbl">暂无信号数据</span>';
}
// 信号后端不在本仓库：没配 SIGNALS_WORKER_URL 时 /api/sig/* 返回 503 not_configured。
// 这里把它和「上游挂了」分开，卡片才能写明「未配置」而不是空着。
const SIG_WORKER_KEYS=['picks','bt','stier','grid','mm','futures','alphaAlert','digest'];
const SIG_WORKER_CARDS=['sig-digest','sig-futures','sig-mm','sig-alpha','sig-stier','sig-picks','sig-grid','sig-perf'];
async function fetchSig(type,ms=12000){
  try{const r=await fetch('/api/sig/'+type,{signal:AbortSignal.timeout(ms)});const j=await r.json().catch(()=>null);
    if(r.ok)return j;return j&&j.error==='not_configured'?j:null;}catch{return null}
}
function renderSigNotConfigured(){
  for(const id of SIG_WORKER_CARDS){const el=document.getElementById(id);if(el)el.innerHTML='<div class="sc-empty">未配置信号服务</div>';}
  const prev=document.getElementById('sig-prev');if(prev)prev.innerHTML='';
}
async function refreshSignals(){
  if(!sigData._rendered&&(sigData.picks||sigData.bt||sigData.stier||sigData.grid||sigData.mm)){sigData._rendered=true;renderAllSignals();}
  const[a,b,c,d,e,f,g,h,sq,wh,ef,sf,as]=await Promise.allSettled([fetchSig('trade-picks'),fetchSig('backtest'),fetchSig('s-tier'),fetchSig('grid-scan'),fetchSig('mm-alerts'),fetchSig('futures'),fetchSig('market-alert'),fetchSig('market-digest'),fetchJ('/api/square-sentiment',40000),fetchJ('/api/whale?type=whale',45000),fetchJ('/api/whale?type=exchange-flow'),fetchJ('/api/whale?type=stable-flow'),fetchJ('/api/aster',25000)]);
  const updates=[['picks',a],['bt',b],['stier',c],['grid',d],['mm',e],['futures',f],['alphaAlert',g],['digest',h],['square',sq],['whale',wh],['exchangeFlow',ef],['stableFlow',sf],['aster',as]];
  _sigFetchFailed=[];
  _sigNotConfigured=SIG_WORKER_KEYS.every(k=>{const r=updates.find(u=>u[0]===k)[1];return r.status==='fulfilled'&&r.value&&r.value.error==='not_configured';});
  for(const[k,r]of updates){
    if(r.status==='fulfilled'&&r.value&&!r.value.error){sigData[k]=r.value;}
    else{sigData[k]=null;if(!(_sigNotConfigured&&SIG_WORKER_KEYS.includes(k)))_sigFetchFailed.push(k);}
  }
  _sigCacheExpired=false;_sigCacheAgeMs=0;
  try{localStorage.setItem(SIG_CACHE_KEY,JSON.stringify({savedAt:Date.now(),data:sigData}));}catch{}
  renderAllSignals();
}
function _ageStr(ts){if(!ts)return'';const m=Math.round((Date.now()-ts)/60000);return m<60?m+'分钟前':Math.round(m/60)+'小时前';}
function toggleDetail(id){const el=document.getElementById(id);if(el)el.classList.toggle('open');}

function renderDigest(){
  const d=sigData.digest;const el=document.getElementById('sig-digest');if(!el)return;
  if(!d||!d.timestamp){el.innerHTML='<div class="sc-empty">暂无摘要数据</div>';return;}
  const ageEl=document.getElementById('digest-age');if(ageEl)ageEl.textContent=_ageStr(d.timestamp);
  let h='';
  if(d.btc){
    const sc=d.btc.score||0;const cl=sc>=7?'pos':sc<=3?'neg':'';const fgV=d.btc.fg;
    const fgCl=fgV<=25?'neg':fgV>=75?'pos':'';
    h+=`<div class="sc-hero">BTC $${fP(d.btc.price)}</div>`;
    h+=`<div class="sc-sub">`;
    h+=`<span class="sc-pill" style="background:${sc>=7?'rgba(34,197,94,.12);color:var(--green)':sc<=3?'rgba(239,68,68,.12);color:var(--red)':sc>=5?'rgba(34,197,94,.08);color:var(--green)':'rgba(239,68,68,.08);color:var(--red)'}">${esc(d.btc.bias)}${sc}/10</span>`;
    if(fgV!=null)h+=`<span class="sc-pill" style="background:${fgV<=25?'rgba(239,68,68,.1);color:var(--red)':fgV>=75?'rgba(34,197,94,.1);color:var(--green)':'rgba(234,179,8,.1);color:var(--yellow)'}">FG ${fgV}</span>`;
    h+=`</div>`;
  }
  if(d.crossSignals&&d.crossSignals.length){
    h+=`<div style="font-size:10px;font-weight:700;color:var(--green);margin:6px 0 3px">跨源共振 (${d.crossSignals.length})</div>`;
    for(const s of d.crossSignals.slice(0,6)){
      const dir=s.dir||'';const hasDirInfo=dir==='多'||dir==='空';
      const cl=dir==='空'?'neg':'pos';
      const sources=esc((s.sources||[]).join('+'));
      h+=`<div class="sc-row">`;
      if(hasDirInfo)h+=`<span class="dir ${dir==='空'?'bear':'bull'}">${dir}</span>`;
      h+=`<span class="sym" onclick="openTV(${jsArg(s.coin)})" style="cursor:pointer">${esc(s.coin)}</span>`;
      if(s.price!=null)h+=`<span style="color:var(--text);font-size:10px">$${fP(s.price)}</span>`;
      if(s.chg!=null)h+=`<span class="${cl}" style="font-weight:600">${fC(s.chg)}</span>`;
      if(sources)h+=`<span style="color:var(--text3);font-size:9px;margin-left:auto">${sources}</span>`;
      h+=`</div>`;
    }
  } else {
    const mmN=sigData.mm?.alerts?.length??0;const fuN=sigData.futures?.oi?.length??0;const alN=(sigData.alphaAlert?.gainers?.length||0)+(sigData.alphaAlert?.losers?.length||0);
    h+=`<div style="color:var(--text3);font-size:10px;margin-top:6px">无跨源共振 — 信号分散。MM ${mmN} · 合约 ${fuN} · Alpha ${alN} 已纳入监控</div>`;
  }
  if(d.undiscovered&&d.undiscovered.length){
    h+=`<div style="font-size:10px;font-weight:700;color:var(--green);margin:8px 0 3px">大幅异动 (${d.undiscovered.length})</div>`;
    for(const u of d.undiscovered.slice(0,5)){const cl=u.chg>0?'pos':'neg';h+=`<div class="sc-row"><span class="sym" onclick="openTV(${jsArg(u.coin)})" style="cursor:pointer">${esc(u.coin)}</span><span class="${cl}" style="font-weight:700">${fC(u.chg)}</span></div>`;}
  }
  const mm=d.mmCount!=null?d.mmCount:(sigData.mm?.alerts?.length??0);const fu=d.futuresCount!=null?d.futuresCount:(sigData.futures?.oi?.length??0);const al=d.alphaCount!=null?d.alphaCount:((sigData.alphaAlert?.gainers?.length||0)+(sigData.alphaAlert?.losers?.length||0));
  h+=`<div style="margin-top:8px;display:flex;gap:8px"><span class="sc-pill" style="background:rgba(34,197,94,.06);color:var(--green)">MM ${mm}</span><span class="sc-pill" style="background:rgba(34,197,94,.06);color:var(--green)">合约 ${fu}</span><span class="sc-pill" style="background:rgba(34,197,94,.06);color:var(--green)">Alpha ${al}</span></div>`;
  el.innerHTML=h;
}

function renderSTier(){
  const data=sigData.stier;const el=document.getElementById('sig-stier');if(!el)return;
  if(!data?.signals?.length){
    const ckStr=_ageStr(data?.timestamp);
    el.innerHTML=`<div class="sc-status ok"><span style="font-size:14px">✔</span><div><div>市场平稳，未触发极端信号</div><div style="font-size:9px;font-weight:400;color:var(--text3);margin-top:2px">监控：OI异动 · 费率极端 · 清算潮 · 巨量成交${ckStr?' · 检查'+ckStr:''}</div></div></div>`;
    return;
  }
  let h=`<div class="sc-status warn"><span style="font-size:14px">⚠</span><div>检测到 ${data.signals.length} 个极端信号</div></div>`;
  for(const s of data.signals){
    const det=Array.isArray(s.details)?s.details.map(d=>esc(d)).join(' · '):esc(s.details||'');
    h+=`<div style="margin-top:6px;padding:6px 8px;background:rgba(239,68,68,.06);border-radius:var(--r);border:1px solid rgba(239,68,68,.2)"><div style="display:flex;align-items:center;gap:4px;font-size:11px"><span style="font-weight:800;color:var(--red)">${esc(s.emoji||'⚠️')} ${esc(s.type||s.title||'')}</span>${s.symbol?`<span style="font-weight:700;color:var(--white)">${esc(s.symbol)}</span>`:''}<span style="margin-left:auto;font-size:10px;color:var(--yellow)">${s.confidence||0}/10</span></div><div style="font-size:10px;color:var(--text);margin-top:2px">${det}</div>${s.action?`<div style="font-size:10px;color:var(--text2);margin-top:2px;font-style:italic">→ ${esc(s.action)}</div>`:''}</div>`;
  }
  el.innerHTML=h;
}

function renderBtPerf(){
  const bt=sigData.bt;const ev=bt?.eval;
  const s=(id,v)=>{const e=document.getElementById(id);if(e)e.textContent=v;return e;};
  const ageEl=document.getElementById('perf-age');
  if(!ev||!Array.isArray(ev.sources)){
    // legacy fallback: backtest sweep results
    const r=bt?.results?.[0];
    if(!r||!r.total){
      // 旧 sweep 结果为空/为 0 时不显示一排 0，直接说明在等命中率数据
      const box=document.getElementById('sig-perf');
      if(box)box.innerHTML='<div class="sc-empty">命中率数据尚未发布（服务器端 eval-stats-publish 未运行）。发布后此处显示各信号族近 14 天与累计的真实方向准确率。</div><div id="sig-prev" style="display:none;font-size:10px;margin-top:8px;padding-top:8px;border-top:1px solid var(--border)"></div>';
      return;
    }
    s('perf-acc',r.accuracy+'%');
    const pnlEl=s('perf-pnl',(r.avgPnl>=0?'+':'')+r.avgPnl+'%');
    if(pnlEl)pnlEl.style.color=r.avgPnl>=0?'var(--green)':'var(--red)';
    s('perf-sharpe',r.sharpe);s('perf-count',r.total+'/'+(bt.window||'7天'));
    return;
  }
  const box=document.getElementById('sig-perf');if(!box)return;
  if(ageEl)ageEl.textContent=_ageStr(ev.updatedAt);
  const days=ev.windowDays||14;
  const pc=v=>v==null?'--':v.toFixed(1)+'%';
  const cls=v=>v==null?'':v>=52?'pos':v<48?'neg':'';
  const rec=ev.overall?.recent||{};
  const best=[...ev.sources].filter(x=>x.recent?.acc24h!=null&&x.recent.n24h>=50).sort((a,b)=>b.recent.acc24h-a.recent.acc24h)[0];
  let h=`<div class="sc-kv">
    <div class="sc-k"><div class="v ${cls(rec.acc4h)}">${pc(rec.acc4h)}</div><div class="l">综合 4h · 近${days}天</div></div>
    <div class="sc-k"><div class="v ${cls(rec.acc24h)}">${pc(rec.acc24h)}</div><div class="l">综合 24h · 近${days}天</div></div>
    <div class="sc-k"><div class="v">${(rec.n24h??0).toLocaleString()}</div><div class="l">样本 · 近${days}天</div></div>
    <div class="sc-k"><div class="v" style="font-size:13px">${best?esc(best.label):'--'}</div><div class="l">最佳 · ${best?pc(best.recent.acc24h)+' 24h':'--'}</div></div>
  </div>`;
  h+=`<table style="width:100%;margin-top:8px;font-size:10px;border-collapse:collapse"><thead><tr style="color:var(--text3)"><th style="text-align:left;padding:3px 4px;font-weight:600">信号族</th><th style="text-align:right;padding:3px 4px;font-weight:600">近${days}天 4h</th><th style="text-align:right;padding:3px 4px;font-weight:600">近${days}天 24h</th><th style="text-align:right;padding:3px 4px;font-weight:600">累计 24h</th><th style="text-align:right;padding:3px 4px;font-weight:600">累计样本</th></tr></thead><tbody>`;
  for(const x of ev.sources){
    const r=x.recent||{},l=x.lifetime||{};
    h+=`<tr style="border-top:1px solid var(--border)"><td style="padding:4px;font-weight:700">${esc(x.label||x.id)}</td><td class="${cls(r.acc4h)}" style="text-align:right;padding:4px;font-weight:700">${pc(r.acc4h)}</td><td class="${cls(r.acc24h)}" style="text-align:right;padding:4px;font-weight:700">${pc(r.acc24h)}</td><td class="${cls(l.acc24h)}" style="text-align:right;padding:4px">${pc(l.acc24h)}</td><td style="text-align:right;padding:4px;color:var(--text3)">${(l.n24h??0).toLocaleString()}</td></tr>`;
  }
  h+='</tbody></table>';
  const pb=ev.patterns?.best||[],pw=ev.patterns?.worst||[];
  if(pb.length||pw.length){
    const chip=(p,good)=>`<span style="display:inline-block;margin:2px 4px 0 0;padding:2px 6px;border-radius:var(--r);border:1px solid var(--border);background:var(--bg2)"><b class="${good?'pos':'neg'}">${p.acc24h.toFixed(1)}%</b> ${esc(p.pattern)} <span style="color:var(--text3)">n=${p.n24h}</span></span>`;
    h+=`<div style="font-size:10px;margin-top:6px"><span style="color:var(--text3)">正期望形态：</span>${pb.slice(0,4).map(p=>chip(p,true)).join('')}</div>`;
    h+=`<div style="font-size:10px;margin-top:4px"><span style="color:var(--text3)">负期望形态：</span>${pw.slice(0,4).map(p=>chip(p,false)).join('')}</div>`;
  }
  h+=`<div style="font-size:9px;color:var(--text3);margin-top:8px;line-height:1.5">方向准确率，基准线 50%；|涨跌|&lt;1% 不计入。数据来自信号系统的真实回判，非回测拟合。</div>`;
  h+=`<div id="sig-prev" style="display:none;font-size:10px;margin-top:8px;padding-top:8px;border-top:1px solid var(--border)"></div>`;
  box.innerHTML=h;
}

function renderPicks(){
  const data=sigData.picks;const el=document.getElementById('sig-picks');if(!el)return;
  if(!data?.latest){el.innerHTML='<div class="sc-empty">信号数据加载中...</div>';return;}
  const ageEl=document.getElementById('picks-age');if(ageEl)ageEl.textContent=_ageStr(data.latest.time);
  const px={};for(const t of state.futures)px[t.symbol]=+t.lastPrice;for(const t of state.spot)if(!px[t.symbol])px[t.symbol]=+t.lastPrice;
  if(data.previous?.picks?.length){
    const prevEl=document.getElementById('sig-prev');
    let ph='<span style="color:var(--text3)">上期:</span> ';
    for(const p of data.previous.picks.slice(0,6)){const sym=p.symbol||p.coin+'USDT';const now=px[sym];if(!now||!p.price)continue;const pct=(now-p.price)/p.price*100;const bull=p.compositeScore>=68;const pnl=bull?pct:-pct;ph+=`<span style="font-weight:700" class="${pnl>=0?'pos':'neg'}">${pnl>=0?'✅':'❌'}${esc(p.coin||sym.replace('USDT',''))} ${pnl>=0?'+':''}${pnl.toFixed(1)}%</span> `;}
    if(prevEl){prevEl.innerHTML=ph;prevEl.style.display='';}
  }
  let picks=data.latest.picks||[];let isFallback=false;
  // 质量闸门：只有 1 个因子（多半是热门榜排名）或止损贴着现价（<1%）的候选没有交易含义 → 收进候选池
  const _stopPct=_pickStopPct,_qualified=_pickOk;
  const poolAll=picks;picks=poolAll.filter(_qualified);const pooled=poolAll.filter(p=>!_qualified(p));
  if(!picks.length&&data.previous?.picks?.length){picks=data.previous.picks;isFallback=true;}
  if(!picks.length){
    const regime=data.latest.regime||'';
    const regimeCl=regime&&(regime.includes('恐惧')||regime.includes('极度'))?'rgba(239,68,68,.1);color:var(--red)':regime&&regime.includes('贪婪')?'rgba(34,197,94,.1);color:var(--green)':'rgba(234,179,8,.1);color:var(--yellow)';
    el.innerHTML=`<div class="sc-empty">${regime?'<span class="sc-pill" style="background:'+regimeCl+'">'+esc(regime)+'</span> ':''}最近无符合条件的交易信号</div>`;return;
  }
  const isDashOnly=!isFallback&&data.latest.tgSent===false;
  let h='';
  if(data.latest.regime){const r=data.latest.regime;const rc=r.includes('恐惧')||r.includes('极度')?'rgba(239,68,68,.1);color:var(--red)':r.includes('贪婪')?'rgba(34,197,94,.1);color:var(--green)':'rgba(234,179,8,.1);color:var(--yellow)';h+=`<div style="margin-bottom:8px"><span class="sc-pill" style="background:${rc}">${esc(r)}</span></div>`;}
  if(isFallback)h+='<div style="font-size:9px;color:var(--text3);margin-bottom:6px">当前无新信号，以下为上一期推荐</div>';
  else if(isDashOnly)h+='<div style="font-size:9px;color:var(--green);margin-bottom:6px">⚡ 仅看板 — 低门槛信号</div>';
  for(const p of picks){
    const sym=p.symbol||p.coin+'USDT';const coin=p.coin||sym.replace('USDT','');
    const bull=p.direction==='LONG'||(p.compositeScore&&p.compositeScore>=68);
    const now=px[sym];let pnlH='';
    if(now&&p.price){const pct=(now-p.price)/p.price*100;const pnl=bull?pct:-pct;pnlH=`<span class="sc-pill" style="background:${pnl>=0?'rgba(34,197,94,.12);color:var(--green)':'rgba(239,68,68,.12);color:var(--red)'}">${pnl>=0?'+':''}${pnl.toFixed(2)}%</span>`;}
    const scoreColor=p.compositeScore>=80?'var(--green)':p.compositeScore>=50?'var(--green)':'var(--red)';
    h+=`<div class="sc-row"${isFallback?' style="opacity:.6"':''}><span class="dir ${bull?'bull':'bear'}">${bull?'LONG':'SHORT'}</span><span class="sym" onclick="openTV(${jsArg(coin)})" style="font-size:12px;cursor:pointer">${esc(coin)}</span><span style="color:var(--text2);font-size:10px">$${fP(p.price)}</span>${pnlH}<span style="margin-left:auto;font-size:11px;font-weight:900;color:${scoreColor}">${p.compositeScore}</span></div>`;
  }
  if(typeof pooled!=='undefined'&&pooled.length){h+=`<div class="sc-expand" onclick="toggleDetail('picks-pool')">候选池 ${pooled.length} 个（因子不足 / 止损过近，未达推送门槛）▾</div><div class="sc-detail" id="picks-pool">${pooled.map(p=>`<div class="sc-row" style="opacity:.7"><span class="sym" onclick="openTV(${jsArg(p.coin||String(p.symbol||'').replace('USDT',''))})" style="cursor:pointer">${esc(p.coin||p.symbol)}</span><span style="font-size:9px;color:var(--text3)">${p.activeFactors||0} 因子 · 止损 ${_stopPct(p).toFixed(2)}% · ${(p.tags||[]).slice(0,2).map(esc).join(' ')}</span></div>`).join('')}</div>`;}
  el.innerHTML=h;
}

function renderMmAlerts(){
  const data=sigData.mm;const el=document.getElementById('sig-mm');if(!el)return;
  if(!data?.alerts?.length){
    const ageEl=document.getElementById('mm-alert-age');if(ageEl&&data?.timestamp)ageEl.textContent=_ageStr(data.timestamp);
    const tsStr=data?.timestamp?_ageStr(data.timestamp):'';
    el.innerHTML='<div class="sc-status ok" style="font-size:10px"><span>✔</span> 暂无做市商异动信号'+(tsStr?'<div style="font-size:9px;color:var(--text3);margin-top:4px">最近检查 '+tsStr+'</div>':'')+'</div>';return;
  }
  const ageEl=document.getElementById('mm-alert-age');
  if(ageEl&&data.timestamp){let s=_ageStr(data.timestamp);if(data.counts)s+=' · A'+(data.counts.A||0)+' B'+(data.counts.B||0)+' C'+(data.counts.C||0);ageEl.textContent=s;}
  const longs=[],shorts=[];
  for(const a of data.alerts){if(a.direction==='空')shorts.push(a);else longs.push(a);}
  let h=`<div style="display:flex;gap:8px;margin-bottom:6px"><span style="font-size:13px;font-weight:900;color:var(--green)">↑${longs.length}</span><span style="font-size:13px;font-weight:900;color:var(--red)">↓${shorts.length}</span><span style="font-size:10px;color:var(--text3);align-self:center">共${data.alerts.length}个异动</span></div>`;
  const tierColor={A:'var(--red)',B:'var(--yellow)',C:'var(--text3)'};
  // 该族 eval 实测 24h 方向准确率 ~38%（负期望）：A 级正常展示，B/C 默认折叠，并把真实命中率写在卡上
  const evSrc=(sigData.bt?.eval?.sources||[]).find(x=>x.id==='mm-alerts');
  if(evSrc){const r=evSrc.recent||{},l=evSrc.lifetime||{};h+=`<div style="font-size:9px;color:var(--text3);margin:-2px 0 6px">该信号族真实命中率：近${r.days||14}天 24h <b class="${(r.acc24h||0)>=50?'pos':'neg'}">${r.acc24h!=null?r.acc24h.toFixed(1)+'%':'—'}</b> · 累计 <b class="${(l.acc24h||0)>=50?'pos':'neg'}">${l.acc24h!=null?l.acc24h.toFixed(1)+'%':'—'}</b>（基准 50%）</div>`;}
  const tierRank={A:0,B:1,C:2};data.alerts=[...data.alerts].sort((a,b)=>(tierRank[a.tier]??3)-(tierRank[b.tier]??3)||(b.maxScore||0)-(a.maxScore||0));
  const aCount=data.alerts.filter(a=>a.tier==='A').length;
  const showN=aCount>0?Math.max(aCount,3):3;
  for(const a of data.alerts.slice(0,showN)){
    const dirCl=a.direction==='空'?'bear':'bull';
    const price=typeof a.latestPrice==='number'?(a.latestPrice<1?'$'+a.latestPrice.toFixed(4):'$'+a.latestPrice.toFixed(2)):'';
    h+=`<div class="sc-row"><span class="dir ${dirCl}">${a.direction==='空'?'空':'多'}</span><span class="sym" onclick="openTV(${jsArg(a.symbol)})" style="cursor:pointer">${esc(a.symbol)}</span><span style="font-size:9px;font-weight:700;color:${tierColor[a.tier]}">${esc(a.tier)}</span><span style="color:var(--text2)">${price}</span><span style="margin-left:auto;font-size:10px;color:var(--text3)">${a.maxScore}分</span></div>`;
  }
  if(data.alerts.length>showN)h+=`<div class="sc-expand" onclick="toggleDetail('mm-detail')">展开 B/C 级 ${data.alerts.length-showN} 个（低置信）▾</div>`;
  h+=`<div class="sc-detail" id="mm-detail">`;
  for(const a of data.alerts.slice(showN)){
    const dirCl=a.direction==='空'?'bear':'bull';const price=typeof a.latestPrice==='number'?(a.latestPrice<1?'$'+a.latestPrice.toFixed(4):'$'+a.latestPrice.toFixed(2)):'';
    h+=`<div class="sc-row"><span class="dir ${dirCl}">${a.direction==='空'?'空':'多'}</span><span class="sym" onclick="openTV(${jsArg(a.symbol)})" style="cursor:pointer">${esc(a.symbol)}</span><span style="font-size:9px;font-weight:700;color:${tierColor[a.tier]}">${esc(a.tier)}</span><span style="color:var(--text2)">${price}</span><span style="margin-left:auto;font-size:10px;color:var(--text3)">${a.maxScore}分</span></div>`;
  }
  h+=`</div>`;
  el.innerHTML=h;
}

function renderFutures(){
  const d=sigData.futures;const el=document.getElementById('sig-futures');if(!el)return;
  if(!d||!d.timestamp){el.innerHTML='<div class="sc-empty">暂无合约数据</div>';return;}
  const ageEl=document.getElementById('futures-age');
  if(ageEl)ageEl.textContent=_ageStr(d.timestamp)+' · '+d.count+'币';
  function fOI(v){return v>=1e9?'$'+(v/1e9).toFixed(1)+'B':v>=1e6?'$'+(v/1e6).toFixed(0)+'M':'$'+(v/1e3).toFixed(0)+'K';}
  const oi=(d.oiGainers||[]).filter(t=>!isRWA(t.coin));const hot=(d.hot||[]).filter(t=>!isRWA(t.coin));// 服务器端没剔代币化股票（SAMSUNG/KORU/SKHYNIX…），前端剔
  let h='';
  if(oi.length){
    h+=`<div style="font-size:10px;font-weight:700;color:var(--white);margin-bottom:3px">OI 增幅 TOP</div>`;
    for(const t of oi.slice(0,6)){
      const cl=t.oiChg>0?'pos':'neg';
      h+=`<div class="sc-row"><span class="sym" onclick="openTV(${jsArg(t.coin)})" style="cursor:pointer">${esc(t.coin)}</span><div class="sc-bar"><div class="fill" style="width:${Math.min(Math.abs(t.oiChg||0),100)}%;background:${t.oiChg>0?'var(--green)':'var(--red)'}"></div></div><span class="${cl}" style="font-weight:600">${fC(t.oiChg)}</span><span style="color:var(--text3);font-size:10px">${fOI(t.oi)}</span></div>`;
    }
  }
  if(hot.length){
    h+=`<div style="font-size:10px;font-weight:700;color:var(--white);margin:6px 0 3px">热门合约</div>`;
    for(const t of hot.slice(0,5)){
      const cl=t.priceChg>=0?'pos':'neg';
      h+=`<div class="sc-row"><span class="sym" onclick="openTV(${jsArg(t.coin)})" style="cursor:pointer">${esc(t.coin)}</span><span class="${cl}" style="font-weight:600">${fC(t.priceChg)}</span><span style="color:var(--text3);font-size:10px">${fOI(t.vol)}</span></div>`;
    }
  }
  if(!h)h='<div class="sc-empty">暂无合约数据'+(d.timestamp?'<div style="font-size:9px;color:var(--text3);margin-top:4px">最近更新 '+_ageStr(d.timestamp)+'</div>':'')+'</div>';
  if(oi.length>6)h+=`<div class="sc-expand" onclick="toggleDetail('fut-detail')">查看更多 ▾</div><div class="sc-detail" id="fut-detail">${oi.slice(6).map(t=>`<div class="sc-row"><span class="sym" onclick="openTV(${jsArg(t.coin)})" style="cursor:pointer">${esc(t.coin)}</span><span class="${t.oiChg>0?'pos':'neg'}" style="font-weight:600">${fC(t.oiChg)}</span><span style="color:var(--text3);font-size:10px">${fOI(t.oi)}</span></div>`).join('')}</div>`;
  el.innerHTML=h;
}

function renderAlphaAlert(){
  let d=sigData.alphaAlert;const el=document.getElementById('sig-alpha');if(!el)return;
  if(!d||!d.timestamp){el.innerHTML='<div class="sc-empty">暂无Alpha数据</div>';return;}
  const ageEl=document.getElementById('alpha-age');if(ageEl)ageEl.textContent=_ageStr(d.timestamp);
  // 剔除灰尘盘：市值 <$1M 且 24h 成交 <$500K 的 +900% 没有参考价值
  const _real=_alphaReal;
  d={...d,gainers:(d.gainers||[]).filter(_real),losers:(d.losers||[]).filter(_real)};
  const gc=d.gainers.length;const lc=d.losers.length;
  let h=`<div style="display:flex;gap:8px;margin-bottom:6px"><span style="font-size:13px;font-weight:900;color:var(--green)">📈${gc}</span><span style="font-size:13px;font-weight:900;color:var(--red)">📉${lc}</span></div>`;
  if(d.gainers?.length){
    h+=`<div style="font-size:9px;color:var(--text3);margin-bottom:2px">暴涨</div>`;
    for(const t of d.gainers.slice(0,6)){h+=`<div class="sc-row"><span class="sym" onclick="openTV(${jsArg(t.sym)})" style="cursor:pointer">${esc(t.sym)}</span><div class="sc-bar"><div class="fill" style="width:${Math.min(Math.abs(t.chg),100)}%;background:var(--green)"></div></div><span class="pos" style="font-weight:600">${fC(t.chg)}</span></div>`;}
  }
  if(d.losers?.length){
    h+=`<div style="font-size:9px;color:var(--text3);margin:4px 0 2px">暴跌</div>`;
    for(const t of d.losers.slice(0,6)){h+=`<div class="sc-row"><span class="sym" onclick="openTV(${jsArg(t.sym)})" style="cursor:pointer">${esc(t.sym)}</span><div class="sc-bar"><div class="fill" style="width:${Math.min(Math.abs(t.chg),100)}%;background:var(--red)"></div></div><span class="neg" style="font-weight:600">${fC(t.chg)}</span></div>`;}
  }
  if(!d.gainers?.length&&!d.losers?.length)h+='<div class="sc-empty">暂无异动'+(d.timestamp?'<div style="font-size:9px;color:var(--text3);margin-top:4px">最近更新 '+_ageStr(d.timestamp)+'</div>':'')+'</div>';
  el.innerHTML=h;
}

function _squareTone(label,en){
  if(label==='BULLISH')return{text:en?'Bullish':'偏多',bg:'rgba(34,197,94,.12)',cl:'var(--green)'};
  if(label==='BEARISH')return{text:en?'Bearish':'偏空',bg:'rgba(239,68,68,.12)',cl:'var(--red)'};
  return{text:en?'Neutral':'中性',bg:'rgba(234,179,8,.12)',cl:'var(--yellow)'};
}

function renderSquareSentiment(){
  const d=sigData.square;const el=document.getElementById('sig-square');if(!el)return;
  const en=isEN();
  // 保留卡片占位，避免 3 列网格缺一格；无数据时显示空态
  const card=document.getElementById('sc-square');
  if(card)card.style.display='';
  if(!d||!d.timestamp){el.innerHTML=`<div class="sc-empty">${en?'No Square sentiment yet':'暂无Square情绪数据'}</div>`;return;}
  const ageEl=document.getElementById('square-age');if(ageEl)ageEl.textContent=_ageStr(d.timestamp);
  const feed=d.feed||{};const overall=d.overall||{};const coins=Array.isArray(d.coins)?d.coins:[];
  const ov=_squareTone(overall.label,en);
  const botPct=Number(feed.botPct||0);
  const botTone=botPct>=40?{bg:'rgba(239,68,68,.12)',cl:'var(--red)'}:botPct>=25?{bg:'rgba(234,179,8,.12)',cl:'var(--yellow)'}:{bg:'rgba(34,197,94,.1)',cl:'var(--green)'};

  let h='';
  h+=`<div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:7px">`;
  h+=`<span class="sc-pill" style="background:${ov.bg};color:${ov.cl}">${en?'Overall':'整体'} ${ov.text}</span>`;
  h+=`<span class="sc-pill" style="background:rgba(126,238,230,.08);color:var(--text2)">${en?'Sampled posts':'采样帖子'} ${feed.posts||0}</span>`;
  h+=`<span class="sc-pill" style="background:rgba(126,238,230,.08);color:var(--text2)">${en?'Coins':'币种'} ${feed.uniqueCoins||0}</span>`;
  h+=`<span class="sc-pill" style="background:${botTone.bg};color:${botTone.cl}">Bot ${(Number.isFinite(botPct)?botPct:0).toFixed(1)}%</span>`;
  h+=`</div>`;

  if(!coins.length){
    h+=`<div class="sc-empty">${en?'No coin breakdown yet':'暂无币种细分'}</div>`;
    el.innerHTML=h;
    return;
  }

  const fmtN=n=>n>=1e6?(n/1e6).toFixed(1)+'M':n>=1e3?(n/1e3).toFixed(1)+'K':String(n||0);
  const row=(c,compact=false)=>{
    const symbol=esc(c.symbol||'-');
    const tone=_squareTone(c?.sentiment?.label,en);
    const cBot=Number(c.botPct||0);
    const cBotCl=cBot>=40?'var(--red)':cBot>=25?'var(--yellow)':'var(--text3)';
    const ph=c.perHour!=null?Number(c.perHour):null;
    const heatTxt=ph!=null?(ph>=1?`≈${ph.toFixed(ph>=10?0:1)} ${en?'posts/h':'帖/时'}`:`≈${Math.round(ph*24)} ${en?'posts/day':'帖/天'}`):`${fmtN(Number(c.heat7d||c.mentions||0))} ${en?'7d posts':'7日发帖'}`;
    const pace='';
    let r=`<div class="sc-row"><span class="sym" onclick="openTV(${jsArg(c.symbol||'-')})" style="cursor:pointer">${symbol}</span><span class="sc-pill" style="background:${tone.bg};color:${tone.cl}">${tone.text}</span><span style="font-size:10px;color:var(--text2)">${heatTxt}</span>${pace?`<span style="font-size:9px;color:var(--text3)">${pace}</span>`:''}<span style="font-size:9px;color:${cBotCl};margin-left:auto">Bot ${cBot.toFixed(0)}%</span></div>`;
    if(!compact&&c.top?.content){r+=`<div style="font-size:9px;color:var(--text3);margin:-2px 0 4px 2px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${esc(c.top.content)}">${c.top.link?`<a href="${esc(c.top.link)}" target="_blank" rel="noopener" style="color:var(--text3);text-decoration:none">`:''}🔥 ${esc(c.top.content.replace(/\s+/g,' ').slice(0,60))} · ${fmtN(c.top.views)} ${en?'views':'浏览'}${c.top.link?'</a>':''}</div>`;}
    return r;
  };

  for(const c of coins.slice(0,6))h+=row(c);
  if(coins.length>6){
    h+=`<div class="sc-expand" onclick="toggleDetail('square-detail')">${en?'View more':'查看更多'} ▾</div>`;
    h+=`<div class="sc-detail" id="square-detail">${coins.slice(6).map(c=>row(c,true)).join('')}</div>`;
  }
  h+=`<div style="font-size:9px;color:var(--text3);margin-top:6px">${en?'Source: Binance Square scrape + bot filter':'来源：Binance Square 抓取 + Bot 过滤'}</div>`;
  el.innerHTML=h;
}

function renderGrid(){
  const data=sigData.grid;const el=document.getElementById('sig-grid');if(!el)return;
  if(!data?.top15?.length){el.innerHTML='<div class="sc-empty">暂无网格扫描数据</div>';return;}
  const ageEl=document.getElementById('grid-age');if(ageEl&&data.timestamp)ageEl.textContent=_ageStr(data.timestamp);
  const items=[...data.top15].sort((a,b)=>(+(b.score||0))-(+(a.score||0)));
  let h='';
  for(const c of items.slice(0,6)){
    const hurst=+(c.hurst||0);const hCl=hurst<0.4?'pos':hurst<0.5?'':'neg';
    const profit=+(c.netProfitPerGrid||0);const profitCl=profit>=0?'pos':'neg';
    h+=`<div class="sc-row"><span class="sym" onclick="openTV(${jsArg((c.symbol||'').replace('USDT',''))})" style="cursor:pointer">${esc((c.symbol||'').replace('USDT',''))}</span><span style="font-weight:800;color:var(--white)">${c.score||0}分</span><span class="${hCl}" style="font-size:10px">H${hurst.toFixed(2)}</span><span class="${profitCl}" style="margin-left:auto;font-size:10px;font-weight:700">${profit>=0?'+':''}${profit.toFixed(2)}%/格</span></div>`;
  }
  if(items.length>6)h+=`<div class="sc-expand" onclick="toggleDetail('grid-detail')">查看全部 ${items.length} 个 ▾</div><div class="sc-detail" id="grid-detail">${items.slice(6).map(c=>{const hurst=+(c.hurst||0);const hCl=hurst<0.4?'pos':hurst<0.5?'':'neg';const profit=+(c.netProfitPerGrid||0);const profitCl=profit>=0?'pos':'neg';return`<div class="sc-row"><span class="sym" onclick="openTV(${jsArg((c.symbol||'').replace('USDT',''))})" style="cursor:pointer">${esc((c.symbol||'').replace('USDT',''))}</span><span style="font-weight:800;color:var(--white)">${c.score||0}分</span><span class="${hCl}" style="font-size:10px">H${hurst.toFixed(2)}</span><span class="${profitCl}" style="margin-left:auto;font-size:10px;font-weight:700">${profit>=0?'+':''}${profit.toFixed(2)}%/格</span></div>`;}).join('')}</div>`;
  el.innerHTML=h;
}

// ═══ Whale + On-chain（v2：合约主动买卖 + OI，叠链上资金卡已拉数据）═══
function _whaleFmt(v){const n=Math.abs(+v||0);return n>=1e9?'$'+(v/1e9).toFixed(1)+'B':n>=1e6?'$'+(v/1e6).toFixed(1)+'M':n>=1e3?'$'+(v/1e3).toFixed(0)+'K':'$'+Math.round(v||0);}
function _whaleLight(bias,en){
  if(bias==='bullish')return{color:'#00c853',bg:'rgba(0,200,83,.08)',icon:'🟢',text:en?'Bullish pressure':'偏多压力',tip:en?'Taker buy + OI / chain outflow lean risk-on':'合约主动买占优，叠加持仓/链上流出 → 偏多'};
  if(bias==='bearish')return{color:'#ff1744',bg:'rgba(255,23,68,.08)',icon:'🔴',text:en?'Bearish pressure':'偏空压力',tip:en?'Taker sell / exchange inflow lean risk-off':'合约主动卖占优，或资金涌入交易所 → 偏空'};
  return{color:'var(--text3)',bg:'var(--bg2)',icon:'🟡',text:en?'Mixed / quiet':'方向不明',tip:en?'No strong large-player skew in the last 24h':'近 24h 大资金没有一边倒'};
}
function renderWhale(){
  const d=sigData.whale;const el=document.getElementById('sig-whale');if(!el)return;
  const card=document.getElementById('sc-whale');if(card)card.style.display='';
  const en=isEN();
  if(!d||d.unavailable||!(d.futures||d.version===2||d.signal)){
    el.innerHTML=`<div class="sc-empty" style="font-size:11px;padding:12px;color:var(--text3)">${en?'No large-player pulse yet':'暂无大户脉搏数据'}</div>`;
    return;
  }
  const fM=_whaleFmt;
  const fut=d.futures||{};
  const ageEl=document.getElementById('whale-age');
  if(ageEl)ageEl.textContent=`24h${d.ts?' · '+_ageStr(d.ts):''}`;

  // 叠已拉取的链上卡数据，微调总分（不重复请求）
  let score=+(d.signal?.score||0);
  const reasons=[...(d.signal?.signals||[])];
  const ef=sigData.exchangeFlow;const sf=sigData.stableFlow;
  if(ef&&Number.isFinite(ef.totalNetFlowETH)){
    if(ef.totalNetFlowETH>800){score+=1;reasons.push(en?`ETH leave exch ${ef.totalNetFlowETH}`:`ETH出金 ${ef.totalNetFlowETH}`);}
    else if(ef.totalNetFlowETH<-800){score-=1;reasons.push(en?`ETH enter exch ${Math.abs(ef.totalNetFlowETH)}`:`ETH入金 ${Math.abs(ef.totalNetFlowETH)}`);}
  }
  if(sf&&Number.isFinite(sf.netFlowUSD)){
    if(sf.netFlowUSD>15e6){score+=1;reasons.push(en?`Stable leave $${fM(sf.netFlowUSD)}`:`稳定币出金 $${fM(sf.netFlowUSD).slice(1)}`);}
    else if(sf.netFlowUSD<-15e6){score-=1;reasons.push(en?`Stable enter $${fM(Math.abs(sf.netFlowUSD))}`:`稳定币入金 $${fM(Math.abs(sf.netFlowUSD)).slice(1)}`);}
  }
  // 去重 reasons
  const uniq=[];const seen=new Set();
  for(const r of reasons){if(!seen.has(r)){seen.add(r);uniq.push(r);}}
  const bias=score>=2?'bullish':score<=-2?'bearish':'neutral';
  // 写回 overview / regime 可读
  if(d.signal){d.signal.bias=bias;d.signal.score=score;d.signal.signals=uniq.slice(0,6);}

  const light=_whaleLight(bias,en);
  const btc=fut.btc;const eth=fut.eth;const oi=fut.oi||{};
  const buys=(fut.buyPressure||[]).filter(x=>!isRWA(x.symbol)).slice(0,5);
  const sells=(fut.sellPressure||[]).filter(x=>!isRWA(x.symbol)).slice(0,5);

  let h=`<div style="background:${light.bg};border-radius:var(--r);padding:10px 12px;margin-bottom:8px">`;
  h+=`<div style="display:flex;align-items:center;gap:6px;margin-bottom:4px"><span style="font-size:16px">${light.icon}</span><span style="font-weight:800;font-size:13px;color:${light.color}">${light.text}</span><span style="margin-left:auto;font-size:9px;color:var(--text3)">${en?'score':'分'} ${score}</span></div>`;
  h+=`<div style="font-size:11px;color:var(--text2);line-height:1.5">${light.tip}</div>`;
  if(uniq.length)h+=`<div style="margin-top:6px;font-size:9px;color:var(--text3);line-height:1.45">${uniq.slice(0,4).map(esc).join(' · ')}</div>`;
  h+=`</div>`;

  // BTC / ETH 摘要
  const cell=(label,mainHtml,subHtml='')=>`<div style="background:var(--bg2);border:1px solid var(--border);border-radius:var(--r);padding:6px 8px;flex:1;min-width:0"><div style="font-size:9px;color:var(--text3)">${label}</div><div style="font-size:12px;font-weight:800;margin-top:2px">${mainHtml}</div>${subHtml?`<div style="font-size:9px;margin-top:1px">${subHtml}</div>`:''}</div>`;
  const netCell=(label,row)=>{
    if(!row)return cell(label,'—');
    const n=+row.netFlow||0;
    return cell(label,`<span class="${n>=0?'pos':'neg'}">${n>=0?'+':''}${fM(n)}</span>`,`<span class="${cls(row.chg)}">${fC(row.chg)}</span>`);
  };
  h+=`<div style="display:flex;gap:6px;margin-bottom:8px">`;
  h+=netCell('BTC '+(en?'taker':'主动净额'),btc);
  h+=netCell('ETH '+(en?'taker':'主动净额'),eth);
  if(oi.btc){
    const p=+oi.btc.oiChgPct||0;
    h+=cell('BTC OI Δ',`<span class="${cls(p)}">${p>=0?'+':''}${p.toFixed(1)}%</span>`,`${fM(oi.btc.oiUsd)}`);
  }
  h+=`</div>`;

  const row=(x,side)=>{
    const n=+x.netFlow||0;
    return `<div class="sc-row"><span class="sym" onclick="openTV(${jsArg(x.symbol)})" style="cursor:pointer">${esc(x.symbol)}</span><span class="${cls(x.chg)}" style="font-size:10px">${fC(x.chg)}</span><span class="${side==='buy'?'pos':'neg'}" style="margin-left:auto;font-size:10px;font-weight:700">${n>=0?'+':''}${fM(n)}</span></div>`;
  };
  if(buys.length||sells.length){
    h+=`<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">`;
    h+=`<div><div style="font-size:9px;color:var(--green);font-weight:700;margin-bottom:2px">${en?'Taker buy':'主动买入'} Top</div>${buys.map(x=>row(x,'buy')).join('')||`<div class="sc-empty">${en?'—':'暂无'}</div>`}</div>`;
    h+=`<div><div style="font-size:9px;color:var(--red);font-weight:700;margin-bottom:2px">${en?'Taker sell':'主动卖出'} Top</div>${sells.map(x=>row(x,'sell')).join('')||`<div class="sc-empty">${en?'—':'暂无'}</div>`}</div>`;
    h+=`</div>`;
  }

  h+=`<div style="font-size:9px;color:var(--text3);margin-top:8px;line-height:1.45">${en?'Source: Binance perp taker (24h rolling) + OI hist; chain overlay from ETH/stable exchange flow card.':'口径：币安永续主动买卖净额（近24h滚动）+ BTC/ETH持仓变化；链上部分叠用右侧「资金动向」已拉数据。替代已下线的 Whale Alert。'}</div>`;
  el.innerHTML=h;
}
function renderOnchain(){
  const d=sigData.exchangeFlow;const sf=sigData.stableFlow;const el=document.getElementById('sig-onchain');if(!el)return;
  if(!d&&!sf){el.innerHTML='<div class="sc-empty" style="font-size:11px;padding:12px;color:var(--text3)">暂无资金流向数据</div>';return;}
  const ageEl=document.getElementById('onchain-age');if(ageEl){const ts=d?.ts||sf?.ts;const wh=d?.windowHours||sf?.windowHours||6;ageEl.textContent=`${wh}h窗口${ts?' · '+_ageStr(ts):''}`;}
  const fM=_whaleFmt;
  let h='';

  if(d){
    if(d.partial&&Array.isArray(d.failed)&&d.failed.length){
      h+=`<div style="margin-bottom:6px;font-size:10px;color:var(--yellow)">⚠ 部分数据源失败：${d.failed.map(esc).join('、')}</div>`;
    }
    const net=d.totalNetFlowETH||0;
    const light=net>500?{icon:'🟢',color:'#00c853',bg:'rgba(0,200,83,.08)',text:'资金在撤离交易所',tip:'ETH从交易所流出 — 大户在提币自保管，短期抛压减小'}
      :net<-500?{icon:'🔴',color:'#ff1744',bg:'rgba(255,23,68,.08)',text:'资金在涌入交易所',tip:'ETH流入交易所 — 可能有人准备卖出，注意短期抛压'}
      :{icon:'🟡',color:'var(--text3)',bg:'var(--bg2)',text:'交易所资金平衡',tip:'各交易所的ETH存取没有明显倾向'};

    h+=`<div style="background:${light.bg};border-radius:var(--r);padding:10px 12px;margin-bottom:8px">`;
    h+=`<div style="display:flex;align-items:center;gap:6px;margin-bottom:4px"><span style="font-size:16px">${light.icon}</span><span style="font-weight:800;font-size:13px;color:${light.color}">${light.text}</span></div>`;
    h+=`<div style="font-size:11px;color:var(--text2);line-height:1.5">${light.tip}</div>`;
    h+=`</div>`;

    if(d.perExchange){
      const exN=Object.values(d.perExchange).filter(x=>x&&x.ok!==false).length;const covTxt=d.coverage?.label?` · 覆盖近 ${esc(d.coverage.label)}`:'';
      h+=`<div style="font-size:10px;color:var(--text3);margin-bottom:4px">${exN} 家交易所热钱包 ETH 存取（≥10 ETH${covTxt}）</div>`;
      h+=`<div style="display:grid;grid-template-columns:1fr 1fr;gap:4px;font-size:10px">`;
      const names={binance:'币安',coinbase:'Coinbase',kraken:'Kraken',okx:'OKX'};
      if(d.coverage?.short)h+=`<div style="font-size:9px;color:var(--yellow);margin-bottom:4px">⚠ 链上数据只覆盖到近 ${esc(d.coverage.label)}，不足以判方向，本卡不计入宏观 Regime</div>`;
      const icons={binance:'🟡',coinbase:'🔵',kraken:'🟣',okx:'⚫'};
      for(const [name,ex] of Object.entries(d.perExchange)){
        if(!ex)continue;
        if(ex.ok===false){
          h+=`<div style="background:var(--bg2);border-radius:var(--r);padding:6px 8px;border:1px solid var(--border)"><div style="display:flex;justify-content:space-between;align-items:center"><span>${icons[name]||'🔘'} ${names[name]||name}</span><span style="color:var(--yellow);font-weight:700;font-size:11px">⚠ 获取失败</span></div></div>`;
          continue;
        }
        const n=ex.netFlowETH;const total=ex.inflowETH+ex.outflowETH;
        let status='—',statusCl='';
        if(total===0){status='无大额';}
        else if(n>100){status='在提币';statusCl='pos';}
        else if(n<-100){status='在存入';statusCl='neg';}
        else{status='平衡';}
        h+=`<div style="background:var(--bg2);border-radius:var(--r);padding:6px 8px;border:1px solid var(--border)">`;
        h+=`<div style="display:flex;justify-content:space-between;align-items:center"><span>${icons[name]||'🔘'} ${names[name]||name}</span><span class="${statusCl}" style="font-weight:700;font-size:11px">${status}</span></div>`;
        if(total>0)h+=`<div style="font-size:9px;color:var(--text3);margin-top:2px">入${ex.inflowETH} / 出${ex.outflowETH} ETH</div>`;
        h+=`</div>`;
      }
      h+=`</div>`;
    }
  }

  if(sf){
    const sn=sf.netFlowUSD||0;const total=sf.totalToExchangeUSD+sf.totalFromExchangeUSD;
    h+=`<div style="margin-top:8px;border-top:1px solid var(--border);padding-top:8px">`;
    h+=`<div style="font-size:11px;font-weight:700;margin-bottom:4px">💰 稳定币流向 <span style="font-weight:400;color:var(--text3);font-size:9px">USDT + USDC ≥$10 万 进出交易所热钱包${sf.coverage?.label?` · 覆盖近 ${esc(sf.coverage.label)}`:''}</span></div>`;
    if(total===0){
      h+=`<div style="font-size:11px;color:var(--text3)">最近无大额稳定币进出交易所 — 安静</div>`;
    }else{
      let desc='',descCl='';
      if(sn>10_000_000){desc=`${fM(sn)} 稳定币流出交易所 — 可能在囤U等机会`;descCl='pos';}
      else if(sn<-10_000_000){desc=`${fM(Math.abs(sn))} 稳定币流入交易所 — 可能提高短期卖压`;descCl='neg';}
      else{desc='稳定币进出基本平衡';descCl='';}
      h+=`<div style="font-size:11px;line-height:1.5" class="${descCl}">${desc}</div>`;
      h+=`<div style="font-size:9px;color:var(--text3);margin-top:2px">入交易所 ${fM(sf.totalToExchangeUSD)} / 出交易所 ${fM(sf.totalFromExchangeUSD)}</div>`;
    }
    h+=`</div>`;
  }
  el.innerHTML=h;
}

// ═══ Macro Extra (Regime + Stocks + Live Alerts) ═══
// 中文新闻标题翻不了（那是数据不是文案），所以 EN 下直接换英文源 + 英文 query
function isEN(){try{return !!(window.RU7I18N&&window.RU7I18N.isEN&&window.RU7I18N.isEN());}catch(e){return false;}}
function newsUrl(){
  return isEN()
    ? '/api/news?lang=en&q='+encodeURIComponent('Federal Reserve macro economy inflation rates')+'&n=5'
    : '/api/news?q='+encodeURIComponent('美联储 宏观经济 通胀 利率')+'&n=5';
}
async function refreshMacroExtra(){
  const[stockRes,alertRes,newsRes]=await Promise.allSettled([fetchJ(`${YAHOO_URL}?s=${encodeURIComponent('SPY,QQQ,NVDA,GC=F,CL=F,IBIT,^KS11,^N225')}`),fetchJ('/api/sig/macro-alerts'),fetchJ(newsUrl())]);
  if(stockRes.status==='fulfilled'&&stockRes.value?.quoteResponse?.result){const symToId={'^ks11':'ks11','^n225':'n225'};for(const q of stockRes.value.quoteResponse.result){const raw=q.symbol.toLowerCase();const sym=symToId[raw]||raw;const el=document.getElementById('stk-'+sym);const cel=document.getElementById('stk-'+sym+'-c');if(el&&q.regularMarketPrice!=null){const price=q.regularMarketPrice;const fmt=price>=1000?price.toLocaleString('en',{maximumFractionDigits:0}):price.toFixed(2);el.textContent=(sym==='ks11'||sym==='n225'?'':'\u0024')+fmt;const chg=q.regularMarketChangePercent||0;cel.textContent=fC(chg);cel.className='sc2 '+cls(chg);}}}
  computeRegime();
  const alertData=alertRes.status==='fulfilled'?alertRes.value:null;renderMacroAlerts(alertData);
  const newsData=newsRes.status==='fulfilled'?newsRes.value:null;renderMacroNews(newsData);
}
function computeRegime(){
  let score=0;const reasons=[];
  if(state.fng){const v=+state.fng.value;if(v<=15){score+=5;reasons.push('极度恐惧');}else if(v<=25){score+=3;reasons.push('恐惧');}}
  const vix=parseFloat(document.getElementById('mc-vix-val')?.textContent);if(!isNaN(vix)){if(vix>=35){score+=5;reasons.push('VIX极高');}else if(vix>=25){score+=3;reasons.push('VIX高位');}}
  const dxy=parseFloat(document.getElementById('mc-dxy-val')?.textContent);if(!isNaN(dxy)&&dxy>105){score+=2;reasons.push('美元强势');}
  const us10y=parseFloat(document.getElementById('mc-us10y-val')?.textContent);if(!isNaN(us10y)&&us10y>4.5){score+=2;reasons.push('美债紧缩');}
  const btcFr=state.funding.find(f=>f.symbol==='BTCUSDT');if(btcFr&&Math.abs(+btcFr.lastFundingRate)>0.0005){score+=1;reasons.push('费率异常');}
  const btc=state.futures.find(t=>t.symbol==='BTCUSDT');if(btc&&+btc.priceChangePercent<-5){score+=2;reasons.push('BTC大跌');}
  // ── 上行侧风险（原来只给恐慌计分，涨起来永远 RISK-ON「多头有利」，到狂热也不变）──
  if(state.fng){const v=+state.fng.value;if(v>=90){score+=4;reasons.push('极度贪婪');}else if(v>=80){score+=2;reasons.push('高度贪婪');}else if(v>=75){score+=1;reasons.push('贪婪');}}
  if(btcFr){const fr=+btcFr.lastFundingRate*100;if(fr>=0.05){score+=2;reasons.push('多头过热(费率'+fr.toFixed(3)+'%)');}else if(fr>=0.03){score+=1;reasons.push('多头拥挤');}}
  if(btc&&+btc.priceChangePercent>10){score+=2;reasons.push('BTC急涨');}else if(btc&&+btc.priceChangePercent>6){score+=1;reasons.push('BTC快涨');}
  // 爆仓结构：空头爆仓远大于多头 = 挤空反弹（不算风险，但要标出来，别读成健康的趋势启动）
  let squeeze='';
  const liq=_cgData?.liquidations;
  if(liq&&liq.total24h>0){
    const l=+liq.long||0,sh=+liq.short||0;
    if(sh>l*3&&sh>0)squeeze='挤空反弹（空头爆仓 '+fV(sh)+' vs 多头 '+fV(l)+'）';
    else if(l>sh*3&&l>0)squeeze='多头被清（多头爆仓 '+fV(l)+' vs 空头 '+fV(sh)+'）';
  }
  const whaleBias=sigData.whale?.signal?.bias;if(whaleBias==='bearish'){score+=2;reasons.push('🐋鲸鱼净流入');}else if(whaleBias==='bullish'&&score>0){score-=1;reasons.push('🐋鲸鱼净流出');}
  const exFlow=sigData.exchangeFlow;if(exFlow&&exFlow.signal==='bearish'){score+=2;reasons.push('多所ETH净流入');}else if(exFlow&&exFlow.signal==='bullish'&&score>0){score-=1;reasons.push('多所ETH净流出');}
  const stFlow=sigData.stableFlow;if(stFlow&&stFlow.signal==='bearish'){score+=1;reasons.push('稳定币流入交易所');}else if(stFlow&&stFlow.signal==='bullish'&&score>0){score-=1;reasons.push('稳定币流出交易所');}
  const el=document.getElementById('macro-regime');const lb=document.getElementById('regime-label');const ht=document.getElementById('regime-hint');
  el.className='regime';
  const sq=squeeze?' · '+squeeze:'';
  const why=reasons.length?' · '+reasons.join(', '):'';
  if(score>=8){el.classList.add('extreme');lb.textContent='EXTREME RISK';ht.textContent='极端环境 — 减仓/对冲'+why+sq;}
  else if(score>=5){el.classList.add('risk-off');lb.textContent='RISK-OFF';ht.textContent='风险偏高 — 降杠杆'+why+sq;}
  else if(score>=2){el.classList.add('neutral');lb.textContent='NEUTRAL';ht.textContent='中性环境 — 正常仓位'+why+sq;}
  else{el.classList.add('risk-on');lb.textContent='RISK-ON';ht.textContent='正常仓位，多头设置有利'+sq;}
}
function renderMacroAlerts(data){
  const el=document.getElementById('macro-alerts');
  if(!data?.regime&&!data?.alerts?.length){el.innerHTML='<div class="mal-ok">无宏观异常数据</div>';return;}
  // New format: {regime, score, factors, snapshot, lastCheck}
  if(data.regime){
    const s=data.score||0;
    const clr=s<=-4?'var(--red)':s<0?'var(--yellow)':s>0?'var(--mint)':'var(--text2)';
    let html=`<div style="display:flex;align-items:center;gap:8px;padding:6px 10px 4px"><span style="color:${clr};font-weight:700;font-size:13px">${esc(data.regime)}</span><span style="font-size:10px;color:var(--text3)">多空倾向 ${s>0?'+':''}${s} <span title="此分数是四因子的多空方向打分；顶部横幅是风险等级（越高越该降仓），两者口径不同" style="cursor:help">ⓘ</span></span></div>`;
    if(data.factors?.length){html+='<div style="display:flex;flex-wrap:wrap;gap:4px;padding:2px 10px 8px">';for(const f of data.factors)html+=`<span style="background:var(--surface);border:1px solid var(--border);border-radius:4px;padding:2px 8px;font-size:10px;color:var(--text2)">${esc(f)}</span>`;html+='</div>';}
    el.innerHTML=html;
    if(data.lastCheck){const age=Math.round((Date.now()-data.lastCheck)/60000);const ageEl=document.getElementById('macro-alert-age');if(ageEl)ageEl.textContent=age<60?`${age}分钟前`:`${Math.round(age/60)}小时前`;}
    return;
  }
  // Legacy format: {alerts:[...]}
  const cutoff=Date.now()-24*3600000;const recent=(data.alerts||[]).filter(a=>a.ts>cutoff).sort((a,b)=>b.ts-a.ts);
  if(!recent.length){el.innerHTML='<div class="mal-ok">过去 24h 无宏观异常 ✓</div>';return;}
  const ageStr=ts=>{const m=Math.round((Date.now()-ts)/60000);return m<60?m+'分钟前':Math.round(m/60)+'小时前';};
  let html='';for(const a of recent.slice(0,10)){html+=`<div class="mal-item"><div class="mal-body"><div class="mal-tag">${esc(a.tag||a.key||'')}</div><div class="mal-msg">${esc(a.msg||'')}</div>${a.action?`<div class="mal-action">→ ${esc(a.action)}</div>`:''}</div><span class="mal-time">${ageStr(a.ts)}</span></div>`;}
  el.innerHTML=html;
  if(data.lastCheck){const age=Math.round((Date.now()-data.lastCheck)/60000);const ageEl=document.getElementById('macro-alert-age');if(ageEl)ageEl.textContent=age<60?`${age}分钟前`:`${Math.round(age/60)}小时前`;}
}
function renderMacroNews(data){
  const el=document.getElementById('macro-news');
  if(!data?.items?.length){el.innerHTML='<div style="padding:10px 12px;font-size:10px;color:var(--text3)">暂无新闻</div>';return;}
  const ageStr=d=>{if(!d)return '';const ms=Date.now()-new Date(d).getTime();const h=Math.round(ms/3600000);
    if(isEN())return h<1?'just now':h<24?h+'h ago':Math.round(h/24)+'d ago';
    return h<1?'刚刚':h<24?h+'小时前':Math.round(h/24)+'天前';};
  let html='';
  for(const n of data.items.slice(0,5)){html+=`<div class="news-item"><div class="ni-dot"></div><div class="ni-body"><a class="ni-title" href="${esc(n.link)}" target="_blank" rel="noopener">${esc(n.title)}</a><div class="ni-meta">${esc(n.source||'')}${n.pubDate?' · '+ageStr(n.pubDate):''}</div></div></div>`;}
  el.innerHTML=html;
}

// UI
function togglePause(){paused=!paused;document.getElementById('pauseBtn').textContent=paused?tLang('resume'):tLang('pause');if(paused){document.querySelector('.d').className='d p';clearInterval(timer);clearInterval(countdownTimer);}else{document.querySelector('.d').className='d';startTimer();refreshAll();}}
function copySymbol(sym){navigator.clipboard?.writeText(sym);showNotif(`已复制: ${sym}`);}
function openTV(sym,ca,chain){let url=`/coin/${encodeURIComponent(sym)}`;const q=new URLSearchParams();if(ca)q.set('ca',ca);if(chain)q.set('chain',chain);if(q.size)url+=`?${q}`;window.open(url,'_blank');}
function openTVDirect(sym){window.open(`https://www.tradingview.com/chart/?symbol=BINANCE:${encodeURIComponent(sym)}USDT.P`,'_blank');}
function showNotif(msg){const el=document.getElementById('notif');el.textContent=msg;el.classList.add('show');setTimeout(()=>el.classList.remove('show'),3000);}
// 后台标签页不刷新（一轮全量约 1MB，挂着不看纯烧流量），切回来若数据过期立刻补一次
let _lastRefreshTs=0;
function startTimer(){
  timer=setInterval(()=>{if(!paused&&!document.hidden)refreshAll();},REFRESH_MS);
  countdownTimer=setInterval(()=>{if(!paused&&!document.hidden){countdown--;if(countdown<=0)countdown=REFRESH_MS/1000;}},1000);
}
document.addEventListener('visibilitychange',()=>{
  if(document.hidden||paused)return;
  if(Date.now()-_lastRefreshTs>REFRESH_MS)refreshAll();
});

// ═══ Watchlist ═══
function getWatchlist(){return JSON.parse(localStorage.getItem('ru7_wl')||'[]');}
function saveWatchlist(wl){localStorage.setItem('ru7_wl',JSON.stringify(wl));}
function toggleWatch(sym){const wl=getWatchlist();const i=wl.indexOf(sym);if(i>=0)wl.splice(i,1);else wl.push(sym);saveWatchlist(wl);renderWatchlist();updateStarButtons();}
function isWatched(sym){return getWatchlist().includes(sym);}
function _encArg(s){return encodeURIComponent(String(s||'')).replace(/[!'()*]/g,c=>'%'+c.charCodeAt(0).toString(16).toUpperCase());}
function starHtml(sym){const a=_encArg(sym);return `<button class="star-btn${isWatched(sym)?' on':''}" data-sym="${esc(sym)}" onclick="event.stopPropagation();toggleWatch(decodeURIComponent('${a}'))" title="自选">★</button>`;}
function renderWatchlist(){
  const wl=getWatchlist(),el=document.getElementById('watchlistStrip');if(!el)return;
  if(!wl.length){el.innerHTML='';return;}
  const futMap=new Map();for(const t of state.futures)futMap.set(t.symbol.replace('USDT',''),t);
  const spotMap=new Map();for(const t of state.spot)spotMap.set(t.symbol.replace('USDT',''),t);
  let html='';
  for(const sym of wl){
    const t=futMap.get(sym)||spotMap.get(sym);
    const price=t?fP(t.lastPrice):'--';const chg=t?+t.priceChangePercent:0;
    html+=`<div class="wl-item" onclick="openTV(${jsArg(sym)})"><div class="wl-sym">${esc(sym)}</div><div class="wl-price">$${price}</div><div class="wl-chg ${cls(chg)}">${fC(chg)}</div><span class="wl-rm" onclick="event.stopPropagation();toggleWatch(decodeURIComponent('${_encArg(sym)}'))">✕</span></div>`;
  }
  el.innerHTML=html;
}
function updateStarButtons(){document.querySelectorAll('.star-btn').forEach(b=>{const sym=b.dataset?.sym;if(sym)b.classList.toggle('on',isWatched(sym));});}

// ═══ Global Search ═══
function onGlobalSearch(){
  const q=(document.getElementById('globalSearch')?.value||'').trim();
  const qU=q.toUpperCase();
  const qL=q.toLowerCase();
  const el=document.getElementById('searchResults');
  if(!q||q.length<1){el.classList.remove('open');return;}
  const results=[];
  const spotSet=new Set();for(const t of state.spot)spotSet.add(t.symbol.replace('USDT',''));
  const alphaMap=new Map();for(const t of state.alpha)alphaMap.set((t.symbol||'').toUpperCase(),t);
  const frMap=new Map();for(const f of state.funding)frMap.set(f.symbol.replace('USDT',''),+f.lastFundingRate);
  const seen=new Set();
  // Futures
  // 搜索走 futuresAll —— 排行榜里剔掉的代币化股票/商品仍然要能搜到，只是打上标签
  for(const t of state.futuresAll){const sym=t.symbol.replace('USDT','');if(!sym.includes(qU))continue;if(seen.has(sym))continue;seen.add(sym);
    const tags=[];tags.push('合约');if(state.tradfi.has(sym))tags.push('股票/商品');if(spotSet.has(sym))tags.push('现货');if(alphaMap.has(sym))tags.push('Alpha');
    results.push({sym,name:'',price:+t.lastPrice,chg:+t.priceChangePercent,vol:+t.quoteVolume,fr:frMap.get(sym)||0,tags,ca:'',cn:''});}
  // Alpha (including offline via alphaAll — matches symbol, name, alphaId, contractAddress)
  for(const t of state.alphaAll){
    const symU=(t.symbol||'').toUpperCase();
    const nameU=(t.name||'').toUpperCase();
    const aid=(t.alphaId||'').toUpperCase();
    const ca=(t.contractAddress||'').toLowerCase();
    if(t.offline&&t.cexOffDisplay&&isRWA(t.symbol))continue;
    const hit=symU.includes(qU)||nameU.includes(qU)||aid.includes(qU)||(q.length>=6&&ca.includes(qL));
    if(!hit||seen.has(symU))continue;seen.add(symU);
    const tags=['Alpha'];
    if(t.offline||t.cexOffDisplay)tags.push('仅链上');
    results.push({sym:t.symbol||'',name:t.name||'',price:+(t.price||0),chg:+(t.percentChange24h||0),vol:+(t.volume24h||0),fr:0,tags,ca:t.contractAddress||'',cn:t.chainName||''});}
  // Spot
  for(const t of state.spot){const sym=t.symbol.replace('USDT','');if(!sym.includes(qU)||seen.has(sym))continue;seen.add(sym);
    results.push({sym,name:'',price:+t.lastPrice,chg:+t.priceChangePercent,vol:+t.quoteVolume,fr:0,tags:['现货'],ca:'',cn:''});}
  results.sort((a,b)=>b.vol-a.vol);
  if(!results.length){el.innerHTML='<div style="padding:10px;font-size:10px;color:var(--text3);text-align:center">无结果</div>';el.classList.add('open');return;}
  const tagCls={'合约':'sr-tag-fut','Alpha':'sr-tag-alpha','现货':'sr-tag-spot','仅链上':'sr-tag-alpha'};
  let html='';
  for(const r of results.slice(0,15)){
    const frStr=r.fr?(r.fr*100).toFixed(4)+'%':'';
    const nameHtml=(r.name&&r.name!==r.sym)?`<span style="color:var(--text3);font-size:9px;margin-left:3px">${esc(r.name)}</span>`:'';
    html+=`<div class="sr-item" onclick="openTV(${jsArg(r.sym)},${jsArg(r.ca)},${jsArg(r.cn)})">`;
    html+=`<span class="sr-sym">${esc(r.sym)}${nameHtml}</span><span class="sr-price">$${fP(r.price)}</span><span class="sr-chg ${cls(r.chg)}">${fC(r.chg)}</span>`;
    if(frStr)html+=`<span style="font-size:9px;color:var(--text3);width:50px;text-align:right">${frStr}</span>`;
    html+=`<span class="sr-tags">${r.tags.map(t=>`<span class="sr-tag ${tagCls[t]||''}">${t}</span>`).join('')}</span>`;
    html+=`<button class="star-btn${isWatched(r.sym)?' on':''}" onclick="event.stopPropagation();toggleWatch(decodeURIComponent('${_encArg(r.sym)}'))" style="font-size:12px">★</button>`;
    html+=`<button class="bp-btn" onclick="event.stopPropagation();openTV(${jsArg(r.sym)},${jsArg(r.ca)},${jsArg(r.cn)})" style="font-size:9px;padding:2px 6px;margin-left:2px">TV</button>`;
    html+=`</div>`;
  }
  el.innerHTML=html;el.classList.add('open');
}
function searchKeydown(e){if(e.key==='Escape'){document.getElementById('searchResults').classList.remove('open');e.target.blur();}}
document.addEventListener('click',e=>{if(!e.target.closest('.search-wrap'))document.getElementById('searchResults')?.classList.remove('open');});

// ═══ Bubble Popup ═══
function showBubPopup(b,x,y){
  const el=document.getElementById('bubPopup');if(!el)return;
  const fr=state.funding.find(f=>f.symbol===b.sym+'USDT');
  const frVal=fr?(+fr.lastFundingRate*100).toFixed(4)+'%':'--';
  el.innerHTML=`<div class="bp-head"><span class="bp-sym">${esc(b.sym)}</span><span class="bp-chg ${cls(b.chg)}">${fC(b.chg)}</span></div>`+
    `<div class="bp-price">$${fP(b.price)}</div>`+
    `<div class="bp-row"><span>成交额</span><span>$${fV(b.vol)}</span></div>`+
    `<div class="bp-row"><span>资金费率</span><span>${frVal}</span></div>`+
    `<div class="bp-actions"><a class="bp-btn" href="https://www.tradingview.com/chart/?symbol=BINANCE:${encodeURIComponent(b.sym)}USDT.P" target="_blank">TradingView</a>`+
    `<a class="bp-btn" href="https://www.binance.com/futures/${b.sym}USDT" target="_blank">Binance</a>`+
    `<button class="bp-btn" onclick="toggleWatch(decodeURIComponent('${_encArg(b.sym)}'));showNotif('已切换自选')">★ 自选</button></div>`;
  // Position
  const wrap=document.getElementById('bubbles');const wr=wrap.getBoundingClientRect();
  let left=x+10,top=y-10;
  if(left+210>_bubW)left=x-210;if(top+160>_bubH)top=y-160;
  if(left<0)left=4;if(top<0)top=4;
  el.style.left=left+'px';el.style.top=top+'px';
  el.classList.add('open');
}
function hideBubPopup(){document.getElementById('bubPopup')?.classList.remove('open');}

// ═══ Collapsible Cards ═══
function getCollapsed(){return JSON.parse(localStorage.getItem('ru7_collapsed')||'[]');}
function toggleCollapse(id,btn){
  const body=document.getElementById(id);if(!body)return;
  let cc=getCollapsed();
  if(body.classList.contains('shut')){body.classList.remove('shut');btn.classList.remove('shut');cc=cc.filter(x=>x!==id);}
  else{body.classList.add('shut');btn.classList.add('shut');cc.push(id);}
  localStorage.setItem('ru7_collapsed',JSON.stringify(cc));
}
function initCollapse(){
  const cc=getCollapsed();
  document.querySelectorAll('.cd-b[id]').forEach(body=>{
    const hd=body.previousElementSibling;if(!hd||!hd.classList.contains('cd-h'))return;
    // Skip if already has collapse button
    if(hd.querySelector('.coll-btn'))return;
    const btn=document.createElement('button');btn.className='coll-btn';btn.textContent='▼';btn.onclick=()=>toggleCollapse(body.id,btn);
    hd.appendChild(btn);
    if(cc.includes(body.id)){body.classList.add('shut');btn.classList.add('shut');}
  });
}

// ═══ Tab Badges ═══
function updateTabBadges(){
  const mktBtn=document.getElementById('tabBtn-market');
  const sigBtn=document.getElementById('tabBtn-signal');
  const macBtn=document.getElementById('tabBtn-macro');
  // Market: count extreme funding
  const extFR=state.funding.filter(f=>Math.abs(+f.lastFundingRate)>0.001).length;
  const mktDot=mktBtn.querySelector('.tab-dot');
  if(extFR>3){if(!mktDot){const d=document.createElement('span');d.className='tab-dot';d.style.background='var(--yellow)';mktBtn.appendChild(d);}}else if(mktDot)mktDot.remove();
  // Signal: check if picks exist
  if(sigData.picks?.latest?.picks?.length>0){const d=sigBtn.querySelector('.tab-dot');if(!d){const dot=document.createElement('span');dot.className='tab-dot';dot.style.background='var(--mint)';sigBtn.appendChild(dot);}}
  // Macro: regime color
  const regime=document.getElementById('macro-regime');
  const existing=macBtn.querySelector('.tab-dot');
  if(regime){const c=regime.classList.contains('extreme')?'var(--red)':regime.classList.contains('risk-off')?'var(--yellow)':regime.classList.contains('risk-on')?'var(--green)':'var(--text3)';
    if(!existing){const d=document.createElement('span');d.className='tab-dot';d.style.background=c;macBtn.appendChild(d);}else existing.style.background=c;}
}

// ═══ Notifications (Browser) ═══
let _notifPerm='default';
function toggleNotifPerm(){
  if(!('Notification' in window)){showNotif('浏览器不支持通知');return;}
  if(Notification.permission==='granted'){_notifPerm='denied';showNotif('通知已关闭（刷新重置）');document.getElementById('bellDot')?.classList.remove('on');return;}
  Notification.requestPermission().then(p=>{_notifPerm=p;showNotif(p==='granted'?'通知已开启':'通知被拒绝');if(p==='granted')document.getElementById('bellDot')?.classList.add('on');});
}
function pushNotif(title,body){
  if(_notifPerm!=='granted'&&Notification.permission!=='granted')return;
  try{new Notification(title,{body,icon:'/logo.jpg',badge:'/logo.jpg'});}catch{}
  // Sound
  try{const ctx=new(window.AudioContext||window.webkitAudioContext)();const osc=ctx.createOscillator();const g=ctx.createGain();osc.connect(g);g.connect(ctx.destination);osc.frequency.value=880;g.gain.value=0.1;osc.start();osc.stop(ctx.currentTime+0.15);}catch{}
  document.getElementById('bellDot')?.classList.add('on');
}

// ═══ Data Export ═══
function exportCSV(id,filename){
  const body=document.getElementById(id);if(!body)return;
  const table=body.querySelector('table');
  let data='';
  if(table){
    const rows=table.querySelectorAll('tr');
    for(const row of rows){const cells=[...row.querySelectorAll('th,td')].map(c=>'"'+c.textContent.replace(/"/g,'""').trim()+'"');data+=cells.join(',')+'\n';}
  }else{
    // For .vr / .fr rows
    const items=body.querySelectorAll('.vr,.fr,.trend-row');
    data='Rank,Symbol,Value,Change\n';
    items.forEach((item,i)=>{const texts=[...item.querySelectorAll('span')].map(s=>s.textContent.trim());data+=`${i+1},${texts.join(',')}\n`;});
  }
  const blob=new Blob(['\uFEFF'+data],{type:'text/csv;charset=utf-8'});
  const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=(filename||id)+'.csv';a.click();
  showNotif('已导出 '+filename);
}
function addExportBtn(headerId,bodyId,filename){
  const bodyEl=document.getElementById(bodyId);if(!bodyEl)return;
  // Find the parent .cd card, then its first .cd-h header
  const card=bodyEl.closest('.cd');if(!card)return;
  const hd=card.querySelector('.cd-h');
  if(!hd||hd.querySelector('.exp-btn'))return;
  const btn=document.createElement('button');btn.className='exp-btn';btn.textContent='⬇ CSV';btn.title='导出CSV';
  btn.onclick=()=>exportCSV(bodyId,filename);
  const cnt=hd.querySelector('.cnt');if(cnt)hd.insertBefore(btn,cnt);else hd.appendChild(btn);
}

// ═══ Mini Sparklines ═══
let _sparkCache={},_sparkFetching=false,_sparkEverRun=false;
async function fetchAllSparklines(){
  if(_sparkFetching)return;
  // Collect all unique symbols from both tables
  const allSyms=new Set();
  document.querySelectorAll('#mmVolBody .vr .s, #mmAmtBody .vr .s').forEach(el=>{
    const sym=el.textContent.trim();if(sym)allSyms.add(sym);
  });
  const toFetch=[...allSyms].filter(s=>!_sparkCache[s]||Date.now()-_sparkCache[s].ts>120000);
  if(!toFetch.length){injectSparklines();return;}
  _sparkFetching=true;
  try{
    // 走自家 /api/klines 批量代理（每批 40 个 → 1 个请求，服务端缓存 120s）。
    // 以前是浏览器直连 fapi.binance.com，一次刷新 37 个请求：国内直接打不开，
    // 而且用的是访客 IP 去撞 Binance 的限速。
    for(let i=0;i<toFetch.length;i+=40){
      const batch=toFetch.slice(i,i+40);
      const d=await fetchJ(`/api/klines?symbols=${encodeURIComponent(batch.join(','))}&interval=1h&limit=24`,8000);
      const map=d?.data||{};
      for(const sym of batch){
        const closes=map[sym];
        if(Array.isArray(closes)&&closes.length)_sparkCache[sym]={data:closes,ts:Date.now()};
      }
    }
    injectSparklines();
  }catch(e){console.warn('sparkline error:',e);}
  _sparkFetching=false;
}
function injectSparklines(){
  document.querySelectorAll('#mmVolBody .vr, #mmAmtBody .vr').forEach(row=>{
    if(row.querySelector('.spark'))return;
    const symEl=row.querySelector('.s');if(!symEl)return;
    const sym=symEl.textContent.trim();
    const svg=sparkSVG(sym);
    if(svg){symEl.insertAdjacentHTML('afterend',svg);}
  });
}
function sparkSVG(sym){
  const c=_sparkCache[sym];if(!c?.data?.length)return'';
  const d=c.data,w=48,h=14;
  const min=Math.min(...d),max=Math.max(...d),range=max-min||1;
  const pts=d.map((v,i)=>`${(i/(d.length-1)*w).toFixed(1)},${(h-(v-min)/range*h).toFixed(1)}`).join(' ');
  const color=d[d.length-1]>=d[0]?'var(--green)':'var(--red)';
  return `<svg class="spark" viewBox="0 0 ${w} ${h}"><polyline points="${pts}" style="stroke:${color}"/></svg>`;
}
// ═══ Keyboard Shortcuts ═══
document.addEventListener('keydown',e=>{
  // Ignore when typing in input/textarea
  if(e.target.tagName==='INPUT'||e.target.tagName==='TEXTAREA'||e.target.tagName==='SELECT')return;
  if(e.key==='1')switchTab('market');
  else if(e.key==='2')switchTab('signal');
  else if(e.key==='3')switchTab('macro');
  else if(e.key==='4')switchTab('hot');
  else if(e.key==='5')switchTab('chat');
  else if((e.key==='/'||e.key==='s')&&!e.ctrlKey&&!e.metaKey){e.preventDefault();document.getElementById('globalSearch')?.focus();}
  else if(e.key==='r'&&!e.ctrlKey&&!e.metaKey){e.preventDefault();if(!paused)refreshAll();}
  else if(e.key==='Escape'){hideBubPopup();closeAlertModal();document.getElementById('searchResults')?.classList.remove('open');}
  else if(e.key==='w'){const sym=document.querySelector('.sr-item:hover .sr-sym')?.textContent;if(sym)toggleWatch(sym);}
});

// ═══ Price Alerts ═══
function getPriceAlerts(){return JSON.parse(localStorage.getItem('ru7_alerts')||'[]');}
function savePriceAlerts(a){localStorage.setItem('ru7_alerts',JSON.stringify(a));}
function openAlertModal(){document.getElementById('alertModal').classList.add('open');renderAlertList();document.getElementById('alertSym').focus();}
function closeAlertModal(){document.getElementById('alertModal').classList.remove('open');}
function addPriceAlert(){
  const sym=(document.getElementById('alertSym').value||'').toUpperCase().trim();
  const dir=document.getElementById('alertDir').value;
  const price=parseFloat(document.getElementById('alertPrice').value);
  if(!sym||!price||isNaN(price)){showNotif('请填写完整');return;}
  const alerts=getPriceAlerts();
  alerts.push({sym,dir,price,ts:Date.now()});
  savePriceAlerts(alerts);
  document.getElementById('alertSym').value='';document.getElementById('alertPrice').value='';
  renderAlertList();showNotif(`已设置 ${sym} ${dir==='above'?'≥':'≤'} $${price}`);
}
function removePriceAlert(i){const a=getPriceAlerts();a.splice(i,1);savePriceAlerts(a);renderAlertList();}
function renderAlertList(){
  const alerts=getPriceAlerts(),el=document.getElementById('alertList');if(!el)return;
  if(!alerts.length){el.innerHTML='<div style="font-size:10px;color:var(--text3);text-align:center;padding:8px">无活跃提醒</div>';return;}
  let html='';alerts.forEach((a,i)=>{html+=`<div class="alert-item"><span class="al-sym">${esc(a.sym)}</span><span class="al-dir">${a.dir==='above'?'≥':'≤'}</span><span class="al-price">$${fP(a.price)}</span><span class="al-rm" onclick="removePriceAlert(${i})">✕</span></div>`;});
  el.innerHTML=html;
}
function checkPriceAlerts(){
  const alerts=getPriceAlerts();if(!alerts.length)return;
  const futMap=new Map();for(const t of state.futures)futMap.set(t.symbol.replace('USDT',''),+t.lastPrice);
  const triggered=[];
  const remaining=alerts.filter(a=>{
    const price=futMap.get(a.sym);if(!price)return true;
    if(a.dir==='above'&&price>=a.price){triggered.push(a);return false;}
    if(a.dir==='below'&&price<=a.price){triggered.push(a);return false;}
    return true;
  });
  if(triggered.length){
    savePriceAlerts(remaining);
    for(const a of triggered){
      const msg=`${a.sym} 已${a.dir==='above'?'涨到':'跌到'} $${fP(futMap.get(a.sym))} (目标 $${fP(a.price)})`;
      showNotif(msg);pushNotif('价格提醒',msg);
    }
  }
}
// Click outside modal to close
document.getElementById('alertModal')?.addEventListener('click',e=>{if(e.target===e.currentTarget)closeAlertModal();});

// ═══ WebSocket for BTC ═══
let _ws=null,_wsRetry=0;
function connectBtcWS(){
  if(_ws&&_ws.readyState<=1)return;
  try{
    _ws=new WebSocket('wss://fstream.binance.com/ws/btcusdt@ticker');
    _ws.onmessage=e=>{
      try{const d=JSON.parse(e.data);
        const price=+d.c,chg=+d.P;
        // Update macroStrip
        const el=document.getElementById('btcPrice');if(el)el.textContent='$'+price.toLocaleString('en',{maximumFractionDigits:0});
        const cel=document.getElementById('btcChange');if(cel){cel.textContent=fC(chg)+' 24h';cel.className='s '+cls(chg);}
        // Update watchlist if BTC is watched
        const wlBtc=document.querySelector('.wl-item .wl-sym');
        // Add WS live indicator
        const wsEl=document.getElementById('btcWsLive');
        if(!wsEl){const sp=el?.parentElement;if(sp){const dot=document.createElement('span');dot.className='ws-live';dot.id='btcWsLive';dot.title='WebSocket 实时';sp.appendChild(dot);}}
      }catch{}
    };
    _ws.onclose=()=>{_wsRetry++;if(_wsRetry<10)setTimeout(connectBtcWS,Math.min(5000*_wsRetry,30000));};
    _ws.onerror=()=>{_ws?.close();};
    _wsRetry=0;
  }catch(e){console.warn('WS error:',e);}
}

// ═══ PWA Install + Registration ═══
let _pwaPrompt=null;
const LS_PWA_HINT='ru7.pwaHint.v1';
function isStandalonePwa(){
  return window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone===true;
}
function isIosSafari(){
  const ua=(navigator.userAgent||'').toLowerCase();
  return /iphone|ipad|ipod/.test(ua);
}
function updatePwaBtn(){
  const btn=document.getElementById('pwaBtn');
  if(!btn)return;
  if(isStandalonePwa()){btn.style.display='none';return;}
  if(_pwaPrompt||isIosSafari()){btn.style.display='';return;}
  btn.style.display='none';
}
function maybeShowPwaHint(){
  if(isStandalonePwa())return;
  let seen='1';
  try{seen=localStorage.getItem(LS_PWA_HINT)||'';}catch{}
  if(seen==='1')return;
  const msg=uiLang==='en'
    ? 'Tip: tap App to install to home screen'
    : '提示：点 App 可安装到手机桌面';
  showNotif(msg);
  try{localStorage.setItem(LS_PWA_HINT,'1');}catch{}
}
async function installPwaApp(){
  if(_pwaPrompt){
    try{
      _pwaPrompt.prompt();
      const choice=await _pwaPrompt.userChoice;
      if(choice?.outcome==='accepted')showNotif(uiLang==='en'?'Installing app...':'正在安装 App...');
    }catch{}
    _pwaPrompt=null;
    updatePwaBtn();
    return;
  }
  if(isIosSafari()){
    showNotif(uiLang==='en'?'In Safari: Share -> Add to Home Screen':'iPhone 请在 Safari 点 分享 -> 添加到主屏幕');
    return;
  }
  showNotif(uiLang==='en'?'Use Chrome/Edge install button in address bar':'请用 Chrome/Edge 地址栏安装按钮');
}
if('serviceWorker' in navigator){
  navigator.serviceWorker.register('/sw.js').then(reg=>{
    if(reg.waiting)reg.waiting.postMessage({type:'SKIP_WAITING'});
    reg.addEventListener('updatefound',()=>{
      const nw=reg.installing;if(!nw)return;
      nw.addEventListener('statechange',()=>{
        if(nw.state==='installed'&&navigator.serviceWorker.controller){
          try{nw.postMessage({type:'SKIP_WAITING'});}catch{}
        }
      });
    });
  }).catch(()=>{});
  navigator.serviceWorker.addEventListener('message',ev=>{
    if(ev.data&&ev.data.type==='SW_UPDATED'){
      if(!window._swReloaded){window._swReloaded=true;location.reload();}
    }
  });
  let _swCtrlChanged=false;
  navigator.serviceWorker.addEventListener('controllerchange',()=>{
    if(_swCtrlChanged)return;_swCtrlChanged=true;location.reload();
  });
}
window.addEventListener('beforeinstallprompt',e=>{
  e.preventDefault();
  _pwaPrompt=e;
  updatePwaBtn();
  setTimeout(maybeShowPwaHint,600);
});
window.addEventListener('appinstalled',()=>{
  _pwaPrompt=null;
  updatePwaBtn();
  showNotif(uiLang==='en'?'App installed':'App 已安装到桌面');
});
setTimeout(()=>{
  try{
    if(isIosSafari()&&!isStandalonePwa())maybeShowPwaHint();
  }catch{}
},1500);

// ═══ Enhanced init ═══
(function init(){
  const VALID_TABS=['market','signal','macro','hot','chat','hl'];
  initLang();
  restoreUiPrefs();
  // URL hash 优先（分享链接要能直达），没有 hash 才回到上次停留的 tab
  const fromHash=location.hash.replace('#','');
  const hash=VALID_TABS.includes(fromHash)?fromHash:(VALID_TABS.includes(lsGet(LS_TAB,''))?lsGet(LS_TAB,''):'market');
  // 先只切界面。switchTab 的数据钩子会调 initHL 等，它们引用的 const 声明在本 script 更靠后的位置，
  // init 是同步执行到这里的，直接调用会撞 TDZ。等本轮 script 执行完再触发。
  switchTab(hash,true);
  // 浏览器前进/后退或手改 #hash 也要切页（此前只有点按钮才切，改 hash 页面不动）
  window.addEventListener('hashchange',()=>{const t=location.hash.replace('#','');if(VALID_TABS.includes(t)&&t!==currentTab)switchTab(t);});
  checkChatGate();
  ensureActiveSyms();
  setTimeout(()=>{
    try{
      if(hash==='signal')refreshSignals();
      else if(hash==='hot')refreshHot();
      else if(hash==='hl')initHL();
      else if(hash==='chat'&&isChatUnlocked())document.getElementById('chatInput')?.focus();
    }catch(e){console.error('init tab hook error:',e);}
  },0);
  // Performance: use IntersectionObserver for lazy-loading cards
  if('IntersectionObserver' in window){
    const lazyObs=new IntersectionObserver((entries)=>{
      entries.forEach(e=>{if(e.isIntersecting){e.target.dataset.visible='1';lazyObs.unobserve(e.target);}});
    },{rootMargin:'200px'});
    document.querySelectorAll('.cd-b').forEach(el=>lazyObs.observe(el));
  }
  refreshAll().then(()=>{
    initCollapse();
    renderWatchlist();
    addExportBtn('alphaBody','alphaBody','alpha-tokens');
    addExportBtn('fundingBody','fundingBody','funding-rates');
    addExportBtn('mmVolBody','mmVolBody','gainers-top20');
    addExportBtn('mmAmtBody','mmAmtBody','volume-top20');
    addExportBtn('mmAlphaVolBody','mmAlphaVolBody','alpha-volume-top20');
    addExportBtn('crossBody','crossBody','alpha-graduation');
    addExportBtn('krPendingBody','krPendingBody','kr-pending');
    addExportBtn('krMoversBody','krMoversBody','kr-movers');
    addExportBtn('oiUpBody','oiUpBody','oi-increase');
    addExportBtn('oiDownBody','oiDownBody','oi-decrease');
    addExportBtn('netInBody','netInBody','net-inflow');
    addExportBtn('netOutBody','netOutBody','net-outflow');
    updateTabBadges();
    // Init notification permission display
    if('Notification' in window && Notification.permission==='granted')document.getElementById('bellDot')?.classList.add('on');
  });
  startTimer();
  connectBtcWS();
  // ── 数据健康检查 ──
  loadHealthStatus();
})();

let _healthData=null;
function loadHealthStatus(){
  fetch('/api/health').then(r=>r.json()).then(d=>{
    _healthData=d;
    const dot=document.getElementById('statusDot');
    const txt=document.getElementById('statusText');
    const st=document.getElementById('status');
    if(d.status==='healthy'){
      dot.style.cssText='background:var(--mint);box-shadow:0 0 6px var(--mint)';
      txt.textContent='实时';
    }else if(d.status==='degraded'){
      dot.style.cssText='background:var(--yellow);box-shadow:none';
      txt.textContent='数据延迟';
    }else{
      dot.style.cssText='background:var(--red);box-shadow:none';
      txt.textContent='数据异常';
    }
    const failed=d.checks.filter(c=>c.status!=='ok');
    st.title=failed.length?failed.map(c=>c.label+': '+c.msg).join('\n'):'所有数据正常';
  }).catch(()=>{});
}
function showHealthDetail(){
  if(!_healthData)return;
  const d=_healthData;
  const lines=d.checks.map(c=>{
    const ic=c.status==='ok'?'✅':c.status==='warn'?'⚠️':'❌';
    return `${ic} ${c.label}: ${c.msg} (${c.ms}ms)`;
  });
  const bjTime=new Date(d.ts+8*3600000).toISOString().replace('T',' ').slice(0,16)+' BJT';
  alert(`数据状态: ${d.status==='healthy'?'✅ 正常':d.status==='degraded'?'⚠️ 延迟':'❌ 异常'}\n${bjTime}\n\n${lines.join('\n')}`);
}

// ═══ Hyperliquid Tab — direct API (no proxy needed) ═══
// ═══════════════════════════════════════════════════════════════════════════════
const HL_API='/api/hl';
async function hlPost(body,t=20000){try{const r=await fetch(HL_API,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(t)});return r.ok?await r.json():null}catch{return null}}

let hlCoins=[],hlXyzCoins=[],hlWhaleData=null,hlTradesCache=[],hlTradeMin=100000,hlLiqCoin='BTC';
let hlMktSortKey='oi',hlMktSortDir=-1,hlMktSearchQ='',hlCurSub='mkt';
let hlXyzSortKey='vol',hlXyzSortDir=-1,hlXyzSearchQ='',hlXyzCatFilter='all';

const HL_TRADE_COINS=['BTC','ETH','SOL','BNB','DOGE','XRP','HYPE','WIF','ARB','SUI','AVAX','LINK','TRX','TON','OP'];

function hlFmtUSD(n){if(n==null||isNaN(n))return'—';n=+n;const a=Math.abs(n),s=n<0?'-':'';if(a>=1e9)return s+'$'+(a/1e9).toFixed(2)+'B';if(a>=1e6)return s+'$'+(a/1e6).toFixed(2)+'M';if(a>=1e3)return s+'$'+(a/1e3).toFixed(1)+'K';return s+'$'+a.toFixed(2)}
function hlFmtPx(px){const p=+px;if(p>=10000)return p.toLocaleString('en',{maximumFractionDigits:0});if(p>=100)return p.toFixed(2);if(p>=1)return p.toFixed(4);return p.toFixed(6)}
function hlFmtN(n,d=2){return n==null||isNaN(n)?'—':(+n).toLocaleString('en',{minimumFractionDigits:d,maximumFractionDigits:d})}
function hlFmtFund(f){const v=(+f)*100;return(v>=0?'+':'')+v.toFixed(4)+'%'}
function hlFmtAge(ms){const d=Date.now()-ms;if(d<60000)return Math.floor(d/1000)+'s';if(d<3600000)return Math.floor(d/60000)+'m';return Math.floor(d/3600000)+'h'}
function hlFmtAddr(a){return(!a||a.length<10)?a||'—':a.slice(0,6)+'…'+a.slice(-4)}
function hlClr(v){return+v>=0?'pos':'neg'}

function hlSub(sub){
  hlCurSub=sub;
  document.querySelectorAll('.hl-tabs button').forEach(b=>b.classList.remove('on'));
  document.querySelectorAll('.hl-sub').forEach(p=>p.classList.remove('on'));
  event.target.classList.add('on');
  document.getElementById('hl-'+sub).classList.add('on');
  if(sub==='mkt'&&hlCoins.length===0)hlLoadMarket();
  else if(sub==='mkt')hlRenderMarket();
  else if(sub==='xyz')hlLoadXyz();
  else if(sub==='trades')hlLoadTrades();
  else if(sub==='whales')hlLoadWhales();
  else if(sub==='liq'){if(!hlWhaleData)hlLoadWhales().then(()=>hlRenderLiq(hlLiqCoin));else hlRenderLiq(hlLiqCoin);}
}

// ─── Stats Strip ───
async function hlLoadStats(){
  const data=await hlPost({type:'metaAndAssetCtxs'});
  if(!data)return;
  const[meta,ctxs]=data;
  hlCoins=meta.universe.map((m,i)=>({name:m.name,meta:m,ctx:ctxs[i]}));
  let totalOI=0,totalVol=0,fundSum=0,longOI=0,shortOI=0;
  hlCoins.forEach(c=>{const ctx=c.ctx,mark=+(ctx.markPx??0),oi=+(ctx.openInterest??0)*mark,vol=+(ctx.dayNtlVlm??0),fund=+(ctx.funding??0);totalOI+=oi;totalVol+=vol;fundSum+=fund;if(+(ctx.premium??0)>0)longOI+=oi;else shortOI+=oi});
  const avgFund=fundSum/hlCoins.length,lsR=shortOI>0?longOI/shortOI:1;
  document.getElementById('hl-oi').textContent=hlFmtUSD(totalOI);
  document.getElementById('hl-vol').textContent=hlFmtUSD(totalVol);
  const fEl=document.getElementById('hl-fund');fEl.textContent=hlFmtFund(avgFund);fEl.className='v '+hlClr(avgFund);
  document.getElementById('hl-fund-s').textContent=avgFund>0?'多头付费':'空头付费';
  const lsEl=document.getElementById('hl-ls');lsEl.textContent=hlFmtN(lsR,2);lsEl.className='v '+hlClr(lsR-1);
  document.getElementById('hl-ls-s').innerHTML='<span class="pos">L:'+hlFmtUSD(longOI)+'</span> / <span class="neg">S:'+hlFmtUSD(shortOI)+'</span>';
  document.getElementById('hl-cnt').textContent=hlCoins.length;
  // XYZ count (fire-and-forget)
  if(!hlXyzCoins.length)hlPost({type:'metaAndAssetCtxs',dex:'xyz'}).then(d=>{if(d){document.getElementById('hl-xyz-cnt').textContent=d[0].universe.length}});
}

// ─── Market Sub ───
const HL_MKT_SORT_LABEL={oi:'OI',vol:'成交量',chg:'涨跌幅',fund:'资金费'};
// 四个按钮原来完全没有方向提示，而 hlMktSortKey 初始就是 oi、OI 按钮初始就带 on，
// 所以第一次点 OI 会命中"同键反转"分支切成升序，界面上却看不出任何变化。
function hlPaintMktSort(){
  document.querySelectorAll('#hlMktCtrl .ct[data-k]').forEach(b=>{
    const on=b.dataset.k===hlMktSortKey;
    b.classList.toggle('on',on);
    b.textContent=HL_MKT_SORT_LABEL[b.dataset.k]+(on?(hlMktSortDir<0?' ↓':' ↑'):'');
  });
}
function hlMktSort(key){
  if(hlMktSortKey===key)hlMktSortDir=-hlMktSortDir;else{hlMktSortKey=key;hlMktSortDir=-1}
  hlPaintMktSort();
  hlRenderMarket();
}
function hlMktFilter(){hlMktSearchQ=document.getElementById('hlMktSearch').value.toUpperCase();hlRenderMarket()}

async function hlLoadMarket(){
  if(hlCoins.length===0)await hlLoadStats();
  hlRenderMarket();
}

function hlRenderMarket(){
  hlPaintMktSort();
  if(!hlCoins.length)return;
  let coins=hlCoins.map(c=>{const ctx=c.ctx,mark=+(ctx.markPx??0),prev=+(ctx.prevDayPx??0);return{name:c.name,mark,chg:prev>0?(mark-prev)/prev:0,oi:+(ctx.openInterest??0)*mark,vol:+(ctx.dayNtlVlm??0),fund:+(ctx.funding??0),premium:+(ctx.premium??0)}});
  if(hlMktSearchQ)coins=coins.filter(c=>c.name.includes(hlMktSearchQ));
  const k={oi:'oi',vol:'vol',chg:'chg',fund:'fund'}[hlMktSortKey]??'oi';
  coins.sort((a,b)=>(a[k]-b[k])*hlMktSortDir);
  const hdr=`<div class="mk-row" style="border-top:none;background:var(--bg2);font-size:9px;color:var(--text3);text-transform:uppercase;font-weight:600;letter-spacing:.3px"><div class="mk-rk">#</div><div class="mk-sym">合约</div><div class="mk-price n">价格</div><div class="mk-chg n">24H%</div><div class="mk-oi n">OI</div><div class="mk-vol n">24H成交</div><div class="mk-fund n">资金费/8H</div><div class="mk-fund-bar"></div></div>`;
  const rows=coins.map((c,i)=>{const fc=c.fund>0?'pos':c.fund<0?'neg':'',fw=Math.min(100,Math.abs(c.fund)/0.001*50),fclr=c.fund>0?'var(--red)':'var(--green)';return`<div class="mk-row"><div class="mk-rk">${i+1}</div><div class="mk-sym">${esc(c.name)}</div><div class="mk-price">$${hlFmtPx(c.mark)}</div><div class="mk-chg ${hlClr(c.chg)}">${c.chg>=0?'+':''}${hlFmtN(c.chg*100,2)}%</div><div class="mk-oi">${hlFmtUSD(c.oi)}</div><div class="mk-vol">${hlFmtUSD(c.vol)}</div><div class="mk-fund ${fc}" style="font-size:10px">${hlFmtFund(c.fund)}</div><div class="mk-fund-bar"><div class="mk-fund-fill" style="width:${fw}%;background:${fclr};margin-left:${c.fund>=0?'0':'auto'}"></div></div></div>`}).join('');
  document.getElementById('hlMktContent').innerHTML=hdr+rows;
}

// ─── XYZ Equity/Commodity/Forex Sub (HIP-3 via trade.xyz) ───
// 分类表在 /xyz-assets.js（与 hyperliquid.html 共用）。原来这里的表只认识 51 个符号，
// 而 trade.xyz 实际有 115 个市场，64 个落进 other（占其成交额 32%）。
const HL_XYZ_CAT_LABEL=XYZ_CAT_LABEL;

function hlXyzCat(cat,btn){hlXyzCatFilter=cat;btn.closest('.ctrl').querySelectorAll('.ct').forEach(b=>b.classList.remove('on'));btn.classList.add('on');hlRenderXyz()}
function hlXyzFilter(){hlXyzSearchQ=document.getElementById('hlXyzSearch').value.toUpperCase();hlRenderXyz()}

async function hlLoadXyz(){
  if(hlXyzCoins.length){hlRenderXyz();return}
  document.getElementById('hlXyzContent').innerHTML='<div class="ld" style="padding:24px;text-align:center;color:var(--text3)">拉取 trade.xyz 合约数据...</div>';
  const data=await hlPost({type:'metaAndAssetCtxs',dex:'xyz'});
  if(!data){document.getElementById('hlXyzContent').innerHTML='<div class="ld" style="padding:24px;text-align:center;color:var(--red)">XYZ 数据获取失败</div>';return}
  const[meta,ctxs]=data;
  hlXyzCoins=meta.universe.map((m,i)=>{
    const ctx=ctxs[i]||{};const name=m.name.replace('xyz:','');
    const mark=+(ctx.markPx||0),prev=+(ctx.prevDayPx||0),oi=+(ctx.openInterest||0)*mark,vol=+(ctx.dayNtlVlm||0),fund=+(ctx.funding||0);
    const k=xyzClassify(name,m.maxLeverage);
    return{name,mark,chg:prev>0?(mark-prev)/prev:0,oi,vol,fund,lev:m.maxLeverage,cat:k.cat,label:k.label,inferred:k.inferred};
  });
  document.getElementById('hl-xyz-cnt').textContent=hlXyzCoins.length;
  hlRenderXyz();
}

function hlRenderXyz(){
  if(!hlXyzCoins.length)return;
  let coins=[...hlXyzCoins];
  if(hlXyzCatFilter!=='all')coins=coins.filter(c=>c.cat===hlXyzCatFilter);
  if(hlXyzSearchQ)coins=coins.filter(c=>c.name.includes(hlXyzSearchQ)||c.label.toUpperCase().includes(hlXyzSearchQ));
  coins.sort((a,b)=>(b.vol-a.vol)||(b.oi-a.oi));
  // inferred 的加问号，别把按杠杆档位推断出的分类当成确定结论
  const catTag=c=>'<span style="font-size:8px;padding:1px 4px;border-radius:3px;background:var(--surface);border:1px solid var(--border);color:'+(XYZ_CAT_COLOR[c.cat]||'var(--text3)')+';margin-left:4px"'+(c.inferred?' title="按杠杆档位推断，分类表未收录"':'')+'>'+(HL_XYZ_CAT_LABEL[c.cat]||esc(c.cat))+(c.inferred?'?':'')+'</span>';
  const hdr='<div class="mk-row" style="border-top:none;background:var(--bg2);font-size:9px;color:var(--text3);text-transform:uppercase;font-weight:600;letter-spacing:.3px"><div class="mk-rk">#</div><div class="mk-sym">资产</div><div class="mk-price n">价格</div><div class="mk-chg n">24H%</div><div class="mk-oi n">OI</div><div class="mk-vol n">24H成交</div><div class="mk-fund n">资金费</div><div class="mk-fund-bar" style="text-align:center">杠杆</div></div>';
  const rows=coins.map((c,i)=>{const fc=c.fund>0?'pos':c.fund<0?'neg':'';return'<div class="mk-row"><div class="mk-rk">'+(i+1)+'</div><div class="mk-sym"><span style="font-weight:700">'+esc(c.name)+'</span>'+catTag(c)+'<div style="font-size:9px;color:var(--text3);margin-top:1px">'+esc(c.label)+'</div></div><div class="mk-price">$'+hlFmtPx(c.mark)+'</div><div class="mk-chg '+hlClr(c.chg)+'">'+(c.chg>=0?'+':'')+hlFmtN(c.chg*100,2)+'%</div><div class="mk-oi">'+hlFmtUSD(c.oi)+'</div><div class="mk-vol">'+hlFmtUSD(c.vol)+'</div><div class="mk-fund '+fc+'" style="font-size:10px">'+hlFmtFund(c.fund)+'</div><div class="mk-fund-bar" style="text-align:center;font-size:10px;color:var(--text2)">'+c.lev+'x</div></div>'}).join('');
  document.getElementById('hlXyzContent').innerHTML=hdr+rows;
}

// ─── Trades Sub ───
function hlSetMin(btn,val){hlTradeMin=val;btn.closest('.ctrl').querySelectorAll('.ct[data-min]').forEach(b=>b.classList.remove('on'));btn.classList.add('on');hlRenderTrades()}

async function hlLoadTrades(){
  const el=document.getElementById('hlTradesContent');
  el.innerHTML='<div class="ld" style="padding:24px;text-align:center;color:var(--text3)">并行拉取 '+HL_TRADE_COINS.length+' 个合约最新成交...</div>';
  document.getElementById('hlTradesSt').textContent='拉取中...';
  const results=await Promise.all(HL_TRADE_COINS.map(coin=>hlPost({type:'recentTrades',coin})));
  hlTradesCache=[];
  results.forEach((trades,idx)=>{if(!trades)return;trades.forEach(t=>{const px=+t.px,sz=+t.sz,usd=px*sz;hlTradesCache.push({coin:HL_TRADE_COINS[idx],side:t.side==='B'?'buy':'sell',px,sz,usd,time:t.time})})});
  hlTradesCache.sort((a,b)=>b.time-a.time);
  document.getElementById('hlTradesSt').textContent='共 '+hlTradesCache.length+' 笔 · '+new Date().toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit',second:'2-digit'});
  hlRenderTrades();
}

function hlRenderTrades(){
  const filtered=hlTradesCache.filter(t=>t.usd>=hlTradeMin);
  const el=document.getElementById('hlTradesContent');
  if(!filtered.length){el.innerHTML='<div class="ld" style="padding:20px;text-align:center;color:var(--text3)">没有 ≥ '+hlFmtUSD(hlTradeMin)+' 的大额成交</div>';return}
  const hdr=`<div class="tr-row" style="border-top:none;background:var(--bg2);font-size:9px;color:var(--text3);text-transform:uppercase;font-weight:600;letter-spacing:.3px"><div class="tr-time">时间</div><div class="tr-coin">合约</div><div class="tr-side" style="text-align:center">方向</div><div class="tr-sz n">数量</div><div class="tr-px">成交价</div><div class="tr-usd">成交额</div></div>`;
  const rows=filtered.map(t=>{const isBuy=t.side==='buy',usdCls=t.usd>=1e6?'style="color:var(--orange);font-weight:800"':isBuy?'class="pos"':'class="neg"';return`<div class="tr-row" style="${isBuy?'background:rgba(34,197,94,.02)':'background:rgba(239,68,68,.02)'}"><div class="tr-time">${hlFmtAge(t.time)}</div><div class="tr-coin">${esc(t.coin)}</div><div class="tr-side" style="text-align:center"><span class="${isBuy?'buy-b':'sel-b'}">${isBuy?'BUY':'SELL'}</span></div><div class="tr-sz n">${hlFmtN(t.sz,t.sz>=1?2:4)}</div><div class="tr-px">$${hlFmtPx(t.px)}</div><div class="tr-usd" ${usdCls}>${hlFmtUSD(t.usd)}</div></div>`}).join('');
  el.innerHTML=`<div class="cd-h" style="border-bottom:1px solid var(--border)"><h2>🔥 大额成交 ≥ ${hlFmtUSD(hlTradeMin)}</h2><span class="cnt">${filtered.length} 笔</span></div>`+hdr+rows;
}

// ─── Whales Sub ───
async function hlDiscoverWhales(el){
  el.innerHTML='<div class="ld" style="padding:24px;text-align:center;color:var(--text3)">从大额交易发现巨鲸地址...</div>';
  const addrScore={};
  const fb=['0x023a3d058020fb76cca98f01b3c48c8938a22355','0x31dea2516beee92135b96f464eeec3cf292a13f2','0xadc9cf23f55c6221a05a8150e5768d7c3289562f','0xf0480a7892bc260658e82359f3c9374bc0a75444','0xb3a38662575bdf1541013ce987934dba919851ea','0xcb921a7687f8ae0534da8202f583a37f32d9cac5','0xbf1935fe7ab6d0aa3ee8d3da47c2f80e215b2a1c','0xe0e8c1d735698060477e79a8e4c20276fc2ec7a7','0x9e6d5811a326d108201a300d4454c6629036f1c9','0xf7b2c20b4c0e1ff2a57b0a1900c2e4db1f9d1472'];
  fb.forEach(a=>{addrScore[a]=(addrScore[a]||0)+1e7});
  const results=await Promise.all(HL_TRADE_COINS.map(coin=>hlPost({type:'recentTrades',coin})));
  results.forEach((trades,idx)=>{if(!trades)return;trades.forEach(t=>{const usd=(+t.px)*(+t.sz);if(t.users)t.users.forEach(u=>{if(u&&u.length===42)addrScore[u]=Math.max(addrScore[u]||0,usd)})})});
  const sorted=Object.entries(addrScore).sort((a,b)=>b[1]-a[1]).slice(0,120);
  el.innerHTML='<div class="ld" style="padding:24px;text-align:center;color:var(--text3)">发现 '+sorted.length+' 个地址，批量查询持仓...</div>';
  return sorted.map(([addr,score])=>({addr,pnl:0,roi:0,acctVal:0,score}));
}
async function hlLoadWhales(){
  if(hlWhaleData){hlRenderWhales();return}
  const el=document.getElementById('hlWhalesContent');
  const addrs=await hlDiscoverWhales(el);
  const states=[];
  for(let i=0;i<addrs.length;i+=10){
    const batch=addrs.slice(i,i+10);
    el.innerHTML='<div class="ld" style="padding:24px;text-align:center;color:var(--text3)">查询持仓 '+(i+batch.length)+'/'+addrs.length+'...</div>';
    const res=await Promise.all(batch.map(a=>hlPost({type:'clearinghouseState',user:a.addr})));
    res.forEach((s,j)=>{if(s)states.push({...batch[j],state:s})})
  }
  hlWhaleData=states.filter(s=>s.state&&s.state.assetPositions&&s.state.assetPositions.length>0);
  hlWhaleData.sort((a,b)=>{const va=+(a.state.crossMarginSummary?.accountValue||a.state.marginSummary?.accountValue||0),vb=+(b.state.crossMarginSummary?.accountValue||b.state.marginSummary?.accountValue||0);return vb-va});
  hlWhaleData=hlWhaleData.slice(0,100);
  hlBuildLiqSelector();
  hlRenderWhales();
}

function hlRenderWhales(){
  if(!hlWhaleData||!hlWhaleData.length){document.getElementById('hlWhalesContent').innerHTML='<div class="ld" style="padding:20px;text-align:center;color:var(--text3)">未能获取巨鲸仓位</div>';return}
  const coinMap={};
  hlWhaleData.forEach(w=>{w.state.assetPositions.forEach(ap=>{const pos=ap.position;if(!pos)return;const coin=pos.coin,szi=+(pos.szi??0),markPx=+(pos.markPx??pos.entryPx??0),usd=Math.abs(szi)*markPx,isL=szi>0;if(!coinMap[coin])coinMap[coin]={longUSD:0,shortUSD:0,positions:[]};if(isL)coinMap[coin].longUSD+=usd;else coinMap[coin].shortUSD+=usd;coinMap[coin].positions.push({addr:w.addr,szi,markPx,entryPx:+(pos.entryPx??0),liqPx:+(pos.liquidationPx??0),usd,pnl:+(pos.unrealizedPnl??0),lev:pos.leverage?+(pos.leverage.value??0):0,isL})})});
  const sorted=Object.entries(coinMap).sort((a,b)=>(b[1].longUSD+b[1].shortUSD)-(a[1].longUSD+a[1].shortUSD));
  const totalL=sorted.reduce((s,[,v])=>s+v.longUSD,0),totalS=sorted.reduce((s,[,v])=>s+v.shortUSD,0),totalW=totalL+totalS;
  let h='';
  h+=`<div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px;margin-bottom:10px"><div class="cd" style="padding:12px"><div style="font-size:9px;color:var(--text3);text-transform:uppercase;font-weight:600;margin-bottom:4px">追踪巨鲸</div><div style="font-size:22px;font-weight:900;color:var(--white)">${hlWhaleData.length}</div><div style="font-size:10px;color:var(--text2)">${sorted.length} 个合约</div></div><div class="cd" style="padding:12px"><div style="font-size:9px;color:var(--text3);text-transform:uppercase;font-weight:600;margin-bottom:4px">持仓总额</div><div style="font-size:22px;font-weight:900;color:var(--white)">${hlFmtUSD(totalW)}</div><div style="font-size:10px"><span class="pos">${hlFmtUSD(totalL)} L</span> / <span class="neg">${hlFmtUSD(totalS)} S</span></div></div><div class="cd" style="padding:12px"><div style="font-size:9px;color:var(--text3);text-transform:uppercase;font-weight:600;margin-bottom:4px">多空偏向</div><div style="font-size:22px;font-weight:900;color:var(--white)">${hlFmtN(totalL/(totalS||1),2)}x</div><div style="font-size:10px;color:var(--text2)">${totalL>totalS?'多头占优':'空头占优'}</div></div></div>`;
  h+='<div class="g2"><div class="cd"><div class="cd-h"><h2>🐋 巨鲸多空分布</h2><span class="cnt">'+sorted.length+' 合约</span></div><div class="cd-b" style="padding:10px;max-height:400px">';
  sorted.slice(0,20).forEach(([coin,v])=>{const tot=v.longUSD+v.shortUSD,lp=tot>0?v.longUSD/tot*100:50;h+=`<div class="wa-row"><div class="wa-coin">${esc(coin)}</div><div class="wa-bar"><div class="wa-l" style="width:${lp}%">${lp>20?hlFmtN(lp,0)+'%':''}</div><div class="wa-s">${100-lp>20?hlFmtN(100-lp,0)+'%':''}</div></div><div style="width:50px;text-align:right;font-size:10px;color:var(--text2)">${hlFmtUSD(tot)}</div></div>`});
  h+='</div></div>';
  h+='<div class="cd"><div class="cd-h"><h2>👑 巨鲸详情</h2><span class="cnt">'+hlWhaleData.length+'</span></div><div class="cd-b" style="max-height:400px"><table><thead><tr><th>#</th><th>地址</th><th class="n">持仓</th><th class="n">净值</th><th class="n">未实现PnL</th></tr></thead><tbody>';
  hlWhaleData.forEach((w,i)=>{const poss=w.state.assetPositions.map(ap=>ap.position).filter(Boolean),totPnl=poss.reduce((s,p)=>s+(+(p.unrealizedPnl??0)),0),acctVal=+(w.state.crossMarginSummary?.accountValue??w.state.marginSummary?.accountValue??w.acctVal??0);h+=`<tr><td style="text-align:center;color:var(--text3)">${i+1}</td><td><span class="wh-addr">${hlFmtAddr(w.addr)}</span></td><td class="n">${poss.length}</td><td class="n">${hlFmtUSD(acctVal)}</td><td class="n ${hlClr(totPnl)}">${hlFmtUSD(totPnl)}</td></tr>`});
  h+='</tbody></table></div></div></div>';
  const allPos=[];hlWhaleData.forEach(w=>{w.state.assetPositions.forEach(ap=>{const p=ap.position;if(p&&Math.abs(+(p.szi??0))>0)allPos.push({...p,addr:w.addr})})});
  allPos.sort((a,b)=>{const uA=Math.abs(+a.szi)*+(a.markPx??a.entryPx??0),uB=Math.abs(+b.szi)*+(b.markPx??b.entryPx??0);return uB-uA});
  h+='<div style="font-size:11px;font-weight:700;color:var(--white);margin:12px 0 6px;display:flex;align-items:center;gap:6px"><span style="width:3px;height:12px;border-radius:1px;background:var(--mint)"></span>所有巨鲸仓位 <span style="font-weight:400;color:var(--text2);font-size:10px">'+allPos.length+' 个</span></div>';
  h+='<div class="cd"><div class="cd-b" style="max-height:500px"><table><thead><tr><th>合约</th><th style="text-align:center">方向</th><th>地址</th><th class="n">持仓额</th><th class="n">开仓</th><th class="n">标记</th><th class="n">PnL</th><th class="n">爆仓</th><th class="n">杠杆</th></tr></thead><tbody>';
  allPos.slice(0,100).forEach(p=>{const szi=+(p.szi??0),isL=szi>0,mark=+(p.markPx??0),entry=+(p.entryPx??0),liq=+(p.liquidationPx??0),pnl=+(p.unrealizedPnl??0),usd=Math.abs(szi)*mark,lev=p.leverage?+(p.leverage.value??0):0;h+=`<tr><td style="font-weight:700;color:var(--white)">${esc(p.coin)}</td><td style="text-align:center"><span class="${isL?'long-b':'shrt-b'}">${isL?'LONG':'SHORT'}</span></td><td><span class="wh-addr">${hlFmtAddr(p.addr)}</span></td><td class="n">${hlFmtUSD(usd)}</td><td class="n">$${hlFmtPx(entry)}</td><td class="n">$${hlFmtPx(mark)}</td><td class="n ${hlClr(pnl)}">${hlFmtUSD(pnl)}</td><td class="n">${liq>0?'$'+hlFmtPx(liq):'—'}</td><td class="n">${lev>0?'<span class="badge-lev">'+lev+'x</span>':'—'}</td></tr>`});
  h+='</tbody></table></div></div>';
  document.getElementById('hlWhalesContent').innerHTML=h;
}

// ─── Liq Heatmap Sub ───
function hlGetMark(coin){const c=hlCoins.find(x=>x.name===coin);return c?+(c.ctx.markPx??0):0}
function hlBuildLiqSelector(){
  if(!hlWhaleData)return;
  const coins=new Set();hlWhaleData.forEach(w=>{w.state.assetPositions.forEach(ap=>{const p=ap.position;if(p&&+(p.liquidationPx??0)>0)coins.add(p.coin)})});
  const sorted=[...coins].sort();
  document.getElementById('hlLiqFbar').innerHTML=sorted.map(c=>`<button class="ct${c===hlLiqCoin?' on':''}" onclick="hlSetLiqCoin(this,decodeURIComponent('${_encArg(c)}'))">${esc(c)}</button>`).join('');
  if(!coins.has(hlLiqCoin)&&sorted.length>0)hlLiqCoin=sorted[0];
}
function hlSetLiqCoin(btn,coin){hlLiqCoin=coin;document.querySelectorAll('#hlLiqFbar .ct').forEach(b=>b.classList.remove('on'));btn.classList.add('on');hlRenderLiq(coin)}

function hlRenderLiq(coin){
  const el=document.getElementById('hlLiqContent');
  if(!hlWhaleData){el.innerHTML='<div class="ld" style="padding:20px;text-align:center;color:var(--text3)">需要先加载巨鲸数据...</div>';hlLoadWhales().then(()=>hlRenderLiq(coin));return}
  const markPx=hlGetMark(coin);
  const positions=[];
  hlWhaleData.forEach(w=>{w.state.assetPositions.forEach(ap=>{const p=ap.position;if(!p||p.coin!==coin)return;const szi=+(p.szi??0),liqPx=+(p.liquidationPx??0),mark=+(p.markPx??markPx??0),usd=Math.abs(szi)*mark;if(liqPx>0)positions.push({addr:w.addr,szi,liqPx,mark,usd,entry:+(p.entryPx??0),pnl:+(p.unrealizedPnl??0),lev:p.leverage?+(p.leverage.value??0):0,isL:szi>0})})});
  if(!positions.length){el.innerHTML='<div class="ld" style="padding:20px;text-align:center;color:var(--text3)">没有 '+esc(coin)+' 的爆仓数据</div>';return}
  const mark=positions[0].mark||markPx;
  const allPrices=positions.map(p=>p.liqPx),minPx=Math.min(...allPrices)*0.95,maxPx=Math.max(...allPrices)*1.05;
  const BUCKETS=30,step=(maxPx-minPx)/BUCKETS;
  const buckets=Array.from({length:BUCKETS},(_,i)=>({price:minPx+(i+0.5)*step,priceMin:minPx+i*step,priceMax:minPx+(i+1)*step,longUSD:0,shortUSD:0}));
  positions.forEach(p=>{const idx=Math.min(BUCKETS-1,Math.floor((p.liqPx-minPx)/step));if(idx>=0&&idx<BUCKETS){if(p.isL)buckets[idx].longUSD+=p.usd;else buckets[idx].shortUSD+=p.usd}});
  const maxV=Math.max(...buckets.map(b=>Math.max(b.longUSD,b.shortUSD)),1);
  const totalLong=positions.filter(p=>p.isL).reduce((s,p)=>s+p.usd,0),totalShort=positions.filter(p=>!p.isL).reduce((s,p)=>s+p.usd,0);
  let h=`<div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px;margin-bottom:10px"><div class="cd" style="padding:12px"><div style="font-size:9px;text-transform:uppercase;color:var(--text3);font-weight:600;margin-bottom:4px">${coin} 当前价</div><div style="font-size:22px;font-weight:900;color:var(--mint)">$${hlFmtPx(mark)}</div></div><div class="cd" style="padding:12px"><div style="font-size:9px;text-transform:uppercase;color:var(--text3);font-weight:600;margin-bottom:4px">多单爆仓风险</div><div style="font-size:22px;font-weight:900;color:var(--green)">${hlFmtUSD(totalLong)}</div><div style="font-size:10px;color:var(--text2)">${positions.filter(p=>p.isL).length} 个</div></div><div class="cd" style="padding:12px"><div style="font-size:9px;text-transform:uppercase;color:var(--text3);font-weight:600;margin-bottom:4px">空单爆仓风险</div><div style="font-size:22px;font-weight:900;color:var(--red)">${hlFmtUSD(totalShort)}</div><div style="font-size:10px;color:var(--text2)">${positions.filter(p=>!p.isL).length} 个</div></div></div>`;
  h+=`<div class="cd" style="margin-bottom:10px"><div class="cd-h"><h2>🔥 ${coin} 爆仓热力图</h2><span style="font-size:10px;color:var(--text2)">${positions.length} 个持仓</span></div><div class="cd-b lh-wrap"><div class="lh-legend"><span><span class="lh-dot" style="background:rgba(34,197,94,.5)"></span>多单爆仓区</span><span><span class="lh-dot" style="background:rgba(239,68,68,.5)"></span>空单爆仓区</span><span><span class="lh-dot" style="background:var(--mint)"></span>当前价</span></div>`;
  buckets.forEach(b=>{const lw=b.longUSD/maxV*100,sw=b.shortUSD/maxV*100,tot=b.longUSD+b.shortUSD,isHot=tot>maxV*0.4,isMark=mark>b.priceMin&&mark<=b.priceMax,markPct=isMark&&step>0?(mark-b.priceMin)/step*100:-1;h+=`<div class="lh-row" ${isMark?'style="background:rgba(126,238,230,.06)"':''}><div class="lh-price" ${isMark?'style="color:var(--mint)"':''}>$${hlFmtPx(b.price)}</div><div class="lh-bar"><div class="lh-long" style="width:${lw}%"></div><div class="lh-short" style="width:${sw}%"></div>${isMark&&markPct>=0?`<div class="lh-mark" style="left:${markPct}%"></div>`:''}</div><div class="lh-amt ${isHot?'lh-hot':''}">${tot>0?hlFmtUSD(tot):''}</div></div>`});
  h+='</div></div>';
  const withDist=positions.map(p=>({...p,dist:p.mark>0?Math.abs(p.liqPx-p.mark)/p.mark*100:999})).sort((a,b)=>a.dist-b.dist);
  h+=`<div class="cd"><div class="cd-h"><h2>⚠️ 距爆仓最近</h2><span class="cnt">${positions.length}</span></div><div class="cd-b" style="max-height:400px"><table><thead><tr><th>地址</th><th style="text-align:center">方向</th><th class="n">持仓额</th><th class="n">开仓</th><th class="n">标记</th><th class="n">爆仓</th><th class="n">距爆仓</th><th class="n">杠杆</th><th class="n">PnL</th></tr></thead><tbody>`;
  withDist.forEach(p=>{const dc=p.dist<5?'neg':p.dist<15?'style="color:var(--orange)"':'style="color:var(--text2)"';h+=`<tr><td><span class="wh-addr">${hlFmtAddr(p.addr)}</span></td><td style="text-align:center"><span class="${p.isL?'long-b':'shrt-b'}">${p.isL?'L':'S'}</span></td><td class="n">${hlFmtUSD(p.usd)}</td><td class="n">$${hlFmtPx(p.entry)}</td><td class="n">$${hlFmtPx(p.mark)}</td><td class="n ${p.dist<5?'neg':''}">$${hlFmtPx(p.liqPx)}</td><td class="n" ${dc}>${hlFmtN(p.dist,1)}%</td><td class="n">${p.lev>0?'<span class="badge-lev">'+p.lev+'x</span>':'—'}</td><td class="n ${hlClr(p.pnl)}">${hlFmtUSD(p.pnl)}</td></tr>`});
  h+='</tbody></table></div></div>';
  el.innerHTML=h;
}

let hlInited=false;
function initHL(){
  if(hlInited){if(hlCurSub==='mkt'&&hlCoins.length)hlRenderMarket();return}
  hlInited=true;
  document.getElementById('hlMktContent').innerHTML='<div style="padding:40px;text-align:center;color:var(--text2)">正在连接 Hyperliquid...</div>';
  hlLoadStats().then(()=>{hlRenderMarket()}).catch(e=>{document.getElementById('hlMktContent').innerHTML='<div style="padding:40px;text-align:center;color:var(--red)">连接失败: '+esc(e.message)+'</div>'});
  setInterval(()=>{if(currentTab==='hl'){hlLoadStats().then(()=>{if(hlCurSub==='mkt')hlRenderMarket();if(hlCurSub==='xyz'&&hlXyzCoins.length){hlXyzCoins=[];hlLoadXyz()}})}},90000);
}

// ═══ Alpha Treemap (Canvas) ═══
// canvas 图表在面板隐藏时画不出正确尺寸,这两个标记记录"欠一次重画"
let _treemapDirty=false,_treemapW=0,_bubDirty=false;
function repaintCanvases(force){
  const mk=document.getElementById('tab-market');
  if(mk&&mk.classList.contains('on')){
    const el=document.getElementById('alphaTreemap');
    if(el&&(force||_treemapDirty||(el.clientWidth|0)!==_treemapW)){try{renderAlphaTreemap();}catch(e){console.warn('[treemap]',e);}}
  }
  const mc=document.getElementById('tab-macro');
  if(mc&&mc.classList.contains('on')&&(force||_bubDirty)){try{initBubbles();}catch(e){console.warn('[bubbles]',e);}}
}
let _resizeT=null;
window.addEventListener('resize',()=>{clearTimeout(_resizeT);_resizeT=setTimeout(()=>repaintCanvases(true),200);});

function renderAlphaTreemap(){
  const el=document.getElementById('alphaTreemap');if(!el||!state.alpha.length)return;
  const dpr=window.devicePixelRatio||1;
  // 面板 display:none 时 clientWidth=0。以前回退成 800px,于是切回市场页看到的是
  // 一张 800 宽的图钉在 1366 的容器里(右边一片空),窄屏则被 overflow:hidden 裁掉。
  // 现在:量不到就不画,记脏,等它可见/尺寸变了再补。
  const W=el.clientWidth|0,H=parseInt(getComputedStyle(el).height)|0;
  if(!W||!H){_treemapDirty=true;return;}
  _treemapDirty=false;_treemapW=W;
  let cvs=el.querySelector('canvas');
  if(!cvs){el.innerHTML='';cvs=document.createElement('canvas');el.appendChild(cvs);}
  cvs.width=W*dpr;cvs.height=H*dpr;cvs.style.width=W+'px';cvs.style.height=H+'px';
  const ctx=cvs.getContext('2d');ctx.scale(dpr,dpr);
  const items=state.alpha.map(t=>({sym:(t.symbol||'').toUpperCase(),vol:+(t.volume24h||0),chg:+(t.percentChange24h||0)})).filter(t=>t.vol>0).sort((a,b)=>b.vol-a.vol).slice(0,40);
  if(!items.length)return;
  const totalVol=items.reduce((s,t)=>s+t.vol,0);
  function treemapLayout(items,x,y,w,h){
    if(items.length===0)return[];
    if(items.length===1){items[0].rx=x;items[0].ry=y;items[0].rw=w;items[0].rh=h;return items;}
    const total=items.reduce((s,i)=>s+i.vol,0);
    let sum=0,pivot=0;
    for(let i=0;i<items.length;i++){sum+=items[i].vol;if(sum>=total/2){pivot=i+1;break;}}
    if(pivot===0)pivot=1;if(pivot>=items.length)pivot=items.length-1;
    const left=items.slice(0,pivot),right=items.slice(pivot);
    const leftVol=left.reduce((s,i)=>s+i.vol,0),ratio=leftVol/total;
    if(w>=h){
      treemapLayout(left,x,y,w*ratio,h);
      treemapLayout(right,x+w*ratio,y,w*(1-ratio),h);
    }else{
      treemapLayout(left,x,y,w,h*ratio);
      treemapLayout(right,x,y+h*ratio,w,h*(1-ratio));
    }
    return items;
  }
  treemapLayout(items,0,0,W,H);
  for(const t of items){
    const x=t.rx||0,y=t.ry||0,w=t.rw||0,h=t.rh||0;
    ctx.fillStyle=bubbleColor(t.chg);
    ctx.fillRect(x+0.5,y+0.5,w-1,h-1);
    ctx.strokeStyle='rgba(10,10,10,.8)';ctx.lineWidth=1;ctx.strokeRect(x+0.5,y+0.5,w-1,h-1);
    if(w>30&&h>20){
      const sz=Math.min(Math.max(w/6,8),14);
      ctx.fillStyle='#fff';ctx.font=`800 ${sz}px -apple-system,sans-serif`;ctx.textAlign='center';ctx.textBaseline='middle';
      ctx.shadowColor='rgba(0,0,0,.6)';ctx.shadowBlur=2;
      ctx.fillText(t.sym,x+w/2,y+h/2-sz*0.3);
      const cSz=Math.max(sz-3,7);
      ctx.fillStyle=t.chg>=0?'#4ade80':'#f87171';ctx.font=`700 ${cSz}px -apple-system,sans-serif`;
      ctx.fillText(fC(t.chg),x+w/2,y+h/2+sz*0.5);
      ctx.shadowBlur=0;
    }
  }
}

// ═══ Coinglass Frontend ═══
let _cgData=null,_cgTs=0;
async function fetchCoinglass(){
  if(Date.now()-_cgTs<60000&&_cgData)return;
  try{
    // 保持「每个 type 一个独立请求 + 独立 edge 缓存」的结构：CG 是 HOBBYIST 30/min，
    // type=macro 把 8 次调用挤进一次 invocation，实测线上全部 429，反而不能用。
    // 这里只去掉 type=coins-markets —— 该接口返回 plan_required，每 60 秒白打一次。
    const [liqR,oiFallbackR,oiBtcR,frBtcR,frEthR,frSolR,frXrpR,frBnbR]=await Promise.allSettled([
      fetchJ('/api/coinglass?type=liquidation'),
      fetchJ('/api/oi'),
      fetchJ('/api/coinglass?type=oi-exchanges&symbol=BTC'),
      fetchJ('/api/coinglass?type=funding-exchanges&symbol=BTC'),
      fetchJ('/api/coinglass?type=funding-exchanges&symbol=ETH'),
      fetchJ('/api/coinglass?type=funding-exchanges&symbol=SOL'),
      fetchJ('/api/coinglass?type=funding-exchanges&symbol=XRP'),
      fetchJ('/api/coinglass?type=funding-exchanges&symbol=BNB'),
    ]);
    const liqList=((liqR.status==='fulfilled'&&!liqR.value?.error)?(liqR.value?.list||[]):[]).filter(d=>!isRWA(d.symbol)&&!isBlocked(d.symbol));// 剔代币化股票/商品，与其余榜单同口径
    const total24h=liqList.reduce((s,d)=>s+(+d.liq24h||0),0);
    const long=liqList.reduce((s,d)=>s+(+d.long24h||0),0);
    const short=liqList.reduce((s,d)=>s+(+d.short24h||0),0);
    // 聚合 OI 用 Binance 单所口径（CG 的全网聚合 coins-markets 要付费套餐），卡片标题已按实际口径标注
    const fb=(oiFallbackR.status==='fulfilled'?(oiFallbackR.value?.symbols||[]):[]).filter(s=>!isRWA(s.symbol)&&!isBlocked(s.symbol)&&+s.oiValue>0).sort((a,b)=>+b.oiValue-+a.oiValue).slice(0,20);
    const aggOI=fb.map(s=>({symbol:s.symbol,vol:+s.oiValue||0,chg:+s.chg||0}));
    const btcOIDist=(oiBtcR.status==='fulfilled'&&!oiBtcR.value?.error)?(oiBtcR.value?.exchanges||[]).slice(0,10):[];
    const btcOITotal=(oiBtcR.status==='fulfilled'&&!oiBtcR.value?.error)?(+oiBtcR.value?.total?.oiUsd||0):0;
    const buildRow=(coin,r)=>{
      if(r.status!=='fulfilled'||r.value?.error||!r.value?.list)return null;
      // 各所结算周期不同（Hyperliquid/dYdX 1h、Binance 部分币 4h、多数 8h），保留 interval 以便折算到 8h 口径再比
      const by=ex=>{const it=r.value.list.find(d=>(d.exchange||'').toLowerCase()===ex);if(!it||it.rate==null)return null;const iv=+it.interval||8;return{raw:+it.rate,iv,r8:+it.rate*8/iv};};
      return {coin,binance:by('binance'),bybit:by('bybit'),okx:by('okx'),hyperliquid:by('hyperliquid'),bingx:by('bingx')};
    };
    const crossFunding=[buildRow('BTC',frBtcR),buildRow('ETH',frEthR),buildRow('SOL',frSolR),buildRow('XRP',frXrpR),buildRow('BNB',frBnbR)].filter(Boolean);
    _cgData={
      liquidations:{total24h,long,short,items:liqList.slice(0,15)},
      aggOI,aggOISource:'binance',crossFunding,btcOIDist,btcOITotal,
    };
    _cgTs=Date.now();renderCoinglass();
  }catch(e){console.warn('coinglass error:',e);}
}
function renderCoinglass(){
  if(!_cgData)return;
  renderCgLiq();renderCgOI();renderCgFunding();renderCgDist();
}
function renderCgLiq(){
  const d=_cgData.liquidations;const el=document.getElementById('cgLiqBody');if(!el||!d)return;
  const total=d.total24h||0,long=d.long||0,short=d.short||0;
  const totalPct=total>0?100:0;
  const longPct=total>0?Math.round(long/total*100):50;
  document.getElementById('cgLiqCount').textContent=fV(total);
  let h=`<div style="display:flex;gap:10px;margin-bottom:8px;font-size:11px"><span style="font-weight:800;color:var(--white)">24h 总爆仓 $${fV(total)}</span><span class="pos">多头 $${fV(long)}</span><span class="neg">空头 $${fV(short)}</span></div>`;
  h+=`<div class="cg-liq-bar"><div class="cg-liq-long" style="width:${longPct}%"></div><div class="cg-liq-short" style="width:${100-longPct}%"></div><div class="cg-liq-labels"><span class="pos">多 ${longPct}%</span><span class="neg">空 ${100-longPct}%</span></div></div>`;
  if(d.items?.length){
    h+=`<div style="font-size:9px;color:var(--text3);margin:6px 0 3px">24h 爆仓 TOP 币种</div>`;
    for(const item of d.items.slice(0,15)){
      const l=+item.long24h||0,s=+item.short24h||0,tot=l+s||+item.liq24h||1;
      const lp=Math.round(l/tot*100);
      h+=`<div style="display:flex;align-items:center;gap:6px;padding:3px 0;font-size:10px;border-top:1px solid var(--border)"><span style="font-weight:700;color:var(--white);width:54px">${esc(item.symbol)}</span><span style="color:var(--text2);width:64px">$${fV(+item.liq24h||0)}</span><div style="flex:1;height:4px;border-radius:2px;background:var(--bg2);overflow:hidden;position:relative"><div style="position:absolute;inset:0 auto 0 0;width:${lp}%;background:var(--green)"></div><div style="position:absolute;inset:0 0 0 ${lp}%;background:var(--red)"></div></div><span class="pos" style="font-size:9px;width:50px;text-align:right">$${fV(l)}</span><span class="neg" style="font-size:9px;width:50px;text-align:right">$${fV(s)}</span></div>`;
    }
  }
  el.innerHTML=h;
}
function renderCgOI(){
  const items=_cgData.aggOI;const el=document.getElementById('cgOIBody');if(!el)return;
  if(!items?.length){el.innerHTML='<div class="ld">暂无数据</div>';return;}
  const maxVol=items[0]?.vol||1;
  let h='';
  items.forEach((t,i)=>{
    const pct=(t.vol/maxVol*100).toFixed(0);
    h+=`<div class="cg-oi-row"><div class="cg-oi-rk">${i+1}</div><div class="cg-oi-sym">${esc(t.symbol)}</div><div class="cg-oi-bar"><div class="cg-oi-fill" style="width:${pct}%"></div></div><div class="cg-oi-val">$${fV(t.vol)}</div><div class="cg-oi-chg ${cls(t.chg)}">${fC(t.chg)}</div></div>`;
  });
  el.innerHTML=h;
}
function renderCgFunding(){
  const items=_cgData.crossFunding;const el=document.getElementById('cgFundBody');if(!el)return;
  if(!items?.length){el.innerHTML='<div class="ld">暂无数据</div>';return;}
  // Coinglass 返回的已经是百分数（0.0053 = 0.0053%）；按结算周期折算到 8h 口径后再并排比较，非 8h 的角标原始周期
  const fmtFR=o=>{if(!o)return'--';const v=o.r8;const s=(v>=0?'+':'')+v.toFixed(4)+'%';return o.iv===8?s:s+'<span class="fr-iv">'+o.iv+'h</span>';};
  const frCls=o=>!o?'':o.r8>0?'pos':'neg';
  const EX=[['binance','Binance'],['bybit','Bybit'],['okx','OKX'],['hyperliquid','Hyperliquid'],['bingx','BingX']];
  let h='<div class="cg-fund-hd"><div>币种</div>'+EX.map(e=>'<div style="text-align:center">'+e[1]+'</div>').join('')+'</div>';
  for(const c of items){
    const vals=EX.map(e=>c[e[0]]).filter(Boolean).map(o=>o.r8);
    const spread=vals.length>1?Math.max(...vals)-Math.min(...vals):null;// 跨所价差大 = 某所拥挤 / 套利空间
    h+='<div class="cg-fund-row"><div style="font-weight:700;color:var(--white)">'+esc(c.coin)+(spread!=null&&spread>=0.005?'<span class="fr-iv" style="color:var(--yellow,#e3b341)" title="跨所最大价差（8h 口径）">Δ'+spread.toFixed(3)+'</span>':'')+'</div>'+EX.map(e=>'<div style="text-align:center" class="'+frCls(c[e[0]])+'">'+fmtFR(c[e[0]])+'</div>').join('')+'</div>';
  }
  el.innerHTML=h;
}
function renderCgDist(){
  const items=_cgData.btcOIDist;const el=document.getElementById('cgDistBody');if(!el)return;
  if(!items?.length){el.innerHTML='<div class="ld">暂无数据</div>';return;}
  // 「总持仓」用 Coinglass 全网 total（≈50 所），不是前 10 所之和；占比也按全网算，余量归「其他」
  const shown=items.reduce((s,d)=>s+d.oiUsd,0);
  const total=(_cgData.btcOITotal>shown)?_cgData.btcOITotal:shown;
  let h=`<div style="font-size:11px;font-weight:700;color:var(--white);margin-bottom:8px">BTC 合约总持仓 $${fV(total)} <span style="font-weight:400;color:var(--text3);font-size:9px">全网 · 前 10 所 $${fV(shown)}</span></div>`;
  const rows=[...items];if(total>shown*1.001)rows.push({exchange:'其他',oiUsd:total-shown});
  for(const d of rows){
    const pct=total>0?(d.oiUsd/total*100).toFixed(1):0;
    h+=`<div class="cg-dist-row"><div class="cg-dist-name">${esc(d.exchange)}</div><div class="cg-dist-bar"><div class="cg-dist-fill" style="width:${pct}%"></div><div class="cg-dist-pct">${pct}%</div></div><div class="cg-dist-val">$${fV(d.oiUsd)}</div></div>`;
  }
  el.innerHTML=h;
}

// ═══ BTC ETF Flow ═══
let _etfData=null,_etfTs=0;
async function fetchEtfFlow(){
  if(Date.now()-_etfTs<300000&&_etfData)return;
  try{
    const d=await fetchJ('/api/coinglass?type=etf');
    if(d){_etfData=d;_etfTs=Date.now();renderEtfCards();}
  }catch(e){console.warn('etf error:',e);}
}
function renderEtfCards(){
  if(!_etfData)return;
  // /api/coinglass?type=etf 给的是按日数组 recent:[{date(ms),flow,price,etfs}]，不是 daily/sum7d 字段（之前一直读成 0）
  const rec=(Array.isArray(_etfData.recent)?_etfData.recent:[]).filter(x=>x&&x.flow!=null).sort((a,b)=>(a.date||0)-(b.date||0));
  const daily=rec.length?+rec[rec.length-1].flow:(+_etfData.daily||0);
  const sum7d=rec.length?rec.slice(-7).reduce((a,x)=>a+(+x.flow||0),0):(+_etfData.sum7d||0);
  const lastDate=rec.length&&rec[rec.length-1].date?new Date(rec[rec.length-1].date).toISOString().slice(5,10).replace('-','/'):'';
  const lastRow=rec[rec.length-1];const etfPartial=!!(lastRow&&Array.isArray(lastRow.etfs)&&lastRow.etfs.length&&!lastRow.etfs.some(e=>e.ticker==='IBIT'));// IBIT 最晚报数，缺它基本就是半天数据
  const note=document.querySelector('#mc-etf .mn');if(note&&lastDate)note.textContent=`${lastDate} 交易日 BTC 现货 ETF 净流入/流出（T+1 结算）`+(etfPartial?' · ⚠ IBIT 尚未报数，当日未完整':'');
  const el1=document.getElementById('mc-etf-val');
  if(el1){
    const sign=daily>=0?'+':'-';
    el1.textContent=sign+'$'+fV(Math.abs(daily));
    el1.style.color=daily>=0?'var(--green)':'var(--red)';
    const badge=document.getElementById('mc-etf-badge');
    if(badge){badge.textContent=(daily>0?'流入':'流出')+(etfPartial?'·未完整':'');badge.style.color=daily>=0?'var(--green)':'var(--red)';}
    const bar=document.getElementById('mc-etf-bar');
    if(bar){bar.style.width='60%';bar.style.background=daily>=0?'var(--green)':'var(--red)';}
  }
  const el2=document.getElementById('mc-etf7d-val');
  if(el2){
    const sign=sum7d>=0?'+':'-';
    el2.textContent=sign+'$'+fV(Math.abs(sum7d));
    el2.style.color=sum7d>=0?'var(--green)':'var(--red)';
    const badge=document.getElementById('mc-etf7d-badge');
    if(badge){badge.textContent=sum7d>0?'净流入':'净流出';badge.style.color=sum7d>=0?'var(--green)':'var(--red)';}
    const bar=document.getElementById('mc-etf7d-bar');
    if(bar){bar.style.width='60%';bar.style.background=sum7d>=0?'var(--green)':'var(--red)';}
  }
}

// ═══ Korean Premium ═══
let _krPremium=null,_usdKrwCache=null,_usdKrwTs=0;
async function getUsdKrw(){
  if(_usdKrwCache&&Date.now()-_usdKrwTs<6*3600*1000)return _usdKrwCache;
  try{
    const d=await fetchJ('https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/usd.json',8000);
    const v=+(d?.usd?.krw||0);
    if(isFinite(v)&&v>500&&v<3000){_usdKrwCache=v;_usdKrwTs=Date.now();return v;}
  }catch{}
  return _usdKrwCache;
}
async function calcKoreanPremium(){
  try{
    const usdKrw=await getUsdKrw();
    if(!usdKrw)return;
    const btcBn=state.futures.find(t=>t.symbol==='BTCUSDT');
    const bnPrice = btcBn ? +btcBn.lastPrice : 0;
    if(!bnPrice)return;
    const ubData = await fetchJ('/api/kr-exchange?s=upbit-price');
    if(ubData?.btcKrw){
      const ubBtcUsd = ubData.btcKrw / usdKrw;
      _krPremium = ((ubBtcUsd - bnPrice) / bnPrice * 100);
    }
    renderKrPremium();
  }catch(e){console.warn('kr premium error:',e);}
}
function renderKrPremium(){
  const el=document.getElementById('kr-premium');if(!el)return;
  if(_krPremium==null){el.textContent='--';return;}
  const v=_krPremium;
  el.textContent=(v>=0?'+':'')+v.toFixed(2)+'%';
  el.style.color=v>2?'var(--red)':v>0?'var(--green)':'var(--mint)';
}

// ── 计算器工具函数 ──
// APY 已经是复利年化，拆分到日/月必须开方，不能直接除 365 / 12。
// 直接除的话 APY 100% 的池子日收益会高估 44%，APY 300% 高估 116%。
// ═══ 顶栏「全部页面」菜单 ═══
function toggleSiteMenu(force){
  const m=document.getElementById('smenu');if(!m)return;
  const open=typeof force==='boolean'?force:!m.classList.contains('open');
  m.classList.toggle('open',open);
  const b=document.getElementById('smBtn');if(b)b.setAttribute('aria-expanded',String(open));
}
document.addEventListener('click',e=>{const m=document.getElementById('smenu');if(m&&m.classList.contains('open')&&!m.contains(e.target))toggleSiteMenu(false);});
document.addEventListener('keydown',e=>{if(e.key==='Escape')toggleSiteMenu(false);});

// ═══ 综合热点 tab ═══
// 上层：今日叙事（/api/hot-digest，Grok x_search）；下层数据面：Binance 永续 / Hyperliquid / CoinGecko / Reddit / Polymarket / 头条
let _hotLast=0,_hotDigestLast=0,_hotDigestData=null;
// 切换语言时用缓存的叙事数据重绘（英文模式取 Grok 给的 *_en 字段）
document.addEventListener('ru7:langchange',()=>{if(_hotDigestData){try{renderHotDigest(_hotDigestData);}catch(e){}}});
function _hotUsd(v){v=+v||0;if(v>=1e9)return '$'+(v/1e9).toFixed(2)+'B';if(v>=1e6)return '$'+(v/1e6).toFixed(1)+'M';if(v>=1e3)return '$'+(v/1e3).toFixed(0)+'K';return '$'+v.toFixed(0);}
function _hotPct(v,d=2){v=+v;if(!isFinite(v))return '—';return (v>=0?'+':'')+v.toFixed(d)+'%';}
function _hotAge(id,ts){const e=document.getElementById(id);if(e)e.textContent=_ageStr(ts||Date.now());}
function _hotErr(id,msg){const e=document.getElementById(id);if(e)e.innerHTML=`<div class="sc-empty">${esc(msg||'暂无数据')}</div>`;}
const _hotRow=(sym,chg,right,onclick)=>`<div class="sc-row" style="display:flex;align-items:center;gap:6px;padding:3px 0;font-size:11px"><span class="sym" ${onclick?`onclick="${onclick}"`:''} style="cursor:pointer;font-weight:800;min-width:56px">${esc(sym)}</span><span class="${chg>=0?'pos':'neg'}" style="font-weight:700;min-width:62px;text-align:right">${_hotPct(chg)}</span><span style="color:var(--text3);font-size:10px;margin-left:auto">${right}</span></div>`;
const _hotCol=(t,rows)=>`<div style="flex:1;min-width:150px"><div style="font-size:10px;color:var(--text3);margin-bottom:3px">${t}</div>${rows.join('')}</div>`;

async function refreshHot(force){
  if(!force&&Date.now()-_hotLast<5*60000)return;
  _hotLast=Date.now();
  refreshHotDigest(false);
  const [bn,hl,tr,st,pm,nc,nu]=await Promise.allSettled([
    fetchJ('/api/binance'),
    fetch('/api/hl',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({type:'metaAndAssetCtxs'}),signal:AbortSignal.timeout(20000)}).then(r=>r.json()),
    fetchJ('/api/trending'),fetchJ('/api/stock-trending'),fetchJ('/api/polymarket'),
    fetchJ('/api/news?n=12&maxAgeH=48'),fetchJ('/api/us-market-news?n=12&maxAgeH=48'),
  ]);
  const v=r=>r.status==='fulfilled'?r.value:null;
  try{renderHotCrypto(v(bn));}catch(e){console.error('[hot crypto]',e);}
  try{renderHotHL(v(hl));}catch(e){console.error('[hot hl]',e);}
  try{renderHotSearch(v(tr));}catch(e){console.error('[hot search]',e);}
  try{renderHotStocks(v(st));}catch(e){console.error('[hot stocks]',e);}
  try{renderHotPoly(v(pm));}catch(e){console.error('[hot poly]',e);}
  try{renderHotNews(v(nc),v(nu));}catch(e){console.error('[hot news]',e);}
}
async function refreshHotDigest(force){
  if(!force&&Date.now()-_hotDigestLast<10*60000)return;
  _hotDigestLast=Date.now();
  const el=document.getElementById('hot-digest');if(!el)return;
  if(force)el.innerHTML='<div class="sc-empty">正在重新从 X 提炼…（约 30 秒）</div>';
  try{
    const d=await fetchJ('/api/hot-digest'+(force?`?nc=${Date.now()}`:''),130000);
    _hotDigestData=d;renderHotDigest(d);
  }catch(e){_hotErr('hot-digest','今日叙事暂不可用：'+e.message);}
}
function renderHotDigest(d){
  const el=document.getElementById('hot-digest');if(!el)return;
  if(!d?.ok||!Array.isArray(d.narratives)||!d.narratives.length){_hotErr('hot-digest',d?.error||'今日叙事暂不可用');return;}
  _hotAge('hot-digest-age',d.ts);
  const en=isEN();
  const srcEl=document.querySelector('#sc-hot-digest .nv-src');
  if(srcEl&&Array.isArray(d.kols)&&d.kols.length){const fb=/^opentwitter/.test(d.source||'');const grokDown=Array.isArray(d.notes)&&d.notes.some(n=>/Grok 不可用/.test(n));srcEl.textContent=fb?(en?`${d.kols.length} KOLs' timelines · opentwitter + ${d.fallback?.provider||'LLM'}${grokDown?' (Grok unavailable)':''} · every 30 min`:`扫描 ${d.kols.length} 位 KOL 时间线 · opentwitter + ${d.fallback?.provider||'LLM'} 蒸馏${grokDown?'（Grok 不可用）':''}· 每 30 分钟`):(en?`${d.kols.length} KOLs on X · Grok · every 30 min`:`扫描 ${d.kols.length} 位 KOL · Grok 提炼 · 每 30 分钟`);srcEl.title=d.kols.map(h=>'@'+h).join('  ');srcEl.style.cursor='help';}
  const mk=en?{crypto:'Crypto',us:'US',macro:'Macro'}:{crypto:'加密',us:'美股',macro:'宏观'},st=en?{bull:'Bullish',bear:'Bearish',mixed:'Mixed'}:{bull:'看多',bear:'看空',mixed:'分歧'};
  const T=(zh,e)=>en&&e?e:zh; // Grok 同一次产出中英双语字段；英文模式优先用 *_en，没有则回退中文
  const heat=n=>`<span class="nv-heat" title="${en?'Heat':'热度'} ${n}/5">${[1,2,3,4,5].map(i=>`<i class="${i<=n?'on':''}"></i>`).join('')}</span>`;
  const tk=t=>t.market==='us'?`<a href="/stocks?s=${esc(t.sym)}">${esc(t.sym)}</a>`:`<span onclick="openTV(${jsArg(t.sym)})">${esc(t.sym)}</span>`;
  const fixUrl=u=>String(u||'').replace(/^https?:\/\/(?:www\.)?(?:x|twitter)\.com\/(?:i\/web\/|i\/)?status(?:es)?\/(\d{10,25}).*$/i,'https://x.com/i/status/$1').replace(/^https?:\/\/(?:www\.)?twitter\.com\//i,'https://x.com/');
  const handle=u=>{const m=String(u).match(/x\.com\/([A-Za-z0-9_]{1,15})\/status\//);return m&&m[1]!=='i'?'@'+m[1]:'X 原帖';};
  let h=`<div class="nv-grid">${d.narratives.map(n=>`<div class="nv">
    <div class="nv-top"><span class="nv-mk">${mk[n.market]||esc(n.market)}</span><span class="nv-st ${esc(n.stance)}">${st[n.stance]||esc(n.stance)}</span>${heat(n.heat)}</div>
    <div class="nv-t">${esc(T(n.title,n.title_en))}</div>
    <div class="nv-why">${esc(T(n.why,n.why_en))}</div>
    ${n.tickers?.length?`<div class="nv-tk">${n.tickers.map(tk).join('')}</div>`:''}
    ${n.sources?.length?`<div class="nv-src-l">${[...new Set(n.sources.map(fixUrl))].map(u=>`<a href="${esc(u)}" target="_blank" rel="noopener">${esc(handle(u))} ↗</a>`).join('')}</div>`:''}
  </div>`).join('')}</div>`;
  if(d.fading?.length)h+=`<div class="nv-fade"><span style="color:var(--text3)">${en?'Fading: ':'退潮：'}</span>${d.fading.map(f=>`<b>${esc(T(f.title,f.title_en))}</b> — ${esc(T(f.why,f.why_en))}`).join('　·　')}</div>`;
  h+=`<div class="nv-cav">${esc(en?(d.caveat_en||'Based only on the listed KOLs’ posts in the last 12h; small sample, no on-chain verification.'):(d.caveat||''))}${d.stale?`　· <span style="color:var(--yellow)">${en?'showing the previous run; this run failed':'显示的是上一期结果，本期提炼失败'}</span>`:''}${d.model?`　· ${esc(d.model)}`:''}</div>`;
  el.innerHTML=h;
}
function renderHotCrypto(d){
  const el=document.getElementById('hot-crypto');if(!el)return;
  const list=(d?.tickers||[]).filter(t=>t.symbol.endsWith('USDT')&&!t.ut&&+t.quoteVolume>=2e7).map(t=>({sym:t.symbol.replace('USDT',''),chg:+t.priceChangePercent,vol:+t.quoteVolume}));
  if(!list.length){_hotErr('hot-crypto','行情暂不可用');return;}
  _hotAge('hot-crypto-age');
  const up=[...list].sort((a,b)=>b.chg-a.chg).slice(0,6),dn=[...list].sort((a,b)=>a.chg-b.chg).slice(0,6),vol=[...list].sort((a,b)=>b.vol-a.vol).slice(0,6);
  const rows=arr=>arr.map(x=>_hotRow(x.sym,x.chg,_hotUsd(x.vol),`openTV(${jsArg(x.sym)})`));
  el.innerHTML=`<div style="display:flex;gap:14px;flex-wrap:wrap">${_hotCol('涨幅 Top',rows(up))}${_hotCol('跌幅 Top',rows(dn))}${_hotCol('成交额 Top',rows(vol))}</div>`;
}
function renderHotHL(d){
  const el=document.getElementById('hot-hl');if(!el)return;
  const uni=d?.[0]?.universe,ctx=d?.[1];
  if(!Array.isArray(uni)||!Array.isArray(ctx)){_hotErr('hot-hl','Hyperliquid 暂不可用');return;}
  const list=uni.map((u,i)=>{const c=ctx[i]||{};const px=+c.markPx,prev=+c.prevDayPx;return{sym:u.name,px,chg:prev>0?(px/prev-1)*100:0,vol:+c.dayNtlVlm||0,oi:(+c.openInterest||0)*px,fr:(+c.funding||0)*100*24*365};}).filter(x=>x.vol>=1e6&&!/^@/.test(x.sym));
  if(!list.length){_hotErr('hot-hl','Hyperliquid 暂不可用');return;}
  _hotAge('hot-hl-age');
  const vol=[...list].sort((a,b)=>b.vol-a.vol).slice(0,6),up=[...list].sort((a,b)=>b.chg-a.chg).slice(0,6);
  const fr=[...list].filter(x=>x.vol>=5e6).sort((a,b)=>Math.abs(b.fr)-Math.abs(a.fr)).slice(0,6);
  const link=s=>`window.open('/hyperliquid?s=${_encArg(s)}','_self')`;
  el.innerHTML=`<div style="display:flex;gap:14px;flex-wrap:wrap">${_hotCol('成交额 Top',vol.map(x=>_hotRow(x.sym,x.chg,_hotUsd(x.vol),link(x.sym))))}${_hotCol('涨幅 Top',up.map(x=>_hotRow(x.sym,x.chg,'OI '+_hotUsd(x.oi),link(x.sym))))}${_hotCol('资金费极值（年化）',fr.map(x=>`<div class="sc-row" style="display:flex;align-items:center;gap:6px;padding:3px 0;font-size:11px"><span class="sym" onclick="${link(x.sym)}" style="cursor:pointer;font-weight:800;min-width:56px">${esc(x.sym)}</span><span class="${x.fr>=0?'pos':'neg'}" style="font-weight:700;min-width:62px;text-align:right">${_hotPct(x.fr,0)}</span><span style="color:var(--text3);font-size:10px;margin-left:auto">${x.fr>=0?'多付空':'空付多'}</span></div>`))}</div>`;
}
function renderHotSearch(d){
  const el=document.getElementById('hot-search');if(!el)return;
  const coins=(d?.coins||[]).slice(0,10);
  if(!coins.length){_hotErr('hot-search','热搜暂不可用');return;}
  _hotAge('hot-search-age');
  el.innerHTML=coins.map((c,i)=>`<div class="sc-row" style="display:flex;align-items:center;gap:8px;padding:4px 0;font-size:11px;border-bottom:1px solid var(--border)"><span style="color:var(--text3);width:16px;text-align:right">${i+1}</span>${c.thumb?`<img src="${esc(c.thumb)}" alt="" style="width:16px;height:16px;border-radius:50%" loading="lazy">`:''}<span class="sym" onclick="openTV(${jsArg(c.symbol)})" style="cursor:pointer;font-weight:800">${esc(c.symbol)}</span><span style="color:var(--text3);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;flex:1">${esc(c.name||'')}</span><span class="${(+c.price_change_24h||0)>=0?'pos':'neg'}" style="font-weight:700">${_hotPct(c.price_change_24h,1)}</span>${c.market_cap_rank?`<span style="color:var(--text3);font-size:9px">#${c.market_cap_rank}</span>`:''}</div>`).join('');
}
function renderHotStocks(d){
  const el=document.getElementById('hot-stocks');if(!el)return;
  const list=(d?.list||[]).slice(0,10);
  if(!list.length){_hotErr('hot-stocks','热议榜暂不可用');return;}
  _hotAge('hot-stocks-age',d.ts);
  const sent=v=>v==null?'':v>=0.6?'<span class="pos" style="font-size:9px">偏多</span>':v<=0.4?'<span class="neg" style="font-size:9px">偏空</span>':'<span style="color:var(--text3);font-size:9px">中性</span>';
  const delta=v=>!v?'':`<span class="${v>0?'pos':'neg'}" style="font-size:9px">${v>0?'▲':'▼'}${Math.abs(v)}</span>`;
  el.innerHTML=list.map(x=>`<div class="sc-row" style="display:flex;align-items:center;gap:8px;padding:4px 0;font-size:11px;border-bottom:1px solid var(--border)"><span style="color:var(--text3);width:16px;text-align:right">${x.rank}</span><a href="/stocks?s=${esc(x.ticker)}" style="font-weight:800;color:var(--white);text-decoration:none">${esc(x.ticker)}</a>${delta(x.rankDelta)}<span style="color:var(--text3);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;flex:1">${esc((x.name||'').replace(/&amp;/g,'&'))}</span><span style="font-weight:700">${x.mentions}<span style="color:var(--text3);font-weight:400;font-size:9px"> 提及</span></span>${x.mentionsChange?`<span class="${x.mentionsChange>0?'pos':'neg'}" style="font-size:9px" title="较 24h 前的提及数变化">Δ${x.mentionsChange>0?'+':''}${x.mentionsChange}</span>`:''}${sent(x.sentiment)}</div>`).join('');
}
const _POLY_NOISE=/\b[A-Z][A-Za-z.]+(?: [A-Z][A-Za-z.]+){0,3} vs\.? [A-Z]|\b(LoL|Dota|CS2|Counter-Strike|Valorant|Overwatch|UFC|NBA|NFL|MLB|NHL|MLS|ATP|WTA|F1|Grand Prix|Premier League|La Liga|Bundesliga|Serie A|Ligue 1|Champions League|Europa|World Cup|Super Bowl|Playoffs?|Game \d|Map \d|Match \d|BO\d|win on \d{4}-\d{2}-\d{2}|FC\b|Esports|eSports)\b/i;
function renderHotPoly(d){
  const el=document.getElementById('hot-poly');if(!el)return;
  // 排序 = 24h 成交额 × 池子深度（流动性）的几何平均：既要有人在交易，也要盘口够深能进出；剔除已结算/到期与体育电竞盘
  const src=[...(d?.hot||[]),...(d?.liquid||[]),...(d?.movers||[]),...(d?.crypto||[])];
  const seen=new Set();
  const ok=m=>{if(!m?.slug||seen.has(m.slug))return false;seen.add(m.slug);const y=+m.yPct;if(isFinite(y)&&(y<=1||y>=99))return false;return !_POLY_NOISE.test(m.question||'');};
  const score=m=>Math.sqrt(Math.max(0,+m.volume24hr||0)*Math.max(0,+m.liquidity||0));
  const hot=src.filter(ok).map(m=>({...m,_s:score(m)})).filter(m=>m._s>0).sort((a,b)=>b._s-a._s).slice(0,8);
  if(!hot.length){_hotErr('hot-poly','预测市场暂不可用');return;}
  _hotAge('hot-poly-age',d.ts);
  const hdr=`<div style="display:flex;gap:8px;font-size:9px;color:var(--text3);padding:0 0 3px"><span style="flex:1">市场 · 按 24h 成交 × 深度 排序</span><span style="min-width:38px;text-align:right">Yes</span><span style="min-width:34px;text-align:right">1d</span><span style="min-width:48px;text-align:right">24h 成交</span><span style="min-width:48px;text-align:right">深度</span></div>`;
  el.innerHTML=hdr+hot.map(m=>{const y=+m.yPct;const c=m.chg1d==null?NaN:+m.chg1d*100;/* Gamma oneDayPriceChange 是小数，转成百分点 */return `<a class="sc-row" href="https://polymarket.com/event/${esc(m.slug||'')}" target="_blank" rel="noopener" style="display:flex;align-items:center;gap:8px;padding:5px 0;font-size:11px;border-bottom:1px solid var(--border);text-decoration:none;color:var(--text)"><span style="flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(m.question||'')}</span><span style="font-weight:800;color:${y>=50?'var(--green)':'var(--red)'};min-width:38px;text-align:right">${isFinite(y)?y.toFixed(0)+'%':'—'}</span><span class="${isFinite(c)&&Math.round(c)?(c>=0?'pos':'neg'):''}" style="font-size:9px;min-width:34px;text-align:right;color:${isFinite(c)&&Math.round(c)?'':'var(--text3)'}">${isFinite(c)&&Math.round(c)?_hotPct(c,0):'—'}</span><span style="color:var(--text2);font-size:9px;min-width:48px;text-align:right">${_hotUsd(m.volume24hr)}</span><span style="color:var(--text3);font-size:9px;min-width:48px;text-align:right">${_hotUsd(m.liquidity)}</span></a>`;}).join('');
}
function renderHotNews(crypto,us){
  const el=document.getElementById('hot-news');if(!el)return;
  const norm=t=>String(t||'').replace(/\s[-|–]\s[^-|–]{1,40}$/,'').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
  // 剔除不是新闻的模板页标题：CMC/CoinGecko 的「XX 币价，图表，市值以及其他指标」、Yahoo 的「Stock Quote Price and Forecast」等
  const junk=/币价[，,]\s*图表|价格指数[、,]\s*实时图表|价格[、,]图表[、,]市值|Stock Quote Price and Forecast|Price,? Chart,? (?:and )?Market Cap|Live Price Chart|Price Today\b|Stock Price, Chart|Latest Stock Price|Stock Price, Analysis|Diluted shares outstanding|[–—-] (?:NASDAQ|NYSE|AMEX|OTC):[A-Z.]+\b/i;
  // 同一条新闻不同媒体改几个字（"拥抱比特币" vs "转向比特币"）前 20 字前缀判不出来 → 再加字符二元组相似度 ≥0.6 判重
  const grams=t=>{const s=norm(t).replace(/\s+/g,'');const g=new Set();for(let i=0;i<s.length-1;i++)g.add(s.slice(i,i+2));return g;};
  const sim=(a,b)=>{let n=0;for(const x of a)if(b.has(x))n++;return n/Math.max(1,Math.min(a.size,b.size));};
  const dedupe=items=>{const seen=[];return items.filter(it=>!junk.test(String(it.title||''))).filter(it=>{const k=norm(it.title).slice(0,32);if(!k)return false;const g=grams(it.title);if(seen.some(s=>s.k===k||s.k.startsWith(k.slice(0,20))||(g.size>=8&&sim(g,s.g)>=0.6)))return false;seen.push({k,g});return true;});};
  const col=(t,items)=>`<div style="flex:1;min-width:220px"><div style="font-size:10px;color:var(--text3);margin-bottom:3px">${t}</div>${items.length?items.map(it=>`<a class="sc-row" href="${esc(it.link||'#')}" target="_blank" rel="noopener" style="display:block;padding:5px 0;border-bottom:1px solid var(--border);text-decoration:none;color:var(--text)"><div style="font-size:11px;line-height:1.35">${esc(String(it.title||'').replace(/\s[-|–]\s[^-|–]{1,40}$/,''))}</div><div style="font-size:9px;color:var(--text3);margin-top:2px">${esc(it.source||'')}${it.ts?' · '+_ageStr(it.ts):''}</div></a>`).join(''):'<div class="sc-empty">暂无近 48h 头条</div>'}</div>`;
  const c=dedupe(crypto?.items||[]).slice(0,8),u=dedupe(us?.items||[]).slice(0,4);
  if(!c.length&&!u.length){_hotErr('hot-news','暂无近 48h 头条');return;}
  _hotAge('hot-news-age',(crypto?.ts||us?.ts));
  el.innerHTML=`<div style="display:flex;gap:14px;flex-wrap:wrap">${col('加密',c)}${col('美股',u)}</div>`;
}

// ═══ Aster DEX 情绪卡（/api/aster：OI Top · 拥挤度 · 资金费 · 传统资产合约）═══
const _asterKind=k=>/STOCK/i.test(k||'')?'股票':/Commod/i.test(k||'')?'商品':/ETF/i.test(k||'')?'ETF':/Index/i.test(k||'')?'指数':/Forex/i.test(k||'')?'外汇':'股/商品';
function renderAster(){
  const d=sigData.aster;const el=document.getElementById('sig-aster');if(!el)return;
  if(!d||!d.ok){el.innerHTML=`<div class="sc-empty">Aster 数据暂不可用${d?.error?'：'+esc(d.error):''}</div>`;return;}
  const ageEl=document.getElementById('aster-age');if(ageEl)ageEl.textContent=_ageStr(d.ts)+(d.stale?' · 上期':'');
  const usd=v=>v==null?'—':(v>=1e9?'$'+(v/1e9).toFixed(2)+'B':v>=1e6?'$'+(v/1e6).toFixed(1)+'M':'$'+(v/1e3).toFixed(0)+'K');
  const pct=(v,dd=2)=>v==null?'—':(v>=0?'+':'')+(+v).toFixed(dd)+'%';
  const cls=v=>v==null?'':(+v>=0?'pos':'neg');
  const t=d.totals||{};
  const share=t.posFundingShare;const tone=share==null?'var(--text3)':share>=65?'var(--green)':share<=35?'var(--red)':'var(--yellow)';
  const mood=share==null?'—':share>=65?'多头付费 · 偏多拥挤':share<=35?'空头付费 · 偏空拥挤':'费率中性';
  let h=`<div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:7px">
    <span class="sc-pill" style="background:rgba(126,238,230,.08);color:var(--text2)" title="全平台未平仓合约名义价值">总持仓量 ${usd(t.oiUsd)}</span>
    <span class="sc-pill" style="background:rgba(126,238,230,.08);color:var(--text2)">24h 成交 ${usd(t.vol24h)}</span>
    <span class="sc-pill" style="background:rgba(245,160,180,.10);color:${tone}" title="成交 ≥$1M 的加密合约中资金费为正（多头付费）的比例">正费率占比 ${share==null?'—':share.toFixed(0)+'%'} · ${mood}</span>
  </div>`;
  // 带表头的小表格：每个数字都有列名
  const sym=x=>`<span class="sym" onclick="openTV(${jsArg(x.coin)})" style="cursor:pointer;font-weight:700">${esc(x.coin)}</span>${x.tradfi?'<span style="font-size:8px;margin-left:3px;padding:0 3px;border:1px solid var(--border);border-radius:3px;color:var(--text3)">'+_asterKind(x.kind)+'</span>':''}`;
  const tbl=(title,hint,cols,rows)=>{
    if(!rows.length)return '';
    let o=`<div style="font-size:9px;color:var(--text3);margin:6px 0 2px">${title}${hint?` <span style="opacity:.7">· ${hint}</span>`:''}</div>`;
    o+=`<table style="width:100%;border-collapse:collapse;font-size:10.5px"><thead><tr>${cols.map((c,i)=>`<th style="text-align:${i?'right':'left'};font-weight:600;color:var(--text3);font-size:9px;padding:1px 4px;white-space:nowrap">${c}</th>`).join('')}</tr></thead><tbody>`;
    for(const r of rows)o+=`<tr>${r.map((c,i)=>`<td style="text-align:${i?'right':'left'};padding:2px 4px;border-top:1px solid var(--border);white-space:nowrap">${c}</td>`).join('')}</tr>`;
    return o+'</tbody></table>';
  };
  const c=x=>`<span class="${cls(x.chg)}">${pct(x.chg)}</span>`;
  const fr=x=>x.fundingApr==null?'—':`<span class="${cls(x.fundingApr)}">${pct(x.fundingApr,0)}</span>`;
  h+=tbl('持仓量 Top（加密）','',['币种','24h 涨跌','持仓量 OI','资金费·年化'],(d.oiTop||[]).slice(0,6).map(x=>[sym(x),c(x),usd(x.oiUsd),fr(x)]));
  h+=tbl('拥挤度 Top','持仓量 ÷ 24h 成交，倍数越高=仓位越沉、换手越低',['币种','24h 涨跌','OI ÷ 成交','持仓量 OI'],(d.crowded||[]).slice(0,4).map(x=>[sym(x),c(x),`<b>${x.oiVol}x</b>`,usd(x.oiUsd)]));
  h+=tbl('传统资产合约','股票 / 商品的永续',['标的代码','名称','24h 涨跌','持仓量 OI'],(d.tradfi||[]).slice(0,3).map(x=>[sym(x),`<span style="color:var(--text3)">${esc(x.name||'')}</span>`,c(x),usd(x.oiUsd)]));
  const fh=(d.funding?.high||[]).slice(0,3),fl=(d.funding?.low||[]).slice(0,3),mu=(d.movers?.up||[]).slice(0,3),md=(d.movers?.down||[]).slice(0,3);
  if(fh.length||fl.length||mu.length){
    h+=`<div class="sc-expand" onclick="toggleDetail('aster-detail')">资金费极值 / 涨跌榜 ▾</div><div class="sc-detail" id="aster-detail">`;
    h+=tbl('资金费最高','多头付费，多头拥挤',['币种','24h 涨跌','资金费·年化','24h 成交'],fh.map(x=>[sym(x),c(x),fr(x),usd(x.vol)]));
    h+=tbl('资金费最低','空头付费，空头拥挤',['币种','24h 涨跌','资金费·年化','24h 成交'],fl.map(x=>[sym(x),c(x),fr(x),usd(x.vol)]));
    h+=tbl('24h 涨幅 / 跌幅','成交 ≥$1M',['币种','24h 涨跌','24h 成交','持仓量 OI'],[...mu,...md].map(x=>[sym(x),c(x),usd(x.vol),usd(x.oiUsd)]));
    h+=`</div>`;
  }
  h+=`<div style="font-size:9px;color:var(--text3);margin-top:6px;line-height:1.5">名词：持仓量 OI = 未平仓合约名义价值（美元）；资金费·年化 = 8 小时费率 × 3 × 365；拥挤度 = 持仓量 ÷ 24h 成交额。来源 Aster DEX 公开接口，OI 覆盖成交额前 ${t.oiCoverage||0} 个合约，2 分钟刷新。</div>`;
  el.innerHTML=h;
}


// ═══════════════════════════════════════════════════════════════════════
// 合约板块补强（2026-10-20）：多空比三件套 / OI·费率 30 天曲线 / 爆仓地图估算
// 全部走 Binance 免 key 接口（/api/lsratio /api/futhist /api/liqmap），不占 Coinglass 配额
// ═══════════════════════════════════════════════════════════════════════
function _cssVar(n,fb){const v=getComputedStyle(document.documentElement).getPropertyValue(n).trim();return v||fb;}
function _cvSetup(cv,W,H){const dpr=window.devicePixelRatio||1;cv.width=Math.round(W*dpr);cv.height=Math.round(H*dpr);cv.style.width='100%';cv.style.height=H+'px';const ctx=cv.getContext('2d');ctx.scale(dpr,dpr);return ctx;}
function _bodyW(el,fb){const w=el?.clientWidth||0;return w>60?w-20:fb;}

// ─── 多空比 · 大户持仓 ───
let _lsrData=null,_lsrTs=0,_lsrSort='topPos';
async function fetchLsRatio(){
  if(Date.now()-_lsrTs<120000&&_lsrData)return;
  try{
    const d=await fetchJ('/api/lsratio',15000);
    if(d?.symbols?.length){_lsrData=d;_lsrTs=Date.now();renderLsRatio();}
    else if(!_lsrData){const el=document.getElementById('lsrBody');if(el)el.innerHTML='<div class="ld">暂无数据</div>';}
  }catch(e){console.warn('lsratio error:',e);}
}
function setLsrSort(k){_lsrSort=k;document.querySelectorAll('.lsr-sort').forEach(b=>b.classList.toggle('on',b.dataset.k===k));renderLsRatio();}
function _lsrSpark(arr,w=44,h=12){// 多空比序列，横线 = 1（多空均衡）
  if(!arr||arr.length<2)return'';
  const min=Math.min(...arr,1),max=Math.max(...arr,1),rg=max-min||1;
  const y=v=>(h-1-(v-min)/rg*(h-2)).toFixed(1);
  const pts=arr.map((v,i)=>`${(i/(arr.length-1)*w).toFixed(1)},${y(v)}`).join(' ');
  const col=arr[arr.length-1]>=arr[0]?'var(--green)':'var(--red)';
  return `<svg class="spark lsr-spark" viewBox="0 0 ${w} ${h}" style="width:${w}px;height:${h}px;flex:none"><line x1="0" x2="${w}" y1="${y(1)}" y2="${y(1)}" style="stroke:var(--border);stroke-width:1"/><polyline points="${pts}" style="stroke:${col};fill:none;stroke-width:1.2"/></svg>`;
}
function renderLsRatio(){
  const el=document.getElementById('lsrBody');if(!el||!_lsrData)return;
  const rows=_lsrData.symbols.filter(s=>!isBlocked(s.symbol)).map(s=>({...s,div:(s.topPos&&s.global)?s.topPos.ratio-s.global.ratio:null}));
  const key=_lsrSort;
  rows.sort((a,b)=>{const va=key==='div'?a.div:a[key]?.ratio;const vb=key==='div'?b.div:b[key]?.ratio;return(vb??-1e9)-(va??-1e9);});
  const cnt=document.getElementById('lsrCount');if(cnt)cnt.textContent=rows.length+' 币';
  const cell=o=>{
    if(!o)return'<div class="lsr-c">--</div>';
    const d=o.ratio-o.prev;const c=o.ratio>1?'pos':'neg';
    return`<div class="lsr-c"><span class="${c}" style="font-weight:700">${o.ratio.toFixed(2)}</span><span class="lsr-sub">${o.long!=null?Math.round(o.long*100)+'%':''}</span><span class="lsr-sub ${cls(d)}">${d>=0?'+':''}${d.toFixed(2)}</span>${_lsrSpark(o.spark)}</div>`;
  };
  let h='<div class="lsr-hd"><div>币种</div><div>大户持仓</div><div>大户账户</div><div>散户账户</div><div>Taker 买/卖</div><div>大户−散户</div></div>';
  for(const s of rows){
    const dv=s.div;const dvH=dv==null?'--':`<span class="${dv>=0?'pos':'neg'}" style="font-weight:700">${dv>=0?'+':''}${dv.toFixed(2)}</span>`;
    h+=`<div class="lsr-row"><div><span class="sym" onclick="openTV(${jsArg(s.symbol)})" style="cursor:pointer;font-weight:700;color:var(--white)">${esc(s.symbol)}</span><span class="lsr-sub ${cls(s.chg)}">${fC(s.chg)}</span></div>${cell(s.topPos)}${cell(s.topAcct)}${cell(s.global)}${cell(s.taker)}<div class="lsr-c">${dvH}</div></div>`;
  }
  h+='<div style="font-size:9px;color:var(--text3);padding:6px 10px 2px">每格 = 多空比 · 多头占比 · 24h 变化 · 24h 走势（横线 = 1）。「大户−散户」为正且扩大 = 大户比散户更偏多（散户追空时大户在接多）。</div>';
  el.innerHTML=h;
}

// ─── OI · 资金费率 30 天 ───
let _fhSym='BTC',_fhCache={};
function setFhSym(s){
  s=(s||'').toUpperCase().replace(/USDT$/,'').trim();if(!s)return;_fhSym=s;
  document.querySelectorAll('.fh-sym').forEach(b=>b.classList.toggle('on',b.dataset.s===s));
  const t=document.getElementById('fhSym');if(t)t.textContent=s;
  fetchFutHist(true);
}
async function fetchFutHist(force){
  const sym=_fhSym;const c=_fhCache[sym];const el=document.getElementById('fhBody');if(!el)return;
  if(c&&Date.now()-c.ts<600000){renderFutHist(c.d);return;}
  if(!c)el.innerHTML='<div class="ld">加载中...</div>';
  try{
    const d=await fetchJ('/api/futhist?symbol='+encodeURIComponent(sym),15000);
    if(!d||d.error||!d.oi?.length){if(_fhSym===sym)el.innerHTML='<div class="ld">'+esc(sym)+' 无数据（需 Binance USDT 永续）</div>';return;}
    _fhCache[sym]={ts:Date.now(),d};if(_fhSym===sym)renderFutHist(d);
  }catch(e){console.warn('futhist error:',e);if(!c)el.innerHTML='<div class="ld">加载失败</div>';}
}
function renderFutHist(d){
  const el=document.getElementById('fhBody');if(!el)return;
  const s=d.summary||{};const W=_bodyW(el,600);
  const fr8=(s.frAvg7_8h||0)*100,apr=s.frApr||0;
  el.innerHTML=`<div class="fh-sum"><span>当前 OI <b style="color:var(--white)">$${fV(s.oiUsd)}</b> · 为 30 天高点的 <b style="color:var(--white)">${s.oiPctOfMax??'--'}%</b><span class="lsr-sub">高 $${fV(s.oiMax)} / 低 $${fV(s.oiMin)}</span></span><span>费率近 7 天均值 <b class="${fr8>=0?'pos':'neg'}">${fr8>=0?'+':''}${fr8.toFixed(4)}%/8h</b> ≈ 年化 <b class="${apr>=0?'pos':'neg'}">${apr>=0?'+':''}${apr}%</b><span class="lsr-sub">每 ${d.frIntervalH}h 结算</span></span><span>下图 = 每期结算费率 · 绿=多付空 · 红=空付多</span></div><canvas id="fhCv1" style="display:block"></canvas><canvas id="fhCv2" style="display:block;margin-top:4px"></canvas>`;
  _drawFhOi(document.getElementById('fhCv1'),d,W);_drawFhFr(document.getElementById('fhCv2'),d,W);
}
function _drawFhOi(cv,d,W){
  const H=140,L=48,R=54,T=8,B=18;const ctx=_cvSetup(cv,W,H);
  const oi=d.oi,px=d.px||[];if(!oi.length)return;
  const t0=oi[0][0],t1=oi[oi.length-1][0],tr=t1-t0||1;
  const X=t=>L+(t-t0)/tr*(W-L-R);
  const ov=oi.map(x=>x[2]);let omin=Math.min(...ov),omax=Math.max(...ov);const pad=(omax-omin)*0.12||omax*0.05;omin-=pad;omax+=pad;
  const Y=v=>T+(1-(v-omin)/(omax-omin))*(H-T-B);
  const pv=px.map(x=>x[1]);let pmin=pv.length?Math.min(...pv):0,pmax=pv.length?Math.max(...pv):1;const pp=(pmax-pmin)*0.12||pmax*0.05;pmin-=pp;pmax+=pp;
  const YP=v=>T+(1-(v-pmin)/(pmax-pmin))*(H-T-B);
  const mint=_cssVar('--mint','#7eeee6'),txt=_cssVar('--text3','#888'),bd=_cssVar('--border','#333'),white=_cssVar('--white','#fff');
  ctx.font='9px system-ui,sans-serif';ctx.strokeStyle=bd;ctx.lineWidth=1;ctx.fillStyle=txt;
  for(let i=0;i<=3;i++){
    const y=T+i*(H-T-B)/3;ctx.beginPath();ctx.moveTo(L,y);ctx.lineTo(W-R,y);ctx.stroke();
    ctx.textAlign='right';ctx.fillText('$'+fV(omax-(omax-omin)*i/3),L-3,y+3);
    if(pv.length){ctx.textAlign='left';ctx.fillText(fP(pmax-(pmax-pmin)*i/3),W-R+3,y+3);}
  }
  ctx.textAlign='center';const days=Math.max(1,Math.round(tr/86400000));const stepD=days>20?5:days>10?2:1;
  for(let dd=0;dd<=days;dd+=stepD){const t=t0+dd*86400000;const dt=new Date(t);ctx.fillText(`${dt.getMonth()+1}/${dt.getDate()}`,X(t),H-5);}
  ctx.beginPath();ctx.moveTo(X(oi[0][0]),Y(oi[0][2]));for(const x of oi)ctx.lineTo(X(x[0]),Y(x[2]));ctx.lineTo(X(t1),H-B);ctx.lineTo(X(t0),H-B);ctx.closePath();
  ctx.fillStyle='rgba(126,238,230,.16)';ctx.fill();
  ctx.beginPath();oi.forEach((x,i)=>i?ctx.lineTo(X(x[0]),Y(x[2])):ctx.moveTo(X(x[0]),Y(x[2])));ctx.strokeStyle=mint;ctx.lineWidth=1.5;ctx.stroke();
  if(px.length){ctx.beginPath();px.forEach((x,i)=>i?ctx.lineTo(X(x[0]),YP(x[1])):ctx.moveTo(X(x[0]),YP(x[1])));ctx.strokeStyle=white;ctx.lineWidth=1;ctx.globalAlpha=.7;ctx.stroke();ctx.globalAlpha=1;}
  ctx.textAlign='left';ctx.fillStyle=mint;ctx.fillText('■ OI 名义价值（左轴）',L+4,T+9);ctx.fillStyle=white;ctx.fillText('— 价格（右轴）',L+118,T+9);
}
function _drawFhFr(cv,d,W){
  const H=72,L=48,R=54,T=6,B=4;const ctx=_cvSetup(cv,W,H);
  const fr=(d.fr||[]);if(!fr.length)return;
  const t0=d.oi[0]?.[0]||fr[0][0],t1=d.oi[d.oi.length-1]?.[0]||fr[fr.length-1][0],tr=t1-t0||1;
  const X=t=>L+(t-t0)/tr*(W-L-R);
  const vals=fr.map(x=>x[1]*100);const m=Math.max(...vals.map(Math.abs),0.001);
  const Y=v=>T+(1-(v+m)/(2*m))*(H-T-B);
  const txt=_cssVar('--text3','#888'),bd=_cssVar('--border','#333'),g=_cssVar('--green','#3fb950'),r=_cssVar('--red','#f85149');
  ctx.font='9px system-ui,sans-serif';ctx.fillStyle=txt;ctx.textAlign='right';
  ctx.fillText('+'+m.toFixed(3)+'%',L-3,T+8);ctx.fillText('-'+m.toFixed(3)+'%',L-3,H-B-1);
  ctx.strokeStyle=bd;ctx.beginPath();ctx.moveTo(L,Y(0));ctx.lineTo(W-R,Y(0));ctx.stroke();
  const bw=Math.max(1,(W-L-R)/fr.length-1);
  for(const x of fr){if(x[0]<t0)continue;const v=x[1]*100;ctx.fillStyle=v>=0?g:r;const y0=Y(0),y1=Y(v);ctx.fillRect(X(x[0])-bw/2,Math.min(y0,y1),bw,Math.max(1,Math.abs(y1-y0)));}
}

// ─── 爆仓地图 · Binance 模型估算 ───
let _lmSym='BTC',_lmCache={};
function setLmSym(s){
  s=(s||'').toUpperCase().replace(/USDT$/,'').trim();if(!s)return;_lmSym=s;
  document.querySelectorAll('.lm-sym').forEach(b=>b.classList.toggle('on',b.dataset.s===s));
  const t=document.getElementById('lmSym');if(t)t.textContent=s;
  fetchLiqMap(true);
}
async function fetchLiqMap(force){
  const sym=_lmSym;const c=_lmCache[sym];const el=document.getElementById('lmBody');if(!el)return;
  if(c&&Date.now()-c.ts<300000){renderLiqMap(c.d);return;}
  if(!c)el.innerHTML='<div class="ld">加载中...</div>';
  try{
    const d=await fetchJ('/api/liqmap?symbol='+encodeURIComponent(sym),20000);
    if(!d||d.error||!d.long){if(_lmSym===sym)el.innerHTML='<div class="ld">'+esc(sym)+' 无数据（需 Binance USDT 永续且有 1 天以上历史）</div>';return;}
    _lmCache[sym]={ts:Date.now(),d};if(_lmSym===sym)renderLiqMap(d);
  }catch(e){console.warn('liqmap error:',e);if(!c)el.innerHTML='<div class="ld">加载失败</div>';}
}
function renderLiqMap(d){
  const el=document.getElementById('lmBody');if(!el)return;
  const W=_bodyW(el,560),H=210;
  const n=d.near||{},pk=d.peaks||{},pkL=pk.long?.[0],pkS=pk.short?.[0];
  const pctOf=p=>((p/d.price-1)*100).toFixed(1);
  el.innerHTML=`<div class="lm-stats">
    <div><div class="l">现价</div><div class="v" style="color:var(--mint)">$${fP(d.price)}</div><div class="s">OI $${fV(d.totals.oiUsd)}</div></div>
    <div><div class="l">下方 5% / 10% 多单</div><div class="v" style="color:#22d3ee">$${fV(n.long5)} / $${fV(n.long10)}</div><div class="s">最密 $${pkL?fP(pkL.price):'--'}（${pkL?pctOf(pkL.price):'--'}%）</div></div>
    <div><div class="l">上方 5% / 10% 空单</div><div class="v" style="color:#f97316">$${fV(n.short5)} / $${fV(n.short10)}</div><div class="s">最密 $${pkS?fP(pkS.price):'--'}（+${pkS?pctOf(pkS.price):'--'}%）</div></div>
    <div><div class="l">回溯 ${d.backtest?.hours||'--'}h 模型已爆</div><div class="v" style="font-size:12px">多 $${fV(d.backtest?.liqLongUsd)} · 空 $${fV(d.backtest?.liqShortUsd)}</div><div class="s">存量 多 $${fV(d.totals.long)} / 空 $${fV(d.totals.short)}</div></div>
  </div><canvas id="lmCv" style="display:block"></canvas>`;
  const cv=document.getElementById('lmCv');const ctx=_cvSetup(cv,W,H);
  const L=8,R=8,T=16,B=24,rows=d.rows,bw=(W-L-R)/rows;
  const mx=Math.max(...d.long,...d.short,1);
  const txt=_cssVar('--text3','#888'),bd=_cssVar('--border','#333'),white=_cssVar('--white','#fff');
  ctx.font='9px system-ui,sans-serif';
  for(let i=0;i<rows;i++){
    const x=L+i*bw,lv=d.long[i],sv=d.short[i];
    if(lv>0){const hh=lv/mx*(H-T-B);ctx.fillStyle=`rgba(34,211,238,${(0.35+0.65*lv/mx).toFixed(2)})`;ctx.fillRect(x,H-B-hh,Math.max(1,bw-0.5),hh);}
    if(sv>0){const hh=sv/mx*(H-T-B);ctx.fillStyle=`rgba(249,115,22,${(0.35+0.65*sv/mx).toFixed(2)})`;ctx.fillRect(x,H-B-hh,Math.max(1,bw-0.5),hh);}
  }
  const X=p=>L+(p-d.lo)/(d.hi-d.lo)*(W-L-R);
  ctx.strokeStyle=bd;ctx.fillStyle=txt;ctx.textAlign='center';ctx.lineWidth=1;
  for(const pct of[-20,-10,-5,5,10,20]){
    const p=d.price*(1+pct/100);if(p<d.lo||p>d.hi)continue;const x=X(p);
    ctx.setLineDash([2,3]);ctx.beginPath();ctx.moveTo(x,T);ctx.lineTo(x,H-B);ctx.stroke();ctx.setLineDash([]);
    ctx.fillText(`${pct>0?'+':''}${pct}%`,x,H-B+10);ctx.fillText('$'+fP(p),x,H-B+20);
  }
  const xc=X(d.price);ctx.strokeStyle=white;ctx.lineWidth=1.2;ctx.beginPath();ctx.moveTo(xc,T-2);ctx.lineTo(xc,H-B);ctx.stroke();
  // 标签垫一层底色，避免和同色柱子重叠看不见
  const surf=_cssVar('--surface','#fff');
  const lbl=(t,x,y,align,color)=>{ctx.textAlign=align;const w=ctx.measureText(t).width;const x0=align==='left'?x:align==='right'?x-w:x-w/2;ctx.globalAlpha=.85;ctx.fillStyle=surf;ctx.fillRect(x0-2,y-9,w+4,12);ctx.globalAlpha=1;ctx.fillStyle=color;ctx.fillText(t,x,y);};
  lbl('现价 $'+fP(d.price),xc,T-5,'center',white);
  if(pkL)lbl('▲ $'+fP(pkL.price)+' · '+fV(pkL.usd),Math.max(L,X(pkL.price)-20),T+10,'left','#22d3ee');
  if(pkS)lbl(fV(pkS.usd)+' · $'+fP(pkS.price)+' ▲',Math.min(W-R,X(pkS.price)+20),T+10,'right','#f97316');
}

// ═══════════════════════════════════════════════════════════════════════
// Alpha 待上合约（/api/perplist 其他所永续名单 + 价格对照）与 市值映射（/api/oi 带的 CMC 流通量 × 价格）
// ═══════════════════════════════════════════════════════════════════════
let _perpList=null,_perpTs=0,_mcapMap=new Map(),apSort={col:'vol',dir:-1};
async function fetchPerpList(){
  if(Date.now()-_perpTs<600000&&_perpList)return;
  try{const d=await fetchJ('/api/perplist',15000);if(d?.venues){_perpList=d;_perpTs=Date.now();renderAlphaPending();}}
  catch(e){console.warn('perplist error:',e);}
}
// 市值：优先 Binance 合约口径（openInterestHist 的 CMC 流通量 × 最新价），其次 Alpha 列表自带市值
function mcapOf(sym,alphaMap){
  const m=_mcapMap.get(sym);if(m>0)return m;
  const a=alphaMap?.get(sym);return a&&+a.marketCap>0?+a.marketCap:null;
}
// 同名撞名剔除：场所价与 Alpha 价偏差 8% 内才算同一个币；1000X / kX / 1MX 这类带倍数前缀的按倍数折算
function _venueHit(venue,sym,px){
  if(!venue||!(px>0))return false;
  const tries=[[sym,1],['1000'+sym,1000],['K'+sym,1000],['1M'+sym,1e6],[sym.replace(/^1000/,''),0.001]];
  for(const[k,f]of tries){const v=venue[k];if(v>0&&Math.abs(v/f-px)/px<=0.08)return true;}
  return false;
}
const AP_VEN=[['bybit','Bybit','#f7a600'],['okx','OKX','#9aa0a6'],['hl','Hyperliquid','#22d3ee'],['aster','Aster','#f5a0b4'],['bitget','Bitget','#00c2a8']];
function renderAlphaPending(){
  const el=document.getElementById('apBody');if(!el)return;
  const futSet=new Set(state.futures.map(t=>t.symbol.replace('USDT','')));
  const spotSet=new Set(state.spot.map(t=>t.symbol.replace('USDT','')));
  const V=_perpList?.venues||{};
  let items=[];
  for(const a of state.alpha){
    const sym=(a.symbol||'').toUpperCase();if(!sym||futSet.has(sym)||isBlocked(sym))continue;
    const px=+(a.price||0),vol=+(a.volume24h||0);if(!(vol>0))continue;
    const hits=AP_VEN.filter(v=>_venueHit(V[v[0]],sym,px)).map(v=>v[0]);
    items.push({sym,px,chg:+(a.percentChange24h||0),vol,mcap:+(a.marketCap||0),turn:alphaTurnover(a),hits,inSpot:spotSet.has(sym),chain:a.chainName||'',ca:a.contractAddress||''});
  }
  const c=apSort.col,d=apSort.dir;
  const val=x=>c==='px'?x.px:c==='chg'?x.chg:c==='mcap'?x.mcap:c==='turn'?(x.turn??-1):c==='hits'?x.hits.length:x.vol;
  items.sort((x,y)=>{if(c==='sym')return d*x.sym.localeCompare(y.sym);const r=val(x)-val(y);return r!==0?d*r:y.vol-x.vol;});
  const withOther=items.filter(i=>i.hits.length).length;
  const cnt=document.getElementById('apCount');if(cnt)cnt.textContent=`${items.length} 个 · ${withOther} 个已上其他所合约`;
  if(!items.length){el.innerHTML='<div class="ld">暂无数据</div>';return;}
  const cols=[['sym','币种',''],['px','价格','n'],['chg','24h%','n'],['vol','Alpha 成交额','n'],['mcap','市值','n'],['turn','换手','n'],['hits','其他所合约','']];
  let h='<table><thead><tr>'+cols.map(([k,l,cl])=>`<th class="${cl}" onclick="sortAp('${k}')">${l}${apSort.col===k?(apSort.dir>0?' ↑':' ↓'):''}</th>`).join('')+'</tr></thead><tbody>';
  for(const i of items.slice(0,30)){
    const badges=AP_VEN.filter(v=>i.hits.includes(v[0])).map(v=>`<span class="badge" style="background:${v[2]}22;color:${v[2]};font-size:9px;padding:1px 5px;border-radius:3px;margin-right:2px">${v[1]}</span>`).join('')||'<span style="color:var(--text3)">—</span>';
    const turn=i.turn==null?'--':(i.turn*100).toFixed(0)+'%';
    h+=`<tr><td>${starHtml(i.sym)}<span class="sym" onclick="openTV(${jsArg(i.sym)},${jsArg(i.ca)},${jsArg(i.chain)})" oncontextmenu="event.preventDefault();copySymbol(${jsArg(i.sym)})">${esc(i.sym)}</span>${i.inSpot?'<span class="badge" style="background:rgba(34,197,94,.12);color:var(--green);font-size:9px;padding:1px 5px;border-radius:3px;margin-left:4px">Spot</span>':''}</td><td class="n">$${fP(i.px)}</td><td class="n ${cls(i.chg)}">${fC(i.chg)}</td><td class="n">$${fV(i.vol)}</td><td class="n">${i.mcap>0?'$'+fV(i.mcap):'--'}</td><td class="n" style="${i.turn!=null&&i.turn>1?'color:var(--orange)':''}">${turn}</td><td>${badges}</td></tr>`;
  }
  h+='</tbody></table>';
  if(items.length>30)h+=`<div style="padding:6px 10px;font-size:10px;color:var(--text3)">... 还有 ${items.length-30} 个</div>`;
  el.innerHTML=h;
}
function sortAp(col){if(apSort.col===col)apSort.dir*=-1;else{apSort.col=col;apSort.dir=col==='sym'?1:-1;}renderAlphaPending();}
