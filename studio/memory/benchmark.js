'use strict';
// Offline evaluator for pre-authorized, labelled corpora. No production indexing or network access.
const {performance}=require('node:perf_hooks');
const sharp=require('sharp');
const {rankComponents,terms,match,analyze}=require('./index');
const {compare,round,error}=require('./vision');
const arms=['text','structure','vector'];
const check=(ok,code='INVALID_BENCHMARK')=>{if(!ok)throw error(code);};
const ratio=(n,d)=>d?round(n/d):null;
function metrics(rows){
  check(Array.isArray(rows)&&rows.length>0);
  let hits=0,returned=0,wrong=0,unauthorized=0,positives=0,abstentions=0,correctAbstentions=0;
  const queries=rows.map(({id,ranked,relevant,allowed,ms})=>{
    const top=[...new Set(ranked)].slice(0,5),good=new Set(relevant),permit=new Set(allowed);
    const first=top.findIndex(x=>good.has(x)&&permit.has(x));
    const violations=top.filter(x=>!permit.has(x)).length;
    unauthorized+=violations;returned+=top.length;
    wrong+=top.filter(x=>!good.has(x)||!permit.has(x)).length;
    if(good.size){positives++;if(first>=0)hits++;}
    if(!top.length){abstentions++;if(!good.size)correctAbstentions++;}
    return {id,firstCorrectAt5:first<0?null:first+1,returned:top.length,unauthorized:violations,ms:round(ms)};
  });
  const times=queries.map(q=>q.ms).sort((a,b)=>a-b);
  const p=x=>times[Math.ceil(times.length*x)-1];
  return {queries,positives,hits,hitRateAt5:ratio(hits,positives),wrong,returned,wrongRateAt5:ratio(wrong,returned),abstentions,correctAbstentions,noAnswerCount:rows.length-positives,refusalRate:ratio(correctAbstentions,rows.length-positives),unauthorized,p50ms:p(.5),p95ms:p(.95)};
}
function similarity(a,b){
  check(a.length===b.length,'VECTOR_MISMATCH');
  let dot=0,aa=0,bb=0;
  for(let i=0;i<a.length;i++){dot+=a[i]*b[i];aa+=a[i]**2;bb+=b[i]**2;}
  check(Number.isFinite(dot)&&Number.isFinite(aa)&&Number.isFinite(bb)&&aa>0&&bb>0,'VECTOR_MISMATCH');
  return Math.max(0,Math.min(1,(1+dot/Math.sqrt(aa)/Math.sqrt(bb))/2));
}
async function benchmark({assets,queries,encoder,split='holdout',now=Date.now()}={}){
  check(['dev','holdout'].includes(split)&&assets?.length&&queries?.length&&encoder?.licensed===true&&encoder.revision&&encoder.source);
  const groups=new Map(),ids=new Set(),index=[];
  let dims;
  function group(key,part){check(!groups.has(key)||groups.get(key)===part,'SPLIT_LEAK');groups.set(key,part);}
  for(const row of [...assets,...queries]){
    check(row.id&&!ids.has(row.id)&&row.project&&row.nearDuplicate&&['dev','holdout'].includes(row.split));ids.add(row.id);
    group('p:'+row.project,row.split);group('n:'+row.nearDuplicate,row.split);
    check(row.encoderRev===encoder.revision&&Array.isArray(row.vector)&&row.vector.length&&row.vector.every(Number.isFinite),'VECTOR_MISMATCH');
    dims??=row.vector.length;check(dims===row.vector.length,'VECTOR_MISMATCH');similarity(row.vector,row.vector);
    check(row.authorizedForEvaluation===true,'DENIED');
    const features=await analyze(row.buffer,{region:row.region});group('h:'+features.hash,row.split);
    if(row.split===split&&assets.includes(row))index.push({...row,features});
  }
  const pool=new Set(index.map(v=>v.id)),subset=queries.filter(q=>q.split===split);
  check(pool.size&&subset.length);
  const results={split,encoder:encoder.revision,source:encoder.source,candidates:index.length,arms:{}};
  for(const arm of arms){
    const rows=[];
    for(const q of subset){
      check(Array.isArray(q.allowed)&&Array.isArray(q.relevant)&&q.allowed.every(id=>pool.has(id))&&q.relevant.every(id=>q.allowed.includes(id)));
      const start=performance.now(),query=terms(q.query),ranked=[];
      const probe=arm==='text'?null:await analyze(q.buffer,{region:q.region});
      for(const a of index){
        if(a.visible!==true||a.rights?.view!==true||a.rights?.[q.purpose||'view']!==true||a.expires!=null&&!(a.expires>now))continue;
        if(q.year&&a.year!==q.year||q.approvedBy&&a.approvedBy!==q.approvedBy||q.business&&a.business!==q.business)continue;
        const words=match(query,a.text),sim=compare(probe,a.features);
        if(!sim&&!words)continue;
        let score=sim?rankComponents({sim,color:sim.color,layout:sim.layout,scenario:words,rating:a.rating}).score:words;
        if(arm==='vector')score=.65*score+.35*similarity(q.vector,a.vector);
        if(score>=(sim ? .35 : .01))ranked.push({id:a.id,score,hash:a.features.hash});
      }
      ranked.sort((a,b)=>b.score-a.score||a.id.localeCompare(b.id));
      const seen=new Set(),top=[];
      for(const a of ranked){if(!seen.has(a.hash)){seen.add(a.hash);top.push(a.id);}if(top.length===5)break;}
      rows.push({id:q.id,ranked:top,relevant:q.relevant,allowed:q.allowed,ms:performance.now()-start});
    }
    results.arms[arm]=metrics(rows);
  }
  return results;
}
async function synthetic(){
  const assets=[],queries=[],encoder={revision:'fixture-grey-16-v1',licensed:true,source:'原创几何图与本地 16×16 灰度像素向量，仅作计算回归'};
  async function image(split,id,i,shift=0){
    const x=12+(i%3)*65+shift,y=12+Math.floor(i/3)*65;
    const dev=split==='dev';
    const buffer=await sharp({create:{width:200,height:200,channels:3,background:dev?'#12578a':'#bfdefa'}}).composite([{input:{create:{width:dev?16:44,height:46,channels:3,background:dev?'#e5faf9':'#163956'}},left:x,top:y}]).png().toBuffer();
    const vector=Array.from(await sharp(buffer).resize(16,16).greyscale().raw().toBuffer());
    return {id,buffer,vector,authorizedForEvaluation:true,encoderRev:encoder.revision,split,project:split+'-campus',nearDuplicate:split+'-'+i};
  }
  for(const split of ['dev','holdout']){
    const prefix=split+'-',allowed=[];
    for(let i=0;i<11;i++){
      const a=await image(split,prefix+i,i%9,split==='dev'?3:0);
      if(i<8)allowed.push(a.id);
      assets.push({...a,text:'蓝色校园开放日',visible:i!==10,approvedBy:i===8?'other':'principal',year:2025,rights:{view:true,edit:i!==9}});
    }
    for(const i of [0,6,7,8]){
      const q=await image(split,prefix+'q'+i,i,split==='dev'?4:1);
      queries.push({...q,query:'蓝色校园开放日',approvedBy:i===8?'absent':'principal',year:2025,purpose:'edit',allowed:i===8?[]:allowed,relevant:i===8?[]:[prefix+i]});
    }
  }
  return {assets,queries,encoder};
}
module.exports={benchmark,synthetic,metrics};
if(require.main===module)synthetic().then(benchmark).then(r=>console.log(JSON.stringify(r,null,2))).catch(e=>{console.error(e.code||'BENCHMARK_FAILED');process.exitCode=1;});
