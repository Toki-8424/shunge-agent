'use strict';
const { createHash,randomUUID }=require('node:crypto');
const {analyze,compare,colorScore,error,round}=require('./vision');
const digest=(...parts)=>createHash('sha256').update(JSON.stringify(parts)).digest('hex');
const text=(value,max=256)=>typeof value==='string'?value.trim().slice(0,max):'';
const list=v=>Array.isArray(v)?[...new Set(v.slice(0,48).map(x=>text(x,100)).filter(Boolean))]:[];
const limitOf=n=>Number.isInteger(n)?Math.min(100,Math.max(1,n)):8;
function need(v,code='INVALID'){if(!v)throw error(code);return v;}
const idOf=v=>need(typeof v==='string'&&v.length<=256&&v.trim()&&!/[\x00-\x1f]/.test(v)&&v,'INVALID_ID');
const role=(ctx,...roles)=>roles.some(r=>ctx.roles?.includes(r));
const privateChat=ctx=>(ctx.privateChat===true||ctx.chatType==='p2p')&&ctx.chatType!=='group'&&ctx.audience?.length===1&&ctx.audience[0]===ctx.actor;
const viewable=(ctx,v)=>v.scope!=='private'||privateChat(ctx);
const okUntil=(v,now)=>!v.expires||v.expires>now;
function timeOf(v){
  if(v==null)return 0;
  const t=typeof v==='string'?Date.parse(v):v;
  return need(Number.isSafeInteger(t)&&t>0&&t,'INVALID_DATE');
}
function scopeOf(ctx,s){
  need(['space','project','private'].includes(s),'INVALID_SCOPE');
  if(s==='private')need(privateChat(ctx),'DENIED');
  if(s==='project')need(ctx.project,'PROJECT_REQUIRED');
  return s;
}
function rightsOf(v){
  need(v?.store===true&&v.view===true,'RIGHTS_REQUIRED');
  return {store:true,view:true,edit:v.edit===true,commercial:v.commercial===true,publish:v.publish===true,export:v.export===true};
}
function terms(s){
  const words=text(s,8192).normalize('NFKC').toLowerCase().match(/[\p{Script=Han}]+|[\p{L}\d]+/gu)||[];
  const out=new Set();
  for(const word of words){
    if(/[\p{Script=Han}]/u.test(word)&&word.length>1){for(let i=1;i<word.length;i++)out.add(word.slice(i-1,i+1));}
    else out.add(word);
  }
  return out;
}
function match(query,target){
  if(!query.size)return null;
  const hay=terms(target);let hits=0;
  for(const token of query)if(hay.has(token)||target.includes(token))hits++;
  return hits/query.size;
}
function compact(v){const {features,owned,actor,revisions,...rest}=v;return {...rest,palette:features.palette,focus:features.focus,width:features.width,height:features.height,limitation:features.limitation};}
const inScopes=(ctx,v)=>viewable(ctx,v)&&(v.scope!=='project'||v.project===ctx.project);
const weightScope={space:3,project:2,private:1};
function rankComponents({sim,words,color,layout,scenario,rating}){
  const components=[[35,sim?.image??words,sim?'画面':'文字'],[20,color,'颜色'],[20,layout,'构图'],[15,scenario,'场景'],[10,rating,'评价']].filter(([,v])=>v!=null);
  const score=components.length?round(components.reduce((s,[w,v])=>s+w*v,0)/components.reduce((s,[w])=>s+w,0)):1;
  return {score,reasons:components.map(([,v,name])=>`${name} ${Math.round(v*100)}%`)};
}
function createMemory({db,now=Date.now,halfLifeDays=120,timezone='Asia/Shanghai'}){
  need(db&&Number.isFinite(halfLifeDays)&&halfLifeDays>0);
  const yearFmt=new Intl.DateTimeFormat('en',{year:'numeric',timeZone:timezone});
  const run=(ctx,fn)=>db.transaction?db.transaction(ctx,fn):fn(db);
  const visible=async(tx,ctx,kind)=>(await tx.list(ctx,kind)).map(r=>r.value).filter(v=>inScopes(ctx,v));
  async function getAsset(tx,ctx,id,purpose='view'){
    const r=await tx.get(ctx,'visual',id);
    if(!r||!inScopes(ctx,r.value)||!okUntil(r.value,now())||!r.value.rights.view||r.value.rights[purpose]!==true)return null;
    try {
      const meta=await tx.blobMeta(ctx,r.value.blobId);
      if(!meta||weightScope[r.value.scope]>weightScope[meta.scope])return null;
    }catch(e){if(['DENIED','DELETED','NOT_FOUND'].includes(e.code))return null;throw e;}
    return r.value;
  }
  async function permitted(tx,ctx,kind){
    const values=await visible(tx,ctx,kind),cache=new Map();
    for(const v of values)if(v.assetId&&!cache.has(v.assetId))cache.set(v.assetId,!!await getAsset(tx,ctx,v.assetId));
    return values.filter(v=>!v.assetId||cache.get(v.assetId));
  }
  async function index(ctx,input={}){
    const id=idOf(input.id),rights=rightsOf(input.rights),scope=scopeOf(ctx,input.scope||(privateChat(ctx)?'private':ctx.project?'project':'space'));
    need(scope==='private'||role(ctx,'owner','editor'),'DENIED');
    const expires=timeOf(input.expires);need(!expires||expires>now(),'EXPIRED');
    const features=await analyze(input.buffer,{region:input.region});
    const mediaType=(await require('sharp')(input.buffer).metadata()).format;
    const entry={id,title:need(text(input.title)),source:need(text(input.source,2048)),version:text(input.version),rights,scope,expires,
      tags:list(input.tags),layout:text(input.layout)||features.layout,description:text(input.description,2048),features,
      project:scope==='project'?ctx.project:'',actor:ctx.actor,approvedBy:role(ctx,'owner')?text(input.approvedBy):'',
      createdAt:now(),owned:!input.blobId,mediaType:'image/'+mediaType,minor:input.minor===true};
    if(input.region){const {x,y,w,h}=input.region;entry.region={x,y,w,h};}
    return run(ctx,async tx=>{
      const previous=await tx.get(ctx,'visual',id);
      if(previous){
        need(inScopes(ctx,previous.value)&&previous.value.actor===ctx.actor&&previous.value.features.hash===features.hash&&previous.value.scope===scope&&previous.value.version===entry.version,'CONFLICT');
        return compact(need(await getAsset(tx,ctx,id),'DENIED'));
      }
      if(input.blobId){
        entry.blobId=idOf(input.blobId);
        const meta=need(await tx.blobMeta(ctx,entry.blobId),'DENIED');
        need(weightScope[scope]<=weightScope[meta.scope],'DENIED');
        const raw=await tx.readBlob(ctx,entry.blobId);need(Buffer.isBuffer(raw)&&raw.equals(input.buffer),'ASSET_MISMATCH');
      }else entry.blobId=await tx.blob(ctx,input.buffer,entry.mediaType,{scope});
      await tx.put(ctx,'visual',id,entry,{scope,ifRev:0});return compact(entry);
    });
  }
  async function setRights(ctx,id,rights,options={}){
    need(role(ctx,'owner'),'DENIED');rights=rightsOf(rights);
    return run(ctx,async tx=>{
      const r=need(await tx.get(ctx,'visual',idOf(id)),'DENIED');
      need(inScopes(ctx,r.value),'DENIED');const v={...r.value,rights,expires:Object.hasOwn(options,'expires')?timeOf(options.expires):r.value.expires,rightsUpdatedAt:now(),rightsActor:ctx.actor};
      await tx.put(ctx,'visual',id,v,{scope:v.scope,ifRev:r.rev});return compact(v);
    });
  }
  async function forget(ctx,id){
    return run(ctx,async tx=>{
      const r=need(await tx.get(ctx,'visual',idOf(id)),'DENIED');
      need(inScopes(ctx,r.value)&&(role(ctx,'owner')||r.value.actor===ctx.actor),'DENIED');
      if(r.value.owned)await tx.removeBlob(ctx,r.value.blobId);
      for(const kind of ['feedback','decision'])for(const row of await tx.list(ctx,kind))if(row.value.assetId===id)await tx.remove(ctx,kind,row.id,{ifRev:row.rev});
      if(await tx.get(ctx,'visual',id))await tx.remove(ctx,'visual',id,{ifRev:r.rev});
      return true;
    });
  }
  async function rate(ctx,input={}){
    const levels=['完全不行','需要调整','可以使用','非常满意'];
    const version=idOf(input.version),value=input.level?levels.indexOf(input.level)+1:input.score??input.value,scope=scopeOf(ctx,input.scope||(privateChat(ctx)?'private':'project'));
    if(ctx.team)need(scope==='project'&&levels.includes(input.level),'DENIED');
    if(scope==='space')need(role(ctx,'owner'),'DENIED');
    const dimension=text(input.dimension,80)||'overall',feature=text(input.feature),direction=input.direction??0;
    need(Number.isInteger(value)&&value>=1&&value<=5&&[-1,0,1].includes(direction));
    const assetId=text(input.assetId),reason=text(input.reason,2048),expires=timeOf(input.expires);
    const confidence=input.confidence??1;need(Number.isFinite(confidence)&&confidence>=0&&confidence<=1);
    const key=digest(ctx.actor,scope,scope==='private'?ctx.chat:'',ctx.project||'',version,dimension,assetId),eventId=idOf(input.eventId||randomUUID());
    return run(ctx,async tx=>{
      if(assetId){const asset=need(await getAsset(tx,ctx,assetId),'DENIED');need(weightScope[scope]<=weightScope[asset.scope],'DENIED');}
      const row=await tx.get(ctx,'feedback',key),prev=row?.value;
      const revisions=prev?[...prev.revisions]:[];
      if(prev){
        if(eventId===prev.eventId||revisions.some(ev=>ev.eventId===eventId))return current(prev);
        need(input.supersedes===prev.eventId,'STALE');
        revisions.push(current(prev));
      } else need(!input.supersedes,'STALE');
      const entry={id:key,actor:ctx.actor,project:ctx.project||'',eventId,assetId,scope,version,value,scale:input.level?4:5,...(input.level?{level:input.level}:{}),reason,feature,direction,dimension,expires,confidence,
        createdAt:now(),supersedes:prev?.eventId||'',revisions,withdrawn:false};
      await tx.put(ctx,'feedback',key,entry,{ifRev:row?.rev||0,scope});return current(entry);
    });
  }
  function current(v){const {revisions,...rest}=v;return rest;}
  async function withdraw(ctx,id){
    return run(ctx,async tx=>{
      const r=need(await tx.get(ctx,'feedback',idOf(id)),'DENIED');
      need(r.value.actor===ctx.actor&&inScopes(ctx,r.value),'DENIED');
      if(r.value.withdrawn)return current(r.value);
      const v={...r.value,withdrawn:true,withdrawnAt:now()};
      await tx.put(ctx,'feedback',id,v,{ifRev:r.rev,scope:v.scope});return current(v);
    });
  }
  async function feedback(ctx,q={}){
    return run(ctx,async tx=>(await permitted(tx,ctx,'feedback')).filter(v=>(!q.assetId||v.assetId===q.assetId)&&(!q.version||v.version===q.version)&&
      (q.history||(!v.withdrawn&&okUntil(v,now())))).map(v=>q.history?v:current(v)).sort((a,b)=>b.createdAt-a.createdAt));
  }
  function decay(v){return (v.confidence??1)*2**(-Math.max(0,now()-v.createdAt)/(halfLifeDays*86400000));}
  async function preferences(ctx){
    if(ctx.team)return (await db.list(ctx,'team-preference')).reverse().map(({value})=>({scope:'personal',feature:value.feature,score:1}));
    const totals=new Map();
    for(const v of await feedback(ctx)){
      if(!v.feature||!v.direction||v.scope==='project')continue;
      const w=decay(v);if(w<.01)continue;
      const key=JSON.stringify([v.scope,v.feature]);
      const p=totals.get(key)||{scope:v.scope,feature:v.feature,weight:0,signed:0,count:0,opposed:0,reasons:[],halfLifeDays};
      p.weight+=w;p.signed+=v.direction*w;p.count++;if(v.direction<0)p.opposed++;
      if(p.reasons.length<4)p.reasons.push({reason:v.reason,version:v.version,direction:v.direction,expires:v.expires,eventId:v.eventId});
      totals.set(key,p);
    }
    return [...totals.values()].map(({weight,signed,...p})=>({...p,score:round(signed/(1+weight))})).sort((a,b)=>Math.abs(b.score)-Math.abs(a.score));
  }
  async function decide(ctx,input={}){
    const version=idOf(input.version),action=input.action,assetId=text(input.assetId);
    const scope=scopeOf(ctx,input.scope||(ctx.project?'project':privateChat(ctx)?'private':'space'));
    need(['accept','reject','revise','adopt','download','publish','result','confirm'].includes(action));
    if(scope!=='private'&&['accept','adopt','confirm','publish'].includes(action))need(role(ctx,'owner'),'DENIED');
    const eventId=idOf(input.eventId||randomUUID()),id=digest(ctx.actor,scope,ctx.project||'',eventId);
    const entry={id,version,scope,eventId,assetId,action,reason:text(input.reason,2048),parents:list(input.parents),evidence:text(input.evidence,1024),project:ctx.project||'',actor:ctx.actor,createdAt:now()};
    need(!entry.parents.includes(version));
    return run(ctx,async tx=>{
      if(assetId){const asset=need(await getAsset(tx,ctx,assetId),'DENIED');need(weightScope[scope]<=weightScope[asset.scope],'DENIED');}
      const old=await tx.get(ctx,'decision',id);if(old)return old.value;
      await tx.put(ctx,'decision',id,entry,{scope,ifRev:0});return entry;
    });
  }
  async function history(ctx,q={}){
    const entries=(await run(ctx,tx=>permitted(tx,ctx,'decision'))).filter(d=>!d.project||d.project===ctx.project);
    const wanted=new Set(q.version?[idOf(q.version)]:[]);
    if(q.version){
      const edges=new Map();for(const d of entries)edges.set(d.version,[...(edges.get(d.version)||[]),...d.parents]);
      for(const id of wanted)for(const parent of edges.get(id)||[])wanted.add(parent);
    }
    return entries.filter(d=>(!q.assetId||q.assetId===d.assetId)&&(!q.version||wanted.has(d.version))).sort((a,b)=>a.createdAt-b.createdAt);
  }
  async function search(ctx,q={}){
    const purpose=q.purpose||'view';need(['view','commercial','edit','publish','export'].includes(purpose));
    const query=terms(q.query),probe=q.buffer?await analyze(q.buffer,{region:q.region}):null;
    const filter=list(q.tags);const threshold=q.threshold??(probe?0.35:0.01);
    need(Number.isFinite(threshold)&&threshold>=0&&threshold<=1);
    return run(ctx,async tx=>{
      const assets=await visible(tx,ctx,'visual'),ranked=[];
      const opinions=(await visible(tx,ctx,'feedback')).filter(v=>!v.withdrawn&&okUntil(v,now()));
      const decisions=(await visible(tx,ctx,'decision')).filter(v=>v.action==='accept'||v.action==='confirm');
      for(const asset of assets){
        if(!okUntil(asset,now())||asset.rights[purpose]!==true||!asset.rights.view)continue;
        if(q.year&&yearFmt.format(asset.createdAt)!==String(q.year))continue;
        if(q.approvedBy&&asset.approvedBy!==q.approvedBy&&!decisions.some(d=>d.assetId===asset.id&&d.actor===q.approvedBy))continue;
        if(!filter.every(tag=>asset.tags.includes(tag)))continue;
        const words=match(query,[asset.title,asset.description,asset.tags.join(' '),asset.layout].join(' '));
        const sim=compare(probe,asset.features),color=q.color?colorScore(asset.features,q.color):sim?.color;
        const layout=q.layout?(asset.layout.includes(q.layout)?1:0):sim?.layout;
        if(q.layout&&!layout)continue;
        if(query.size&&!words&&!probe&&!q.color&&!q.layout)continue;
        const votes=opinions.filter(v=>v.assetId===asset.id);
        const rating=votes.length ? .5+votes.reduce((sum,v)=>sum+(v.value-3)*decay(v),0)/(4*votes.length) : null;
        if(q.color&&color<.12)continue;
        const {score,reasons}=rankComponents({sim,words,color,layout,scenario:query.size?words:filter.length?1:null,rating});
        if(score<threshold)continue;
        if(q.approvedBy)reasons.push('确认人匹配');if(q.year)reasons.push(`${q.year}年`);
        ranked.push({...compact(asset),score,reasons});
      }
      ranked.sort((a,b)=>b.score-a.score||b.createdAt-a.createdAt||a.id.localeCompare(b.id));
      const out=[],seen=new Set();
      for(const item of ranked){
        const rec=await getAsset(tx,ctx,item.id,purpose);if(!rec||seen.has(rec.features.hash))continue;
        seen.add(rec.features.hash);out.push(item);if(out.length>=limitOf(q.limit))break;
      }
      return out;
    });
  }
  async function propose(ctx,input={}){
    need(role(ctx,'owner','editor')&&input.consent===true&&input.redacted===true,'DENIED');
    const type=input.type||'knowledge';need(['knowledge','skill','experience'].includes(type));
    const id=digest(ctx.actor,idOf(input.eventId||randomUUID()));
    const v={id,scope:'space',type,actor:ctx.actor,consent:true,redacted:true,state:'candidate',createdAt:now(),expires:timeOf(input.expires),
      title:need(text(input.title)),body:need(text(input.body,4096)),scenario:need(text(input.scenario)),source:need(text(input.source,1024)),counterexample:need(text(input.counterexample,1024)),replaces:text(input.replaces),audit:[]};
    return run(ctx,async tx=>{
      if(v.replaces)need((await tx.get(ctx,'lesson',v.replaces))?.value.state==='published','STALE');
      const old=await tx.get(ctx,'lesson',id);if(old)return old.value;
      await tx.put(ctx,'lesson',id,v,{scope:'space',ifRev:0});return v;
    });
  }
  const states={validate:['candidate','validated','reviewer'],approve:['validated','approved','owner'],regression:['approved','tested','reviewer'],publish:['tested','published','owner'],rollback:['published','withdrawn','owner']};
  async function review(ctx,id,{action,evidence}={}){
    const proof=need(text(evidence,1024),'NO_EVIDENCE');
    return run(ctx,async tx=>{
      const r=need(await tx.get(ctx,'lesson',idOf(id)),'DENIED'),v=r.value;
      if(action==='reject'){
        need(role(ctx,'owner','reviewer'),'DENIED');need(['candidate','validated','approved','tested'].includes(v.state),'STALE');
        v.state='rejected';
      }else{
        need(Object.hasOwn(states,action));const [before,after,required]=states[action];
        need(role(ctx,required)&&(required!=='reviewer'||ctx.actor!==v.actor),'DENIED');need(v.state===before,'STALE');
        if(action==='publish')need(okUntil(v,now()),'EXPIRED');
        if(v.replaces&&(action==='publish'||action==='rollback')){
          const prior=need(await tx.get(ctx,'lesson',v.replaces),'STALE');
          need(prior.value.state===(action==='publish'?'published':'superseded'),'STALE');
          prior.value.state=action==='publish'?'superseded':'published';
          prior.value.audit.push({actor:ctx.actor,action:'linked_'+action,evidence:proof,at:now(),by:id});
          await tx.put(ctx,'lesson',v.replaces,prior.value,{ifRev:prior.rev,scope:'space'});
        }
        v.state=after;
      }
      v.audit.push({actor:ctx.actor,action,evidence:proof,at:now()});
      await tx.put(ctx,'lesson',id,v,{ifRev:r.rev,scope:'space'});return v;
    });
  }
  async function knowledge(ctx,q={}){
    const query=terms(q.query),entries=await visible(db,ctx,'lesson');
    return entries.filter(v=>v.state==='published'&&okUntil(v,now())).map(v=>({id:v.id,title:v.title,body:v.body,type:v.type,source:v.source,scenario:v.scenario,counterexample:v.counterexample,expires:v.expires,score:match(query,[v.title,v.body,v.scenario].join(' '))??1})).filter(v=>v.score>0).sort((a,b)=>b.score-a.score).slice(0,limitOf(q.limit));
  }
  async function candidates(ctx){need(role(ctx,'owner','reviewer'),'DENIED');return visible(db,ctx,'lesson');}
  async function brand(ctx){
    return ctx.team?(await db.list(ctx,'team-brand')).filter(r=>r.value.confirmed===true).slice(-12).map(r=>r.value.feature):[];
  }
  return {index,setRights,forget,search,rate,withdraw,feedback,preferences,brand,decide,history,propose,review,knowledge,candidates};
}
module.exports={createMemory,analyze,rankComponents,terms,match};
