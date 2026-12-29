'use strict';
const {test,before,after}=require('node:test');
const assert=require('node:assert/strict');
const sharp=require('sharp');
const {createMemory,analyze}=require('./index');
const {openStore}=require('../store');
const actor={tenant:'T',space:'A',actor:'Anna',chat:'privateA',project:'P',chatType:'p2p',privateChat:true,roles:['owner','editor','reviewer'],audience:['Anna'],aclRev:1};
const group={...actor,chat:'g',chatType:'group',privateChat:false,audience:['Anna','Bob']};
const reviewer={...group,actor:'Bob',roles:['reviewer']};
const make=(color,top)=>sharp({create:{width:300,height:400,channels:3,background:'#ffffff'}}).composite([{input:{create:{width:300,height:100,channels:3,background:color}},left:0,top}]).png().toBuffer();
const base={title:'开放日招生',source:'原创模拟图',version:'v1',rights:{view:true,store:true},tags:['招生','小学']};
let db,m,blue,green,flipped,tick=Date.parse('2026-12-01T00:00:00Z');
before(async()=>{
  db=await openStore({dir:'memory://',key:Buffer.alloc(32,35),strict:true});
  await db.configureSpace({tenant:'T',space:'A',aclRev:1,members:{Anna:actor.roles,Bob:reviewer.roles},chats:{g:['Anna','Bob'],privateA:['Anna']},privateChats:['privateA'],projects:{P:['Anna','Bob'],Q:['Anna']}});
  m=createMemory({db,now:()=>tick});blue=await make('#004cff',0);green=await make('#008833',0);flipped=await make('#004cff',300);
});
after(async()=>{await db?.close();});
test('RGB、明暗边缘重心、区域检索与损坏图片处理',async()=>{
 const a=await analyze(blue),b=await analyze(flipped);assert.equal(a.layout,'上');assert.equal(b.layout,'下');
 assert(a.focus.y<b.focus.y);assert.equal((await analyze(blue,{region:{x:0,y:0,w:1,h:.2}})).palette[0].hex,'#004cff');
 await assert.rejects(analyze(blue,{region:{x:.4,y:0,w:.7,h:1}}),{code:'INVALID_REGION'});
 await assert.rejects(analyze(Buffer.from('not an image')),{code:'UNREADABLE'});
});
test('同色异构与以图搜图、确认人/年份/检索许可和租户隔离',async()=>{
 await assert.rejects(m.index(actor,{...base,id:'bad',rights:'展示参考',buffer:blue}),{code:'RIGHTS_REQUIRED'});
 for(const [id,buffer] of [['bottom',flipped],['green',green],['blue',blue]])await m.index(actor,{...base,id,buffer,scope:'space'});
 assert.equal((await m.search(group,{query:'开放日',buffer:blue}))[0].id,'blue');
 assert.equal((await m.search(group,{query:'招生',color:'#008833'}))[0].id,'green');
 assert.equal((await m.search(group,{buffer:blue,region:{x:0,y:0,w:1,h:.25},color:'#004cff',layout:'上'}))[0].id,'blue');
 assert.equal((await m.search(group,{query:'火星'})).length,0);
 assert.equal((await m.search(group,{query:'招生',purpose:'commercial'})).length,0);
 await m.setRights(group,'blue',{store:true,view:true,commercial:true});
 await m.decide(group,{version:'v1',assetId:'blue',scope:'space',action:'confirm',reason:'版式适合手机'});
 assert.deepEqual((await m.search(group,{query:'开放日',purpose:'commercial',year:2026,approvedBy:'Anna'})).map(r=>r.id),['blue']);
 assert.equal((await m.search(group,{year:2025})).length,0);
 await assert.rejects(m.search({...actor,tenant:'other'},{query:'招生'}),{code:'DENIED'});
 await assert.rejects(m.search({...group,audience:['Anna']},{query:'招生'}),{code:'DENIED'});
 await assert.rejects(m.search({...actor,aclRev:0},{query:'招生'}),{code:'DENIED'});
});
test('私聊意见不进入群，整稿分不推特征，更正不重复，反例、衰减及撤销',async()=>{
 const f={version:'v4',score:5,reason:'标题好看',eventId:'first'};
  const first=await m.rate(actor,f);assert.deepEqual(await m.preferences(actor),[]);
  await assert.rejects(m.rate(actor,{...f,score:4,eventId:'lost'}),{code:'STALE'});
  await assert.rejects(m.rate(actor,{...f,score:4,eventId:'lost',supersedes:first.id}),{code:'STALE'});
 const changed=await m.rate(actor,{...f,score:2,eventId:'changed',feature:'大标题',direction:-1,supersedes:first.eventId});
 assert.equal((await m.rate(actor,f)).value,2);assert.equal((await m.feedback(actor,{history:true}))[0].revisions.length,1);
 await assert.rejects(m.rate(actor,{...f,eventId:'other',supersedes:first.eventId}),{code:'STALE'});
 assert.equal((await m.preferences(actor))[0].score,-.5);assert.deepEqual(await m.preferences(group),[]);
 tick+=120*86400000;assert.equal((await m.preferences(actor))[0].score,-.3333);
 await m.withdraw(actor,changed.id);assert.deepEqual(await m.preferences(actor),[]);
 await assert.rejects(m.rate(reviewer,{...f,scope:'space'}),{code:'DENIED'});
 await m.rate(group,{...f,scope:'project',feature:'浅蓝',direction:1});assert.deepEqual(await m.preferences(group),[]);
});
test('决策含双亲、采用原因和拒绝理由，项目间互不串联',async()=>{
 await m.decide(group,{version:'v3',action:'reject',reason:'太暗'});await m.decide(group,{version:'v5',action:'revise',reason:'标题过小'});
 await m.decide(group,{version:'v6',parents:['v3','v5'],action:'accept',reason:'兼顾可读性'});
 assert.deepEqual((await m.history(group,{version:'v6'})).map(d=>d.action),['reject','revise','accept']);
 assert.deepEqual(await m.history({...actor,project:'Q'},{version:'v6'}),[]);
 await assert.rejects(m.decide(reviewer,{version:'v7',action:'confirm'}),{code:'DENIED'});
});
test('删除原图移除派生评价，旧记录不可复活',async()=>{
 const row=await m.index(actor,{...base,id:'d',buffer:blue,scope:'private'});
 await m.rate(actor,{assetId:'d',version:'d',score:5,feature:'校门',direction:1});
 assert.equal((await m.feedback(actor,{assetId:'d'})).length,1);
 await db.removeBlob(actor,row.blobId);assert.equal(await db.get(actor,'visual','d'),null);
 assert.deepEqual(await m.feedback(actor,{assetId:'d'}),[]);
 await assert.rejects(m.index(actor,{...base,id:'d',buffer:blue,scope:'private'}),{code:'DELETED'});
});
test('引用同一个 blob 时禁止私有图片扩权，撤销不误删来源',async()=>{
 const blobId=await db.blob(actor,green,'image/png',{scope:'private'});
 await assert.rejects(m.index(actor,{...base,id:'alias',scope:'space',blobId,buffer:green}),{code:'DENIED'});
 await db.transaction(actor,tx=>createMemory({db:tx}).index(actor,{...base,id:'alias',scope:'private',blobId,buffer:green}));
 await m.rate(actor,{version:'v1',assetId:'alias',score:2});
 await m.forget(actor,'alias');assert.ok((await db.readBlob(actor,blobId)).equals(green));
 assert.equal((await m.feedback(actor,{assetId:'alias'})).length,0);
});
test('独立审批、留出回归、版本替换和回退',async()=>{
 const raw={title:'场景知识',body:'先给主图，再给详情',scenario:'手机海报',source:'授权案例编号',counterexample:'长图',consent:true,redacted:true};
 await assert.rejects(m.propose(actor,{...raw,consent:false}),{code:'DENIED'});
 async function publish(input){
  const {id}=await m.propose(actor,input);
  const step=(ctx,action)=>m.review(ctx,id,{action,evidence:action+'-test'});
  await assert.rejects(step(actor,'validate'),{code:'DENIED'});await assert.rejects(step(actor,'publish'),{code:'STALE'});
  await step(reviewer,'validate');await step(actor,'approve');await step(reviewer,'regression');await step(actor,'publish');return id;
 }
 const v1=await publish(raw),v2=await publish({...raw,replaces:v1,body:'替代'});
 assert.deepEqual((await m.knowledge(actor,{query:'手机'})).map(k=>k.id),[v2]);
 await m.review(actor,v2,{action:'rollback',evidence:'不适用'});assert.deepEqual((await m.knowledge(group,{})).map(k=>k.id),[v1]);
});
test('私图默认不外露，评分可信度和授权到期实时改变检索及偏好',async()=>{
 const p={...base,id:'exp',buffer:green,title:'木刻',rights:{...base.rights,export:true},expires:tick+100};
 const indexed=await m.index(actor,p);assert.equal(indexed.scope,'private');
 assert.deepEqual(await m.search(group,{query:'木刻'}),[]);
 assert.equal((await m.search(actor,{query:'木刻',purpose:'export'}))[0].id,'exp');
 const f={version:'v7',assetId:'exp',score:5,feature:'留白',direction:1,confidence:.25};
 const a=await m.rate(actor,f);assert.equal((await m.preferences(actor))[0].score,.2);
 const before=(await m.search(actor,{query:'木刻'}))[0].score;
 await m.rate(actor,{...f,score:1,direction:-1,supersedes:a.eventId});
 assert.equal((await m.preferences(actor))[0].score,-.2);
 assert.ok((await m.search(actor,{query:'木刻'}))[0].score<before);
 tick+=100;assert.deepEqual(await m.search(actor,{query:'木刻'}),[]);assert.deepEqual(await m.preferences(actor),[]);
});
