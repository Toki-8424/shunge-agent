'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {randomBytes}=require('node:crypto');
const {hash,context,teamLimits}=require('./config');
const {openStore}=require('./store');
const {createTransport}=require('./feishu');
const {init,active,mention,capture,command}=require('./team-binding');
const at={key:'@_user_1',id:{open_id:'ou_bot'}};
const event=(user='ou_a',group=false)=>({sender:{sender_type:'user',tenant_key:'t',sender_id:{open_id:user}},message:{chat_type:group?'group':'p2p',chat_id:group?'oc_g':'oc_p',mentions:group?[at]:[]}});
test('仅原私聊绑定人可配对，确认时复核名单，重载按原授权，撤销阻断旧上下文',async t=>{
 const db=await openStore({dir:'memory://',key:randomBytes(32),environment:'personal'});t.after(()=>db.close());
 const d={tenant:'personal',space:'private',aclRev:1,members:{owner:['owner']},chats:{private:['owner']},privateChats:['private']};
 await db.configureSpace(d);
 const cfg={mode:'personal',directory:[d],owner:hash('oc_p','ou_a')};
 const c=context(cfg,{user:'ou_a',chat:'oc_p',group:false});
 const roster={name:'测试',members:[{name:'甲',id:'ou_a'},{name:'乙',id:'ou_b'}]};
 let bot='ou_bot',calls=0;
 const transport={botId:async()=>{calls++;return bot;},groupInfo:async ctx=>{assert.equal(ctx.rawChat,'oc_g');return roster;}};
 const reload=()=>init({cfg,db,transport});
 const cmd=(text,e=event())=>command({cfg,db,transport,c,event:e,text});
 const group=(user='ou_a',tenant='t',chat='oc_g')=>context(cfg,{tenant,user,chat,group:true});
 await reload();assert.equal(calls,0);assert.throws(()=>group());assert.equal(await cmd('普通对话'),null);
 await assert.rejects(cmd('配对测试群',event('ou_b')));await assert.rejects(cmd('配对测试群',event('ou_a',true)));
 async function prepare(){
  await cmd('配对测试群');assert.equal(capture(cfg,event('ou_b',true)),false);
  const candidate=event('ou_a',true);candidate.message.mentions=[{...at,id:{open_id:'ou_wrong'}}];assert.equal(capture(cfg,candidate),false);
  candidate.message.mentions=[at];Object.defineProperty(candidate.message,'content',{get(){throw Error('群正文不可读取');}});
  assert.equal(capture(cfg,candidate),true);assert.throws(()=>group());
  const result=await cmd('查看测试群');assert.match(result,/甲.*乙/);assert.doesNotMatch(result,/ou_|oc_/);
  return result.match(/确认测试群 [0-9a-f]{8}/)[0];
 }
 const first=await prepare();await cmd('确认测试群 错误码');assert.throws(()=>group());
 roster.members.pop();assert.match(await cmd(first),/变化/);assert.throws(()=>group());roster.members.push({name:'乙',id:'ou_b'});
 await cmd(await prepare());const a=group(),b=group('ou_b');
 assert.equal(a.team,true);assert.equal(a.discussion,false);assert.deepEqual(a.roles,['owner','editor']);assert.deepEqual(b.roles,['editor']);
 assert.deepEqual(a.audience,['ou_a','ou_b']);assert.equal(active(cfg,b),true);assert.equal(await db.authorize(b),true);
 for(const args of [['ou_other'],['ou_a','other'],['ou_a','t','oc_other']])assert.throws(()=>group(...args));
 assert.equal(await db.get(b,'teamBinding','current'),null);
 await cmd('开启群讨论');assert.equal(group().discussion,false);await cmd('开启群讨论 已告知全员');assert.equal(group().discussion,true);
 assert.equal(active(cfg,b),false);await assert.rejects(db.authorize(b));await cmd('关闭群讨论');assert.equal(group().discussion,false);
 bot='ou_other';await reload();assert.throws(()=>group());assert.equal(context(cfg,{user:'ou_a',chat:'oc_p'}).actor,'owner');
 bot='ou_bot';await reload();const old=group();assert.equal(old.space,a.space);
 await cmd('撤销测试群');assert.equal(active(cfg,old),false);await assert.rejects(db.authorize(old));await reload();assert.throws(()=>group());
 await cmd(first);assert.throws(()=>group());await cmd(await prepare());assert.notEqual(group().space,old.space);
});
test('仅 SDK 元数据中的自身 open_id 与原文占位同时命中才识别 @',()=>{
 const cfg={team:{botId:'ou_bot'}};
 const hit=(text,mentions=[at])=>mention(cfg,{mentions},text);
 assert.deepEqual(hit('@_user_1 你好'),{mentioned:true,text:'你好'});
 for(const x of [hit('@顺哥'),hit('@_user_10'),hit('@_user_1',[]),hit('@_user_1',[{...at,id:{open_id:'ou_other'}}])])assert.equal(x.mentioned,false);
});
test('机器人身份和成员名单由模拟 SDK 提供，缺权限不误认',async()=>{
 const client={request:async req=>{assert.equal(req.url,'/open-apis/bot/v3/info');return {code:0,bot:{open_id:'ou_bot'}};},im:{chat:{get:async()=>({code:0,data:{name:'测试'}})},chatMembers:{get:async()=>({code:0,data:{has_more:false,items:[{member_id:'ou_a',name:'甲'}]}})}}};
 const tr=createTransport({client}),c={rawChat:'oc_g'};
 assert.equal(await tr.botId(),'ou_bot');assert.deepEqual(await tr.groupInfo(c),{name:'测试',members:[{id:'ou_a',name:'甲'}]});assert.deepEqual(await tr.audience(c),['ou_a']);
 client.request=async()=>({code:1,bot:{open_id:'ou_bot'}});await assert.rejects(tr.botId());
 client.im.chat.get=async()=>({code:1});await assert.rejects(tr.groupInfo(c));
});
test('并发、排队、日限额严格解析，日限额允许零',()=>{
 assert.deepEqual(teamLimits({}),{});assert.deepEqual(teamLimits({SG_TEAM_DAILY_CALLS:'0',SG_TEAM_TOTAL_DAILY_CALLS:'12',SG_TEAM_CONCURRENCY:'2'}),{dailyCalls:0,teamDailyCalls:12,concurrency:2});
 for(const x of ['0','3','1.5','NaN'])assert.throws(()=>teamLimits({SG_TEAM_CONCURRENCY:x}));
});
