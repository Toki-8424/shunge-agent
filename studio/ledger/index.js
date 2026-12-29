'use strict';
const {randomUUID}=require('node:crypto');
const {createGateway,digest,canonical,identifier,amount,fail}=require('./gateway');
const terminal=new Set(['settled','not_charged']);
const counters=['tenant','space','task'];
const add=(a,b)=>{if(!amount(a+b))fail('ACCOUNTING_ERROR');return a+b;};
const id=x=>identifier(x)?x:fail('INVALID');
const projectKey=(ctx,key)=>digest([ctx.tenant,ctx.space,ctx.project||'',key]);
const tokenCounts=usage=>Object.fromEntries(Object.entries(usage||{}).filter(([k,v])=>/^[a-zA-Z][a-zA-Z_0-9]{0,63}$/.test(k)&&amount(v)));
function check(ctx,roles,project=true){
  for(const v of [ctx.tenant,ctx.space,ctx.actor,ctx.task])id(v);
  if(project&&!identifier(ctx.project))fail('PROJECT_REQUIRED');
  if(roles&&!ctx.roles?.some(role=>roles.includes(role)))fail('DENIED');
}
function cleanInputs(inputs,kind){
  if(!inputs||typeof inputs!=='object'||Array.isArray(inputs)||typeof inputs.prompt!=='string'||!inputs.prompt.trim()||inputs.prompt.length>8000)fail('INVALID_INPUT');
  if(Object.keys(inputs).some(k=>!['prompt','negativePrompt','size','referenceIds','imageId','maskId','seed','duration','fps','quality','aspectRatio','format'].includes(k)))fail('INVALID_INPUT');
  if(kind==='edit'&&(!identifier(inputs.imageId)||!identifier(inputs.maskId)))fail('INVALID_INPUT');
  for(const [k,v] of Object.entries(inputs)){
    if(k==='referenceIds') {if(!Array.isArray(v)||v.length>12||!v.every(identifier))fail('INVALID_INPUT');}
    else if(['seed','duration','fps'].includes(k)){if(!amount(v))fail('INVALID_INPUT');}
    else if(typeof v!=='string'||!v.trim()||v.length>8000)fail('INVALID_INPUT');
    if((k.endsWith('Id')||k==='referenceIds')&&[].concat(v).some(x=>!identifier(x)||/[\\/:]/.test(x)))fail('INVALID_INPUT');
  }
  return JSON.parse(canonical(inputs));
}
function createLedger({db,providers={},limits={},current,authorize,now=Date.now,ttlMs=600000,leaseMs=130000}){
  if(!db?.transaction||!amount(ttlMs)||!ttlMs||!amount(leaseMs)||!leaseMs)fail('INVALID');
  const currency=limits.currency??'CNY';
  if(!/^[A-Z]{3}$/.test(currency))fail('INVALID_CURRENCY');
  const ceiling=Object.fromEntries(counters.map(k=>[k,amount(limits[k])?limits[k]:0]));
  const getProvider=name=>{
    const p=Object.hasOwn(providers,id(name))?providers[name]:null;
    if(!p||typeof p.submit!=='function'||!identifier(p.model)||!['image','edit','video'].includes(p.kind)||p.currency!==currency||!amount(p.unitPrice))fail('NO_CAPABILITY');
    return p;
  };
  function match(q){
    const p=getProvider(q.provider);
    if(p.model!==q.model||p.kind!==q.kind||p.unitPrice!==q.unitPrice||q.currency!==p.currency||(p.route||q.provider)!==q.route)fail('QUOTE_CHANGED');
    return p;
  }
  async function permit(ctx,action,value,live=false){
    if(typeof authorize!=='function'||await authorize(ctx,action,structuredClone(value))!==true)fail('DENIED');
    if(live){
      const doc=await current?.(ctx);
      if(!doc||doc.version!==value.version||doc.digest!==value.digest)fail('STALE_PROTOTYPE');
    }
  }
  const transaction=(ctx,fn)=>db.transaction(ctx,fn);
  const get=async(tx,ctx,kind,key)=>{
    const row=await tx.get(ctx,kind,projectKey(ctx,id(key)));
    if(!row ||row.value.project!==ctx.project)fail('NOT_FOUND');
    return row;
  };
  const put=(tx,ctx,kind,key,value,rev=0)=>tx.put(ctx,kind,projectKey(ctx,key),value,{scope:'project',ifRev:rev});
  function validTime(q){if(q.revoked)fail('REVOKED');if(q.expiresAt<=now())fail('EXPIRED');}
  // Keep counters in a single currency per deployment. Tenant records only carry
  // totals and receipt fingerprints, never prompt text, user IDs or media bytes.
  async function account(tx,ctx,{task=ctx.task,reserve=0,charge=0,pending=0,freeze=false,enforce=false}={}){
    const balances={};
    for(const name of counters){
      const key=digest([name,currency,name==='tenant'?'':ctx.space,name==='task'?task:'']);
      const opts={scope:'tenant'};
      const row=await tx.get(ctx,'ledger-org',key,opts);
      const b=row?.value??{reserved:0,spent:0,unknownCount:0,frozen:false};
      if(enforce&&b.frozen)fail('FROZEN');
      b.reserved=add(b.reserved,reserve);b.spent=add(b.spent,charge);b.unknownCount=add(b.unknownCount,pending);
      if(enforce&&add(b.reserved,b.spent)>ceiling[name])fail('BUDGET_EXCEEDED');
      if(freeze||b.spent>ceiling[name])b.frozen=true;
      await tx.put(ctx,'ledger-org',key,b,{...opts,ifRev:row?.rev??0});
      balances[name]=b;
    }
    return balances;
  }
  async function quote(ctx,spec){
    check(ctx,['owner','editor','reviewer']);
    const p=getProvider(spec.provider);
    if(spec.kind!==p.kind||!amount(spec.quantity)||spec.quantity<1||spec.quantity>100||!identifier(spec.scope)||!/^[0-9a-f]{64}$/.test(spec.digest))fail('INVALID_QUOTE');
    const inputs=cleanInputs(spec.inputs,p.kind), maxAmount=p.unitPrice*spec.quantity;
    if(!amount(maxAmount))fail('INVALID_QUOTE');
    const q={id:randomUUID(),tenant:ctx.tenant,space:ctx.space,project:ctx.project,actor:ctx.actor,task:ctx.task,
      version:id(spec.version),digest:spec.digest,scope:spec.scope,provider:spec.provider,kind:p.kind,route:p.route||spec.provider,
      model:p.model,currency,quantity:spec.quantity,unitPrice:p.unitPrice,maxAmount,inputsHash:digest(inputs),
      createdAt:now(),expiresAt:now()+ttlMs,usedQuantity:0,usedAmount:0};
    await permit(ctx,'quote',{...q,inputs},true);
    await transaction(ctx,tx=>put(tx,ctx,'ledger-quote',q.id,q));
    return q;
  }
  async function decision(ctx,qid,action){
    check(ctx,action==='approve'?['budget']:action==='confirm'?['owner','reviewer']:['owner','budget','reviewer']);
    const first=(await get(db,ctx,'ledger-quote',qid)).value;
    await permit(ctx,action,first,action!=='revoke');
    return transaction(ctx,async tx=>{
      const {value:q,rev}=await get(tx,ctx,'ledger-quote',qid);
      if(action!=='revoke'){match(q);validTime(q);}
      if(action==='approve'&&!q.confirmed)fail('CONFIRM_REQUIRED');
      const key={confirm:'confirmed',approve:'approved',revoke:'revoked'}[action];
      if(!q[key]){
        q[key]={actor:ctx.actor,at:now(),aclRev:ctx.aclRev??null};
        await put(tx,ctx,'ledger-quote',qid,q,rev);
      }
      return q;
    });
  }
  const confirm=(ctx,key)=>decision(ctx,key,'confirm');
  const approve=(ctx,key)=>decision(ctx,key,'approve');
  const revoke=(ctx,key)=>decision(ctx,key,'revoke');
  function ready(q,ctx){
    validTime(q);match(q);
    if(!q.confirmed)fail('CONFIRM_REQUIRED');
    if(q.maxAmount>0&&!q.approved)fail('APPROVAL_REQUIRED');
    for(const d of [q.confirmed,q.approved])if(d&&d.aclRev!==(ctx.aclRev??null))fail('STALE_ACL');
  }
  async function complete(ctx,key,result){
    return transaction(ctx,async tx=>{
      const {value:op,rev}=await get(tx,ctx,'ledger-op',key);
      if(terminal.has(op.state)||op.state==='frozen')return op;
      const {value:q,rev:qrev}=await get(tx,ctx,'ledger-quote',op.quoteId);
      const r=result||{};
      const mismatch=r.state==='mismatch'||(r.model!=null&&r.model!==q.model)||(r.currency!=null&&r.currency!==currency)||(r.operationId!=null&&r.operationId!==op.providerKey)||(r.kind!=null&&r.kind!==q.kind);
      const done=r.state==='settled'&&identifier(r.receipt)&&amount(r.actual);
      const released=!op.wasAccepted&&r.state==='not_charged'&&r.accepted===false&&r.actual===0;
      op.updatedAt=now();
      if(mismatch){
        await account(tx,ctx,{task:op.task,freeze:true});op.state='frozen';op.reason='RECEIPT_MISMATCH';
      }else if(released){
        await account(tx,ctx,{task:op.task,reserve:-op.reserved});
        q.usedQuantity=add(q.usedQuantity,-op.quantity);q.usedAmount=add(q.usedAmount,-op.reserved);
        await put(tx,ctx,'ledger-quote',q.id,q,qrev);
        op.state='not_charged';op.actual=0;op.reserved=0;
      }else if(done){
        const receiptKey=digest(['receipt',op.route,r.receipt]);
        const prior=await tx.get(ctx,'ledger-org',receiptKey,{scope:'tenant'});
        if(prior){
          await account(tx,ctx,{task:op.task,freeze:true});op.state='frozen';op.reason='DUPLICATE_RECEIPT';
        }else{
          await tx.put(ctx,'ledger-org',receiptKey,{op:op.providerKey},{scope:'tenant',ifRev:0});
          const anomaly=r.actual>op.reserved;
          await account(tx,ctx,{task:op.task,reserve:-op.reserved,charge:r.actual,freeze:anomaly});
          op.actual=r.actual;op.delta=r.actual-op.estimated;op.reserved=0;op.receipt=r.receipt;op.usage=tokenCounts(r.usage);
          op.state=anomaly?'frozen':'settled';if(anomaly)op.reason='OVERCHARGE';
          const outputs=Array.isArray(r.outputs)?r.outputs:[];
          const safe=outputs.length===op.quantity&&outputs.every(o=>identifier(o?.id)&&!/[\\/:]/.test(o.id)&&
            (op.kind==='video'?/^video\/(?:mp4|webm)$/:/^image\/(?:png|jpeg|webp)$/).test(o.mime));
          if(!anomaly&&safe)op.outputs=outputs.map(({id,mime})=>({id,mime}));
          else if(!anomaly)op.delivery='MISSING_OR_INVALID_MEDIA';
        }
      }else{
        op.state=r.state==='accepted'?'accepted':'unknown';
        if(op.state==='accepted')op.wasAccepted=true;
        if(identifier(r.receipt))op.providerRef=r.receipt;
      }
      await put(tx,ctx,'ledger-op',key,op,rev);
      return op;
    });
  }
  async function expose(ctx,op){
    const q=(await get(db,ctx,'ledger-quote',op.quoteId)).value;
    await permit(ctx,'read',q);
    const copy=structuredClone(op);
    if(q.revoked||!ctx.roles.some(role=>['owner','editor','reviewer'].includes(role)))delete copy.outputs;
    return copy;
  }
  async function generate(ctx,{quoteId,operationId,inputs,quantity=1}){
    check(ctx,['owner','editor']);id(operationId);id(quoteId);
    if(!amount(quantity)||quantity===0)fail('INVALID_QUANTITY');
    const q0=(await get(db,ctx,'ledger-quote',quoteId)).value;
    const clean=cleanInputs(inputs,q0.kind);
    if(digest(clean)!==q0.inputsHash)fail('INPUT_CHANGED');
    const prior=await db.get(ctx,'ledger-op',projectKey(ctx,operationId));
    const replay=op=>{if(op.quoteId!==quoteId||op.quantity!==quantity)fail('OPERATION_CONFLICT');return op;};
    if(prior)return expose(ctx,replay(prior.value));
    ready(q0,ctx);await permit(ctx,'generate',{...q0,inputs:clean},true);
    const claim=randomUUID();
    const op=await transaction(ctx,async tx=>{
      const existing=await tx.get(ctx,'ledger-op',projectKey(ctx,operationId));
      if(existing)return replay(existing.value);
      const {value:q,rev}=await get(tx,ctx,'ledger-quote',quoteId);
      ready(q,ctx);
      const price=q.unitPrice*quantity;
      if(!amount(price)||quantity>q.quantity-q.usedQuantity||price>q.maxAmount-q.usedAmount)fail('APPROVAL_EXHAUSTED');
      await account(tx,ctx,{task:q.task,reserve:price,enforce:true});
      q.usedAmount+=price;q.usedQuantity+=quantity;
      await put(tx,ctx,'ledger-quote',quoteId,q,rev);
      const rec={operationId,quoteId,claim,providerKey:projectKey(ctx,operationId),task:q.task,project:ctx.project,
        actor:ctx.actor,model:q.model,provider:q.provider,route:q.route,kind:q.kind,version:q.version,digest:q.digest,
        inputsHash:q.inputsHash,scope:q.scope,quantity,currency,state:'reserved',estimated:price,reserved:price,createdAt:now(),updatedAt:now()};
      await put(tx,ctx,'ledger-op',operationId,rec);
      return rec;
    });
    if(op.claim!==claim)return expose(ctx,op);
    let provider;
    try {
      await permit(ctx,'submit',{...q0,inputs:clean},true);
      await transaction(ctx,async tx=>{
        const {value:q}=await get(tx,ctx,'ledger-quote',quoteId);
        const {value:held,rev}=await get(tx,ctx,'ledger-op',operationId);
        if(held.state!=='reserved'||held.claim!==claim)fail('CLAIM_LOST');
        ready(q,ctx);provider=match(q);
        await account(tx,ctx,{task:q.task,enforce:true});
        if(ctx.signal?.aborted)fail('CANCELLED');
        held.state='submitting';held.updatedAt=now();await put(tx,ctx,'ledger-op',operationId,held,rev);
      });
    } catch(e) {
      if(e?.code!=='CLAIM_LOST')await complete({...ctx,signal:undefined},operationId,{state:'not_charged',actual:0,accepted:false});
      throw e;
    }
    const res=await request(provider,'submit',op,clean,ctx.signal);
    // Caller cancellation cannot cancel accounting for a request already sent.
    return expose(ctx,await complete({...ctx,signal:undefined},operationId,res));
  }
  async function request(p,method,op,inputs,signal){
    if(typeof p[method]!=='function')return {state:'unknown'};
    try {
      return await p[method]({operationId:op.providerKey,model:op.model,kind:op.kind,quantity:op.quantity,maxAmount:op.estimated,currency,inputs,signal,receipt:op.providerRef});
    }catch(e){return {state:e?.code==='RECEIPT_MISMATCH'?'mismatch':'unknown'};}
  }
  async function status(ctx,operationId){
    check(ctx,['owner','editor','budget','reviewer','admin']);
    const op=(await get(db,ctx,'ledger-op',id(operationId))).value;
    const q=(await get(db,ctx,'ledger-quote',op.quoteId)).value;
    await permit(ctx,'status',q);
    if(terminal.has(op.state)||op.state==='frozen')return expose(ctx,op);
    if(['reserved','submitting'].includes(op.state)&&now()-op.updatedAt<leaseMs)return expose(ctx,op);
    if(op.state==='reserved'){
      // Only reclaim a reservation never transitioned to submitting.
      const rec=await transaction(ctx,async tx=>{
        const {value:fresh,rev}=await get(tx,ctx,'ledger-op',operationId);
        if(fresh.state!=='reserved')return fresh;
        const {value:quote,rev:qrev}=await get(tx,ctx,'ledger-quote',op.quoteId);
        await account(tx,ctx,{task:op.task,reserve:-fresh.reserved});
        quote.usedQuantity-=fresh.quantity;quote.usedAmount-=fresh.reserved;
        await put(tx,ctx,'ledger-quote',quote.id,quote,qrev);
        fresh.state='not_charged';fresh.actual=0;fresh.reserved=0;fresh.updatedAt=now();
        await put(tx,ctx,'ledger-op',operationId,fresh,rev);return fresh;
      });return expose(ctx,rec);
    }
    const p=getProvider(q.provider);
    if((p.route||q.provider)!==op.route||p.model!==op.model||p.kind!==op.kind)fail('ROUTE_CHANGED');
    return expose(ctx,await complete(ctx,operationId,await request(p,'status',op,undefined,ctx.signal)));
  }
  async function getQuote(ctx,key){
    check(ctx,['owner','editor','reviewer','budget']);
    const q=(await get(db,ctx,'ledger-quote',key)).value;
    await permit(ctx,'read',q);return q;
  }
  async function pending(ctx){
    check(ctx,['owner','editor','reviewer','budget','admin']);
    await permit(ctx,'status',{project:ctx.project});
    return (await db.list(ctx,'ledger-op')).map(x=>x.value)
      .filter(x=>x.project===ctx.project&&!terminal.has(x.state))
      .map(({operationId,state,updatedAt,task,reserved,currency})=>({operationId,state,updatedAt,task,reserved,currency}));
  }
  async function download(ctx,key,index=0){
    check(ctx,['owner','editor','reviewer']);
    const op=await expose(ctx,(await get(db,ctx,'ledger-op',key)).value);
    if(op.state!=='settled'||!amount(index)||!op.outputs?.[index])fail('MEDIA_UNAVAILABLE');
    const p=getProvider(op.provider);
    if((p.route||op.provider)!==op.route||p.model!==op.model||p.kind!==op.kind||typeof p.download!=='function')fail('NO_CAPABILITY');
    const output=op.outputs[index];
    const media=await p.download({...output,signal:ctx.signal});
    if(!Buffer.isBuffer(media?.buffer)||media.buffer.length===0||media.mime!==output.mime)fail('INVALID_MEDIA');
    if(!(await expose(ctx,op)).outputs?.[index])fail('MEDIA_UNAVAILABLE');
    return media;
  }
  const usageScope=ctx=>ctx.project?'project':ctx.chatType!=='group'&&ctx.audience?.length===1?'private':'space';
  async function reserveUsage(ctx,{callId,kind,model='',estimated}){
    check(ctx,null,false);id(callId);id(kind);
    if(!amount(estimated))fail('INVALID_AMOUNT');
    const key=projectKey(ctx,[ctx.task,callId]);
    return transaction(ctx,async tx=>{
      const prior=await tx.get(ctx,'ledger-usage',key);
      if(prior){
        if(prior.value.kind!==kind||prior.value.model!==model||prior.value.estimated!==estimated)fail('OPERATION_CONFLICT');
        return {fresh:false,entry:prior.value};
      }
      await account(tx,ctx,{reserve:estimated,pending:1,enforce:true});
      const v={task:ctx.task,kind,model,callId,usage:{},estimated,actual:null,reserved:estimated,preauthorized:true,currency,at:now()};
      await tx.put(ctx,'ledger-usage',key,v,{scope:usageScope(ctx),ifRev:0});return {fresh:true,entry:v};
    });
  }
  async function recordUsage(ctx,{callId,kind,model='',usage={},actual=null,estimated=null}){
    check(ctx,null,false);id(callId);id(kind);
    if((actual!==null&&!amount(actual))||(estimated!==null&&!amount(estimated)))fail('INVALID_AMOUNT');
    const key=projectKey(ctx,[ctx.task,callId]);
    return transaction(ctx,async tx=>{
      const row=await tx.get(ctx,'ledger-usage',key);
      if(row){
        if(row.value.kind!==kind||row.value.model!==model)fail('OPERATION_CONFLICT');
        if(row.value.actual!==null){
          if(actual!==null&&row.value.actual!==actual)fail('OPERATION_CONFLICT');
          return row.value;
        }
      }
      const held=row?.value.reserved??0;
      const v={task:ctx.task,kind,model,callId,usage:{...row?.value.usage,...tokenCounts(usage)},estimated:row?.value.estimated??estimated,actual,reserved:actual===null?held:0,currency,at:now()};
      v.preauthorized=row?.value.preauthorized===true;
      await account(tx,ctx,{reserve:actual===null?0:-held,charge:actual??0,pending:row?(actual===null?0:-1):actual===null?1:0,freeze:v.preauthorized&&actual!==null&&actual>held});
      await tx.put(ctx,'ledger-usage',key,v,{scope:usageScope(ctx),ifRev:row?.rev??0});return v;
    });
  }
  async function summary(ctx){
    check(ctx,null,false);
    return transaction(ctx,async tx=>{
      const rows=[];
      for(const kind of ['ledger-usage','ledger-op'])for(const {value:v} of await tx.list(ctx,kind)){
        if(v.task!==ctx.task)continue;
        const {callId,operationId,model,kind:category,usage,state,actual,estimated,reserved}=v;
        rows.push({id:callId??operationId,model,kind:category,usage:usage??{},state:state??(actual===null?'unknown':'settled'),actual:actual??null,estimated:estimated??null,reserved:reserved??0});
      }
      const total=k=>rows.reduce((s,x)=>s+(x[k]??0),0);
      return {task:ctx.task,currency,spent:total('actual'),reserved:total('reserved'),estimated:total('estimated'),unknownCount:rows.filter(v=>v.actual===null).length,entries:rows};
    });
  }
  return {quote,getQuote,confirm,approve,revoke,generate,status,pending,download,summary,reserveUsage,recordUsage};
}
module.exports={createLedger,createGateway,digest};
