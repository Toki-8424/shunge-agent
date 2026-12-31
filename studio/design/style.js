'use strict';
const {validate,check,visible,create}=require('./document');

// Design coordinates are percentages. Stroke widths are relative to the short edge.
function drawing({w,h}){
  const layers=[],unit=Math.min(w,h)/1000,wide=w/h>1.15;
  const box=([x,y,a,b])=>({x:x*w/100,y:y*h/100,w:a*w/100,h:b*h/100});
  function add(type,id,coords,fill,style={},fields={}){
    layers.push({type,id:'sg.'+id,box:box(coords),style:{fill,...style},...fields});
  }
  const rect=(...args)=>add('rect',...args);
  const path=(id,coords,d,fill,style)=>add('path',id,coords,fill,style,{d});
  const line=(id,coords,d,stroke,width,opacity=1,fx={})=>path(id,coords,d,'none',{
    stroke,strokeWidth:Math.max(.1,width*unit),opacity,...fx});
  function light(id,coords,color,opacity=1){
    rect(id,coords,color,{gradient:{type:'radial',colors:[color,color,color],alphas:[opacity,opacity*.36,0]}});
  }
  return {layers,wide,unit,box,rect,path,line,light};
}
const full=[0,0,100,100],white='#FFFFFF';
const linear=(angle,colors,alphas)=>({gradient:{type:'linear',angle,colors,...(alphas?{alphas}:{})}});

// Short, asymmetric highlights fan out as they approach the viewer.
function sea({wide,unit,path,line,rect,light},p,alt){
  const horizon=alt?(wide?62:59):(wide?70:65),foot=alt?(wide?61:51):(wide?46:24);
  const water=[0,horizon,100,100-horizon];
  rect('sky',[0,0,100,horizon+1],p.background,linear(90,[p.background,p.primary,'#0452CD',p.secondary,'#BCEEFF']));
  light('violet',[35,horizon-27,65,51],'#CB8AFF',.86);
  rect('sea',water,p.primary,linear(90,['#668DFF','#164CCA','#022E9F','#032679']));
  rect('haze',[0,horizon-2,100,7],p.accent,linear(90,[p.accent,white,p.accent],[0,.26,0]));
  let seed=31271;
  const rand=()=>((seed=seed*16807%2147483647)/2147483647);
  for(let i=0;i<36;i++){
    let d='';
    for(let j=0;j<27;j++){
      const t=(i+rand()*4)/40,x=rand()*115-15,y=t*t*100,a=(1+rand()*16)*(.4+t),b=(.3+rand()*2.4)*(.35+t*t);
      d+=`M${x} ${y} Q${x+a*.6} ${y-b} ${x+a} ${y} Q${x+a*.45} ${y+b*.55} ${x} ${y}Z`;
    }
    path('ripple'+i,water,d.replace(/\d+\.\d+/g,n=>Number(n).toFixed(2)),i%3===1?'#001871':p.accent,{opacity:(.15+rand()*.42)*(1-i/100)});
  }
  const base=horizon+7,arc=alt?`M${foot} ${base} C${foot+1} 42 82 ${wide?12:45} 104 ${wide?9:41}`:
    `M${foot} ${base} C${foot+1} ${horizon-19} 70 ${wide?20:36} 104 ${wide?26:42}`;
  path('dome',full,arc+` V${horizon} H${foot}Z`,p.secondary,linear(104,[p.accent,p.secondary,'#8A74FF'],[.08,.22,.38]));
  line('halo',full,arc,'#AEF4FF',12,.78,{blur:Math.min(64,unit*7)});
  line('arc',full,arc,white,2.2,.94,{glow:{color:white,blur:Math.min(64,unit*2.5)}});
  light('flare',[foot-19,base-9,38,18],'#D5FFFF',.96);
  light('wake',[foot-8,horizon,16,100-horizon],p.accent,.75);
  for(let i=0;i<9;i++){
    let d='';
    for(let j=0;j<14;j++){
      const x=foot+(rand()-.5)*8,y=14+rand()*86,a=rand()*6;
      d+=`M${x-a} ${y} Q${x} ${y-.7} ${x+a} ${y+.1} Q${x} ${y+.6} ${x-a} ${y}Z`;
    }
    path('glint'+i,water,d.replace(/\d+\.\d+/g,n=>Number(n).toFixed(2)),white,{opacity:.12+rand()*.3});
  }
  rect('depth',water,p.background,linear(90,['#001C7E','#001871','#001871','#001871'],[0,.45,.68,.66]));
  if(wide)rect('shade',[0,0,72,horizon],'#002891',{gradient:{type:'radial',cx:.39,cy:.51,r:.49,
    colors:['#001D72','#001D72','#001D72','#001D72'],alphas:[.44,.43,.39,0]}});
  if(alt)rect('deepSky',[0,0,100,57],p.background,linear(90,[p.background,p.background,p.background,p.background,p.background],[.16,.25,.41,.51,0]));
  line('chevrons',wide?[6,39,5,2]:[8,32,9,1.4],'M1 5 L16 50 L1 95 M28 5 L43 50 L28 95 M55 5 L70 50 L55 95 M82 5 L97 50 L82 95',white,1.7);
}

function waves({rect,path,line,unit,light,wide},p,alt,reflow){
  rect('indigo',full,p.background,linear(126,[p.primary,p.background,'#092BB7','#481DC2']));
  for(let i=0;i<4;i++){
    const x=18+i*26;
    path('fold'+i,full,`M${x} 0 H${x+24} L${x-11} 85 H${x-35}Z`,p.secondary,linear(24,[p.accent,p.primary,'#3514DB'],[.09,0,.42]));
  }
  light('ultraviolet',wide?[57,4,43,72]:[0,0,49,60],'#851EFF',.49);
  if(!wide&&!reflow){
    path('cap',full,'M0 0 H100 V2 C58 0 29 4 0 15Z',p.secondary,linear(25,[p.secondary,'#B4DEFF',p.primary]));
    path('capFold',full,'M0 0 H54 L0 15Z',p.primary,linear(85,[p.primary,'#628BDF']));
    light('capLight',[1,8,22,5],p.accent,.61);
  }
  const ridge=reflow?'M-2 65 C40 30 68 79 102 47':'M-2 46 C30 71 78 81 102 31';
  const crest=reflow?'M-2 53 C41 42 52 83 102 69':'M-2 76 C36 78 68 44 102 48';
  path('swell',full,ridge+' V102 H-2Z',p.primary,linear(28,[p.primary,p.secondary,'#AFD4FF','#5841ED']));
  path('silk',full,'M-2 42 C38 72 77 78 102 29 C76 84 29 73 -2 50Z',p.accent,linear(0,[p.secondary,p.primary,p.accent],[.16,.45,.95]));
  if(reflow)path('counter',full,'M-2 54 C46 42 72 62 102 41 V82 H0Z',p.accent,linear(158,[p.primary,'#9EBDFF',white],[.18,.7,.9]));
  else path('blade',full,'M-2 76 C30 75 69 47 102 38 L102 57 L0 98Z',p.accent,linear(18,[p.primary,'#A4C8FF',white],[.15,.63,.95]));
  path('crest',full,crest+' V102 H-2Z',p.background,linear(74,[p.secondary,p.primary,p.background,'#111399']));
  line('rim',full,crest,p.accent,2,.8,{glow:{color:p.accent,blur:Math.min(64,unit*5)}});
  light('crossing',reflow?[10,47,44,16]:[33,51,44,16],p.accent,.83);
  light('spark',reflow?[22,52,19,5]:[46,56,19,5],white,.9);
  if(!alt)return;
  const field=wide?[49,5,50,74]:[19,39,79,36];
  for(let i=0;i<5;i++){
    const x=61+i*7,y=[29,14,25,3,19][i];
    const d=`M${-8+i*12} 96 C${x-20} ${91+i*2} ${x-14} ${y+41} ${x} ${y+4}`;
    line('beam'+i,field,d,p.accent,5,.6,{blur:Math.min(64,unit*3)});
    line('rise'+i,field,d,i%2?p.accent:white,i%2?3:1.5,.88);
    path('tip'+i,field,`M${x+1} ${y} L${x+.6} ${y+6} L${x-2.4} ${y+5}Z`,p.accent);
  }
  rect('spray',[0,57,100,20],p.accent,{opacity:.54,texture:{type:'grain',count:1950,size:unit*1.9,seed:35}});
}

function book({rect,path,line,wide},p,alt){
  rect('paper',full,p.background);
  const page='M0 0 H100 V55 Q69 74 0 58Z';
  path('chapter',full,page,p.primary,linear(4,['#143D82',p.primary,'#236FB2']));
  // Two vanishing points on a common horizon. Recessed floors and curtain walls.
  const area=alt?(wide?[0,3,43,68]:[0,38,73,31]):(wide?[53,5,47,66]:[24,38,76,31]);
  const towers=alt?[[20,3,20,24],[49,28,20,24],[13,33,13,18],[71,54,35,27]]:
    [[48,17,27,18],[78,4,26,22],[28,41,22,25],[67,30,28,22]];
  for(const [i,[x,y,left,right]] of towers.entries()){
    const roof=`M${x-left} ${y+16} L${x} ${y} L${x+right} ${y+10}`;
    path('tower'+i,area,roof+` V95 H${x-left}Z`,p.primary,{opacity:.71});
    line('cornice'+i,area,roof,white,1.4,.36);
    let mesh='';
    for(let k=0;k<=10;k++){
      const u=k/10,v=y+(95-y)*u;
      mesh+=`M${x-left} ${v+16*(1-u)} L${x} ${v} L${x+right} ${v+10*(1-u)} M${x-left*u} ${y+16*u}V95 M${x+right*u} ${y+10*u}V95 `;
    }
    line('facade'+i,area,mesh,'#CCF0FF',.85,.34);
  }
  path('pageBase',full,'M0 58 Q69 74 100 55 V100 H0Z',p.background);
  path('leaf',full,'M0 58 Q69 74 100 55 V57 Q69 78 0 60Z',p.secondary,linear(0,[p.secondary,'#C6EDFF','#39B9EE']));
  path('edge',full,'M0 58 Q69 74 100 55 V56 Q69 75 0 59Z',white);
  line('binding',full,'M5 71 V94',p.secondary,5);
  if(alt)line('goldRight',full,'M85 11 H93',p.accent,3);
  else line('gold',full,'M7 11 H15',p.accent,3);
}

const tech=/增长|科技|智能|创新|技术|数字化|\bAI\b/i;
const report=/成果|报告|总结|汇报|论坛|大会|发布|毕业|年会/;
const presets={
  s1:{draw:sea,marker:'sg.deepSky',key:['sky','sea','arc','halo','wake','ripple8','ripple24']},
  s2:{draw:waves,marker:'sg.tip0',key:['indigo','swell','crest','rim','crossing']},
  s3:{draw:book,marker:'sg.goldRight',key:['chapter','paper','leaf','facade1','binding']}
};
function compose(source,styleId,retry=false){
  const p=require('../style-catalog').catalog[styleId].palette;
  const g=drawing(source.canvas),{layers,wide,box}=g,{w,h}=source.canvas;
  const {draw,marker}=presets[styleId],paper=draw===book,ocean=draw===sea;
  const data=source.layers.filter(l=>['text','image','qr'].includes(l.type));
  const copy=data.filter(l=>l.type==='text');
  // During review derive the variant from the existing drawing, even after a text edit.
  const current=source.styleId===styleId?source.layers.some(l=>l.id===marker):
    copy.some(l=>visible(source,l)&&(tech.test(l.text)||(draw!==waves&&report.test(l.text))));
  const reflow=draw===waves&&((source.styleId===styleId&&source.layers.some(l=>l.id==='sg.counter'))!==retry);
  const alt=retry&&draw!==waves?!current:current;
  draw(g,p,alt,reflow);
  const reserved=new Set(layers.map(l=>l.id));
  check(!data.some(l=>reserved.has(l.id)),'内容图层与风格图层重名，请先调整编号');
  const text=id=>copy.find(l=>l.id===id);
  const title=text('title')??copy.filter(l=>visible(source,l)&&l.text.trim()).sort((a,b)=>b.style.fontSize-a.style.fontSize)[0];
  function place(l,coords,size,weight,fill=white,align='left',font='sans',spacing=0){
    if(!l||layers.some(item=>item.id===l.id))return;
    const target=box(coords);
    const em=Array.from(l.text).reduce((sum,c)=>sum+(/[0-9]/.test(c)?.67:/[ :./-]/.test(c)?.38:1),0);
    const lines=l===title&&em>12?2:1;
    const limit=Math.floor((target.w-2)/Math.max(1,Math.ceil(em/lines)));
    const fontSize=Math.max(6,Math.min(1500,Math.round(w*size/100),Math.floor(target.h/1.16),
      (l===title||l.id==='date')&&l.text?Math.max(w*.026,limit):1500));
    layers.push({...l,box:target,rotation:0,style:{fill,fontSize,weight,font,spacing:spacing*g.unit,align}});
  }
  const centered=draw===waves&&(wide===reflow);
  const right=paper&&alt,align=centered?'center':right?'right':'left';
  place(title,wide?[right?43:6,15,50,22]:[7,centered?13:11,86,centered?18:20],wide?6:10.8,paper?700:ocean?550:800,white,align,paper?'serif':'sans');
  place(text('school'),wide?[right?43:7,4,right?50:60,6]:[7,centered?8:4,86,5],wide?2.5:3.6,600,white,align,'sans',1.8);
  place(text('subtitle'),wide?[right?45:6,ocean?42:37,48,7]:[7,ocean?34:31,86,6],wide?2.7:4,500,white,align);
  const codes=data.filter(l=>l.type==='qr'),images=data.filter(l=>l.type==='image');
  const qrSize=Math.min(w*.19,h*(paper?.23:.174));
  codes.forEach((l,i)=>layers.push({...l,rotation:0,box:{x:.94*w-(i+1)*qrSize,y:(paper?.82:.866)*h-qrSize/2,w:qrSize,h:qrSize}}));
  const end=94-codes.length*100*qrSize/w-(codes.length?3:0);
  const ink=paper?p.text:white;
  if(wide){
    const split=paper?48:43;
    const details=['location','action'].some(id=>text(id)?.text.trim());
    place(text('date'),[7,paper?70:81,details?split-9:end-7,paper?24:14],paper?6.5:4.2,650,paper?p.primary:white,'left',paper?'serif':'sans');
    place(text('location'),[split,paper?73:81,end-split,7],2.65,500,ink);
    place(text('action'),[split,paper?83:89,end-split,7],2.65,650,paper?p.primary:white);
  }else{
    const x=paper?8:7;
    place(text('date'),[x,paper?69:79,end-x,paper?12:7],paper?11:7,650,paper?p.primary:white,'left',paper?'serif':'sans');
    place(text('location'),[x,paper?82:86,end-x,5],3.6,500,ink);
    place(text('action'),[x,paper?89:92,end-x,5],3.6,650,paper?p.primary:white);
  }
  const extra=copy.filter(l=>!layers.some(item=>item.id===l.id));
  extra.forEach((l,i)=>place(l,[right&&wide?57:7,(wide?50:40)+i*5,wide?36:55,5],3,550));
  images.forEach((l,i)=>{
    const [x,y,a,b]=wide?[right?5:70,8,25,28]:[66,42,28,16];
    layers.push({...l,rotation:0,box:box([x+i*a/images.length,y,a/images.length,b])});
  });
  for(const l of layers){
    // Flatten group visibility before removing the previous decorative geometry.
    if(l.parent){l.hidden=!visible(source,l);delete l.parent;}
    delete l.z;
  }
  const {dpi,bleed}=source.canvas;
  return validate({...create({theme:source.theme,w,h,dpi,bleed,layers,palette:[p.background,p.text,p.primary,p.secondary,p.accent]}),styleId});
}

function applyStyle(doc,styleId,{retry=false}={}){
  validate(doc);
  check(typeof styleId==='string'&&Object.hasOwn(presets,styleId),'未知风格');
  check(typeof retry==='boolean','重排参数需为布尔值');
  if(doc.styleId===styleId&&!retry)return structuredClone(doc);
  check(!doc.layers.some(l=>l.lock),'图层已锁定，无法切换风格','LOCKED');
  return compose(doc,styleId,retry);
}

function reviewStyle(doc){
  const issues=[];
  try{
    validate(doc);
    if(!doc.styleId)return {ok:true,issues};
    const expected=compose(doc,doc.styleId),actual=new Map(doc.layers.map(l=>[l.id,l]));
    if(expected.palette.join()!==doc.palette.join())issues.push('风格色板已偏离');
    const {key}=presets[doc.styleId];
    for(const l of expected.layers){
      if(!key.includes(l.id.slice(3))&&l.id!=='title')continue;
      const cur=actual.get(l.id);
      if(!cur||!visible(doc,cur,actual)||cur.type!==l.type||(cur.style.opacity??1)<(l.style.opacity??1)*.5){issues.push(`风格关键层缺失或隐藏 ${l.id}`);continue;}
      const s=cur.style,t=l.style;
      if(s.fill!==t.fill||s.stroke!==t.stroke||JSON.stringify(s.gradient)!==JSON.stringify(t.gradient))issues.push(`风格配色偏离 ${l.id}`);
      if(cur.d!==l.d||s.font!==t.font||s.align!==t.align||s.fontSize<doc.canvas.w*.025||Object.keys(l.box).some(k=>Math.abs(cur.box[k]-l.box[k])>l.box[k==='x'?'w':k==='y'?'h':k]*.22))issues.push(`风格构图偏离 ${l.id}`);
    }
  }catch(error){issues.push(error.message);}
  return {ok:!issues.length,issues};
}
module.exports={applyStyle,reviewStyle};
