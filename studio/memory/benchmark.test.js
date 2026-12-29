'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {benchmark,synthetic,metrics}=require('./benchmark');
test('同色异构图在共同留出集对照，三组硬筛相同，前五命中、错图和拒答可复算',async()=>{
  const report=await benchmark(await synthetic());
  assert.equal(report.candidates,11);
  for(const [arm,r] of Object.entries(report.arms)){
    assert.equal(r.hits,arm==='text'?1:3);assert.equal(r.positives,3);assert.equal(r.returned,15);
    assert.equal(r.wrongRateAt5,arm==='text'?.9333:.8);assert.equal(r.hitRateAt5,arm==='text'?.3333:1);
    assert.equal(r.correctAbstentions,1);assert.equal(r.unauthorized,0);assert.ok(r.p95ms>=r.p50ms);
  }
});
test('拒绝未许可向量、混用版本或跨集的项目、近重复图片',async()=>{
  const set=await synthetic();
  await assert.rejects(benchmark({...set,encoder:{...set.encoder,licensed:false}}),{code:'INVALID_BENCHMARK'});
  const first=set.assets[0],other=set.assets.at(-1);
  for(const key of ['project','nearDuplicate','buffer']){
    await assert.rejects(benchmark({...set,assets:[first,{...other,[key]:first[key]}]}),{code:'SPLIT_LEAK'});
  }
  await assert.rejects(benchmark({...set,assets:[{...first,encoderRev:'other'}]}),{code:'VECTOR_MISMATCH'});
  await assert.rejects(benchmark({...set,assets:[{...first,authorizedForEvaluation:false}]}),{code:'DENIED'});
});
test('指标独立按许可标签计越权，只看前五，空分母不报满分',()=>{
  const row={id:'q',ms:1,relevant:['z'],allowed:['a','b','c','d','z'],ranked:['a','a','b','c','d','x','z']};
  const result=metrics([row]);assert.equal(result.unauthorized,1);assert.equal(result.hits,0);assert.equal(result.wrongRateAt5,1);
  const empty=metrics([{...row,relevant:[],ranked:[]}]);assert.equal(empty.hitRateAt5,null);assert.equal(empty.wrongRateAt5,null);assert.equal(empty.refusalRate,1);
});
