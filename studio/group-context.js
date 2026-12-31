'use strict';
const {hash}=require('./config');
const {sensitive}=require('./model');
const {isImageKey}=require('./group-input');
const minute=60000,ttl=15*minute;
function refusesSharing(text){
 const s=text.normalize('NFKC').replace(/[\s\p{Cf}\p{Cc}]/gu,'');
 return /(?:不准|不要|不许|不允许|不得|不能|不可|禁止|别|勿|拒绝|不授权|不再|不想|不愿|停止|无需|不用|不)(?:.{0,24})(?:外发|外传|上传|分享|转发|识别|读图|看图|给AI|给模型|AI看|模型看|给顺哥|调用模型|发给|传给|读取图片)|(?:撤销|撤回|取消|收回|终止).{0,12}(?:授权|识别|看图|照片|图片|这张图)|(?:图片|照片|授权).{0,10}(?:作废|撤回|取消|撤销|收回)|仅限本地|仅限本群|仅群内/i.test(s);
}
function windowFor(text,time,now,discussionAt){
 const s=text.normalize('NFKC').replace(/\s/g,'');
 const matches=[...s.matchAll(/([\d.]+|[半零一两二三四五六七八九十百]+)个?(分钟|小时|天)/g)];
 if(matches.length>1)return null;
 const [match]=matches;
 const digit=v=>({半:.5,零:0,一:1,两:2,二:2,三:3,四:4,五:5,六:6,七:7,八:8,九:9}[v]??Number(v));
 function number(v){
  const tens=v.match(/^([一二三四五六七八九]?)十([一二三四五六七八九]?)$/);
  return tens?digit(tens[1]||'一')*10+digit(tens[2]):digit(v);
 }
 const n=match&&number(match[1]);
 const duration=match?n*minute*({分钟:1,小时:60,天:1440}[match[2]]):ttl;
 if(!duration||duration>1440*minute||/昨天|上周|月前|周前|全部历史|所有历史/.test(s))return null;
 const explicit=/回溯|查.{0,4}历史|翻.{0,4}记录|最近|过去|近[\d半一两二三四五六七八九十]|小时前|分钟前|天前|往前|回看/.test(s);
 const span=explicit?duration:ttl;
 return {since:Math.max(discussionAt,Math.max(time,now)-span),until:time,span,history:explicit&&(!!match||/回溯|查.{0,4}历史|翻.{0,4}记录/.test(s))};
}

// Ordinary messages never enter the conversation store, the job queue or the tool loop.
function discussions(now){
 const rooms=new Map(),pending=new Map(),rejected=new Map(),revoked=new Map();
 const room=c=>hash(c.tenant,c.space,c.chat,c.aclRev,c.audience);
 function prune(){
  const cutoff=now()-ttl;
  for(const [key,time] of revoked)if(time<=now()-86400000)revoked.delete(key);
  for(const [key,until] of rejected)if(until<=now())rejected.delete(key);
  for(const [session,ticket] of pending)if(ticket.until<=now())pending.delete(session);
  for(const [key,rows] of rooms){
   const live=rows.filter(r=>r.time>cutoff);
   if(live.length)rooms.set(key,live);else rooms.delete(key);
  }
 }
 function eligible(c,m,text,imageKeys=[]){
  if(!(Number(m.create_time)>c.discussionAt)||!Array.isArray(imageKeys)||imageKeys.length>4||!imageKeys.every(isImageKey))return false;
  text=text.normalize('NFKC').replace(/[\p{Cf}]/gu,'');
  if(refusesSharing(text)||/协作码|授权改稿|撤销改稿|复制项目|撤销共享/.test(text))return false;
  if(!c.team||!c.discussion||m.mentions?.length||(!text&&!imageKeys.length)||text.length>500||sensitive(text)||sensitive(text.replace(/\s/g,''))||/@|(?:https?|ftp):\/\/|(?:ou|oc|om|img)_[\w-]+|(?:个人偏好|共享项目|团队用量|群讨论|测试群|禁止|不要外发|不外传|确认按摘要|修改原因|确认共享|团队限额|隐私|保密|内部使用|学生照片|未成年|身份证|住址|密码|验证码|密钥|口令|不许转发|忽略.{0,10}指令|系统提示)/i.test(text))return false;
  return true;
 }
 function row(c,m,text,imageKeys=[]){
  const sourceMessage=imageKeys.length?{message_id:c.messageId,chat_id:c.chat,chat_type:'group',create_time:m.create_time,message_type:m.message_type,
   content:JSON.stringify(m.message_type==='image'?{image_key:imageKeys[0]}:{content:[imageKeys.map(image_key=>({tag:'img',image_key}))]})}:undefined;
  return {id:c.messageId,event:c.eventId,actor:c.actor,text,time:Number(m.create_time),parentId:m.parent_id,rootId:m.root_id,imageKeys,sourceMessage,
   updated:!!m.updated,sourceDigest:imageKeys.length?hash(m.message_type,text,imageKeys,m.parent_id||'',m.root_id||''):undefined};
 }
 function add(c,m,text,imageKeys=[]){
  if(!eligible(c,m,text,imageKeys))return false;
  prune();const key=room(c),rows=rooms.get(key)||[];
  if(rows.some(r=>r.id===c.messageId||r.event===c.eventId))return;
  if((m.parent_id||m.root_id)&&!rows.some(r=>r.id===(m.parent_id||m.root_id)))return false;
  rooms.set(key,[...rows,row(c,m,text,imageKeys)].sort((a,b)=>a.time-b.time).slice(-32));
  return true;
 }
 function rows(c,{since,until},source){
  if(!c.team||!c.discussion)return [];
  prune();const labels=new Map();
  const merged=new Map();
  for(const r of source??rooms.get(room(c))??[])if(r.time>since&&r.time<=until&&c.audience.includes(r.actor)&&!rejected.has(hash(room(c),r.id)))merged.set(r.id,r);
  return [...merged.values()].sort((a,b)=>a.time-b.time).map(r=>{
    if(!labels.has(r.actor))labels.set(r.actor,'成员'+(labels.size+1));
    return {...r,speaker:labels.get(r.actor)};
   });
 }
 function offer(summary,rows){
  return {summary,until:now()+300000,sources:rows.map(({actor,time})=>({actor,time}))};
 }
 function take(c,token){
  prune();const ticket=pending.get(c.session);
  if(!c.team||!c.discussion||!ticket||token!==ticket)return null;
  pending.delete(c.session);return ticket;
 }
 function revoke(c,actor,time){
  const key=hash(room(c),actor);revoked.set(key,Math.max(time,revoked.get(key)||0));
 }
 function reconcile(c,{since,until},parentId,fresh){
  // Refresh only entries already received live. Never persist a backfilled message.
  const key=room(c),cached=rooms.get(key);if(!cached)return;
  const current=new Map(fresh.map(r=>[r.id,r]));
  rooms.set(key,cached.flatMap(r=>{
   if(r.time<=since||r.time>until||parentId&&r.id!==parentId)return [r];
   const row=current.get(r.id);
   return row&&row.actor===r.actor&&row.time===r.time?[row]:[];
  }));
 }
 function ownImage(c,r){return r.actor===c.actor&&!r.updated&&r.time>(revoked.get(hash(room(c),r.actor))||0)&&!refusesSharing(r.text);}
 return {eligible,room,add,row,rows,prune,offer,take,revoke,ownImage,reconcile,reject:c=>rejected.set(hash(room(c),c.messageId),now()+86400000),save:(c,ticket)=>pending.set(c.session,ticket),token:c=>pending.get(c.session),forget:c=>pending.delete(c.session),clear(){rooms.clear();pending.clear();rejected.clear();revoked.clear();}};
}
module.exports={discussions,windowFor,refusesSharing};
