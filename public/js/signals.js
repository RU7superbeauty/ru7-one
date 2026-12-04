// signals.js — 信号 tab：汇总条与各信号卡片、大户动向、链上资金流
// 首页脚本按板块拆成多个文件，全部是共享全局作用域的普通脚本；加载顺序见 index.html。
// ═══ Signal Tab ═══
function renderAllSignals(){try{renderSignalOverview();}catch(e){console.error('[overview]',e);}try{renderDigest();}catch(e){console.error('[digest]',e);}try{renderSTier();}catch(e){console.error('[stier]',e);}try{renderBtPerf();}catch(e){console.error('[perf]',e);}try{renderPicks();}catch(e){console.error('[picks]',e);}try{renderMmAlerts();}catch(e){console.error('[mm]',e);}try{renderFutures();}catch(e){console.error('[futures]',e);}try{renderAlphaAlert();}catch(e){console.error('[alpha]',e);}try{renderSquareSentiment();}catch(e){console.error('[square]',e);}try{renderGrid();}catch(e){console.error('[grid]',e);}try{renderWhale();}catch(e){console.error('[whale]',e);}try{renderOnchain();}catch(e){console.error('[onchain]',e);}try{renderAster();}catch(e){console.error('[aster]',e);}if(_sigNotConfigured){try{renderSigNotConfigured();}catch(e){console.error('[sig-nc]',e);}}}
// 信号页共用的质量口径（汇总条与卡片必须一致）
const _pickStopPct=p=>(p&&p.stop&&p.price)?Math.abs(p.stop-p.price)/p.price*100:0;
const _pickOk=p=>(p?.activeFactors||0)>=2&&_pickStopPct(p)>=1;           // Trade Picks：因子≥2 且止损≥1%
const _alphaReal=t=>(+t?.vol||0)>=5e4&&((+t?.mcap||0)>=1e6||(+t?.vol||0)>=5e5); // Alpha 异动：先要求 24h 成交 ≥$50K（没成交的涨跌幅是噪音），再看市值 / 成交额
// 信号后端不区分代币化股票 / 商品永续（SOXS、NVDA…），那套做市商 / 极端行情逻辑只对加密标的成立 → 展示前统一剔掉
const _noRWA=a=>(a||[]).filter(x=>!isRWA(x?.symbol||x?.coin||x?.sym||''));
// 做市商预警：同一个币同时挂「吸筹 / 拉盘」和「出货 / 砸盘」类标签 = 方向自相矛盾，单独标出来，不当成明确的多或空
const _mmConflict=a=>{const t=(a?.signals||[]).join(' ');return /吸筹|拉盘|建仓/.test(t)&&/出货|砸盘|派发/.test(t);};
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
  const pAll=_noRWA(sigData.picks?.latest?.picks);const p=pAll.filter(_pickOk);let longs=0,shorts=0;for(const x of p){if(x.direction==='LONG'||(x.compositeScore>=68))longs++;else shorts++;}
  const stier=_noRWA(sigData.stier?.signals).length;const mm=_noRWA(sigData.mm?.alerts).length;const grid=sigData.grid?.top15?.length||0;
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
  const raw=sigData.stier;const el=document.getElementById('sig-stier');if(!el)return;
  const data=raw?{...raw,signals:_noRWA(raw.signals)}:raw;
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
  let picks=_noRWA(data.latest.picks);let isFallback=false;
  // 质量闸门：只有 1 个因子（多半是热门榜排名）或止损贴着现价（<1%）的候选没有交易含义 → 收进候选池
  const _stopPct=_pickStopPct,_qualified=_pickOk;
  const poolAll=picks;picks=poolAll.filter(_qualified);const pooled=poolAll.filter(p=>!_qualified(p));
  if(!picks.length&&data.previous?.picks?.length){picks=data.previous.picks;isFallback=true;}
  if(!picks.length){
    const regime=typeof data.latest.regime==='string'?data.latest.regime:''; // regime 现在是阈值对象 {bullMin,bearMax}，只有字符串才当情绪标签展示
    const regimeCl=regime&&(regime.includes('恐惧')||regime.includes('极度'))?'rgba(239,68,68,.1);color:var(--red)':regime&&regime.includes('贪婪')?'rgba(34,197,94,.1);color:var(--green)':'rgba(234,179,8,.1);color:var(--yellow)';
    el.innerHTML=`<div class="sc-empty">${regime?'<span class="sc-pill" style="background:'+regimeCl+'">'+esc(regime)+'</span> ':''}最近无符合条件的交易信号</div>`;return;
  }
  const isDashOnly=!isFallback&&data.latest.tgSent===false;
  let h='';
  if(typeof data.latest.regime==='string'&&data.latest.regime){const r=data.latest.regime;const rc=r.includes('恐惧')||r.includes('极度')?'rgba(239,68,68,.1);color:var(--red)':r.includes('贪婪')?'rgba(34,197,94,.1);color:var(--green)':'rgba(234,179,8,.1);color:var(--yellow)';h+=`<div style="margin-bottom:8px"><span class="sc-pill" style="background:${rc}">${esc(r)}</span></div>`;}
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
  data.alerts=_noRWA(data.alerts);
  const longs=[],shorts=[];let conflicts=0;
  for(const a of data.alerts){if(_mmConflict(a)){conflicts++;continue;}if(a.direction==='空')shorts.push(a);else longs.push(a);}
  let h=`<div style="display:flex;gap:8px;margin-bottom:6px"><span style="font-size:13px;font-weight:900;color:var(--green)">↑${longs.length}</span><span style="font-size:13px;font-weight:900;color:var(--red)">↓${shorts.length}</span>${conflicts?`<span style="font-size:11px;font-weight:800;color:var(--yellow)" title="同一个币同时出现吸筹/拉盘类与出货/砸盘类标签，方向不明确">⚠${conflicts}</span>`:''}<span style="font-size:10px;color:var(--text3);align-self:center">共${data.alerts.length}个异动</span></div>`;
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
    h+=`<div class="sc-row">${_mmConflict(a)?'<span class="dir" style="background:rgba(234,179,8,.14);color:var(--yellow)" title="同一个币同时出现吸筹/拉盘类与出货/砸盘类标签，方向不明确">矛盾</span>':`<span class="dir ${dirCl}">${a.direction==='空'?'空':'多'}</span>`}<span class="sym" onclick="openTV(${jsArg(a.symbol)})" style="cursor:pointer">${esc(a.symbol)}</span><span style="font-size:9px;font-weight:700;color:${tierColor[a.tier]}">${esc(a.tier)}</span><span style="color:var(--text2)">${price}</span><span style="margin-left:auto;font-size:10px;color:var(--text3)">${a.maxScore}分</span></div>`;
  }
  if(data.alerts.length>showN)h+=`<div class="sc-expand" onclick="toggleDetail('mm-detail')">展开 B/C 级 ${data.alerts.length-showN} 个（低置信）▾</div>`;
  h+=`<div class="sc-detail" id="mm-detail">`;
  for(const a of data.alerts.slice(showN)){
    const dirCl=a.direction==='空'?'bear':'bull';const price=typeof a.latestPrice==='number'?(a.latestPrice<1?'$'+a.latestPrice.toFixed(4):'$'+a.latestPrice.toFixed(2)):'';
    h+=`<div class="sc-row">${_mmConflict(a)?'<span class="dir" style="background:rgba(234,179,8,.14);color:var(--yellow)" title="同一个币同时出现吸筹/拉盘类与出货/砸盘类标签，方向不明确">矛盾</span>':`<span class="dir ${dirCl}">${a.direction==='空'?'空':'多'}</span>`}<span class="sym" onclick="openTV(${jsArg(a.symbol)})" style="cursor:pointer">${esc(a.symbol)}</span><span style="font-size:9px;font-weight:700;color:${tierColor[a.tier]}">${esc(a.tier)}</span><span style="color:var(--text2)">${price}</span><span style="margin-left:auto;font-size:10px;color:var(--text3)">${a.maxScore}分</span></div>`;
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
  // 剔除灰尘盘：24h 成交 <$50K，或者市值 <$1M 且成交 <$500K 的涨跌幅没有参考价值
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
