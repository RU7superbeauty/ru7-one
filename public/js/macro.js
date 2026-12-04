// macro.js — 宏观 tab：市场状态、美股、实时预警
// 首页脚本按板块拆成多个文件，全部是共享全局作用域的普通脚本；加载顺序见 index.html。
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
