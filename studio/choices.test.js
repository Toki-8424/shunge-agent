'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {unpack}=require('./choices'),{runtime}=require('./runtime'),{openStore}=require('./store'),{hash,MODEL}=require('./config');
const sharp=require('sharp');
const {review}=require('./review-fixture');
const directory=[{tenant:'personal',space:'private',members:{owner:['owner','reviewer','editor']},chats:{private:['owner']},privateChats:['private'],aclRev:1}];
const cfg={interactive:true,mode:'personal',model:{id:MODEL,vision:true,tools:true},origin:'http://127.0.0.1:39388',policy:{retentionDays:30},owner:hash('chat','me'),directory};
function tool(name,args){return {calls:[{id:name,function:{name,arguments:JSON.stringify(args)}}]};}
const reply=text=>({text,calls:[]});
async function fixture(t,options={}){
 const db=await openStore({dir:'memory://',strict:true,key:Buffer.alloc(32,3)});await db.configureSpace(directory[0]);const sent=[],logs=[],calls=[];let n=0;
 const app=runtime({cfg:{...cfg,origin:options.origin||cfg.origin},db,report:(...a)=>logs.push(a),call:async({messages})=>{calls.push(structuredClone(messages));return options.call?.(messages,calls.length)??reply('你更喜欢哪种感觉？\n[[选项|青春纪实|电影质感|极简留白]]');},transport:{image:options.image,send:async(c,p)=>{await p.beforeReply?.();options.before?.(p);sent.push(p);return {messageId:'r'+sent.length};}},search:options.search});
 t.after(async()=>{app.close();await app.drain();await db.close();});
 async function send(text){n++;app.receive({event_id:'e'+n,sender:{sender_type:'user',sender_id:{open_id:'me'}},message:{message_id:'m'+n,chat_id:'chat',chat_type:'p2p',message_type:'text',content:JSON.stringify({text}),create_time:String(Date.now())}});await app.drain();}
 async function tap(index,label,override={}){const value=sent[index-1]?.card?.elements.flatMap(e=>e.actions||[]).find(b=>b.text.content===label)?.value;assert.ok(value,JSON.stringify([label,sent[index-1]?.card,logs]));const res=await app.action({operator:{open_id:'me'},event_id:'tap'+(++n),context:{open_chat_id:'chat',open_message_id:'r'+index},action:{value},...override});await app.drain();return res.toast.type;}
 return {app,sent,logs,calls,send,tap};
}
test('首条发图，按次分析、授权和清除互不妨碍',async t=>{
 const x=await fixture(t,{image:()=>sharp({create:{width:240,height:280,channels:3,background:'green'}}).jpeg().toBuffer()});
 x.app.receive({event_id:'img',sender:{sender_type:'user',sender_id:{open_id:'me'}},message:{message_id:'photo',chat_id:'chat',chat_type:'p2p',message_type:'image',content:JSON.stringify({image_key:'pic'}),create_time:String(Date.now())}});await x.app.drain();
 for(const label of ['分析配色','授权本图识别','忘记本图'])await x.tap(1,label);
 assert.equal(x.calls.length,2,JSON.stringify(x.logs));assert.ok(!JSON.stringify(x.calls[0]).includes('image_url'));assert.ok(JSON.stringify(x.calls[1]).includes('image_url'));assert.match(x.sent.at(-1).text,/清除/);
});
test('真实画布入口送审，明确未发后手动重试，同版只成功一次',async t=>{
 const server=require('node:http').createServer();await new Promise(ok=>server.listen(0,'127.0.0.1',ok));t.after(()=>server.close());
 const origin='http://127.0.0.1:'+server.address().port;let attempts=0;
  const x=await fixture(t,{origin,call:(m,n)=>n===1?tool('create_draft',{theme:'paper',title:'开放日',reason:'建筑留白'}):n===2?review(m):reply('看这一版'),before:p=>{if(p.kind==='illustration'&&p.card.header&&++attempts===1)throw Object.assign(Error(),{definitelyNotSent:true});}});server.on('request',x.app.editor.handler);
 await x.send('做海报');await x.tap(1,'打开画布');const ticket=x.sent.at(-1).text.split('#')[1];let cookie='';
 const post=(path,body)=>fetch(origin+path,{method:'POST',headers:{origin,cookie,'content-type':'application/json'},body:JSON.stringify(body)});
 const init=await post('/editor/start',{ticket});cookie=init.headers.getSetCookie()[0].split(';')[0];const {target}=await init.json();const {version}=await (await post(target+'load',{})).json();assert.ok(version);
 for(const status of [502,200,200])assert.equal((await post(target+'review',{baseVersion:version})).status,status);
 assert.equal(attempts,2);assert.equal(x.sent.at(-1).kind,'illustration');
});
test('动态短选项只取普通设计偏好，禁止付费审批、重复或长标签',()=>{assert.deepEqual(unpack('试试？\n[[选项|人文感|人文感|批准付款|重来一次]]'),{text:'试试？',labels:['人文感','重来一次']});});
test('提问→点选→补充意见，拒错卡、换人、重放',async t=>{
 const x=await fixture(t);await x.send('做开放日海报，什么方向好？');assert.equal(x.sent.length,1);assert.doesNotMatch(JSON.stringify(x.sent[0].card),/\[\[/);
 assert.equal(await x.tap(1,'电影质感',{context:{open_message_id:'different',open_chat_id:'chat'}}),'error');assert.equal(await x.tap(1,'电影质感',{operator:{open_id:'other'}}),'error');
 assert.equal(await x.tap(1,'电影质感'),'info');assert.equal(x.calls[1].at(-1).content,'电影质感');await x.tap(1,'青春纪实');assert.equal(x.calls.length,2);await x.send('但我要大胆一点');assert.match(JSON.stringify(x.calls[2]),/电影质感/);assert.doesNotMatch(JSON.stringify(x.calls[2].slice(1)),/\[\[/);
 await x.send('清除对话');await x.tap(2,'青春纪实');assert.equal(x.calls.length,3);assert.match(x.sent.at(-1).text,/最新/);
});
test('检索图卡同屏、点击借色、原位连续追问且不泄图',async t=>{
 const b=await sharp({create:{width:220,height:280,channels:3,background:'purple'}}).jpeg().toBuffer();
 const x=await fixture(t,{search:async()=>[{title:'教育直播',source:'www.sucai999.com',url:'https://www.sucai999.com/sucai/123.html',permissions:{preview:true},buffer:b}],call:(m,n)=>{
 if(n===1)return tool('search_references',{query:'直播海报'});if(n===2)return tool('show_references',{ids:[JSON.parse(m.at(-1).content).matches[0].id],captions:['紫色收住背景。']});return reply('这张配色值得借。');}});
 await x.send('帮我找个参考');assert.equal(x.sent.length,1);assert.equal(x.sent[0].kind,'illustration');const content=JSON.stringify(x.sent[0].card);for(const s of ['这张配色值得借','紫色收住背景','123.html','__SG_IMAGE__'])assert.ok(content.includes(s));await x.tap(1,'借用配色');assert.match(x.calls.at(-1).at(-1).content,/第1张的配色/);assert.doesNotMatch(JSON.stringify(x.calls),/image_url/);
});
test('Behance 仅给浏览入口，下一轮 MotionSites 图卡不混站，外部图不传模型',async t=>{
 const url='https://motionsites.ai/design/print-gallery';
 const buffer=await sharp({create:{width:960,height:720,channels:3,background:'purple'}}).jpeg().toBuffer();
 const seen=[];
 const x=await fixture(t,{search:async({site})=>{
  seen.push(site);return [url+'?token=bad','https://www.sucai999.com/sucai/9.html',url].map(link=>({title:'网页动效',source:'wrong',url:link,permissions:{preview:true},buffer}));
 },call:(m,n)=>{
  if(n===1)return tool('search_references',{site:'Behance',query:'教育品牌'});
  if(n===3)return tool('search_references',{site:'motionsites.ai',query:'网页动效'});
  if(n===4)return tool('show_references',{ids:JSON.parse(m.at(-1).content).matches.map(r=>r.id)});
  return reply('请看参考。');
 }});
 await x.send('Behance 教育品牌');assert.equal(x.sent.length,1);assert.match(JSON.stringify(x.sent[0]),/www\.behance\.net\/search/);assert.deepEqual(seen,[]);
 await x.send('motionsites.ai 网页动效');assert.deepEqual(seen,['motionsites.ai']);assert.equal(x.sent.length,2);
 const card=JSON.stringify(x.sent[1].card);assert.ok(card.includes(url));assert.ok(card.includes('查看原作 · motionsites.ai'));assert.ok(card.includes('继续浏览'));
 assert.doesNotMatch(card,/behance|sucai999|wrong|token=bad/);assert.doesNotMatch(JSON.stringify(x.calls),/image_url/);
});
test('站酷平面作品保留真实详情页，卡片不出现图片地址或签名',async t=>{
 const url='https://www.zcool.com.cn/work/ZNzQ1ODI1NzY=.html';
 const live=process.env.SHUNGE_PUBLIC_SEARCH_TEST==='1';
 const x=await fixture(t,{search:async args=>{
  assert.ok(['https://www.zcool.com.cn','https://img.zcool.cn'].every(o=>args.origins.includes(o)));
  if(live)return require('./search').search(args);
  const buffer=await sharp({create:{width:960,height:720,channels:3,background:'navy'}}).jpeg().toBuffer();
  return [{title:'包装设计',source:'www.zcool.com.cn',url,imageUrl:'https://img.zcool.cn/sample?signature=bad',permissions:{preview:true},buffer}];
 },call:(m,n)=>{
  if(n===1)return tool('search_references',{site:'站酷',query:'包装设计'});
  if(n===2){const match=JSON.parse(m.at(-1).content).matches?.[0];return match?tool('show_references',{ids:[match.id]}):reply('未取得预览。');}
  return reply('请看包装参考。');
 }});
 await x.send('站酷包装设计');assert.equal(x.sent.length,1);assert.equal(x.sent[0].kind,'illustration');
 const content=JSON.stringify(x.sent[0].card);assert.match(content,/查看原作 · www\.zcool\.com\.cn/);assert.match(content,/www\.zcool\.com\.cn\/work\//);
 if(!live)assert.ok(content.includes(url));
 assert.doesNotMatch(content+JSON.stringify(x.calls),/img\.zcool\.cn|signature=|image_url/);
});
test('模型提交安全 SVG 试排，看到渲染图并复核后才出图卡',async t=>{
 const svg='<svg width="720" height="960"><rect id="base" width="720" height="960" fill="#102040"/><circle cx="400" cy="520" r="210" fill="#FF8866"/><text id="title" x="40" y="120" font-size="72" fill="#FFFFFF">海岸线</text></svg>';
 const x=await fixture(t,{call:(m,n)=>{
  if(n===1)return tool('create_draft',{svg,reason:'深蓝海岸与暖色落日'});
  if(n===2)return review(m);
  return reply('请看落日这一稿。');
 }});
 await x.send('用 SVG 设计海岸线主题海报');
 const trial=x.calls[1].findLast(m=>m.role==='tool');assert.ok(JSON.parse(trial.content).draftId);
 assert.ok(x.calls[1].at(-1).content.some(p=>p.type==='image_url'));
 assert.equal(x.sent.length,1);assert.equal(x.sent[0].kind,'illustration');
 assert.equal(x.calls.length,2);assert.equal(x.sent[0].card.elements.filter(el=>el.text?.content?.includes('深蓝海岸与暖色落日')).length,1);
 assert.doesNotMatch(JSON.stringify(x.sent[0].card),/<svg|<rect/);
});
test('自由文字→草稿图卡→改一改→优化',async t=>{
  const x=await fixture(t,{call:(m,n)=>n===1?tool('create_draft',{title:'开放日',date:'12月28日',theme:'paper',reason:'建筑留白'}):n===2?review(m):reply('想先看哪个细节？')});await x.send('画一张海报');assert.equal(x.sent.length,1);assert.equal(x.sent[0].kind,'illustration');
  await x.tap(1,'改一改');await x.tap(2,'优化排版');assert.equal(x.calls.length,3);const content=x.calls[2].at(-1).content;assert.match(content[0].text,/留白/);assert.ok(content.some(p=>p.type==='image_url'));
 await x.tap(1,'打开画布');assert.match(x.sent.at(-1).text,/editor\/#/);
});
test('一张审核卡上合并图文，三次确认后只交付一次',async t=>{
  const x=await fixture(t,{call:(m,n)=>n===1?tool('create_draft',{title:'开放日',date:'12月28日',theme:'paper',reason:'建筑留白'}):n===2?review(m):n===3?tool('proof',{action:'review'}):reply('看看这版')});await x.send('画一张海报');await x.send('提交审核');assert.equal(x.sent.length,2);assert.equal(x.sent[1].kind,'illustration');
 for(const [i,label] of ['确认文案与扫码目标','确认素材与肖像授权','确认视觉与版式','交付本版及源文件'].entries())await x.tap(i+2,label);
 assert.equal(x.sent.filter(p=>p.kind==='file').length,2,JSON.stringify(x.logs));await x.tap(5,'交付本版及源文件');assert.equal(x.sent.filter(p=>p.kind==='file').length,2);
});
