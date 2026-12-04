// chat.js — AI 对话：邀请码门禁、每日额度、发送与渲染
// 首页脚本按板块拆成多个文件，全部是共享全局作用域的普通脚本；加载顺序见 index.html。
// ═══ Chat Gate & Quota ═══
// Invite code validated server-side via /api/bot1/verify-invite (hashed, rotatable).
const CHAT_DAILY=20,CHAT_BONUS=0;
function chatDay(){return new Date(Date.now()+8*3600000).toISOString().slice(0,10);}
function getChatQuota(){
  const d=chatDay(),stored=JSON.parse(localStorage.getItem('ru7_chat')||'{}');
  if(stored.day!==d){stored.day=d;stored.used=0;stored.bonus=false;localStorage.setItem('ru7_chat',JSON.stringify(stored));}
  return stored;
}
function chatRemaining(){const q=getChatQuota();const max=CHAT_DAILY+(q.bonus?CHAT_BONUS:0);return Math.max(0,max-q.used);}
function useChatQuota(){const q=getChatQuota();q.used++;localStorage.setItem('ru7_chat',JSON.stringify(q));updateQuotaUI();}
function updateQuotaUI(serverRem){
  const q=getChatQuota(),max=CHAT_DAILY+(q.bonus?CHAT_BONUS:0);
  const rem=serverRem!=null?serverRem:Math.max(0,max-q.used);
  const pct=max>0?(rem/max*100):0;
  document.getElementById('cqText').textContent=`${rem}/${max}`;
  document.getElementById('cqFill').style.width=pct+'%';
  document.getElementById('cqFill').style.background=rem<=3?'var(--red)':rem<=6?'var(--yellow)':'var(--mint)';
  const btn=document.querySelector('.cq-btn');
  if(btn)btn.style.display=q.bonus?'none':'';
}
function isChatUnlocked(){return localStorage.getItem('ru7_chat_code')==='ok';}
function getChatInviteCode(){
  const saved=(localStorage.getItem('ru7_chat_invite_code')||'').trim();
  if(saved)return saved;
  const el=document.getElementById('gateCode');
  return el&&el.value?el.value.trim():'';
}
async function unlockChat(){
  const inputEl=document.getElementById('gateCode');
  const errEl=document.getElementById('gateErr');
  const btn=document.querySelector('.gate-btn');
  const code=(inputEl?.value||'').trim();
  if(!code){errEl.textContent='请输入邀请码';return;}
  errEl.textContent='';
  if(btn){btn.disabled=true;btn.textContent='验证中...';}
  try{
    const res=await fetch('/api/bot1/verify-invite',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({code}),signal:AbortSignal.timeout(15000)});
    const data=await res.json().catch(()=>({}));
    if(res.ok&&data.ok){
      localStorage.setItem('ru7_chat_code','ok');
      localStorage.setItem('ru7_chat_invite_code',code);
      document.getElementById('chatGate').style.display='none';
      updateQuotaUI();
    }else{
      // 区分「码不对」和「校验服务挂了」—— 以前接口 404 也照样显示「邀请码错误」，
      // 排查时会被误导成码的问题
      if(res.status===403||res.status===400)errEl.textContent=data.error||'邀请码错误，请重试';
      else errEl.textContent=`邀请码服务暂时不可用（${res.status}），请稍后再试`;
      inputEl.select();
      localStorage.removeItem('ru7_chat_code');
      localStorage.removeItem('ru7_chat_invite_code');
    }
  }catch(err){
    errEl.textContent='网络错误，请稍后再试';
  }finally{
    if(btn){btn.disabled=false;btn.textContent='解锁';}
  }
}
// 对话后端同样不在本仓库：GET /api/bot1/chat 返回 { configured }。没配时门禁改成说明，不再让人白输邀请码。
let _chatConfigured=null;
async function probeChatBackend(){
  if(_chatConfigured!==null)return _chatConfigured;
  try{const r=await fetch('/api/bot1/chat',{signal:AbortSignal.timeout(8000)});const j=await r.json();_chatConfigured=j.configured!==false;}catch{_chatConfigured=true;}
  if(_chatConfigured===false){
    const gate=document.getElementById('chatGate'),box=gate&&gate.querySelector('.gate-box');
    if(box){gate.style.display='';box.innerHTML='<h3>RU7 AI Chat</h3><p>AI 对话未配置</p><p>需自行部署对话后端，并设置环境变量 SIGNALS_WORKER_URL</p>';}
  }
  return _chatConfigured;
}
function checkChatGate(){
  probeChatBackend();
  if(_chatConfigured===false)return;
  if(isChatUnlocked()){document.getElementById('chatGate').style.display='none';updateQuotaUI();}
}
function twitterBonus(){
  const chatPath=_withLangPrefix('/',uiLang)+'#chat';
  const text=encodeURIComponent('RU7 Dashboard — 加密市场数据 + AI 对话，免费试用\n'+location.origin+chatPath);
  const url=`https://x.com/intent/tweet?text=${text}`;
  window.open(url,'_blank','width=600,height=400');
  // Grant bonus after share intent opened
  const q=getChatQuota();q.bonus=true;localStorage.setItem('ru7_chat',JSON.stringify(q));
  updateQuotaUI();
  addChatMsg('system',`已解锁额外 ${CHAT_BONUS} 条对话额度，感谢分享！`);
}

// Chat
function addChatMsg(role,text,meta){const el=document.createElement('div');el.className=`cm ${role}`;el.textContent=text;if(meta){const m=document.createElement('div');m.className='mm2';m.textContent=meta;el.appendChild(m);}document.getElementById('chatMessages').appendChild(el);el.scrollIntoView({behavior:'smooth'});}
async function sendChat(){
  if(!isChatUnlocked()){document.getElementById('chatGate').style.display='';return;}
  const inviteCode=getChatInviteCode();if(!inviteCode){document.getElementById('chatGate').style.display='';addChatMsg('system','请先输入邀请码');return;}
  if(chatRemaining()<=0){addChatMsg('system','今日对话额度已用完，分享推特可获得额外 +10 条');return;}
  const input=document.getElementById('chatInput');const msg=input.value.trim();if(!msg||chatBusy)return;chatBusy=true;document.getElementById('chatSend').disabled=true;input.value='';addChatMsg('user',msg);chatHistory.push({role:'user',content:msg});useChatQuota();const typ=document.createElement('div');typ.className='cm bot';typ.textContent='思考中...';typ.id='typing';document.getElementById('chatMessages').appendChild(typ);typ.scrollIntoView({behavior:'smooth'});
  const outMsg=isEN()?msg+' (Please answer in English.)':msg;
  try{const res=await fetch('/api/bot1/chat',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({message:outMsg,history:chatHistory.slice(-10),inviteCode,lang:isEN()?'en':'zh'}),signal:AbortSignal.timeout(35000)});typ.remove();const data=await res.json();
  if(res.status===429){addChatMsg('system',data.error||'今日额度已用完');updateQuotaUI(0);}
  else if(data.response){chatHistory.push({role:'assistant',content:data.response});addChatMsg('bot',data.response,`${data.model}${data.processingMs!=null?' | '+(data.processingMs/1000).toFixed(1)+'s':''}${data.marketData?' | 含市场数据':''}`);if(data.remaining!=null)updateQuotaUI(data.remaining);}
  else{addChatMsg('system',data.error||'请求失败');}}catch(err){typ?.remove();addChatMsg('system',`请求失败: ${err.message}`);}
  chatBusy=false;document.getElementById('chatSend').disabled=false;}
const QUICK_EN={'BTC 现在怎么看？':'How does BTC look right now?','今日宏观面如何？':'How is the macro picture today?','哪些币资金费率异常？':'Which coins have extreme funding rates?','Alpha 有什么值得关注的？':'Anything worth watching on Binance Alpha?','做市商操盘模式怎么看？':'What do the market-maker patterns look like?'};
function quickChat(msg){const m=isEN()?(QUICK_EN[msg]||msg):msg;document.getElementById('chatInput').value=m;sendChat();}
function clearChat(){chatHistory=[];document.getElementById('chatMessages').innerHTML='<div class="cm system">输入消息开始对话</div>';}
function chatKeydown(e){if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();sendChat();}}
