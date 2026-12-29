'use strict';
const {test,before,after}=require('node:test');
const assert=require('node:assert/strict');
const {randomUUID,randomBytes}=require('node:crypto');
const {openStore}=require('../store');
const sharp=require('sharp');
const {createMedia}=require('./service');
const {digest}=require('./index');
let db,png;
before(async()=>{
  db=await openStore({dir:'memory://',key:randomBytes(32)});
  png=await sharp({create:{width:16,height:16,channels:4,background:'#992299'}}).png().toBuffer();
});
after(async()=>db?.close());
function fixture({kind='image',deny=()=>false,submit,status,download}={}){
  const ctx={tenant:randomUUID(),space:'school',project:'draft',actor:'me',audience:['me'],roles:['owner','budget'],aclRev:1,task:'origin',chat:'dm',chatType:'p2p'};
  const doc={version:'v1',digest:digest('draft')};
  const spec={version:'v1',kind,prompt:'测试样稿',scope:'内部草稿'};
  const rights={license:'sample',display:true,store:true,commercial:false};
  const cfg={media:{origins:['https://unit.invalid'],limits:{tenant:1000,space:1000,task:1000},[kind]:{model:'sample',baseURL:'https://unit.invalid/v1',unitPrice:200,tokenEnv:'TEST_ONLY',rights}}};
  const calls=[],auth=[];
  const info={db,cfg,env:{TEST_ONLY:'mock'},authorize:async(c,a,r)=>{auth.push({a,r});return !deny(a,r);},current:async()=>doc,
    fetchImpl:async(url,opt)=>{
      calls.push({url,body:opt.body&&JSON.parse(opt.body),method:opt.method});
      const video=kind==='video',mime=video?'video/mp4':'image/png';
      if(url.includes('/assets/'))return download?download():new Response(video?Buffer.from('000000186674797069736f6d','hex'):png,{headers:{'content-type':mime}});
      const operationId=opt.headers['Idempotency-Key']||url.split('/').at(-1);
      const result=opt.method==='POST'?submit:status;
      return Response.json({operationId,kind,model:'sample',currency:'CNY',...(result?result():{state:'settled',actual:180,receipt:operationId,outputs:[{id:'file',mime}]})});
    }};
  const svc=createMedia(info);
  const prepare=async()=>{const q=await svc.quote(ctx,spec);await svc.confirm(ctx,q.id);await svc.approve(ctx,q.id);return q;};
  return {ctx,spec,doc,calls,auth,info,svc,prepare};
}
test('默认关闭、域名不符、许可不足时不向供应商发请求',async()=>{
 const {info,ctx,spec,calls}=fixture();
 await assert.rejects(createMedia({db}).quote(ctx,spec),{code:'NO_CAPABILITY'});
 info.cfg.media.image.rights.store=false;
 assert.throws(()=>createMedia(info),{code:'LICENSE_REQUIRED'});
 info.cfg.media.origins=[];assert.throws(()=>createMedia(info),{code:'INVALID_PROVIDER'});assert.equal(calls.length,0);
});
test('原型与付款分开，跨任务生成只结算一次，撤授权不交付',async()=>{
 const {svc,ctx,spec,calls,doc}=fixture();const q=await svc.quote(ctx,spec);
 await assert.rejects(svc.generate(ctx,q.id),{code:'CONFIRM_REQUIRED'});
 await svc.confirm(ctx,q.id);await assert.rejects(svc.generate(ctx,q.id),{code:'APPROVAL_REQUIRED'});
 await svc.approve(ctx,q.id);doc.version='v2';await assert.rejects(svc.generate(ctx,q.id),{code:'STALE_PROTOTYPE'});doc.version='v1';
 const result=await svc.generate({...ctx,task:'later'},q.id);assert.equal(result.state,'settled');assert.equal(result.actual,180);assert.deepEqual(result.buffer,png);assert.equal(result.rights.commercial,false);
 await svc.generate(ctx,q.id);assert.equal(calls.filter(c=>c.method==='POST').length,1);assert.equal((await svc.summary(ctx)).spent,180);
 await svc.revoke(ctx,q.id);assert.equal((await svc.status(ctx,q.id)).buffer,undefined);
});
async function maskPng(width=16,height=16,color=[255,255,255,255]){
 const bytes=Buffer.alloc(width*height*4);
 for(let offset=3;offset<bytes.length;offset+=4)bytes[offset]=255;
 for(const pos of [1,3])bytes.set(color,4*pos);
 return sharp(bytes,{raw:{width,height,channels:4}}).png().toBuffer();
}
async function inputsForEdit(f,mask=undefined){
 f.spec.assetId=await db.blob(f.ctx,png,'image/png',{scope:'project'});
 f.spec.maskId=await db.blob(f.ctx,mask||await maskPng(),'image/png',{scope:'project'});
}
test('编辑要求原图、同尺寸蒙版、参考逐项核权，拒绝 URL',async()=>{
 let revoked=false;
 const {svc,ctx,spec,calls,auth,prepare}=fixture({kind:'edit',deny:(a,r)=>a==='source'&&revoked&&r.reason==='mask'});
 await assert.rejects(svc.quote(ctx,{...spec,assetId:'https://unit.invalid/a'}),{code:'INVALID_INPUT'});
 await inputsForEdit({ctx,spec});spec.ref=await db.blob(ctx,png,'image/png',{scope:'project'});
 spec.referenceIds=[spec.ref];delete spec.ref;
 const q=await prepare();revoked=true;await assert.rejects(svc.generate(ctx,q.id),{code:'DENIED'});assert.equal(calls.length,0);
 revoked=false;const r=await svc.generate(ctx,q.id);assert.equal(r.edit.changed,0);assert.equal(r.edit.restored,0);assert.equal(calls[0].body.inputs.assets.length,3);assert.deepEqual(auth.filter(x=>x.a==='source').slice(-3).map(x=>x.r.blobId),[spec.assetId,spec.maskId,...spec.referenceIds]);
});
test('蒙版不连续，供应商整幅漂移，恢复 254 个非目标像素，重查仍一致',async()=>{
 const changed=await sharp({create:{width:16,height:16,channels:4,background:'#12345680'}}).png().toBuffer();
 const f=fixture({kind:'edit',download:()=>new Response(changed,{headers:{'content-type':'image/png'}})});
 await inputsForEdit(f);const q=await f.prepare();assert.deepEqual(await f.svc.editRange(f.ctx,q.id),{width:16,height:16,left:1,right:3,top:0,bottom:0,count:2});
 const r=await f.svc.generate(f.ctx,q.id);assert.equal(r.edit.restored,254);assert.equal(r.edit.changed,2);assert.equal(r.edit.outsideChanged,0);assert.equal(r.mime,'image/png');
 const after=await sharp(r.buffer).ensureAlpha().raw().toBuffer(),before=await sharp(png).ensureAlpha().raw().toBuffer(),incoming=await sharp(changed).ensureAlpha().raw().toBuffer();
 for(let p=0;p<256;p++)assert.equal(after.readUInt32LE(4*p),([1,3].includes(p)?incoming:before).readUInt32LE(4*p));
 assert.deepEqual((await f.svc.status(f.ctx,q.id)).buffer,r.buffer);assert.equal(f.calls.filter(x=>x.method==='POST').length,1);
});
test('全黑、全白、灰阶、彩色、透明、尺寸不符的蒙版均不报价',async()=>{
 const white=await sharp({create:{width:16,height:16,channels:3,background:'white'}}).png().toBuffer();
 for(const b of [await maskPng(16,16,[0,0,0,255]),white,await maskPng(16,16,[128,128,128,255]),png,await maskPng(16,16,[255,255,255,128]),await maskPng(15)]){
  const f=fixture({kind:'edit'});await inputsForEdit(f,b);await assert.rejects(f.svc.quote(f.ctx,f.spec),{code:'INVALID_MASK'});assert.equal(f.calls.length,0);
 }
});
test('局部结果尺寸不符、假 PNG、蒙版交付前失权不发图且不抹账',async()=>{
 for(const [body,denied,reason] of [[await maskPng(15),false,'EDIT_DIMENSIONS'],[png.subarray(0,10),false,'MEDIA_UNAVAILABLE'],[png,true,'MEDIA_UNAVAILABLE']]){
  const f=fixture({kind:'edit',deny:(a,r)=>denied&&a==='source'&&r.reason==='mask'&&r.phase==='delivery',download:()=>new Response(body,{headers:{'content-type':'image/png'}})});
  await inputsForEdit(f);const q=await f.prepare();const r=await f.svc.generate(f.ctx,q.id);
  assert.equal(r.reason,reason);assert.equal(r.buffer,undefined);assert.equal(r.actual,180);assert.equal(f.calls.length,denied?1:2);
 }
});
test('引用在提交或下载前失权，前者阻止扣款，后者保留账单且不下载',async()=>{
 for(const phase of ['submit','delivery']){
  const {svc,ctx,spec,calls,prepare}=fixture({deny:(a,r)=>a==='source'&&r.phase===phase});
  spec.referenceIds=[await db.blob(ctx,png,'image/png',{scope:'project'})];
  const q=await prepare();
  if(phase==='submit'){
    await assert.rejects(svc.generate(ctx,q.id),{code:'DENIED'});assert.equal(calls.length,0);assert.equal((await svc.summary(ctx)).reserved,0);
  }else{
    const result=await svc.generate(ctx,q.id);assert.equal(result.actual,180);assert.equal(result.buffer,undefined);assert.equal(calls.length,1);
  }
 }
});
test('通信中断后重启仅查单，已受理后矛盾回执不解除占用',async()=>{
 let n=0;
 const {svc,ctx,info,calls,prepare}=fixture({submit(){throw Error('simulated timeout');},status:()=>++n===1?{state:'accepted'}:{state:'not_charged',actual:0,accepted:false}});
 const q=await prepare();assert.equal((await svc.generate(ctx,q.id)).state,'unknown');
 const next=createMedia(info);assert.equal((await next.status(ctx,q.id)).state,'accepted');assert.equal((await next.status(ctx,q.id)).state,'unknown');assert.equal((await next.summary(ctx)).reserved,200);
 const recovered=createMedia(fixtureForRecovery(info));assert.deepEqual((await recovered.status(ctx,q.id)).buffer,png);assert.equal(calls.filter(x=>x.method==='POST').length,1);
 function fixtureForRecovery(i){const fake=fixture();return {...i,fetchImpl:fake.info.fetchImpl};}
});
test('错误媒体与跨站地址禁止下载，已结算费用保留',async()=>{
 for(const opts of [{download:()=>new Response('bad',{headers:{'content-type':'image/png'}})},{submit:()=>({state:'settled',receipt:'r',actual:180,outputs:[{id:'https://example.invalid',mime:'image/png'}]})}]){
  const {svc,ctx,calls,prepare}=fixture(opts);const q=await prepare();const r=await svc.generate(ctx,q.id);assert.equal(r.buffer,undefined);assert.equal(r.actual,180);assert.ok(r.reason);assert.ok(calls.every(c=>c.url.startsWith('https://unit.invalid/')));
 }
});
test('模拟视频响应及权利变化不重新请求生成',async()=>{
 const {svc,ctx,info,prepare,calls}=fixture({kind:'video'});const q=await prepare();assert.equal((await svc.generate(ctx,q.id)).mime,'video/mp4');
 info.cfg.media.video.rights.license='different';assert.equal((await createMedia(info).status(ctx,q.id)).reason,'RIGHTS_CHANGED');assert.equal(calls.length,2);
});
test('调用前预留上限、重放和未知费用补账',async()=>{
 const {ctx,svc:{ledger}}=fixture();const request={callId:'one',kind:'text',model:'sample',estimated:900};
 assert.equal((await ledger.reserveUsage(ctx,request)).fresh,true);assert.equal((await ledger.reserveUsage(ctx,request)).fresh,false);
 await ledger.recordUsage(ctx,{...request,usage:{total_tokens:20}});await assert.rejects(ledger.reserveUsage(ctx,{...request,callId:'two',estimated:200}),{code:'BUDGET_EXCEEDED'});
 await ledger.recordUsage(ctx,{...request,actual:300});assert.equal((await ledger.summary(ctx)).reserved,0);
 const unpriced={callId:'tool',kind:'search'};await ledger.recordUsage(ctx,unpriced);await ledger.recordUsage(ctx,{...unpriced,actual:10});assert.equal((await ledger.summary(ctx)).spent,310);
 assert.ok((await ledger.reserveUsage(ctx,{...request,callId:'last',estimated:690})).fresh);
});
