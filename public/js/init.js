// init.js — 启动入口：恢复界面偏好、首轮拉取、定时刷新。必须最后加载——它会调用前面所有文件里的函数
// 首页脚本按板块拆成多个文件，全部是共享全局作用域的普通脚本；加载顺序见 index.html。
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
