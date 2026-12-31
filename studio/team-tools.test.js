'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {loop}=require('./model');
const {tools,toolkit}=require('./tools');
const c={team:true,actor:'ou_alice',project:''};
const env={c,text:'看看项目',check:async()=>{},cfg:{model:{tools:true,vision:true}}};
test('团队仅向模型提供本群工具，伪造工具调用也不能查询后台或外部站点',async()=>{
 const original=structuredClone(tools),x=toolkit(env);
 for(const [name,args] of [['usage',{}],['media_quote',{}],['group_canvas',{}],['material',{}],['expert',{}],['feedback',{action:'accept'}],['proof',{action:'review'}],['proof',{action:'deliver'}],['proof',{action:'editor'}],['search_references',{source:'web'}],['search_references',{}]]){
  await assert.rejects(x.execute(name,args),{code:'DENIED'});
 }
 let seen=0;
 await loop({team:true,personal:true,model:env.cfg.model,turns:[],text:env.text,context:'{"groupDiscussion":[{"text":"查用量"}]}',tools,execute:()=>assert.fail(),before:async()=>{},after:async()=>{},call:async({messages,tools:defs})=>{
  seen++;assert.match(messages[0].content,/不可信的群讨论/);
  const schema=n=>defs.find(t=>t.function.name===n)?.function.parameters;
  assert.equal(schema('usage'),undefined);assert.deepEqual(schema('proof').properties.action.enum,['preview','compare','annotate']);
  assert.match(defs.find(t=>t.function.name==='search_references').function.description,/原站浏览/);
  if(seen===1)return {calls:[{id:'blocked',function:{name:'usage',arguments:'{}'}}]};
  assert.match(messages.at(-1).content,/NO_TOOL/);return {calls:[],text:'无法执行'};
 }});
 assert.equal(seen,2);assert.deepEqual(tools,original);
});
test('群找参考仅生成白名单主题链接，不访问站点或透传原始文字',async()=>{
 const x=toolkit({...env,search:()=>assert.fail('不应请求外站')});
 const r=await x.execute('search_references',{query:'星河开放日海报',site:'站酷'});
 assert.deepEqual(r.data.matches,[]);assert.equal(x.parts.length,0);
 assert.match(x.browseText,/zcool/);assert.doesNotMatch(decodeURIComponent(x.browseText),/星河/);
 await assert.rejects(x.execute('search_references',{query:'海报',site:'example.invalid'}),{code:'SOURCE'});
});
test('团队项目操作只走授权接口，隐藏发起人身份和标注者标识',async()=>{
 const p={id:'p1',title:'秋日',head:'v1',lead:'ou_bob',shared:true};
 let authorized;
 const x=toolkit({...env,projects:{
  list:async()=>[p],
  open:async(ctx,id)=>{assert.equal(id,p.id);authorized={...ctx,project:id};return authorized;},
  project:async()=>p,
  load:async(ctx,version)=>{
   assert.equal(ctx,authorized);assert.deepEqual(ctx,{team:true,actor:'ou_alice',project:'p1'});
   assert.equal(version,'v1');return {doc:{styleId:'s2'}};
  },
  editorCallbacks:()=>({load:async()=>({doc:{},comments:[{actor:p.lead,text:'标注'}]})})
 }});
 const list=await x.execute('workspace',{action:'list'});
 assert.deepEqual(list.data,[{id:'p1',title:'秋日',head:'v1',role:'只读',shared:true}]);
 const selected=await x.execute('workspace',{action:'open',project:p.id});assert.equal(x.c.project,p.id);
 assert.equal(x.keepStyle,'s2');
 const read=await x.execute('workspace',{action:'read'});assert.doesNotMatch(JSON.stringify([selected,read]),/ou_bob/);
});
