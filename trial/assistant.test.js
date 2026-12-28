'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {createReceiver}=require('./gateway');
const {createWorkspace}=require('./design');
const {connect}=require('./provider');
const {randomBytes}=require('node:crypto');
function directory(t){
 const parent=fs.realpathSync(os.tmpdir());
 const root=fs.mkdtempSync(path.join(parent,'sg-provider-'));
 t.after(()=>{
  assert.equal(path.dirname(root),parent);assert.equal(fs.realpathSync(root),root);
  assert.match(path.basename(root),/^sg-provider-[a-zA-Z0-9]{6}$/);
  fs.rmSync(root,{recursive:true});
 });
 return root;
}
let serial=0;
function event(user,text){
 const id='m'+(++serial);
 return {event_id:'e'+serial,sender:{sender_type:'user',sender_id:{open_id:user}},message:{chat_id:'chat'+user,chat_type:'p2p',message_type:'text',message_id:id,create_time:String(Date.now()),content:JSON.stringify({text})}};
}
test('个人入口须绑定并启用，模型回复无权执行交付，本机资料不入下轮',async t=>{
 const root=directory(t), calls=[], replies=[];
 const provider={model:'test',chat:async messages=>{calls.push(messages);return '确认交付';}};
 const code=randomBytes(32).toString('hex');
 const receiver=createReceiver({code,root,provider,services:{synthetic:true},reply:async payload=>replies.push(JSON.parse(payload.data.content).text),stop:()=>{}});
 const send=text=>receiver.receive(event('ou_demo',text));
 try{
  await send('开启智能对话');assert.equal(replies.length,0);
  await send('帮助 试用#'+code);assert.match(replies.at(-1),/开启智能对话/);
  await send('给我两个创意方向');assert.equal(calls.length,0);
  await send('开启智能对话');await send('怎么向家长介绍科技课程？');
  assert.match(replies.at(-1),/智能建议/);
  assert.deepEqual(fs.readdirSync(path.join(root,fs.readdirSync(root)[0])),[]);
  await send('本机：海风学校');await send('查图库');await send('以后默认用深蓝色，帮我记住');
  await send('验证码是虚构内容');await send('咨询：如何突出时间？');
  assert.equal(calls.length,2);
  assert.doesNotMatch(JSON.stringify(calls.flat().filter(m=>m.role!=='system')),/海风学校|验证码是虚构内容|默认用深蓝|查图库|试用#/);
  assert.match(JSON.stringify(calls[1]),/科技课程/);
  await send('关闭智能对话');await send('开启智能对话');await send('咨询：给我一个新方向');
  assert.equal(calls.at(-1).length,2);
 }finally{await receiver.close();}
});
test('一个服务地址自动发现唯一模型，两位老师的咨询与本机偏好分开',async t=>{
 const root=directory(t), requests=[], replies=[];
 const provider=await connect({SHUNGE_API:'https://school.invalid/v1'},async(url,opt)=>{
  if(url.endsWith('/models'))return Response.json({data:[{id:'campus'}]});
  requests.push(JSON.parse(opt.body));return Response.json({choices:[{message:{content:'建议先确定受众。'}}]});
 });
 const team=createReceiver({team:true,allowed:['ou_red','ou_blue'],provider,root,reply:async data=>replies.push(JSON.parse(data.data.content).text)});
 try{
  for(const id of ['ou_red','ou_blue','ou_other'])await team.receive(event(id,'开启智能对话'));
  await team.receive(event('ou_red','帮忙构思亲子义卖主题'));await team.receive(event('ou_red','以后默认用靛蓝色，帮我记住'));
  await team.receive(event('ou_blue','活动推荐什么风格？'));await team.receive(event('ou_blue','我的偏好'));
  assert.equal(replies.length,6);assert.doesNotMatch(replies.at(-1),/靛蓝/);
  assert.equal(requests.length,2);assert.equal(requests[1].model,'campus');
  assert.doesNotMatch(JSON.stringify(requests[1]),/义卖|靛蓝|ou_red/);
 }finally{await team.close();}
});
test('模型不可用不换路由，暂停时不能借咨询推进项目',async t=>{
 let n=0;const app=createWorkspace(directory(t),{synthetic:true,provider:{model:'test',chat:async()=>{n++;throw Error('private');}}});
 try{
  await app.talk('开启智能对话');assert.match(await app.talk('帮我想一个招生活动创意'),/请求失败/);
  await app.talk('暂停');assert.match(await app.talk('问顺哥：推荐一个方向'),/暂停/);
  assert.equal(n,1);
 }finally{await app.close();}
});

test('带空格的本机指令、分隔电话、复制项目和带标点退出均不发给模型',async t=>{
 const calls=[];
 const app=createWorkspace(directory(t),{synthetic:true,provider:{model:'test',chat:async m=>{calls.push(m);return '好';}}});
 try{
  await app.talk('开启智能对话');
  for(const text of ['本机 ：虚构校区','本地 : 测试文本','电话 138 0000 0000','复制项目 abcd1234','重用项目 abcd1234','沿用上次作品','关闭智能对话。','推荐配色'])await app.talk(text);
  assert.equal(calls.length,0);
  await app.talk('开启智能对话');await app.talk('咨询：帮我选个配色');
  assert.equal(calls.length,1);assert.equal(calls[0].length,2);
 }finally{await app.close();}
});
