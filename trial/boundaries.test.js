'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {createDialog}=require('./design');
const {findReferences}=require('./references');
const fs=require('node:fs');
const start='做张招生直播海报，青芽示例学校，6月9日 19:00，平台：视频号，行动：点击预约';

test('引述、否定、改标题和整项取消彼此独立',async()=>{
  let count=0;
  const ask=createDialog(()=>{count++;return 'test'});
  await ask('老师原话是“帮我做张招生直播海报”');
  assert.doesNotMatch(await ask('进度'),/文案建议/);
  await ask(start);
  for(const line of ['请勿取消任务','我并不想取消任务','今天不取消任务']){
    await ask(line);
    assert.match(await ask('进度'),/6月9日/);
  }
  assert.match(await ask('标题：取消任务'),/标题：取消任务/);
  await ask('请把当前设计撤销吧');
  await ask('确认');
  assert.equal(count,0);
});

test('暂停后不能直接生成下一稿，恢复后才可选择',async()=>{
  let count=0;
  const ask=createDialog(()=>{count++;return 'test'});
  await ask(start);await ask('确认');await ask('这版先停一下');
  await ask('B');assert.equal(count,1);
  await ask('继续设计');await ask('A');assert.equal(count,2);
});

test('合成演练不枚举本机图库、不联网，只查询虚构物料',async t=>{
  const spy=t.mock.method(fs,'readdirSync',()=>{throw Error('private')});
  const net=t.mock.method(global,'fetch',()=>{throw Error('offline')});
  const items=await findReferences({},{synthetic:true,online:true});
  assert.ok(items.length>=2);
  assert.equal(spy.mock.callCount()+net.mock.callCount(),0);
  const ask=createDialog(undefined,{synthetic:true});
  assert.match(await ask('南门指示牌'),/虚构示例/);
});
