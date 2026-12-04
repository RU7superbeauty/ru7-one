// extras.js — Alpha 树图、Coinglass 板块、BTC ETF 资金流、韩国溢价、计算器工具、顶栏「全部页面」菜单
// 首页脚本按板块拆成多个文件，全部是共享全局作用域的普通脚本；加载顺序见 index.html。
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
