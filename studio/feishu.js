'use strict';
const sharp=require('sharp');
const {addAbortSignal}=require('node:stream');
const {createHash}=require('node:crypto');
const groupInput=require('./group-input');
const id=s=>typeof s==='string'&&/^[A-Za-z0-9_-]{1,256}$/.test(s);
function check(ok){if(!ok)throw Error('INVALID_RESPONSE');}
function named(bytes,name){
  // Form-data needs a filename to distinguish an in-memory file from an ordinary field.
  return Object.assign(require('node:stream').Readable.from([bytes]),{name});
}
function guarded(code,fn){return async(...args)=>{
  try{args[0]?.signal?.throwIfAborted();return await fn(...args);}
  catch(err){throw Object.assign(Error(code),{code},err?.definitelyNotSent===true?{definitelyNotSent:true}:{});}
};}
function uploaded(res,key){
  // SDK multipart methods return the inner data object. Also accept a raw API envelope.
  if(res&&Object.hasOwn(res,'code')){check(res.code===0);res=res.data;}
  check(id(res?.[key]));return {[key]:res[key]};
}
function illustration(card){
  // Work on a private JSON copy. Button values and arbitrary text are not components.
  check(Array.isArray(card?.elements));
  const json=JSON.stringify(card);check(Buffer.byteLength(json)<=30*1024);
  const body=JSON.parse(json),targets=[];
  function visit(nodes){
    for(const node of nodes){
      if(node?.tag==='img'&&node.img_key==='__SG_IMAGE__')targets.push(node);
      for(const field of ['elements','columns','actions','img_list'])if(Array.isArray(node?.[field]))visit(node[field]);
    }
  }
  visit(body.elements);check(targets.length>0);
  return key=>{for(const target of targets)target.img_key=key;return body;};
}
function createTransport({client}){
  const im=client.im;
  const send=guarded('FEISHU_SEND_FAILED',async(ctx,part)=>{
    check(id(ctx.messageId)&&id(part.uuid));
    let msg_type=part.kind,body;
    if(msg_type==='text'){
      check(typeof part.text==='string'&&part.text.trim());body={text:part.text};
    }else if(msg_type==='card'){
      check(part.card&&typeof part.card==='object'&&!Array.isArray(part.card));
      msg_type='interactive';body=part.card;
    }else{
      const b=part.buffer;check(Buffer.isBuffer(b)&&b.length);
      if(msg_type==='image'||msg_type==='illustration'){
        check(b.length<=10*1024*1024);
        const bind=msg_type==='illustration'?illustration(part.card):null;
        try{body=uploaded(await im.image.create({data:{image_type:'message',image:named(b,b[0]===137?'preview.png':'preview.jpg')}}),'image_key');}
        catch{throw Object.assign(Error('UPLOAD'),{definitelyNotSent:true});}
        if(bind){body=bind(body.image_key);msg_type='interactive';}
      }else{
        check(msg_type==='file'&&b.length<=30*1024*1024&&typeof part.name==='string'&&/^[^/\\\x00-\x1f]{1,180}$/.test(part.name));
        const suffix=part.name.match(/\.[a-z0-9]{1,8}$/i)?.[0]||'.bin';
        body=uploaded(await im.file.create({data:{file_name:part.name,file_type:'stream',file:named(b,'document'+suffix)}}),'file_key');
      }
    }
    if(['image','file','illustration'].includes(part.kind))await part.onUploaded?.();
    await part.beforeReply?.();
    const content=JSON.stringify(body);check(Buffer.byteLength(content)<=(msg_type==='interactive'?30:150)*1024);
    const uuid=part.uuid.length<=50?part.uuid:createHash('sha256').update(part.uuid).digest('base64url');
    ctx.signal?.throwIfAborted();
    const r=await im.message.reply({path:{message_id:ctx.messageId},data:{msg_type,content,uuid}});
    check(r?.code===0&&id(r.data?.message_id)&&(!ctx.rawChat||!r.data.chat_id||r.data.chat_id===ctx.rawChat));
    return {messageId:r.data.message_id};
  });
  const image=guarded('FEISHU_IMAGE_FAILED',async(ctx,key)=>{
    check(id(ctx.messageId)&&id(key));
    if(ctx.team)check(groupInput.canReadImage(ctx,key));
    const resource=await im.messageResource.get({path:{message_id:ctx.messageId,file_key:key},params:{type:'image'}});
    const stream=resource.getReadableStream(),limit=12*1024*1024;
    const signal=AbortSignal.timeout(30000);
    addAbortSignal(ctx.signal?AbortSignal.any([signal,ctx.signal]):signal,stream);
    const chunks=[];let size=0;
    try{
      check((resource.code===undefined||resource.code===0)&&Number(resource.headers?.['content-length']||0)<=limit);
      for await(const chunk of stream){size+=chunk.length;check(size<=limit);chunks.push(chunk);}
    }finally{stream.destroy();}
    check(size>0);
    const photo=sharp(Buffer.concat(chunks),{limitInputPixels:32e6,failOn:'warning'});
    const meta=await photo.metadata();check(['jpeg','png','webp'].includes(meta.format)&&!(meta.pages>1));
    ctx.signal?.throwIfAborted();
    const bytes=await photo.rotate().resize(4096,4096,{fit:'inside',withoutEnlargement:true}).flatten({background:'#ffffff'}).jpeg({quality:92}).toBuffer();
    ctx.signal?.throwIfAborted();
    if(ctx.team)check(groupInput.canReadImage(ctx,key));
    return bytes;
  });
  async function roster(ctx){
    check(id(ctx.rawChat));
    const members=new Map(),pages=new Set();let page_token,total;
    do{
      ctx.signal?.throwIfAborted();check(pages.size<1000&&!pages.has(page_token));pages.add(page_token);
      const r=await im.chatMembers.get({path:{chat_id:ctx.rawChat},params:{member_id_type:'open_id',page_size:100,check_security_conf:true,...(page_token?{page_token}:{})}});
      const d=r?.data;check(r?.code===0&&Array.isArray(d?.items)&&typeof d.has_more==='boolean'&&!d.trigger_security_conf_limit);
      if(d.member_total!==undefined){total??=d.member_total;check(Number.isSafeInteger(total)&&total===d.member_total);}
      for(const m of d.items){
        check(id(m.member_id)&&(!m.member_id_type||m.member_id_type==='open_id')&&!members.has(m.member_id));
        members.set(m.member_id,m.name);
      }
      if(!d.has_more)break;
      page_token=d.page_token;check(typeof page_token==='string'&&page_token.length>0&&page_token.length<=4096);
    }while(true);
    check(members.size&&(total===undefined||members.size===total));return members;
  }
  // Only overlap is shared. Retire the entry before delivering a result to any waiter.
  const inflight=new Map();
  async function teamRoster({tenant,space,aclRev,rawChat,signal}){
    check(id(rawChat));
    const key=JSON.stringify([tenant,space,aclRev,rawChat]);
    let row=inflight.get(key);
    const forget=()=>{if(inflight.get(key)===row)inflight.delete(key);};
    if(!row){
      row={controller:new AbortController(),waiters:0};
      inflight.set(key,row);
      row.promise=roster({rawChat,signal:row.controller.signal}).finally(forget);
    }
    row.waiters++;
    let abort;
    try{
      const members=signal?await Promise.race([row.promise,new Promise((_,reject)=>{
        abort=()=>reject(signal.reason);
        signal.addEventListener('abort',abort,{once:true});
        if(signal.aborted)abort();
      })]):await row.promise;
      signal?.throwIfAborted();
      return [...members.keys()];
    }finally{
      if(abort)signal.removeEventListener('abort',abort);
      if(--row.waiters===0){forget();row.controller.abort();}
    }
  }
  const audience=guarded('FEISHU_AUDIENCE_FAILED',async ctx=>{
    if(ctx.privateChat===true){check(id(ctx.actor));return [ctx.actor];}
    if(ctx.team===true)return teamRoster(ctx);
    return [...(await roster(ctx)).keys()];
  });
  const botId=guarded('FEISHU_BOT_FAILED',async()=>{
    const r=await client.request({method:'GET',url:'/open-apis/bot/v3/info'});
    check(r?.code===0&&id(r.bot?.open_id)&&r.bot.open_id.startsWith('ou_'));return r.bot.open_id;
  });
  const groupInfo=guarded('FEISHU_GROUP_FAILED',async ctx=>{
    const members=await roster(ctx);
    const r=await im.chat.get({path:{chat_id:ctx.rawChat}});
    check(r?.code===0&&typeof r.data?.name==='string'&&r.data.name.trim());
    return {name:r.data.name,members:[...members].map(([id,name])=>({id,name}))};
  });
  return {send,image,audience,botId,groupInfo,history:(ctx,options)=>groupInput.history(im,ctx,options)};
}
module.exports={createTransport};
