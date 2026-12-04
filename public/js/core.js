// core.js — 配置、全局状态、工具函数、语言与界面偏好、tab 切换、数据拉取（refreshAll）
// 首页脚本按板块拆成多个文件，全部是共享全局作用域的普通脚本；加载顺序见 index.html。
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
