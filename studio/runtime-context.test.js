'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {runtime}=require('./runtime'),{openStore}=require('./store'),{hash,MODEL}=require('./config');
const {canReadImage}=require('./group-input');
const {windowFor}=require('./group-context');
const a='ou_a',b='ou_b',bot='ou_bot',room='oc_demo';
async function fixture(t,{enabled=true}={}){
 let tick=Date.now(),counter=0;
 const dir={team:true,tenant:'team',sourceTenant:'demo',space:'test',aclRev:1,discussion:enabled,discussionAt:tick-7200000,pairedAt:tick-10800000,
  members:{ou_a:['owner','editor'],ou_b:['editor']},chats:{[room]:[a,b]}};
 const cfg={mode:'personal',team:{botId:bot},owner:hash('ch',a),directory:[dir,{tenant:'personal',space:'private',members:{owner:['owner']},chats:{private:['owner']},privateChats:['private'],aclRev:1}],
  policy:{retentionDays:30},origin:'http://127.0.0.1:39388',model:{id:MODEL,tools:true,vision:true}};
 const db=await openStore({dir:'memory://',key:Buffer.alloc(32,5),strict:true});
 for(const d of cfg.directory)await db.configureSpace(d);
 const calls=[],sent=[],fetches=[],errors=[],downloads=[],data={history:[],audience:[a,b]};
  const app=runtime({cfg,db,now:()=>tick,readPoster:async(_,options)=>{assert.ok(options.signal);data.ocr=(data.ocr||0)+1;return data.read?data.read(options):data.words;},report:(name,code)=>{if(name==='job_error'||name==='reply_failed')errors.push(code);},
  transport:{audience:async()=>data.audience,
   async history(c,options){fetches.push(options);if(data.failHistory)throw Error('permission');return data.history.filter(e=>!options.parentId||e.message.message_id===options.parentId);},
   async image(c,key){assert.ok(canReadImage(c,key));downloads.push([c.messageId,key]);if(data.fail)throw Error('image');return require('sharp')({create:{width:64,height:64,channels:3,background:'#0055aa'}}).png().toBuffer();},
   async send(c,p){await p.beforeReply();sent.push(p.text);return {messageId:'r'+sent.length};}},
  call:async({messages,tools})=>{
   calls.push({messages,tools});const vision=Array.isArray(messages.at(-1).content);
   const visuals=vision?messages.at(-1).content.filter(p=>p.type==='image_url').map((_,i)=>({image:i+1,view:'蓝色底图',ocr:'无',relation:'配色参考'})):[];
   return {text:data.invalid?'bad':JSON.stringify({points:vision?[]:[{row:1,idea:'保留蓝色'}],corrections:[],visuals,questions:[]}),calls:[],usage:{total_tokens:3}};
  }});
 t.after(async()=>{app.close();await app.drain();await db.close();});
 function event(text,user=b,over={},mention=false){
  const n=++counter;
  return {event_id:'e'+n,sender:{sender_type:'user',tenant_key:'demo',sender_id:{open_id:user}},message:{message_id:'m'+n,chat_id:room,chat_type:'group',create_time:String(++tick),message_type:'text',
   mentions:mention?[{key:'@_user_1',id:{open_id:bot}}]:[],content:JSON.stringify({text:(mention?'@_user_1 ':'')+text}),...over}};
 }
 function receive(e){if(!e.message.mentions?.length)data.history.push(e);app.receive(e);return e.message.message_id;}
 async function ask(text,over={},actor=a){receive(event(text,actor,over,true));await app.drain();return sent.at(-1);}
 return {event,receive,ask,calls,sent,fetches,downloads,errors,data,now:()=>tick,drain:()=>app.drain(),advance:n=>tick+=n};
}
test('未授权群不取历史、不下载图片、不调用模型',async t=>{
 const x=await fixture(t,{enabled:false});
 let reads=0;const plain=x.event('');Object.defineProperty(plain.message,'content',{get(){reads++;return '{}';}});x.receive(plain);assert.equal(reads,0);
 x.receive(x.event('蓝色海报'));await x.ask('回溯最近2小时群讨论');await x.ask('授权本图识别',{parent_id:'m1'});
 assert.deepEqual([x.calls,x.fetches,x.downloads,x.errors],[[],[],[],[]]);assert.equal(x.sent.length,2);
});
test('临时讨论允许交错回复，拒绝跨群与敏感历史，回溯不污染下一次查询',async t=>{
 const x=await fixture(t);
 const id=x.receive(x.event('开放日海报用蓝色'));
 x.receive(x.event('补充标题用白色',a,{parent_id:id}));
 x.receive(x.event('学生名单'));x.receive(x.event('内部资料'));
 const local=await x.ask('梳理相关回复',{parent_id:id});
 assert.match(local,/蓝色/);assert.match(local,/白色/);assert.match(local,/成员1/);assert.match(local,/成员2/);assert.equal(x.calls.length,0);
 const stamp=String(x.now()-3600000);
 x.data.history=[x.event('艺术节海报用紫色',b,{create_time:stamp}),x.event('跨群',b,{chat_id:'oc_other'}),x.event('名单外','ou_out'),x.event('学生名单'),x.event('开关以前',a,{create_time:String(x.now()-7500000)})];
 const answer=await x.ask('回溯最近3小时群讨论');assert.match(answer,/紫色/);assert.doesNotMatch(answer,/跨群|名单|开关以前/);
 assert.ok(x.fetches.at(-1).since>Number(stamp)-3601000);
 assert.doesNotMatch(await x.ask('梳理群讨论'),/紫色/);
 const queries=x.fetches.length;
 await x.ask('回溯最近25小时群讨论');assert.equal(x.fetches.length,queries);
 await x.ask('不要回溯最近1小时群讨论');assert.equal(x.fetches.length,queries);
 x.data.failHistory=true;assert.match(await x.ask('看看这条',{parent_id:'unknown'}),/无法核实/);assert.equal(x.fetches.at(-1).parentId,'unknown');
 assert.deepEqual([x.calls,x.errors],[[],[]]);
});
test('富文本图片只在明确点名识别时按原图读取，模型看不到内部编号、图片键、工具',async t=>{
 const x=await fixture(t);
 const id=x.receive(x.event('',b,{message_type:'post',content:JSON.stringify({title:'开放日海报',content:[[{tag:'text',text:'只参考配色'},{tag:'img',image_key:'img_demo'}]]})}));
 await x.drain();assert.equal(x.sent.length,0);
 await x.ask('看看这张图',{parent_id:id});assert.deepEqual(x.downloads,[]);assert.equal(x.calls.length,0);
 await x.ask('授权本图识别',{parent_id:id});assert.equal(x.downloads.length,0);assert.equal(x.calls.length,0);
 const answer=await x.ask('授权本图识别',{parent_id:id},b);assert.match(answer,/蓝色底图/);assert.deepEqual(x.downloads,[[id,'img_demo']]);
 assert.deepEqual(x.calls[0].tools,[]);assert.doesNotMatch(JSON.stringify(x.calls[0]),/ou_[ab]|img_demo|oc_demo/);
 assert.doesNotMatch(JSON.stringify(x.calls[0]),/开放日海报|只参考配色/);
 x.data.fail=true;assert.match(await x.ask('授权本图识别',{parent_id:id},b),/未能/);assert.equal(x.calls.length,1);
 x.advance(901000);await x.ask('授权本图识别',{parent_id:id},b);assert.equal(x.downloads.length,2);
 assert.deepEqual(x.errors,[]);
});
test('暂停、名单核验失败的消息不会被回溯恢复，异常模型输出不进入群',async t=>{
 const x=await fixture(t);x.data.audience=[a,b,'ou_out'];const failed=x.event('名单变化时的海报');x.receive(failed);await x.drain();x.data.audience=[a,b];
 await x.ask('暂停智能对话',{},b);const paused=x.event('暂停时的海报');x.receive(paused);await x.drain();await x.ask('开启智能对话',{},b);
 x.data.history=[paused,failed];x.receive(x.event('蓝色海报'));assert.doesNotMatch(await x.ask('回溯最近1小时群讨论'),/名单变化|暂停时/);
 assert.match(await x.ask('授权模型整理群讨论'),/保留蓝色/);assert.equal(x.calls.length,1);
 x.data.invalid=true;assert.match(await x.ask('总结群讨论'),/未能可靠/);assert.deepEqual(x.errors,[]);
});
test('当次富文本点名附图需独立授权，不能授权下一次查询',async t=>{
 const x=await fixture(t);
 const post=text=>({message_type:'post',content:JSON.stringify({content:[[{tag:'at',user_id:bot},{tag:'text',text},{tag:'img',image_key:'img_attached'}]]})});
 await x.ask('',post('看看这张图'));assert.equal(x.downloads.length,0);
 assert.match(await x.ask('',post('授权本图识别')),/蓝色底图/);assert.equal(x.downloads.length,1);
 await x.ask('授权本图识别');assert.equal(x.downloads.length,1);assert.equal(x.calls.length,1);assert.deepEqual(x.errors,[]);
});
test('多图先澄清，明确范围后只读指定两图，模型整理文字不读取图片',async t=>{
 const x=await fixture(t);
 x.receive(x.event('',b,{message_type:'post',content:JSON.stringify({title:'开放日海报',content:[['img_first','img_second','img_third'].map(image_key=>({tag:'img',image_key}))]})}));
 assert.match(await x.ask('授权模型看图，比较这两张'),/引用|序号|指定|哪两张|请明确要比较的图片/);assert.equal(x.downloads.length,0);
 assert.match(await x.ask('授权模型看图，比较前两张',{},b),/图2/);assert.deepEqual(x.downloads.map(r=>r[1]),['img_first','img_second']);
 assert.match(await x.ask('授权模型整理群讨论'),/保留蓝色/);assert.equal(x.downloads.length,2);
 assert.doesNotMatch(JSON.stringify(x.calls[1]),/img_first|image_url|img_third/);assert.deepEqual(x.errors,[]);
});
test('回溯、引用只认权威历史，编辑、删除、权限失败不取缓存，否定不查',async t=>{
 const x=await fixture(t),old=x.event('开放日海报用蓝色'),id=x.receive(old);await x.drain();
 await x.ask('别回溯最近1小时群讨论');assert.equal(x.fetches.length,0);
 x.data.failHistory=true;assert.match(await x.ask('说了什么',{parent_id:id}),/无法核实/);assert.equal(x.fetches.length,1);
 x.data.failHistory=false;x.data.history=[{...old,message:{...old.message,content:JSON.stringify({text:'开放日海报用黄色'})}}];
 for(const answer of [await x.ask('回溯最近1小时群讨论'),await x.ask('说了什么',{parent_id:id})]){assert.match(answer,/黄色/);assert.doesNotMatch(answer,/蓝色/);}
 x.data.history=[];assert.match(await x.ask('回溯最近1小时群讨论'),/暂无可用讨论/);assert.match(await x.ask('说了什么',{parent_id:id}),/无法核实/);
 assert.deepEqual([x.calls,x.errors],[[],[]]);
});
test('图片原文拒绝、编辑为拒绝、事后单独撤销均禁止下载和模型调用',async t=>{
 const x=await fixture(t);
 const photo=title=>({message_type:'post',content:JSON.stringify({title,content:[[{tag:'img',image_key:'img_private'}]]})});
 for(const title of ['不准给AI看','不允许外发']){
  const id=x.receive(x.event('',b,photo(title)));await x.ask('授权本图识别',{parent_id:id},b);
 }
 const e=x.event('',b,photo('海报')),id=x.receive(e);await x.drain();Object.assign(e.message,photo('不要给模型看'));await x.ask('授权本图识别',{parent_id:id},b);
 const other=x.receive(x.event('',b,photo('海报')));x.receive(x.event('撤销图片授权',b));await x.ask('授权本图识别',{parent_id:other},b);
 assert.deepEqual([x.downloads,x.calls,x.errors],[[],[],[]]);
});
test('未引用的本人原图也要复查源，编辑、拒绝、删除或权限失败均不下载',async t=>{
 const x=await fixture(t),photo=title=>({message_type:'post',content:JSON.stringify({title,content:[[{tag:'img',image_key:'img_changed'}]]})});
 for(const title of ['不允许外发','编辑后标题','删除','无权']){
  x.advance(901000);const e=x.event('',b,photo('原始标题')),id=x.receive(e);await x.drain();
  x.data.history=title==='删除'?[]:[{...e,message:{...e.message,...photo(title)}}];x.data.failHistory=title==='无权';
  await x.ask('授权本图识别',{},b);assert.equal(x.fetches.at(-1).parentId,id);
 }
 assert.equal(x.downloads.length,0);assert.equal(x.calls.length,0);assert.deepEqual(x.errors,[]);
});
test('本地识字只读本人一图，敏感输出、看不清和撤销均不转模型',async t=>{
 const x=await fixture(t),parent_id=x.receive(x.event('',b,{message_type:'image',content:JSON.stringify({image_key:'img_ocr'})}));
 const ask=actor=>x.ask('这张图上写了什么？',{parent_id},actor);
 x.data.words='开放日 上午九点';await ask(a);assert.equal(x.downloads.length,0);
 assert.match(await ask(b),/开放日 上午九点/);
 x.data.words='学生名单';assert.doesNotMatch(await ask(b),/学生名单/);
 x.data.words='';assert.match(await ask(b),/清晰图片/);
 x.receive(x.event('不允许外发',b));await ask(b);assert.equal(x.data.ocr,3);assert.equal(x.downloads.length,3);
 assert.deepEqual([x.calls,x.errors],[[],[]]);
});
test('识字重试前删除原图或回显前修改原图均终止',async t=>{
 for(const retry of [true,false]){
  const x=await fixture(t),e=x.event('',b,{message_type:'image',content:JSON.stringify({image_key:'img_ocr'})}),parent_id=x.receive(e);
  let retried=false;
  x.data.read=async({beforeRetry})=>{
   if(retry){x.data.history=[];await beforeRetry();retried=true;}
   else e.message.updated=true;
   return '不应回显';
  };
  assert.match(await x.ask('这张图上写了什么？',{parent_id},b),/停止识字/);
  assert.equal(retried,false);assert.equal(x.calls.length,0);assert.equal(x.downloads.length,1);
 }
});
test('随附图片的识字命令也要核对原消息仍有效',async t=>{
 for(const deleted of [true,false]){
  const x=await fixture(t),e=x.event('',b,{message_type:'post',content:JSON.stringify({content:[[{tag:'at',user_id:bot},{tag:'text',text:'这张图上写了什么？'},{tag:'img',image_key:'img_ocr'}]]})},true);
  x.data.history=[e];x.data.read=async({beforeRetry})=>{await beforeRetry();if(deleted)x.data.history=[];return '松林开放日';};
  x.receive(e);await x.drain();assert.match(x.sent.at(-1),deleted?/停止识字/:/松林开放日/);assert.equal(x.calls.length,0);
 }
});
test('回溯窗口默认15分钟，显式时长不得越过开关和一天上限',()=>{
 const time=100000000;
 assert.equal(windowFor('总结群讨论',time,time,1).since,time-900000);
 assert.equal(windowFor('回溯最近24小时',time,time,1).since,time-86400000);
 assert.equal(windowFor('回溯最近两小时',time,time,time-5).since,time-5);
 assert.equal(windowFor('回溯最近25小时',time,time,1),null);
 assert.equal(windowFor('回溯最近二十五小时',time,time,1),null);
 assert.equal(windowFor('回溯最近三十分钟',time,time,1).since,time-1800000);
 assert.equal(windowFor('讨论里的活动持续2小时',time,time,1).history,false);
});
