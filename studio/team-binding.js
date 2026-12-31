'use strict';
const {randomBytes}=require('node:crypto');
const {hash,ensure}=require('./config');
const pending=new WeakMap();
const userId=id=>typeof id==='string'&&/^ou_[a-zA-Z0-9_-]{1,120}$/.test(id);
const label=s=>typeof s==='string'&&s.trim()&&s.length<=128&&!/[\p{Cc}\p{Cf}<>]/u.test(s);
const ownerContext={tenant:'personal',space:'private',actor:'owner',roles:['owner'],chat:'private',chatType:'p2p',audience:['owner'],aclRev:1};
const read=db=>db.get(ownerContext,'teamBinding','current');
const write=(db,row,value)=>db.put(ownerContext,'teamBinding','current',value,{scope:'private',ifRev:row?.rev??0});
function install(cfg,d,botId){
 cfg.directory=cfg.directory.filter(x=>!x.team);
 if(d){cfg.directory.push(d);cfg.team={...cfg.teamLimits,botId};}else delete cfg.team;
}
async function init({cfg,db,transport}){
 if(cfg.mode!=='personal')return;
 pending.delete(cfg);install(cfg);
 const ref=(await read(db))?.value;
 if(!ref?.space||ref.owner!==cfg.owner)return;
 const d=await db.directory({tenant:'team',space:ref.space});
 if(!d?.team||!Object.keys(d.chats).length)return;
 // Group permissions may be unavailable. Keep the existing private gateway usable.
 try{if(userId(ref.botId)&&await transport.botId()===ref.botId)install(cfg,d,ref.botId);}catch{}
}
function active(cfg,c){
 if(!c?.team)return false;
 const d=cfg.directory.find(x=>x.team&&x.space===c.space&&x.tenant===c.tenant);
 return !!(cfg.team?.botId&&d&&d.aclRev===c.aclRev&&d.chats[c.chat]?.includes(c.actor)&&(!cfg.verifyOwner||cfg.verifyOwner()));
}
function mention(cfg,m,text){
 const bot=cfg.team?.botId;
 if(userId(bot)&&Array.isArray(m?.mentions))for(const x of m.mentions){
  if(x?.id?.open_id!==bot||typeof x.key!=='string'||!/^@_user_\d+$/.test(x.key))continue;
  const token=new RegExp(x.key+'(?![a-zA-Z0-9_])','g');
  if(token.test(text))return {mentioned:true,text:text.replace(token,'').trim()};
 }
 return {mentioned:false,text};
}
// A candidate is volatile. Do not inspect group message contents or reply to it.
function capture(cfg,event){
 const p=pending.get(cfg),s=event?.sender,m=event?.message;
 if(!p||p.until<=Date.now()||Number(m?.create_time)<p.started||s?.sender_type!=='user'||s.sender_id?.open_id!==p.owner||
   (s.tenant_key||event.tenant_key)!==p.tenant||m?.chat_type!=='group'||!/^oc_[A-Za-z0-9_-]{1,120}$/.test(m.chat_id)||
   !Array.isArray(m.mentions)||!m.mentions.some(x=>x?.id?.open_id===p.botId))return false;
 if(!p.chat)p.chat=m.chat_id;
 return true;
}
async function snapshot(transport,p){
 const {name,members}=await transport.groupInfo({rawChat:p.chat});
 ensure(label(name)&&Array.isArray(members)&&members.every(x=>userId(x.id)&&x.id!==p.botId&&label(x.name)));
 const ids=members.map(x=>x.id).sort();ensure(ids.includes(p.owner)&&new Set(ids).size===ids.length);
 const names=new Map(members.map(x=>[x.id,x.name]));
 const list=ids.map(id=>`${names.get(id)} (${hash(id).slice(0,8)})`).join('、');
 ensure(Buffer.byteLength(list)<12000);
 return {ids,list,name,digest:hash(p.chat,name,ids,list)};
}
async function command({cfg,db,transport,c,event,text,now=Date.now}){
 if(cfg.mode!=='personal'||!c.privateChat||typeof text!=='string'||!/^(?:配对测试群|查看测试群|确认测试群|撤销测试群|开启群讨论|关闭群讨论)/.test(text))return null;
 const s=event?.sender,m=event?.message,owner=s?.sender_id?.open_id,tenant=s?.tenant_key||event?.tenant_key;
 ensure(c.actor==='owner'&&m?.chat_type==='p2p'&&s?.sender_type==='user'&&userId(owner)&&hash(m.chat_id,owner)===cfg.owner&&(!cfg.verifyOwner||cfg.verifyOwner()));
 await db.authorize(c);
 const row=await read(db),ref=row?.value;
 if(text==='撤销测试群'){
  pending.delete(cfg);install(cfg);
  if(ref?.space){
   const old=await db.directory({tenant:'team',space:ref.space});
   if(old&&Object.keys(old.chats).length)await db.configureSpace({...old,aclRev:old.aclRev+1,chats:{},members:{},discussion:false});
   await write(db,row,{});
  }
  return '测试群授权与待确认配对已撤销。';
 }
 if(ref?.space){
  const d=cfg.directory.find(x=>x.team&&x.space===ref.space);
  if(!d)return '测试群当前不可用，可发「撤销测试群」后重新配对。';
  if(text==='开启群讨论 已告知全员'||text==='关闭群讨论'){
   const discussion=text==='开启群讨论 已告知全员';
   if(d.discussion!==discussion){
     const next={...d,discussion,discussionAt:discussion?Math.max(now(),Number(m.create_time)||0):0,aclRev:d.aclRev+1};
    await db.configureSpace(next);install(cfg,next,ref.botId);
   }
   return discussion?'群讨论已开启。':'群讨论已关闭，仅响应 @。';
  }
  return `已绑定一个测试群，${d.discussion?'群讨论已开启':'仅响应 @'}。告知全员后可发「开启群讨论 已告知全员」，也可发「关闭群讨论」或「撤销测试群」。`;
 }
 try{
  if(text==='配对测试群'){
   pending.delete(cfg);const botId=await transport.botId();ensure(userId(botId)&&botId!==owner&&typeof tenant==='string'&&tenant.length);
   pending.set(cfg,{botId,owner,tenant,started:Number(m.create_time),until:Date.now()+300000});
   return '请在 5 分钟内亲自在指定测试群 @我，再回本私聊发「查看测试群」。确认前群内不回复。';
  }
  const p=pending.get(cfg);
  if(!p||p.until<=Date.now()||p.owner!==owner||p.tenant!==tenant)return '请先发「配对测试群」。';
  if(!p.chat)return '尚未识别到你在群里 @我，请稍后再发「查看测试群」。';
  if(text!=='查看测试群'&&(!p.code||text!==`确认测试群 ${p.code}`))return '请发「查看测试群」核对名单和确认码。';
  const info=await snapshot(transport,p);
  ensure(pending.get(cfg)===p&&Date.now()<p.until);
  if(text==='查看测试群'){
   p.digest=info.digest;p.code=randomBytes(4).toString('hex');
   return `测试群「${info.name}」 (${hash(p.chat).slice(0,8)}) 共 ${info.ids.length} 人。\n${info.list}\n上述全员将获群内使用权限。核对后请发「确认测试群 ${p.code}」。默认仅响应 @，人员变动后需重新配对。`;
  }
  pending.delete(cfg);
  if(p.digest!==info.digest)return '群或成员有变化，未授权，请重新配对。';
  ensure(await transport.botId()===p.botId&&Date.now()<p.until&&(!cfg.verifyOwner||cfg.verifyOwner()));
   const d={team:true,tenant:'team',sourceTenant:tenant,space:randomBytes(16).toString('hex'),pairedAt:Math.max(now(),Number(m.create_time)||0),discussion:false,aclRev:1,
   members:Object.fromEntries(info.ids.map(id=>[id,id===owner?['owner','editor']:['editor']])),chats:{[p.chat]:info.ids}};
  await db.configureSpace(d);
  await write(db,row,{space:d.space,owner:cfg.owner,botId:p.botId});
  install(cfg,d,p.botId);return '测试群已授权，仅响应 @。可随时在本私聊发「撤销测试群」。';
 }catch{return '未完成配对，请核对机器人身份和群信息、成员读取权限后重试。';}
}
module.exports={init,active,mention,capture,command};
