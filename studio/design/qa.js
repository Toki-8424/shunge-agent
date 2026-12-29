'use strict';
const {isDeepStrictEqual}=require('node:util');
const sharp=require('sharp');
const jsQR=require('jsqr');
const {check,validate,visible}=require('./document');
const {render,raster}=require('./render');

async function review(doc,opts={}){
  validate(doc);
  const issues=[];
  const issue=(code,message,layer,severity='error')=>issues.push({code,message,layer,severity});
  const {png,metrics,sizes}=await raster(doc,{asset:opts.asset,measureInk:true});
  const {w,h,dpi,bleed}=doc.canvas;
  if(!metrics.fonts.some(name=>['PingFang SC','Noto Sans CJK SC'].includes(name)))issue('FONT','没有检测到受支持的中文字体');
  if(doc.layers.some(l=>l.style.font==='serif')&&!metrics.fonts.some(f=>f.includes('Serif')||f==='Songti SC'))issue('FALLBACK','宋体缺失，已回退无衬线中文字体，需核对版式',undefined,'warning');
  const all=new Map(doc.layers.map(l=>[l.id,l]));
  const layers=doc.layers.filter(l=>visible(doc,l,all)).sort((a,b)=>a.z-b.z);
  const byId=new Map(layers.map(l=>[l.id,l]));
  if(!layers.length)issue('EMPTY','没有可见图层');
  if(doc.theme!=='swatches'&&!layers.some(l=>l.type==='text'&&l.text.trim()))issue('NO_TEXT','没有可见文案');
  if(opts.approvedFacts!==true)issue('FACTS','校名、时间地点、招生表述和承诺待校方核实');
  if(opts.approvedRights!==true)issue('RIGHTS','人物肖像、字体和素材用途待核权');
  if(opts.approvedVisual!==true)issue('VISUAL','品牌、视觉层级、手机端阅读和画面瑕疵待复核');
  if(opts.print){
    if(!Number.isFinite(opts.print.dpi)||!Number.isFinite(opts.print.bleed)||!opts.print.colorSpace)issue('PRINT_PROFILE','需要明确印刷分辨率、单侧像素出血和色彩空间');
    if(dpi<opts.print.dpi||bleed<opts.print.bleed||opts.print.colorSpace!==doc.canvas.colorSpace)issue('PRINT','未满足印刷精度、出血或色域要求');
    if(opts.print.widthMm&&Math.abs((w-2*bleed)*25.4/dpi-opts.print.widthMm)>.2||opts.print.heightMm&&Math.abs((h-2*bleed)*25.4/dpi-opts.print.heightMm)>.2)issue('SIZE','成品尺寸与印刷要求不符');
  }
  for(const [key,value] of Object.entries(opts.expected??{}))if(byId.get(key)?.text!==value)issue('TEXT_MISMATCH','文字与核准原文不符',key);
  if(opts.expectedQr&&!layers.some(l=>l.type==='qr'&&l.text===opts.expectedQr))issue('MISSING_QR','缺少已核准的报名码');
  for(const l of layers){
    const m=metrics.layers.find(x=>x.id===l.id),b=l.box;
    if(m.clipped)issue('CLIP','旋转后超出画布',l.id);
    if(l.type==='image'){
      if(sizes[l.assetRef].w<b.w*.75||sizes[l.assetRef].h<b.h*.75)issue('RESOLUTION','图片分辨率低于目标画幅',l.id,opts.print?'error':'warning');
    }
    if(!['qr','text'].includes(l.type)||(l.type==='text'&&!l.text.trim()))continue;
    if(Math.min(b.x,b.y,w-b.x-b.w,h-b.y-b.h)<bleed)issue('BLEED','文字或扫码区域进入裁切区',l.id);
    if(l.type==='text'){
      if(m.overflow||m.rendered!==l.text.replace(/\r\n?/g,'\n'))issue('OVERFLOW','未完整显示原文，需精简或调整文字框',l.id);
      if(/待确认|待填写|待补充|待核实|\b(?:TODO|TBD)\b/.test(l.text))issue('PLACEHOLDER','仍有占位内容',l.id);
      if(/(?:保录取|包录取|保证录取|百分百录取|100\s*%\s*(?:升学|录取)|零风险升学)/.test(l.text.normalize('NFKC')))issue('CLAIM','发现疑似无条件录取或升学承诺，请更正',l.id);
      if(/[\uFFFD\u202A-\u202E\u2066-\u2069]/u.test(l.text))issue('TEXT_ENCODING','文字含替代符或方向控制符，需核对原稿',l.id);
      if(m.fontSize*390/w<9&&doc.theme!=='swatches')issue('SMALL_TEXT','按手机宽度换算不足 9 像素',l.id);
      const ink=m.ink;
      if(!ink?.samples)issue('NO_INK','无法核验可见笔画，请拆分密集图层或放大文字',l.id);
      else{
        if(ink.covered)issue('OVERLAP',`${l.id} 有 ${ink.covered} 个笔画像素被前景大幅遮挡`,l.id);
        if(ink.low)issue('CONTRAST',`${l.id} 有 ${ink.low}/${ink.samples} 个笔画像素对比不足 ${ink.required}:1，最低约 ${ink.min}:1`,l.id);
      }
    }else{
      if(m.obstructed)issue('OVERLAP','前景图层改变了二维码或白边像素',l.id);
      if(!opts.expectedQr)issue('QR_TARGET','二维码缺少独立确认的目标地址',l.id);
      const left=Math.floor(b.x),top=Math.floor(b.y),width=Math.min(w-left,Math.ceil(b.w)),height=Math.min(h-top,Math.ceil(b.h));
      const {data,info}=await sharp(png).extract({left,top,width,height}).resize({width:800,height:800,fit:'inside',withoutEnlargement:true}).ensureAlpha().raw().toBuffer({resolveWithObject:true});
      let match;
      try{match=jsQR(new Uint8ClampedArray(data),info.width,info.height);}catch{match=null;}
      if(!match||match.data!==l.text||opts.expectedQr&&match.data!==opts.expectedQr)issue('BAD_QR','最终画面无法解码或扫码目标未核实',l.id);
    }
  }
  return {pass:!issues.some(i=>i.severity==='error'),issues,fonts:metrics.fonts,renderer:metrics.renderer,measured:metrics.layers.filter(l=>l.fontSize).map(({id,fontSize,ink})=>({id,fontSize,...(ink?{ink}:{})}))};
}
async function diff(before,after,opts={}){
  validate(before);validate(after);
  const allow=opts.layers??[];
  check(Array.isArray(allow)&&allow.length>0,'需指定允许修改的图层');
  const same=(a,b)=>isDeepStrictEqual(a,b);
  const {w,h}=before.canvas;
  if(!same(before.canvas,after.canvas)||!same(before.palette,after.palette)||before.theme!==after.theme||!same(before.layers.map(l=>l.id),after.layers.map(l=>l.id)))return {pass:false,reason:'画布或层级发生变化'};
  const boxes=[];
  for(const [i,l] of before.layers.entries()){
    const dest=after.layers[i];
    if(allow.includes(l.id)){
      if(!same(l.box,dest.box)||l.rotation!==0||!same(l.rotation,dest.rotation)||l.lock||dest.lock||dest.type!==l.type)return {pass:false,reason:'变更区域或锁定状态不允许'};
      boxes.push(l.box);
    }else if(!same(l,dest))return {pass:false,reason:'非目标层发生变化',layer:l.id};
  }
  check(boxes.length===allow.length,'变更层不存在或重复');
  const read=async doc=>sharp(await render(doc,{asset:opts.asset})).removeAlpha().raw().toBuffer();
  const a=await read(before),b=await read(after);
  let outside=0,inside=0;
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const k=(y*w+x)*3;
    if(a[k]===b[k]&&a[k+1]===b[k+1]&&a[k+2]===b[k+2])continue;
    if(boxes.some(box=>x>=box.x-2&&x<box.x+box.w+2&&y>=box.y-2&&y<box.y+box.h+2))inside++;
    else outside++;
  }
  return {pass:outside===0,outside,inside};
}
module.exports={review,diff};
