'use strict';
const {randomBytes,createHash} = require('node:crypto');
const {readFileSync} = require('node:fs');
const path = require('node:path');
const token=()=>randomBytes(32).toString('base64url');
const digest=x=>createHash('sha256').update(x).digest('hex');
const own=(x,k)=>Object.hasOwn(x,k);
const assets={};
for(const [name,type] of [['app.html','text/html'],['app.css','text/css'],['app.js','text/javascript']]) assets[name]={type,body:readFileSync(path.join(__dirname,name))};
class Fault extends Error{constructor(status,code){super(code);this.status=status;}}
function check(ok,status=400,code='INVALID'){if(!ok) throw new Fault(status,code);}
function string(x,n=200){return typeof x==='string' && x.length>0 && x.length<=n && !/[\x00-\x1f]/.test(x);}
function record(o){return o && typeof o==='object' && !Array.isArray(o);}
function cookie(req,key){return req.headers.cookie?.split(';').map(s=>s.trim()).find(s=>s.startsWith(key+'='))?.slice(key.length+1);}
async function readBody(req,mime,max){
  check((req.headers['content-type']||'').split(';')[0]===mime,415,'MIME');
  check(Number(req.headers['content-length']||0)<=max,413,'SIZE');
  const chunks=[];let count=0;
  for await(const chunk of req){count+=chunk.length;check(count<=max,413,'SIZE');chunks.push(chunk);}
  const b=Buffer.concat(chunks);
  if(mime!=='application/json')return b;
  try{const v=JSON.parse(b.toString());if(record(v))return v;}catch{}
  throw new Fault(400,'INVALID');
}
const fields=['id','type','z','box','rotation','style','text','assetRef','crop','lock','hidden','parent'];
function view(doc){return {canvas:{w:doc.canvas.w,h:doc.canvas.h},layers:doc.layers.map(l=>Object.fromEntries(fields.filter(k=>own(l,k)).map(k=>[k,l[k]])))};}
function commentsFor(comments,doc,version){
  check(Array.isArray(comments)&&comments.length<=50);
  return comments.map(c=>{
    check(record(c)&&c.version===version&&record(c.rect)&&typeof c.text==='string'&&c.text.trim().length&&c.text.length<=1000);
    const {x,y,w,h}=c.rect;
    check([x,y,w,h].every(v=>Number.isFinite(v)&&v>=0&&v<=1)&&w>0&&h>0&&x+w<=1.000001&&y+h<=1.000001);
    check(c.layer===null||doc.layers.some(l=>l.id===c.layer));
    return {text:c.text.trim(),layer:c.layer,version,rect:{x,y,w,h}};
  });
}
function safeOps(ops,doc,session){
  check(Array.isArray(ops)&&ops.length<=512);
  const choices={replaceText:['value'],setBox:['box'],setStyle:['style'],replaceImage:['assetRef'],hide:['value'],lock:['value']};
  for(const op of ops){
    check(record(op)&&own(choices,op.op)&&doc.layers.some(l=>l.id===op.layer));
    check(Object.keys(op).every(k=>k==='layer'||k==='op'||choices[op.op].includes(k)));
    if(op.op==='setStyle'){
      check(record(op.style)&&Object.keys(op.style).every(k=>['fill','fontSize','align','weight','gradient','stroke'].includes(k)));
      const old=doc.layers.find(l=>l.id===op.layer).style;
      if(own(op.style,'stroke'))check(old?.stroke&&/^#[0-9a-f]{6}$/i.test(op.style.stroke));
      if(own(op.style,'gradient')){
        const g=op.style.gradient;
        check(old?.gradient&&record(g)&&Array.isArray(g.colors)&&g.colors.length===old.gradient.colors.length&&g.colors.every(v=>/^#[0-9a-f]{6}$/i.test(v)));
        check(JSON.stringify({...g,colors:[]})===JSON.stringify({...old.gradient,colors:[]}));
      }
    }
    if(op.op==='setBox')check(record(op.box)&&Object.keys(op.box).every(k=>['x','y','w','h'].includes(k)));
    if(op.op==='replaceImage')check(session.uploads.has(op.assetRef),403,'DENIED');
    if(op.op==='lock')check(op.value===true,403,'DENIED');
  }
}
function feishuLogin({appId,appSecret,fetchImpl=globalThis.fetch}){
  check(string(appId)&&string(appSecret,1024)&&typeof fetchImpl==='function');
  function loginUrl({state,redirectUri}){
    const target=new URL('https://accounts.feishu.cn/open-apis/authen/v1/authorize');
    target.search=new URLSearchParams({client_id:appId,response_type:'code',redirect_uri:redirectUri,state});
    return target.href;
  }
  async function exchange(_ctx,{code,redirectUri}){
    const signal=AbortSignal.timeout(15000);
    async function api(path,options){
      const res=await fetchImpl('https://open.feishu.cn/open-apis/authen/'+path,{...options,signal,redirect:'error'});
      check(res.ok&&!res.redirected&&res.body,403,'DENIED');
      const chunks=[];let len=0;
      for await(const chunk of res.body){len+=chunk.length;check(len<=65536);chunks.push(chunk);}
      const data=JSON.parse(Buffer.concat(chunks).toString());check(data?.code===0);return data;
    }
    try{
      const token=await api('v2/oauth/token',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({grant_type:'authorization_code',client_id:appId,client_secret:appSecret,code,redirect_uri:redirectUri})});
      check(string(token.access_token,8192));
      const user=await api('v1/user_info',{headers:{Authorization:'Bearer '+token.access_token}});
      check(string(user.data?.tenant_key)&&string(user.data?.open_id));
      return {tenant:user.data.tenant_key,actor:user.data.open_id};
    }catch{throw new Fault(403,'DENIED');}
  }
  return {loginUrl,exchange};
}
function createEditor(opts){
  const {origin,authorize,load,save,render,upload,submitReview,loginUrl,exchange,now=Date.now}=opts;
  const patch=opts.patch||require('../design').patch;
  const base=new URL(origin);
  check(origin===base.origin&&[authorize,load,save,render,patch].every(f=>typeof f==='function'));
  const local=base.protocol==='http:'&&base.hostname==='127.0.0.1';
  check(local || (base.protocol==='https:' && typeof loginUrl==='function' && typeof exchange==='function'));
  const callback=origin+'/editor/callback';
  const tickets=new Map(),sessions=new Map(),pending=new Map();
  const reviews=new Map();
  const stores=[tickets,sessions,pending,reviews];let closed=false;
  const reviewKey=s=>digest(JSON.stringify([s.ctx.tenant,s.ctx.space,s.ctx.project,s.ctx.chat,s.ctx.actor,s.version]));
  const sweep=()=>{for(const map of stores)for(const [id,v] of map)if(v.expires<=now())map.delete(id);};
  const opening=new Set();
  function revoke(ctx){
    const matches=v=>v.ctx.tenant===ctx.tenant&&v.ctx.actor===ctx.actor;
    for(const v of opening)if(matches(v))v.revoked=true;
    for(const map of stores)for(const [id,v] of map)if(matches(v)){v.revoked=true;map.delete(id);}
  }
  function close(){closed=true;for(const map of stores)map.clear();}
  function issue(ctx,version){
    sweep();check(!closed&&ctx?.actor&&ctx.tenant&&ctx.space&&ctx.project&&string(version));
    check(tickets.size<2000,429,'LIMIT');
    const id=token();
    tickets.set(digest(id),{ctx:{...ctx,signal:undefined},version,expires:now()+600000});
    return origin+'/editor/#'+id;
  }
  function active(s){check(!closed&&!s.revoked&&s.expires>now(),403,'DENIED');}
  async function allow(s,action){active(s);check(await authorize(s.ctx,{version:s.version,action})===true,403,'DENIED');active(s);}
  function sessionFor(s,res){
    check(!closed&&sessions.size<1000&&s.expires>now(),403,'EXPIRED');
    const id=token(),secret=token();const route='/editor/w/'+id+'/';
    const resume=token();
    sessions.set(id,{ctx:s.ctx,version:s.version,expires:now()+3600000,hash:digest(secret),uploads:new Set(),cache:new Map(),ticket:s.ticket,resume:digest(resume)});
    const attrs=`; Max-Age=3600; HttpOnly; SameSite=Strict${local?'':'; Secure'}`;
    res.setHeader('Set-Cookie',[`sgdraw=${secret}; Path=${route}${attrs}`,`sgback_${s.ticket.slice(0,24)}=${id}.${resume}; Path=/editor/start${attrs}`]);
    return route;
  }
  async function handler(req,res){
    res.setHeader('Content-Security-Policy',"default-src 'none'; img-src 'self' blob:; connect-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'");
    res.setHeader('Referrer-Policy','no-referrer');res.setHeader('Cache-Control','private, no-store');
    res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('X-Frame-Options','DENY');
    const out=(body,type='application/json',status=200)=>{res.writeHead(status,{'Content-Type':type+(type==='image/png'?'':'; charset=utf-8')});res.end(Buffer.isBuffer(body)?body:JSON.stringify(body));};
    const serve=name=>out(assets[name].body,assets[name].type);
    let openingSession;
    try{
      sweep();check(!closed&&req.headers.host===base.host,403,'ORIGIN');
      const url=new URL(req.url,origin);check(url.origin===origin,403,'ORIGIN');
      const p=url.pathname;
      if(req.method==='GET'){
        if(p==='/editor/'||/^\/editor\/w\/[\w-]{43}\/$/.test(p))return serve('app.html');
        if(p==='/editor/app.js'||p==='/editor/app.css')return serve(p.slice(8));
        check(!local&&p==='/editor/callback',404,'NOT_FOUND');
        const state=url.searchParams.get('state'),code=url.searchParams.get('code');const s=pending.get(state);
        check(s&&s.nonce===digest(cookie(req,'sglogin')||'')&&string(code,4096),403,'DENIED');pending.delete(state);
        opening.add(openingSession=s);
        const user=await exchange(s.ctx,{state,code,redirectUri:callback});
        check(user?.actor===s.ctx.actor && user.tenant===s.ctx.tenant,403,'DENIED');
        await allow(s,'view');res.writeHead(303,{Location:sessionFor(s,res)});return res.end();
      }
      check(req.method==='POST'&&req.headers.origin===origin,403,'ORIGIN');
      if(p==='/editor/start'){
        const {ticket}=await readBody(req,'application/json',1024);check(string(ticket));
        const key=digest(ticket),s=tickets.get(key);
        if(!s){
          const [id,secret]=(cookie(req,'sgback_'+key.slice(0,24))||'').split('.');
          const previous=sessions.get(id);
          check(previous&&previous.ticket===key&&previous.resume===digest(secret||''),401,'EXPIRED');
          await allow(previous,'view');return out({target:'/editor/w/'+id+'/'});
        }
        tickets.delete(key);s.ticket=key;
        opening.add(openingSession=s);await allow(s,'view');
        if(local)return out({target:sessionFor(s,res)});
        const state=token(),nonce=token();check(pending.size<1000,429,'LIMIT');
        const target=new URL(await loginUrl({state,redirectUri:callback}));check(target.protocol==='https:');
        active(s);pending.set(state,{...s,nonce:digest(nonce)});
        res.setHeader('Set-Cookie',`sglogin=${nonce}; HttpOnly; Secure; Path=/editor/callback; SameSite=Lax; Max-Age=600`);
        return out({target:target.href});
      }
      const matched=/^\/editor\/w\/([\w-]{43})\/(load|preview|save|upload|review)$/.exec(p);
      check(matched,404,'NOT_FOUND');const [,sid,action]=matched,s=sessions.get(sid);
      check(s&&s.hash===digest(cookie(req,'sgdraw')||''),401,'EXPIRED');
      await allow(s,'view');
      if(action==='upload'){
        check(upload&&s.uploads.size<25,403,'DENIED');await allow(s,'upload');await allow(s,'edit');
        const mime=req.headers['content-type'];check(['image/png','image/jpeg'].includes(mime),415,'MIME');
        const buffer=await readBody(req,mime,8*1024*1024);
        let safe;try{
          const sharp=require('sharp');const image=sharp(buffer,{limitInputPixels:24000000,failOn:'error'});
          const meta=await image.metadata();check('image/'+meta.format===mime);
          safe=await image.rotate().toBuffer();
        }catch{throw new Fault(415,'MIME');}
        check(safe.length<=8*1024*1024,413,'SIZE');await allow(s,'upload');
        const {id}=await upload(s.ctx,{buffer:safe,mime});check(string(id));s.uploads.add(id);return out({id});
      }
      const input=await readBody(req,'application/json',256*1024);
      const {ops=[],comments=[],baseVersion,requestId}=input;
      if(action==='review'){
        check(typeof submitReview==='function',403,'DENIED');check(baseVersion===s.version&&!s.saved?.conflict,409,'STALE');
        await allow(s,'review');check(baseVersion===s.version&&!s.saving,409,'STALE');
        const key=reviewKey(s);let entry=reviews.get(key);
        if(!entry){
          check(reviews.size<4000,429,'LIMIT');entry={ctx:s.ctx,expires:now()+3600000};reviews.set(key,entry);
          entry.result=Promise.resolve().then(()=>submitReview(s.ctx,baseVersion)).then(r=>{
            check(r?.ok===true,502,'REVIEW_FAILED');entry.ok=true;
          }).catch(()=>{if(reviews.get(key)===entry)reviews.delete(key);throw new Fault(502,'REVIEW_FAILED');});
        }
        await entry.result;active(s);return out({ok:true,version:baseVersion});
      }
      const key=digest(JSON.stringify([baseVersion,ops,comments]));
      if(action==='save'&&s.cache.has(requestId)){
        const old=s.cache.get(requestId);check(old.key===key,409,'STALE');return out(old.result);
      }
      const loaded=s.version;
      active(s);const item=await load(s.ctx,loaded);active(s);check(loaded===s.version,409,'STALE');check(item,404,'NOT_FOUND');const doc=item.doc||item;
      if(action==='load')return out({version:s.version,doc:view(doc),comments:(item.comments||[]).filter(c=>c.version===s.version).map(({text,layer,rect,version})=>({text,layer,rect,version})),canUpload:!!upload,canReview:typeof submitReview==='function',reviewed:reviews.get(reviewKey(s))?.ok===true,saved:!!s.saved,conflict:s.saved?.conflict===true});
      check(baseVersion===s.version,409,'STALE');safeOps(ops,doc,s);
      if(ops.length)await allow(s,'edit');
      let next=doc;
      try{if(ops.length)next=await patch(doc,ops);}catch{throw new Fault(422,'INVALID_LAYOUT');}
      if(action==='preview'){
        check(!(s.rendering>=2),429,'LIMIT');s.rendering=(s.rendering||0)+1;
        try{const png=await render(s.ctx,next);await allow(s,'view');check(loaded===s.version,409,'STALE');return out(png,'image/png');}finally{s.rendering--;}
      }
      check(string(requestId,100)&&/^[\w-]{8,100}$/.test(requestId));
      const fresh=commentsFor(comments,doc,s.version);check(ops.length||fresh.length);
      if(fresh.length)await allow(s,'comment');
      active(s);check(!s.saving&&s.version===baseVersion,409,'STALE');check(s.cache.size<200,429,'LIMIT');s.saving=true;
      try{
        const result=await save(s.ctx,{baseVersion,ops,comments:fresh,requestId});
        check(string(result?.version),409,'STALE');
        const body={version:result.version,conflict:result.conflict===true};s.version=result.version;s.saved=body;
        s.cache.set(requestId,{key,result:body});return out(body);
      }finally{s.saving=false;}
    } catch(err){
      if(!res.headersSent){const expected=err instanceof Fault;out({error:expected?err.message:'FAILED'},'application/json',expected?err.status:500);}
      else res.end();
    }finally{if(openingSession)opening.delete(openingSession);}
  }
  return {handler,issue,revoke,close};
}
module.exports={createEditor,feishuLogin};
