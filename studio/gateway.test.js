'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const net=require('node:net');
const {start,checkLegacy,configure}=require('./gateway');
const {MODEL}=require('./config');
const {EventDispatcher}=require('@larksuiteoapi/node-sdk');
async function freePort(){
  const s=net.createServer();await new Promise((ok,fail)=>s.once('error',fail).listen(0,'127.0.0.1',ok));
  const port=s.address().port;await new Promise(ok=>s.close(ok));return port;
}
async function setup(){
  const editorPort=await freePort(),lockPort=await freePort(),events=[],logs=[];
  const cfg={mode:'personal',origin:'http://127.0.0.1:'+editorPort,editorPort,feishu:{appId:'demo',appSecret:'fake'},model:{id:MODEL},
    directory:[{tenant:'synthetic',space:'demo',aclRev:1,members:{a:['owner']},chats:{c:['a']}}]};
  const state={cfg,events,logs};
  const deps={lockPort,checkLegacy:()=>{},config:()=>cfg,fetchImpl:async url=>{assert.equal(url,'http://127.0.0.1:3425/v1/models');return Response.json({data:[{id:MODEL}]});},
    log:s=>logs.push(s),openStore:()=>({directory:()=>null,configureSpace:d=>events.push(d.space),close:()=>events.push('db_closed')}),
    sdk:{EventDispatcher,Domain:{Feishu:1},Client:class{constructor(o){o.logger.error('fake');}},WSClient:class{
      constructor(o){this.o=o;}
      start({eventDispatcher}){state.dispatch=(type,event)=>eventDispatcher.invoke({schema:'2.0',header:{event_type:type,event_id:'e',tenant_key:'t'},event},{needCheck:false});this.o.onReady();}
      close(){events.push('ws_closed');}
    }},
    runtime({stop,report}){
      state.stop=stop;report('unknown-secret');report('model_ok',10);
      return {editor:{handler(req,res){res.end('canvas');},close(){events.push('editor_closed');}},
        receive(ev){state.ev=ev;},action:async raw=>{state.raw=raw;return {toast:{type:'success',content:'已收'}};},
        close(){events.push('app_closed');},async drain(){await stop();events.push('drained');}};
    }};
  return {...state,deps,state};
}
test('自检无网关、无开库、拒绝型号错配及旧进程',async()=>{
  const {deps,events,logs}=await setup();await start({check:true},deps);assert.deepEqual(events,[]);assert.match(logs[0],/CHECK_OK/);
  await assert.rejects(start({check:true},{...deps,fetchImpl:async()=>Response.json({data:[]})}),{code:'MODEL'});
  for(const cmd of ['node node trial/gateway.js --live','node node /work/next/private-chat.js --live','/bin/node node server/module-f/feishu-gateway.js'])assert.throws(()=>checkLegacy(cmd),{code:'LEGACY'});
  checkLegacy('node node studio/gateway.js --live');
});
test('重启跳过等价目录，同版篡改和旧版目录拒绝，递增才写入',async()=>{
  let writes=0;const d={tenant:'t',space:'s',aclRev:2};const db={directory:()=>({...d}),configureSpace:()=>writes++};
  await configure(db,[d]);assert.equal(writes,0);
  for(const changed of [{...d,aclRev:1},{...d,members:{}}])await assert.rejects(configure(db,[changed]),{code:'STALE'});
  await configure(db,[{...d,aclRev:3}]);assert.equal(writes,1);
});
test('模拟网关与实际 SDK 内存解包、HTTP 限路由、单实例、队列中退出不死锁',{timeout:10000},async t=>{
  const {cfg,deps,state,events,logs}=await setup();const h=await start({},deps);t.after(()=>h.shutdown());
  await assert.rejects(start({},deps),{code:'LOCK'});
  assert.equal((await fetch(cfg.origin+'/')).status,404);assert.equal(await (await fetch(cfg.origin+'/editor/')).text(),'canvas');
  await state.dispatch('im.message.receive_v1',{message:{message_id:'m'}});assert.equal(state.ev.event_id,'e');assert.equal(state.ev.message.message_id,'m');
  const raw={operator:{open_id:'a'},context:{open_chat_id:'c',open_message_id:'m'},action:{value:{id:'x'}}};
  assert.equal((await state.dispatch('card.action.trigger',raw)).toast.type,'success');
  assert.equal(state.raw.tenant_key,'t');assert.equal(state.raw.operator.open_id,'a');assert.equal(state.raw.context.open_message_id,'m');
  state.stop();assert.equal(await h.finished,0);assert.equal(await h.shutdown(),0);
  assert.deepEqual(events,['demo','app_closed','ws_closed','editor_closed','drained','db_closed']);assert.deepEqual(logs,['model_ok count=10','WS_READY personal']);
  await (await start({},deps)).shutdown();
});
test('HTTP 端口占用时回收应用、库和进程锁，禁止连接飞书',async t=>{
  const {cfg,deps,events,state}=await setup();const s=net.createServer();await new Promise(ok=>s.listen(cfg.editorPort,'127.0.0.1',ok));
  t.after(()=>s.close());await assert.rejects(start({},deps),{code:'EDITOR'});assert.equal(state.dispatch,undefined);assert.equal(events.at(-1),'db_closed');
});
