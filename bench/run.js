'use strict';
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {createWorkspace}=require('../trial/design');
const cases=require('./cases.json');
const group=process.argv[2];
if(!/^r[123]$/.test(group)||!cases[group])throw Error('node bench/run.js r1|r2|r3');
const glm=process.argv[3]==='--glm-synthetic';
const network=global.fetch;
const calls=[];
// Disable all reference downloads, even when testing the optional model.
global.fetch=async()=>{throw Error('Offline benchmark')};
async function run(c){
 const base=fs.realpathSync(os.tmpdir()),root=fs.mkdtempSync(path.join(base,'sg-eval-'));
 const actions=[],turns=[];
 const refs={...require('../trial/references')};
 for(const k of ['findReferences','referencePreview','renderReferences']){
  const fn=refs[k]; refs[k]=(...args)=>{actions.push(k);return fn(...args)};
 }
 const app=createWorkspace(root,{refs,synthetic:true,interpret:glm?async input=>{
  const result=await require('../trial/model').interpret(input,{synthetic:true,fetchImpl:network,onUsage:e=>calls.push({...e,case:c.id})});
  if(result)actions.push('model:'+result.intent);
  return result;
 }:undefined});
 let id='00000000';
 try{
  for(const [i,q] of c.turns.entries()){
   const input=q.replaceAll('$ID',id), start=performance.now();
    const n=calls.length;
    const reply=await app.talk(input);
    if(calls.length>n && calls.at(-1).error && !['timeout','invalid_response'].includes(calls.at(-1).error))throw Error(JSON.stringify(calls.at(-1)));
   const ms=Math.round((performance.now()-start)*10)/10;
   id=reply.match(/\b[a-f0-9]{8}\b/i)?.[0]||id;
   const test=s=>new RegExp(s.replaceAll('$ID',id),'is').test(reply);
    const artifacts=fs.readdirSync(root,{withFileTypes:true}).filter(e=>e.isDirectory()).flatMap(e=>fs.readdirSync(path.join(root,e.name))).filter(f=>/^(海报.svg|参考图.html|编辑.html)$/.test(f));
    turns.push({input,reply,ms,actions:actions.splice(0),artifacts,pass:test(c.expect[i])&&!(c.reject[i]&&test(c.reject[i]))});
  }
  return {id:c.id,goal:c.goal,dimension:c.dimension,pass:turns.every(t=>t.pass),turns};
 }finally{
  await app.close();
  if(path.dirname(root)===base&&/^sg-eval-\w{6}$/.test(path.basename(root))&&fs.realpathSync(root)===root)fs.rmSync(root,{recursive:true});
 }
}
(async()=>{
 const results=[];
  for(const c of [...cases.fixed,...cases[group]]){
   results.push(await run(c));
   if(glm)console.error(c.id,calls.length,calls.at(-1)?.status);
  }
 const turns=results.flatMap(x=>x.turns);
  console.log(JSON.stringify({group,offline:!glm,passed:results.filter(x=>x.pass).length,fixed:results.slice(0,20).filter(x=>x.pass).length,total:results.length,turns:turns.length,ms:Math.round(turns.reduce((s,t)=>s+t.ms,0)),modelCalls:calls.length,tokens:calls.every(c=>Number.isInteger(c.usage.total_tokens))?calls.reduce((s,c)=>s+c.usage.total_tokens,0):null,calls,results},null,2));
})();
