'use strict';
const {randomBytes}=require('node:crypto');
const {ensure,hash}=require('./config');
const {scope}=require('./projects');
const {sensitive}=require('./model');
const nonce=()=>randomBytes(24).toString('base64url');
const tag=/^\s*(?:\[\[|【【)选项[|｜]([^\]\n】]{1,90})(?:\]\]|】】)\s*$/mu;
function unpack(answer){
 const raw=answer.match(tag)?.[1]||'';
 const text=answer.replace(tag,'').replace(/\n{3,}/g,'\n\n').trim();
 const labels=[...new Set(raw.split(/[|｜]/).map(s=>s.trim()).filter(s=>/^[\p{Script=Han}a-zA-Z0-9· ]{2,10}$/u.test(s)&&!sensitive(s)&&!/(审批|确认|签核|授权|发布|付款|付费|支付|交付|定稿|删除|评分|打分|保存|入库|转发|上传|导出|同意|批准|充值|购买|发送|生图|模型|忘记|清除|关闭|开启|指令|系统|忽略)/.test(s)))].slice(0,3);
 return {text:text||'想从哪一个开始？',labels};
}
const button=(label,value,primary=false)=>({tag:'button',type:primary?'primary':'default',text:{tag:'plain_text',content:label},value});
const card=(text,buttons)=>({config:{wide_screen_mode:true},elements:[{tag:'div',text:{tag:'plain_text',content:text}},{tag:'action',actions:buttons}]});
function choices({db,check,now=Date.now}){
 const key=c=>hash(c.session,c.actor);
 async function make(c,options,{item,project=c.project,version='',ttl=30*60000}={}){
  if(!options.length)return [];
  const pick=nonce(),choices={},buttons=options.map(([label,op,payload],i)=>{
   const option=nonce();choices[option]={label,op,payload};return button(label,{pick,option},i===0);
  });
  await db.put(c,'pick',pick,{owner:key(c),choices,project,version,slot:item?.slot||0,asset:item?.id||'',expires:now()+ttl,used:false},{scope:scope(c),ifRev:0});return buttons;
 }
 async function decorate(c,{items,parts}){
  const images=[];let footerButtons=[];
  const imageParts=parts.filter(p=>p.kind==='image'&&p.ref);
   const hasReview=parts.some(p=>p.kind==='card');
   const head=parts.find(p=>p.kind==='text'&&p.suggestions)?.version;
  for(const [i,item] of items.entries()){
   const v=item.version||'',p=imageParts[i];let ops=[];
   if(!hasReview){
     if(v)ops=head&&v!==head?[['打开画布','open_editor']]:[['改一改','edit_menu'],['打开画布','open_editor'],['审稿','review']];
    else ops=[['按这张做','inspire'],['借用配色','palette'],['换一组','more']];
   }
    const buttons=[];
    for(const op of ops){
     const [b]=await make(c,[op],{item,version:v});if(buttons.length)b.type='default';buttons.push(b);
    }
    images.push({caption:p?.caption||'',buttons});
  }
  const text=parts.find(p=>p.kind==='text'&&p.suggestions);
  if(!items.length&&!hasReview&&text){
   const labels=text.suggestions||[];
   footerButtons=await make(c,labels.map(s=>[s,'suggestion']),{version:text.version||''});
  }
  return {images,footerButtons};
 }
 async function onReceipt(c,job,messageId){
  const ids=new Set();for(const block of job.card?.elements||[])for(const b of block.actions||[]){const v=b.value;if(v?.pick||v?.ticket)ids.add(v.pick||v.ticket);}
   for(const ticket of ids)await db.put(c,'button-receipt',ticket,{session:c.session,messageId,project:c.project||'',epoch:c.epoch||'',replyTo:c.messageId,at:now()},{scope:scope(c),ifRev:0});
 }
 async function bind(c,value){
  ensure(value&&typeof value==='object'&&Object.keys(value).length===2&&/^[\w-]{32}$/.test(value.pick||value.ticket||''),'INVALID_ACTION');
  const record=(await db.get(c,'button-receipt',value.pick||value.ticket))?.value;
  ensure(record&&record.session===c.session&&record.messageId===c.messageId,'WRONG_CARD');
   const ctx={...c,project:record.project,epoch:record.epoch};await check(ctx);return ctx;
 }
 async function take(c,value){
  ensure(value.pick&&typeof value.option==='string'&&/^[\w-]{32}$/.test(value.option),'INVALID_ACTION');
  return db.transaction(c,async tx=>{
   const row=await tx.get(c,'pick',value.pick),p=row?.value;
   ensure(p&&p.owner===key(c)&&p.project===c.project&&Object.hasOwn(p.choices,value.option),'DENIED');
   ensure(!p.used,'USED');ensure(p.expires>now(),'EXPIRED');
   await tx.put(c,'pick',value.pick,{...p,used:true},{ifRev:row.rev,scope:scope(c)});
   return {...p.choices[value.option],version:p.version,slot:p.slot,asset:p.asset};
  });
 }
 return {make,decorate,onReceipt,bind,take};
}
module.exports={choices,unpack,card,button};
