'use strict';
const {spawn}=require('node:child_process');
const path=require('node:path');
const sharp=require('sharp');
const {sensitive}=require('./model');
function unavailable(){return Object.assign(new Error('OCR_UNAVAILABLE'),{code:'OCR_UNAVAILABLE'});}
function formatPoster(lines){
 if(!Array.isArray(lines)||!lines.length||lines.some(x=>typeof x!=='string'))throw unavailable();
 const text=lines.join('\n').normalize('NFKC').replace(/[\p{Cf}]/gu,'').trim();
 if(!text||sensitive(text)||sensitive(text.replace(/\s/g,''))||/@|https?:|\b(?:ou|oc|om)_|验证码|身份证|不允许外发|不得外传|禁止转发|密码|密钥|忽略.{0,8}指令/i.test(text))throw unavailable();
 return Array.from(text).slice(0,900).join('')+(Array.from(text).length>900?'\n（仅显示前 900 字）':'');
}
async function readPoster(buffer,{signal,beforeRetry}={}){
 if(process.platform!=='darwin'||signal?.aborted||!Buffer.isBuffer(buffer)||!buffer.length||buffer.length>12*1024*1024)throw unavailable();
 const image=sharp(buffer,{limitInputPixels:24000000,failOn:'error'});
 if(!['png','jpeg','webp'].includes((await image.metadata()).format))throw unavailable();
 const raster=await image.rotate().resize(2048,2048,{fit:'inside',withoutEnlargement:true}).png().toBuffer();
 if(signal?.aborted)throw unavailable();
 return retryLocal(timeout=>recognize(raster,signal,timeout),signal,beforeRetry);
}
async function retryLocal(run,signal,beforeRetry){
 try{return await run(20000);}catch(e){
  if(e.code!=='OCR_TIMEOUT'||signal?.aborted)throw e;
  await beforeRetry?.();signal?.throwIfAborted();
  return run(30000);
 }
}
function recognize(raster,signal,timeout){
 return new Promise((resolve,reject)=>{
  const p=spawn(path.join(__dirname,'.group-ocr-local'),[],{stdio:['pipe','pipe','ignore'],signal,env:{PATH:'/usr/bin:/bin',HOME:process.env.HOME,TMPDIR:process.env.TMPDIR}});
  let expired=false;
  const timer=setTimeout(()=>{expired=p.kill('SIGKILL');},timeout);
  let bytes=0;const chunks=[];const fail=()=>reject(unavailable());
  p.on('error',fail);p.stdin.on('error',()=>{if(!expired)fail();});p.stdout.on('error',fail);
  p.stdout.on('data',b=>{bytes+=b.length;if(bytes>65536){p.kill();fail();}else chunks.push(b);});
  p.on('close',code=>{
   clearTimeout(timer);
   if(expired&&!signal?.aborted)return reject(Object.assign(new Error('OCR_TIMEOUT'),{code:'OCR_TIMEOUT'}));
   if(code!==0||signal?.aborted)return fail();
   try{resolve(formatPoster(JSON.parse(Buffer.concat(chunks).toString())));}catch{fail();}
  });
  p.stdin.end(raster);
 });
}
module.exports={readPoster,formatPoster,retryLocal};
