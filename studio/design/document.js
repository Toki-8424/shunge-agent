'use strict';
const {compilePath}=require('./vector');
const styles=['fill','fontSize','weight','align','radius','font','spacing','valign','lineHeight','opacity','stroke','strokeWidth','gradient','blur','glow','mask','texture'];
const MAX_LAYERS=512;

const THEMES = {
  paper:['#F8F2E4','#123D48','#E6502F','#579797','#FFE1A2'],
  orbit:['#0A1333','#F1F3FF','#BFFA57','#6374FE','#9DE4FD'],
  garden:['#FAF8EC','#174F3F','#FF805A','#7DB57D','#FFDA69'],
  swatches:['#FEF3E0','#173242','#D44834','#76AD9A','#FFCB67']
};
const PREFIX=/^[a-zA-Z0-9_-][a-zA-Z0-9_.:-]{0,159}$/;
const HEX=/^#[a-f0-9]{6}$/i;
const number=(x,min,max)=>Number.isFinite(x)&&x>=min&&x<=max;
const id=s=>typeof s==='string' && PREFIX.test(s) && !Object.hasOwn(Object.prototype,s) && !s.includes('..');
const color=s=>typeof s==='string' && HEX.test(s);
const obj=o=>o && typeof o==='object'&&!Array.isArray(o)&&Object.getPrototypeOf(o)===Object.prototype;
function check(condition,msg,code='INVALID') {
  if (!condition) throw Object.assign(new Error(msg),{code});
}
function exact(o,keys){check(obj(o)&&Object.keys(o).every(k=>keys.includes(k)),'不支持的字段');}
function validate(doc) {
  exact(doc,['schema','canvas','theme','palette','layers','assets','fonts','styleId']);
  if(Object.hasOwn(doc,'styleId'))check(typeof doc.styleId==='string'&&Object.hasOwn(require('../style-catalog').catalog,doc.styleId),'未知风格');
  check(doc.schema===1 && typeof doc.theme==='string'&&Object.hasOwn(THEMES,doc.theme),'主档版本或主题不支持');
  check(Array.isArray(doc.palette)&&doc.palette.length>=2&&doc.palette.length<=8&&doc.palette.every(color),'色板应为 2 至 8 个六位十六进制色值');
  exact(doc.canvas,['w','h','dpi','unit','colorSpace','bleed']);
  const {w,h,unit,colorSpace,dpi,bleed}=doc.canvas;
  check([w,h].every(v=>Number.isInteger(v)&&number(v,128,8192))&&w*h<=24e6&&unit==='px'&&colorSpace==='sRGB'&&number(dpi,36,1200)&&number(bleed,0,Math.min(w,h)/4),'画布尺寸、单位或色彩空间不受支持');
  check(Array.isArray(doc.layers)&&doc.layers.length>0&&doc.layers.length<=MAX_LAYERS,'图层数量不正确');
  const names=new Map(),refs=new Set();
  let particles=0,filterArea=0;
  for(const l of doc.layers){
    exact(l,['id','type','box','style','text','assetRef','crop','z','rotation','hidden','lock','sourceVersion','parent','d']);
    check(id(l.id)&&!names.has(l.id),'图层编号重复或不合法');names.set(l.id,l);
    check(['text','image','art','qr','rect','path'].includes(l.type)&&typeof l.hidden==='boolean'&&typeof l.lock==='boolean','图层类型或状态不正确');
    check(number(l.z,-1e6,1e6)&&number(l.rotation,-360,360),'图层顺序或旋转角无效');
    check(l.parent===undefined||id(l.parent),'上级图层无效');
    if(l.sourceVersion!=null)check(id(l.sourceVersion),'来源版本无效');
    exact(l.box,['x','y','w','h']); const b=l.box;
    check(number(b.x,0,w)&&number(b.y,0,h)&&number(b.w,1,w)&&number(b.h,1,h)&&b.x+b.w<=w+.001&&b.y+b.h<=h+.001,'图层越过画布边界');
    exact(l.style,styles);const s=l.style;
    check((color(s.fill)||l.type==='path'&&s.fill==='none'&&color(s.stroke))&&number(s.radius??0,0,8192)&&number(s.spacing??0,-4,200),'颜色或圆角不正确');
    check(number(s.opacity??1,0,1)&&number(s.lineHeight??1.13,1,2.5)&&['top','center','bottom'].includes(s.valign??'center'),'透明度、行高或对齐方式无效');
    check(l.type==='path'?compilePath(l.d):l.d===undefined,'路径仅允许绝对坐标 MLHVCSQTAZ 和有效数字');
    if(s.stroke!==undefined||s.strokeWidth!==undefined)check(['path','rect'].includes(l.type)&&color(s.stroke)&&number(s.strokeWidth??1,.1,l.type==='rect'?Math.min(b.w,b.h):500),'描边无效');
    const drawable=['rect','path','text'].includes(l.type);
    if(s.blur!=null)check(drawable&&number(s.blur,0,64),'模糊半径无效');
    if(s.glow!=null){
      const g=s.glow;exact(g,['color','blur','opacity']);
      check(drawable&&color(g.color)&&number(g.blur,.1,64)&&number(g.opacity??1,0,1),'发光参数无效');
    }
    if(s.blur||s.glow){
      filterArea+=b.w*b.h*((s.blur?1:0)+(s.glow?1:0));
      check(filterArea<=96e6,'滤镜总面积过大');
    }
    if(s.mask!=null){
      exact(s.mask,['d','invert']);
      check(['rect','path'].includes(l.type)&&compilePath(s.mask.d)&&typeof (s.mask.invert??false)==='boolean','遮罩路径或反选参数无效');
    }
    if(s.texture!=null){
      const t=s.texture;exact(t,['type','seed','count','size']);
      const {seed=1,count=300,size=1}=t;
      check(l.type==='rect'&&['stars','grain'].includes(t.type)&&Number.isInteger(seed)&&number(seed,0,2147483647)&&Number.isInteger(count)&&number(count,1,5000)&&number(size,.1,32),'纹理参数无效');
      particles+=count;check(particles<=20000,'整稿纹理数量超过 20000');
    }
    if(s.gradient!=null){
      const g=s.gradient;exact(g,['type','colors','angle','cx','cy','r','alphas']);
      check(drawable&&!s.texture&&['linear','radial'].includes(g.type)&&Array.isArray(g.colors)&&g.colors.length>=2&&g.colors.length<=8&&g.colors.every(color),'渐变颜色或类型无效，纹理请另放一层');
      check(number(g.angle??0,-360,360)&&number(g.cx??.5,0,1)&&number(g.cy??.5,0,1)&&number(g.r??.5,.01,2),'渐变参数无效');
      check(g.alphas===undefined||Array.isArray(g.alphas)&&g.alphas.length===g.colors.length&&g.alphas.every(a=>number(a,0,1)),'渐变透明度无效');
    }
    if(l.type==='text'){
      check(typeof l.text==='string'&&l.text.length<=4000&&!/[\p{Cc}]/u.test(l.text.replace(/[\n\t\r]/g,'')),'文字无效或过长');
      check(number(s.fontSize,6,1500)&&number(s.weight??500,100,900)&&['left','center','right'].includes(s.align??'left')&&['sans','serif'].includes(s.font??'sans'),'文字样式无效');
    }else if(l.type==='qr'){
      check(typeof l.text==='string'&&l.text.length<800&&URL.canParse(l.text)&&new URL(l.text).protocol==='https:'&&!new URL(l.text).username&&!new URL(l.text).password,'二维码必须使用有效的 HTTPS 目标');
    }else check(l.text===undefined,'非文字图层不接受文本');
    if(l.type==='image'){
      check(id(l.assetRef)&&['cover','contain'].includes(l.crop??'cover'),'素材编号或裁切方式无效');refs.add(l.assetRef);
    }else check(l.assetRef===undefined,'非法素材引用');
  }
  for(const l of doc.layers){if(!l.parent)continue;let cur=l;const seen=new Set();while(cur.parent){check(names.has(cur.parent)&&!seen.has(cur.id),'父级关系错误');seen.add(cur.id);cur=names.get(cur.parent);}}
  check(refs.size<=100,'每稿最多 100 个不同素材');
  check(obj(doc.assets)&&Object.keys(doc.assets).length===refs.size&&[...refs].every(k=>doc.assets[k]===true),'素材表与图层不一致');
  check(Array.isArray(doc.fonts)&&doc.fonts.length<=4&&doc.fonts.every(f=>['PingFang SC','Noto Sans CJK SC','Songti SC','Noto Serif CJK SC'].includes(f)),'未登记的字体');
  return doc;
}
function refresh(doc){
  doc.assets=Object.fromEntries(doc.layers.filter(l=>l.type==='image').map(l=>[l.assetRef,true]));
  doc.fonts=['PingFang SC','Noto Sans CJK SC'];
  if(doc.layers.some(l=>l.style?.font==='serif'))doc.fonts.push('Songti SC','Noto Serif CJK SC');
  return validate(doc);
}
function create(spec={}){
  check(obj(spec),'需要作品参数');
  if(spec.svg!==undefined)spec={...spec,...require('./import-svg').importSvg(spec)};
  const theme=spec.theme??'paper';check(typeof theme==='string'&&Object.hasOwn(THEMES,theme),'未知主题');
  const w=spec.w??1080,h=spec.h??(theme==='swatches'?810:1440);
  const palette=spec.palette??THEMES[theme];
  check(Array.isArray(palette)&&palette.length>=2&&palette.length<=8&&palette.every(color),'色板需提供 2 至 8 个六位色值');
  const doc={schema:1,canvas:{w,h,dpi:spec.dpi??144,bleed:spec.bleed??0,unit:'px',colorSpace:'sRGB'},theme,palette:[...palette],layers:[]};
  const add=(type,key,box,style={},input={})=>doc.layers.push({id:key,type,z:doc.layers.length,box,style,rotation:0,lock:false,hidden:false,...input});
  if(spec.layers!==undefined){
    check(Array.isArray(spec.layers)&&spec.layers.length<=MAX_LAYERS,'图层需为数组且不超过 512 层');
    for(const l of spec.layers)add(l.type,l.id,l.box,l.style,structuredClone(l));
    return refresh(doc);
  }
  const px=f=>Math.round(w*f),py=f=>Math.round(h*f);
  const box=(x,y,a,b)=>({x:px(x),y:py(y),w:px(x+a)-px(x),h:py(y+b)-py(y)});
  const sz=f=>Math.max(7,Math.round(f*Math.min(w/1080,h/1200)));
  const [bg,ink,accent]=[...doc.palette,...THEMES[theme].slice(palette.length)];
  const rect=(key,coords,fill,r=0)=>add('rect',key,box(...coords),{fill,radius:r});
  const text=(key,s,coords,size,weight,align='left',fill=ink,font='sans',spacing=0)=>add('text',key,box(...coords),{fill,fontSize:sz(size),weight,align,font,spacing},{text:s??''});
  rect('background',[0,0,1,1],theme==='swatches'?'#F7F7F1':bg);
  if(theme==='swatches'){
    text('title',spec.title||'配色参考',[.055,.055,.89,.12],54,600,'left','#242927');
    const n=palette.length, step=.90/n;
    palette.forEach((tone,i)=>{
      const x=.05+step*i;
      rect('swatch'+i,[x,.23,step-.005,.56],tone,sz(10));
      text('hex'+i,tone.toUpperCase(),[x,.81,step-.005,.1],Math.min(31,190/n),500,'center','#242927');
    });
    return refresh(doc);
  }
  const center=theme==='garden', orbit=theme==='orbit';
  rect('rule',[.064,.082,.872,Math.max(1/h,.002)],ink);
  rect('dot',[.064,.035,.024,.018],accent,sz(16));
  text('school',spec.school,[.107,.021,.828,.048],30,600,'left',ink,'sans',1);
  const heroBox=box(0,.339,1,.431);
  add(spec.assetRef?'image':'art','hero',heroBox,{fill:bg},spec.assetRef?{assetRef:spec.assetRef,crop:'cover'}:{});
  text('title',spec.title,[.059,.094,.883,.171],111,700,center?'center':'left',ink,theme==='paper'?'serif':'sans',1);
  text('subtitle',spec.subtitle,[.064,.267,.872,.058],39,500,center?'center':'left',ink);
  const qr=!!spec.qrUrl;
  const ctaColor=orbit?'#0A1333':'#FFFFFF';
  const band=orbit?accent:ink;
  rect('footer',[0,.77,1,.23],band);
  const contentW=qr?.645:.872;
  text('date',spec.date??spec.time,[.064,.79,contentW,.071],60,650,'left',ctaColor);
  text('location',spec.location??spec.platform,[.064,.863,contentW,.043],33,500,'left',ctaColor);
  text('action',spec.action,[.064,.919,contentW,.052],37,650,'left',ctaColor);
  if(qr){const size=Math.round(Math.min(.212*w,.174*h));add('qr','qr',{x:px(.94)-size,y:py(.885)-Math.floor(size/2),w:size,h:size},{fill:'#FFFFFF'},{text:spec.qrUrl});}
  return refresh(doc);
}
function inherited(doc,layer,flag,byId){
  const seen=new Set();
  while(layer.parent){
    check(!seen.has(layer.id),'父级关系错误');seen.add(layer.id);
    layer=byId?byId.get(layer.parent):doc.layers.find(p=>p.id===layer.parent);check(layer,'上级图层不存在');
    if(layer[flag])return true;
  }
  return false;
}
function visible(doc,layer,byId){return !layer.hidden&&!inherited(doc,layer,'hidden',byId);}
function patch(doc,ops,opts={}){
  validate(doc);check(Array.isArray(ops)&&ops.length>0&&ops.length<=MAX_LAYERS,'修改列表无效');
  const copy=structuredClone(doc);
  for(const op of structuredClone(ops)){
    const i=copy.layers.findIndex(l=>l.id===op.layer);check(i>=0,'图层不存在');const l=copy.layers[i];
    check(!inherited(copy,l,'lock'),'上级图层已锁定','LOCKED');
    if(l.lock&&!(op.op==='lock'&&op.value===false&&opts.allowUnlock===true))check(false,'图层已锁定','LOCKED');
    switch(op.op){
      case 'move': Object.assign(l.box,{x:op.x,y:op.y});break;
      case 'resize': Object.assign(l.box,{w:op.w,h:op.h});break;
      case 'setBox': l.box=structuredClone(op.box);break;
      case 'replaceText': check(l.type==='text','请选择文字层');l.text=op.value;break;
      case 'setStyle': exact(op.style,styles);l.style={...l.style,...op.style};break;
      case 'setPath': check(l.type==='path','请选择路径层');l.d=op.d;break;
      case 'replaceImage': check(['art','image'].includes(l.type),'请选择图片层');l.type='image';l.assetRef=op.assetRef;l.crop=op.crop??l.crop??'cover';break;
      case 'lock': l.lock=op.value;break;
      case 'hide': l.hidden=op.value;break;
      case 'copy': {
        check(id(op.version)&&opts.versions&&Object.hasOwn(opts.versions,op.version),'无可访问来源版本','STALE');
        const source=validate(opts.versions[op.version]).layers.find(x=>x.id===(op.from??op.layer));
        check(source,'来源图层缺失');check(!source.lock&&!inherited(opts.versions[op.version],source,'lock'),'来源已锁定','LOCKED');
        const next=structuredClone(source);delete next.parent;if(l.parent)next.parent=l.parent;
        copy.layers[i]={...next,id:l.id,z:l.z,sourceVersion:op.version};break;
      }
      default:check(false,'不支持的修改操作');
    }
  }
  return refresh(copy);
}
module.exports={create,patch,validate,check,THEMES,number,visible};
