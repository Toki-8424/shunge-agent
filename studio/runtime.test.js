'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {runtime,control}=require('./runtime');const {hash,MODEL}=require('./config');const {openStore}=require('./store');const sharp=require('sharp');
const {review}=require('./review-fixture');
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
test('换组排除已送达图，同页不同图保留，断第二张，引用首组第三张仍可查',async t=>{
 const pics=await Promise.all(['red','green','blue','purple','orange'].map(background=>sharp({create:{width:720,height:960,channels:3,background}}).jpeg().toBuffer()));
 const seen=[];
 const search=async({query,excludeFingerprints=[]})=>{
  seen.push(excludeFingerprints);
  return pics.slice(0,query==='直播海报'?3:5).map((buffer,i)=>({title:query+(i+1),buffer,url:'https://www.posterhouse.org/exhibition/the-swiss-grid/',permissions:{preview:true},source:'www.posterhouse.org',rights:'仅学习参考'}));
 };
 let n=0,first;const x=await setup(t,{inject:{search},fail:p=>p.kind==='image'&&++n===2,call:({messages:m},k)=>{
  if(k===1||k===4)return tool('search_references',{query:k===1?'直播海报':'校园开放日'});
  if(k===2||k===5){const ids=JSON.parse(m.findLast(a=>a.role==='tool').content).matches.map(a=>a.id);first??=ids;return tool('show_references',{ids});}
  if(k===7)return tool('inspect',{id:first[2]});return reply('供参考');
 }});
 await x.send('找图');assert.equal(n,3,JSON.stringify(x.events));const mid='sent'+(x.sent.findIndex(p=>p.kind==='image')+1);await x.send('换一组');
 assert.equal(seen[1].length,2);assert.deepEqual(x.sent.filter(p=>p.kind==='image').map(p=>pics.findIndex(b=>b.equals(p.buffer))),[0,2,1,3,4]);
 x.boot();await x.send('第三张呢',{parent_id:mid});assert.equal(x.calls.length,8,JSON.stringify(x.events));
 assert.match(x.calls[6].at(-2).content,/直播海报3/);assert.doesNotMatch(x.calls[6].at(-2).content,/校园开放日/);assert.match(x.calls[7].findLast(a=>a.role==='tool').content,/features/);assert.deepEqual(x.errors,[]);
});
test('制作→日期微调→画布及审稿卡，真实数据库和渲染',async t=>{
 const x=await setup(t,{call:({messages},n)=>[2,4].includes(n)?review(messages):({1:tool('create_draft',{theme:'paper',title:'开放日',date:'5月18日',reason:'建筑留白'}),3:tool('revise',{ops:[{op:'replaceText',layer:'date',value:'5月25日'}],reason:'日期调整'}),5:tool('proof',{action:'editor'}),7:tool('proof',{action:'review'})})[n]||reply('请看预览')});
 for(const text of ['做开放日海报','改日期','打开编辑器','审稿'])await x.send(text);
  const outputs=x.calls.map(m=>m.findLast(a=>a.role==='tool')?.content).filter(Boolean);assert.equal(x.sent.filter(p=>p.kind==='image').length,3,JSON.stringify([outputs,x.events]));assert.ok(x.sent.some(p=>p.text?.includes('/editor/')));assert.ok(x.sent.some(p=>p.kind==='card'));assert.match(outputs[1],/5月25日/);assert.deepEqual(x.errors,[]);
  assert.equal(x.calls[2].at(-1).content[1].type,'image_url');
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
const poster=theme=>tool('create_draft',{theme,title:'开放日',reason:'以光影为焦点'});
test('试稿先看图，七项低分及硬伤均退稿，最后只保存和发出选中稿',async t=>{
 const x=await setup(t,{call:({messages,tools},n)=>{
  if([2,5,7].includes(n)){
   assert.deepEqual(tools.map(t=>t.function.name),['review_draft']);
   assert.equal(messages.at(-1).content[1].type,'image_url');
   if(n===2)return review(messages,{scores:{idea:15,impact:18,composition:14,typography:14,detail:9,brand:9,reach:5}});
   return review(messages,{fatal:n===5});
  }
  if(n===3)return tool('create_draft',{theme:'paper',title:'开放日',reason:'只换说明不改稿'});
  if(n===8)return tool('workspace',{action:'versions'});
  return ({1:poster('paper'),4:poster('garden'),6:poster('orbit')})[n]||reply('聚焦星轨');
 }});
 await x.send('设计开放日海报');await x.send('查版本');
 assert.deepEqual(x.errors,[]);assert.equal(x.sent.filter(p=>p.kind==='image').length,1);
 const outputs=x.calls.map(m=>m.findLast(a=>a.role==='tool')?.content).filter(Boolean).map(s=>JSON.parse(s));
 assert.deepEqual(outputs.filter(o=>o.selected!==undefined).map(o=>o.selected),[false,false]);
 assert.ok(outputs.some(o=>o.code==='REDESIGN_REQUIRED'));
 assert.equal(outputs.at(-1).length,1);assert.equal(outputs.at(-1)[0].reason,'以光影为焦点');
 const bytes=await require('./projects').thumb(x.sent.find(p=>p.kind==='image').buffer,1280);
 assert.ok(x.calls[6].at(-1).content[1].image_url.url.endsWith(bytes.toString('base64')));
});
test('夹带审稿、直接口头交付、打分越界与中断均不会发送试稿',async t=>{
 const x=await setup(t,{call:({messages},n)=>{
  if(n===1)return {calls:[...poster('orbit').calls,...tool('review_draft',{}).calls]};
  if(n===2)return reply('这版已经发出');
  if(n===3)return review(messages.filter(m=>!m.content?.includes?.('NO_TOOL')),{scores:{idea:26}});
  throw Error('offline interrupted');
 }});
 await x.send('画张海报');assert.equal(x.calls.length,4);assert.equal(x.sent.length,1);assert.equal(x.sent[0].kind,'text');assert.doesNotMatch(x.sent[0].text,/已经发出/);
 assert.match(x.calls[3].findLast(m=>m.role==='tool').content,/PARAMETERS/);
});
test('跨轮只改色拒绝重画和移位，闲聊不附图',async t=>{
 const x=await setup(t,{call:({messages},n)=>{
  if([2,6].includes(n))return review(messages);
  if(n===1||n===3)return poster(n===1?'paper':'orbit');
  if(n===4||n===5)return tool('revise',{reason:'调整标题',ops:[n===4?{op:'move',layer:'title',x:20,y:80}:{op:'setStyle',layer:'title',style:{fill:'#113399'}}]});
  return reply('好');
 }});
 await x.send('做一张海报');x.boot();await x.send('只改标题颜色');await x.send('你好');
 assert.equal(x.calls[2].at(-1).content[1].type,'image_url');
 for(const n of [3,4])assert.match(x.calls[n].findLast(m=>m.role==='tool').content,/COLOR_ONLY/);
 assert.equal(x.sent.filter(p=>p.kind==='image').length,2);assert.equal(x.calls.at(-1).at(-1).content,'你好');assert.deepEqual(x.errors,[]);
 await x.send('太土了，再大胆点');assert.equal(x.calls.at(-1).at(-1).content[1].type,'image_url');
});
test('含未授权照片的项目跨轮改色只给模型灰框，实际成稿保留照片和人工核对提示',async t=>{
 let c;
 const x=await setup(t,{call:({messages},n)=>{
  if(n===1)return tool('workspace',{action:'open',project:c.project});
  if(n===3)return tool('revise',{reason:'改标题配色',ops:[{op:'setStyle',layer:'title',style:{fill:'#113399'}}]});
  if(n===4)return review(messages);
  return reply('请看标题');
 }});
 const service=require('./projects').projects({db:x.db,check:a=>x.db.authorize(a),may:async()=>true});
 c=await service.start(require('./config').context(cfg,{user:'u',chat:'ch',task:'fixture'}),'照片校样');
 const buffer=await sharp({create:{width:220,height:220,channels:3,background:'#ff00ff'}}).png().toBuffer();
 const {id}=await service.editorCallbacks().upload(c,{buffer,mime:'image/png'});
 const layers=[{id:'photo',type:'image',assetRef:id,crop:'cover',box:{x:0,y:0,w:320,h:220},style:{fill:'#FFFFFF'}},
  {id:'title',type:'text',text:'开放日',box:{x:20,y:220,w:280,h:80},style:{fill:'#222222',fontSize:34}}];
 await service.save(c,{spec:{w:320,h:320,layers}});
 await x.send('打开项目');await x.send('只改标题颜色');assert.deepEqual(x.errors,[]);
 const pixel=b=>sharp(b).extract({left:100,top:100,width:1,height:1}).removeAlpha().raw().toBuffer();
 for(const index of [2,3]){
  const uri=x.calls[index].at(-1).content[1].image_url.url;
  const rgb=await pixel(Buffer.from(uri.split(',')[1],'base64'));
  assert.ok(rgb.every(n=>n>175&&n<210));assert.match(JSON.stringify(x.calls[index]),/灰框/);
 }
 assert.deepEqual([...await pixel(x.sent.find(p=>p.kind==='image').buffer)],[255,0,255]);
 assert.ok(x.sent.some(p=>p.text?.includes('人工核对原图')));
});
test('绘图请求超时只回提示，暂停指令立即中断等待且不补发',async t=>{
 const started=Promise.withResolvers();
 const x=await setup(t,{call:({signal},n)=>{
  if(n===1)throw new DOMException('offline','TimeoutError');
  started.resolve(signal);return new Promise((resolve,reject)=>signal.addEventListener('abort',()=>reject(signal.reason),{once:true}));
 }});
 await x.send('做海报');assert.match(x.sent[0].text,/超时/);
 x.app.receive(event('再画一次'));const signal=await started.promise;
 x.app.receive(event('暂停智能对话'));assert.ok(signal.aborted);await x.app.drain();
 assert.equal(x.sent.length,2);assert.match(x.sent.at(-1).text,/已暂停/);
});
test('SVG 入口拒绝混用图层和脚本，安全矢量拆成可编辑图层后仍需看图复核',async t=>{
 const svg='<svg width="320" height="360"><rect id="sky" width="320" height="360" fill="#142434"/><text id="title" x="20" y="80" fill="#FFFFFF" font-size="36">星空</text></svg>';
 const x=await setup(t,{call:({messages},n)=>{
  if(n<=3)return tool('create_draft',{reason:'星空留白',svg:n===2?svg.replace('</svg>','<script>bad</script></svg>'):svg,...(n===1?{layers:[{}]}:{})});
  if(n===4)return review(messages);
  return reply('让标题浮在夜空里');
 }});
 await x.send('画星空海报');assert.deepEqual(x.errors,[]);
 const outputs=x.calls.map(m=>m.findLast(a=>a.role==='tool')?.content).filter(Boolean).map(s=>JSON.parse(s));
 assert.equal(outputs[0].code,'INVALID_SVG');assert.equal(outputs[1].ok,false);
 assert.deepEqual(outputs[2].layers.map(l=>l[0]),['sky','title']);assert.equal(x.calls.length,4);
 assert.equal(x.sent.filter(p=>p.kind==='image').length,1);
});
test('首稿83退回只能重画，二稿通过累计92955时直接用原说明交付，不再调用',async t=>{
 const x=await setup(t,{call:({messages,tools},n)=>{
  assert.ok(!tools.some(t=>t.function.name==='revise'));
  if(n===3){assert.deepEqual(tools.map(t=>t.function.name),['create_draft']);assert.match(messages.at(-1).content,/create_draft/);}
  const response=n===1?poster('paper'):n===2?review(messages,{scores:{idea:15,impact:17,composition:14,typography:14,detail:9,brand:9,reach:5}}):n===3?poster('orbit'):review(messages);
  return {...response,usage:{total_tokens:[20000,20000,40000,12955][n-1]}};
 }});
 await x.send('画张海报');assert.equal(x.calls.length,4);assert.deepEqual(x.errors,[]);
 assert.equal(x.events.filter(([k])=>k==='model_ok').reduce((sum,[,num])=>sum+num,0),92955);
 assert.equal(JSON.parse(x.calls[2].at(-1).content).total,83);
 assert.deepEqual(x.sent.map(p=>p.kind),['text','text','image']);assert.equal(x.sent[0].text,'以光影为焦点');assert.equal(x.sent[1].caption,1);
});
test('达到90000且仍未通过时不调用下一轮，不发图并说明额度限制',async t=>{
 const x=await setup(t,{call:({messages},n)=>({...n===1?poster('paper'):review(messages,{fatal:true}),usage:{total_tokens:45000}})});
 await x.send('做海报');assert.equal(x.calls.length,2);assert.deepEqual(x.sent.map(p=>p.kind),['text']);assert.match(x.sent[0].text,/用量限制/);
});
test('只改标题颜色、只换日期、其余保持原样，整批拒绝夹带的跨层操作',async t=>{
 const color=(layer,fill)=>({op:'setStyle',layer,style:{fill}});
 const move={op:'move',layer:'title',x:120,y:240},date={op:'replaceText',layer:'date',value:'周五'};
 const allowed=[color('title','#101122'),date,color('title','#0033FF')];
 const extra=[color('date','#FF1111'),move,color('date','#228833')];
 const x=await setup(t,{call:({messages},n)=>{
  if(n===1)return tool('create_draft',{theme:'paper',title:'开放日',date:'周三',reason:'校园光影'});
  if(n===2||(n-2)%3===0)return review(messages);
  const i=Math.floor((n-3)/3);return tool('revise',{reason:'单层修改',ops:(n-3)%3===0?[allowed[i],extra[i]]:[allowed[i]]});
 }});
 for(const s of ['画一张海报','只改标题颜色，其他不动','只把日期换成周五，别动其他地方','标题改成蓝色，其余保持原样'])await x.send(s);
 assert.deepEqual(x.errors,[]);assert.equal(x.sent.filter(p=>p.kind==='image').length,4);
 for(const i of [3,6,9])assert.match(x.calls[i].at(-1).content,/LAYER_ONLY/);
});
module.exports={cfg,event};
