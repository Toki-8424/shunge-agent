'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {openStore}=require('./store');
const {runtime}=require('./runtime');
const {hash,MODEL}=require('./config');
const {review}=require('./review-fixture');
const {init}=require('./team-binding');

test('单网关离线全流程：本人配对、双人创作和授权、统计、重载与撤销',async t=>{
 const directory=[{tenant:'personal',space:'private',members:{owner:['owner','editor','reviewer','budget','admin']},chats:{private:['owner']},privateChats:['private'],aclRev:1}];
 const cfg={mode:'personal',model:{id:MODEL,url:'http://127.0.0.1:3425/v1/chat/completions',tools:true,vision:true},owner:hash('oc_private','ou_a'),directory,policy:{retentionDays:30},origin:'http://127.0.0.1:39388',interactive:true,transition:'仅限私聊话题'};
 const db=await openStore({dir:'memory://',environment:'personal',key:Buffer.alloc(32,7),strict:true});
 await db.configureSpace(directory[0]);
 const members=[{id:'ou_a',name:'甲'},{id:'ou_b',name:'乙'}];
 const sent=[],calls=[],errors=[];
 const transport={botId:async()=>'ou_bot',groupInfo:async()=>({name:'虚构测试群',members}),audience:async()=>members.map(m=>m.id),send:async(c,p)=>{await p.beforeReply?.();sent.push({chat:c.chat,kind:p.kind,text:p.text});return {messageId:'sent'+sent.length};}};
 let app,n=0,mode='',result;
 const call=async({messages,tools})=>{
  calls.push(structuredClone(messages));
  const tool=(name,args)=>({calls:[{id:'tool'+n,function:{name,arguments:JSON.stringify(args)}}],text:''});
  const last=messages.findLast(m=>m.role==='tool');
  if(last){result=JSON.parse(last.content);if(result.draftId)return review(messages);}
  else if(mode==='draft')return tool('create_draft',{theme:'paper',title:'测试开放日',reason:'突出日期'});
  else if(mode==='edit')return tool('revise',{ops:[{op:'replaceText',layer:'title',value:'合作开放日'}],reason:'共同改稿'});
  else if(mode==='links')return tool('search_references',{query:'开放日海报',site:'站酷'});
  else if(mode==='list')return tool('workspace',{action:'list'});
  else if(mode==='open')return tool('workspace',{action:'open',project:result[0].id});
  return {text:'离线答复',calls:[],usage:{total_tokens:7}};
 };
 async function boot(){
  app?.close();await init({cfg,db,transport});
  app=runtime({cfg,db,transport,call,report:(event,code)=>{if(['job_error','reply_failed'].includes(event))errors.push([event,code]);}});
 }
 t.after(async()=>{app?.close();await app?.drain();await db.close();});await boot();
 async function send(text,actor='a',chat='private',task=''){
  const group=chat!=='private',i=++n;mode=task;
  app.receive({event_id:'e'+i,sender:{sender_type:'user',tenant_key:'synthetic',sender_id:{open_id:'ou_'+actor}},message:{chat_type:group?'group':'p2p',chat_id:'oc_'+chat,message_id:'m'+i,message_type:'text',create_time:String(Date.now()),mentions:group?[{id:{open_id:'ou_bot'},key:'@_user_1'}]:[],content:JSON.stringify({text:(group?'@_user_1 ':'')+text})}});
  await app.drain();assert.deepEqual(errors,[]);return sent.at(-1)?.text;
 }
 const group=(text,actor,task)=>send(text,actor,'group',task);
 await group('未授权');await send('配对测试群','b');assert.equal(sent.length,0);
 assert.match(await send('配对测试群'),/5 分钟/);await group('识别测试群');assert.equal(sent.length,1);
 const code=(await send('查看测试群')).match(/确认测试群 [a-f0-9]{8}/)?.[0];assert.ok(code);
 assert.match(await send(code),/已授权/);assert.equal(calls.length,0);
 await group('做开放日海报','b','draft');
 assert.ok(sent.some(p=>p.chat==='oc_group'&&p.kind==='image'),JSON.stringify({result,sent}));
 assert.doesNotMatch(JSON.stringify(calls),/仅限私聊话题|ou_[ab]|oc_private/);
 await group('列项目','a','list');assert.deepEqual(result,[]);
 await group('共享项目','b');await group('列项目','a','list');assert.equal(result.length,1);assert.equal(result[0].role,'只读');
 await group('打开共享项目','a','open');assert.equal(result.shared,true);
 const codeA=(await group('我的协作码','a')).match(/授权改稿 ([a-f0-9]{8})/)[1];
 assert.match(await group('授权改稿 '+codeA,'b'),/已允许/);
 await group('改标题为合作开放日','a','edit');
 assert.equal(sent.filter(p=>p.kind==='image').length,2,JSON.stringify(result));
 assert.match(await group('撤销改稿 '+codeA,'b'),/只读/);
 await group('列项目','a','list');assert.equal(result[0].role,'只读');
 await group('撤销共享','b');assert.match(await group('再看这版','a'),/不可用|重新选择/);
 assert.match(await group('找站酷开放日海报参考','a','links'),/zcool/);
 assert.match(await send('团队限额 每人 0 全群 100'),/已更新/);
 const before=calls.length;assert.match(await group('额度测试','b'),/额度/);assert.equal(calls.length,before);
 assert.match(await send('团队限额 恢复默认'),/恢复默认/);
 assert.match(await send('团队用量'),/模型请求/);
 assert.ok(!sent.some(p=>p.chat==='oc_group'&&(p.kind==='card'||p.text?.includes('tokens'))));
 await boot();const count=calls.length;await group('还在吗','b');assert.equal(calls.length,count+1);
 assert.match(await send('撤销测试群'),/撤销/);await boot();await group('禁止接入','b');assert.equal(calls.length,count+1);
 await send('继续私聊');assert.equal(calls.length,count+2);assert.doesNotMatch(JSON.stringify(calls.at(-1)),/测试开放日|共享项目/);
});
