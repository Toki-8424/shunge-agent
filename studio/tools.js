'use strict';
const Ajv=require('ajv');
const {ensure}=require('./config');
const {sensitive}=require('./model');
const {id,thumb}=require('./projects');
const design=require('./design');
const {analyze}=require('./memory');
const {guide,listSkills}=require('./memory/skills');
const {material}=require('./material');
const fingerprint=b=>require('node:crypto').createHash('sha256').update(b).digest('hex');
const ajv=new Ajv({ownProperties:true});
const str={type:'string',minLength:1,maxLength:1200},num={type:'number'},obj={type:'object'},bool={type:'boolean'};
const list=(items,maxItems=8)=>({type:'array',items,minItems:1,maxItems});
const choices=(...values)=>({type:'string',enum:values});
const tools=[],handlers=new Map();
function add(name,description,properties,required,run){
 const parameters={type:'object',properties,required,additionalProperties:false};
 tools.push({type:'function',function:{name,description,parameters}});handlers.set(name,{validate:ajv.compile(parameters),run});
}
const data=value=>({data:value});
const meta=({id,title,source,url,rights,matched,partial,version,reasons,query})=>({id,title,source,url,rights,matched,partial,version,reasons,query});
function toolkit(env){
 const x={...env,candidates:new Map(),parts:[],references:[],searched:0};
 x.execute=async(name,args)=>{
  const h=handlers.get(name);ensure(h?.validate(args)&&!/(?:"__proto__"|"constructor"|"prototype")\s*:/.test(JSON.stringify(args))&&!sensitive(JSON.stringify(args)),'PARAMETERS');
  await x.check(x.c);const result=await h.run(x,args);return result;
 };return x;
}
async function fetchImage(x,r){
 if(r.public){
  const hit=x.cache.get(r.id);
  if(hit&&hit.until>Date.now()&&hit.session===x.session&&(x.c.privateChat||hit.group))return hit.buffer;
  ensure(x.c.privateChat&&!r.licensed&&r.query&&r.fingerprint&&++x.searched<=4,'EXPIRED');
  const origins=['https://www.sucai999.com','https://globalimg.sucai999.com'];
  for(const origin of origins)ensure(await x.may(x.c,'search',{origin}));
  const original=(await x.search({query:r.query,limit:5,signal:x.c.signal,origins})).find(a=>a.permissions?.preview&&a.url===r.url&&fingerprint(a.buffer)===r.fingerprint);
  ensure(original,'EXPIRED');x.cache.set(r.id,{session:x.session,buffer:original.buffer,until:Date.now()+1800000});return original.buffer;
 }
 if(r.upload){ensure(x.upload?.id===r.id,'EXPIRED');return x.upload.buffer;}
 return x.projects.asset(x.c,r.id);
}
async function visual(x,r,buffer){
 if(!x.cfg.model.vision||r.public||r.upload)return [];
 if(!r.public){const row=(await x.db.get(x.c,'asset',r.id))?.value;if(!row?.rights?.model||row.minor)return [];x.visualAssets.add(r.id);}
 return [{id:r.id,buffer:await thumb(buffer)}];
}
add('search_references','检索真实图片，默认公开设计参考。query只给通用短词如招生直播海报，去掉校名人名日期。library查有权图库，可按样图、颜色、构图和决定查。看完必须再调show_references展示。',{query:str,source:choices('web','library'),sample:str,region:obj,color:str,layout:str,year:num,approvedBy:str},[],async(x,{source='web',query='',sample,...filters})=>{
 ensure(++x.searched<=4,'LIMIT');let rows;
 if(source==='web'){
  ensure(query.length<=32&&/^[\p{Script=Han} A-Za-z]+$/u.test(query)&&!/(?:先生|女士|老师|同学|校长|联系人|地址|中学|小学|大学|有限公司|路口|小区|街道|省|市|区|县)/.test(query),'GENERIC_ONLY');
  const catalog=x.cfg.model.catalog;
  if(catalog){
   ensure(await x.may(x.c,'search',{origin:new URL(catalog.endpoint).origin})&&await x.may(x.c,'preview'));
   rows=(await require('./search').licensed({...catalog,query,group:!x.c.privateChat,signal:x.c.signal})).map(r=>({...r,id:id('ref'),public:true,query}));
  }else{
  ensure(x.c.privateChat,'PRIVATE_ONLY');
  const origins=['https://www.sucai999.com','https://globalimg.sucai999.com'];
  for(const origin of origins)ensure(await x.may(x.c,'search',{origin}));
  rows=(await x.search({query,limit:5,signal:x.c.signal,origins})).filter(r=>r.permissions?.preview&&r.buffer&&r.url?.startsWith(origins[0]+'/')).map(r=>({...r,id:id('ref'),public:true,query}));
  }
 }else{
  const buffer=sample?await fetchImage(x,x.candidates.get(sample)||{id:sample}):undefined;
  rows=await x.memory.search(x.c,{query,buffer,...filters,limit:5});
 }
 const matches=[],images=[];
 for(const r of rows){
  let buf;try{buf=r.buffer||await fetchImage(x,r);}catch(e){if(['DENIED','MISSING_ASSET'].includes(e.code))continue;throw e;}
  if(r.public)x.cache.set(r.id,{buffer:buf,session:x.session,group:r.permissions?.group===true,until:Math.min(r.expires||Infinity,Date.now()+1800000)});
  x.candidates.set(r.id,r);const desc=meta(r);
  if(r.public){const {palette,focus,layout,quiet,bright,dark}=await analyze(buf);desc.localEstimate={palette,focus,layout,quiet,bright,dark};}
  matches.push(desc);images.push(...await visual(x,r,buf));
 }
 return {data:{matches,next:'用show_references按选择顺序附图，partial为近似案例。外站只返回标题和本地测得的配色、边缘重心和低细节比例，不推断人物字体。'},images};
});
add('show_references','按序给飞书图文卡附真实图片与来源。captions逐图一句讲值得借鉴的设计，建议20字以内，正文不再逐图复述。',{ids:list(str,5),captions:list({type:'string',maxLength:70},5)},['ids'],async(x,{ids,captions=[]})=>{
 ensure(new Set(ids).size===ids.length&&x.references.length===0,'DUPLICATE');const parts=[];
 for(const key of ids){const r=x.candidates.get(key);ensure(r&&!r.upload,'UNKNOWN');const buffer=await fetchImage(x,r);const ref={...meta(r),public:!!r.public,licensed:r.licensed,licenseId:r.licenseId,expires:r.expires,group:r.permissions?.group||r.group};
  parts.push({kind:'image',buffer,ref,caption:captions[parts.length]});}
 x.parts.push(...parts);x.references.push(...parts.map(p=>p.ref));return data({queued:ids});
});
add('inspect','检查某一张已展示图或上传图。region为归一化x,y,w,h，只取指定局部。无字体证据不能确定字体。',{id:str,region:obj},['id'],async(x,a)=>{
 const r=x.candidates.get(a.id)||{id:a.id};const b=await fetchImage(x,r);const {hash,cells,histogram,...features}=await analyze(b,{region:a.region});
 return {data:{...meta(r),features},images:a.region?[]:await visual(x,r,b)};
});
add('workspace','列出或切换项目、查版本、图层和原版标注，跨项目先单独切换。',{action:choices('list','open','new','versions','read'),title:str,project:str,version:str},['action'],async(x,a)=>{
 let c=x.c;
 if(a.action==='list'){const result=[];for(const {value:p} of await x.db.list(c,'project')){try{await x.check({...c,project:p.id});result.push(p);}catch{}}return data(result.slice(-40));}
 if(['open','new'].includes(a.action)){
  ensure(!x.parts.length,'SEPARATE_TURN');if(a.action==='new'){ensure(a.title);c=await x.projects.start(c,a.title);}else{ensure(a.project);c={...c,project:a.project};await x.check(c);}
  const p=await x.projects.project(c);x.c=c;x.changed=true;return data(p);
 }
 const p=await x.projects.project(c);
 if(a.action==='versions')return data((await x.db.list(c,'version')).filter(r=>r.value.project===c.project).map(({value:{id,parents,reason,createdAt}})=>({id,parents,reason,createdAt})).sort((a,b)=>a.createdAt-b.createdAt).slice(-40));
 return data(await x.projects.editorCallbacks().load(c,a.version||p.head));
});
async function draft(x,args){
 const r=await x.projects.save(x.c,args);const record=await x.projects.load(x.c,r.version);const buffer=await x.projects.asset(x.c,record.previewId);
 const ref={id:record.previewId,title:args.reason,version:r.version,source:'原创草稿'};x.parts.push({kind:'image',ref,buffer});
 return {data:{...r,queued:true,layers:record.doc.layers.map(l=>[l.id,l.text,l.lock])},images:await visual(x,ref,buffer)};
}
add('create_draft','自主设计可编辑海报。直接用layers实现你的视觉创意，不用选主题。'+design.guidance+' 标题用id title，日期用date。只有明确要色卡或快速预设才单给theme。reason为一句设计判断。',{layers:list(obj,60),w:num,h:num,reason:str,referenceIds:list(str),title:str,school:str,subtitle:str,date:str,location:str,action:str,theme:choices('swatches','paper','orbit','garden'),palette:list(str),qrUrl:str,assetRef:str,dpi:num,bleed:num},['reason'],async(x,{reason,referenceIds=[],...spec})=>{
 ensure(spec.layers||spec.theme,'NEED_LAYERS');
 if(!x.c.project){x.c=await x.projects.start(x.c,spec.title||reason);x.changed=true;}
 for(const key of referenceIds){const r=x.candidates.get(key);ensure(r);await fetchImage(x,r);}
 const p=await x.projects.project(x.c);return draft(x,{doc:design.create(spec),reason,referenceIds,baseVersion:p.head});
});
add('revise','局部修改自动附预览。ops示例 [{"op":"replaceText","layer":"date","value":"5月25日"}]，另有move(x,y)、setStyle(style)、copy(version,from)、replaceImage(assetRef)、hide或lock(value)。回退仅传restore原版本。',{baseVersion:str,ops:list(obj,64),restore:str,reason:str},['reason'],async(x,a)=>{
 const p=await x.projects.project(x.c);ensure(!a.restore!==!a.ops,'PARAMETERS');return draft(x,{...a,baseVersion:a.baseVersion||p.head});
});
add('proof','查看原稿、比较、发画布、标注、审稿签认、正式交付或预览无声分层动画。签认由真人完成。',{action:choices('preview','compare','editor','annotate','review','deliver','motion','rate'),version:str,other:str,annotations:list(obj),print:obj},['action'],async(x,a)=>{
 const c=x.c,p=await x.projects.project(c),v=a.version||p.head,{doc,previewId}=await x.projects.load(c,v);
 if(a.action==='editor'){x.parts.push({kind:'text',text:await x.canvas(c,v)});return data({queued:true,privateHandoff:!c.privateChat});}
 if(a.action==='review'||a.action==='rate'){
  const review=a.action==='review'?await x.projects.review(c,v,a.print):null;
   x.parts.push({kind:'image',buffer:await x.projects.asset(c,previewId),ref:{id:previewId,version:v,title:'待核稿'}},{kind:'card',previewVersion:v,card:await x.actions.issue(c,{type:a.action,version:v})});return data({review,queued:true});}
 if(a.action==='deliver')x.parts.push(...await x.projects.deliver(c,v));
 if(a.action==='motion')x.parts.push({kind:'file',buffer:await design.animate(doc,x.projects.opts(c,{draft:true})),name:'动效预览.mp4',version:v});
 if(a.action==='annotate'){ensure(a.annotations);const comments=a.annotations.map(({box,layer,text})=>({version:v,layer,rect:box,text}));const buffer=await design.render(doc,x.projects.opts(c,{draft:true,annotations:a.annotations}));await x.projects.save(c,{baseVersion:v,comments,reason:'飞书标注'});x.parts.push({kind:'image',buffer,version:v});}
 if(['preview','compare'].includes(a.action))for(const version of a.action==='compare'?[v,a.other]:[v]){const rec=await x.projects.load(c,version);x.parts.push({kind:'image',buffer:await x.projects.asset(c,rec.previewId),ref:{id:rec.previewId,version,title:rec.reason}});}
 return data({queued:true,version:v});
});
add('feedback','查询评价、版本决策，明确口述评分1–5或更正，撤回本人评分。只据本人原话记录。',{action:choices('list','rate','withdraw','history','accept','reject','adopt','result'),version:str,score:num,feature:str,direction:num,reason:str,id:str,supersedes:str},['action'],async(x,{action,id:feedbackId,...a})=>{
 const {memory:m,c}=x;
 if(action==='list')return data(await m.feedback(c,{version:a.version}));if(action==='history')return data(await m.history(c,{version:a.version}));
 if(action==='withdraw')return data({result:await m.withdraw(c,feedbackId)});
 const v=a.version||(await x.projects.project(c)).head;const record=await x.projects.load(c,v);const input={...a,version:v,assetId:record.previewId,eventId:c.task+'-'+action+'-'+v};
 if(action==='rate'){const score=x.text.match(/(?:给|打|改为|改成|评为|评分|算|就|^)[^。！？\n]{0,12}?([一二三四五12345])\s*(?:星|分)/)?.[1];ensure(score&&Number(score.replace(/[一二三四五]/,s=>'一二三四五'.indexOf(s)+1))===a.score);return data(await m.rate(c,input));}
 return data(await m.decide(c,{...input,action}));
});
add('expert','按需加载专业方法、审核生效经验及知识。',{skill:str,query:str},[],async(x,a)=>data({skills:listSkills(),...guide(a),knowledge:await x.memory.knowledge(x.c,{query:a.query||''})}));
add('material','查核物料尺寸和裁切，size为成品宽×高带单位或A4等，ratio为源图宽:高。',{size:str,ratio:str,query:str,bleed:num,regions:list(obj)},[],async(x,a)=>data(await material(a,{library:x.cfg.library})));
add('group_canvas','私聊中本人要求打开刚才的群画布且pendingGroupCanvas为真时调用。',{},[],async x=>{x.parts.push({kind:'text',text:'仅限本人登录后打开群画布。\n'+await x.acceptCanvas()});return data({queued:true});});
add('media_quote','只报价并出示确认卡。免费也需真人操作。局部编辑要求已授权同尺寸不透明黑白 PNG 蒙版，白改黑保。',{kind:choices('image','edit','video'),scope:str,prompt:str,assetId:str,maskId:str,referenceIds:list(str),size:str,duration:num,seed:num},['kind','scope','prompt'],async(x,a)=>{
 const c=x.c,version=(await x.projects.project(c)).head;ensure(version&&x.cfg.media,'DISABLED');const q=await x.media.quote(c,{version,...a});x.parts.push({kind:'card',card:await x.actions.issue(c,{type:'quote',version,quoteId:q.id})});return data({queued:true,amount:q.maxAmount,currency:q.currency,unit:'最小货币单位'});
});
add('usage','查本次用量和未知金额，不猜费用。',{},[],async x=>data(await x.media.summary(x.c)));
module.exports={tools,toolkit,meta};
