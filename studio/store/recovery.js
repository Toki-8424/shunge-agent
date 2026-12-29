'use strict';
// Management plane only. None of these operations belong in a model tool registry.
module.exports=function recovery({custodian,keys,run,strict,writeDirectory,select,save,forget,read,decrypt,transaction,verify,mayRead,stamp,admin,encode,check,error,signature,MEDIA,ORG_KIND,ORG,digest}) {
  const auth=(context,fn,options)=>{const c=stamp(context);admin(c);return run(c,async(q,dir)=>{verify(c,dir,strict);return fn(c,q,dir);},options);};
  const tuple=c=>[c.tenant,c.space];
  const stampNow=async q=>(await q('SELECT (extract(epoch from clock_timestamp()) * 1000000)::bigint::text AS stamp'))[0].stamp;
  const tombs=(q,c)=>q('SELECT kind,id FROM sg_store.tombstones WHERE tenant=$1 AND space=$2 ORDER BY kind,id',tuple(c));
  const revSig=dir=>dir?digest(encode(dir)):'';
  const identity=row=>JSON.stringify([row.kind,row.id]);
  return {
    async directory(ctx){return run(ctx,async(_,dir)=>dir);},
    async exportData(input){const c=stamp(input);return run(c,async(q,dir)=>{
      verify(c,dir,strict);const rows=await q(select+' AND kind<>$3 ORDER BY kind,id',[...tuple(c),MEDIA]);
      return rows.filter(r=>mayRead(c,r,dir)).map(r=>({...read(r),kind:r.kind,scope:r.scope}));
    });},
    async importData(input,records){
      const c=stamp(input);admin(c);if(!Array.isArray(records))error('INVALID');
      const summary={success:0,failed:0,skipped:0,pending:0,total:records.length,issues:[]};
      for(const [index,r] of records.entries()){
        try{
          const state=await transaction(c,async tx=>{
            if(!r||!['private','project','space'].includes(r.scope))return 'pending';
            check(r.kind,r.id);if([MEDIA,ORG_KIND].includes(r.kind))error('DENIED');
            const old=await tx.get(c,r.kind,r.id);
            if(old){if(digest(encode(r.value))===digest(encode(old.value)))return 'skipped';error('STALE');}
            await tx.put(c,r.kind,r.id,r.value,{scope:r.scope,ifRev:0});return 'success';
          });
          summary[state]++;if(state==='pending')summary.issues.push({index,code:'SCOPE_REQUIRED'});
        }catch(e){summary.failed++;summary.issues.push({index,code:['STALE','INVALID','DENIED','DELETED'].includes(e.code)?e.code:'IMPORT_ERROR'});}
      }
      return summary;
    },
    async backup(input){return auth(input,async(c,q,dir)=>{
      const rows=await q(select+' ORDER BY kind,id',tuple(c));
      const data={at:await stampNow(q),aclRev:dir?.aclRev??0,records:rows.map(row=>({meta:signature(row),data:decrypt(row).toString('base64')}))};
      return keys.seal(['backup',...tuple(c)],encode(data));
    });},
    async safeguards(input){return auth(input,async(c,q,dir)=>{
      const body={at:await stampNow(q),dir,tombstones:await tombs(q,c)};
      return keys.seal(['safeguards',...tuple(c)],encode(body));
    });},
    async restore(input,backup,safeguards){
      const c=stamp(input);admin(c);if(!Buffer.isBuffer(backup)||!Buffer.isBuffer(safeguards))error('MISSING_GUARDS');
      const data=JSON.parse(keys.open(['backup',...tuple(c)],backup));
      const guard=JSON.parse(keys.open(['safeguards',...tuple(c)],safeguards));
      if(BigInt(guard.at)<BigInt(data.at) || (guard.dir?.aclRev??0)<data.aclRev)error('STALE_GUARDS');
      return run(c,async(q,current)=>{
        if(current && (current.aclRev>guard.dir?.aclRev||(!guard.dir)))error('STALE_GUARDS');
        if(current && current.aclRev===guard.dir.aclRev && revSig(current)!==revSig(guard.dir))error('DENIED');
        verify(c,guard.dir,strict);
        // An existing application's working set is never overwritten with a historical snapshot.
        if((await q(select+' LIMIT 1',tuple(c))).length)error('NOT_EMPTY');
        if(guard.dir)await writeDirectory(q,guard.dir);
        const removed=new Set((await tombs(q,c)).map(identity));
        for(const item of guard.tombstones){await forget(q,[...tuple(c),item.kind,item.id]);removed.add(identity(item));}
        let restored=0,deleted=0;
        for(const {meta,data:body} of data.records){
          const [tenant,space,kind,id,scope,actor,chat,project,rev]=meta;
          if(tenant!==c.tenant||space!==c.space||kind===ORG_KIND)error('INTEGRITY');
          const row={tenant,space,kind,id,scope,actor,chat,project,rev};
          if(removed.has(identity(row))){deleted++;continue;}
          row.payload=keys.seal(signature(row),Buffer.from(body,'base64'));await save(q,row);restored++;
        }
        return {restored,deleted};
      },guard);
    },
    async backupLedger(input){return auth(input,async(c,q,dir)=>{
      if(!custodian(c,dir))error('DENIED');
      const rows=await q(select+' AND kind=$3 ORDER BY id',[c.tenant,ORG,ORG_KIND]);
      const records=rows.map(r=>({meta:signature(r),data:decrypt(r).toString('base64')}));
      return keys.seal(['tenant-ledger',...tuple(c)],encode({at:await stampNow(q),records}));
    });},
    async restoreLedger(input,backup){
      const c=stamp(input);admin(c);
      return run(c,async(q,dir)=>{
        verify(c,dir,true);if(!custodian(c,dir))error('DENIED');
        if(!Buffer.isBuffer(backup))error('INVALID');
        const {records}=JSON.parse(keys.open(['tenant-ledger',...tuple(c)],backup));
        if((await q(select+' LIMIT 1',[c.tenant,ORG])).length)error('NOT_EMPTY');
        for(const {meta,data} of records){
          const [tenant,space,kind,id,scope,actor,chat,project,rev]=meta;
          if(tenant!==c.tenant||space!==ORG||kind!==ORG_KIND||scope!=='tenant')error('INTEGRITY');
          await save(q,{tenant,space,kind,id,scope,actor,chat,project,rev,payload:keys.seal(meta,Buffer.from(data,'base64'))});
        }
        return {restored:records.length};
      },{ledger:true});
    },
    async rekey(input){return auth(input,async(c,q,dir)=>{
      const rows=await q(select,tuple(c));
      // Only re-encrypt, never export, cross-space accounting rows.
      if(custodian(c,dir))rows.push(...await q(select+' AND kind=$3',[c.tenant,ORG,ORG_KIND]));
      for(const r of rows){r.payload=keys.seal(signature(r),decrypt(r));await save(q,r);}
      if(dir)await writeDirectory(q,dir);return {updated:rows.length};
    },{rotate:true});}
  };
};
