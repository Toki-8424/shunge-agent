'use strict';
// Provider-owned gateways implement the wire protocol in API.md. No public URL
// or access token from a model, callback or chat is accepted here.
const {createHash}=require('node:crypto');
function fail(code) { throw Object.assign(new Error(code),{code}); }
function amount(n){ return Number.isSafeInteger(n) && n>=0; }
function canonical(value,depth=0){
  if(depth>32)fail('INVALID');
  if(value===null || typeof value==='boolean' || typeof value==='string' || (typeof value==='number'&&Number.isFinite(value)))return JSON.stringify(value);
  if(Array.isArray(value))return '['+Array.from(value,item=>canonical(item,depth+1)).join(',')+']';
  if(value && typeof value==='object' && (Object.getPrototypeOf(value)===Object.prototype||Object.getPrototypeOf(value)===null)){
    return '{'+Object.keys(value).sort().map(k=>JSON.stringify(k)+':'+canonical(value[k],depth+1)).join(',')+'}';
  }
  fail('INVALID');
}
const digest=value=>createHash('sha256').update(Buffer.isBuffer(value)?value:canonical(value)).digest('hex');
const identifier=value=>typeof value==='string' && value.length>0 && value.length<=256 && value.trim()===value && !/[\x00-\x1f\x7f]/.test(value);
function createGateway({baseURL,token,model,kind,unitPrice,currency='CNY',fetchImpl=globalThis.fetch,timeoutMs=45000}){
  let base;
  try {base=new URL(baseURL);} catch {fail('INVALID_PROVIDER');}
  if(base.protocol!=='https:'||base.username||base.password||base.search||base.hash||typeof token!=='string'||!token.trim()||/\s/.test(token)||!identifier(model)||!['image','edit','video'].includes(kind)||!amount(unitPrice)||!/^[A-Z]{3}$/.test(currency)||!Number.isInteger(timeoutMs)||timeoutMs<1||timeoutMs>120000)fail('INVALID_PROVIDER');
  const prefix=base.href.replace(/\/+$/,'')+'/jobs';
  async function call(req,submit){
    const {operationId,quantity,inputs,signal,maxAmount}=req;
    if(!/^[0-9a-f]{64}$/.test(operationId)||req.model!==model||req.kind!==kind)fail('INVALID_REQUEST');
    const target=submit?prefix:prefix+'/'+operationId;
    const signals=[AbortSignal.timeout(timeoutMs)];if(signal)signals.push(signal);
    const opt={method:submit?'POST':'GET',redirect:'error',signal:AbortSignal.any(signals),headers:{Authorization:'Bearer '+token,Accept:'application/json'}};
    if(submit){
      opt.headers['Idempotency-Key']=operationId;
      opt.headers['Content-Type']='application/json';
      opt.body=JSON.stringify({operationId,model,kind,quantity,inputs,maxAmount,currency});
    }
    try {
      const r=await fetchImpl(target,opt);
      if(!r.ok||r.redirected||!r.body||Number(r.headers.get('content-length'))>262144)fail('UNKNOWN');
      const chunks=[];let size=0;
      for await(const c of r.body){if((size+=c.length)>262144)fail('UNKNOWN');chunks.push(c);}
      const data=JSON.parse(Buffer.concat(chunks).toString('utf8'));
      if(data.operationId!==operationId||data.model!==model||data.kind!==kind||data.currency!==currency)fail('RECEIPT_MISMATCH');
      return data;
    } catch(e){if(e?.code==='RECEIPT_MISMATCH')fail('RECEIPT_MISMATCH');fail('UNKNOWN');}
  }
  // Asset IDs are opaque and scoped to this gateway. Never follow a URL supplied
  // by a model or by the provider's JSON response.
  async function download({id,mime,signal}){
    if(!/^[a-zA-Z0-9_-][a-zA-Z0-9._-]{0,199}$/.test(id))fail('INVALID_MEDIA');
    const cap=kind==='video'?64*1024*1024:16*1024*1024;
    const target=base.href.replace(/\/+$/,'')+'/assets/'+id;
    try{
      const timer=AbortSignal.timeout(timeoutMs);
      const r=await fetchImpl(target,{method:'GET',redirect:'error',signal:signal?AbortSignal.any([signal,timer]):timer,
        headers:{Authorization:'Bearer '+token,Accept:mime}});
      if(!r.ok||r.redirected||!r.body||Number(r.headers.get('content-length'))>cap||r.headers.get('content-type')?.split(';')[0]!==mime)fail('INVALID_MEDIA');
      const chunks=[];let size=0;
      for await (const c of r.body){if((size+=c.length)>cap)fail('INVALID_MEDIA');chunks.push(c);}
      const buffer=Buffer.concat(chunks);
      const valid={'image/png':buffer.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex')),
        'image/jpeg':buffer.subarray(0,3).equals(Buffer.from('ffd8ff','hex')),
        'image/webp':buffer.toString('ascii',0,4)==='RIFF'&&buffer.toString('ascii',8,12)==='WEBP',
        'video/mp4':buffer.toString('ascii',4,8)==='ftyp',
        'video/webm':buffer.subarray(0,4).equals(Buffer.from('1a45dfa3','hex'))};
      if(valid[mime]!==true)fail('INVALID_MEDIA');
      return {buffer,mime};
    }catch{fail('INVALID_MEDIA');}
  }
  return Object.freeze({model,kind,unitPrice,currency,route:digest(prefix),submit:req=>call(req,true),status:req=>call(req,false),download});
}
module.exports={createGateway,digest,canonical,fail,amount,identifier};
