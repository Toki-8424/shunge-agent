'use strict';
const {test,before,after}=require('node:test');
const assert=require('node:assert/strict');
const {randomBytes,randomUUID}=require('node:crypto');
const {actions}=require('./actions');
const {openStore}=require('./store');
const {digest}=require('./ledger');
let db;
before(async()=>{db=await openStore({dir:'memory://',key:randomBytes(32)});});
after(async()=>db?.close());
const buttons=card=>card.elements.find(e=>e.tag==='action')?.actions||[];
function click(card,label){const b=buttons(card).find(b=>b.text.content.includes(label));assert.ok(b,label);return b.value;}
const next=parts=>parts.find(x=>x.kind==='card').card;
function setup(group=false){
 const ctx={tenant:randomUUID(),space:'school',chat:'room',actor:'a',project:'p',chatType:group?'group':'p2p',privateChat:!group,audience:group?['a','b','c']:['a'],roles:['owner'],aclRev:1,task:'task'};
 const qr='https://sample.invalid/signup';const doc={layers:[{type:'qr',text:qr}]};
 const q={version:'v1',digest:digest(doc),project:'p',id:'quote-id',scope:'背景',unitPrice:20,maxAmount:20,quantity:1,model:'mock',provider:'image',currency:'CNY',expiresAt:900000,usedQuantity:0};
 const log=[],flags={},state={head:'v1',time:1000,issues:[]};
 const projects={project:async()=>state,load:async()=>({doc,previewId:'image'}),approvals:async()=>flags,
  review:async()=>({issues:state.issues,pass:!state.issues.length&&Object.keys(flags).length===3}),
  sign:async(c,v,k,extra)=>{flags[k]=true;log.push([k,extra]);},deliver:async()=>{log.push('deliver');return [{kind:'file',name:'source.zip'}];},cache:async()=>{log.push('cache');return 'out';}};
 const media={ledger:{getQuote:async()=>q},confirm:async()=>{log.push('confirm');q.confirmed=true;},approve:async()=>{log.push('approve');q.approved=true;},generate:async()=>{log.push('generate');q.usedQuantity=1;return {state:'unknown'};},status:async()=>{log.push('status');return {state:'settled',actual:15,currency:'CNY',mime:'image/png',buffer:Buffer.of(1),rights:{display:true,store:true}};}};
 const memory={rate:async(c,input)=>log.push(input)};
 const a=actions({db,media,projects,memory,check:async()=>!state.removed,may:async()=>true,now:()=>state.time});
 const issue=type=>a.issue(ctx,{type,version:'v1',quoteId:q.id});
 return {...a,ctx,issue,qr,q,log,state,doc,projects,media};
}
test('先说影响阅读的问题，合并重复项，不暴露图层名和人工核对项',async()=>{
 const {state,issue,ctx,handle,log}=setup();
 state.issues=[['FACTS','校名待校方核实'],['RIGHTS','素材授权'],['VISUAL','手机阅读'],['CONTRAST','文字与底色对比不足'],['OVERLAP','图层被 gold 覆盖'],['OVERLAP','图层被 glow 覆盖']].map(([code,message])=>({code,message,severity:'error'}));
 const card=await issue('review'),content=card.elements[0].text.content;
 assert.equal(content.split('\n').length,2);assert.match(content,/底色/);assert.match(content,/挡住/);
 assert.doesNotMatch(content,/图层|gold|glow|待校方|素材授权|手机阅读|扫码/);
 assert.deepEqual(buttons(card).map(b=>b.text.content),['帮我调整','打开画布']);
 assert.deepEqual(await handle(ctx,click(card,'调整')),[{kind:'intent',intent:'fix_review',project:'p',version:'v1'}]);
 await assert.rejects(handle(ctx,click(card,'画布')),{code:'USED'});assert.deepEqual(log,[]);
});
test('调整和打开画布分别核权，旧版失效，点击不产生签核',async()=>{
 const {ctx,issue,state,handle,log}=setup(true);state.issues=[{severity:'error',code:'OVERFLOW'}];
 const card=await issue('review'),reviewer={...ctx,actor:'b',roles:['reviewer']};
 await assert.rejects(handle(reviewer,click(card,'调整')),{code:'DENIED'});
 await assert.rejects(handle({...ctx,roles:['budget']},click(card,'画布')),{code:'DENIED'});
 assert.deepEqual(await handle(reviewer,click(card,'画布')),[{kind:'intent',intent:'open_editor',project:'p',version:'v1'}]);
 const stale=await issue('review');state.head='v2';await assert.rejects(handle(ctx,click(stale,'调整')),{code:'STALE'});assert.deepEqual(log,[]);
});
test('卡片不显示底层编号和时间戳，签核有反馈，显示人民币金额',async()=>{
 const {ctx,issue,state,handle}=setup();state.issues=['FACTS','RIGHTS','VISUAL','QR_TARGET'].map(code=>({code,severity:'error'}));
 for(const type of ['rate','review','quote']){
  const card=await issue(type),visible=[card.header.title.content,...card.elements.map(e=>e.text?.content||e.elements?.[0].content)].join(' ');
  assert.doesNotMatch(visible,/v1|quote-id|\d{4}-\d\d-\d\dT|图层|最小货币/);
  if(type==='quote')assert.match(visible,/0\.20 元/);
 }
 const updated=next(await handle(ctx,click(await issue('review'),'文案')));
 assert.match(updated.header.title.content,/已确认文案/);assert.equal(buttons(updated).length,2);
});
test('编辑卡列明白区像素和边界，交付时说明实测变化',async()=>{
 const {ctx,issue,handle,q,media}=setup();q.kind='edit';q.approved=q.confirmed=true;
 media.editRange=async()=>({width:16,height:16,count:2,left:1,top:0,right:3,bottom:0});
 media.generate=async()=>({...await media.status(),edit:{changed:2,restored:254,outsideChanged:0}});
 const card=await issue('quote');const content=card.elements[0].text.content;
 assert.match(content,/白色的 2 个像素/);assert.match(content,/\(1, 0\) 到 \(3, 0\)/);
 const out=await handle(ctx,click(card,'生成'));assert.match(out[1].text,/还原蒙版外 254/);assert.equal(out[2].kind,'image');
});
test('三项独立签核，核对目标原文、解码与实际交付',async()=>{
 const {ctx,issue,handle,state,qr,log}=setup();state.issues=[{code:'BAD_QR',severity:'error',message:'坏码'}];
 assert.equal(buttons(await issue('review')).length,2);state.issues=[{code:'QR_TARGET',severity:'error',message:'待核'}];
 let card=await issue('review');assert.ok(JSON.stringify(card).includes(qr));assert.equal(buttons(card).length,3);
 state.issues=[];card=next(await handle(ctx,click(card,'文案')));assert.deepEqual(log,[['approvedFacts',{expectedQr:qr}]]);
 card=next(await handle(ctx,click(card,'授权')));card=next(await handle(ctx,click(card,'视觉')));
 const out=await handle({...ctx,project:''},click(card,'交付'));assert.equal(out[0].project,'p');assert.equal(out[0].version,'v1');assert.equal(log.at(-1),'deliver');
});
test('私聊拦截转发、篡改和过期，不接受文本或附加身份，评分一次',async()=>{
 const {ctx,issue,handle,log,state}=setup();const card=await issue('rate');const value=click(card,'5 分');assert.equal(buttons(card).length,5);
 for(const other of [{actor:'b',audience:['b']},{chat:'another'},{project:'foreign'},{aclRev:2}])await assert.rejects(handle({...ctx,...other},value));
 for(const invalid of ['同意', {...value,choice:'x'.repeat(32)}, {...value,role:'owner'}])await assert.rejects(handle(ctx,invalid));
 const outcomes=await Promise.allSettled([handle(ctx,value),handle(ctx,click(card,'2 分'))]);assert.equal(outcomes.filter(x=>x.status==='fulfilled').length,1);assert.equal(log.length,1);assert.equal(log[0].scope,'private');
 const old=click(await issue('rate'),'1 分');state.time=999999;await assert.rejects(handle(ctx,old),{code:'EXPIRED'});
});
test('群里由预算人员独立批准，生成后仅查单，角色切换不能跳步',async()=>{
 const {ctx,issue,handle,log,state}=setup(true);const budget={...ctx,actor:'b',roles:['budget']};let card=await issue('quote');
 await assert.rejects(handle(budget,click(card,'原型')));card=next(await handle(ctx,click(card,'原型')));
 await assert.rejects(handle(ctx,click(card,'费用')));card=next(await handle(budget,click(card,'费用')));
 await assert.rejects(handle(budget,click(card,'生成')));const generate=click(card,'生成');card=next(await handle(ctx,generate));await assert.rejects(handle(ctx,generate),{code:'USED'});
 state.head='v2';const out=await handle(ctx,click(card,'查询'));assert.ok(out.every(x=>x.project==='p'&&x.version==='v1'));assert.equal(out[1].assetId,'out');assert.deepEqual(log,['confirm','approve','generate','status','cache']);
});
test('旧版本、同编号改内容、撤权及群成员变化均失效',async()=>{
 const {ctx,issue,handle,log,state,doc}=setup(true);const action=click(await issue('review'),'文案');
 await assert.rejects(handle({...ctx,audience:['a','c']},action));state.head='v2';await assert.rejects(handle(ctx,action),{code:'STALE'});state.head='v1';
 state.removed=true;await assert.rejects(handle(ctx,action));state.removed=false;doc.layers=[];await assert.rejects(handle(ctx,action),{code:'STALE'});assert.deepEqual(log,[]);
});
test('真实账本和模拟网关，群内多人跨任务批准到授权生成',async()=>{
 const {ctx,doc,projects}=setup(true);let posts=0;
 const current=async()=>({version:'v1',digest:digest(doc)});
 const media=require('./ledger/service').createMedia({db,current,authorize:async()=>true,env:{TEST_KEY:'dummy'},
  cfg:{media:{origins:['https://mock.invalid'],limits:{tenant:300,space:300,task:300},image:{model:'test',baseURL:'https://mock.invalid',tokenEnv:'TEST_KEY',unitPrice:200,rights:{license:'mock',display:true,store:true}}}},
  fetchImpl:async(url,opts)=>{
   if(opts.method==='POST'){
    posts++;const {operationId,model,kind,currency}=JSON.parse(opts.body);
    return Response.json({operationId,model,kind,currency,state:'settled',actual:195,receipt:'paid',outputs:[{id:'id',mime:'image/png'}]});
   }
   const buffer=await require('sharp')({create:{width:10,height:10,channels:3,background:'white'}}).png().toBuffer();
   return new Response(buffer,{headers:{'content-type':'image/png'}});
  }});
 const {issue,handle}=actions({db,media,projects,check:async()=>true,may:async()=>true});
 const q=await media.quote(ctx,{version:'v1',scope:'背景',prompt:'虚构测试',kind:'image'});
 let card=await issue(ctx,{type:'quote',version:'v1',quoteId:q.id});
 card=next(await handle({...ctx,task:'a'},click(card,'原型')));
 card=next(await handle({...ctx,actor:'b',task:'b',roles:['budget']},click(card,'批准')));
 const out=await handle({...ctx,task:'c'},click(card,'生成'));assert.equal(out[1].kind,'image');assert.equal(posts,1);assert.equal((await media.summary(ctx)).spent,195);
});
