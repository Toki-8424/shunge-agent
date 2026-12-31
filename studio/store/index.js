'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { AsyncLocalStorage } = require('node:async_hooks');
const { randomBytes, randomUUID, createCipheriv, createDecipheriv, createHash } = require('node:crypto');
const schema = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
const ORG = '@org', MEDIA = '$media', ORG_KIND = 'ledger-org';
function error(code) { throw Object.assign(new Error('store: ' + code), {code}); }
function valid(v) { return typeof v === 'string' && v.length > 0 && v.length <= 256 && !/[\x00-\x1f\x7f]/.test(v); }
function check(...fields) { if (!fields.every(valid)) error('INVALID'); }
function same(a,b) { return Array.isArray(a) && Array.isArray(b) && new Set(a).size===a.length && a.length===b.length && a.every(x=>b.includes(x)); }
function encode(value) {
  if (value === undefined) error('INVALID');
  const body=JSON.stringify(value, function(k,v){
    if (Buffer.isBuffer(this[k]) || typeof v==='function' || typeof v==='bigint' || (typeof v==='number' && !Number.isFinite(v))) error('INVALID');
    return v;
  });
  if(typeof body!=='string')error('INVALID');
  return Buffer.from(body);
}
function address(row) { return [row.tenant,row.space,row.kind,row.id]; }
function signature(row) {return [...address(row),row.scope,row.actor,row.chat,row.project,row.rev];}
function stamp(ctx) {
  check(ctx?.tenant,ctx?.space,ctx?.actor,ctx?.chat);
  if(ctx.space===ORG)error('DENIED');
  const {tenant,space,actor,chat,project='',roles=[],audience=[actor],aclRev=1,chatType=''}=ctx;
  if(project!=='')check(project);
  if(!Array.isArray(roles)||!Array.isArray(audience)||!audience.includes(actor)||!same(audience,audience)||!Number.isSafeInteger(aclRev)||aclRev<1)error('DENIED');
  check(...roles,...audience);
  return {tenant,space,actor,chat,project,roles:[...roles],audience:[...audience],aclRev,chatType,team:ctx.team===true};
}
function validateDirectory(d) {
  check(d?.tenant,d?.space);
  if(d.space===ORG || !Number.isSafeInteger(d.aclRev) || d.aclRev<1 || d.aclRev>2147483647)error('INVALID');
  for(const map of [d.members,d.chats,d.projects??{}]) {
    if(!map||Array.isArray(map)||typeof map!=='object')error('INVALID');
    for(const [k,v] of Object.entries(map)) {
      check(k);if(!same(v,v))error('INVALID');check(...v);
      if(map!==d.members && !v.every(a=>Object.hasOwn(d.members,a)))error('INVALID');
    }
  }
  if(d.privateChats!==undefined && (!Array.isArray(d.privateChats)||!d.privateChats.every(c=>Object.hasOwn(d.chats,c)&&d.chats[c].length===1)))error('INVALID');
}
function verify(ctx,dir,strict) {
  if(ctx.team!==(dir?.team===true)||ctx.team&&ctx.chatType!=='group')error('DENIED');
  if(!dir){if(strict)error('DENIED');return;}
  const {actor,chat,roles,audience,project,aclRev}=ctx;
  if(aclRev!==dir.aclRev || !Object.hasOwn(dir.members,actor) || !roles.every(r=>dir.members[actor].includes(r)) ||
     !Object.hasOwn(dir.chats,chat) || !same(dir.chats[chat],audience))error('DENIED');
  if(project && dir.projects && (!Object.hasOwn(dir.projects,project)||!audience.every(a=>dir.projects[project].includes(a))))error('DENIED');
}
function mayRead(ctx,row,dir,access) {
  if(row.tenant!==ctx.tenant)return false;
  if(row.scope==='tenant')return row.space===ORG && row.kind===ORG_KIND;
  if(row.space!==ctx.space)return false;
  if(dir?.team){
    if(row.chat!==ctx.chat)return false;
    if(row.scope==='space')return row.actor===ctx.actor||access?.shared(row)===true;
    if(row.scope==='project'&&(!access||!access.lead||row.actor!==ctx.actor&&
      !['version','visual','asset',MEDIA,'comment'].includes(row.kind)))return false;
  }
  if(row.scope==='private')return ctx.chatType!=='group' && ctx.audience.length===1 && row.actor===ctx.actor && row.chat===ctx.chat && (!dir?.privateChats || dir.privateChats.includes(ctx.chat));
  if(row.scope==='project')return !!ctx.project && ctx.project===row.project;
  return row.scope==='space';
}
function admin(ctx) {if(!ctx.roles.includes('admin'))error('DENIED');}
function alive(c) {if(c.signal?.aborted)error('ABORTED');}
function anchor(tenant,space){check(tenant,space);if(space===ORG)error('DENIED');return {tenant,space};}
function digest(v) {return createHash('sha256').update(v).digest('hex');}
function keyId(k){if(!Buffer.isBuffer(k)||k.length!==32)error('INVALID_KEY');return digest(k).slice(0,16);}
function keyring(primary,old,env) {
  check(env);const id=keyId(primary),keys=new Map([primary,...old].map(k=>[keyId(k),Buffer.from(k)]));
  return {
    seal(aad,bytes){const iv=randomBytes(12), c=createCipheriv('aes-256-gcm',keys.get(id),iv);
      c.setAAD(encode(['sg-v1',env,...aad]));const ciphertext=Buffer.concat([c.update(bytes),c.final()]);
      return Buffer.concat([Buffer.from(id,'ascii'),iv,c.getAuthTag(),ciphertext]);},
    open(aad,data){const buf=Buffer.from(data),key=keys.get(buf.subarray(0,16).toString('ascii'));if(!key)error('KEY_MISSING');
      try {const c=createDecipheriv('aes-256-gcm',key,buf.subarray(16,28));c.setAAD(encode(['sg-v1',env,...aad]));c.setAuthTag(buf.subarray(28,44));return Buffer.concat([c.update(buf.subarray(44)),c.final()]);}
      catch {error('INTEGRITY');}},
    wipe(){for(const k of keys.values())k.fill(0);}
  };
}
async function engine({dir,connectionString,ssl}) {
  if(!connectionString){
    if(!dir || (dir!=='memory://' && !path.isAbsolute(dir)))error('INVALID_DIR');
    if(dir!=='memory://'){
      fs.mkdirSync(dir,{recursive:true,mode:0o700});
      const stat=fs.lstatSync(dir);
      if(!stat.isDirectory()||stat.uid!==process.getuid()||(stat.mode&0o077))error('UNSAFE_DIR');
    }
    const {PGlite}=require('@electric-sql/pglite');
    const db=await PGlite.create(dir);
    try{
      await db.exec(schema);
      await db.exec(`DO $role$ BEGIN
        IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='sg_runtime') THEN
          CREATE ROLE sg_runtime NOLOGIN NOSUPERUSER NOBYPASSRLS NOINHERIT;
        END IF;
      END $role$;
      GRANT USAGE ON SCHEMA sg_store TO sg_runtime;
      GRANT SELECT,INSERT,UPDATE,DELETE ON sg_store.entries TO sg_runtime;
      GRANT SELECT,INSERT ON sg_store.tombstones TO sg_runtime;
      GRANT SELECT,INSERT,UPDATE ON sg_store.directory TO sg_runtime;`);
    }catch(e){await db.close();throw e;}
    return {run:fn=>db.transaction(async tx=>{await tx.query('SET LOCAL ROLE sg_runtime');return fn(tx);}),close:()=>db.close()};
  }
  const {Pool}=require('pg');const uri=new URL(connectionString);
  if(!['postgres:','postgresql:'].includes(uri.protocol)||!uri.hostname||uri.pathname.length<2||uri.hash||
     (uri.search && uri.search!=='?sslmode=verify-full'))error('INVALID_DSN');
  // pg's DSN parser can replace an explicit SSL object, including the company's custom CA.
  uri.search='';
  const pool=new Pool({connectionString:uri.href,ssl:{rejectUnauthorized:true,...(ssl?.ca?{ca:ssl.ca}:{})},max:8,connectionTimeoutMillis:10000});
  try {
    const r=await pool.query(`SELECT r.rolsuper,r.rolbypassrls, count(*)::int as n,
       bool_and(t.relrowsecurity AND t.relforcerowsecurity AND t.relowner<>r.oid) AS secure
       FROM pg_roles r, pg_class t JOIN pg_namespace s ON t.relnamespace=s.oid
       WHERE r.rolname=current_user AND s.nspname='sg_store' AND t.relname IN ('entries','directory','tombstones')
       GROUP BY r.rolsuper,r.rolbypassrls`);
    const x=r.rows[0]; if(x?.n!==3||x.rolsuper||x.rolbypassrls||!x.secure)error('UNSAFE_DB_ROLE');
  }catch(e){await pool.end();throw e;}
  return {async run(fn){const client=await pool.connect();try{await client.query('BEGIN');const value=await fn(client);await client.query('COMMIT');return value;}
    catch(e){await client.query('ROLLBACK').catch(()=>{});throw e;}finally{client.release();}},close:()=>pool.end()};
}
async function openStore(opts={}) {
  const authorities=opts.ledgerAuthorities??[];
  if(!Array.isArray(authorities))error('INVALID');
  const approved=new Set(authorities.map(a=>{check(a?.tenant,a?.space,a?.actor);return JSON.stringify([a.tenant,a.space,a.actor]);}));
  const custodian=(c,dir)=>!!dir&&c.roles.includes('admin')&&c.roles.includes('budget')&&
    c.audience.length===1&&c.chatType!=='group'&&(!dir.privateChats||dir.privateChats.includes(c.chat))&&
    approved.has(JSON.stringify([c.tenant,c.space,c.actor]));
  const strict=!!(opts.connectionString||opts.strict),environment=opts.environment??(opts.connectionString?'enterprise':'local');
  const keys=keyring(opts.key,opts.oldKeys??[],environment);
  if(opts.guardDir && opts.dir && opts.dir!=='memory://' && (path.resolve(opts.dir)===path.resolve(opts.guardDir)||path.resolve(opts.guardDir).startsWith(path.resolve(opts.dir)+path.sep)))error('UNSAFE_GUARDS');
  const sidecar=require('./guards')({root:opts.guardDir,keys,encode,error,digest});
  const db=await engine(opts),nested=new AsyncLocalStorage();
  let closed=false;
  async function run(ctx,fn,restoring) {
    if(closed)error('CLOSED');if(nested.getStore())error('NESTED_TRANSACTION');
    const {tenant,space}=anchor(ctx.tenant,ctx.space);alive(ctx);
    return nested.run(true,()=>db.run(async client=>{
      let changed=false,ledgerChecked=false,ledgerChanged=false;
      const org={tenant,space:ORG};
      const ledgerStamp=async()=>{
        const rows=(await client.query(select+' AND kind=$3 ORDER BY id',[tenant,ORG,ORG_KIND])).rows;
        return rows.length?digest(encode(rows.map(r=>[signature(r),digest(decrypt(r))]))):null;
      };
      const q=async (sql,args=[])=> {
        if(sidecar&&args[1]===ORG && args[0]===tenant){
          if(!ledgerChecked&&!restoring?.ledger){sidecar.check(org,await ledgerStamp(),[]);ledgerChecked=true;}
          if(sql.startsWith('INSERT INTO sg_store.entries'))ledgerChanged=true;
        }
        if(sql.startsWith('INSERT INTO sg_store.directory')||sql.startsWith('INSERT INTO sg_store.tombstones'))changed=true;
        return (await client.query(sql,args)).rows;
      };
      await q("SELECT set_config('sg.tenant',$1,true),set_config('sg.space',$2,true)",[tenant,space]);
      // A tenant-wide financial ceiling may be touched by any space's transaction.
      await q('SELECT pg_advisory_xact_lock(hashtext($1))',[tenant]);
      const loadDir=async()=>{
        const [directory]=await q('SELECT rev,payload FROM sg_store.directory WHERE tenant=$1 AND space=$2',[tenant,space]);
        return directory?JSON.parse(keys.open(['directory',tenant,space,directory.rev],directory.payload)):null;
      };
      const tombstones=()=>q('SELECT kind,id FROM sg_store.tombstones WHERE tenant=$1 AND space=$2',[tenant,space]);
      const dir=await loadDir();
      if(sidecar){
        if(restoring?.tombstones)sidecar.check(ctx,restoring.dir,restoring.tombstones);
        else sidecar.check(ctx,dir,await tombstones());
      }
      const result=await fn(q,dir);alive(ctx);
      if(sidecar&&(ledgerChanged||restoring?.ledger)){
        const stamp=await ledgerStamp();
        if(restoring?.ledger)sidecar.check(org,stamp,[]);
        if(ledgerChanged)sidecar.write(org,stamp,[]);
      }
      // Flush authority data before commit. A crash in between deliberately blocks ordinary reads.
      if(sidecar&&(changed||restoring?.rotate))sidecar.write(ctx,await loadDir(),await tombstones());
      return result;
    }));
  }
  async function writeDirectory(q,d){
    validateDirectory(d);const {tenant,space,aclRev}=d;
    await q('INSERT INTO sg_store.directory(tenant,space,rev,payload) VALUES($1,$2,$3,$4) ON CONFLICT(tenant,space) DO UPDATE SET rev=EXCLUDED.rev,payload=EXCLUDED.payload',[tenant,space,aclRev,keys.seal(['directory',tenant,space,aclRev],encode(d))]);
  }
  async function configureSpace(input){const d=JSON.parse(encode(input));validateDirectory(d);
    return run(d,async(q,old)=>{if(old && d.aclRev<=old.aclRev)error('STALE');await writeDirectory(q,d);return d.aclRev;});}
  const select='SELECT * FROM sg_store.entries WHERE tenant=$1 AND space=$2';
  const where='tenant=$1 AND space=$2 AND kind=$3 AND id=$4';
  const decrypt=row=>keys.open(signature(row),row.payload);
  const read=row=>({id:row.id,rev:row.rev,value:JSON.parse(decrypt(row))});
  async function save(q,row){
    await q(`INSERT INTO sg_store.entries(tenant,space,kind,id,scope,actor,chat,project,rev,payload)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT(tenant,space,kind,id) DO UPDATE SET
      rev=EXCLUDED.rev,payload=EXCLUDED.payload,modified=now()`,[...signature(row),row.payload]);
  }
  async function tomb(q,args){return (await q(`SELECT 1 FROM sg_store.tombstones WHERE ${where}`,args)).length>0;}
  async function forget(q,args){
    await q('INSERT INTO sg_store.tombstones(tenant,space,kind,id) VALUES($1,$2,$3,$4) ON CONFLICT DO NOTHING',args);
    await q(`DELETE FROM sg_store.entries WHERE ${where}`,args);
  }
  async function cascade(q,tenant,space,id,media){
    const ids=new Set(media?[]:[id]);const rows=await q(select+" AND kind IN ('visual','feedback','decision')",[tenant,space]);
    if(media)for(const row of rows)if(row.kind==='visual'&&read(row).value?.blobId===id){ids.add(row.id);await forget(q,address(row));}
    for(const row of rows)if(row.kind!=='visual'&&ids.has(read(row).value?.assetId))await forget(q,address(row));
  }
  async function transaction(input,fn) {
    const ctx=stamp(input);const initial=JSON.stringify(ctx);
    return run({...ctx,signal:input.signal}, async(q,dir)=>{
      verify(ctx,dir,strict);let open=true;
      // Read the current grant under the same transaction lock as the protected operation.
      const access=ctx.team?{created:new Set(),shared:row=>{
        if(row.kind==='project'){
          const p=read(row).value;
          return p.shared===true||p.editors?.includes(ctx.actor)===true;
        }
        return row.kind==='team-brand'&&read(row).value.confirmed===true;
      }}:null;
      const readable=row=>mayRead(ctx,row,dir,access);
      if(access&&ctx.project){
        const parent=await item([ctx.tenant,ctx.space,'project',ctx.project]);
        if(!parent||!readable(parent))error('DENIED');
        access.lead=parent.actor;
        access.edit=ctx.roles.includes('editor')&&read(parent).value.editors?.includes(ctx.actor)===true;
      }
      function writable(row,value){
        if(!readable(row))return false;
        if(!access||row.scope==='tenant')return true;
        // A collaborator may advance only the head, and only to a version created here.
        if(access.edit&&row.kind==='project'&&row.id===ctx.project&&value){
          return access.created.has(value.head)&&encode({...read(row).value,head:value.head}).equals(encode(value));
        }
        if(row.actor!==ctx.actor)return false;
        if(['version','signoff','comment','decision','feedback','revision-request','asset-license'].includes(row.kind)&&row.scope!=='project')return false;
        if(row.kind==='team-brand')return ctx.roles.includes('owner');
        if(row.scope!=='project'||access.lead===ctx.actor)return true;
        if(!access.edit||value===undefined)return false;
        if(row.kind==='feedback')return value.actor===ctx.actor&&value.project===ctx.project;
        if(row.rev)return false;
        if(row.kind==='decision')return value.action==='revise'&&value.actor===ctx.actor;
        if(row.kind==='version')return value.id===row.id&&value.author===ctx.actor&&value.project===ctx.project;
        return [MEDIA,'asset','visual','comment','revision-request'].includes(row.kind);
      }
      function bind(c,kind,id,opts,internal=false){
        if(!open||JSON.stringify(stamp(c))!==initial)error('DENIED');alive(input);check(kind,id);
        if(!internal && kind===MEDIA)error('DENIED');
        if((opts?.scope==='tenant')!==(kind===ORG_KIND))error('DENIED');
        return [ctx.tenant,kind===ORG_KIND?ORG:ctx.space,kind,id];
      }
      async function item(args){const [row]=await q(`SELECT * FROM sg_store.entries WHERE ${where}`,args);return row;}
      async function put(c,kind,id,value,opts={},media=false){
        const args=bind(c,kind,id,opts,media);const existing=await item(args);
        const row=existing||{tenant:args[0],space:args[1],kind,id,scope:opts.scope??'space',actor:ctx.actor,project:ctx.project,chat:ctx.chat,rev:0};
        if(!writable(row,value)||(opts.scope && row.scope!==opts.scope))error('DENIED');
        if(access&&kind==='project'&&(row.scope!=='space'||value?.lead!==row.actor||value.id!==id||(!existing&&(value.shared||value.editors?.length))))error('DENIED');
        if(opts.ifRev!==undefined&&opts.ifRev!==row.rev)error('STALE');
        if(!existing&&await tomb(q,args))error('DELETED');
        if(kind==='visual' && value?.blobId && await tomb(q,[args[0],args[1],MEDIA,value.blobId]))error('DELETED');
        if(['feedback','decision'].includes(kind)&&value?.assetId&&await tomb(q,[args[0],args[1],'visual',value.assetId]))error('DELETED');
        row.rev++;const raw=media?value:encode(value);
        row.payload=keys.seal(signature(row),raw);await save(q,row);
        if(access&&!existing&&kind==='version')access.created.add(id);
        return media?id:{id,value:JSON.parse(raw),rev:row.rev};
      }
      async function remove(c,kind,id,opts={},media=false){const args=bind(c,kind,id,opts,media);const row=await item(args);
        if(kind===ORG_KIND)error('DENIED');
        if(!row||!writable(row))return false;
        if(opts.ifRev!==undefined&&opts.ifRev!==row.rev)error('STALE');
        await forget(q,args);if(media||kind==='visual')await cascade(q,ctx.tenant,ctx.space,id,media);return true;}
      const tx={
        async get(c,k,id,o){const row=await item(bind(c,k,id,o));return row&&readable(row)?read(row):null;},
        async list(c,k,o){const args=bind(c,k,'-',o);return (await q(select+' AND kind=$3 ORDER BY created,id',args.slice(0,3))).filter(readable).map(read);},
        put:(c,k,id,v,o)=>put(c,k,id,v,o),remove:(c,k,id,o)=>remove(c,k,id,o),
        async blob(c,bytes,mime='application/octet-stream',o={}){check(mime);if(!Buffer.isBuffer(bytes)||!bytes.length||bytes.length>128*1024*1024||mime.length>255)error('INVALID');
          const type=Buffer.from(mime,'utf8');if(type.length>255)error('INVALID');
          return put(c,MEDIA,randomUUID(),Buffer.concat([Buffer.from([type.length]),type,bytes]),{...o,ifRev:0},true);},
        async readBlob(c,id){const row=await item(bind(c,MEDIA,id,{},true));if(!row||!readable(row))return null;
          const raw=decrypt(row);return raw.subarray(raw[0]+1);},
        async blobMeta(c,id){const row=await item(bind(c,MEDIA,id,{},true));if(!row||!readable(row))return null;
          const raw=decrypt(row);return {scope:row.scope,mime:raw.subarray(1,raw[0]+1).toString('utf8'),size:raw.length-raw[0]-1};},
        removeBlob:(c,id)=>remove(c,MEDIA,id,{},true),
      };
      try{return await fn(tx);}finally{open=false;}
    });
  }
  const api={configureSpace,transaction,authorize:ctx=>transaction(ctx,async()=>true),
    async close(){if(closed)return;closed=true;await db.close();keys.wipe();}};
  for(const method of ['get','put','list','remove','blob','readBlob','blobMeta','removeBlob'])api[method]=(c,...args)=>transaction(c,tx=>tx[method](c,...args));
  Object.assign(api,require('./recovery')({custodian,keys,run,strict,writeDirectory,select,save,forget,read,decrypt,transaction,verify,mayRead,stamp,admin,encode,check,error,signature,MEDIA,ORG_KIND,ORG,digest}));
  return api;
}
module.exports={openStore};
