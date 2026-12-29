'use strict';
// Explicit local subscription probe. No Feishu connection, real directories, or user content.
const {openStore}=require('./store');const {hash,MODEL}=require('./config');const {runtime}=require('./runtime');const sharp=require('sharp');const assert=require('node:assert/strict');const {infer}=require('./model');
async function probe(mode){
 const cfg={mode:'personal',model:{id:MODEL,url:'http://127.0.0.1:3425/v1/chat/completions',tools:true,vision:true},origin:'http://127.0.0.1:39388',policy:{retentionDays:30},owner:hash('ch','u'),directory:[{tenant:'personal',space:'private',members:{owner:['owner','reviewer','editor','budget','admin']},chats:{private:['owner']},privateChats:['private'],aclRev:1}]};
 const db=await openStore({dir:'memory://',key:require('node:crypto').randomBytes(32),strict:true});let app,seq=0,usage=0;const sent=[];
 try{await db.configureSpace(cfg.directory[0]);
 app=runtime({cfg,db,report:(code,n)=>{if(code==='model_ok')usage+=n;console.info(code,n||'');},call:async args=>{const r=await infer(args);console.log(r.model,r.calls.map(t=>t.function.name));return r;},transport:{send:async(_,p)=>{await p.beforeReply();if(p.buffer){const meta=await sharp(p.buffer).metadata();console.log(meta.format,meta.width,meta.height);}else console.log(p.text||p.kind);sent.push(p);return {messageId:'s'+sent.length};}}});
 async function send(text,parent_id){const n=++seq;const start=sent.length;app.receive({event_id:'e'+n,sender:{sender_type:'user',sender_id:{open_id:'u'}},message:{chat_type:'p2p',chat_id:'ch',message_id:'m'+n,parent_id,message_type:'text',create_time:String(Date.now()),content:JSON.stringify({text})}});await app.drain();const parts=sent.slice(start);assert.ok(parts.length);return parts.filter(p=>p.kind==='image');}
 if(mode==='search'){
 await send('准备做一场抖音招生直播，海报上最该突出什么？先一句话说说。');const refs=await send('想看瑞士网格海报的参考图，有哪些？');assert.ok(refs.length>=2);
 const links=sent.flatMap(p=>p.text?.split('\n')||[]).filter(require('./search').isPreviewUrl);
 assert.equal(links.length,refs.length);assert.ok(links.every(url=>new URL(url).hostname!=='www.sucai999.com'));
 await send(`第${refs.length}张的留白怎么用？`,'s'+(sent.indexOf(refs.at(-1))+1));
 }else if(mode==='design'){
 assert.ok((await send('做一张开放日海报草稿，标题“星河开放日”，时间5月18日，希望科技感但不要蓝色。直接给一张。')).length);assert.ok((await send('只把日期改为5月25日，其他全别动。')).length);
 }else if(mode==='advice'){assert.equal((await send('一张手机招生海报要塞进600字说明，你建议怎么排？先给建议，不用做图。')).length,0);assert.equal((await send('顺便问一下，为什么日落看起来是红色的？')).length,0);}
 else throw Error('mode');
 }finally{console.log('reported tokens',usage);app?.close();await db.close();}
}
if(require.main===module&&process.argv[2]==='--subscription')probe(process.argv[3]).catch(e=>{console.error(e.code||e.name);process.exitCode=1;});
