'use strict';
// Compile a small geometry grammar, never accept external SVG or CSS.
const arity={M:2,L:2,H:1,V:1,C:6,S:4,Q:4,T:2,A:7,Z:0};
function compilePath(d){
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
      if(v.some(x=>!Number.isFinite(x)||Math.abs(x)>1000))return null;
      if(cmd==='A'&&(v[0]<0||v[1]<0||![0,1].includes(v[3])||![0,1].includes(v[4])))return null;
      result.push(...v);
    }while(i<words.length&&!Object.hasOwn(arity,words[i]));
  }
  return segments>=2?result.join(' '):null;
}
function vector(l){
  const {style:s,box:{w,h}}=l,g=s.gradient,key='paint-'+l.id;
  let fill=s.fill,defs='';
  if(g){
    const stops=g.colors.map((tone,i)=>`<stop offset="${i/(g.colors.length-1)}" stop-color="${tone}" stop-opacity="${g.alphas?.[i]??1}"/>`).join('');
    const rad=(g.angle??0)*Math.PI/180,dx=Math.cos(rad),dy=Math.sin(rad),span=(Math.abs(dx)*w+Math.abs(dy)*h)/2;
    defs=g.type==='radial'?`<radialGradient id="${key}" cx="${g.cx??.5}" cy="${g.cy??.5}" r="${g.r??.5}">${stops}</radialGradient>`:
      `<linearGradient id="${key}" x1="${.5-dx*span/w}" x2="${.5+dx*span/w}" y1="${.5-dy*span/h}" y2="${.5+dy*span/h}">${stops}</linearGradient>`;
    fill=`url(#${key})`;
  }
  const stroke=s.stroke??'none',sw=s.stroke?(s.strokeWidth??1):0;
  const paint=`fill="${fill}" stroke="${stroke}" stroke-width="${sw}" stroke-linejoin="round" stroke-linecap="round"`;
  const shape=l.type==='rect'?`<rect x="${sw/2}" y="${sw/2}" rx="${s.radius??0}" width="${w-sw}" height="${h-sw}" ${paint}/>`:
    `<path d="${compilePath(l.d)}" transform="scale(${w/100} ${h/100})" vector-effect="non-scaling-stroke" ${paint}/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" overflow="hidden"><defs>${defs}</defs>${shape}</svg>`;
}
const guidance='自由构图传 w,h,layers，完全替代预设。按视觉意图选取留白、比例、字重和层次，自定画面与文案，颜色不限主题。layers 按从底到顶排列，每层 {id:英文唯一名,type,box:{x,y,w,h},style:{fill:"#RRGGBB",opacity?:0–1},rotation?:度}，坐标像素，旋转后仍在画内。text 层加 text，style 需 fontSize，可含 weight:100–900,font:sans|serif,align:left|center|right,valign:top|center|bottom,spacing:-4至200px,lineHeight:1–2.5 倍。rect 可用 style.radius 像素。path 用层字段 d，如 "M0 100 Q40 0 100 35 L100 100 Z"，局部框 0–100 绝对坐标，仅 MLHVCSQTAZ，描线用 fill:"none",stroke,strokeWidth 像素。rect/path 可用 style.gradient:{type:linear|radial,colors:[两至八个六位色],alphas?:等长透明度数组,angle?:0向右90向下,cx?:0–1,cy?:0–1,r?:0.01–2}。image 加 assetRef 和 crop:cover|contain，qr 加 text 为已核 HTTPS 地址。手机宽390时实际字号至少9px，18px以下字底对比至少4.5，较大字至少3。';
module.exports={compilePath,vector,guidance};
