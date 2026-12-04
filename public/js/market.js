// market.js — 市场 tab：宏观条、Alpha / 交叉 / 资金费表格、放量不涨、代币化股票、韩所上币、OI / 净流入 / 热门、气泡图
// 首页脚本按板块拆成多个文件，全部是共享全局作用域的普通脚本；加载顺序见 index.html。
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
