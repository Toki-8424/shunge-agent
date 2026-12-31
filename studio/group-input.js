'use strict';

const isImageKey=value=>typeof value==='string'&&/^img_[A-Za-z0-9_-]{1,252}$/.test(value);
const isId=value=>typeof value==='string'&&/^[A-Za-z0-9_-]{1,256}$/.test(value);
const timestamp=value=>typeof value==='string'&&/^\d{1,16}$/.test(value)?Number(value):value;
const validTime=value=>Number.isSafeInteger(value)&&value>0;

function atText(node,mentions){
  const found=Array.isArray(mentions)&&mentions.find(x=>/^@_user_\d+$/.test(x?.key)&&
    (x.key===node.user_id||x.id?.open_id===node.user_id&&isId(node.user_id)));
  return found?` ${found.key} `:' @成员 ';
}

// Keep image order both within each paragraph and across the entire post.
function parseMessage(m){
  if(typeof m?.content!=='string'||m.content.length>65536)return null;
  let body;
  try{body=JSON.parse(m.content);}catch{return null;}
  if(!body||typeof body!=='object'||Array.isArray(body))return null;
  const imageKeys=[],paragraphs=[];
  let title='';
  if(m.message_type==='text'){
    if(typeof body.text!=='string'||!body.text.trim())return null;
    paragraphs.push({text:body.text.trim(),imageKeys:[]});
  }else if(m.message_type==='image'){
    if(!isImageKey(body.image_key))return null;
    imageKeys.push(body.image_key);
    paragraphs.push({text:'',imageKeys:[body.image_key]});
  }else if(m.message_type==='post'){
    const post=body.content?body:body.zh_cn??body.en_us??body.ja_jp;
    if(!Array.isArray(post?.content)||(post.title!==undefined&&typeof post.title!=='string'))return null;
    title=(post.title||'').trim();
    for(const line of post.content){
      if(!Array.isArray(line))return null;
      const keys=[];let text='';
      for(const node of line){
        if(typeof node?.tag!=='string')return null;
        switch(node.tag){
          case 'text':case 'a':case 'md':case 'code_block':
            if(typeof node.text!=='string')return null;
            text+=node.text;break;
          case 'at':text+=atText(node,m.mentions);break;
          case 'img':
            if(!isImageKey(node.image_key))return null;
            keys.push(node.image_key);imageKeys.push(node.image_key);
            text+=`[图${imageKeys.length}]`;break;
          case 'hr':text+='\n';break;
          case 'emotion':text+='[表情]';break;
          default:text+='[未解析内容]';
        }
      }
      paragraphs.push({text:text.trim(),imageKeys:keys});
    }
  }else return null;
  const text=[title,...paragraphs.map(p=>p.text)].join('\n').trim();
  return text||imageKeys.length?{title,text,imageKeys,paragraphs}:null;
}

function authorized(c){
  return c?.team===true&&c.discussion===true&&validTime(c.discussionAt)&&
    c.privateChat!==true&&(c.chatType===undefined||c.chatType==='group')&&
    (c.chat===undefined||c.chat===c.rawChat)&&
    isId(c.rawChat)&&c.rawChat.startsWith('oc_')&&Array.isArray(c.audience)&&
    isId(c.actor)&&c.audience.includes(c.actor);
}
function canReadImage(c,key){
  const m=c.sourceMessage,time=timestamp(m?.create_time);
  return authorized(c)&&isId(c.sourceActor)&&c.audience.includes(c.sourceActor)&&
    m?.chat_type==='group'&&m.chat_id===c.rawChat&&m.message_id===c.messageId&&
    !m.deleted&&!m.updated&&(m.update_time===undefined||[0,time].includes(timestamp(m.update_time)))&&
    validTime(time)&&time>c.discussionAt&&isImageKey(key)&&parseMessage(m)?.imageKeys.includes(key);
}

function fail(reason){
  const code='FEISHU_HISTORY_'+reason;
  throw Object.assign(Error(code),{code});
}
function checkActive(c){
  if(c?.signal?.aborted)fail('ABORTED');
  if(!authorized(c))fail('DENIED');
}
function apiFailure(code,status){
  if(status===403||status===401||[99991672,99991679,230002].includes(code))fail('DENIED');
  if(status===404)fail('UNAVAILABLE');
  fail('FAILED');
}

function toEvent(c,item,start,until){
  if(item?.chat_id!==c.rawChat)fail('DENIED');
  if(!isId(item.message_id))fail('INVALID');
  if(item.deleted||!['text','post','image'].includes(item.msg_type))return null;
  const time=timestamp(item.create_time),s=item.sender;
  if(!validTime(time))fail('INVALID');
  if(time<=start||time>until||s?.sender_type!=='user'||s.id_type!=='open_id'||
    !isId(s.id)||!c.audience.includes(s.id)||(s.tenant_key!==undefined&&s.tenant_key!==c.sourceTenant))return null;
  if(item.update_time!==undefined){
    const update=timestamp(item.update_time);
    if(!(update===0&&!item.updated)&&(!validTime(update)||update<time||update>until))return null;
  }else if(item.updated)return null;
  const message={message_id:item.message_id,chat_id:c.rawChat,chat_type:'group',create_time:String(time),
    message_type:item.msg_type,content:item.body?.content,updated:!!item.updated||timestamp(item.update_time)>time};
  for(const field of ['parent_id','root_id','thread_id'])if(item[field]){
    if(!isId(item[field]))fail('INVALID');
    message[field]=item[field];
  }
  if(item.mentions!==undefined){
    if(!Array.isArray(item.mentions))fail('INVALID');
    message.mentions=item.mentions.map(x=>{
      if(typeof x?.key!=='string')fail('INVALID');
      return {key:x.key,id:x.id_type==='open_id'&&isId(x.id)?{open_id:x.id}:{}};
    });
  }
  if(!parseMessage(message))fail('INVALID');
  return {event_id:'history_'+item.message_id,message,sender:{sender_type:'user',sender_id:{open_id:s.id},tenant_key:s.tenant_key??c.sourceTenant}};
}

async function history(im,c,{since=c?.discussionAt,until,limit=30,parentId}={}){
  checkActive(c);
  if(!Number.isSafeInteger(since)||since<0||!validTime(until)||!Number.isInteger(limit)||limit<1||limit>100)fail('INVALID');
  const start=Math.max(since,c.discussionAt),single=parentId!==undefined;
  if(start>=until)fail('DENIED');
  if(single&&!isId(parentId))fail('INVALID');
  const method=single?'get':'list';
  if(typeof im?.message?.[method]!=='function')fail('UNAVAILABLE');
  const bound={rawChat:c.rawChat,sourceTenant:c.sourceTenant,actor:c.actor,discussionAt:c.discussionAt,aclRev:c.aclRev};
  const members=new Set(c.audience);
  function checkBound(){
    checkActive(c);
    const current=new Set(c.audience);
    if(Object.keys(bound).some(k=>c[k]!==bound[k])||members.size!==c.audience.length||
      current.size!==members.size||!c.audience.every(member=>members.has(member)))fail('DENIED');
  }
  const rows=[],ids=new Set(),tokens=new Set();let page_token;
  // Feishu accepts seconds. Check each response at millisecond precision before parsing content.
  for(let page=0;page<4;page++){
    checkBound();
    const payload=single?{path:{message_id:parentId},params:{user_id_type:'open_id'}}:
      {params:{container_id_type:'chat',container_id:c.rawChat,start_time:String(Math.floor(start/1000)),
        end_time:String(Math.floor(until/1000)+1),sort_type:'ByCreateTimeDesc',page_size:Math.min(limit,50),
        ...(page_token?{page_token}:{})}};
    let response;
    try{response=await im.message[method](payload);}
    catch(err){checkBound();apiFailure(err?.response?.data?.code??err?.code,err?.response?.status);}
    checkBound();
    if(!Number.isInteger(response?.code))fail('INVALID');
    if(response.code!==0)apiFailure(response.code);
    const d=response.data;
    if(!Array.isArray(d?.items)||(!single&&typeof d.has_more!=='boolean'))fail('INVALID');
    if(single&&!d.items.length)fail('UNAVAILABLE');
    if(single&&(d.items.length!==1||d.items[0]?.message_id!==parentId))fail('DENIED');
    if(!single&&d.items.length>50)fail('INVALID');
    for(const item of d.items){
      const event=toEvent(c,item,start,until);
      if(!event||ids.has(item.message_id))continue;
      ids.add(item.message_id);rows.push(event);
    }
    if(single&&!rows.length)fail(d.items[0].deleted?'UNAVAILABLE':'DENIED');
    if(single||!d.has_more||rows.length>=limit)return rows.sort((a,b)=>a.message.create_time-b.message.create_time).slice(-limit);
    page_token=d.page_token;
    if(typeof page_token!=='string'||!page_token.trim()||page_token.length>4096||tokens.has(page_token))fail('INVALID');
    tokens.add(page_token);
  }
  fail('LIMIT');
}
module.exports={parseMessage,isImageKey,canReadImage,history};
