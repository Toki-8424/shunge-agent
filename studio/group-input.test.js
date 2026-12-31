'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {Readable}=require('node:stream');
const sharp=require('sharp');
const {parseMessage}=require('./group-input');
const {createTransport}=require('./feishu');

const transport=message=>createTransport({client:{im:{message}}});
const c={team:true,discussion:true,discussionAt:10001,rawChat:'oc_room',sourceTenant:'local',actor:'ou_a',audience:['ou_a','ou_b']};
const options={since:9000,until:15990,limit:10};
const sender={id:'ou_b',id_type:'open_id',sender_type:'user',tenant_key:'local'};
const row=(time,extra={})=>({message_id:'om_'+time,create_time:String(time),chat_id:c.rawChat,sender,
  msg_type:'text',body:{content:JSON.stringify({text:'虚构讨论'})},...extra});
const page=(items,token)=>({code:0,data:{items,has_more:token!==undefined,page_token:token}});
const parse=(message_type,body,mentions)=>parseMessage({message_type,content:JSON.stringify(body),mentions});
const reject=(promise,reason)=>assert.rejects(promise,{code:'FEISHU_HISTORY_'+reason,message:'FEISHU_HISTORY_'+reason});

test('富文本保留标题、段落、图片次序和提及，不拼入链接目标或成员姓名',()=>{
  const post={title:'标题',content:[[{tag:'at',user_id:'ou_bot'},{tag:'text',text:'看'},
    {tag:'img',image_key:'img_a'}],[{tag:'img',image_key:'img_b'},{tag:'a',text:'乙',href:'hidden'}]]};
  for(const body of [post,{zh_cn:post,en_us:{title:'other',content:[]}}]){
    const value=parse('post',body,[{key:'@_user_1',id:{open_id:'ou_bot'},name:'hidden'}]);
    assert.equal(value.text,'标题\n@_user_1 看[图1]\n[图2]乙');assert.equal(value.title,'标题');
    assert.deepEqual(value.imageKeys,['img_a','img_b']);
    assert.deepEqual(value.paragraphs,[{text:'@_user_1 看[图1]',imageKeys:['img_a']},{text:'[图2]乙',imageKeys:['img_b']}]);
  }
  assert.equal(parse('post',{content:[[{tag:'at',user_id:'@_user_1'}]]}).text,'@成员');
  assert.equal(parse('text',{text:' 示例 '}).text,'示例');
  assert.deepEqual(parse('image',{image_key:'img_v3-fixture'}).imageKeys,['img_v3-fixture']);
  for(const key of ['k','img_','img_../x',[],null])assert.equal(parse('image',{image_key:key}),null);
  for(const body of [{content:[null]},{content:[[{tag:'img'}]]},{content:[[{tag:'text',text:12}]]}])assert.equal(parse('post',body),null);
  assert.equal(parseMessage({message_type:'text',content:'{'}),null);
  assert.equal(parse('text',{text:'a'.repeat(65536)}),null);
});

test('按需查历史，在秒级页面内复核毫秒边界、成员、编辑时间、租户和删除状态',async()=>{
  const calls=[];
  const tx=transport({list:async p=>{calls.push(p.params);return p.params.page_token?
    page([row(15990),row(10002,{parent_id:'om_parent',mentions:[{key:'@_user_1',id:'ou_a',id_type:'open_id',name:'hidden'}]}),row(10001)]):
    page([row(15991),row(15990),row(14000,{deleted:true}),row(13500,{update_time:'16000'}),
      ...[{sender_type:'app'},{id_type:'user_id'},{id:'ou_out'},{tenant_key:'foreign'}].map((s,i)=>row(13000+i,{sender:{...sender,...s}}))],'next');}});
  for(const patch of [{team:false},{discussion:false},{discussionAt:0},{actor:'ou_out'},{rawChat:'invalid'}])
    await reject(tx.history({...c,...patch},options),'DENIED');
  assert.equal(calls.length,0);
  const rows=await tx.history(c,options);
  assert.deepEqual(calls[0],{container_id_type:'chat',container_id:c.rawChat,start_time:'10',end_time:'16',sort_type:'ByCreateTimeDesc',page_size:10});
  assert.equal(calls[1].page_token,'next');
  assert.deepEqual(rows.map(x=>x.message.create_time),['10002','15990']);
  assert.equal(rows[0].message.parent_id,'om_parent');assert.equal(rows[0].sender.sender_id.open_id,'ou_b');
  assert.deepEqual(rows[0].message.mentions,[{key:'@_user_1',id:{open_id:'ou_a'}}]);
});

test('引用只取单条，拒绝跨群、错号、多条、已删除、非成员和授权前消息',async()=>{
  const query=items=>transport({get:async p=>{
    assert.deepEqual(p,{path:{message_id:'om_ref'},params:{user_id_type:'open_id'}});return {code:0,data:{items}};
  }}).history(c,{...options,parentId:'om_ref'});
  const item=row(11000,{message_id:'om_ref'});
  assert.equal((await query([item]))[0].message.message_id,'om_ref');
  const missingTenant=await query([{...item,sender:{...sender,tenant_key:undefined}}]);
  assert.equal(missingTenant[0].sender.tenant_key,c.sourceTenant);
  for(const patch of [{chat_id:'oc_foreign'},{message_id:'om_other'},{sender:{...sender,id:'ou_out'}},{create_time:'10001'}])
    await reject(query([{...item,...patch}]),'DENIED');
  await reject(query([item,item]),'DENIED');await reject(query([]),'UNAVAILABLE');
  await reject(query([{...item,deleted:true}]),'UNAVAILABLE');
});

test('历史保留编辑标记与有效文字，已编辑或删除的来源不能下载图片',async()=>{
  const photo={msg_type:'image',body:{content:JSON.stringify({image_key:'img_safe'})}};
  let downloads=0;
  const tx=createTransport({client:{im:{messageResource:{get:async()=>{downloads++;}},message:{list:async()=>page([
    row(11000,{...photo,updated:true,update_time:'11000'}),row(12000,{...photo,update_time:'12001'}),
    row(13000,{update_time:'13001'}),row(14000,{update_time:'14000'}),row(15000,{...photo,deleted:true})
  ])}}}});
  const events=await tx.history(c,options);
  assert.deepEqual(events.map(e=>e.message.updated),[true,true,true,false]);
  assert.equal(parseMessage(events[2].message).text,'虚构讨论');
  for(const sourceMessage of [events[0].message,events[1].message,{...events[1].message,updated:false,deleted:true}]){
    await assert.rejects(tx.image({...c,sourceActor:'ou_b',messageId:sourceMessage.message_id,sourceMessage},'img_safe'),{code:'FEISHU_IMAGE_FAILED'});
  }
  assert.equal(downloads,0);
});

test('翻页有上限，异常、权限、取消、空结果分开处理，错误不携带原始回执',async()=>{
  let count=0;
  const run=list=>transport({list}).history(c,options);
  await reject(run(async()=>page([],String(++count))),'LIMIT');assert.equal(count,4);
  await reject(run(async()=>page([],'repeat')),'INVALID');
  await reject(run(async()=>page([row(11000,{chat_id:'oc_else'})])),'DENIED');
  await reject(run(async()=>({code:99991672,msg:'hidden'})),'DENIED');
  await reject(run(async()=>{throw Error('hidden');}),'FAILED');
  await reject(run(async()=>({code:0,data:{items:[]}})),'INVALID');
  await reject(run(undefined),'UNAVAILABLE');
  const ac=new AbortController();
  await reject(transport({list:async()=>{ac.abort();return page([row(11000)]);}}).history({...c,signal:ac.signal},options),'ABORTED');
  assert.deepEqual(await run(async()=>page([])),[]);
});

test('群标识冲突时不请求，翻页中途成员、授权时间或版本变更时不返回已有消息',async()=>{
  let requests=0;
  await reject(transport({list:async()=>{requests++;return page([]);}}).history({...c,chat:'oc_other'},options),'DENIED');
  assert.equal(requests,0);
  for(const patch of [{audience:['ou_a']},{discussionAt:12000},{aclRev:2},{discussion:false}]){
    const ctx={...c,aclRev:1};
    const tx=transport({list:async({params})=>{
      if(!params.page_token)return page([row(11000)],'next');
      Object.assign(ctx,patch);return page([]);
    }});
    await reject(tx.history(ctx,options),'DENIED');
  }
});

test('群图仅能读取已授权原消息内的图片，拒绝错群、错图和非成员，输出清除元数据',async()=>{
  const png=await sharp({create:{width:12,height:18,channels:3,background:'blue'}}).withMetadata().png().toBuffer();
  const calls=[];
  const tx=createTransport({client:{im:{messageResource:{get:async p=>{calls.push(p);return {getReadableStream:()=>Readable.from([png])};}}}}});
  const sourceMessage={message_id:'om_source',chat_type:'group',chat_id:c.rawChat,create_time:'11000',message_type:'post',
    content:JSON.stringify({content:[[{tag:'img',image_key:'img_source'}]]})};
  const ctx={...c,messageId:'om_source',sourceActor:'ou_b',sourceMessage};
  for(const patch of [{sourceMessage:null},{sourceActor:'ou_out'},{messageId:'om_wrong'},{rawChat:'oc_other'},{discussion:false},{discussionAt:11000}])
    await assert.rejects(tx.image({...ctx,...patch},'img_source'),{code:'FEISHU_IMAGE_FAILED'});
  await assert.rejects(tx.image(ctx,'img_other'),{code:'FEISHU_IMAGE_FAILED'});assert.equal(calls.length,0);
  const meta=await sharp(await tx.image(ctx,'img_source')).metadata();
  assert.equal(meta.format,'jpeg');assert.equal(meta.exif,undefined);
  assert.deepEqual(calls,[{path:{message_id:'om_source',file_key:'img_source'},params:{type:'image'}}]);
});
