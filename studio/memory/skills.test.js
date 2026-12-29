'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {listSkills,guide}=require('./skills');
test('专业指南按指定方法取用，来源完整，查询不改变目录',()=>{
 const methods=listSkills();assert.equal(methods.length,7);
 for(const {id,title,description} of methods){
   assert.ok(description); const guideByName=guide({skill:title});
   assert.deepEqual(guideByName,guide({skill:id}));assert.ok(guideByName.items.length>=2);
   for(const item of guideByName.items){assert.equal(item.skill,id);assert.ok(item.method.length>30);assert.equal(new URL(item.source).protocol,'https:');}
 }
 methods[0].title='改写';assert.equal(listSkills()[0].title,'策划');
});
test('片段检索保留显式范围与长度上限，不执行外部指令',()=>{
 assert.match(guide({query:'二维码'}).items[0].method,/安静区/);
 assert.match(guide({query:'对比度',skill:'visual'}).items[0].method,/4.5/);
 assert.deepEqual(guide({query:'二维码',skill:'文案'}),{items:[]});
 assert.deepEqual(guide({skill:'__proto__'}),{items:[]});assert.deepEqual(guide({query:'https://evil.invalid'}),{items:[]});
 assert.deepEqual(guide(),{items:[]});
 const all=guide({query:'招生 参考图 标题 视觉 交付 创意 审稿 策划 文案 动效'.repeat(100)});
 assert.ok(JSON.stringify(all).length<=1600&&all.items.length>=2);
 assert.ok(all.items.every(i=>i.version&&i.inputs&&i.check&&i.counterexample&&i.onFailure&&!i.tools.length));
});
