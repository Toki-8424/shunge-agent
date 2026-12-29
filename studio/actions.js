'use strict';
const {randomBytes}=require('node:crypto');
const {digest}=require('./ledger');
const {ensure}=require('./config');
const nonce=()=>randomBytes(24).toString('base64url');
const approvals={approvedFacts:'文案与扫码目标',approvedRights:'素材与肖像授权',approvedVisual:'视觉与版式'};
const roles={confirm:['owner','reviewer'],approve:['budget'],generate:['owner','editor'],status:['owner','editor','reviewer','budget'],deliver:['owner','reviewer'],fix_review:['owner','editor'],open_editor:['owner','editor','reviewer']};
const humanChecks=new Set(['FACTS','RIGHTS','VISUAL','QR_TARGET']);
const suggestions={
  CONTRAST:'字色和底色太接近，拉开明暗会更好读。',OVERLAP:'有内容被挡住了，挪开遮挡的元素再看。',
  OVERFLOW:'有些字没显示全，可以把文字框放宽些。',SMALL_TEXT:'手机上看字太小，建议放大字号。',
  CLIP:'有内容超出画面，需要往里挪。',BLEED:'裁切时可能切到文字或二维码，往里留点空。',
  CLAIM:'文案里可能有录取承诺，请先核实并改写。',PLACEHOLDER:'稿子里还有占位文字，请补上正式内容。',
  TEXT_MISMATCH:'文案和核准的原文有出入，请对照检查。',TEXT_ENCODING:'有些字显示异常，请对照原稿。',
  BAD_QR:'二维码扫不出或去向不符，先检查码图和链接。',MISSING_QR:'缺少核准的二维码，请补上正确的码图。',
  RESOLUTION:'图片放大后会发虚，建议换清晰的原图。',FONT:'缺少中文字体，需要先补齐字体。',
  EMPTY:'画面是空的，请检查内容是否被隐藏。',NO_TEXT:'画面上还没有文案，请补上要传达的信息。',
  PRINT_PROFILE:'请先补齐印刷精度、出血和色彩要求。',PRINT:'印刷参数不符，请和印厂核对。',SIZE:'成品尺寸不符，请先核对印刷尺寸。'
};
function reviewHints(issues){
  const hints=new Set();
  for(const i of issues){
    if(i.severity!=='error'||humanChecks.has(i.code))continue;
    const hint=Object.hasOwn(suggestions,i.code)?suggestions[i.code]:
      /对比不足/.test(i.message)?suggestions.CONTRAST:/覆盖|遮挡/.test(i.message)?suggestions.OVERLAP:'有一处未通过检查，请打开画布核对。';
    hints.add(hint);
  }
  return [...hints];
}
const price=(n,currency)=>currency==='CNY'?`${Math.floor(n/100)}.${String(n%100).padStart(2,'0')} 元`:`${n} ${currency} 最小货币单位`;
const plain=content=>({tag:'plain_text',content});
const say=text=>({kind:'text',text});
const membership=c=>digest([c.tenant,c.space,c.chat,c.privateChat===true,c.aclRev,[...c.audience].sort()]);
function actions({db,media,projects,check,may,memory,now=Date.now}){
  async function verify(c){
    ensure(c.actor&&c.chat&&c.audience.includes(c.actor)&&(!c.privateChat||c.audience.length===1));
    ensure(await check(c)!==false);
  }
  async function snapshot(c,version,allowOld=false){
    const rec=await projects.load(c,version);
    if(!allowOld)ensure((await projects.project(c)).head===version,'STALE');
    return rec;
  }
  async function issue(c,{type,version,quoteId},confirmedKey){
    ensure(c.project&&version&&['review','rate','quote'].includes(type),'INVALID');await verify(c);
    const q=type==='quote'?await media.ledger.getQuote(c,quoteId):null;
    const tracking=q?.usedQuantity>0;
    const rec=await snapshot(c,version,tracking||type==='rate');
    const contentHash=digest(rec.doc);
    if(!tracking)ensure(await may(c,'preview',{version}));
    const ticket=nonce(),choices={},buttons=[],lines=[];
    const add=(key,label,style='default')=>{
      const choice=nonce();choices[choice]=key;
      buttons.push({tag:'button',type:style,text:plain(label),value:{ticket,choice}});
    };
    let title,template='blue',expires=now()+600000;
    if(type==='rate'){
      title='这版合你心意吗？';lines.push('1 分想重做，5 分很满意。');
      for(let score=1;score<=5;score++)add(String(score),score+' 分');
    }else if(type==='review'){
      const flags=await projects.approvals(c,version);
      const qa=await projects.review(c,version);
      const hints=reviewHints(qa.issues);
      const pending=Object.keys(approvals).filter(k=>flags[k]!==true);
      if(hints.length){
        title='这版先改一改';template='orange';
        lines.push(...hints.slice(0,2));
        if(hints.length>2)lines.push(`还有 ${hints.length-2} 类问题，调整后再一起检查。`);
        add('fix_review','帮我调整','primary');add('open_editor','打开画布');
      }else if(pending.length){
        title=flags[confirmedKey]===true?`已确认${approvals[confirmedKey]}`:'定稿前，请你把把关';
        lines.push(pending.length===3?'核对好哪一项，就点哪一项。':`还有 ${pending.length} 项，请核对后确认。`);
        if(pending.includes('approvedFacts'))for(const layer of rec.doc.layers.filter(x=>x.type==='qr'&&!x.hidden)){
          ensure(typeof layer.text==='string'&&layer.text.length<=2048&&!/[\u0000-\u001f\u202a-\u202e\u2066-\u2069]/.test(layer.text),'INVALID_QR');
          lines.push('请核对扫码去向 '+layer.text);
        }
        for(const key of pending)add(key,'确认'+approvals[key]);
      }else if(qa.pass){
        title='三项都确认好了';template='green';lines.push('可以把高清图和可编辑源文件发到这里了。');
        add('deliver','交付本版及源文件','primary');
      }else{
        title='这版还不能交付';lines.push('请打开画布核对后再审。');add('open_editor','打开画布');
      }
    }else{
      ensure(q.version===version&&q.digest===contentHash&&q.project===c.project,'STALE');
      title=tracking?'查询生成进度':!q.confirmed?'生成前，先核对原型':q.maxAmount>0&&!q.approved?'原型已确认，等预算审批':q.maxAmount>0?'费用已批准，可以生成了':'原型已确认，本次免费';
      lines.push(`${q.scope} · ${q.provider} / ${q.model}`,`${q.quantity} × ${price(q.unitPrice,q.currency)}，最多 ${price(q.maxAmount,q.currency)}`);
      if(q.kind==='edit'&&!tracking){
        const m=await media.editRange(c,q.id);
        lines.push(`原图 ${m.width}×${m.height}。仅允许修改黑白蒙版中白色的 ${m.count} 个像素，黑色区域保留原图。`,
          `白区外接框从 (${m.left}, ${m.top}) 到 (${m.right}, ${m.bottom})，左上角为 (0, 0)。请核对原图和蒙版后再确认。`);
      }
      if(tracking){lines.push('查询不会重复生成。');add('status','查询状态');}
      else{
        ensure(!q.revoked,'REVOKED');expires=Math.min(expires,q.expiresAt);
        if(!q.confirmed)add('confirm','确认本版原型和用途');
        else if(q.maxAmount>0&&!q.approved)add('approve','批准上述费用','danger');
        else add('generate','按此报价生成','primary');
      }
    }
    ensure(expires>now(),'EXPIRED');
    const elements=[{tag:'div',text:plain(lines.join('\n'))}];
    if(buttons.length){
      elements.push({tag:'action',actions:buttons});
      if(type==='quote'&&!tracking)elements.push({tag:'note',elements:[plain(`报价有效至 ${new Date(expires).toLocaleTimeString('zh-CN',{hour12:false,timeZone:'Asia/Shanghai'})}（北京时间）`)]});
      await db.put(c,'human-action',ticket,{project:c.project,version,contentHash,quoteId:q?.id||'',type,choices,expires,binding:membership(c),actor:c.privateChat?c.actor:'',used:false},{ifRev:0,scope:c.privateChat?'private':'space'});
    }
    return {config:{wide_screen_mode:true},header:{template,title:plain(title)},elements};
  }
  // Called exclusively by the authenticated Feishu action handler. No tool or
  // message content supplies identity, approval flags, amounts or project IDs.
  async function handle(ctx,value){
    ensure(value&&Object.keys(value).length===2&&[value.ticket,value.choice].every(x=>typeof x==='string'&&/^[\w-]{32}$/.test(x)),'INVALID_ACTION');
    await verify(ctx);
    const row=await db.get(ctx,'human-action',value.ticket),r=row?.value;
    ensure(r&&r.binding===membership(ctx)&&(!r.actor||r.actor===ctx.actor)&&(!ctx.project||ctx.project===r.project));
    ensure(!r.used,'USED');ensure(r.expires>now(),'EXPIRED');
    ensure(Object.hasOwn(r.choices,value.choice));const key=r.choices[value.choice];
    const c={...ctx,project:r.project};await verify(c);
    const allowed=roles[key]||['owner','reviewer',...(r.type==='rate'?['editor']:[])];
    ensure(c.roles.some(x=>allowed.includes(x)));
    const v=r.version,rec=await snapshot(c,v,key==='status'||r.type==='rate');
    ensure(digest(rec.doc)===r.contentHash,'STALE');
    if(key!=='status')ensure(await may(c,'preview',{version:v}));
    ensure(r.expires>now(),'EXPIRED');
    await db.put(c,'human-action',value.ticket,{...r,used:true,chosen:key,usedAt:now(),usedBy:c.actor},{ifRev:row.rev,scope:c.privateChat?'private':'space'});
    const parts=await execute(c,r,key,rec,value.ticket);
    return parts.map(part=>({...part,project:c.project,version:v}));
  }
  async function execute(c,r,key,rec,ticket){
    const v=r.version;
    const next=async()=>({kind:'card',card:await issue(c,r,key),version:v});
    if(r.type==='rate'){
      await memory.rate(c,{version:v,assetId:rec.previewId,score:Number(key),eventId:ticket,scope:c.privateChat?'private':'project'});
      return [say(`已记录本版 ${key} 分。`)];
    }
    if(r.type==='review'){
      if(key==='fix_review'||key==='open_editor')return [{kind:'intent',intent:key}];
      if(key==='deliver'){
        const flags=await projects.approvals(c,v);ensure(Object.keys(approvals).every(k=>flags[k]===true),'BLOCKED');
        const parts=await projects.deliver(c,v);await verify(c);await snapshot(c,v);return parts;
      }
      ensure(Object.hasOwn(approvals,key));
      const qr=rec.doc.layers.find(x=>x.type==='qr'&&!x.hidden);
      if(key==='approvedFacts'&&qr)await projects.sign(c,v,key,{expectedQr:qr.text});
      else await projects.sign(c,v,key);
      return [await next()];
    }
    ensure(['confirm','approve','generate','status'].includes(key));
    const result=await media[key](c,r.quoteId);
    if(key==='confirm'||key==='approve')return [await next()];
    if(['accepted','submitting','reserved','unknown'].includes(result.state))return [say('已记录这次操作，尚无最终账单。请仅查单。'),await next()];
    if(result.state==='not_charged')return [say('服务未受理，本次没有扣费。如需重做，请重新报价。')];
    if(result.state!=='settled')return [say('账单需要人工核对，已停止生成。')];
    const parts=[say(`本次实付 ${price(result.actual,result.currency)}。`)];
    if(!result.buffer||!result.rights?.display||!result.rights.store){parts.push(say(['EDIT_DIMENSIONS','INVALID_MASK','EDIT_DRIFT'].includes(result.reason)?'局部修改校验未通过，已阻止交付。':'当前无法交付媒体。'));return parts;}
    if(result.edit)parts.push(say(`蒙版内实际修改 ${result.edit.changed} 个像素，已还原蒙版外 ${result.edit.restored} 个偏移像素。复查成品，蒙版外差异为 0。`));
    await verify(c);ensure(await may(c,'preview',{version:v,asset:{rights:{...result.rights,view:true}}}));
    const video=result.mime.startsWith('video/');
    const assetId=await projects.cache(c,result.buffer,'生成草稿',v,{zone:c.privateChat?'private':'project',mime:result.mime,source:'授权生成 · '+r.quoteId,rights:{...result.rights,view:true,edit:false,publish:false,sourceExport:false},index:!video});
    parts.push({kind:video?'file':'image',...(video?{name:result.mime==='video/mp4'?'生成草稿.mp4':'生成草稿.webm'}:{}),buffer:result.buffer,version:v,assetId});return parts;
  }
  return {issue,handle};
}
module.exports={actions};
