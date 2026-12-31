'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {runtime}=require('./runtime');
const {hash,MODEL,studioDefaults}=require('./config');
const {review}=require('./review-fixture');
const {openStore}=require('./store');
const {recommendStyles,abstractRules}=require('./style-catalog');
const {reviewStyle}=require('./design');
const {refersToAsset}=require('./style-runtime');

test('素材列表后口头指代优先指向素材，明确的风格指令仍可使用',()=>{
 const state={styleReference:true,styleSession:{pending:true,options:['s1','s2','s3']}};
 for(const text of ['刚才那个','就用第二个','第二张','按第三个来做'])assert.equal(refersToAsset(text,state),true);
 for(const text of ['看看风格','换一种感觉','第二个风格'])assert.equal(refersToAsset(text,state),false);
 assert.equal(refersToAsset('刚才那个',{},{}),true);
 assert.equal(refersToAsset('刚才那个',{styleSession:{pending:true}},{}),false);
});

async function setup(t){
 const bot='ou_bot',people=['ou_a','ou_b'];
 const group=n=>({team:true,tenant:'team',sourceTenant:'t',space:'g'+n,aclRev:1,members:{ou_a:['owner','editor'],ou_b:['editor']},chats:{['oc_'+n]:people}});
 const directory=[{tenant:'personal',space:'private',members:{owner:['owner','editor','reviewer','admin','budget']},chats:{private:['owner']},privateChats:['private'],aclRev:1},group(1),group(2)];
 const cfg={...studioDefaults,mode:'personal',team:{botId:bot},directory,owner:hash('ch',people[0]),origin:'http://127.0.0.1:39388',policy:{retentionDays:30},model:{id:MODEL,tools:true,vision:true}};
 const db=await openStore({dir:'memory://',key:Buffer.alloc(32,4),strict:true});
 for(const row of directory)await db.configureSpace(row);
 let i=0,tick=Date.now(),app,current;
 const sent=[],errors=[],calls=[],scores=[],proofs=[];
 function boot(){app?.close();app=runtime({cfg,db,now:()=>tick,report:(name,code)=>{if(name==='job_error')errors.push(code);},transport:{audience:async()=>people,send:async(c,p)=>{await p.beforeReply();current=c;sent.push(p);return {messageId:'r'+sent.length};}},search:async()=>assert.fail('unexpected search'),call:async({messages,tools})=>{
   const last=messages.at(-1).content;calls.push(JSON.stringify(messages));
   if(tools.length===1&&tools[0].function.name==='review_draft'){
    const {draftId}=JSON.parse(messages.findLast(m=>m.role==='tool').content);
    proofs.push({draftId,pixels:last[1].image_url.url});
    return review(messages,scores.shift());
   }
   const edit=JSON.stringify(last).includes('只改日期');
   const args=edit?{ops:[{op:'replaceText',layer:'date',value:'5月29日'}],reason:'只改日期'}:{theme:'paper',title:JSON.stringify(last).includes('换风格')?'错误替换':'校园开放日',date:'5月21日',reason:'清晰呈现开放日主题'};
   return {text:'',calls:[{id:'call'+(++i),function:{name:edit?'revise':'create_draft',arguments:JSON.stringify(args)}}]};
 }});}
 boot();t.after(async()=>{app.close();await app.drain();await db.close();});
 async function send(text,n=0,user=people[0]){
   const key='@_user_1',id=++i,start=sent.length;
   app.receive({event_id:'e'+id,sender:{sender_type:'user',tenant_key:'t',sender_id:{open_id:user}},message:{message_id:'m'+id,chat_id:n?'oc_'+n:'ch',chat_type:n?'group':'p2p',message_type:'text',create_time:String(++tick),mentions:n?[{key,id:{open_id:bot},name:'顺哥'}]:[],content:JSON.stringify({text:n?key+' '+text:text})}});
   await app.drain();assert.deepEqual(errors,[]);return sent.slice(start);
 }
 async function latest(){const p=await db.get(current,'project',current.project);assert.ok(p,JSON.stringify([sent.at(-1)?.text,calls.at(-1)?.slice(-600)]));return (await db.get(current,'version',p.value.head)).value;}
 async function tap(part){
   const button=part.card.elements.find(e=>e.tag==='action').actions[1];
   await app.action({operator:{open_id:people[0]},context:{open_chat_id:'ch',open_message_id:'r'+(sent.indexOf(part)+1)},event_id:'tap'+(++i),action:{value:button.value}});
   await app.drain();assert.deepEqual(errors,[]);
 }
 return {send,calls,latest,boot,tap,scores,proofs,versions:()=>db.list(current,'version')};
}

test('实际默认配置：私聊推荐、重启选择、看图复核、改日期、换风格保留文案与版本链',async t=>{
 const {send,calls,latest,boot}=await setup(t),brief='做开放日海报';
 const parts=await send(brief);assert.equal(parts.filter(p=>p.kind==='illustration').length,3);assert.equal(calls.length,0);
 boot();await send('第二个');const original=await latest();const selected=recommendStyles(brief)[1];
 assert.equal(original.doc.styleId,selected);assert.ok(reviewStyle(original.doc).ok);assert.equal(calls.length,2);
 assert.ok(calls[0].includes(abstractRules(selected).split('\n')[0]));assert.doesNotMatch(calls[0],/星河实验学校|看见成长的力量|sourceIndex|\.pptx|\.jpg|\/Users\//i);
 await send('只改日期为5月29日');const edit=await latest();assert.equal(edit.doc.styleId,selected);assert.deepEqual(edit.parents,[original.id]);
 await send('换一种感觉');const next=await latest();assert.notEqual(next.doc.styleId,selected);assert.deepEqual(next.parents,[edit.id]);
 for(const [id,value] of [['title','校园开放日'],['date','5月29日']])assert.equal(next.doc.layers.find(l=>l.id===id).text,value);
 assert.equal(calls.length,6);await send('清除对话');await send('做开放日海报，用上次那个');assert.equal((await latest()).doc.styleId,next.doc.styleId);
});
test('群聊点名推荐、替我选、反馈和上次按群和人员隔离，私聊自由创作',async t=>{
 const {send,calls,latest}=await setup(t);
 const parts=await send('做校园开放日海报',1);assert.equal(parts.filter(p=>p.kind==='image').length,3);
 await send('替我选',1);assert.ok((await latest()).doc.styleId);assert.equal(calls.length,2);
 await send('喜欢这个风格',1);
 for(const [n,user] of [[1,'ou_b'],[2,'ou_a'],[0,'ou_a']])assert.match((await send('用上次那个',n,user)).at(-1).text,/没有|还没/);
 assert.equal(calls.length,2);
 await send('自由创作一张开放日海报');assert.equal((await latest()).doc.styleId,undefined);
});
test('私聊按钮与推荐绑定，旧卡不能改变当前选择',async t=>{
 const {send,calls,latest,tap}=await setup(t);
 const a=await send('做读书节海报'),b=await send('做招生海报');
 await tap(a.at(-1));assert.equal(calls.length,0);
 await tap(b.at(-1));assert.equal(calls.length,2);assert.equal((await latest()).doc.styleId,recommendStyles('做招生海报')[1]);
 await tap(b.at(-1));assert.equal(calls.length,2);
});
test('换风格遇硬伤换版再看图，只提交通过的版本；连续两次84分停下并保留原稿',async t=>{
 const {send,calls,latest,scores,proofs,versions}=await setup(t);
 await send('用海天光弧做开放日海报');const base=await latest();assert.equal(base.doc.styleId,'s1');
 scores.push({fatal:true});
 const result=await send('换成深蓝叠浪');const next=await latest();
 assert.equal(result.filter(p=>p.kind==='illustration').length,1);
 assert.equal(next.doc.styleId,'s2');assert.ok(reviewStyle(next.doc).ok);
 assert.equal(proofs.length,3);assert.notEqual(proofs[1].draftId,proofs[2].draftId);
 assert.ok(proofs[1].pixels!==proofs[2].pixels);assert.deepEqual(next.parents,[base.id]);
 const copy=doc=>doc.layers.filter(l=>l.type==='text').map(l=>[l.id,l.text]).sort();
 assert.deepEqual(copy(next.doc),copy(base.doc));assert.equal((await versions()).length,2);
 const low={scores:{idea:15,impact:18,composition:14,typography:14,detail:9,brand:9,reach:5}};
 scores.push(low,low);const failed=await send('换成蓝白书卷');
 assert.equal(proofs.length,5);assert.ok(proofs[3].pixels!==proofs[4].pixels);
 assert.equal(failed.length,1);assert.match(failed[0].text,/两版.*停止.*保留/);
 assert.equal(calls.length,8);assert.equal((await latest()).id,next.id);assert.equal((await versions()).length,2);
});
