'use strict';
const {test,before,after}=require('node:test');
const assert=require('node:assert/strict');
const {randomBytes,randomUUID}=require('node:crypto');
const {createLedger,createGateway,digest}=require('./index');
const {openStore}=require('../store');
let db;
before(async()=>{db=await openStore({dir:'memory://',key:randomBytes(32)});});
after(async()=>{await db?.close();});
function fixture(opts={}){
  const ctx={tenant:randomUUID(),space:'school',project:'activity',actor:'author',audience:['author'],roles:['owner','budget'],aclRev:1,task:'draft',chat:'dm',chatType:'p2p'};
  const doc={version:'v1',digest:digest({x:'A'})};
  const calls=[];let time=10000;
  const success=r=>({state:'settled',actual:r.maxAmount,receipt:'T'+r.operationId,outputs:Array.from({length:r.quantity},(_,i)=>({id:'img'+i,mime:'image/png'}))});
  const provider={model:'corp-image',kind:'image',unitPrice:200,currency:'CNY',submit:async r=>{calls.push(r);return success(r);},...opts.provider};
  const config={db,current:async()=>doc,authorize:async()=>true,providers:{corp:provider},limits:{tenant:1000,space:1000,task:1000},now:()=>time,ttlMs:500,...opts.config};
  const l=createLedger(config);const inputs={prompt:'虚构图'};
  const spec={version:doc.version,digest:doc.digest,scope:'背景',provider:'corp',kind:'image',quantity:1,inputs};
  const approved=async(c=ctx,data=spec)=>{const q=await l.quote(c,data);await l.confirm(c,q.id);await l.approve(c,q.id);return q;};
  const req=(q,k=randomUUID())=>({quoteId:q.id,operationId:k,inputs});
  return {l,ctx,config,provider,doc,spec,inputs,calls,approved,req,tick:n=>time+=n};
}
test('缺配置和真实核权钩子均拒绝，免费仍需确认，校验当前版本、范围和输入',async()=>{
  const {l,ctx,config,spec,doc,calls,req}=fixture({provider:{unitPrice:0}});
  await assert.rejects(createLedger({db}).quote(ctx,spec),{code:'NO_CAPABILITY'});
  await assert.rejects(createLedger({...config,authorize:null}).quote(ctx,spec),{code:'DENIED'});
  await assert.rejects(l.quote({...ctx,project:''},spec),{code:'PROJECT_REQUIRED'});
  const q=await l.quote(ctx,spec);await assert.rejects(l.generate(ctx,req(q)),{code:'CONFIRM_REQUIRED'});
  await l.confirm(ctx,q.id);
  const q2=await l.quote(ctx,{...spec,scope:'人物'});await assert.rejects(l.generate(ctx,req(q2)),{code:'CONFIRM_REQUIRED'});
  await assert.rejects(l.generate({...ctx,project:'other'},req(q)),{code:'NOT_FOUND'});
  await assert.rejects(l.generate(ctx,{...req(q),inputs:{prompt:'改了'}}),{code:'INPUT_CHANGED'});
  doc.digest=digest({x:'B'});await assert.rejects(l.generate(ctx,req(q)),{code:'STALE_PROTOTYPE'});
  doc.digest=spec.digest;assert.equal(calls.length,0);assert.equal((await l.generate(ctx,req(q))).state,'settled');assert.equal(calls.length,1);
});
test('费用审批独立，过期、超限、缺角色和撤权均不提交',async()=>{
 const {l,ctx,spec,tick,req,calls,approved}=fixture();const q=await l.quote(ctx,spec);
 await assert.rejects(l.approve(ctx,q.id),{code:'CONFIRM_REQUIRED'});await l.confirm(ctx,q.id);
 await assert.rejects(l.generate(ctx,req(q)),{code:'APPROVAL_REQUIRED'});
 await assert.rejects(l.approve({...ctx,roles:['owner']},q.id),{code:'DENIED'});
 await l.approve(ctx,q.id);tick(501);await assert.rejects(l.generate(ctx,req(q)),{code:'EXPIRED'});
 const huge=await approved(ctx,{...spec,quantity:8});await assert.rejects(l.generate(ctx,{...req(huge),quantity:8}),{code:'BUDGET_EXCEEDED'});
 const fresh=await approved();await l.revoke(ctx,fresh.id);await assert.rejects(l.generate(ctx,req(fresh)),{code:'REVOKED'});assert.equal(calls.length,0);
});
test('一张审批同时两个操作号，仅一项入账，重复确认不能充值',async()=>{
 const {l,ctx,approved,req,calls}=fixture();const q=await approved();const jobs=[req(q),req(q)];
 const results=await Promise.allSettled(jobs.map(r=>l.generate(ctx,r)));
 assert.equal(results.filter(x=>x.status==='fulfilled').length,1);assert.equal(results.find(x=>x.status==='rejected').reason.code,'APPROVAL_EXHAUSTED');
 await l.approve(ctx,q.id);await assert.rejects(l.generate(ctx,req(q)),{code:'APPROVAL_EXHAUSTED'});
 const winner=jobs[results.findIndex(x=>x.status==='fulfilled')];assert.equal((await l.generate(ctx,winner)).state,'settled');
 assert.equal(calls.length,1);assert.equal((await l.summary(ctx)).spent,200);
});
test('同笔操作并发重放只提交一次，重启后不会重发',async()=>{
 const {l,ctx,approved,req,calls,config}=fixture();const q=await approved(),r=req(q);
 await Promise.all([l.generate(ctx,r),l.generate(ctx,r)]);const restarted=createLedger(config);
 await restarted.generate(ctx,r);assert.equal(calls.length,1);assert.equal((await restarted.summary(ctx)).entries.length,1);
});
test('组织 1000 已付 300 预留 400，跨两个部门并发各 200 仅放行一个',async()=>{
 const {l,ctx,approved,req,spec,calls}=fixture({provider:{submit:async r=>{calls.push(r);return {state:'accepted'};}}});
 await l.recordUsage(ctx,{callId:'spent',kind:'text',actual:300});
 const first=await approved(ctx,{...spec,quantity:2});await l.generate(ctx,{...req(first),quantity:2});
 const other={...ctx,space:'schoolB'};const a=await approved(),b=await approved(other);
 const results=await Promise.allSettled([l.generate(ctx,req(a)),l.generate(other,req(b))]);
 assert.equal(results.filter(x=>x.status==='fulfilled').length,1);assert.equal(results.find(x=>x.status==='rejected').reason.code,'BUDGET_EXCEEDED');
 assert.equal(calls.length,2);assert.equal((await l.summary(ctx)).reserved+(await l.summary(other)).reserved,600);
});
test('未知保留双层占用，过期、撤权后仅允许重新核权的预算员对账，不能发图',async()=>{
 let count=0;const {l,ctx,config,req,approved,tick}=fixture({provider:{submit:async()=>{count++;throw Error('timeout');},status:async()=>({state:'settled',actual:180,receipt:'bill',outputs:[{id:'x',mime:'image/png'}]})}});
 const q=await approved(),r=req(q);assert.equal((await l.generate(ctx,r)).state,'unknown');
 await assert.rejects(l.generate(ctx,req(q)),{code:'APPROVAL_EXHAUSTED'});assert.equal((await l.summary(ctx)).reserved,200);
 await l.revoke(ctx,q.id);tick(501);const restarted=createLedger(config);
 await db.configureSpace({tenant:ctx.tenant,space:ctx.space,aclRev:2,members:{finance:['budget']},chats:{financeDm:['finance']}});
 await assert.rejects(restarted.status(ctx,r.operationId),{code:'DENIED'});
 const finance={...ctx,actor:'finance',roles:['budget'],aclRev:2,audience:['finance'],chat:'financeDm'};
 const settled=await restarted.status(finance,r.operationId);assert.equal(settled.outputs,undefined);assert.equal(settled.delta,-20);assert.equal(count,1);
 const totals=await l.summary(finance);assert.equal(totals.spent,180);assert.equal(totals.reserved,0);
});
test('仅有未受理且零费用的回执解除占用',async()=>{
 let definite=false;const {l,ctx,approved,req}=fixture({provider:{submit:async()=>({state:'not_charged'}),status:async()=>({state:'not_charged',actual:0,accepted:!definite})}});
 const q=await approved(),r=req(q);assert.equal((await l.generate(ctx,r)).state,'unknown');assert.equal((await l.status(ctx,r.operationId)).state,'unknown');
 definite=true;assert.equal((await l.status(ctx,r.operationId)).state,'not_charged');assert.equal((await l.summary(ctx)).reserved,0);
 assert.equal((await l.generate(ctx,req(q))).state,'unknown');
});
test('超扣与重复交易冻结，拒绝后续生成',async()=>{
 for(const amount of [200,220]){
 const {l,ctx,approved,req}=fixture({provider:{submit:async()=>({state:'settled',actual:amount,receipt:'one'})}});
 const first=await l.generate(ctx,req(await approved()));const frozen=amount===200?await l.generate(ctx,req(await approved())):first;
 assert.equal(frozen.state,'frozen');assert.equal((await l.summary(ctx)).spent,amount);await assert.rejects(l.generate(ctx,req(await approved())),{code:'FROZEN'});
 }
});
test('提交前被拒绝应释放，用户无法利用失权审批重放',async()=>{
 const {l,ctx,approved,req,calls}=fixture({config:{authorize:async(c,action)=>action!=='submit'}});
 const q=await approved();await assert.rejects(l.generate(ctx,req(q)),{code:'DENIED'});assert.equal((await l.summary(ctx)).reserved,0);assert.equal(calls.length,0);
});
test('模型用量不会重复计，缺金额不等于免费，补结算保留 token',async()=>{
 const {l,ctx}=fixture();const c={...ctx,project:''},entry={callId:'m',kind:'text',model:'selected',usage:{total_tokens:15,secret:'not stored'}};
 await l.recordUsage(c,entry);await l.recordUsage(c,entry);assert.equal((await l.summary(c)).unknownCount,1);
 await l.recordUsage(c,{...entry,usage:{},actual:6});const s=await l.summary(c);assert.equal(s.spent,6);assert.equal(s.unknownCount,0);assert.deepEqual(s.entries[0].usage,{total_tokens:15});
});
test('企业网关只用显式 https 路由与固定模型，故障不切换、不泄露 token',async()=>{
 for(const kind of ['image','edit','video']){
 const trace=[];const provider=createGateway({baseURL:'https://example.invalid/media/v1',kind,model:'fixed',token:'fake',unitPrice:200,fetchImpl:async(url,o)=>{
 trace.push({url,o});const k=o.headers['Idempotency-Key']??url.split('/').at(-1);return Response.json({operationId:k,kind,model:'fixed',currency:'CNY',state:o.method==='GET'?'settled':'accepted',actual:200,receipt:'id',outputs:[{id:'media',mime:kind==='video'?'video/mp4':'image/png'}]});}});
 const {l,ctx,approved,spec,req}=fixture({provider});const inputs=kind==='edit'?{...spec.inputs,imageId:'a',maskId:'m'}:spec.inputs;
 const q=await approved(ctx,{...spec,kind,inputs});const op=await l.generate(ctx,{...req(q),inputs});assert.equal(op.state,'accepted');
 const result=await l.status(ctx,op.operationId);assert.equal(result.state,'settled');assert.equal(result.outputs[0].id,'media');
 assert.equal(trace[0].o.redirect,'error');assert.equal(trace[1].o.method,'GET');assert.equal(trace[1].url,trace[0].url+'/'+trace[0].o.headers['Idempotency-Key']);assert.ok(!JSON.stringify(result).includes('fake'));
 }
});
