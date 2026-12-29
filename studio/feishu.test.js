'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {Readable}=require('node:stream');
const sharp=require('sharp');
const {createTransport}=require('./feishu');
const ctx={tenant:'t',actor:'a',rawChat:'oc_sample',messageId:'om_original',privateChat:false};
const mock=im=>createTransport({client:{im}});
test('实际 SDK 本机报文，图片和附件包含文件名及完整字节',async t=>{
 const sdk=require('@larksuiteoapi/node-sdk');const frames=[];
 const server=require('node:http').createServer(async(req,res)=>{
  const chunks=[];for await(const chunk of req)chunks.push(chunk);
  if(/\/(images|files)$/.test(req.url))frames.push(Buffer.concat(chunks));
  res.setHeader('content-type','application/json');res.end(JSON.stringify({code:0,tenant_access_token:'fixture',expire:7200,data:{image_key:'img',file_key:'f',message_id:'sent'}}));
 });await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>server.close());
 const client=new sdk.Client({appId:'mock',appSecret:'fake',domain:'http://127.0.0.1:'+server.address().port,loggerLevel:sdk.LoggerLevel.error});const tr=createTransport({client});
 const buffer=await sharp({create:{width:10,height:20,channels:3,background:'green'}}).png().toBuffer();
 for(const kind of ['image','file'])await tr.send(ctx,{kind,name:'原稿.png',buffer,uuid:kind});
 assert.equal(frames.length,2);for(const frame of frames){assert.ok(frame.includes(buffer));assert.match(frame.toString('latin1'),/filename="\w+\.png"/);}
});
test('图文混排经真实 SDK 回环上传并原消息回复，图片占位符不污染文字和按钮',async t=>{
  const sdk=require('@larksuiteoapi/node-sdk'),events=[],calls=[];
  const server=require('node:http').createServer(async(req,res)=>{
    const chunks=[];for await(const chunk of req)chunks.push(chunk);
    const path=new URL(req.url,'http://127.0.0.1').pathname;
    const bytes=Buffer.concat(chunks);
    let response;
    if(path.endsWith('/images')){
      events.push('upload');calls.push({path,bytes});response={code:0,data:{image_key:'img_actual'}};
    }else if(path.endsWith('/reply')){
      events.push('reply');calls.push({path,data:JSON.parse(bytes)});response={code:0,data:{message_id:'om_card',chat_id:ctx.rawChat}};
    }else response={code:0,tenant_access_token:'fixture',expire:7200};
    res.setHeader('content-type','application/json');res.end(JSON.stringify(response));
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));t.after(()=>server.close());
  const client=new sdk.Client({appId:'mock',appSecret:'fake',domain:'http://127.0.0.1:'+server.address().port,loggerLevel:sdk.LoggerLevel.error});
  const buffer=await sharp({create:{width:12,height:22,channels:3,background:'red'}}).jpeg().toBuffer();
  const placeholder='__SG_IMAGE__';
  const card={elements:[{tag:'img',img_key:placeholder,alt:{tag:'plain_text',content:placeholder}},
    {tag:'div',text:{tag:'plain_text',content:'第三张 '+placeholder}},
    {tag:'action',actions:[{tag:'button',value:{tag:'img',img_key:placeholder}}]},
    {tag:'column_set',columns:[{tag:'column',elements:[{tag:'img',img_key:'img_keep'}]}]}]};
  const original=structuredClone(card);
  const result=await createTransport({client}).send(ctx,{kind:'illustration',buffer,card,slot:3,uuid:'u3',
    onUploaded:async()=>events.push('uploaded'),beforeReply:async()=>events.push('checked')});
  assert.deepEqual(result,{messageId:'om_card'});
  assert.deepEqual(events,['upload','uploaded','checked','reply']);
  assert.equal(calls.length,2);assert.ok(calls[0].bytes.includes(buffer));
  assert.match(calls[0].bytes.toString('latin1'),/filename="preview\.jpg"/);
  assert.equal(calls[1].path,'/open-apis/im/v1/messages/om_original/reply');
  assert.deepEqual(card,original);original.elements[0].img_key='img_actual';
  assert.deepEqual(calls[1].data,{msg_type:'interactive',uuid:'u3',content:JSON.stringify(original)});
});
test('图文卡片缺占位、上传失败、撤权或回执失败均不重复提交',async()=>{
  const part={kind:'illustration',card:{elements:[{tag:'img',img_key:'__SG_IMAGE__'}]},buffer:Buffer.of(1),uuid:'illustration',slot:1};
  let uploads=0,notified=0,replies=0;
  const tr=mock({image:{create:async()=>++uploads===1?{code:1}:{image_key:'img_ok'}},
    message:{reply:async()=>{replies++;return {code:7};}}});
  const fail=extra=>assert.rejects(tr.send(ctx,{...part,onUploaded:async()=>notified++,...extra}),{code:'FEISHU_SEND_FAILED'});
  await fail({card:{elements:[{tag:'div',img_key:'__SG_IMAGE__'}]}});
  assert.equal(uploads,0);
  await fail({});assert.equal(notified,0);
  await fail({beforeReply:async()=>{throw Error('revoked');}});assert.equal(replies,0);
  await fail({});assert.deepEqual([uploads,notified,replies],[3,2,1]);
});
test('四类消息各回复原消息一次，上传回执按 SDK 结构读取',async()=>{
  const sent=[],buffer=Buffer.from('fake');
  const tx=mock({message:{reply:async p=>{sent.push(p);return {code:0,data:{message_id:'om_ok',chat_id:ctx.rawChat}};}},
    image:{create:async p=>{assert.equal(p.data.image_type,'message');assert.deepEqual(await require('node:stream/consumers').buffer(p.data.image),buffer);return {image_key:'img_sample'};}},
    file:{create:async p=>{assert.equal(p.data.file_name,'原稿.zip');assert.equal(p.data.file_type,'stream');assert.deepEqual(await require('node:stream/consumers').buffer(p.data.file),buffer);return {file_key:'file_sample'};}}});
  for(const kind of ['text','image','file','card'])assert.deepEqual(await tx.send(ctx,{kind,uuid:kind,buffer,text:'开学',name:'原稿.zip',card:{elements:[]}}),{messageId:'om_ok'});
  assert.deepEqual(sent.map(p=>[p.path.message_id,p.data.uuid,p.data.msg_type,JSON.parse(p.data.content)]),[
    ['om_original','text','text',{text:'开学'}],['om_original','image','image',{image_key:'img_sample'}],
    ['om_original','file','file',{file_key:'file_sample'}],['om_original','card','interactive',{elements:[]}]]);
});
test('错误回执、空上传、取消、错误群均不认交付，不重试或回显异常',async()=>{
  const part={kind:'text',uuid:'u',text:'测试'};
  for(const r of [{code:1,data:{message_id:'x'}},{code:0,data:{}},{data:{message_id:'x'}},{code:0,data:{message_id:'x',chat_id:'other'}},null]){
    let count=0;const tx=mock({message:{reply:async()=>{count++;if(!r)throw Error('private');return r;}}});
    await assert.rejects(tx.send(ctx,part),{message:'FEISHU_SEND_FAILED'});assert.equal(count,1);
  }
  let sent=0;const tx=mock({image:{create:async()=>({code:5,image_key:'invalid'})},message:{reply:()=>sent++}});
  await assert.rejects(tx.send(ctx,{...part,kind:'image',buffer:Buffer.of(1)}));
  await assert.rejects(tx.send({...ctx,signal:AbortSignal.abort()},part));assert.equal(sent,0);
});
test('只从原消息读取图片，限流量、校验位图、消除元数据',async()=>{
  const png=await sharp({create:{width:15,height:20,channels:3,background:'red'}}).withMetadata().png().toBuffer();
  let payload;const open=(b,size=b.length)=>mock({messageResource:{get:async p=>{payload=p;return {headers:{'content-length':String(size)},getReadableStream:()=>Readable.from([b])};}}});
  const meta=await sharp(await open(png).image(ctx,'key')).metadata();assert.equal(meta.format,'jpeg');assert.equal(meta.exif,undefined);
  assert.deepEqual(payload,{path:{message_id:ctx.messageId,file_key:'key'},params:{type:'image'}});
  for(const tx of [open(Buffer.from('<svg/>')),open(png,20e6),open(Buffer.alloc(13e6),1)])await assert.rejects(tx.image(ctx,'key'),{code:'FEISHU_IMAGE_FAILED'});
});
test('群成员严格检查翻页、截断、重复、错误身份类型和总数',async()=>{
  const first={items:[{member_id:'u1'}],member_total:2,has_more:true,page_token:'p'},last={items:[{member_id:'u2',member_id_type:'open_id'}],member_total:2,has_more:false};
  const pages=[];const tx=mock({chatMembers:{get:async p=>{pages.push(p);return {code:0,data:p.params.page_token?last:first};}}});
  assert.deepEqual(await tx.audience({...ctx,privateChat:true}),['a']);assert.deepEqual(await tx.audience(ctx),['u1','u2']);
  assert.equal(pages.length,2);assert.equal(pages[1].params.page_token,'p');assert.equal(pages[0].path.chat_id,ctx.rawChat);
  for(const data of [first,{...first,page_token:''},last,{...last,member_total:1,trigger_security_conf_limit:true},{...last,member_total:1,items:[{member_id:'a',member_id_type:'user_id'}]},{...first,items:[]}]){
    await assert.rejects(mock({chatMembers:{get:async()=>({code:0,data})}}).audience(ctx),{code:'FEISHU_AUDIENCE_FAILED'});
  }
});
