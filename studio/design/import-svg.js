'use strict';
// Parse a deliberately small drawing language. No XML/DOM loader and no markup
// from this input is ever inserted into the rendering page or the exported SVG.
const {compilePath}=require('./vector');
const MAX_BYTES=128*1024;
const shapes=['rect','circle','ellipse','path','line','polygon','polyline','text'];
const paint=['fill','stroke','stroke-width','opacity','filter'];
const fields={
  svg:['xmlns','width','height','viewBox'],g:[...paint,'transform'],defs:[],
  rect:[...paint,'x','y','width','height','rx','ry'],circle:[...paint,'cx','cy','r'],ellipse:[...paint,'cx','cy','rx','ry'],
  path:[...paint,'d'],line:[...paint,'x1','y1','x2','y2'],polygon:[...paint,'points'],polyline:[...paint,'points'],
  text:['x','y','font-size','font-weight','text-anchor','font-family','letter-spacing','fill','opacity','filter'],
  linearGradient:['x1','y1','x2','y2'],radialGradient:['cx','cy','r'],stop:['offset','stop-color','stop-opacity'],
  filter:[],feGaussianBlur:['stdDeviation'],feDropShadow:['stdDeviation','flood-color','flood-opacity','dx','dy']
};
const children={svg:['defs','g',...shapes],g:['g',...shapes],defs:['linearGradient','radialGradient','filter'],linearGradient:['stop'],radialGradient:['stop'],filter:['feGaussianBlur','feDropShadow']};
function expect(ok,why='元素、属性或结构不受支持'){
  if(!ok)throw Object.assign(new Error('SVG '+why),{code:'INVALID'});
}
function parse(input){
  expect(typeof input==='string'&&input.length<=MAX_BYTES&&Buffer.byteLength(input)<=MAX_BYTES,'最多 128 KiB');
  expect(!/[&\x00-\x08\x0B\x0C\x0E-\x1F]|<[!?]/.test(input),'不允许实体、声明或控制字符');
  const stack=[],ids=new Set();let pos=0,root,nodes=0;
  const attr=/\s+([a-zA-Z][a-zA-Z0-9-]*)\s*=\s*(?:"([^"<>]*)"|'([^'<>]*)')/y;
  while(pos<input.length){
    const parent=stack.at(-1);
    if(input[pos]!=='<'){
      const next=input.indexOf('<',pos),end=next<0?input.length:next,value=input.slice(pos,end);
      if(parent?.name==='text')parent.text+=value;else expect(!value.trim());
      pos=end;continue;
    }
    const end=input.indexOf('>',pos);expect(end>pos&&end-pos<=8192,'单个标签无效或过长');
    const raw=input.slice(pos+1,end);pos=end+1;
    if(raw.startsWith('/')){expect(parent&&raw.slice(1).trimEnd()===parent.name,'闭合标签不匹配');stack.pop();continue;}
    const name=/^[a-zA-Z]+/.exec(raw)?.[0];
    expect(Object.hasOwn(fields,name)&&(parent?children[parent.name]?.includes(name):!root&&name==='svg'));
    expect(++nodes<=1200&&stack.length<16,'节点或嵌套层数过多');
    const a=Object.create(null),node={name,a,children:[],text:''};
    attr.lastIndex=name.length;let at=name.length,match;
    while((match=attr.exec(raw))){
      const key=match[1],value=match[2]??match[3];
      expect((key==='id'||fields[name].includes(key))&&!Object.hasOwn(a,key));
      if(key==='id'){expect(/^[A-Za-z_][A-Za-z0-9_.-]{0,79}$/.test(value)&&!ids.has(value),'编号无效或重复');ids.add(value);}
      a[key]=value;at=attr.lastIndex;
    }
    const rest=raw.slice(at).trimStart();expect(rest===''||rest==='/');
    if(parent)parent.children.push(node);else root=node;
    if(!rest)stack.push(node);
  }
  expect(root&&!stack.length,'未闭合');return {root,ids};
}
function num(value,def){
  if(value===undefined&&def!==undefined)return def;
  expect(typeof value==='string'&&value.length<=32&&/^[-+]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(value)&&Math.abs(Number(value))<=32768,'数值无效');
  return Number(value);
}
const list=value=>String(value).trim().split(/[\s,]+/).map(v=>num(v));
function fraction(value,def){
  const n=value?.endsWith('%')?num(value.slice(0,-1))/100:num(value,def);
  expect(n>=0&&n<=1,'比例须在 0 到 1 之间');return n;
}
function color(value){
  expect(typeof value==='string'&&/^#(?:[a-f0-9]{3}|[a-f0-9]{6})$/i.test(value),'仅允许十六进制色值');
  return value.length===4?'#'+[...value.slice(1)].map(c=>c+c).join(''):value;
}
function definition({name,a,children}){
  expect(a.id,'定义缺少编号');
  if(name==='filter'){
    expect(children.length>=1&&children.length<=2);
    const fx={};
    for(const {name,a} of children){
      const blur=num(a.stdDeviation);expect(blur>=.1&&blur<=64,'滤镜半径超限');
      if(name==='feGaussianBlur'){expect(!fx.blur&&!fx.glow);fx.blur=blur;}
      else{expect(!fx.glow&&num(a.dx,0)===0&&num(a.dy,0)===0,'仅支持零偏移发光');fx.glow={blur,color:color(a['flood-color']??'#000'),opacity:fraction(a['flood-opacity'],1)};}
    }
    return {fx};
  }
  expect(children.length>=2&&children.length<=8,'渐变需要 2 至 8 个色标');
  const gradient={type:name==='linearGradient'?'linear':'radial',colors:[],alphas:[]};
  for(const [i,{a}] of children.entries()){
    const offset=i/(children.length-1);expect(Math.abs(fraction(a.offset,offset)-offset)<.001,'仅支持均匀渐变色标');
    gradient.colors.push(color(a['stop-color']));gradient.alphas.push(fraction(a['stop-opacity'],1));
  }
  if(gradient.type==='linear'){
    const dx=fraction(a.x2,1)-fraction(a.x1,0),dy=fraction(a.y2,0)-fraction(a.y1,0);
    expect(dx||dy,'渐变方向无效');gradient.angle=Math.atan2(dy,dx)*180/Math.PI;
  }else{gradient.cx=fraction(a.cx,.5);gradient.cy=fraction(a.cy,.5);gradient.r=fraction(a.r,.5);expect(gradient.r>=.01);}
  return {gradient};
}
function style(a,defs){
  const resolve=(value,key)=>{
    const id=/^url\(#([A-Za-z_][A-Za-z0-9_.-]*)\)$/.exec(value)?.[1];
    expect(id&&defs.get(id)?.[key],'只允许已声明的本地渐变和滤镜');return defs.get(id)[key];
  };
  const fill=a.fill??'#000',s={opacity:fraction(a.opacity,1)};
  if(fill.startsWith('url(')){s.gradient=resolve(fill,'gradient');s.fill=s.gradient.colors[0];}
  else s.fill=fill==='none'?fill:color(fill);
  if(a.filter)Object.assign(s,resolve(a.filter,'fx'));
  if(a.stroke!==undefined&&a.stroke!=='none')s.stroke=color(a.stroke);
  if(a['stroke-width']!==undefined)s.strokeWidth=num(a['stroke-width']);
  return s;
}
// Absolute path coordinates are remapped to the existing 0–100 layer space.
function pathData(d,box,tx,ty,padding){
  const source=compilePath(d,32768);expect(source,'路径无效或过长，仅支持绝对坐标');
  let cmd,index=0;const xs=[],ys=[];
  const parts=source.split(' ').map(token=>{
    if(/^[A-Z]$/.test(token)){cmd=token;index=0;return token;}
    const i=index++,k=i%7;
    if(cmd==='A'&&k>=2&&k<=4)return token;
    const isX=cmd==='H'||cmd!=='V'&&(cmd==='A'?k===0||k===5:i%2===0);
    const radius=cmd==='A'&&k<2;
    const value=Number(token)+(radius?0:isX?tx:ty);
    (isX?xs:ys).push(value);
    return {value,isX,radius};
  });
  // Explicit Bézier controls bound the curve. Keep the entire canvas for arcs
  // and implicit reflected controls whose extrema can exceed these bounds.
  if(padding!==undefined&&!/[AST]/.test(source)){
    const x=Math.max(0,Math.min(...xs)-padding),y=Math.max(0,Math.min(...ys)-padding);
    const right=Math.min(box.w,Math.max(...xs)+padding),bottom=Math.min(box.h,Math.max(...ys)+padding);
    if(right-x>=1&&bottom-y>=1)Object.assign(box,{x,y,w:right-x,h:bottom-y});
  }
  return parts.map(part=>{
    if(typeof part==='string')return part;
    const {value,isX,radius}=part,origin=radius?0:isX?box.x:box.y;
    return String(Number(((value-origin)*100/(isX?box.w:box.h)).toFixed(6)));
  }).join(' ');
}
function importSvg(spec){
  expect(spec.layers===undefined,'与 layers 互斥');
  const {root,ids}=parse(spec.svg),a=root.a;
  expect(a.xmlns===undefined||a.xmlns==='http://www.w3.org/2000/svg','命名空间无效');
  const view=a.viewBox===undefined?null:list(a.viewBox);
  const w=num(a.width,spec.w??view?.[2]),h=num(a.height,spec.h??view?.[3]);
  expect(Number.isInteger(w)&&Number.isInteger(h)&&w>=128&&h>=128&&w<=8192&&h<=8192&&w*h<=24e6,'画布尺寸无效');
  expect((spec.w??w)===w&&(spec.h??h)===h&&(!view||view.length===4&&view[0]===0&&view[1]===0&&view[2]===w&&view[3]===h),'画布与 viewBox 必须同尺寸，原点为 0 0');
  const defs=new Map(),layers=[];let serial=0;
  for(const group of root.children.filter(n=>n.name==='defs'))for(const node of group.children)defs.set(node.a.id,definition(node));
  function visit(node,inherited={},tx=0,ty=0,opacity=1){
    const {name,a}=node;if(name==='defs')return;
    const attrs={...inherited,...a},s=style(attrs,defs);s.opacity*=opacity;
    if(name==='g'){
      if(a.transform!==undefined){
        const match=/^translate\(([^()]*)\)$/.exec(a.transform);expect(match,'分组仅支持 translate 平移');
        const xy=list(match[1]);expect(xy.length<=2);tx+=xy[0];ty+=xy[1]??0;
      }
      const next=Object.fromEntries(paint.filter(k=>k!=='opacity'&&k in attrs).map(k=>[k,attrs[k]]));
      for(const child of node.children)visit(child,next,tx,ty,s.opacity);return;
    }
    expect(layers.length<512,'图层过多');
    let id=a.id;if(!id){do{id='svg-'+(++serial);}while(ids.has(id));}
    const x=num(a.x,0)+tx,y=num(a.y,0)+ty;
    const pad=(s.stroke?s.strokeWidth??1:0)/2+3*Math.max(s.blur??0,s.glow?.blur??0);
    const l={id,type:'path',style:s,box:{x:0,y:0,w,h}};
    if(name==='rect'&&s.fill!=='none'){
      l.type='rect';l.box={x,y,w:num(a.width),h:num(a.height)};
      s.radius=num(a.rx,num(a.ry,0));expect(num(a.ry,s.radius)===s.radius,'圆角半径须相等');
    }else if(name==='circle'||name==='ellipse'){
      const rx=num(a.r??a.rx),ry=num(a.r??a.ry);
      expect(rx>0&&ry>0);const cx=num(a.cx,0)+tx,cy=num(a.cy,0)+ty;
      const left=Math.max(0,cx-rx-pad),top=Math.max(0,cy-ry-pad);
      l.box={x:left,y:top,w:Math.min(w,cx+rx+pad)-left,h:Math.min(h,cy+ry+pad)-top};
      l.d=pathData(`M${cx-rx} ${cy} A${rx} ${ry} 0 1 1 ${cx+rx} ${cy} A${rx} ${ry} 0 1 1 ${cx-rx} ${cy} Z`,l.box,0,0);
    }else if(name==='text'){
      const size=num(a['font-size'],16),anchor=a['text-anchor']??'start';
      expect(['start','middle','end'].includes(anchor)&&['sans-serif','serif'].includes(a['font-family']??'sans-serif'));
      const width=anchor==='middle'?2*Math.min(x,w-x):anchor==='end'?x:w-x;
      const top=Math.max(0,y-size);expect(y>=0&&y<=h);
      l.type='text';l.text=node.text;l.box={x:anchor==='middle'?x-width/2:anchor==='end'?0:x,y:top,w:width,h:Math.min(h-top,size*1.3)};
      Object.assign(s,{fontSize:size,weight:num(a['font-weight'],400),font:a['font-family']==='serif'?'serif':'sans',align:anchor==='middle'?'center':anchor==='end'?'right':'left',spacing:num(a['letter-spacing'],0)});
    }else{
      let d=a.d;
      if(name==='rect'){
        expect(a.rx===undefined&&a.ry===undefined,'空心矩形请用直角或 path');const width=num(a.width),height=num(a.height);expect(width>0&&height>0);
        d=`M${x} ${y} H${x+width} V${y+height} H${x} Z`;tx=ty=0;
      }else if(name==='line'){
        d=`M${num(a.x1,0)} ${num(a.y1,0)} L${num(a.x2,0)} ${num(a.y2,0)}`;s.fill='none';delete s.gradient;
      }else if(name==='polygon'||name==='polyline'){
        const p=list(a.points);expect(p.length>=4&&p.length%2===0);d=`M${p.join(' ')}${name==='polygon'?' Z':''}`;
      }
      l.d=pathData(d,l.box,tx,ty,pad);
    }
    layers.push(l);
  }
  for(const n of root.children)visit(n);
  return {w,h,layers};
}
module.exports={importSvg};
