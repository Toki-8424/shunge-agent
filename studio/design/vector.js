'use strict';
// Compile a small geometry grammar, never accept external SVG or CSS.
const arity={M:2,L:2,H:1,V:1,C:6,S:4,Q:4,T:2,A:7,Z:0};
function compilePath(d,maxAbs=1000){
  if(typeof d!=='string'||!d.trimStart().startsWith('M')||d.length>5000||/[^MLHVCSQTAZ0-9.,+\-\s]/.test(d))return null;
  const words=d.match(/[MLHVCSQTAZ]|[-+]?(?:\d+(?:\.\d*)?|\.\d+)|[^,\s]/g)||[];
  if(words.length>1200)return null;
  let i=0,segments=0;const result=[];
  while(i<words.length){
    const cmd=words[i++];if(!Object.hasOwn(arity,cmd))return null;
    const n=arity[cmd];result.push(cmd);if(!n)continue;
    do{
      if(i+n>words.length||++segments>200)return null;
      const v=words.slice(i,i+n).map(Number);i+=n;
      if(v.some(x=>!Number.isFinite(x)||Math.abs(x)>maxAbs))return null;
      if(cmd==='A'&&(v[0]<0||v[1]<0||![0,1].includes(v[3])||![0,1].includes(v[4])))return null;
      result.push(...v);
    }while(i<words.length&&!Object.hasOwn(arity,words[i]));
  }
  return segments>=2?result.join(' '):null;
}
function paintLayer(l){
  const {style:s,box:{w,h}}=l,g=s.gradient,key='paint-'+l.id;
  let fill=s.fill,defs='';
  if(g){
    const stops=g.colors.map((tone,i)=>`<stop offset="${i/(g.colors.length-1)}" stop-color="${tone}" stop-opacity="${g.alphas?.[i]??1}"/>`).join('');
    const rad=(g.angle??0)*Math.PI/180,dx=Math.cos(rad),dy=Math.sin(rad),span=(Math.abs(dx)*w+Math.abs(dy)*h)/2;
    defs=g.type==='radial'?`<radialGradient id="${key}" cx="${g.cx??.5}" cy="${g.cy??.5}" r="${g.r??.5}">${stops}</radialGradient>`:
      `<linearGradient id="${key}" x1="${.5-dx*span/w}" x2="${.5+dx*span/w}" y1="${.5-dy*span/h}" y2="${.5+dy*span/h}">${stops}</linearGradient>`;
    fill=`url(#${key})`;
  }
  let effects='';
  if(s.blur||s.glow){
    const glow=s.glow;
    const blur=s.blur?`<feGaussianBlur stdDeviation="${s.blur}"/>`:'';
    const light=glow?`<feDropShadow dx="0" dy="0" stdDeviation="${glow.blur}" flood-color="${glow.color}" flood-opacity="${glow.opacity??1}"/>`:'';
    defs+=`<filter id="fx-${l.id}" filterUnits="userSpaceOnUse" x="0" y="0" width="${w}" height="${h}" color-interpolation-filters="sRGB">${blur}${light}</filter>`;
    effects+=` filter="url(#fx-${l.id})"`;
  }
  if(s.mask){
    const inverse=s.mask.invert;
    defs+=`<mask id="cut-${l.id}" maskUnits="userSpaceOnUse" x="0" y="0" width="${w}" height="${h}">${inverse?`<rect width="${w}" height="${h}" fill="white"/>`:''}<path transform="scale(${w/100} ${h/100})" fill="${inverse?'black':'white'}" d="${compilePath(s.mask.d)}"/></mask>`;
    effects+=` mask="url(#cut-${l.id})"`;
  }
  return {defs,fill,effects};
}
// Recreate the same point field on every render, including after a ZIP round trip.
function texture({seed=1,type,count=300,size=1},w,h,fill){
  let state=seed;
  const random=()=>((state=(Math.imul(1664525,state)+1013904223)>>>0)/4294967296);
  const round=n=>Math.round(n*100)/100;
  let dots='';
  for(let i=0;i<count;i++){
    const x=round(w*random()),y=round(h*random()),r=round(size*(.25+.75*random()**3)),alpha=round(.18+.82*random());
    dots+=type==='stars'&&r>size*.86?`<path transform="translate(${x} ${y}) scale(${r})" opacity="${alpha}" d="M0 -3 Q.2 -.2 2 0 Q.2 .2 0 3 Q-.2 .2 -2 0 Q-.2 -.2 0 -3Z"/>`:
      `<circle cx="${x}" cy="${y}" r="${r}" opacity="${alpha}"/>`;
  }
  return `<g fill="${fill}">${dots}</g>`;
}
function vector(l){
  const {style:s,box:{w,h}}=l,{defs,fill,effects}=paintLayer(l);
  const stroke=s.stroke??'none',sw=s.stroke?(s.strokeWidth??1):0;
  const paint=`fill="${s.texture?'none':fill}" stroke="${stroke}" stroke-width="${sw}" stroke-linejoin="round" stroke-linecap="round"`;
  const shape=l.type==='rect'?`<rect x="${sw/2}" y="${sw/2}" rx="${s.radius??0}" width="${w-sw}" height="${h-sw}" ${paint}/>`:
    `<path d="${compilePath(l.d)}" transform="scale(${w/100} ${h/100})" vector-effect="non-scaling-stroke" ${paint}/>`;
  const points=s.texture?texture(s.texture,w,h,fill):'';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" overflow="hidden"><defs>${defs}</defs><g${effects}>${shape}${points}</g></svg>`;
}
function textPaint(l){
  const {gradient:g,blur,glow}=l.style;
  let css='';
  if(g){
    const stops=g.colors.map((c,i)=>`${c}${Math.round((g.alphas?.[i]??1)*255).toString(16).padStart(2,'0')}`).join(',');
    const r=(g.r??.5)*100;
    const bg=g.type==='linear'?`linear-gradient(${90+(g.angle??0)}deg,${stops})`:
      `radial-gradient(ellipse ${r}% ${r}% at ${(g.cx??.5)*100}% ${(g.cy??.5)*100}%,${stops})`;
    css+=`background-image:${bg};background-clip:text;color:transparent;`;
  }
  if(blur||glow)css+=`filter:${blur?`blur(${blur}px)`:''} ${glow?`drop-shadow(0 0 ${glow.blur}px ${glow.color}${Math.round((glow.opacity??1)*255).toString(16).padStart(2,'0')})`:''};`;
  return css;
}
const guidance='自由构图传 w,h,layers，完全替代预设。按视觉意图选取留白、比例、字重和层次，自定画面与文案，颜色不限主题。layers 按从底到顶排列，每层 {id:英文唯一名,type,box:{x,y,w,h},style:{fill:"#RRGGBB",opacity?:0–1},rotation?:度}，坐标像素，旋转后仍在画内。text 层加 text，style 需 fontSize，可含 weight:100–900,font:sans|serif,align:left|center|right,valign:top|center|bottom,spacing:-4至200px,lineHeight:1–2.5 倍。rect 可用 style.radius 像素。path 用层字段 d，如 "M0 100 Q40 0 100 35 L100 100 Z"，局部框 0–100 绝对坐标，仅 MLHVCSQTAZ，描线用 fill:"none",stroke,strokeWidth 像素。rect/path 可用 style.gradient:{type:linear|radial,colors:[两至八个六位色],alphas?:等长透明度数组,angle?:0向右90向下,cx?:0–1,cy?:0–1,r?:0.01–2}。image 加 assetRef 和 crop:cover|contain，qr 加 text 为已核 HTTPS 地址。手机宽390时实际字号至少9px，18px以下字底对比至少4.5，较大字至少3。';
const effectsGuide='最多512层、每批512项修改。text 也可用 gradient。rect/path/text 的 style 可含 blur:0–64px、glow:{color:"#FFE999",blur:0.1–64,opacity?:0–1}，效果裁于层框，留足边距。rect/path 可用 mask:{d:同路径语法,invert?:布尔}。透明纹理单放 rect，fill 为粒子色，不与渐变同层，texture:{type:"stars"或"grain",seed?:0–2147483647整数,count?:1–5000整数,size?:0.1–32像素}，全稿至多20000粒。用 setStyle 修改，效果传 null 清除。图层内禁止原始标记、CSS 或外部链接素材。';
const svgGuide='也可单传 svg 字符串（与 layers 互斥，≤128 KiB）转为可编辑层。根如 <svg width="720" height="960">，viewBox 如有须同尺寸且原点 0 0。支持 g 平移、rect/circle/ellipse/line/polygon/polyline/path（大写绝对坐标）、text（font-size 数字、text-anchor）、defs 内均匀 linearGradient/radialGradient、filter 内 feGaussianBlur 或零偏移 feDropShadow，引用只用 url(#id)。颜色用 #RRGGBB，禁止实体、声明、style、脚本、图片及外链。';
module.exports={compilePath,vector,paintLayer,textPaint,guidance:guidance+effectsGuide+svgGuide};
