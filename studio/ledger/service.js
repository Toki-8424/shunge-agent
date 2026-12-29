'use strict';
const {AsyncLocalStorage}=require('node:async_hooks');
const {createLedger,createGateway,digest}=require('./index');
const {fail,identifier,amount}=require('./gateway');
const types=['image','edit','video'];
const sharp=require('sharp');
const imageOptions={limitInputPixels:16000000,failOn:'warning'};
// The contract applies to normalized, oriented 8-bit sRGB RGBA pixels.
async function decode(b,format){
  try{
    const image=sharp(b,imageOptions);
    const meta=await image.metadata();
    if((meta.pages||1)!==1||!['jpeg','png','webp'].includes(meta.format)||format&&meta.format!==format)fail('INVALID_MEDIA');
    return await image.rotate().toColourspace('srgb').ensureAlpha().raw().toBuffer({resolveWithObject:true});
  }catch{fail('INVALID_MEDIA');}
}
function maskRegion({data,info:{width,height}}){
  let left=width,top=height,right=-1,bottom=-1,count=0;
  for(let p=0;p<data.length;p+=4){
    const red=data[p];
    if((red!==0&&red!==255)||red!==data[p+1]||red!==data[p+2]||data[p+3]!==255)fail('INVALID_MASK');
    if(!red)continue;
    const x=(p/4)%width,y=Math.floor(p/4/width);
    left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);count++;
  }
  if(!count||count===width*height)fail('INVALID_MASK');
  return {width,height,left,top,right,bottom,count};
}
async function composeEdit(original,mask,candidate,mime){
  const base=await decode(original),selection=await decode(mask,'png'),incoming=await decode(candidate,mime.slice(6));
  const {width,height}=base.info;
  for(const image of [selection,incoming])if(image.info.width!==width||image.info.height!==height)fail('EDIT_DIMENSIONS');
  const range=maskRegion(selection);
  let changed=0,restored=0;
  for(let p=0;p<base.data.length;p+=4){
    const a=base.data.readUInt32LE(p),b=incoming.data.readUInt32LE(p);
    if(a===b)continue;
    if(selection.data[p]){base.data.writeUInt32LE(b,p);changed++;}
    else restored++;
  }
  const buffer=await sharp(base.data,{raw:{width,height,channels:4}}).png().toBuffer();
  const reopened=await decode(buffer,'png');
  if(!base.data.equals(reopened.data)||reopened.info.width!==width||reopened.info.height!==height)fail('EDIT_DRIFT');
  return {buffer,mime:'image/png',edit:{range,changed,restored,outsideChanged:0}};
}
function createMedia({db,cfg={},authorize,current,fetchImpl,env=process.env}){
  const config=structuredClone(cfg.media||{});
  const providers=Object.create(null),rights=Object.create(null),pendingInputs=new AsyncLocalStorage();
  for(const kind of types){
    const source=config[kind];
    if(!source||source.enabled===false)continue;
    let endpoint;try{endpoint=new URL(source.baseURL);}catch{fail('INVALID_PROVIDER');}
    if(!Array.isArray(config.origins)||!config.origins.includes(endpoint.origin)||endpoint.protocol!=='https:'||
      !/^[A-Z][A-Z0-9_]+$/.test(source.tokenEnv)||!Object.hasOwn(env,source.tokenEnv))fail('INVALID_PROVIDER');
    const license=source.rights;
    if(!identifier(license?.license)||license.display!==true||license.store!==true)fail('LICENSE_REQUIRED');
    rights[kind]={license:license.license,display:true,store:license.store===true,commercial:license.commercial===true};
    const gateway=createGateway({baseURL:source.baseURL,token:env[source.tokenEnv],model:source.model,kind,
      unitPrice:source.unitPrice,currency:config.limits?.currency,fetchImpl,timeoutMs:source.timeoutMs});
    providers[kind]={...gateway,submit:async request=>{
      const batch=pendingInputs.getStore();
      if(!batch||batch.hash!==digest(request.inputs))return {state:'not_charged',actual:0,accepted:false};
      return gateway.submit({...request,inputs:{...request.inputs,assets:batch.assets}});
    }};
  }
  async function sourcePermission(ctx,spec,inputs,assetId,phase){
    const reason=inputs.maskId===assetId?'mask':inputs.imageId===assetId?'image':'reference';
    if(await authorize?.(ctx,'source',{blobId:assetId,assetId,kind:spec.kind,scope:spec.scope,version:spec.version,reason,phase,provider:spec.kind})!==true)fail('DENIED');
    return reason;
  }
  async function permit(ctx,action,record){
    if(await authorize?.(ctx,action,record)!==true)return false;
    if(action==='submit'){
      const batch=pendingInputs.getStore();
      if(!batch||batch.hash!==record.inputsHash)return false;
      for(const asset of batch.assets)await sourcePermission(ctx,record,record.inputs,asset.id,'submit');
    }
    return true;
  }
  const ledger=createLedger({db,providers,limits:config.limits,current,authorize:permit});
  async function assets(ctx,spec,inputs,expected){
    const ids=[...new Set([inputs.imageId,inputs.maskId,...(inputs.referenceIds||[])].filter(x=>x!=null))];
    if(ids.length>12)fail('INVALID_INPUT');
    const out=[],hashes=[];let total=0,encoded=0,baseSize,range;
    for(const assetId of ids){
      if(!identifier(assetId)||/[\\/:]/.test(assetId))fail('INVALID_INPUT');
      const reason=await sourcePermission(ctx,spec,inputs,assetId,expected?'generate':'quote');
      const b=await db.readBlob(ctx,assetId);
      if(!Buffer.isBuffer(b)||(total+=b.length)>16*1024*1024)fail('INVALID_MEDIA');
      const mime=b.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex'))?'image/png':
        b.subarray(0,3).equals(Buffer.from('ffd8ff','hex'))?'image/jpeg':
        b.toString('ascii',0,4)==='RIFF'&&b.toString('ascii',8,12)==='WEBP'?'image/webp':null;
      if(!mime)fail('INVALID_MEDIA');
      let image;
      try{
        const original=sharp(b,imageOptions);
        const meta=await original.metadata();
        if((meta.pages||1)!==1||meta.format!==mime.slice(6))fail('INVALID_MEDIA');
        image=await original.rotate().png().toBuffer({resolveWithObject:true});
      }
      catch{fail('INVALID_MEDIA');}
      const size=image.info.width+'x'+image.info.height;
      if(reason==='image')baseSize=size;
      if(reason==='mask'){
        if(mime!=='image/png'||size!==baseSize)fail('INVALID_MASK');
        range=maskRegion(await decode(image.data,'png'));
      }
      if((encoded+=image.data.length)>16*1024*1024)fail('INVALID_MEDIA');
      hashes.push([assetId,digest(b)]);
      if(expected)out.push({id:assetId,mime:'image/png',base64:image.data.toString('base64')});
    }
    if(expected&&digest(hashes)!==digest(expected))fail('INPUT_CHANGED');
    return {hashes,assets:out,range};
  }
  async function quote(ctx,spec){
    if(!ctx.project)fail('PROJECT_REQUIRED');
    if(!spec||!Object.hasOwn(providers,spec.kind))fail('NO_CAPABILITY');
    if(!ctx.roles?.some(r=>['owner','reviewer','editor'].includes(r)))fail('DENIED');
    const doc=await current?.(ctx);
    if(!doc||doc.version!==spec.version)fail('STALE_PROTOTYPE');
    const inputs={prompt:spec.prompt};
    if(spec.assetId!=null)inputs.imageId=spec.assetId;
    if(spec.maskId!=null&&(spec.kind!=='edit'||!spec.assetId||spec.assetId===spec.maskId))fail('INVALID_MASK');
    for(const key of ['maskId','referenceIds','size','duration','seed','negativePrompt','fps','quality','aspectRatio','format'])if(spec[key]!=null)inputs[key]=spec[key];
    if(inputs.referenceIds!=null&&(!Array.isArray(inputs.referenceIds)||inputs.referenceIds.length>12))fail('INVALID_INPUT');
    if(inputs.duration!=null&&(!amount(inputs.duration)||inputs.duration<1))fail('INVALID_INPUT');
    const {hashes,range}=await assets(ctx,spec,inputs);
    if(range&&inputs.size&&inputs.size!==`${range.width}x${range.height}`)fail('EDIT_DIMENSIONS');
    const q=await ledger.quote(ctx,{version:spec.version,scope:spec.scope,digest:doc.digest,provider:spec.kind,kind:spec.kind,quantity:1,inputs});
    const rightsAtQuote=rights[spec.kind];
    await db.put(ctx,'ledger-media',q.id,{inputs,hashes,range:range||null,rights: rightsAtQuote},{scope:'project',ifRev:0});
    return {...q,range,rights:{...rightsAtQuote}};
  }
  async function editRange(ctx,key){
    const q=await ledger.getQuote(ctx,key);
    const saved=(await db.get(ctx,'ledger-media',key))?.value;
    if(q.kind!=='edit'||!saved?.range||digest(saved.inputs)!==q.inputsHash)fail('INVALID_MASK');
    return saved.range;
  }
  async function output(ctx,q,op){
    const result={state:op.state,operationId:op.operationId,actual:op.actual??null,currency:op.currency,reason:op.reason||op.delivery};
    if(op.state!=='settled'||!op.outputs?.length)return result;
    const saved=(await db.get(ctx,'ledger-media',q.id))?.value;
    const license=rights[q.kind];
    if(!saved||!license||digest(license)!==digest(saved.rights))return {...result,reason:'RIGHTS_CHANGED'};
    try {
      for(const [assetId] of saved.hashes)await sourcePermission(ctx,op,saved.inputs,assetId,'delivery');
      let media=await ledger.download(ctx,op.operationId);
      if(q.kind==='edit'){
        if(digest(saved.inputs)!==op.inputsHash)fail('INPUT_CHANGED');
        const read=async id=>{
          const data=await db.readBlob(ctx,id);
          if(!Buffer.isBuffer(data)||digest(data)!==saved.hashes.find(pair=>pair[0]===id)?.[1])fail('INPUT_CHANGED');
          return data;
        };
        media=await composeEdit(await read(saved.inputs.imageId),await read(saved.inputs.maskId),media.buffer,media.mime);
        if(digest(media.edit.range)!==digest(saved.range))fail('INVALID_MASK');
        if((await ledger.getQuote(ctx,q.id)).revoked)fail('REVOKED');
      }
      for(const [assetId] of saved.hashes)await sourcePermission(ctx,op,saved.inputs,assetId,'delivery');
      return {...result,...media,rights:{...license}};
    }catch(e){return {...result,reason:['EDIT_DIMENSIONS','INVALID_MASK','EDIT_DRIFT'].includes(e?.code)?e.code:'MEDIA_UNAVAILABLE'};}
  }
  async function generate(ctx,key){
    const q=await ledger.getQuote(ctx,key);
    const item=(await db.get(ctx,'ledger-media',key))?.value;
    if(!item||!rights[q.kind]||digest(item.rights)!==digest(rights[q.kind]))fail('RIGHTS_CHANGED');
    if(digest(item.inputs)!==q.inputsHash)fail('INPUT_CHANGED');
    const batch=await assets(ctx,q,item.inputs,item.hashes);
    const op=await pendingInputs.run({assets:batch.assets,hash:q.inputsHash},()=>ledger.generate(ctx,{operationId:q.id,quoteId:q.id,inputs:item.inputs}));
    return output(ctx,q,op);
  }
  async function status(ctx,key){
    const op=await ledger.status(ctx,key);
    return output(ctx,{id:key,kind:op.kind},op);
  }
  return {ledger,quote,editRange,confirm:ledger.confirm,approve:ledger.approve,revoke:ledger.revoke,generate,status,summary:ledger.summary};
}
module.exports={createMedia};
