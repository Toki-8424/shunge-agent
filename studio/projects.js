'use strict';
const {randomUUID}=require('node:crypto');
const design=require('./design');
const {raster}=require('./design/render');
const {ensure,hash}=require('./config');
const {digest}=require('./ledger');
const {createMemory}=require('./memory');
const sharp=require('sharp');
const id=prefix=>prefix+randomUUID().replaceAll('-','').slice(0,18);
const scope=c=>c.privateChat?'private':'space';
const localScope=c=>c.privateChat?'private':'project';
const defaultRights={store:true,view:true,edit:true,commercial:false,publish:false,sourceExport:false,model:false};
const visibleQr=doc=>doc.layers.filter(l=>l.type==='qr'&&!l.hidden);
function can(c,...roles){return roles.some(r=>c.roles.includes(r));}
async function thumb(buffer,width=384){return sharp(buffer,{limitInputPixels:40000000}).rotate().resize(width,width,{fit:'inside',withoutEnlargement:true}).flatten({background:'white'}).jpeg({quality:82}).toBuffer();}
// Re-render from layer geometry. Never sample, blur or resize a restricted photo for the model.
async function layoutProof(doc){
 const layers=doc.layers.map(l=>{
  if(l.type!=='image')return l;
  const {assetRef,crop,...box}=l;
  return {...box,type:'rect',style:{fill:'#B9BEC6'}};
 });
 return thumb(await design.render({...doc,assets:{},layers},{draft:true}),1280);
}
function projects({db,may,check}){
 async function project(c){const p=(await db.get(c,'project',c.project))?.value;ensure(p,'PROJECT');return p;}
 async function start(c,title){
  ensure(can(c,'owner','editor'));ensure(typeof title==='string'&&title.trim(),'TITLE');const key=id('p');const ctx={...c,project:key};await check(ctx);
  await db.put(c,'project',key,{id:key,title:title.slice(0,120),lead:c.actor,head:'',createdAt:Date.now()},{scope:scope(c),ifRev:0});return ctx;
 }
 async function load(c,v){const row=await db.get(c,'version',v);ensure(row?.value.project===c.project,'VERSION');return row.value;}
 async function permitted(c,key,purpose='view'){
  const item=await db.get(c,'asset',key),row=item?.value;
  ensure(row?.rights?.view===true&&Object.hasOwn(row.rights,purpose)&&row.rights[purpose]===true&&(!row.expires||row.expires>Date.now())&&(!row.minor||row.rights.minors===true));
  ensure(!row.project||row.project===c.project);
  ensure(await may(c,purpose==='view'?'preview':purpose,{asset:row}));
  return item;
 }
 async function asset(c,key,purpose='view'){
  const {value:row}=await permitted(c,key,purpose);
  const seen=new Set([key]),queue=[...(row.dependencies||[])];
  for(const dep of queue){
   if(seen.has(dep))continue;seen.add(dep);ensure(seen.size<=256,'DEPTH');
   const item=await permitted(c,dep,'view');queue.push(...(item.value.dependencies||[]));
  }
  const buffer=await db.readBlob(c,row.blobId);ensure(buffer,'MISSING_ASSET');return buffer;
 }
 function opts(c,extra={}){return {asset:key=>asset(c,key,'edit'),rights:async key=>{await permitted(c,key,'commercial');await permitted(c,key,'sourceExport');return true;},...extra};}
 async function storeAsset(tx,c,buffer,title,version,{mime='image/png',source='顺哥原创草稿',rights=defaultRights,zone='project',index=true,minor=false,expires,upload=false,dependencies=[]}={}){
  const projectBound=zone==='project';if(c.privateChat)zone='private';
  ensure(['private','project','space'].includes(zone)&&(!projectBound||c.project));
  ensure(rights.store===true&&rights.view===true&&(!minor||rights.minors===true));
  ensure(expires==null||Number.isSafeInteger(expires)&&expires>Date.now(),'EXPIRED');
  const blobId=await tx.blob(c,buffer,mime,{scope:zone});
  const rec={id:blobId,blobId,title,source,rights,version:version||'',mime,minor,scope:zone,project:projectBound?c.project:'',actor:c.actor,upload,dependencies,...(expires?{expires}:{})};
  await tx.put(c,'asset',blobId,rec,{scope:zone,ifRev:0});
  if(index)await createMemory({db:tx}).index(c,{...rec,buffer});return blobId;
 }
 async function cache(c,buffer,title,version,options={}){
  await check(c);ensure(await may(c,'save',{asset:{...options,rights:options.rights||defaultRights}}));
  return db.transaction(c,tx=>storeAsset(tx,c,buffer,title,version,options));
 }
 async function grant(c,key,{commercial,sourceExport,evidence,expires}={}){
  await check(c);ensure(can(c,'owner')&&typeof evidence==='string'&&evidence.trim()&&evidence.length<=1024);
  ensure(typeof commercial==='boolean'&&typeof sourceExport==='boolean'&&(!sourceExport||commercial));
  ensure(expires==null||Number.isSafeInteger(expires)&&expires>Date.now(),'EXPIRED');
  return db.transaction(c,async tx=>{
   const item=await tx.get(c,'asset',key),r=item?.value;
   ensure(r?.upload===true&&r.actor===c.actor&&r.project===c.project&&!r.minor&&!r.version);
   const value={...r,rights:{...r.rights,commercial,sourceExport},evidence,grantedBy:c.actor,grantedAt:Date.now(),...(expires?{expires}:{})};
   await tx.put(c,'asset',key,value,{scope:r.scope,ifRev:item.rev});
   await tx.put(c,'asset-license',id('license'),{key,rev:item.rev+1,commercial,sourceExport,evidence,actor:c.actor,at:value.grantedAt,expires:value.expires||0},{scope:r.scope,ifRev:0});
   return value.rights;
  });
 }
  async function prepare(c,{doc,spec,baseVersion='',ops=[],comments=[],reason='新稿',requestId,restore,referenceIds=[]},trial=false){
  ensure(c.project&&can(c,'owner','editor'),'DENIED');await check(c);
  ensure(Array.isArray(ops)&&Array.isArray(comments)&&comments.length<=50&&Array.isArray(referenceIds)&&referenceIds.length<=64&&referenceIds.every(k=>typeof k==='string'&&k.length<=256),'INVALID');
  ensure(typeof reason==='string'&&reason.length<=2048&&(!requestId||typeof requestId==='string'&&requestId.length<=256),'INVALID');
  ensure([doc,spec,ops.length,restore].filter(Boolean).length<=1,'AMBIGUOUS');
  if(spec)doc=design.create(spec);
  const key=hash(c.project,c.actor,requestId||id('request')),fingerprint=digest({doc:doc||null,baseVersion,ops,comments,reason,restore:restore||'',referenceIds});
  const replay=row=>{ensure(row.value.fingerprint===fingerprint,'STALE');return row.value.result;};
  const existing=await db.get(c,'revision-request',key);if(existing)return replay(existing);
  const p=await project(c);const parents=new Set();let base;
  if(baseVersion){base=await load(c,baseVersion);parents.add(baseVersion);}
  if(base&&doc)for(const l of base.doc.layers.filter(l=>l.lock))ensure(doc.layers.some(x=>x.id===l.id&&digest(x)===digest(l)),'LOCKED');
  for(const co of comments){
   ensure(base&&co.version===baseVersion,'STALE');const b=co.rect;
   ensure(typeof co.text==='string'&&co.text.trim()&&co.text.length<=1000&&(!co.layer||base.doc.layers.some(l=>l.id===co.layer)),'COMMENT');
   ensure(b&&[b.x,b.y,b.w,b.h].every(Number.isFinite)&&b.x>=0&&b.y>=0&&b.w>0&&b.h>0&&b.x+b.w<=1.000001&&b.y+b.h<=1.000001,'COMMENT');
  }
  if(restore){const original=await load(c,restore);doc=original.doc;parents.add(restore);referenceIds=original.referenceIds||[];}
  if(ops.length){
    ensure(base&&ops.length<=512,'BASE');const versions=Object.create(null);
   for(const op of ops)if(op.op==='copy'){versions[op.version]=(await load(c,op.version)).doc;parents.add(op.version);}
   doc=design.patch(base.doc,ops,{versions});
   referenceIds=[...new Set([...(base.referenceIds||[]),...referenceIds])];
   if(ops.every(o=>o.op==='replaceText')){const result=await design.diff(base.doc,doc,opts(c,{layers:[...new Set(ops.map(o=>o.layer))]}));ensure(result.pass,'DRIFT');}
  }
  ensure(doc||base&&comments.length,'NO_CHANGE');
  const v=doc?id('v'):baseVersion;
  let image,dependencies,rights,renderInfo;
  if(doc){design.validate(doc);dependencies=Object.keys(doc.assets);rights={...defaultRights,model:!dependencies.length};
   ensure(await may(c,'save',{asset:{rights}}));
   const {png,metrics}=await raster(doc,opts(c,{draft:true}));
   ensure(!metrics.layers.some(l=>l.overflow||l.clipped),'OVERFLOW');
   image=png;renderInfo={renderer:metrics.renderer,fonts:metrics.fonts,digest:digest(png)};}
   async function commit(){
   await check(c);
   if(trial)ensure(await may(c,'save',{asset:{rights}}));
   const zone=localScope(c);
   const result=await db.transaction(c,async tx=>{
   const retry=await tx.get(c,'revision-request',key);if(retry)return replay(retry);
   const current=await tx.get(c,'project',c.project);ensure(current,'PROJECT');
    const conflict=current.value.head!==baseVersion;
    if(trial)ensure(!conflict,'STALE');
   if(doc){
    for(const dep of dependencies){
     const source=(await tx.get(c,'asset',dep))?.value;
     ensure(source?.rights.view===true&&source.rights.edit===true&&(!source.expires||source.expires>Date.now())&&(!source.minor||source.rights.minors===true));
    }
    const previewId=await storeAsset(tx,c,image,doc.layers.find(l=>l.id==='title')?.text?.trim()||p.title,v,{rights,dependencies});
    const record={id:v,project:c.project,parents:[...parents],author:c.actor,createdAt:Date.now(),doc,reason,ops,previewId,referenceIds,renderInfo};
    await tx.put(c,'version',v,record,{scope:zone,ifRev:0});
    await createMemory({db:tx}).decide(c,{version:v,action:'revise',reason,parents:[...parents],assetId:previewId,scope:zone,eventId:key});
    if(!conflict)await tx.put(c,'project',c.project,{...current.value,head:v},{ifRev:current.rev,scope:scope(c)});
   }
   for(const co of comments)await tx.put(c,'comment',id('mark'),{version:baseVersion,project:c.project,layer:co.layer||null,rect:co.rect,text:co.text,actor:c.actor,createdAt:Date.now()},{scope:zone,ifRev:0});
   const saved={version:v,conflict};await tx.put(c,'revision-request',key,{fingerprint,result:saved},{scope:zone,ifRev:0});return saved;
  });
   return result;
   }
   // Keep the exact reviewed pixels outside the version graph and search index until approved.
   return trial?{image,doc,rights,commit}:commit();
  }
  const save=(c,args)=>prepare(c,args);
  const trial=(c,args)=>prepare(c,args,true);
 async function proof(tx,c,v,doc){
  const refs=[];
  for(const key of Object.keys(doc.assets)){
   const row=await tx.get(c,'asset',key),r=row?.value;
   ensure(r?.rights?.view&&(!r.project||r.project===c.project)&&(!r.expires||r.expires>Date.now()));
   refs.push([key,row.rev]);
  }
  const record=await tx.get(c,'signoff',v),fingerprint=digest({doc,refs,aclRev:c.aclRev});
  const flags=record?.value.fingerprint===fingerprint?record.value:{};
  return {flags,fingerprint,rev:record?.rev||0};
 }
 async function approvals(c,v){const {doc}=await load(c,v);return db.transaction(c,async tx=>(await proof(tx,c,v,doc)).flags);}
 async function sign(c,v,kind,{expectedQr}={}){
  await check(c);ensure(can(c,'owner','reviewer')&&['approvedFacts','approvedRights','approvedVisual'].includes(kind));
  const {doc}=await load(c,v),qr=visibleQr(doc);
  if(kind==='approvedFacts')ensure(qr.length<=1&&(!qr.length||expectedQr===qr[0].text),'QR_TARGET');
  if(kind==='approvedRights')for(const key of Object.keys(doc.assets))await opts(c).rights(key);
  return db.transaction(c,async tx=>{
   ensure((await tx.get(c,'project',c.project))?.value.head===v,'STALE');
   const {flags,fingerprint,rev}=await proof(tx,c,v,doc);
   if(kind==='approvedRights')for(const key of Object.keys(doc.assets)){
    const rights=(await tx.get(c,'asset',key)).value.rights;ensure(rights.commercial===true&&rights.sourceExport===true);
   }
   const value={...flags,fingerprint,digest:digest(doc),aclRev:c.aclRev,[kind]:true,[kind+'By']:c.actor,[kind+'At']:Date.now()};
   if(kind==='approvedFacts'&&qr.length)value.approvedQr=expectedQr;
   await tx.put(c,'signoff',v,value,{ifRev:rev,scope:localScope(c)});
  });
 }
 async function review(c,v,print){const {doc}=await load(c,v);const flags=await approvals(c,v);
   return design.review(doc,opts(c,{...flags,print,expectedQr:flags.approvedQr}));}
 async function deliver(c,v){
  await check(c);ensure((await project(c)).head===v&&can(c,'owner','reviewer'),'DENIED');const {doc}=await load(c,v);const qa=await review(c,v);ensure(qa.pass,'BLOCKED');
  ensure(await may(c,'sourceExport',{asset:{rights:{sourceExport:true}}}));
  const flags=await approvals(c,v);
  const report={version:v,digest:digest(doc),...qa,approvedFactsAt:flags.approvedFactsAt,approvedRightsAt:flags.approvedRightsAt,approvedVisualAt:flags.approvedVisualAt,scope:'sRGB 数字稿，未作印刷打样。字体许可及实际字形需在目标设备复核。'};
  const options=opts(c);const image=await design.render(doc,options);const zip=await design.bundle(doc,{...options,report});const unpacked=await design.reopen(zip);
  ensure(digest(doc)===digest(unpacked.doc),'REOPEN');const again=await design.render(unpacked.doc,{asset:unpacked.asset});ensure(again.equals(image),'REOPEN');
  const unlocked=unpacked.doc.layers.find(l=>l.type==='text'&&!l.hidden&&!l.lock&&!l.parent&&l.text.trim());
  if(unlocked){
   const edited=design.patch(unpacked.doc,[{op:'replaceText',layer:unlocked.id,value:unlocked.text==='验'?'样':'验'}]);
   const trial=await design.render(edited,{asset:unpacked.asset});ensure(!trial.equals(again),'REOPEN');
  }
  await check(c);for(const key of Object.keys(doc.assets))await options.rights(key);
  await db.transaction(c,async tx=>{
   ensure((await tx.get(c,'project',c.project))?.value.head===v,'STALE');
   const {flags}=await proof(tx,c,v,doc);ensure(flags.approvedFacts&&flags.approvedRights&&flags.approvedVisual,'BLOCKED');
  });
  return [{kind:'image',buffer:image,version:v},{kind:'file',name:'高清海报.png',buffer:image,version:v},{kind:'file',name:'顺哥可编辑设计.zip',buffer:zip,version:v}];
 }
 function editorCallbacks(){return {
  authorize:async(c,{version,action})=>{await check(c);await load(c,version);return await may(c,'editor')&&(action==='view'||can(c,'owner','editor'));},
  load:async(c,v)=>({doc:(await load(c,v)).doc,comments:(await db.list(c,'comment')).map(x=>x.value).filter(x=>x.version===v)}),
  save:(c,input)=>save(c,{...input,reason:'画布编辑'}),render:(c,doc)=>design.render(doc,opts(c,{draft:true})),
   upload:async(c,{buffer,mime})=>({id:await cache(c,buffer,'画布上传素材','',{mime,source:'用户本次授权上传',index:false,upload:true})})
 };}
  return {project,start,load,asset,opts,cache,save,trial,sign,review,deliver,editorCallbacks,approvals,grant};
}
module.exports={projects,id,can,scope,thumb,layoutProof};
