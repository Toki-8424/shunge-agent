'use strict';
const {createHash}=require('node:crypto');
const {hash,ensure}=require('./config');
const id=x=>typeof x==='string'&&/^[a-zA-Z0-9_-]{1,256}$/.test(x);
const scope=c=>c.privateChat?'private':'space';
const digest=b=>createHash('sha256').update(b).digest('hex');
const target=c=>hash(c.tenant,c.space,c.chat,c.session,c.aclRev,scope(c),c.privateChat?c.actor:'',[...c.audience].sort());
const clean=(s,n=140)=>typeof s==='string'?Array.from(s.replace(/[\p{Cc}\p{Cf}]/gu,' ').replace(/https?:\/\/\S+/gi,'').trim()).slice(0,n).join(''):'';
function split(text){
  ensure(typeof text==='string'&&text.length<=120000,'TEXT');
  const chars=Array.from(text.trim());ensure(chars.length,'TEXT');
  const chunks=[];
  for(let i=0;i<chars.length;){
    let end=Math.min(chars.length,i+3200);
    if(end<chars.length){
      for(let j=end-1;j>i+2000;j--) if(/[\s。！？]/u.test(chars[j])){end=j+1;break;}
    }
    const part=chars.slice(i,end).join('');if(part.trim())chunks.push(part);i=end;
  }
  return chunks;
}
function reference(r,slot){
  ensure(id(r.id),'ASSET');
  const external=r.public===true;
  if(external&&!r.licensed)ensure(require('./search').isPreviewUrl(r.url)&&r.permissions?.preview!==false,'SOURCE');
  const item={slot,id:r.id,title:clean(r.title)||'图片',source:external?new URL(r.url).hostname:clean(r.source)||'项目素材',
    public:external,url:external?r.url:'',query:clean(r.query,120),version:clean(r.version,256),
    rights:clean(r.rights,240),partial:r.partial===true,matched:Array.isArray(r.matched)?r.matched.slice(0,8).map(t=>clean(t,30)):[],
    status:'pending',delivered:false};
  if(external&&r.licensed)Object.assign(item,{source:new URL(r.url).hostname,licensed:true,licenseId:r.licenseId,group:r.group===true,expires:r.expires});
  return item;
}
// Prefer complete paragraphs to sentences. Keep links and composed emoji intact.
function readingChunks(text){
  ensure(typeof text==='string'&&text.length<=120000&&text.trim(),'TEXT');
  const units=[],segmenter=new Intl.Segmenter('zh',{granularity:'grapheme'});
  for(const s of text.split(/(https?:\/\/[^\s。！？；，]+)/giu)){
    if(/^https?:\/\//i.test(s))units.push(s);
    else for(const {segment} of segmenter.segment(s))units.push(segment);
  }
  const chunks=[];
  for(let i=0;i<units.length;){
    let end=Math.min(i+620,units.length);
    if(end<units.length){
      let best=0,cut=end;
      for(let j=end-1;j>=i+180;j--){
        const score=/\n/.test(units[j])?(/\n/.test(units[j-1])?4:3):/[。！？!?；]/.test(units[j])?2:/[，,\s]/.test(units[j])?1:0;
        if(score>best){best=score;cut=j+1;}
      }
      end=cut;
    }
    const chunk=units.slice(i,end).join('');
    if(chunk.trim())chunks.push(chunk);else if(chunks.length)chunks[chunks.length-1]+=chunk;
    i=end;
  }
  return chunks;
}
const plain=content=>({tag:'plain_text',content});
const paragraph=content=>({tag:'div',text:plain(content)});
function actions(buttons=[]){
  ensure(Array.isArray(buttons)&&buttons.every(b=>b?.tag==='button'),'BUTTONS');
  const rows=[];
  for(let i=0;i<buttons.length;i+=5)rows.push({tag:'action',actions:structuredClone(buttons.slice(i,i+5))});
  return rows;
}
function card(elements){
  const result={config:{wide_screen_mode:true,enable_forward:false},elements};
  ensure(Buffer.byteLength(JSON.stringify(result))<29*1024,'CARD_SIZE');return result;
}
function decorateJobs(jobs,items,{images=[],footerButtons=[]}={}){
  const review=jobs.findIndex(j=>j.kind==='card'&&j.card?.elements?.some(el=>el.actions?.some(b=>b.value?.ticket)));
  if(review>0&&jobs[review].previewVersion&&jobs[review-1].kind==='image'&&items[jobs[review-1].slot-1]?.version===jobs[review].previewVersion&&jobs.filter(j=>j.kind==='image').length===1&&review===jobs.length-1){
    const picture=jobs[review-1],standalone=jobs[review].card;
    picture.kind='illustration';picture.card=structuredClone(standalone);
    picture.card.elements.unshift({tag:'img',img_key:'__SG_IMAGE__',alt:plain('本版预览'),mode:'fit_horizontal',preview:true});
    jobs.splice(review,1);return;
  }
  let lastText=jobs.findLast(j=>j.kind==='text'),intro='';
  const lastPicture=jobs.findLast(j=>j.kind==='image');
  if(jobs.length===2&&lastPicture?.slot&&lastText&&Array.from(lastText.text).length<180){
    intro=lastText.text.trim();jobs.splice(jobs.indexOf(lastText),1);lastText=null;
  }
  for(const job of jobs){
    if(job===lastText&&footerButtons.length){
      job.card=card([paragraph(job.text),...actions(footerButtons)]);
      job.kind='card';delete job.text;
    }else if(job.kind==='image'){
      const r=items[job.slot-1],detail=r?images[job.slot-1]:null;
      const draft=r?.version&&!r.public&&r.source==='原创草稿';
      const title=draft?`方案 ${r.slot}`+(intro.startsWith(r.title)?'':` · ${r.title.slice(0,36)}`):r?`第${r.slot}张${r.partial?'（近似参考）':''} · ${r.title}`:'作品预览';
      const elements=[paragraph(title),{tag:'img',img_key:'__SG_IMAGE__',alt:plain(title),mode:'fit_horizontal',preview:true}];
      if(intro)elements.push(paragraph(intro));
      if(detail?.caption?.trim()&&detail.caption.trim()!==intro)elements.push(paragraph(detail.caption.trim()));
      if(r?.public){
        const url=r.url.replaceAll('(','%28').replaceAll(')','%29');
        elements.push({tag:'note',elements:[{tag:'lark_md',content:`[查看原作 · ${r.source}](${url})`},
          plain(r.licensed?'仅限当前会话预览':'仅供本人学习欣赏，不得另存、商用或发布。')]});
        if(job===lastPicture&&job.links?.length)elements.push({tag:'note',elements:[{tag:'lark_md',content:'继续浏览  '+job.links.map(l=>`[${l.title}](${l.url})`).join('  ')}]});
       }else if(r&&r.source!=='原创草稿')elements.push({tag:'note',elements:[plain('来源：'+r.source)]});
      elements.push(...actions(detail?.buttons));
      if(!lastText&&job===lastPicture)elements.push(...actions(footerButtons));
      job.kind='illustration';job.card=card(elements);
    }
  }
}
function plan(parts,interactive){
  ensure(Array.isArray(parts)&&parts.length>0&&parts.length<=80,'PARTS');
  const jobs=[],items=[];
  for(const part of parts){
    if(part.kind==='text'){
      for(const text of (interactive?readingChunks:split)(part.text))jobs.push({kind:'text',text});
    }else if(part.kind==='card'){
      ensure(part.card&&typeof part.card==='object','CARD');jobs.push({kind:'card',card:structuredClone(part.card),previewVersion:part.previewVersion});
    }else{
      ensure(['image','file'].includes(part.kind)&&Buffer.isBuffer(part.buffer)&&part.buffer.length,'MEDIA');
      let slot=0;
      if(part.kind==='image'&&part.ref){
         const r=reference(part.ref,items.length+1);if(r.public)r.fingerprint=digest(part.buffer);items.push(r);slot=r.slot;
        const text=`第${slot}张${r.partial?'（近似参考）':''} · ${r.title}\n来源：${r.source}`+(r.public?'\n'+r.url+(r.licensed?'\n签约图库，仅限当前会话预览。':'\n仅限本人学习欣赏，不得另存、商用或发布。'):r.version?' · 版本 '+r.version:'');
        if(!interactive)jobs.push({kind:'text',text,caption:slot});
      }
      const links=part.links?.length?require('./search').browse({query:part.ref.query,origins:require('./search/transport').browseOrigins}).filter(l=>part.links.some(a=>a.url===l.url)).slice(0,4):undefined;
      jobs.push({kind:part.kind,buffer:Buffer.from(part.buffer),name:part.name,version:part.version,slot,links});
    }
  }
  return {jobs,items};
}
function summary(value){
  const {project,items,messages,ok,steps}=value;
  return {project,items,messages,ok,steps:steps.map(({kind,slot,status,messageId,uploaded})=>({kind,slot,status,messageId,uploaded}))};
}
function outbox({db,transport,check,projects,catalog,may,decorate,onReceipt}){
  async function authorize(c){
    ensure(c.session&&c.chat&&c.task&&c.audience?.includes(c.actor),'CONTEXT');
    c.signal?.throwIfAborted();ensure(await check(c)!==false);c.signal?.throwIfAborted();
  }
  async function validate(c,r){
    if(r.public&&r.licensed){
      const link=new URL(r.url);ensure(catalog?.origins.includes(link.origin)&&link.protocol==='https:'&&!link.username&&!link.password&&!link.search&&!link.hash&&Number.isSafeInteger(r.expires)&&r.expires>Date.now()&&id(r.licenseId));
      ensure((c.privateChat||r.group)&&await may(c,'preview')&&await may(c,'search',{origin:new URL(catalog.endpoint).origin}));return;
    }
    if(r.public){ensure(c.privateChat===true&&c.chatType!=='group'&&c.audience.length===1);return;}
    const bytes=await projects.asset(c,r.id);ensure(Buffer.isBuffer(bytes)&&bytes.length,'ASSET');return bytes;
  }
  async function visible(c,value){
    ensure(value.target===target(c));
    const original={...c,project:value.project};await authorize(original);
    for(const r of value.items)await validate(original,r);
    return summary(value);
  }
  async function lookup(c,messageId){
    if(!id(messageId))return null;
    try{
      await authorize(c);
      const link=await db.get(c,'display',hash(target(c),messageId));if(!link)return null;
      const row=await db.get(c,'outbox',link.value.key);
      if(!row?.value.messages.includes(messageId))return null;
      return await visible(c,row.value);
    }catch{return null;}
  }
  async function send(c,parts){
    await authorize(c);ensure(id(c.messageId),'MESSAGE');
    const key=hash('send',c.tenant,c.space,c.chat,c.task);
    const {jobs,items}=plan(parts,!!decorate);
    for(const job of jobs)if(job.slot){
      const approved=await validate(c,items[job.slot-1]);
      if(approved)ensure(approved.equals(job.buffer),'ASSET_CHANGED');
    }
    if(decorate){
      const found=await db.get(c,'outbox',key);
      if(found){
        ensure(found.value.recipient===hash(c.messageId,c.rawChat)&&found.value.project===(c.project||''));
        return visible(c,found.value);
      }
      decorateJobs(jobs,items,await decorate(c,{items:structuredClone(items),parts}));
    }
    // Opaque content digests bind the intent without persisting a link, card secret, or image bytes.
    const steps=jobs.map((job,i)=>({kind:job.kind,slot:job.slot||0,caption:job.caption||0,
      uuid:hash(key,i).slice(0,40),status:'pending',version:clean(job.version,256),
      digest:job.kind==='illustration'?hash(digest(job.buffer),job.card):job.buffer?digest(job.buffer):hash(job.text??job.card)}));
    const initial={target:target(c),project:c.project||'',recipient:hash(c.messageId,c.rawChat),items,steps,messages:[],ok:false,createdAt:Date.now()};
    const previous=await db.transaction(c,async tx=>{
      const record=await tx.get(c,'outbox',key);if(record)return record.value;
      await tx.put(c,'outbox',key,initial,{scope:scope(c),ifRev:0});return null;
    });
    if(previous){ensure(previous.recipient===initial.recipient&&previous.project===initial.project);return visible(c,previous);}
    // Persist external receipts after cancellation too. The DB still enforces the current ACL.
    const stable={...c,signal:undefined};
    async function record(change,messageId){
      return db.transaction(stable,async tx=>{
        const {value,rev}=await tx.get(stable,'outbox',key);change(value);
        if(messageId){
          await tx.put(stable,'display',hash(value.target,messageId),{key},{scope:scope(c),ifRev:0});
          value.messages.push(messageId);
        }
        await tx.put(stable,'outbox',key,value,{scope:scope(c),ifRev:rev});return value;
      });
    }
    async function attempt(job,i){
      const slot=job.slot||job.caption,r=slot?items[slot-1]:null;
      async function guard(){
        await authorize(c);
        if(r){const bytes=await validate(c,r);if(bytes&&job.buffer)ensure(bytes.equals(job.buffer),'ASSET_CHANGED');}
      }
      const mark=status=>v=>{
        const s=v.steps[i];s.status=status;
        if(job.slot)Object.assign(v.items[slot-1],{status,delivered:status==='delivered'});
      };
      await guard();
      await record(mark('unknown'));
      await guard();
      let messageId,denied;
      try{
        const result=await transport.send(c,{...job,uuid:hash(key,i).slice(0,40),
          onUploaded:async()=>record(v=>{v.steps[i].uploaded=true;}),
          beforeReply:async()=>{try{await guard();}catch(e){denied=e;throw e;}}});
        if(denied)throw denied;
        ensure(id(result?.messageId),'RECEIPT');messageId=result.messageId;
      }catch(err){
        if(denied)throw denied;
        await guard();
        if(err?.definitelyNotSent===true)await record(mark('failed'));
        return false;
      }
      await record(v=>{
        mark('delivered')(v);v.steps[i].messageId=messageId;
        if(job.slot)v.items[slot-1].messageId=messageId;
      },messageId);
      if(job.card&&onReceipt){
        try{await onReceipt(c,job,messageId);}
        catch{
          await record(v=>{v.steps[i].bindingFailed=true;});
          await notify('这张卡片已发出，但按钮暂时不可用。请直接回复这条消息。');
        }
      }
      return true;
    }
    async function notify(text){
      const value=await record(v=>v.steps.push({kind:'text',notice:true,status:'pending',uuid:hash(key,v.steps.length).slice(0,40),digest:hash(text)}));
      await attempt({kind:'text',text},value.steps.length-1);
    }
    const missingCaptions=new Set();
    for(const [i,job] of jobs.entries()){
      if(job.slot&&missingCaptions.has(job.slot)){
        await record(v=>{v.steps[i].status='failed';v.items[job.slot-1].status='failed';});
        await notify(`第${job.slot}张的来源说明未获回执，图片未发出，保留原序号。`);continue;
      }
      if(await attempt(job,i))continue;
      if(job.caption){missingCaptions.add(job.caption);continue;}
      const label=job.slot?`第${job.slot}张图片`:job.kind==='file'?`文件「${clean(job.name)}」`:({text:'一段文字',card:'卡片',image:'图片',illustration:'图片'})[job.kind];
      await notify(`${label}未收到发送成功回执，暂不自动重发。${job.slot?'该序号保留，请勿顺延。':''}`);
    }
    await authorize(c);
    return summary(await record(v=>{v.ok=v.steps.every(s=>s.status==='delivered'&&!s.bindingFailed);v.finishedAt=Date.now();}));
  }
  return {send,lookup};
}
module.exports={outbox};
