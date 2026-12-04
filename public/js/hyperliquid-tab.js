// hyperliquid-tab.js — Hyperliquid tab：行情、XYZ 股票/商品、成交、巨鲸、爆仓热力
// 首页脚本按板块拆成多个文件，全部是共享全局作用域的普通脚本；加载顺序见 index.html。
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
