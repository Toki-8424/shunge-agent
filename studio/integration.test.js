'use strict';
const test=require('node:test'),assert=require('node:assert/strict');const sharp=require('sharp');
const {licensed}=require('./search');const {runtime}=require('./runtime');const {openStore}=require('./store');
const catalog={endpoint:'https://library.example/query',key:'fixture',origins:['https://library.example']};
test('飞书 SDK 事件解包→原序图片上传→来源与图片回复→第三张追问',async t=>{
 const sdk=require('@larksuiteoapi/node-sdk'),{createTransport}=require('./feishu'),{hash,MODEL}=require('./config');
 const live=process.env.SHUNGE_PUBLIC_SEARCH_TEST==='1';
 const cfg={mode:'personal',origin:'http://127.0.0.1:39388',owner:hash('chat','actor'),policy:{retentionDays:30},model:{id:MODEL,tools:true,vision:true},directory:[{tenant:'personal',space:'private',members:{owner:['owner']},chats:{private:['owner']},privateChats:['private'],aclRev:1}]};
 cfg.interactive=true;
 const images=new Map(),replies=[],expected=[],messages=[],failures=[];
 const server=require('node:http').createServer(async(req,res)=>{
  try{
   const chunks=[];for await(const b of req)chunks.push(b);const raw=Buffer.concat(chunks);let data;
   if(req.url==='/open-apis/im/v1/images'){
    const body=await new Response(raw,{headers:{'Content-Type':req.headers['content-type']}}).formData();
    assert.equal(body.get('image_type'),'message');const img=body.get('image');assert.equal(img.name,'preview.jpg');
    const bytes=Buffer.from(await img.arrayBuffer());assert.ok(expected[images.size].buffer.equals(bytes));
    assert.equal((await sharp(bytes).metadata()).format,'jpeg');const image_key='img_'+images.size;images.set(image_key,bytes);data={image_key};
   }else if(req.url.endsWith('/reply')){
    const p=JSON.parse(raw.toString());const content=JSON.parse(p.content);assert.ok(!replies.some(a=>a.uuid===p.uuid));
    if(p.msg_type==='image')assert.ok(images.has(content.image_key));
    replies.push({...p,content,path:req.url});data={message_id:'ack'+replies.length,chat_id:'chat'};
   }else assert.equal(req.url,'/open-apis/auth/v3/tenant_access_token/internal');
   res.setHeader('content-type','application/json');res.end(JSON.stringify({code:0,tenant_access_token:'fixture',expire:7200,data}));
  }catch(e){failures.push(e);res.writeHead(400);res.end();}
 });await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>server.close());
 const client=new sdk.Client({appId:'test',appSecret:'fake',domain:'http://127.0.0.1:'+server.address().port,loggerLevel:sdk.LoggerLevel.error});
 const db=await openStore({dir:'memory://',key:Buffer.alloc(32,3),strict:true});await db.configureSpace(cfg.directory[0]);let ids;
 const app=runtime({cfg,db,transport:createTransport({client}),search:async a=>{
  if(live)expected.push(...await require('./search').search(a));
  else for(const n of [1,2,3])expected.push({title:'招生直播海报'+n,buffer:await sharp({create:{width:320,height:460,channels:3,background:['','red','green','blue'][n]}}).jpeg().toBuffer(),permissions:{preview:true},source:'www.sucai999.com',url:`https://www.sucai999.com/sucai/${n}.html`});
  return expected;
 },call:async({messages:m})=>{
  messages.push(structuredClone(m));const ask=(name,args)=>({text:'',calls:[{id:'c'+messages.length,function:{name,arguments:JSON.stringify(args)}}]});
  const tool=m.findLast(row=>row.role==='tool');
  if(messages.length===1)return ask('search_references',{query:'招生直播海报'});
  if(messages.length===2){ids=JSON.parse(tool.content).matches.slice(0,3).map(r=>r.id);return ask('show_references',{ids});}
  if(messages.length===4)return ask('inspect',{id:ids[2]});
  return {text:'参考',calls:[]};
 }});t.after(async()=>{app.close();await app.drain();await db.close();});
 const dispatcher=new sdk.EventDispatcher({loggerLevel:sdk.LoggerLevel.error}).register({'im.message.receive_v1':app.receive});
 async function send(n,text,parent_id){await dispatcher.invoke({schema:'2.0',header:{event_id:'ev'+n,event_type:'im.message.receive_v1'},event:{sender:{sender_type:'user',sender_id:{open_id:'actor'}},message:{message_id:'m'+n,chat_id:'chat',chat_type:'p2p',create_time:String(Date.now()),message_type:'text',content:JSON.stringify({text}),parent_id}}},{needCheck:false});await app.drain();if(failures.length)throw failures[0];}
 await send(1,'找三张招生直播海报');assert.equal(images.size,3);assert.equal(replies.length,4);
 for(let n=0;n<3;n++){const photo=replies[n+1];assert.equal(photo.msg_type,'interactive');assert.ok(JSON.stringify(photo.content).includes(expected[n].url));assert.equal(photo.content.elements.find(e=>e.tag==='img').img_key,'img_'+n);assert.equal(photo.content.elements.find(e=>e.tag==='action').actions.length,3);assert.equal(photo.path,'/open-apis/im/v1/messages/m1/reply');}
 await send(2,'第三张的配色呢','ack4');const inspection=JSON.parse(messages.at(-1).findLast(r=>r.role==='tool').content);assert.equal(inspection.id,ids[2]);assert.equal(inspection.url,expected[2].url);assert.ok(inspection.features.palette.length);
 assert.ok(!JSON.stringify(messages).includes('image_url'));assert.equal(replies.at(-1).path,'/open-apis/im/v1/messages/m2/reply');
});
test('签约图库按指定域和会话用途强制筛权，私图、过期、凭据链接不返回',async()=>{
 const jpeg=(await sharp({create:{width:360,height:400,channels:3,background:'white'}}).composite([{input:Buffer.from('<svg width="200" height="160"><rect width="100%" height="100%" fill="orange"/></svg>')}]).jpeg().toBuffer()).toString('base64');
 const r={url:'https://library.example/work/1',title:'电影海报',expires:Date.now()+600000,licenseId:'license1',permissions:{preview:true,group:true},jpeg};
 const rows=await licensed({...catalog,query:'虚构学校电影海报',group:true,fetchImpl:async(url,opts)=>{assert.equal(url.href,catalog.endpoint);assert.doesNotMatch(opts.body,/虚构/);assert.equal(JSON.parse(opts.body).purpose,'groupPreview');return Response.json({items:[{...r,expires:0},{...r,permissions:{preview:true}},{...r,url:r.url+'?key=1'},{...r,url:'https://unknown.example/work'},r]});}});
 assert.equal(rows.length,1);assert.equal(rows[0].url,r.url);assert.equal(rows[0].permissions.commercial,false);assert.ok(rows[0].buffer.length>0);
});
test('群画布必须由发起人私聊领取，不给群、同事和重放者链接',async t=>{
 const policy=structuredClone(require('./eval/policy.example.json'));Object.assign(policy,{tenant:'corp',audience:{group:true,private:true,chats:['one','two','three']},access:{spaces:['dept'],origins:['https://studio.example']},egress:{model:true,search:false,media:false,origins:['https://model.example']}});Object.assign(policy.assets,{save:true,edit:true,preview:true});
 const d={tenant:'corp',space:'dept',members:{a:['editor'],b:['editor']},chats:{one:['a'],two:['a','b'],three:['b']},privateChats:['one','three'],aclRev:1};
 const cfg={mode:'enterprise',origin:'https://studio.example',policy,feishu:{appId:'cli_fake',appSecret:'fixture'},model:{id:'demo',tools:true,vision:false,url:'https://model.example/v1/chat/completions',maxCharge:0},directory:[d]};
 const db=await openStore({dir:'memory://',strict:true,key:Buffer.alloc(32,4)});await db.configureSpace(d);let n=0;const sent=[],steps=[];
 const app=runtime({cfg,db,report:(k,v)=>steps.push([k,v]),call:async({messages})=>{
  if(messages.some(m=>m.role==='tool')){steps.push(messages.filter(m=>m.role==='tool').map(m=>m.content));return {calls:[],text:'操作完成',actual:0};}
  const ask=(name,args)=>({id:'n'+name,function:{name,arguments:JSON.stringify(args)}});
  return {text:'',actual:0,calls:n===1?[ask('create_draft',{theme:'orbit',title:'开放日',reason:'星空'}),ask('proof',{action:'editor'})]:[ask('group_canvas',{})]};
 },transport:{audience:async()=>['a','b'],send:async(c,p)=>{await p.beforeReply();sent.push([c.chat,p.text]);return {messageId:'sent'+sent.length};}}});
 t.after(async()=>{app.close();await app.drain();await db.close();});
 for(const [chat,user] of [['two','a'],['three','b'],['one','a'],['one','a']]){n++;app.receive({event_id:'e'+n,sender:{sender_type:'user',tenant_key:'corp',sender_id:{open_id:user}},message:{message_id:'m'+n,chat_id:chat,chat_type:chat==='two'?'group':'p2p',message_type:'text',content:JSON.stringify({text:'打开群画布'}),create_time:String(Date.now())}});await app.drain();}
 assert.deepEqual(sent.filter(([_,s])=>s?.includes('/editor/')).map(([c])=>c),['one'],JSON.stringify(steps));
});
