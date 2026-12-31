'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {runtime}=require('./runtime'),{openStore}=require('./store'),{hash,MODEL}=require('./config');
async function setup(t,{discussion=true,teamLimits,respond,pair=false}={}){
 const alice='ou_a',bob='ou_b',people=[alice,bob],bot='ou_bot';
 const group=n=>({team:true,tenant:'team',sourceTenant:'t',space:'g'+n,aclRev:1,discussion,members:{ou_a:['owner','editor'],ou_b:['editor']},chats:{['oc_'+n]:people}});
 const directory=[{tenant:'personal',space:'private',members:{owner:['owner','reviewer','editor','budget','admin']},chats:{private:['owner']},privateChats:['private'],aclRev:1},group(1),group(2)];
 const cfg={mode:'personal',team:{botId:bot},directory,owner:hash('ch',alice),origin:'http://127.0.0.1:39388',policy:{retentionDays:30},interactive:true,transition:'私聊过渡话题',model:{id:MODEL,tools:true,vision:true}};
  cfg.teamLimits=teamLimits;
 if(pair){directory.splice(1);delete cfg.team;}
 const db=await openStore({dir:'memory://',key:Buffer.alloc(32,7),strict:true});for(const d of directory)await db.configureSpace(d);
 const calls=[],sent=[],errors=[];let tick=Date.now(),i=0,users=people,images=0,checks=0,stops=0;
 const app=runtime({cfg,db,now:()=>tick,stop:()=>stops++,report:(...args)=>{if(['job_error','reply_failed'].includes(args[0]))errors.push(args);},
   transport:{botId:async()=>bot,groupInfo:async()=>({name:'虚构群',members:people.map(id=>({id,name:id}))}),audience:async()=>{checks++;if(!users)throw Error('offline');return users;},image:async()=>{images++;throw Error('unexpected image');},send:async(c,p)=>{await p.beforeReply();const messageId='r'+sent.length;sent.push({actor:c.actor,chat:c.chat,messageId,...p});return {messageId};}},
  call:async({messages,tools})=>{const text=messages.at(-1).content;calls.push({text,body:JSON.stringify(messages),tools});return respond?.(messages,calls.length)||{text:'收到'+text,calls:[],usage:{total_tokens:1}};},search:async()=>{throw Error('offline');}});
 t.after(async()=>{app.close();await app.drain();await db.close();});
 function send(text,user=alice,n=1,at=bot,over={}){
  const key='@_user_1',id=++i;
  app.receive({event_id:'e'+id,sender:{sender_type:'user',tenant_key:'t',sender_id:{open_id:user}},message:{message_id:'m'+id,chat_id:n?'oc_'+n:'ch',chat_type:n?'group':'p2p',message_type:'text',create_time:String(++tick),mentions:at?[{key,id:{open_id:at},name:'顺哥'}]:[],content:JSON.stringify({text:at?key+' '+text:text}),...over}});
 }
 return {app,send,calls,sent,alice,bob,errors,cfg,db,now:()=>tick,drain:()=>app.drain(),advance:ms=>tick+=ms,change:()=>users=[...people,'ou_out'],members:(v=people)=>users=v,counts:()=>[checks,images,stops]};
}
test('群聊交错两人两群和私聊，拒绝假冒、错引、群图、卡片和成员漂移',async t=>{
 const {app,send,calls,sent,alice:a,bob:b,errors,drain,counts,change}=await setup(t);
 send('路人','ou_out');send('外群',a,3);send('同名他人',a,1,b);send('@顺哥 伪造',a,1,null);send('图片',a,1,null,{message_type:'image',content:'{"image_key":"k"}'});
 await drain();assert.deepEqual([calls.length,sent.length,...counts()],[0,0,0,0,0]);
 send('甲红');send('乙蓝',b);send('另群橙',a,2);send('私聊紫',a,0,null);await drain();assert.equal(calls.length,4,JSON.stringify(errors));
 const row=text=>calls.find(r=>r.text===text)?.body;
 assert.match(row('私聊紫'),/私聊过渡话题/);assert.doesNotMatch(row('甲红'),/私聊过渡话题/);
 send('甲续');send('乙续',b);await drain();assert.match(row('甲续'),/甲红/);assert.doesNotMatch(row('甲续'),/乙蓝|另群橙|私聊紫/);assert.match(row('乙续'),/乙蓝/);assert.doesNotMatch(row('乙续'),/甲红/);
 const parent_id=sent.find(r=>r.chat==='oc_1'&&r.actor===a).messageId;
 send('错引',b,1,undefined,{parent_id});send('跨群引用',a,2,undefined,{parent_id});send('本人引用',a,1,undefined,{parent_id});await drain();assert.equal(calls.length,7);assert.ok(row('本人引用'));assert.equal(sent.filter(p=>p.text?.includes('无法核实')).length,2);
 assert.equal((await app.action({operator:{open_id:a},context:{open_chat_id:'oc_1',open_message_id:parent_id},event_id:'action',action:{value:{pick:'x'}}})).toast.type,'error');
 send('结束试用');await drain();send('仍在',b);await drain();assert.ok(row('仍在'));assert.equal(counts()[2],0);assert.ok(sent.filter(p=>p.chat!=='private').every(p=>p.kind==='text'));
 assert.deepEqual(errors,[]);const before=sent.length;change();send('成员变动');await drain();assert.equal(sent.length,before);assert.equal(calls.length,8);assert.deepEqual(errors,[['job_error','DENIED']]);
});
test('开启讨论仅按需取同群短时普通文字，不带工具，不进入后续会话',async t=>{
 const {send,calls,sent,alice:a,bob:b,drain,advance,counts,errors}=await setup(t);
 send('同群方案甲',a,1,null);send('同群方案乙',b,1,null);send('他群素材',a,2,null);send('学生名单',b,1,null);send('只告诉别人',b,1,a);send('引用排除',b,1,null,{parent_id:'r0'});
 await drain();assert.deepEqual([calls.length,sent.length,...counts()],[0,0,3,0,0]);
 send('普通咨询');await drain();assert.doesNotMatch(calls[0].body,/同群方案/);
 send('总结群讨论');await drain();assert.match(calls[1].body,/同群方案甲.*同群方案乙/);assert.doesNotMatch(calls[1].body,/他群素材|学生名单|只告诉别人|引用排除|ou_[ab]|普通咨询/);assert.deepEqual(calls[1].tools,[]);
 send('后续咨询');await drain();assert.doesNotMatch(calls[2].body,/同群方案|总结群讨论/);
 advance(901000);send('总结群讨论');await drain();assert.equal(calls.length,3);assert.match(sent.at(-1).text,/暂无可用讨论/);assert.deepEqual(errors,[]);
});
test('未开启讨论时普通消息不触发，群暂停只影响本人',async t=>{
 const {send,calls,alice:a,bob:b,drain,errors}=await setup(t,{discussion:false});
 send('普通消息',b,1,null);send('总结群讨论');await drain();assert.equal(calls.length,0);
 send('暂停智能对话');await drain();send('暂停后',a);send('乙继续',b);await drain();assert.deepEqual(calls.map(r=>r.text),['乙继续'],JSON.stringify(errors));
});
test('前置队列同时限制个人和团队积压，群管理指令不会交模型',async t=>{
 const {send,calls,sent,drain,bob,errors}=await setup(t,{teamLimits:{concurrency:1,perPersonQueue:1,maxQueue:1}});
 send('第一');send('第二');send('同人超限');send('团队超限',bob);send('排队状态');await drain();
 assert.deepEqual(calls.map(r=>r.text),['第一','第二']);assert.equal(sent.filter(p=>p.text?.includes('已满')).length,2);assert.ok(sent.some(p=>p.text?.includes('后续任务')));
 for(const cmd of ['配对测试群','确认测试群 abcd1234','撤销测试群','开启群讨论 已告知全员']){send(cmd);await drain();}
 assert.equal(calls.length,2);assert.deepEqual(errors,[]);
});
test('限额与配对确认码仅由本人私聊本地处理',async t=>{
 const {send,calls,sent,drain,alice,errors}=await setup(t);
 send('团队限额 每人 20 全群 100',alice,0,null);await drain();assert.match(sent.at(-1).text,/每人 20 次，全群 100 次/);
 send('团队限额 恢复默认');await drain();assert.match(sent.at(-1).text,/仅限管理员/);
 send('确认测试群 abcd1234',alice,0,null);await drain();assert.match(sent.at(-1).text,/配对测试群/);
 assert.equal(calls.length,0);assert.deepEqual(errors,[]);
});
test('讨论先本地摘要，只有同群本人五分钟内单次确认，隔离旧历史并只准新稿和审稿',async t=>{
 const {send,calls,sent,drain,alice,bob,advance,errors}=await setup(t,{respond:(messages,n)=>{
  if(n===2)return {text:'',calls:[{id:'draft',function:{name:'create_draft',arguments:JSON.stringify({theme:'orbit',reason:'以星轨引导动线',title:'开放日'})}}]};
  if(n===3)return require('./review-fixture').review(messages);
 }});
 const request='按照刚才大家讨论的内容，做一张海报',confirm='确认按摘要出稿';
 send('旧话题暗绿');await drain();send('补充讨论 星轨蓝色',bob);await drain();send(request);send(confirm);await drain();
 assert.ok(sent.some(p=>p.text?.includes('星轨蓝色')&&p.text.includes(confirm)));assert.equal(calls.length,1);
 send(confirm,bob);send(confirm,alice,2);await drain();advance(301000);send(confirm);await drain();assert.equal(calls.length,1);
 send(request);await drain();send(confirm);send(confirm);await drain();assert.deepEqual(errors,[]);
 assert.match(calls[1].body,/星轨蓝色/);assert.doesNotMatch(calls[1].body,/旧话题暗绿/);
 assert.deepEqual(calls[1].tools.map(t=>t.function.name),['create_draft']);assert.deepEqual(calls[2].tools.map(t=>t.function.name),['review_draft']);
 assert.equal(sent.filter(p=>p.kind==='image').length,1,JSON.stringify(sent.map(p=>p.text)));assert.equal(calls.length,3);
 assert.match(sent.at(-1).text,/没有你本人可确认/);
});
test('从私聊配对，迟到的配对前点名、开启前消息和跨开关暂停消息不送出',async t=>{
 const {send,calls,sent,alice:a,bob:b,drain,now,cfg,db,errors}=await setup(t,{pair:true});
 const owner=async text=>{send(text,a,0,null);await drain();};
 await owner('配对测试群');send('配对');await drain();const early=String(now());await owner('查看测试群');
 const code=sent.at(-1).text.match(/确认测试群 ([a-f0-9]{8})/)[1];await owner('确认测试群 '+code);
 send('配对前迟到',b,1,undefined,{create_time:early});await drain();assert.equal(calls.length,0);
 const before=String(now());await owner('开启群讨论 已告知全员');
 const dir=await db.directory(cfg.directory.find(d=>d.team));assert.ok(dir.pairedAt>Number(early)&&dir.discussionAt>Number(before));
 send('开启前迟到',b,1,null,{create_time:before});send('补充讨论 开启前补充',b,1,undefined,{create_time:before});send('正常素材',a,1,null);send('总结群讨论');await drain();
 assert.match(calls[0].body,/正常素材/);assert.doesNotMatch(calls[0].body,/开启前/);
 send('暂停智能对话',b);await drain();send('暂停素材',b,1,null);send('总结群讨论');await drain();assert.doesNotMatch(calls[1].body,/暂停素材/);
 await owner('关闭群讨论');send('仍在暂停',b);await drain();assert.equal(calls.length,2);const off=String(now());
 await owner('开启群讨论 已告知全员');send('关闭期间迟到',a,1,null,{create_time:off});send('暂停禁止',b,1,null);send('总结群讨论');await drain();assert.equal(calls.length,2);
 const paused=String(now());send('开启智能对话',b);await drain();send('暂停时迟到',b,1,null,{create_time:paused});send('恢复素材',b,1,null);send('总结群讨论');await drain();
 assert.match(calls[2].body,/恢复素材/);assert.doesNotMatch(calls[2].body,/暂停|关闭期间|正常素材/);assert.deepEqual(errors,[]);
});
test('收件时名单不符或读取失败丢弃，异步结果倒序时仍按原顺序提取',async t=>{
 const {send,calls,alice:a,bob:b,drain,change,members,errors}=await setup(t);
 change();send('名单异常',a,1,null);send('补充讨论 名单异常的补充',b);members(null);send('查询失败',b,1,null);
 let resolve;members(new Promise(done=>{resolve=done;}));send('第一份材料',b,1,null);members();send('第二份材料',a,1,null);send('总结群讨论');
 resolve([a,b]);await drain();assert.equal(calls.length,1);assert.match(calls[0].body,/第一份材料.*第二份材料/);assert.doesNotMatch(calls[0].body,/名单异常|查询失败/);assert.deepEqual(errors,[]);
});
