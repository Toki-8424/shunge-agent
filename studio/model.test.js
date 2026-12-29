'use strict';
const test=require('node:test'),assert=require('node:assert/strict');const {loop,decode,infer,serialize,sensitive}=require('./model');const {tools}=require('./tools');
const model={id:'fixture',url:'https://model.example/v1/chat/completions',effort:'high',vision:true,tools:true,currency:'CNY'};
test('局部意图区分否定子句、限定动作和引号内的正文，禁止跨层和绕过',async()=>{
 const {toolkit}=require('./tools');
 const paint=layer=>({op:'setStyle',style:{fill:'#2244CC'},layer});
 const change=(layer,value)=>({op:'replaceText',layer,value});
 const move=layer=>({op:'move',layer,x:20,y:30});
 const date=change('date','周六'),title=change('title','蓝色星球');
 const projects={project:async()=>({head:'v1'}),load:async()=>({doc:{layers:['title','date'].map(id=>({id,style:{fill:'#000000'}}))}}),trial:async()=>{throw Object.assign(Error('fixture'),{code:'VALIDATED'});}};
 const cases=[
  ...['就好','就好了','就可以','就够了'].flatMap(end=>[
   ['把标题改成蓝色'+end,paint('title'),[paint('date'),move('title'),change('title','蓝色')]],
   ['把标题改成“蓝色”'+end,change('title','蓝色'),[paint('title'),title,move('title')]],
  ]),
  ...['只改日期，其他不动','只把日期改到周六，其他不动','只把日期换成周五，别动其他地方'].map(s=>[s,s.includes('周五')?change('date','周五'):date,[move('date'),move('title'),paint('date'),title]]),
  ...['只改标题颜色别改日期','仅把标题变成蓝色','只动标题颜色','标题改成蓝色，其余保持原样','只改标题颜色，其他不动'].map(s=>[s,paint('title'),[paint('date'),move('title'),title,date]]),
  ['只把标题改成‘蓝色星球’',title,[paint('title'),move('title'),date,change('title','别的标题')]],
  ['只把标题改成“蓝色星球，别改日期”',change('title','蓝色星球，别改日期'),[paint('title'),date]],
  ['只移动日期，其他不动',move('date'),[date,move('title')]],
 ];
 for(const [text,ok,bad] of cases){
  const x=toolkit({c:{project:'p'},cfg:{model},text,projects,check:async()=>{}});
  const run=args=>x.execute('revise',{reason:'指定修改',...args});
  await assert.rejects(run({ops:[ok]}),{code:'VALIDATED'},text);
  for(const args of [...bad.map(op=>({ops:[ok,op]})),{restore:'v0'},{baseVersion:'v0',ops:[ok]},{ops:[{op:'copy',layer:ok.layer,version:'v0'}]}])await assert.rejects(run(args),e=>['LAYER_ONLY','COLOR_ONLY'].includes(e.code),text);
 }
});
test('路径与 SVG 仅在验证过的坐标区分隔数字，文字及普通输入仍作敏感扫描',async()=>{
 const {toolkit}=require('./tools');
 const x=toolkit({c:{project:'demo'},cfg:{model},text:'做海报',check:async()=>{throw Object.assign(Error('fixture'),{code:'CHECKED'});}});
 const d='M0 0 C10 20 30 40 50 60 70 80 90 100 90 80 Z';assert.equal(sensitive(d),true);
 const layer={type:'path',id:'wave',box:{x:0,y:0,w:300,h:300},style:{fill:'#112233'},d};
 const svg=`<svg width="320" height="360"><path fill="#112233" d="${d}"/></svg>`;
 for(const spec of [{layers:[layer]},{svg}]){
  await assert.rejects(x.execute('create_draft',{...spec,reason:'波浪'}),{code:'CHECKED'});
  await assert.rejects(x.execute('create_draft',{...spec,reason:'学生名单'}),{code:'SENSITIVE'});
 }
 await assert.rejects(x.execute('create_draft',{reason:'波浪',svg:svg.replace('</svg>','<text x="20" y="40">学生名单</text></svg>')}),{code:'SENSITIVE'});
 await assert.rejects(x.execute('create_draft',{reason:'波浪',layers:[{...layer,d:'M0 0 C10 20 30 40 50 60 70 80 90 100 Z'}]}),{code:'INVALID_PATH'});
 await assert.rejects(x.execute('revise',{reason:'波浪',ops:[{op:'setPath',layer:'wave',d}]}),{code:'CHECKED'});
 await assert.rejects(x.execute('revise',{reason:'波浪',ops:[{op:'replaceText',layer:'title',value:d}]}),{code:'SENSITIVE'});
});
test('参数错误给出字段提示，不回显输入值或额外字段名',async()=>{
 const x=require('./tools').toolkit({c:{project:''},cfg:{model},text:'画海报'});
 const calls=[{layers:'PRIVATE_SAMPLE',reason:'云'},{layers:[{}],PRIVATE_SAMPLE:true,reason:'云'},{layers:[{}]}].map((args,i)=>({id:String(i),function:{name:'create_draft',arguments:JSON.stringify(args)}}));
 let n=0;const replies=[];
 await loop({model,tools,turns:[],text:'做海报',before:async()=>{},after:async()=>{},execute:x.execute,call:async({messages})=>{
  if(!n++)return {calls};replies.push(...messages.filter(m=>m.role==='tool').map(m=>m.content));return {calls:[],text:'未完成'};
 }});
 assert.match(replies[0],/layers 类型/);assert.match(replies[1],/未声明字段/);assert.match(replies[2],/reason 缺少必填项/);assert.doesNotMatch(replies.join(''),/PRIVATE_SAMPLE/);
});
test('个人绘图请求延长等待，企业和纯文字保持原限制，大图层参数只放宽绘图工具',async()=>{
 const observed=[];
 for(const personal of [true,false])for(const vision of [true,false])await loop({model:{...model,vision},personal,tools,turns:[],text:'设计海报',before:async()=>{},after:async()=>{},call:async({timeoutMs})=>{observed.push(timeoutMs);return {calls:[],text:'好'};}});
 assert.deepEqual(observed,[240000,90000,90000,90000]);
 const limits=name=>tools.find(t=>t.function.name===name).function.parameters.properties;
 assert.equal(limits('create_draft').layers.maxItems,512);assert.equal(limits('revise').ops.maxItems,512);assert.equal(limits('create_draft').svg.maxLength,131072);
 const body=name=>({model:model.id,choices:[{finish_reason:'tool_calls',message:{tool_calls:[{id:'1',function:{name,arguments:'x'.repeat(160000)}}]}}]});
 assert.equal(decode(body('create_draft'),model).calls.length,1);assert.throws(()=>decode(body('usage'),model),{code:'MODEL_INVALID'});
});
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
