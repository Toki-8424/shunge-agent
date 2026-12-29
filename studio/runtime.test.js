'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {runtime,control}=require('./runtime');const {hash,MODEL}=require('./config');const {openStore}=require('./store');const sharp=require('sharp');
const model={id:MODEL,url:'http://127.0.0.1:3425/v1/chat/completions',tools:true,vision:true};
const cfg={mode:'personal',model,origin:'http://127.0.0.1:39388',policy:{retentionDays:30},owner:hash('ch','u'),directory:[{tenant:'personal',space:'private',members:{owner:['owner','reviewer','editor','budget','admin']},chats:{private:['owner']},privateChats:['private'],aclRev:1}]};
let i=0;function event(text,over={}){const n=++i;return {event_id:'e'+n,sender:{sender_type:'user',sender_id:{open_id:'u'}},message:{chat_type:'p2p',chat_id:'ch',message_id:'m'+n,message_type:'text',create_time:String(Date.now()),content:JSON.stringify({text}),...over}};}
const reply=text=>({text,calls:[],usage:{total_tokens:1}});const tool=(name,args)=>({...reply(''),calls:[{id:'call'+(++i),function:{name,arguments:JSON.stringify(args)}}]});
test('新图损坏后不能把识别权限授予旧图',async t=>{
 const x=await setup(t);const image=key=>x.send('',{message_type:'image',content:JSON.stringify({image_key:key})});
 await image('a');await image('bad');await x.send('授权本图识别');assert.equal(x.calls.length,0);assert.match(x.sent.at(-1).text,/没有可供/);
});
async function setup(t,opt={}){
 const db=await openStore({dir:'memory://',key:Buffer.alloc(32,1),strict:true});await db.configureSpace(cfg.directory[0]);
 const sent=[],events=[],calls=[],errors=[];const image=await sharp({create:{width:200,height:230,channels:3,background:'orange'}}).jpeg().toBuffer();
 const transport={image:async(_,key)=>key==='bad'?Buffer.from('bad'):image,send:async(c,p)=>{await p.beforeReply?.();if(opt.fail?.(p))throw Error('failed');sent.push(p);return {messageId:'sent'+sent.length};}};
 let app;function boot(){app?.close();app=runtime({cfg,db,transport,report:(...args)=>{events.push(args);if(args[0]==='job_error')errors.push(args);},call:async a=>{calls.push(structuredClone(a.messages));return opt.call?opt.call(a,calls.length):reply('你好');},search:async({query})=>[1,2,3].map(n=>({title:query+n,buffer:image,url:'https://www.sucai999.com/sucai/'+n+'.html',permissions:{preview:true},source:'www.sucai999.com',rights:'仅学习参考'})),...opt.inject});return app;}
 boot();t.after(async()=>{app.close();await app.drain();await db.close();});return {db,get app(){return app;},sent,calls,events,errors,boot,async send(text,over){app.receive(event(text,over));await app.drain();}};
}
test('54 停用组合',()=>{for(const target of ['智能对话','模型','AI']){for(const p of ['关掉','关闭','结束','停用','退出','停止','禁用','不要再用','别用','不用'])assert.equal(control(p+' '+target),'pause');for(const p of ['关闭','关掉','停用','退出'])assert.equal(control(target+p),'pause');}for(const p of ['不要','禁止','别'])for(const a of ['外发','外传','上传','发给模型'])assert.equal(control(p+a),'pause');});
test('本人、重放、暂停、终止、重启、敏感输入、临时图授权',async t=>{
 let stopped=0;const x=await setup(t,{inject:{stop:()=>stopped++}});const e=event('你好');x.app.receive(e);x.app.receive(e);await x.app.drain();assert.equal(x.sent[0]?.text,'你好',JSON.stringify(x.events));
 await x.send('拒绝',{chat_id:'other'});await x.send('拒绝',{chat_type:'group'});await x.send('学生名单');assert.equal(x.calls.length,1);
 x.boot();await x.send('继续');assert.equal(x.calls[1][1].content,'你好');await x.send('暂停智能对话');x.boot();await x.send('此条不出');assert.equal(x.calls.length,2);await x.send('开启智能对话');
 await x.send('',{message_type:'image',content:JSON.stringify({image_key:'k'})});assert.equal(x.calls.length,2);await x.send('授权本图识别');assert.equal(x.calls[2].at(-1).content[1].type,'image_url');
 const n=Date.now();for(const [d,s] of [[3,'普通'],[2,'停止智能对话'],[1,'开启智能对话'],[4,'不出']])x.app.receive(event(s,{create_time:String(n+d)}));await x.app.drain();assert.equal(x.calls.length,3);
 for(const s of ['结束试用','清除对话','后续'])x.app.receive(event(s,{create_time:String(n+8)}));await x.app.drain();assert.equal(stopped,1);assert.deepEqual(x.errors,[]);
});
test('两组检索，断第二张，引用第一组第三张，原位置、原来源和本机特征不漂移',async t=>{
 let n=0,first;const x=await setup(t,{fail:p=>p.kind==='image'&&++n===2,call:({messages:m},k)=>{
  if(k===1||k===4)return tool('search_references',{query:k===1?'直播海报':'校园开放日'});
  if(k===2||k===5){const ids=JSON.parse(m.findLast(a=>a.role==='tool').content).matches.map(a=>a.id);first??=ids;return tool('show_references',{ids});}
  if(k===7)return tool('inspect',{id:first[2]});return reply('供参考');
 }});
 await x.send('找图');assert.equal(n,3,JSON.stringify(x.events));const mid='sent'+(x.sent.findIndex(p=>p.kind==='image')+1);await x.send('换一组');x.boot();await x.send('第三张呢',{parent_id:mid});assert.equal(x.calls.length,8,JSON.stringify(x.events));
 assert.match(x.calls[6].at(-2).content,/直播海报3/);assert.doesNotMatch(x.calls[6].at(-2).content,/校园开放日/);assert.match(x.calls[7].findLast(a=>a.role==='tool').content,/features/);assert.deepEqual(x.errors,[]);
});
test('制作→日期微调→画布及审稿卡，真实数据库和渲染',async t=>{
 const x=await setup(t,{call:(_,n)=>({1:tool('create_draft',{theme:'paper',title:'开放日',date:'5月18日',reason:'建筑留白'}),3:tool('revise',{ops:[{op:'replaceText',layer:'date',value:'5月25日'}],reason:'日期调整'}),5:tool('proof',{action:'editor'}),7:tool('proof',{action:'review'})})[n]||reply('请看预览')});
 for(const text of ['做开放日海报','改日期','打开编辑器','审稿'])await x.send(text);
 const outputs=x.calls.map(m=>m.findLast(a=>a.role==='tool')?.content).filter(Boolean);assert.equal(x.sent.filter(p=>p.kind==='image').length,3,JSON.stringify([outputs,x.events]));assert.ok(x.sent.some(p=>p.text?.includes('/editor/')));assert.ok(x.sent.some(p=>p.kind==='card'));assert.match(outputs[1],/5月25日/);assert.deepEqual(x.errors,[]);
 const sdk=require('@larksuiteoapi/node-sdk');const dispatch=new sdk.EventDispatcher({loggerLevel:sdk.LoggerLevel.error}).register({'card.action.trigger':x.app.action});
 let last;
 for(const caption of ['确认文案与扫码目标','确认素材与肖像授权','确认视觉与版式','交付本版及源文件']){
  const i=x.sent.findLastIndex(p=>p.kind==='card');const card=x.sent[i].card;
  const button=card.elements.find(e=>e.tag==='action')?.actions.find(b=>b.text.content===caption);
  assert.ok(button,JSON.stringify(card.elements[0]));assert.equal(x.sent.filter(p=>p.kind==='file').length,0);
  last=()=>dispatch.invoke({schema:'2.0',header:{event_type:'card.action.trigger',event_id:'tap'+i},event:{operator:{open_id:'u'},context:{open_chat_id:'ch',open_message_id:'sent'+(i+1)},action:{tag:'button',value:button.value}}},{needCheck:false});
  await last();await x.app.drain();
 }
 const files=x.sent.filter(p=>p.kind==='file');assert.equal(files.length,2,JSON.stringify(x.events));
 const design=require('./design');const {doc,asset}=await design.reopen(files.find(p=>p.name.endsWith('.zip')).buffer);
 assert.equal(doc.layers.find(l=>l.id==='date').text,'5月25日');assert.ok((await design.render(doc,{asset})).equals(files.find(p=>p.name.endsWith('.png')).buffer));
 const count=x.sent.length;await last();await x.app.drain();assert.equal(x.sent.length,count);assert.equal(x.events.at(-1)[0],'action_rejected');
});
module.exports={cfg,event};
