// ui.js — 通用交互：自选、全局搜索、弹层、折叠、角标、通知、导出、迷你走势、快捷键、价格提醒、BTC WebSocket、PWA
// 首页脚本按板块拆成多个文件，全部是共享全局作用域的普通脚本；加载顺序见 index.html。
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
