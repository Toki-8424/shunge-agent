'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {randomBytes}=require('node:crypto');
const sharp=require('sharp');
const {projects}=require('./projects');
const {openStore}=require('./store');
const {createMemory}=require('./memory');
test('内部编号不误触手机号过滤，真实连续号码仍会拦截',t=>{
 const {sensitive}=require('./model'),{id}=require('./projects');
 t.mock.method(require('node:crypto'),'randomUUID',()=> '13812345-678a-4bcd-81ab-0daabbccddff');
 const dummyPhone='138'+'12345678';
 assert.equal(sensitive(`ref${dummyPhone}a4bcd81`),true);
 for(const prefix of ['ref','trial','photo','v','p']){
  const key=id(prefix);
  assert.equal(sensitive(JSON.stringify({id:key})),false);
  assert.equal(sensitive(JSON.stringify({id:key,text:dummyPhone})),true);
 }
});
const design=require('./design');
const directory={tenant:'example',space:'sandbox',aclRev:1,members:{a:['owner','reviewer'],b:['editor']},chats:{dm:['a'],room:['a','b']},privateChats:['dm']};
const a={tenant:'example',space:'sandbox',actor:'a',aclRev:1,chat:'dm',chatType:'p2p',privateChat:true,roles:['owner'],audience:['a'],project:''};
const room={...a,chat:'room',chatType:'group',privateChat:false,audience:['a','b']};
const spec={theme:'orbit',title:'校园日',date:'5月25日',school:'星河书院',action:'扫码报名',w:810,h:1080,qrUrl:'https://example.org/'};
test('项目真实存储与交付链路',async t=>{
 const db=await openStore({dir:'memory://',key:randomBytes(32),strict:true});t.after(()=>db.close());await db.configureSpace(directory);
 let exportsAllowed=true;
 const memory=createMemory({db}),service=projects({db,memory,check:c=>db.authorize(c),may:async(c,op,{asset}={})=>op==='sourceExport'?exportsAllowed:op!=='save'||asset?.rights?.store===true});
 const c=await service.start(a,'示例招生');const editor=service.editorCallbacks();
 const {id}=await editor.upload(c,{buffer:await sharp({create:{width:1000,height:680,channels:3,background:'#276478'}}).jpeg().toBuffer(),mime:'image/jpeg'});
 const input={spec:{...spec,assetRef:id},requestId:'create-request'};
 const {version:v}=await service.save(c,input);const original=await service.load(c,v);
 await t.test('相同请求重放，拒改参数和跨私聊读取',async()=>{
  assert.deepEqual(await service.save(c,input),{version:v,conflict:false});
  await assert.rejects(service.save(c,{...input,reason:'冒用同单'}),{code:'STALE'});
  const group={...room,project:c.project};await assert.rejects(service.load(group,v));await assert.rejects(service.asset(group,id));
  assert.equal((await db.list(group,'visual')).length,0);
  assert.equal((await db.get(c,'asset',original.previewId)).value.rights.model,false);
  assert.equal((await memory.history(c,{version:v})).length,1);
  assert.match(original.renderInfo.renderer,/Chromium/);
  await assert.rejects(service.save(c,{baseVersion:v,spec:{...spec,title:'甲'.repeat(4000),w:180,h:210}}),{code:'OVERFLOW'});
  assert.equal((await service.project(c)).head,v);
 });
 await t.test('事实、二维码、素材商用及源包授权分别校验',async()=>{
  const qa=await service.review(c,v);assert.ok(qa.issues.some(x=>x.code==='QR_TARGET'));assert.ok(!qa.issues.some(x=>x.code==='BAD_QR'));
  await assert.rejects(service.sign(c,v,'approvedFacts',{expectedQr:'https://example.org/wrong'}),{code:'QR_TARGET'});
  await service.sign(c,v,'approvedFacts',{expectedQr:spec.qrUrl});await assert.rejects(service.sign(c,v,'approvedRights'));
  await service.grant(c,id,{commercial:true,sourceExport:false,evidence:'示例许可，不含再分发'});
  assert.deepEqual(await service.approvals(c,v),{});await assert.rejects(service.sign(c,v,'approvedRights'));
  await service.grant(c,id,{commercial:true,sourceExport:true,evidence:'仅合成测试样稿'});
  await Promise.all([service.sign(c,v,'approvedFacts',{expectedQr:spec.qrUrl}),service.sign(c,v,'approvedRights'),service.sign(c,v,'approvedVisual')]);
  const pass=await service.review(c,v);assert.equal(pass.pass,true,JSON.stringify(pass.issues));
  exportsAllowed=false;await assert.rejects(service.deliver(c,v),{code:'DENIED'});exportsAllowed=true;
  const parts=await service.deliver(c,v);assert.equal(parts.length,3);assert.ok(parts[0].buffer.equals(parts[1].buffer));
  const source=await design.reopen(parts[2].buffer);assert.deepEqual(source.doc,original.doc);
  const zip=await require('jszip').loadAsync(parts[2].buffer);const report=JSON.parse(await zip.file('review.json').async('string'));
  assert.ok(report.pass&&report.approvedRightsAt);assert.equal(report.version,v);
  await service.grant(c,id,{commercial:false,sourceExport:false,evidence:'撤销示例许可'});assert.deepEqual(await service.approvals(c,v),{});
  await assert.rejects(service.deliver(c,v),{code:'BLOCKED'});
 });
 await t.test('批注绑定原稿，编辑冲突保留分支，回退新增版本',async()=>{
  const comments=[{text:'请移动日期',version:v,rect:{x:0,y:.8,w:.5,h:.1},layer:'date'}];
  await editor.save(c,{baseVersion:v,comments,requestId:'comment1'});assert.equal((await editor.load(c,v)).comments.length,1);
  const revision={baseVersion:v,ops:[{op:'replaceText',layer:'date',value:'6月1日'}],requestId:'revision1'};
  const [r,s]=await Promise.all([service.save(c,revision),service.save(c,{baseVersion:v,spec,requestId:'revision2'})]);
  assert.notEqual(r.conflict,s.conflict);const head=(r.conflict?s:r).version;assert.equal((await service.project(c)).head,head);
  await assert.rejects(service.sign(c,v,'approvedVisual'),{code:'STALE'});
  assert.equal((await db.list(c,'version')).length,3);assert.equal((await db.list(c,'visual')).length,3);
  assert.equal((await editor.load(c,head)).comments.length,0);
  const restored=await service.save(c,{baseVersion:head,restore:v});assert.notEqual(restored.version,v);
  const rec=await service.load(c,restored.version);assert.deepEqual(rec.parents,[head,v]);assert.deepEqual(rec.doc,original.doc);
  const row=await db.get(c,'asset',id);
  await db.put(c,'asset',id,{...row.value,rights:{...row.value.rights,view:false}},{ifRev:row.rev,scope:'private'});
  await assert.rejects(service.asset(c,rec.previewId),{code:'DENIED'});
 });
 await t.test('群项目协同，编辑无签核权，权限版本更新作废旧签核',async()=>{
  const g=await service.start(room,'群项目');const b={...g,actor:'b',roles:['editor']};
  const r=await service.save(b,{spec});const w=await service.load(g,r.version);assert.equal((await db.get(g,'asset',w.previewId)).value.rights.model,true);
  await assert.rejects(service.sign(b,r.version,'approvedVisual'));await service.sign(g,r.version,'approvedVisual');
  assert.equal((await service.approvals(g,r.version)).approvedVisual,true);
  await db.configureSpace({...directory,aclRev:2});await assert.rejects(service.load(g,r.version));assert.deepEqual(await service.approvals({...g,aclRev:2},r.version),{});
 });
});
