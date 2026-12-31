'use strict';
const net=require('node:net');
const http=require('node:http');
const {execFileSync}=require('node:child_process');
const {isDeepStrictEqual}=require('node:util');
const {ensure,MODEL}=require('./config');
const quiet=()=>{};
const logger={trace:quiet,debug:quiet,info:quiet,warn:quiet,error:quiet};
const known=new Set(['LEGACY','LOCK','EDITOR','MODEL','CONFIG','DIRECTORY','STALE','APP','BINDING','DEPLOYMENT','DATA_DIR','FILE_PERMISSIONS','MISSING_KEY']);
function checkLegacy(listing=execFileSync('/bin/ps',['-axo','comm=,args='],{encoding:'utf8',maxBuffer:16*1024*1024})){
  for(const row of listing.split('\n')){
    if(!/^\s*(?:\S*\/)?node\s/.test(row))continue;
    ensure(!/(?:^|[\s/])(?:trial\/gateway|feishu-gateway|next\/private-chat)\.js(?:\s|$)/.test(row),'LEGACY');
  }
}
async function preflight(cfg,fetchImpl){
  ensure(Array.isArray(cfg.directory)&&cfg.directory.length>0,'DIRECTORY');
  const keys=new Set();
  for(const d of cfg.directory){
    const key=JSON.stringify([d.tenant,d.space]);
    ensure(!keys.has(key)&&d.tenant&&d.space&&d.members&&d.chats&&Number.isSafeInteger(d.aclRev)&&d.aclRev>0,'DIRECTORY');keys.add(key);
  }
  ensure(Number.isInteger(cfg.editorPort)&&cfg.editorPort>=1&&cfg.editorPort<=65535&&cfg.editorPort!==39387,'EDITOR');
  if(cfg.mode==='personal'){
    ensure(cfg.model.id===MODEL&&cfg.origin==='http://127.0.0.1:'+cfg.editorPort,'CONFIG');
    const result=await fetchImpl('http://127.0.0.1:3425/v1/models',{redirect:'error',signal:AbortSignal.timeout(5000)});
    ensure(result.ok&&(await result.json()).data?.some(x=>x.id===MODEL),'MODEL');
  }else ensure(cfg.mode==='enterprise'&&new URL(cfg.origin).protocol==='https:','CONFIG');
}
async function configure(db,entries){
  for(const d of entries){
    const stored=await db.directory({tenant:d.tenant,space:d.space});
    if(stored&&isDeepStrictEqual(stored,d))continue;
    ensure(!stored||stored.aclRev<d.aclRev,'STALE');
    await db.configureSpace(d);
  }
}
function listen(server,port,code){
  return new Promise((resolve,reject)=>{
    const failed=()=>reject(Object.assign(Error(code),{code}));
    server.once('error',failed);
    server.listen(port,'127.0.0.1',()=>{server.off('error',failed);resolve();});
  });
}
function release(server){
  if(!server?.listening)return;
  return new Promise(resolve=>{server.close(resolve);server.closeIdleConnections?.();});
}
async function start({check=false}={},deps={}){
  const cfg=await (deps.config||require('./config').config)();
  const sdk=deps.sdk||require('@larksuiteoapi/node-sdk');
  const openStore=deps.openStore||require('./store').openStore;
  const runtime=deps.runtime||require('./runtime').runtime;
  const createTransport=deps.createTransport||require('./feishu').createTransport;
  const log=deps.log||console.info;
  ensure([sdk.Client,sdk.WSClient,sdk.EventDispatcher,openStore,runtime,createTransport].every(f=>typeof f==='function'),'CONFIG');
  await preflight(cfg,deps.fetchImpl||fetch);
  if(check){log(cfg.mode==='personal'?'CHECK_OK personal model_listed sdk_loaded':'CHECK_OK enterprise config_only sdk_loaded');return;}
  (deps.checkLegacy||checkLegacy)();
  const lock=net.createServer(socket=>socket.destroy());
  await listen(lock,deps.lockPort??39387,'LOCK');
  let db,app,server,ws,timeout,closing,done;
  const inflight=new Set();
  const finished=new Promise(resolve=>{done=resolve;});
  function shutdown(status=0){
    if(!closing)closing=Promise.resolve().then(async()=>{
      clearTimeout(timeout);
      const attempt=async fn=>{try{await fn();}catch{status=1;}};
      const released=release(server);
      await attempt(()=>app?.close());
      await attempt(()=>ws?.close({force:true}));
      await attempt(()=>app?.editor?.close());
      await released;
      await Promise.allSettled([...inflight]);
      await attempt(()=>app?.drain());
      await attempt(()=>db?.close());
      await release(lock);done(status);return status;
    });
    return closing;
  }
  // A queued command may await stop() inside drain(). Never return the drain promise to it.
  function stop(){void shutdown();}
  function failed(){if(!closing){log('WS_ERROR');void shutdown(1);}}
  function track(p){inflight.add(p);p.then(()=>inflight.delete(p),()=>inflight.delete(p));return p;}
  function report(event,n){
    if(!/^(?:model_ok|model_failed|queue_full|reply_ok|reply_failed|reply_partial|job_error|rejected|action_received|action_ok|action_rejected|task_ok|task_failed|receive_failed|action_failed|denied|paused|expired)$/.test(event))return;
    log(event+(Number.isSafeInteger(n)&&n>=0?' count='+n:''));
  }
  try{
    lock.on('error',failed);
    db=await openStore(cfg.store);await configure(db,cfg.directory);
    const opts={appId:cfg.feishu.appId,appSecret:cfg.feishu.appSecret,domain:sdk.Domain.Feishu,logger};
    const client=new sdk.Client(opts);
    const transport=createTransport({client});
    if(cfg.mode==='personal'&&cfg.owner)await require('./team-binding').init({cfg,db,transport});
    app=runtime({cfg,db,transport,stop,report});
    server=http.createServer({headersTimeout:10000,requestTimeout:30000},(req,res)=>{
      if(closing||!req.url.startsWith('/editor/')){res.writeHead(404);return res.end();}
      track(Promise.resolve().then(()=>app.editor.handler(req,res)).catch(()=>{if(!res.headersSent)res.writeHead(500);res.end();}));
    });
    server.setTimeout(60000,s=>s.destroy());
    await listen(server,cfg.editorPort,'EDITOR');server.on('error',failed);
    const eventDispatcher=new sdk.EventDispatcher({logger}).register({
      'im.message.receive_v1':event=>{if(!closing)app.receive(event);},
      'card.action.trigger':raw=>track((async()=>{
        const unavailable={toast:{type:'error',content:'操作未完成，请稍后核对项目状态。'}};
        if(closing)return unavailable;
        try{return await app.action(raw)??unavailable;}catch{report('action_failed');return unavailable;}
      })())
    });
    timeout=setTimeout(()=>{log('WS_TIMEOUT');void shutdown(1);},60000);
    ws=new sdk.WSClient({...opts,onReady(){if(!closing){clearTimeout(timeout);log('WS_READY '+cfg.mode);}},
      onReconnecting(){if(!closing)log('WS_RECONNECTING');},onReconnected(){if(!closing)log('WS_RECONNECTED');},onError:failed});
    Promise.resolve(ws.start({eventDispatcher})).catch(failed);
    return {shutdown,finished};
  }catch(err){await shutdown(1);throw err;}
}
if(require.main===module){
  process.umask(0o077);
  const mode=process.argv[2];if(!['--live','--check'].includes(mode))process.exit(2);
  let handle,requested;
  function quit(status){
    if(requested===undefined){requested=status;setTimeout(()=>process.exit(1),120000).unref();}
    if(handle)void handle.shutdown(status);
  }
  for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>quit(0));
  for(const signal of ['uncaughtException','unhandledRejection'])process.on(signal,()=>{console.error('RUNTIME_ERROR');quit(1);});
  start({check:mode==='--check'}).then(async result=>{
    if(!result)return;
    handle=result;if(requested!==undefined)quit(requested);
    process.exit(await handle.finished);
  }).catch(err=>{console.error('START_FAILED',known.has(err?.code)?err.code:'CONNECTION_OR_CONFIGURATION');process.exit(1);});
}
module.exports={start,checkLegacy,configure};
