'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {randomBytes}=require('node:crypto');
const {openStore}=require('./store');
const {outbox}=require('./outbox');
const c={tenant:'t',space:'s',chat:'mine',session:'session',privateChat:true,chatType:'p2p',actor:'a',audience:['a'],roles:['owner'],aclRev:1,project:'first',task:'one',messageId:'trigger',rawChat:'mine'};
const group={...c,chat:'group',privateChat:false,chatType:'group',audience:['a','b'],rawChat:'group'};
const image=id=>({kind:'image',ref:{id,title:'图'+id,source:'原创',version:'v1'},buffer:Buffer.from(id)});
const web={kind:'image',ref:{id:'temp',public:true,source:'www.sucai999.com',title:'教育直播海报',url:'https://www.sucai999.com/sucai/4674998.html',partial:true,query:'招生直播海报'},buffer:Buffer.from('temporary-bytes')};
let db;
test.before(async()=>{
  db=await openStore({dir:'memory://',key:randomBytes(32),strict:true});
  await db.configureSpace({tenant:'t',space:'s',aclRev:1,members:{a:['owner'],b:['owner']},chats:{mine:['a'],other:['a'],group:['a','b']},privateChats:['mine','other']});
});
test.after(async()=>db.close());
let number=0;
function setup(opts={}){
  const sent=[],transport={send:async(ctx,part)=>{
    sent.push(part);
    if(part.buffer)await part.onUploaded();
    await part.beforeReply();
    if(opts.fail?.(part))throw Error('raw failure');
    if(opts.missing?.(part))return {};
    return {messageId:'m'+(++number)};
  }};
  const api=outbox({db,transport,decorate:opts.decorate,onReceipt:opts.onReceipt,check:opts.check||db.authorize,projects:{asset:opts.asset||((ctx,id)=>Buffer.from(id))}});
  return {...api,sent};
}
test('第二张上传后回执未知，第三张保留编号，后来新组与原项目可追溯',async()=>{
  const app=setup({fail:p=>p.kind==='image'&&p.slot===2});
  const one=await app.send(c,[{kind:'text',text:'当前方向'},...['a','b','c'].map(image)]);
  assert.equal(one.ok,false);assert.equal(one.messages.length,7);
  assert.deepEqual(one.items.map(x=>[x.slot,x.id,x.delivered]),[[1,'a',true],[2,'b',false],[3,'c',true]]);
  assert.equal(one.steps.filter(s=>s.kind==='image')[1].uploaded,true);
  assert.equal(one.items[1].status,'unknown');assert.ok(!one.items[1].messageId);
  assert.ok(app.sent.some(p=>p.text?.includes('第2张图片未收到')));
  assert.ok(app.sent.some(p=>p.text?.includes('第3张')&&p.text.includes('原创')));
  const later={...c,task:'second',project:'second',messageId:'trigger2'};
  const two=await app.send(later,[image('d')]);assert.equal(two.ok,true);
  for(const msg of one.messages){const old=await app.lookup(later,msg);assert.equal(old.project,'first');assert.deepEqual(old.items,one.items);}
  const before=app.sent.length;assert.deepEqual(await setup().send(c,[image('other')]),one);assert.equal(before,app.sent.length);
  assert.equal((await app.lookup(c,two.messages[1])).items[0].id,'d');
});
test('私聊临时图含来源，库中不存正文、签名链接、卡片凭证和二进制',async()=>{
  const app=setup();const ctx={...c,task:'web'};
  const text='保密正文'+'🌊'.repeat(7200)+'\nhttps://example.com/token=hidden12345';
  const result=await app.send(ctx,[{kind:'text',text},web,{kind:'card',card:{secret:'sensitive-card'}},{kind:'file',name:'附件.zip',buffer:Buffer.from('sensitive-file')}]);
  assert.equal(result.ok,true);assert.equal(result.items.length,1);
  assert.equal(app.sent.slice(0,3).map(p=>p.text).join(''),text);
  assert.ok(app.sent.some(p=>p.text?.includes(web.ref.url)&&p.text.includes('近似')));
  const dbData=JSON.stringify(await db.list(c,'outbox'));
  for(const secret of ['hidden12345','保密正文','temporary-bytes','sensitive-card','sensitive-file','🌊'])assert.ok(!dbData.includes(secret));
  for(const bad of [{session:'other'},{chat:'other'},{aclRev:2},{actor:'b'},group])assert.equal(await app.lookup({...ctx,...bad},result.messages[0]),null);
  await assert.rejects(app.send({...group,task:'groupWeb'},[web]));
  await assert.rejects(app.send({...ctx,task:'redirect'},[{...web,ref:{...web.ref,url:'https://evil.org/'}}]));
});
test('群内同一受众按旧项目复核，撤权不泄露题名，发送前拒绝替换字节',async()=>{
  let revoked=false;
  const app=setup({asset:(ctx,id)=>{if(ctx.project!=='first'||revoked)throw Error('DENIED');return Buffer.from(id);}});
  const result=await app.send(group,[image('visible')]);const msg=result.messages[0];
  assert.equal((await app.lookup({...group,actor:'b',project:'second'},msg)).items[0].id,'visible');
  assert.equal(await app.lookup({...group,audience:['a']},msg),null);
  await assert.rejects(app.send({...group,task:'wrong'},[{...image('visible'),buffer:Buffer.from('substitution')}]),{code:'ASSET_CHANGED'});
  revoked=true;assert.equal(await app.lookup(group,msg),null);
  await assert.rejects(app.send({...group,task:'denied'},[image('visible')]));
});
test('重放与并发只发送一次，失败、取消、撤权后均无自动重试',async()=>{
  const app=setup({missing:p=>p.kind==='file'}),part={kind:'file',name:'文件.zip',buffer:Buffer.from('x')};
  const ctx={...c,task:'parallel'};
  await Promise.all([app.send(ctx,[part]),app.send(ctx,[part])]);
  assert.equal(app.sent.filter(p=>p.kind==='file').length,1);
  assert.equal(new Set(app.sent.map(p=>p.uuid)).size,app.sent.length);
  assert.equal((await app.send(ctx,[part])).ok,false);
  const denied=setup({check:()=>{throw Error('DENIED');}});
  await assert.rejects(denied.send({...c,task:'fail'},[part]));assert.equal(denied.sent.length,0);
  await assert.rejects(app.send({...c,task:'cancel',signal:AbortSignal.abort()},[part]));
  let revoked=false,delivered=0;
  const api=outbox({db,check:()=>{if(revoked)throw Error('DENIED');},projects:{},transport:{send:async(ctx,p)=>{await p.onUploaded();revoked=true;await p.beforeReply();delivered++;}}});
  await assert.rejects(api.send({...c,task:'revoke'},[part,part]));assert.equal(delivered,0);
});
const button=text=>({tag:'button',text:{tag:'plain_text',content:text},value:{opaque:'only-on-wire'}});
test('图文卡一张一条，按钮与出处同卡，第二张失败后第三张仍可引用',async()=>{
  const ctx={...c,task:'illustrated'};let decorated=0;
  const app=setup({fail:p=>p.kind==='illustration'&&p.slot===2,decorate:async(context,{items,parts})=>{
    decorated++;assert.equal(context.task,ctx.task);assert.equal(parts.length,4);assert.deepEqual(items.map(i=>i.id),['temp','b','c']);
    return {images:items.map(r=>({caption:'专属说明'+r.slot,buttons:[button('选这一张')]})),footerButtons:[button('换一组')]};
  }});
  const parts=[{kind:'text',text:'试试这三个方向。'},web,image('b'),image('c')];
  const result=await app.send(ctx,parts);
  assert.equal(result.ok,false);assert.deepEqual(result.items.map(i=>i.delivered),[true,false,true]);
  assert.deepEqual(app.sent.map(j=>j.kind),['card','illustration','illustration','text','illustration']);
  assert.match(JSON.stringify(app.sent[0].card),/换一组/);
  const pictures=app.sent.filter(j=>j.kind==='illustration');
  assert.equal(pictures.length,3);assert.match(app.sent[3].text,/第2张图片未收到/);
  for(const picture of pictures){
    const {slot,buffer,card}=picture;
    assert.ok(Buffer.isBuffer(buffer));assert.ok(buffer.equals(parts[slot].buffer));
    assert.deepEqual(card.elements.filter(x=>x.tag==='img').map(x=>x.img_key),['__SG_IMAGE__']);
    const content=JSON.stringify(card);
    assert.ok(content.includes('专属说明'+slot)&&content.includes('第'+slot+'张')&&content.includes('选这一张'));
    assert.ok(content.includes(slot===1?web.ref.url:'原创'));assert.doesNotMatch(content,/版本|v1|fingerprint|licenseId/);
  }
  assert.ok(result.steps.filter(s=>s.kind==='illustration').every(s=>s.uploaded));
  const old=await app.lookup({...ctx,task:'later'},result.items[2].messageId);
  assert.deepEqual(old.items,result.items);
  assert.deepEqual(await app.send(ctx,parts),result);assert.equal(decorated,1);
  const rows=JSON.stringify(await db.list(ctx,'outbox'));assert.doesNotMatch(rows,/专属说明|only-on-wire/);
});
test('长文按段落和句群拆开，表情和链接不拆，末段附按钮，全文无遗漏',async()=>{
  const app=setup({decorate:async()=>({footerButtons:[button('继续')]})});
  const link='https://example.com/'+'z'.repeat(130);
  const one='先看构图。'.repeat(73)+'\n\n';
  const text=one+'活动说明'.repeat(80)+'。\n'+('👩🏾‍🎨'.repeat(590))+link+'\n'+'最后，请确认时间。'.repeat(51);
  const result=await app.send({...c,task:'long'},[{kind:'text',text}]);
  assert.ok(result.ok);assert.ok(app.sent.length>=3);assert.equal(app.sent[0].text,one);
  assert.equal(app.sent.at(-1).kind,'card');assert.equal(app.sent.filter(j=>j.card).length,1);
  const chunks=app.sent.map(j=>j.text||j.card.elements[0].text.content);
  assert.equal(chunks.join(''),text);assert.ok(chunks.some(s=>s.includes(link)));
  for(const chunk of chunks)assert.doesNotMatch(chunk.replaceAll('👩🏾‍🎨',''),/[👩🏾‍🎨]/u);
});
test('仅图片时附上末尾操作，无引用预览不会占用候选序号',async()=>{
  const app=setup({decorate:async()=>({footerButtons:[button('打开画布')]})});
  const res=await app.send({...c,task:'no-ref'},[{kind:'image',version:'private-version',buffer:Buffer.from('preview')}]);
  assert.equal(app.sent.length,1);assert.equal(res.items.length,0);
  const card=JSON.stringify(app.sent[0].card);assert.match(card,/打开画布/);assert.doesNotMatch(card,/private-version/);
});
test('单图短文合并，先存回执再绑定按钮，绑定失败不重发图卡',async()=>{
  const messages=[];
  const app=setup({decorate:async()=>({images:[{caption:'只看留白',buttons:[button('选它')]}],footerButtons:[button('继续')]}),
    onReceipt:async(ctx,job,mid)=>{
      const row=await app.lookup(ctx,mid);messages.push([job.kind,mid,row.messages.includes(mid),job.card.elements.at(-1).actions[0].value.opaque]);
      if(job.kind==='card')throw Error('denied');
    }});
  const res=await app.send({...c,task:'single'},[{kind:'text',text:'先看主标题。'},image('a')]);
  assert.equal(res.ok,true);assert.equal(app.sent.length,1);assert.equal(app.sent[0].kind,'illustration');
  const content=JSON.stringify(app.sent[0].card);
  for(const s of ['只看留白','先看主标题。','继续','选它'])assert.ok(content.includes(s));
  const failed=await app.send({...c,task:'card-binding'},[{kind:'text',text:'继续'}]);
  assert.equal(failed.ok,false);assert.equal(app.sent.length,3);assert.match(app.sent.at(-1).text,/按钮暂时不可用/);
  assert.deepEqual(messages,[['illustration',res.messages[0],true,'only-on-wire'],['card',failed.messages[0],true,'only-on-wire']]);
});
