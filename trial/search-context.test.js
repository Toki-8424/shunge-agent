'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {createGallery,compare}=require('./visual-advisor');
test('长标题换行不让间隔号落在下一行开头',()=>{
 const svg=require('./art').renderDraft({title:'机器人实验室·入学答疑',style:'A'});
 assert.match(svg,/机器人实验室·/);
 assert.doesNotMatch(svg,/>·入学答疑/);
});
test('选图中的否定、询问和取消都不出稿',async()=>{
 let writes=0;
 const ask=require('./design').createDialog(()=>{writes++;return 'test'},{synthetic:true,refs:require('./references')});
 await ask('做张招生直播海报，示例学校，6月9日 19:00，平台：视频号，行动：点击预约');
 await ask('确认');assert.equal(writes,1);
 await ask('先选第2张做参考');
 const prior=await ask('刚才选的是哪张');
 assert.match(prior,/已选/);
 for(const tail of ['会怎样？','，不要选它']){
  await ask('选第1张做参考'+tail);
  assert.equal(await ask('刚才选的是哪张'),prior);
 }
 for(const tail of ['不要出稿','别出稿','好吗？','取消设计'])await ask('选第1张做参考，'+tail);
 await ask('B');assert.equal(writes,1);
});
test('具体场景优先，精确名称不退回校园泛图',async()=>{
 const g=createGallery(require('./references'),true);
 for(const [q,label] of [['帮我找校园阅览室的背景图，有现成的吗？','几何图书馆'],['查图库，校园操场的照片有没有？','追风跑道']]){
  await g.browse(q);
  assert.deepEqual(g.items.map(i=>i.label),[label]);
 }
 await g.browse('找名字叫《校园火山》的参考图');
 assert.equal(g.items.length,0);
 assert.match(compare('甲是蓝色，乙是红色，哪版更好？请选择'),/无法判断/);
});
