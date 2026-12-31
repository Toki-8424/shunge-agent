'use strict';

// Only the current request can select a mode. Input rows have already passed room,
// audience and retention checks. Keep source ids internal for the image resolver.
const design=/设计|海报|展板|易拉宝|邀请函|横幅|标志|logo|主视觉|画面|排版|构图|版式|配色|主色|色调|底色|背景|标题|文案|字号|字体|插画|留白|校徽|二维码|尺寸|竖版|横版|[红蓝黄紫橙绿黑白金粉灰]色|方案|物料|风格|[Aa][0-6]\b|\d+\s*[x×*]\s*\d+/i;
const events=/开放日|运动会|科技节|艺术节|读书节|毕业季|毕业典礼|校庆|招生|迎新|家长会|开学典礼|元旦|儿童节|中秋|新年|招聘|春游|夏令营|冬令营/g;
const correction=/更正|纠正|说错|写错|打错|改成|改为|改到|换成|改用|改[红绿蓝黄紫橙黑白金粉灰]|作废|撤回|撤销|收回|不算了|以.{1,16}为准|最终定|定稿|取消|不是.+是/;
const retract=/作废|撤回|撤销|收回|不算了|取消|不用了|不要了/;
const personRef=/(?<!其)[他她](?:刚才|刚刚|刚|之前|最初|原来|后来|随后|然后|后面|之后|最后|最终|现在|刚开始|一开始|接着|当时|先前|又|还|到底|说|提|讲|发|改|的|呢|怎么|想|[?？]|$)/;
const selfRef=/(?<!帮|给|替)我(?:刚才|刚刚|刚|之前|前面|最早|上面|后来|最后|当时|先前)?(?:说|提(?!取|炼)|发|补充|讲|给出)的?/;
const colorsByEvent=/(?:俩|两个|两场|两项|各个|这些|几个)活动.{0,10}(?:颜色|配色|色调|主色)/;
const bareRef=/(?:第[一二两三四五六七八九十\d]+个|那个|这个|另一个|上一位|前一个|后一个)(?:呢|啊|吗|怎么样|怎么说)?[?。!]*$/;
const extra=/补充|另外|再加|还要|也要|记得|同意|赞成|沿用|保留|加上|时间|地点|地址|日期|[上下]午|\d+[点月日]|\d+:\d+/;
const number='[一二两三四五六七八九十甲乙丙丁A-Da-d]|\\d{1,2}';
const ordinal=s=>Number(s)||({一:1,二:2,两:2,三:3,四:4,五:5,六:6,七:7,八:8,九:9,十:10,甲:1,乙:2,丙:3,丁:4,A:1,B:2,C:3,D:4})[s?.toUpperCase()];
const planRE=new RegExp(`(?:第(${number})(?:个|套|种|份)?(?:方案|方向|提案|思路|版本)|(?:方案|提案|方向)\\s*(${number})|([A-D甲乙丙丁])方案)`,'g');
const indexOfPlan=m=>ordinal(m[1]||m[2]||m[3]);
function planMarkers(text){
 const markers=[...text.matchAll(planRE)];
 if(markers.length)return markers;
 const inline=[...text.matchAll(/([甲乙丙丁A-D])(?=\s*(?:用|选|为|是|采用|走|做|以|[:：、]))/g)];
 return new Set(inline.map(indexOfPlan)).size>=2?inline:[];
}
const clean=s=>String(s||'').replace(/[\p{Cc}\p{Cf}]/gu,' ').trim();
const range='(?:(?:最近|过去|近|回溯)(?:\\d{1,4}|半|一|两|二|三|四|五|六|七|八|九|十|十二|二十四)个?(?:分钟|小时|天))?';
const modelCommand=new RegExp(`^授权模型整理群讨论[,:]?${range}[。!]?$`);
const imageCommand=new RegExp(`^(?:授权本图识别|授权模型看图)[,:]?${range}[,:]?(?:(?:上面|前面|刚才|最近)?的?(?:这|那|第[一二两三四五六七八九十]|第\\d{1,2})张(?:图|图片)?|比较[前这]两张(?:图|图片)?)?[。!]?$`);
function intent(text,parentId){
 const t=clean(text).normalize('NFKC').replace(/\s+/g,'');
 if(/(?:别|不要|不必|不用|禁止|不准|不许|不得|暂不|先不|不能|不想|不需要|不)(?:再|去|帮我|给我|进行|往前|直接|继续){0,3}(?:回溯|追溯|回看|翻查|查阅|查历史|翻历史|翻记录|读图|识别|提取图片|读取图片|识图|做OCR)/i.test(t))return {t,deny:true,mode:'local'};
 const model=/^总结群讨论[。!]?$/.test(t)||modelCommand.test(t);
 const vision=imageCommand.test(t);
 const ocr=/(?:图|照片|截图|这张|那张|第[一二两三四五六七八九十\d]+张)/.test(t)&&/(?:写(?:着|了|的|有)?(?:些|点|的|是)?(?:什么|啥|哪些|哪几个字)|(?:识别|提取|读|念|抄录|转写|转成|转为|看看).{0,14}(?:字|文案|文本)|(?:文字|字|文案|文本).{0,10}(?:读|念|识别|提取|抄|转写|是什么|是啥)|图转文字|OCR)/i.test(t);
 if(ocr&&/(?:不要|别|不许|禁止|不能|不用|不必|不准|不得|先不|不需要|不想|不允许).{0,14}(?:读|念|识别|看|提取|抄|OCR)|(?:转发|发给|传给|发到|帮他|帮她|代他|代她)/i.test(t))return {t,deny:true,mode:'local'};
 const plans=[...t.matchAll(planRE)].map(indexOfPlan);
 const photo=t.match(/第([一二两三四五六七八九十]|\d{1,2})张/);
 const picture=ocr||!!photo||/上[面边头]?(?:的)?(?:那|这)?张|前面那张|(?:刚才|之前|上面|前面|群里|刚发).{0,8}(?:图片|图像|照片|张图|的图)|(?:这|那)张图/.test(t);
 const noDraft=/(?:别|不要|不必|不用|不许|暂不|先不|不急着|不能)(?:再|直接|先|马上|给我)?(?:出|画|做|设计|生成|制作|改稿)|先说说|只(?:需|要)?(?:总结|整理|说明|分析|梳理|说说)/.test(t);
 const action=!noDraft&&/(?:生成|画|制作|做|出|设计|绘制|排)[一个张份套下版成新的]{0,6}(?:海报|稿|图|展板|邀请函|横幅|易拉宝)|出稿|出图|(?:做|画|设计|出)(?:一张|一版|一份)(?:吧|[。!！]|$)/.test(t);
 const context=/群聊|群内|群里|群消息|群讨论|大家|讨论|上面|上边|前面|刚才|方才|刚刚|先前|之前|上文|前文|上条|上一条|这段对话|聊天记录|刚发|刚说|哪位|谁说|谁提|回溯|最早|后来|最后定|刚提|刚聊|成员\d|最近|过去|小时前|分钟前|历史消息|授权模型看图|授权本图识别/.test(t);
 const ask=/总结|梳理|归纳|整理|回顾|回溯|复盘|提炼|概括|汇总|提取|捋|比较|对比|区别|差异|分歧|冲突|矛盾|意见|建议|说|提到|说法|谁|哪位|什么|怎么|哪些|几点|多少|结论|定了|结合|参考|按照|根据|按|沿用|照着|分析|看下|看看|解读|评价|点评|复述|找出|列出|改了|改成|要求|需求|共识|要点|内容|聊了|\?/.test(t);
 if(!parentId&&!model&&!vision&&!plans.length&&!picture&&!selfRef.test(t)&&!personRef.test(t)&&!colorsByEvent.test(t)&&!bareRef.test(t)&&!(context&&(action||ask||/回溯|授权模型看图|授权本图识别|那位老师/.test(t)))&&!/^(?:请|帮我)?(?:总结|梳理|归纳|回顾|整理)(?:一下|下)?(?:上面|刚才|前面|这段)?[吧。!！]?$/.test(t))return null;
 const deny=/(?:不要|不用|禁止|别|不许|不准|不)(?:再|去|把|用|参考|看|读取|总结|整理|结合|根据|按|调用|发送|外发|交给|发给|传给|取用|提取|分析|上传|调取|使用).{0,6}(?:群|讨论|聊天|上面|前面|模型|消息|记录|内容)|(?:不要|禁止|别|不用|不得|不许)(?:外发|上传|参考|读取|分享|发给模型|群聊|群讨论|讨论记录)|不授权|取消授权/.test(t);
 return {t,plans,photo:photo?ordinal(photo[1])||0:undefined,picture,deny,mode:deny?'local':model?'model':vision?'vision':ocr?'ocr':action?'draft':'local'};
}

// Segment unfamiliar event names locally. Use the same labels for questions and
// evidence, with explicit reply links taking priority over proximity.
const segmenter=new Intl.Segmenter('zh',{granularity:'word'});
function topics(text){
 const tags=new Set(text.match(events)||[]);
 for(const m of text.matchAll(/《([^》]{2,20})》/g))tags.add(m[1]);
 for(const m of text.matchAll(/计划|项目|比赛|音乐会|联欢会|展览|发布会|大赛|市集|嘉年华|论坛|讲座|晚会|活动/g)){
  const prefix=text.slice(Math.max(0,m.index-12),m.index);
  const prev=[...segmenter.segment(prefix)].at(-1);
  if(!prev?.isWordLike||prev.segment.length<2||/刚才|之前|上面|刚刚|最近|这次|那个|前面|这个|大家|哪个|关于|讨论|总结|时间|设计|海报|刚说|学校|本次/.test(prev.segment))continue;
  if(!tags.has(prev.segment))tags.add(prev.segment+m[0]);
 }
 return [...tags];
}
function cluster(rows){
 const groups=[],byId=new Map(),nodes=[];
 for(const row of rows){
  const text=clean(row.text),tags=topics(text);
  const quote=byId.get(row.parentId)||byId.get(row.rootId);
  const prev=nodes.at(-1),recent=prev&&row.time-prev.row.time<180000;
  const plans=planMarkers(text).map(indexOfPlan);
  let group=quote?.group;
  if(group&&tags.length&&group.tags.size&&!tags.some(t=>group.tags.has(t)))group=undefined;
  if(!group&&tags.length)group=groups.find(g=>tags.some(t=>g.tags.has(t)));
  if(!group&&!tags.length&&plans.length)group=groups.findLast(g=>plans.some(p=>g.plans.has(p)));
  const relevant=design.test(text)||row.imageKeys?.length||plans.length;
  if(!group&&!tags.length&&recent&&(relevant||extra.test(text)||correction.test(text)||text.match(clock))){
   const candidates=groups.filter(g=>(g.design||g.tags.size)&&row.time-g.last<180000).sort((a,b)=>b.last-a.last);
   const own=candidates.filter(g=>g.actors.has(row.actor));
   if(candidates.length===1)group=candidates[0];
   else if(own.length===1&&correction.test(text))group=own[0];
  }
  if(!group){group={tags:new Set(),plans:new Set(),actors:new Set(),design:false};groups.push(group);}
  group.actors.add(row.actor);
  tags.forEach(t=>group.tags.add(t));plans.forEach(p=>group.plans.add(p));
  group.last=row.time;group.design||=!!relevant;
  const node={row,group,text,quote,plans};nodes.push(node);if(row.id)byId.set(row.id,node);
 }
 return {nodes,byId};
}
function selectPlan(nodes,n){
 const explicit=nodes.filter(x=>x.plans.includes(n));
 if(explicit.length){
  if(new Set(explicit.map(x=>x.group)).size>1)return [];
  const selected=new Set(explicit);
  for(const x of nodes)if(!x.plans.length&&selected.has(x.quote))selected.add(x);
  return nodes.filter(x=>selected.has(x)).map(x=>{
   const markers=planMarkers(x.text);if(markers.length<2)return x;
   const text=markers.flatMap((m,i)=>indexOfPlan(m)===n?[x.text.slice(m.index,markers[i+1]?.index)]:[]).join(' ');
   return {...x,text,plans:[n],row:{...x.row,text}};
  });
 }
 if(nodes.some(x=>x.plans.length))return [];
 const candidates=nodes.filter(x=>/方案|提案|方向|思路/.test(x.text)&&!x.quote&&!extra.test(x.text)&&!correction.test(x.text));
 return candidates[n-1]?[candidates[n-1]]:[];
}
const clock=/((?:上午|下午|晚上|中午|早上)?(?:\d{1,2}|[零一二两三四五六七八九十]{1,3})(?:点(?:半|\d+分)?|[:：]\d\d))/g;
const color=/((?:深|浅|天|湖|海|藏|墨|明|亮|暖|冷|草|橘|柠檬|玫瑰|森林|薄荷|宝石|天空|海军)[蓝红黄紫橙绿黑白金粉灰]色?|[蓝红黄紫橙绿黑白金粉灰]色|[蓝红橙绿黑白金]白|蓝绿|红金|蓝金|橙蓝)/g;
const fields=[['配色',color],['尺寸',/(\d+\s*[x×*]\s*\d+|[Aa][0-6]\b)/g],['版式',/(竖版|横版)/g],['时间',clock],['日期',/(\d+月\d+[日号])/g]];
function summarize(nodes,time){
 const facts=new Map(),lines=[],overview=[],labels=new Map();
 // Only the selected evidence may contribute words to a local or draft summary.
 for(const {group,text} of nodes){
  if(!labels.has(group))labels.set(group,new Set());
  for(const tag of topics(text))labels.get(group).add(tag);
 }
 for(const x of nodes){
  const {row,group,text,quote}=x;
  const age=Math.max(0,Math.floor((time-row.time)/60000));
  const when=age?`${age} 分钟前`:'刚刚';
  const label=clean(row.speaker),reply=quote?` 回复${clean(quote.row.speaker)}`:'';
  const topic=[...labels.get(group)].slice(0,2).join('、');
  const changed=correction.test(text),withdrawn=retract.test(text)&&!/(?:改成|改用|改为|改到|换成)/.test(text),flags=[];
  if(quote&&nodes.includes(quote)&&row.actor!==quote.row.actor&&/^(?:我也?|我很)?(?:同意|赞成|支持|认可)[！!。,.， ]*$/.test(text))overview.push(`明确赞同 · ${label}赞同${quote.row.speaker}的「${Array.from(quote.text).slice(0,40).join('')}」`);
  if(/待定|未定|没定|待确认|还需确认|尚未确定|没敲定|未拍板/.test(text))overview.push(`待确认 · ${topic}${label}提到「${Array.from(text).slice(0,60).join('')}」`);
  if(!facts.has(group))facts.set(group,new Map());
  const slots=facts.get(group);
  // A correction replaces only the speaker's own position. Retraction never
  // revives an older proposal and never removes another participant's position.
  if(withdrawn&&!/[?？]/.test(text)){
   const named=fields.some(([,re])=>text.match(re));
   const previous=quote||nodes.slice(0,nodes.indexOf(x)).findLast(n=>n.group===group&&n.row.actor===row.actor);
   for(const slot of slots.values()){
    const own=slot.active.get(row.actor);
    if(!own||!(named?text.includes(own.value):own.source===previous))continue;
    slot.active.delete(row.actor);slot.withdrawn=true;
   }
   overview.push(`撤回待确认 · ${label}「${Array.from(text).slice(0,60).join('')}」`);
  }
  for(const [key,re] of fields){
   const matches=[...text.matchAll(re)];if(withdrawn||!matches.length||/[?？]|待定|未定|没定|待确认|不确定|不建议|不要|不赞成|不同意/.test(text))continue;
   if(matches.length>1&&!changed||x.plans.length>1)continue;
   const slot=key+':'+x.plans.join(','),value=matches.at(-1)[1];
    if(!slots.has(slot))slots.set(slot,{name:topic+(x.plans.length?'方案'+x.plans[0]:'')+key,active:new Map()});
    const {active}=slots.get(slot);
    if([...active.values()].some(m=>m.value!==value)&&!changed)flags.push(`${key}有不同说法，待确认`);
    active.delete(row.actor);active.set(row.actor,{value,label,changed,source:x});
  }
  const kind=withdrawn?'撤回说明':changed?'更正提议':flags.length?flags.join('、'):quote||extra.test(text)?'补充':'发言';
  const image=row.imageKeys?.length?`〔原消息含 ${row.imageKeys.length} 张图，本次仅整理文字〕`:'';
  const excerpt=Array.from(text).slice(0,100).join('');
  lines.push(`${topic?`【${topic}】`:''}${label}${reply} · ${when} · ${kind} · ${excerpt}${excerpt!==text?'…':''}${image}`);
 }
 for(const slots of facts.values())for(const {name,active,withdrawn} of slots.values()){
   const mentions=[...active.values()];
   if(!mentions.length){overview.push(`待确认 · ${name}提议已撤回`);continue;}
  const last=mentions.at(-1),speakers=new Set(mentions.map(m=>m.label));
  const different=new Set(mentions.map(m=>m.value)).size>1;
   if(different||withdrawn)overview.push(`分歧待确认 · ${name}仍有提议 ${mentions.map(m=>m.label+' '+m.value).join(' / ')}`);
  else if(!different&&speakers.size>1)overview.push(`一致提及 · ${[...speakers].join('、')}都提到${name} ${last.value}`);
  else overview.push(`${last.changed?'最新更正':'最新提及'} · ${name} ${last.value}（${last.label}）`);
 }
 return [...overview.slice(0,8),...lines].join('\n');
}
function resolveDiscussion({text,rows=[],actor,parentId,time=Date.now()}){
 const q=intent(text,parentId);if(!q)return null;
 const {t,mode}=q;
 const stop=clarify=>({mode:'local',rows:[],summary:'',clarify});
 if(q.deny)return {...stop('已跳过本群讨论，未把群消息交给模型。'),denied:true};
 if(mode==='ocr'&&(/(?<!第)(?:两|二|三|四|多|几|所有|全部|每|各)张(?:图|照片)|(?:所有|全部|这些|那些)(?:图|照片)/.test(t)||[...t.matchAll(/第[一二两三四五六七八九十\d]+张/g)].length>1))return stop('本地读字一次仅限单张图片，请引用自己的一张原图。');
 if(mode!=='model'&&/授权模型整理群讨论/.test(t))return stop('请单独发送「授权模型整理群讨论」，可附上回溯时长。');
 if(mode!=='vision'&&/授权模型看图|授权本图识别/.test(t))return stop('请引用原图，单独发送「授权本图识别」。');
 if(!parentId&&!personRef.test(t)&&bareRef.test(t)&&!q.plans.length&&!q.picture)return stop('你指哪一个？请说明是第几个方案、第几张图，或引用原消息。');
 const {nodes,byId}=cluster(rows.filter(r=>r.time<=time).sort((a,b)=>a.time-b.time));
 let chosen=nodes;
 if(parentId){
  const anchor=byId.get(parentId);if(!anchor)return stop('无法核实引用的消息，请重新引用本群可用的原消息。');
  const thread=new Set([anchor]);
  if(/相关|讨论|上下文|回复|补充|后来|后续/.test(t))for(const x of nodes)if(thread.has(x.quote))thread.add(x);
  chosen=nodes.filter(x=>thread.has(x)&&(!personRef.test(t)||x.row.actor===anchor.row.actor));
 }
 if(!chosen.length)return {mode,rows:[],summary:''};
 const exclude=new Set(),tags=[];
 for(const clause of t.split(/[。!?，,、；;]/)){
  const parts=clause.split(/(?:别把|排除|不要混入|不含|不要算|不要带|不看|不要提|忽略|不包括|不算|不要把)/);
  const positive=parts.shift();
  if(!colorsByEvent.test(positive))tags.push(...topics(positive));
  for(const part of parts)for(const tag of topics(part))exclude.add(tag);
 }
 if(exclude.size)chosen=chosen.filter(x=>![...exclude].some(tag=>x.group.tags.has(tag)));
 if(tags.length)chosen=chosen.filter(x=>tags.some(tag=>x.group.tags.has(tag)));
 if(!tags.length&&mode==='draft'&&chosen.some(x=>x.group.design))chosen=chosen.filter(x=>x.group.design);
 if(/设计|海报|视觉|排版|配色|文案|物料/.test(t)&&!parentId&&mode!=='draft'&&!q.picture)chosen=chosen.filter(x=>x.group.design);
 if(selfRef.test(t))chosen=chosen.filter(x=>x.row.actor===actor);
 const member=t.match(/成员(\d+)/);
 if(member)chosen=chosen.filter(x=>x.row.speaker==='成员'+member[1]);
 if(!parentId&&personRef.test(t)&&new Set(chosen.map(x=>x.row.actor)).size!==1)return stop('你指哪位成员？请引用那位成员的原消息，或说成员编号。');
 if(/(?:前面|上面|刚才|之前|刚刚)(?:说话的|发言的)?(?:那位|那个|那名)(?:老师|同事|成员|人)/.test(t)){
  const others=chosen.filter(x=>x.row.actor!==actor);
  if(new Set(others.map(x=>x.row.actor)).size!==1)return stop('你指哪位老师？请引用那位老师的原消息，或说成员编号。');
  chosen=others;
 }
 if(q.plans.length){
  const picked=q.plans.map(n=>selectPlan(chosen,n));
  if(picked.some(xs=>!xs.length))return stop('无法唯一确定这个方案，请引用对应的方案原文。');
  chosen=picked.flat().sort((a,b)=>a.row.time-b.row.time);
 }
 if(q.picture||mode==='vision'){
  const photos=chosen.flatMap(x=>(x.row.imageKeys||[]).map(key=>({x,key})));
  const compare=/比较[前这]两张/.test(t);
  if(compare&&(photos.length<2||t.includes('这两张')&&photos.length!==2))return stop('无法确定这两张图，请明确要比较的图片。');
   const picked=compare?photos.slice(0,2):q.photo!==undefined?photos.slice(q.photo-1,q.photo):photos.length===1?photos:[];
  if(!picked.length)return stop(photos.length?'有多张候选图或序号不符，请引用原图或说明第几张。':'没有找到可核实的图片，请引用本群的原图。');
  if(mode==='ocr'){
   if(!actor||picked.length!==1||picked[0].x.row.actor!==actor||/(?:他|她|别人|其他人|老师|同事|对方)(?:刚才|刚|之前)?发的/.test(t))return stop('本地读字仅限本人发的单张图片，请引用你自己的原图。');
   const {x,key}=picked[0];return {mode,rows:[{...x.row,imageKeys:[key]}],summary:''};
  }
  if(mode!=='vision')return stop('已定位到'+picked[0].x.row.speaker+'发的图片，尚未识别。请确认有权使用且不含隐私，再引用原图发送「授权本图识别」。');
  const selected=new Map();
  for(const {x,key} of picked){if(!selected.has(x))selected.set(x,[]);selected.get(x).push(key);}
  chosen=[...selected].map(([x,imageKeys])=>({...x,row:{...x.row,imageKeys}}));
 }
 if(colorsByEvent.test(t)){
  chosen=chosen.filter(x=>x.group.tags.size&&(x.text.match(color)||/配色|主色|色调|颜色/.test(x.text)));
  if(/俩|两个|两场|两项/.test(t)&&new Set(chosen.map(x=>x.group)).size!==2)return stop('你指哪两个活动？请说明活动名称或引用对应的配色消息。');
 }
 if(/几点|什么时间|什么时候/.test(t)){
  chosen=chosen.filter(x=>x.text.match(clock)||/\d+月\d+[日号]|待定|时间未定/.test(x.text)||retract.test(x.text));
  if(!chosen.length)return stop('这段讨论里还没有可核实的时间，请引用提到时间的消息。');
  if(!/过程|最初|原来|最早|一开始|变化|怎么改|变更|演变|之前和|分别|先后|原先|谁先/.test(t)){
   const current=new Map();
   for(const x of chosen){
    if(!current.has(x.group))current.set(x.group,new Map());
    const slots=current.get(x.group),values=x.text.match(clock);
    if(retract.test(x.text)&&!/(?:改到|改为|改成)/.test(x.text)){
     const own=slots.get(x.row.actor);
     if(own&&(values?.includes(own.value)||!values&&/时间|上条|刚才|前一条/.test(x.text)))slots.delete(x.row.actor);
     continue;
    }
    if(/[?？]/.test(x.text))continue;
    const value=values?.at(-1)||x.text.match(/\d+月\d+[日号]|待定|时间未定/)?.[0];
    if(value)slots.set(x.row.actor,{x,value});
   }
   const latest=[...current.values()].flatMap(slots=>[...slots.values()]);
   if(!latest.length)return stop('没有可核实的有效时间，请引用最新的时间安排。');
   if(latest.some(({x})=>!x.group.tags.size)&&current.size>1)return stop('有多条不同的时间安排，请指明活动或引用原消息。');
   chosen=latest.map(({x,value})=>{
    const topic=topics(x.text)[0]||tags.find(tag=>x.group.tags.has(tag))||'';
    const text=topic+(correction.test(x.text)?'更正为':'时间')+value;
    return {...x,text};
   });
  }
 }
 if(/最早|最开始|一开始|起初|最初/.test(t)&&!/后来|最后|变化|到现在|演变/.test(t))chosen=chosen.slice(0,1);
 if(/最后一条|最近一条|上一条|上条消息/.test(t))chosen=chosen.slice(-1);
 if(!chosen.length)return stop('没有找到能对应这次提问的讨论，请引用原消息或补充主题。');
 if(mode==='draft'&&new Set(chosen.map(x=>x.group).filter(g=>g.design&&g.tags.size)).size>1)return stop('涉及多个设计主题，请指定要出稿的活动或引用对应方案。');
 chosen=chosen.slice(mode==='local'?-32:-8);
 return {mode,rows:chosen.map(x=>x.row),summary:summarize(chosen,time)};
}
module.exports={resolveDiscussion};
