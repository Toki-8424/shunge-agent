'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {createTransport}=require('./feishu');
const ctx={team:true,tenant:'team',space:'demo',aclRev:1,rawChat:'oc_t'};
const page=(ids,more=false)=>({code:0,data:{items:ids.map(member_id=>({member_id})),has_more:more,page_token:more?'next':undefined}});
function fixture(){
  const requests=[];
  const client={im:{chatMembers:{get(args){const d=Promise.withResolvers();requests.push({...d,args});return d.promise;}}}};
  return {requests,...createTransport({client})};
}
test('十位成员同群在途共用一份名单，每轮重新获取，独立取消与独立返回',async()=>{
 const {requests,audience}=fixture(),cancel=new AbortController();
 const peers=Array.from({length:10},(_,i)=>'ou_'+i);
 const pending=peers.map((actor,i)=>audience({...ctx,actor,signal:i?undefined:cancel.signal}));
 assert.equal(requests.length,1);cancel.abort();await assert.rejects(pending[0],{code:'FEISHU_AUDIENCE_FAILED'});
 requests[0].resolve(page(peers));const results=await Promise.all(pending.slice(1));
 results[0].pop();assert.deepEqual(results[1],peers);
 const next=Promise.all(peers.map(actor=>audience({...ctx,actor})));
 assert.equal(requests.length,2);requests[1].resolve(page(['ou_new']));
 assert.deepEqual(await next,peers.map(()=>['ou_new']));
});
test('取消最后一人后旧结果不能复用，撤权、换群和查询失败均独立',async()=>{
 const {requests,audience}=fixture(),ctl=new AbortController();
 const old=audience({...ctx,signal:ctl.signal});ctl.abort();await assert.rejects(old);
 const current=audience(ctx),changed=audience({...ctx,aclRev:2}),other=audience({...ctx,rawChat:'oc_else'});
 assert.equal(requests.length,4);
 requests[0].resolve(page(['ou_expired'],true));requests[2].resolve(page(['ou_changed']));requests[3].resolve(page(['ou_other']));
 assert.deepEqual(await changed,['ou_changed']);assert.deepEqual(await other,['ou_other']);
 const sibling=audience(ctx);assert.equal(requests.length,4);
 requests[1].reject(Error('unavailable'));await Promise.all([current,sibling].map(p=>assert.rejects(p,{code:'FEISHU_AUDIENCE_FAILED'})));
 const retry=audience(ctx);assert.equal(requests.length,5);requests[4].resolve(page(['ou_ok']));assert.deepEqual(await retry,['ou_ok']);
});
