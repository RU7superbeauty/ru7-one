// hot.js — 综合热点 tab：今日叙事、Aster 情绪卡
// 首页脚本按板块拆成多个文件，全部是共享全局作用域的普通脚本；加载顺序见 index.html。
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

