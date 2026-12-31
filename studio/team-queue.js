'use strict';
const {hash,ensure}=require('./config');

// Running work keeps its slot until it actually settles, even after abort.
function gate(width){
 const active=new Set(),waiting=[];
 function pump(){
  while(active.size<width){
   const index=waiting.findIndex(w=>!active.has(w.actor));
   if(index<0)return;
   const [w]=waiting.splice(index,1);
   w.signal?.removeEventListener('abort',w.abort);
   active.add(w.actor);
   w.resolve(()=>{active.delete(w.actor);pump();});
  }
 }
 function enter(actor,signal,priority=false){
  signal?.throwIfAborted();
  return new Promise((resolve,reject)=>{
   const w={actor,signal,priority,resolve,reject};
   w.abort=()=>{waiting.splice(waiting.indexOf(w),1);reject(signal.reason);pump();};
   signal?.addEventListener('abort',w.abort,{once:true});
   const i=priority?waiting.findIndex(row=>!row.priority):-1;
   waiting.splice(i<0?waiting.length:i,0,w);pump();
  });
 }
 function cancelWaiting(code){
  for(const w of waiting.splice(0)){
   w.signal?.removeEventListener('abort',w.abort);
   w.reject(Object.assign(Error(code),{code}));
  }
 }
 return {active,waiting,enter,cancelWaiting};
}

function createTeamQueue({cfg,db,now=Date.now}){
 const {concurrency=2,perPersonQueue=3,maxQueue=12,dailyCalls=Infinity,teamDailyCalls=Infinity}=cfg.teamLimits||cfg.team||{};
 ensure([1,2].includes(concurrency)&&[perPersonQueue,maxQueue,dailyCalls,teamDailyCalls].every(v=>v===Infinity||Number.isSafeInteger(v)&&v>=0),'INVALID');
 const jobs=gate(concurrency),renders=gate(1);
 const actor=c=>hash(c.space,c.actor);
 // Feishu open_id is app-scoped and survives re-pairing. Only usage follows it.
 const usageKey=c=>hash('team-usage',c.actor);
 const date=()=>new Date(now()+8*3600000).toISOString().slice(0,10);
 const normalize=text=>typeof text==='string'?text.normalize('NFKC').replace(/[\s\p{Cf}]/gu,''):'';
 const isCommand=text=>['团队用量','暂停团队','恢复团队','排队状态'].includes(normalize(text))||normalize(text).startsWith('团队限额');
 const limits=s=>s.limits??{dailyCalls,teamDailyCalls};

 // The trusted personal directory owns the aggregate. Never copy group context,
 // content or raw member IDs into private storage.
 async function stats(action,c,usage){
  const dir=cfg.directory.find(d=>d.space==='private'&&d.tenant==='personal');
  ensure(dir&&cfg.mode==='personal','DENIED');
  const owner={tenant:dir.tenant,space:dir.space,actor:'owner',chat:'private',chatType:'p2p',privateChat:true,
   project:'',roles:dir.members.owner,audience:['owner'],aclRev:dir.aclRev,task:'team-usage'};
  return db.transaction(owner,async tx=>{
   const old=await tx.get(owner,'team-usage','summary');
   const day=date();
   const s=old?.value?.day===day?old.value:{day,paused:old?.value?.paused||false,limits:old?.value?.limits??null,calls:0,tokens:0,people:{}};
   if(action==='read')return s;
   if(action==='limits')s.limits=usage;
   else if(action==='暂停团队'||action==='恢复团队')s.paused=action==='暂停团队';
   else {
     const key=usageKey(c),member=s.people[key]??={calls:0,tokens:0};
    if(action==='after'){
     const tokens=usage?.total_tokens;
     if(!Number.isSafeInteger(tokens)||tokens<=0)return;
     member.tokens+=tokens;s.tokens+=tokens;
    }else{
     c.signal?.throwIfAborted();
     ensure(!s.paused,'TEAM_PAUSED');
     const cap=limits(s);
     ensure(member.calls<cap.dailyCalls&&s.calls<cap.teamDailyCalls,'TEAM_LIMIT');
     if(action==='check')return;
     // Charge each attempt before dispatch. A timeout may already have been billed.
     member.calls++;s.calls++;
    }
   }
   await tx.put(owner,'team-usage','summary',s,{scope:'private',ifRev:old?.rev||0});
   return s;
  });
 }
 async function command(c,text){
  if(!isCommand(text))return null;
  const raw=text.normalize('NFKC').trim();
  text=normalize(text);
  if(text==='排队状态'){
   if(!c.team)return '请在已启用的团队群查询本人排队状态。';
   const key=actor(c),index=jobs.waiting.findIndex(w=>w.actor===key);
   return (jobs.active.has(key)?'你的任务正在处理。':index<0?'你当前没有排队任务。':'')+
    (index>=0?`你的任务当前排在第 ${index+1} 位，普通咨询优先。`:'');
  }
  if(c.team||!c.privateChat||c.tenant!=='personal'||c.space!=='private'||c.chat!=='private'||c.actor!=='owner'||!c.roles?.includes('owner'))return '仅限管理员在本人私聊中操作。';
  const cap=n=>n===Infinity?'不限':n;
  if(text.startsWith('团队限额')){
   const match=/^团队限额\s*:?\s*每人\s*(\d{1,16})\s*,?\s*全群\s*(\d{1,16})$/.exec(raw);
   const reset=text==='团队限额恢复默认';
   if(!reset&&(!match||!match.slice(1).every(n=>Number.isSafeInteger(Number(n)))))return '请发“团队限额 每人 20 全群 100”或“团队限额 恢复默认”。次数需为非负整数，0 表示停用。';
   const next=reset?null:{dailyCalls:Number(match[1]),teamDailyCalls:Number(match[2])};
   const current=limits(await stats('limits',c,next));
   return `团队每日限额已${reset?'恢复默认':'更新'}，每人 ${cap(current.dailyCalls)} 次，全群 ${cap(current.teamDailyCalls)} 次。今日已用次数保留，私聊不受影响。`;
  }
  if(text!=='团队用量'){
   await stats(text);
   if(text==='暂停团队')jobs.cancelWaiting('TEAM_PAUSED');
   return text==='暂停团队'?'已暂停团队新任务和后续模型调用，已发出的请求可能继续完成。':'已恢复团队任务。';
  }
  const s=await stats('read'),current=limits(s);
  return [`团队${s.paused?'已暂停':'运行中'}，处理中 ${jobs.active.size}，排队 ${jobs.waiting.length}。`,
   `${s.day}（北京时间）模型请求 ${s.calls}/${cap(current.teamDailyCalls)} 次，已回报 ${s.tokens} tokens，每人上限 ${cap(current.dailyCalls)} 次。`,
   ...Object.entries(s.people).map(([key,v])=>`${key.slice(0,8)}  ${v.calls} 次，${v.tokens} tokens`)].join('\n');
 }
 async function run(c,text,notice,work){
  if(!c.team)return work();
  const key=actor(c),{active,waiting}=jobs;
  let release,seq=0;
  const tell=msg=>notice(msg,++seq);
  try{
   await stats('check',c);
   const blocked=active.size>=concurrency||active.has(key);
   if(blocked&&(waiting.length>=maxQueue||waiting.filter(w=>w.actor===key).length>=perPersonQueue)){
    await tell('排队已满，请稍后再试。');return;
   }
   const ordinary=!/渲染|制图|出图|画一|生成|绘制|改图|重做|做.{0,10}(稿|海报|图|设计)|排版|导出|设计一/.test(text);
   const slot=jobs.enter(key,c.signal,ordinary);
   if(blocked){
    const position=waiting.findIndex(w=>w.actor===key)+1;
    // Keep cancellation responsive even if the queue receipt is still in flight.
    const receipt=Promise.resolve().then(()=>tell(`已排队，你的首个待办当前在第 ${position} 位，普通咨询优先。发“排队状态”可查询。`)).catch(()=>{});
    release=await slot;await receipt;
    await stats('check',c);
   }else release=await slot;
   c.signal?.throwIfAborted();
   return await work();
  }catch(e){
   if(e.code!=='TEAM_LIMIT'&&e.code!=='TEAM_PAUSED')throw e;
   if(!c.signal?.aborted)await tell(e.code==='TEAM_PAUSED'?'团队任务已暂停。':'今日个人或团队模型调用额度已用完，北京时间零点重置。');
  }finally{release?.();}
 }
 async function render(c,work){
  if(!c.team)return work();
  const release=await renders.enter(actor(c),c.signal);
  try{c.signal?.throwIfAborted();return await work();}finally{release();}
 }
 return {run,render,command,isCommand,before:c=>c.team?stats('before',c):undefined,after:(c,usage)=>c.team?stats('after',c,usage):undefined};
}
module.exports={createTeamQueue};
