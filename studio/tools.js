'use strict';
const Ajv=require('ajv');
const {ensure}=require('./config');
const {sensitive}=require('./model');
const {id,thumb,layoutProof}=require('./projects');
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
function editScope(text,recolor){
 // Extract literal copy before parsing intent. A quoted title may itself contain colors or instructions.
 const literals=[];
 const s=text.replace(/“[^”]*”|‘[^’]*’|「[^」]*」|『[^』]*』|"[^"]*"|'[^']*'/gu,m=>`〈${literals.push(m.slice(1,-1))-1}〉`).normalize('NFKC').replace(/\s/g,'');
 const negative=/(?:不要|别|不许|禁止|勿|不)(?:再)?(?:改|换|动|调|碰|变|移)/;
 const clauses=s.replace(new RegExp(negative.source,'g'),m=>','+m).split(/[,。!?;]+/).filter(Boolean);
 const action=clauses.find(v=>!negative.test(v)&&/改|换|调|变|动|移|挪|设为|转为/.test(v))||'';
 const exclusive=/只|仅|单独|就/.test(action)||clauses.some(v=>negative.test(v)||/其余|其他|其它|剩下/.test(v)&&/保持|原样|不变|保留/.test(v));
 const [subject,value='']=action.split(/(?:改|换|变|调|设|转)(?:成|为|到)/,2);
 const quoted=/^〈(\d+)〉/.exec(value),literal=quoted?literals[Number(quoted[1])]:undefined;
 const labels={副标题:'subtitle',主标题:'title',标题:'title',日期:'date',背景:'background',校名:'school',地点:'location'};
 const layers=v=>(v.match(/副标题|主标题|标题|日期|背景|校名|地点/g)||[]).map(k=>labels[k]);
 const targets=new Set(exclusive?layers(subject):[]),excluded=new Set(clauses.filter(v=>negative.test(v)).flatMap(layers));
 const paint=/颜色|配色|色调|色彩|底色|字色|换色|改色/.test(subject);
 const tone=/^(?:#[a-fA-F\d]{6}|[深浅亮暗暖冷淡正纯天海藏宝墨酒湖橘粉玫]*[红橙黄绿青蓝紫黑白灰金银棕粉]色?)(?:吧|即可|就行|就好了?|就可以|就够了)?$/.test(value);
 const color=!!recolor||/保留原构图与内容,换一套/.test(s)||exclusive&&(paint||literal===undefined&&tone);
 const placement=/位置|移动|挪|往[上下左右]|上移|下移|左移|右移/.test(subject);
 const textOnly=targets.size>0&&!color&&!placement&&(literal!==undefined||/文案|文字|内容/.test(subject)||!!value||targets.has('date')&&!/字号|字体|字重|大小|样式/.test(subject));
 return {color,targets,excluded,textOnly,literal,placement};
}
// Only syntax-checked geometry gets comma separators for the privacy scan.
// Values sent to the renderer stay untouched. Never exempt text, IDs, URLs or the brief.
function screenDrawing(args){
 const copy=structuredClone(args);
 if(copy.svg){
  ensure(!copy.layers&&Buffer.byteLength(copy.svg)<=131072,'INVALID_SVG');
  design.create(copy);
  copy.svg=copy.svg.replace(/<(?:path|polygon|polyline)\s[^<>]*>/g,tag=>tag.replace(/(\s(?:d|points)\s*=\s*)(["'])([^"']*)\2/g,(_,key,q,value)=>key+q+value.replace(/\s+/g,',')+q));
 }
 const normalize=shape=>{
  if(!shape||shape.d===undefined)return;
  const d=require('./design/vector').compilePath(shape.d);ensure(d,'INVALID_PATH');shape.d=d.replaceAll(' ', ',');
 };
 for(const layer of copy.layers||copy.ops||[]){
  if(layer.type==='path'||layer.op==='setPath')normalize(layer);
  normalize(layer.style?.mask);
 }
 return JSON.stringify(copy);
}
function parameterError(h){
 const issue=h?.validate.errors?.[0],known=Object.keys(h?.validate.schema?.properties||{});
 const field=issue?.params?.missingProperty||issue?.instancePath?.split('/')[1];
 const where=known.includes(field)?field:'顶层';
 const hint=({required:'缺少必填项',additionalProperties:'有未声明字段，请仅使用工具定义列出的字段',type:'类型不符，数组、对象不要转为字符串',enum:'请使用列出的枚举值',minLength:'内容太短',maxLength:'内容太长',maxItems:'项目过多',minimum:'数值过小',maximum:'数值过大'})[issue?.keyword]||'请按工具定义核对字段和值';
 throw Object.assign(Error('PARAMETERS'),{code:'PARAMETERS',parameterHint:where+' '+hint});
}
function toolkit(env){
 const x={...env,candidates:new Map(),parts:[],references:[],searched:0,rejected:new Set()};
 const scope=editScope(x.text,env.recolor);x.hasBase=!!x.c.project;
 x.colorOnly=x.hasBase&&scope.color;x.scope=scope;
 x.localEdit=x.hasBase&&(x.colorOnly||scope.targets.size>0||scope.excluded.size>0);
 const writing=n=>['create_draft','revise'].includes(n);
 x.workflow=()=>{
  ensure(!x.styleStopped,'STYLE_STOPPED');
  ensure(x.rejected.size<3,'REVIEW_LIMIT');
   if(x.pending)return {allow:n=>n==='review_draft',required:'试稿尚未发送。请根据刚才的试稿图片调用 review_draft 逐项复核。'};
   if(x.styleChoice&&!x.selected)return {allow:n=>n==='create_draft'||n==='revise'&&x.hasBase&&x.styleChoice.styleId!=='free',required:'请提交实际试稿，并对照要求看图复核。'};
  if(x.rejected.size&&!x.selected)return {allow:n=>n==='create_draft'&&!x.localEdit||n==='revise'&&x.hasBase,required:x.hasBase?'退稿未交付。必须针对弱项返工，再次看图复核。':'首稿未保存，没有可修改版本。请用 create_draft 重新提交完整图层或 SVG。'};
  return {allow:n=>n!=='review_draft'&&!(x.selected&&writing(n))&&(n!=='revise'||x.hasBase)};
 };
 x.execute=async(name,args)=>{
   if(x.c.team)ensure(require('./team-tools').permits(name,args),'DENIED');
  if(writing(name)&&!x.selected&&!x.pending){x.attempted=true;ensure(x.cfg.model.vision,'VISION_REQUIRED');}
  ensure(x.workflow().allow(name),'REVIEW_REQUIRED');
  if(x.localEdit)ensure(name!=='create_draft'&&!(name==='workspace'&&['new','open'].includes(args?.action)),x.colorOnly?'COLOR_ONLY':'LAYER_ONLY');
  const h=handlers.get(name);if(!h?.validate(args))parameterError(h);ensure(!/(?:"__proto__"|"constructor"|"prototype")\s*:/.test(JSON.stringify(args)),'PARAMETERS');
  ensure(!sensitive(writing(name)?screenDrawing(args):JSON.stringify(args)),'SENSITIVE');
   await x.check(x.c);
   if(writing(name)&&x.styleChoice?.baseVersion&&x.styleChoice.styleId!=='free'){
    // Never let model-proposed replacement copy or layer operations enter a style switch.
    const {baseVersion,styleId}=x.styleChoice;
    const base=await x.projects.load(x.c,baseVersion);
    const doc=design.applyStyle(base.doc,styleId);
    verifyStyleCopy(base.doc,doc);
    return draft(x,{doc,baseVersion,referenceIds:base.referenceIds,reason:'保留文案，切换视觉风格'});
   }
   return h.run(x,args);
 };return x;
}
async function publicOrigins(x){
 const {sites,browseOrigins}=require('./search/transport');
 const allowed=[];
 for(const origin of new Set([...sites.flat(),...browseOrigins]))if(await x.may(x.c,'search',{origin}))allowed.push(origin);
 return allowed;
}
async function fetchImage(x,r){
 if(r.public){
  ensure(await x.may(x.c,'preview'));
  if(!r.licensed)ensure(x.c.privateChat&&require('./search').isPreviewUrl(r.url)&&await x.may(x.c,'search',{origin:new URL(r.url).origin}),'SOURCE');
  const hit=x.cache.get(r.id);
  if(hit&&hit.until>Date.now()&&hit.session===x.session&&(x.c.privateChat||hit.group))return hit.buffer;
  ensure(x.c.privateChat&&!r.licensed&&r.query&&r.fingerprint&&++x.searched<=4,'EXPIRED');
   const origins=await publicOrigins(x);
   const original=(await x.search({query:r.query,site:new URL(r.url).hostname,limit:8,signal:x.c.signal,origins})).find(a=>a.permissions?.preview&&a.url===r.url&&fingerprint(a.buffer)===r.fingerprint);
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
add('search_references','查高清参考。指名网站时用 site 限定站酷、MotionSites、Poster House、Pentagram 等。query 仅通用词如招生直播海报，去掉校名人名日期。library 查有权图库。matches 有图再调 show_references；browse 只供用户浏览，不能当成已看过的图。',{query:str,site:{type:'string',minLength:1,maxLength:64},source:choices('web','library'),sample:str,region:obj,color:str,layout:str,year:num,approvedBy:str},[],async(x,{source='web',query='',site,sample,...filters})=>{
 x.browseText='';ensure(++x.searched<=4,'LIMIT');let rows,browse=[];
 ensure(!site||source==='web'&&!x.cfg.model.catalog,'SOURCE');
 if(source==='web'){
  ensure(query.length<=32&&/^[\p{Script=Han} A-Za-z]+$/u.test(query)&&!/(?:先生|女士|老师|同学|校长|联系人|地址|中学|小学|大学|有限公司|路口|小区|街道|省|市|区|县)/.test(query),'GENERIC_ONLY');
   if(x.c.team){
    // No network calls. Never forward arbitrary names or project text into search URLs.
    const topics=query.match(/招生|校园|开放日|毕业|教育|开学|直播|海报|瑞士|网格|排版|字体|几何|品牌|网站|网页|动效|交互|画册|艺术节|文化|展览|设计/g);
    const topic=[...new Set(topics||['设计'])].slice(0,4).join('');
    browse=require('./search').browse({query:topic,site}).filter(r=>r.permissions.browse).slice(0,3);
    ensure(browse.length,'SOURCE');
    x.browseText='可在原站浏览，未读取或转载外站图片。\n'+browse.map(r=>r.title+' '+r.url).join('\n');
    return data({matches:[],browse,next:'系统附上原站入口。结合主题建议关注哪些设计细节，不声称已查阅作品。'});
   }
   const catalog=x.cfg.model.catalog;
  if(catalog){
   ensure(await x.may(x.c,'search',{origin:new URL(catalog.endpoint).origin})&&await x.may(x.c,'preview'));
   rows=(await require('./search').licensed({...catalog,query,group:!x.c.privateChat,signal:x.c.signal})).map(r=>({...r,id:id('ref'),public:true,query}));
  }else{
    ensure(x.c.privateChat,'PRIVATE_ONLY');
   const origins=await publicOrigins(x),sources=require('./search');
   ensure(origins.length,'DENIED');
   browse=sources.browse({query,origins,site}).filter(r=>r.permissions?.browse&&origins.includes(new URL(r.url).origin));
   ensure(!site||browse.length,'SOURCE');
    browse=browse.slice(0,4);
    const links=browse.map(({title,url})=>({title,url}));
   const pages=require('./search/transport').sites.map(([page])=>page);
   const canPreview=(!site||browse.some(r=>pages.includes(new URL(r.url).origin)))&&await x.may(x.c,'preview');
    const excludeFingerprints=x.changed?[]:x.excludeFingerprints||[];
    const results=canPreview?await x.search({query,site,limit:5,signal:x.c.signal,origins,excludeFingerprints}):[];
    rows=results.filter(r=>{
     if(r.permissions?.preview!==true||!Buffer.isBuffer(r.buffer)||!sources.isPreviewUrl(r.url))return false;
     if(excludeFingerprints.includes(fingerprint(r.buffer)))return false;
     const origin=new URL(r.url).origin;
     return origins.includes(origin)&&(!site||browse.some(l=>new URL(l.url).origin===origin));
    }).map(r=>({...r,source:new URL(r.url).hostname,id:id('ref'),public:true,query,links}));
   x.browseText=!rows.length&&links.length?'未取得可预览的高清图，可直接浏览原站。\n'+links.map(({title,url})=>title+' '+url).join('\n'):'';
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
 const next=matches.length?'用show_references按选择顺序附图，partial为近似案例。外站只返回标题和本地测得的配色、边缘重心和低细节比例，不推断人物字体。':browse.length?'未找到可展示图片。浏览链接由系统附上，不虚构看图结果。':'未找到可展示图片，请如实说明。';
 return {data:{matches,browse,next},images};
});
add('show_references','按序给飞书图文卡附真实图片与来源。captions逐图一句讲值得借鉴的设计，建议20字以内，正文不再逐图复述。',{ids:list(str,5),captions:list({type:'string',maxLength:70},5)},['ids'],async(x,{ids,captions=[]})=>{
 ensure(new Set(ids).size===ids.length&&x.references.length===0,'DUPLICATE');const parts=[];
  for(const key of ids){const r=x.candidates.get(key);ensure(r&&!r.upload,'UNKNOWN');
   if(r.public&&r.delivered&&/换一组|再来一组|换一批|不要重复|其他参考/.test(x.text))ensure(!x.excludeFingerprints?.includes(r.fingerprint),'DUPLICATE');
   const buffer=await fetchImage(x,r);const ref={...meta(r),public:!!r.public,licensed:r.licensed,licenseId:r.licenseId,expires:r.expires,group:r.permissions?.group||r.group};
   parts.push({kind:'image',buffer,ref,caption:captions[parts.length],links:r.public&&!r.licensed?r.links:undefined});}
 x.parts.push(...parts);x.references.push(...parts.map(p=>p.ref));return data({queued:ids});
});
add('inspect','检查某一张已展示图或上传图。region为归一化x,y,w,h，只取指定局部。无字体证据不能确定字体。',{id:str,region:obj},['id'],async(x,a)=>{
   const r=x.candidates.get(a.id)||{id:a.id};
   if(!r.public&&!r.upload){
     const asset=(await x.db.get(x.c,'asset',r.id))?.value;
     ensure(asset?.rights?.model===true&&!asset.minor&&await x.may(x.c,'model',{asset}),'DENIED');
     x.visualAssets.add(r.id);
   }
   const b=await fetchImage(x,r);const {hash,cells,histogram,...features}=await analyze(b,{region:a.region});
 return {data:{...meta(r),features},images:a.region?[]:await visual(x,r,b)};
});
add('workspace','列出或切换项目、查版本、图层和原版标注，跨项目先单独切换。',{action:choices('list','open','new','versions','read'),title:str,project:str,version:str},['action'],async(x,a)=>{
 let c=x.c;
 const summary=p=>({id:p.id,title:p.title,head:p.head,role:p.lead===c.actor?'发起人':p.editors?.includes(c.actor)?'协作者':'只读',shared:p.shared===true});
 if(c.team&&a.action==='list')return data((await x.projects.list(c)).slice(-40).map(summary));
 if(a.action==='list'){const result=[];for(const {value:p} of await x.db.list(c,'project')){try{await x.check({...c,project:p.id});result.push(p);}catch{}}return data(result.slice(-40));}
 if(['open','new'].includes(a.action)){
  ensure(!x.parts.length,'SEPARATE_TURN');
  if(a.action==='new'){ensure(a.title);c=await x.projects.start(c,a.title);}
  else{ensure(a.project);c=c.team?await x.projects.open(c,a.project):{...c,project:a.project};await x.check(c);}
   const p=await x.projects.project(c);x.c=c;x.hasBase=!!p.head;x.changed=true;
   x.keepStyle=p.head?(await x.projects.load(c,p.head)).doc.styleId:undefined;
   return data(c.team?summary(p):p);
 }
 const p=await x.projects.project(c);
 if(a.action==='versions')return data((await x.db.list(c,'version')).filter(r=>r.value.project===c.project).map(({value:{id,parents,reason,createdAt}})=>({id,parents,reason,createdAt})).sort((a,b)=>a.createdAt-b.createdAt).slice(-40));
 const result=await x.projects.editorCallbacks().load(c,a.version||p.head);
 if(c.team)return data({doc:result.doc,comments:result.comments.map(({layer,rect,text})=>({layer,rect,text}))});
 return data(result);
});
function verifyStyleCopy(original,changed){
 const content=doc=>Object.fromEntries(doc.layers.filter(l=>['text','image','qr'].includes(l.type)).map(l=>[l.id,[l.type,l.text,l.assetRef]]));
 ensure(require('node:util').isDeepStrictEqual(content(original),content(changed)),'COPY_DRIFT');
}
async function draft(x,args){
  const trial=await x.projects.trial(x.c,args);
  if(trial.doc.styleId){
   const report=design.reviewStyle(trial.doc);
   if(!report.ok)throw Object.assign(Error('STYLE_DRIFT'),{code:'STYLE_DRIFT',parameterHint:'偏离选定风格，请保留关键配色、结构和文字层级，只调整要求的内容。'});
  }
  const masked=!trial.rights.model&&Object.keys(trial.doc.assets).length>0;
  ensure((masked||trial.rights.model)&&await x.may(x.c,'model',masked?{}:{asset:trial}),'VISION_DENIED');
  const draftId=id('trial'),buffer=masked?await layoutProof(trial.doc):await thumb(trial.image,1280);
  const signature=fingerprint(buffer);ensure(!x.rejected.has(signature),'REDESIGN_REQUIRED');
  x.pending={trial,draftId,signature,reason:args.reason,masked};
  const scope=masked?'灰框已替代照片，只评可见版式，不得判断原图内容或色彩，原图需人工复核。':'完整试稿';
  return {data:{draftId,queued:false,scope,next:'查看本次试稿图后单独调用 review_draft。未过审不得交付。',layers:trial.doc.layers.map(l=>[l.id,l.text,l.lock])},images:[{id:draftId,buffer,trial:true}]};
 }
const rubric={idea:25,impact:20,composition:15,typography:15,detail:10,brand:10,reach:5};
const evidence={type:'string',minLength:6,maxLength:240,pattern:'\\S{2,}'};
add('review_draft','只评刚看过的 draftId。创意 idea 25、冲击 impact 20、构图 composition 15、字排 typography 15、细节 detail 10、品牌 brand 10、传播 reach 5。observation 写图中具体视觉证据，weakness 指出最弱处与修改方向。硬伤 fatal 或总分低于85必须 redo，否则可 select。',{draftId:str,scores:{type:'object',properties:Object.fromEntries(Object.entries(rubric).map(([key,maximum])=>[key,{type:'integer',minimum:0,maximum}])),required:Object.keys(rubric),additionalProperties:false},observation:evidence,weakness:evidence,fatal:bool,decision:choices('select','redo')},['draftId','scores','observation','weakness','fatal','decision'],async(x,a)=>{
 const pending=x.pending;ensure(pending&&pending.draftId===a.draftId,'STALE');
 const {trial,signature,reason}=pending,total=Object.values(a.scores).reduce((sum,v)=>sum+v,0);
  if(total<85||a.fatal||a.decision==='redo'){
  x.rejected.add(signature);x.pending=null;
  if(x.styleChoice?.baseVersion&&x.styleChoice.styleId!=='free'){
   // A rejected switch has one more layout. Keep it outside the version graph,
   // and hand its actual pixels back to the reviewer under a new draft ID.
   x.styleStopped=true;
   if(x.rejected.size===1){
    const {baseVersion,styleId}=x.styleChoice;
    const base=await x.projects.load(x.c,baseVersion);
    const doc=design.applyStyle(trial.doc,styleId,{retry:true});
    verifyStyleCopy(base.doc,doc);
    const next=await draft(x,{doc,baseVersion,referenceIds:base.referenceIds,reason:'保留文案，重新排版'});
    x.styleStopped=false;
    Object.assign(next.data,{selected:false,total,weakness:a.weakness,next:'上一稿已淘汰。请针对指出的弱项，单独看图复核这份新排版，仍有硬伤或不足 85 分须退稿。'});
    return next;
   }
   return data({selected:false,total,weakness:a.weakness,next:'两版均未通过，停止出稿。'});
  }
  return data({selected:false,total,weakness:a.weakness,next:x.hasBase?'这张已淘汰。按弱项重做，局部修改仍以原版为基准，不能超出要求。':'首稿已淘汰，没有可修改的版本。请用 create_draft 提交完整新稿。'});
 }
 const saved=await trial.commit();const record=await x.projects.load(x.c,saved.version);
 const ref={id:record.previewId,title:reason,version:saved.version,source:'原创草稿'};
 x.parts.push({kind:'image',ref,buffer:await x.projects.asset(x.c,ref.id)});
 x.selected=saved.version;x.masked=pending.masked;x.pending=null;
 return {...data({...saved,selected:true,queued:true,total,layoutOnly:x.masked}),final:reason};
});
add('create_draft','试排可编辑海报，先看图再单独 review_draft。直接用layers实现你的视觉创意，不用选主题。'+design.guidance+' 标题用id title，日期用date。也可用 svg 字符串替换 layers，最多128 KiB，根设 width、height 或 viewBox="0 0 720 960"，仅绝对大写路径、基本几何、文字和本地渐变，不用脚本、实体、样式表、外链或图片。只有明确要色卡或快速预设才单给theme。reason为一句设计判断。',{layers:list(obj,512),svg:{type:'string',minLength:1,maxLength:131072},w:num,h:num,reason:str,referenceIds:list(str),title:str,school:str,subtitle:str,date:str,location:str,action:str,theme:choices('swatches','paper','orbit','garden'),palette:list(str),qrUrl:str,assetRef:str,dpi:num,bleed:num},['reason'],async(x,{reason,referenceIds=[],...spec})=>{
   const styleId=x.styleChoice?.styleId||x.keepStyle;
   if(styleId&&styleId!=='free'&&!spec.layers&&!spec.svg)spec.theme='paper';
   ensure(spec.layers||spec.theme||spec.svg,'NEED_LAYERS');
  if(spec.svg)ensure(!spec.layers&&Buffer.byteLength(spec.svg)<=131072,'INVALID_SVG');
 if(!x.c.project){x.c=await x.projects.start(x.c,spec.title||reason);x.changed=true;}
 for(const key of referenceIds){const r=x.candidates.get(key);ensure(r);await fetchImage(x,r);}
  const p=await x.projects.project(x.c),source=design.create(spec);
  const doc=styleId&&styleId!=='free'?design.applyStyle(source,styleId):source;
  if(x.styleChoice?.baseVersion){
   ensure(x.styleChoice.baseVersion===p.head,'STALE');
   const base=await x.projects.load(x.c,p.head);
   const copy=d=>d.layers.filter(l=>['text','qr'].includes(l.type)&&l.text).map(l=>l.text).sort();
   ensure(require('node:util').isDeepStrictEqual(copy(doc),copy(base.doc)),'COPY_DRIFT');
  }
  return draft(x,{doc,reason,referenceIds,baseVersion:p.head});
});
add('revise','局部修改后看图再单独 review_draft。ops示例 [{"op":"replaceText","layer":"date","value":"5月25日"}]，另有move(x,y)、setStyle(style)、copy(version,from)、replaceImage(assetRef)、hide或lock(value)。回退仅传restore原版本。',{baseVersion:str,ops:list(obj,512),restore:str,reason:str},['reason'],async(x,a)=>{
  const p=await x.projects.project(x.c);ensure(!a.restore!==!a.ops,'PARAMETERS');
  if(x.localEdit){
   const {targets,excluded,textOnly,literal,placement}=x.scope;
   ensure(a.ops&&(!a.baseVersion||a.baseVersion===p.head),'LAYER_ONLY');
   for(const op of a.ops){
    ensure(!['copy','lock'].includes(op.op)&&!excluded.has(op.layer)&&(!targets.size||targets.has(op.layer)),'LAYER_ONLY');
    if(textOnly)ensure(op.op==='replaceText'&&(literal===undefined||op.value===literal),'LAYER_ONLY');
    if(placement&&!x.colorOnly)ensure(op.op==='move','LAYER_ONLY');
   }
  }
  if(x.colorOnly){
   ensure(a.ops&&(!a.baseVersion||a.baseVersion===p.head),'COLOR_ONLY');
   const {doc}=await x.projects.load(x.c,p.head);
   for(const op of a.ops){
    const old=doc.layers.find(l=>l.id===op.layer)?.style;
    ensure(old&&op.op==='setStyle'&&op.style&&Object.keys(op.style).length,'COLOR_ONLY');
    for(const [key,value] of Object.entries(op.style)){
     if(['fill','stroke'].includes(key)){ensure(old[key]&&old[key]!=='none'&&value!=='none','COLOR_ONLY');continue;}
     ensure(['gradient','glow'].includes(key)&&old[key]&&value,'COLOR_ONLY');
     const field=key==='gradient'?'colors':'color';
     ensure(require('node:util').isDeepStrictEqual({...value,[field]:old[key][field]},old[key]),'COLOR_ONLY');
    }
   }
  }
  return draft(x,{...a,baseVersion:a.baseVersion||p.head});
});
add('proof','查看原稿、比较、发画布、标注、审稿签认、正式交付或预览无声分层动画。签认由真人完成。',{action:choices('preview','compare','editor','annotate','review','deliver','motion','rate'),version:str,other:str,annotations:list(obj),print:obj},['action'],async(x,a)=>{
 const c=x.c,p=await x.projects.project(c),v=a.version||p.head,{doc,previewId}=await x.projects.load(c,v);
 if(a.action==='editor'){x.parts.push({kind:'text',text:await x.canvas(c,v)});return data({queued:true,privateHandoff:!c.privateChat});}
 if(a.action==='review'||a.action==='rate'){
  const review=a.action==='review'?await x.projects.review(c,v,a.print):null;
   x.parts.push({kind:'image',buffer:await x.projects.asset(c,previewId),ref:{id:previewId,version:v,title:'待核稿'}},{kind:'card',previewVersion:v,card:await x.actions.issue(c,{type:a.action,version:v})});return data({review,queued:true});}
 if(a.action==='deliver')x.parts.push(...await x.projects.deliver(c,v));
 if(a.action==='motion')x.parts.push({kind:'file',buffer:await design.animate(doc,x.projects.opts(c,{draft:true})),name:'动效预览.mp4',version:v});
  if(a.action==='annotate'){ensure(a.annotations);const comments=a.annotations.map(({box,layer,text})=>({version:v,layer,rect:box,text}));const buffer=await design.render(doc,x.projects.opts(c,{draft:true,annotations:a.annotations}));const saved=await x.projects.save(c,{baseVersion:v,comments,reason:'飞书标注'});if(c.team)ensure(!saved.conflict,'STALE');x.parts.push({kind:'image',buffer,version:v});}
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
