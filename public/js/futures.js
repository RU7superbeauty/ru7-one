// futures.js — 合约板块：多空比、OI 与资金费率、爆仓地图、Alpha 待上合约
// 首页脚本按板块拆成多个文件，全部是共享全局作用域的普通脚本；加载顺序见 index.html。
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
