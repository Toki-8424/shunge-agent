'use strict';
const test=require('node:test'),assert=require('node:assert/strict');const {loop,decode,infer,serialize,sensitive}=require('./model');const {tools}=require('./tools');
const model={id:'fixture',url:'https://model.example/v1/chat/completions',effort:'high',vision:true,tools:true,currency:'CNY'};
test('型号、档位与协议，限额、实付和未知不混用',async()=>{
 const body={model:model.id,reasoning_effort:'high',billing:{currency:'CNY',actual:0},choices:[{finish_reason:'stop',message:{content:'回复'}}]};
 assert.equal(decode(body,model).actual,0);assert.equal(decode({...body,billing:null},model).actual,null);
 for(const override of [{model:'other'},{reasoning_effort:'low'}])assert.throws(()=>decode({...body,...override},model),{code:'MODEL_MISMATCH'});
 const alt={...model,url:'https://model.example/v1/responses'};const payload=serialize(alt,[{role:'assistant',tool_calls:[{id:'a',function:{name:'x',arguments:'{}'}}]},{role:'tool',tool_call_id:'a',content:'ok'}],tools);
 assert.equal(payload.store,false);assert.equal(payload.input[1].call_id,'a');assert.equal(payload.input[0].call_id,'a');assert.equal(payload.reasoning.effort,'high');
 let count=0;await assert.rejects(infer({model,messages:[],fetchImpl:async()=>{count++;return new Response(null,{status:429});}}),{code:'LIMIT'});assert.equal(count,1);
});
test('外来内容不能通过未知工具、重复调用或敏感输出越权',async()=>{
 const actual=[];const opts={model,tools,turns:[],text:'讨论海报',before:async()=>{},after:async()=>{},execute:async n=>{actual.push(n);return {data:{ok:true}};}};
 const tc=(id,name)=>({id,function:{name,arguments:'{}'}});let n=0;const answer=await loop({...opts,call:async()=>++n===1?{calls:[tc('1','pay'),tc('2','usage'),tc('3','usage')]}:{calls:[],text:'完成讨论'}});
 assert.deepEqual(actual,['usage']);assert.equal(answer,'完成讨论');await assert.rejects(loop({...opts,call:async()=>({calls:[],text:'学生名单'})}),{code:'OUTPUT'});
 for(const text of ['验证码：123456','学生名叫某某','家长姓名：某某','仅供内部','身份证号：样例','不要外发的内部资料'])assert.ok(sensitive(text));
});
