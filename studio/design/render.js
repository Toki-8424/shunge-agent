'use strict';
const fs=require('node:fs');
const {chromium}=require('playwright-core');
const sharp=require('sharp');
const QR=require('qrcode');
const {check,number,validate,visible}=require('./document');
const {artwork}=require('./art');
const {vector,textPaint,paintLayer}=require('./vector');

const escape=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const LIMIT=24e6;
// Keep a single short-lived process, with a fresh, isolated context per render.
let instance,idle,active=0;
const waiting=[];
async function withPage(options,run){
  if(active>=1){check(waiting.length<12,'渲染队列已满','BUSY');await new Promise(resolve=>waiting.push(resolve));}
  else active++;
  clearTimeout(idle);
  let page;
  try{
    const executablePath=[process.env.SHUNGE_CHROME,'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome','/usr/bin/chromium','/usr/bin/google-chrome'].find(p=>p&&fs.existsSync(p));
    check(executablePath,'未找到受控 Chromium 渲染器','NO_CAPABILITY');
    if(!instance){
      const launched=chromium.launch({headless:true,executablePath,chromiumSandbox:true,timeout:45000,args:['--disable-background-networking','--disable-component-update','--disable-sync','--no-first-run']});
      instance=launched;
      const reset=()=>{if(instance===launched)instance=null;};
      launched.then(browser=>browser.once('disconnected',reset),reset);
    }
    page=await (await instance).newPage({...options,offline:true,serviceWorkers:'block'});
    return await run(page);
  }finally{
    if(page)await page.context().close().catch(()=>{});
    if(waiting.length)waiting.shift()();
    else if(--active===0)idle=setTimeout(()=>{const last=instance;instance=null;last?.then(b=>b.close()).catch(()=>{});},2200);
  }
}
async function pageFor(doc,opts,run){
  validate(doc);
  const {w,h}=doc.canvas;
  const scale=opts.scale??1;
  check(number(scale,.1,3)&&w*h*scale*scale<=LIMIT,'输出超过 2400 万像素上限');
  const srcs=new Map();
  let volume=0;
  for(const id of Object.keys(doc.assets)){
    check(typeof opts.asset==='function','缺少素材加载器','DENIED');
    const bytes=await opts.asset(id);
    check(Buffer.isBuffer(bytes)&&bytes.length<=12*1024*1024,'图片不可用或过大');
    volume+=bytes.length;check(volume<=40*1024*1024,'单稿素材过大');
    const img=sharp(bytes,{limitInputPixels:32e6,failOn:'warning'});
    const meta=await img.metadata();
    check(['png','jpeg','webp'].includes(meta.format)&&!meta.pages,'只接受已解码的静态 PNG、JPEG、WebP 素材');
    const normal=await img.rotate().png().toBuffer({resolveWithObject:true});
    const png=await sharp(normal.data).resize({width:Math.ceil(w*scale),height:Math.ceil(h*scale),fit:'inside',withoutEnlargement:true}).png().toBuffer();
    srcs.set(id,{src:'data:image/png;base64,'+png.toString('base64'),w:normal.info.width,h:normal.info.height});
  }
  const elements=[],byId=new Map(doc.layers.map(l=>[l.id,l]));
  for(const l of [...doc.layers].sort((a,b)=>a.z-b.z)){
    if(!visible(doc,l,byId))continue;
    const {style:s,box:b}=l;
    let inner='',css=`left:${b.x}px;top:${b.y}px;width:${b.w}px;height:${b.h}px;transform:rotate(${l.rotation}deg);border-radius:${s.radius??0}px;`;
    css+=`opacity:${s.opacity??1};`;
    if(l.type==='text'){
      const family=s.font==='serif'?`'Songti SC','Noto Serif CJK SC',`:'';
      css+=`display:flex;align-items:center;font-family:${family}'PingFang SC','Noto Sans CJK SC',sans-serif;font-size:${s.fontSize}px;font-weight:${s.weight??500};color:${s.fill};text-align:${s.align??'left'};letter-spacing:${s.spacing??0}px;`;
      css+=`align-items:${s.valign==='top'?'flex-start':s.valign==='bottom'?'flex-end':'center'};`;
      inner=`<span style="line-height:${s.lineHeight??1.13};${textPaint(l)}">${escape(l.text)}</span>`;
      const {defs}=paintLayer(l);
      if(defs)inner+=`<svg style="display:none"><defs>${defs}</defs></svg>`;
    }else if(l.type==='art')inner=artwork(doc.theme,doc.palette);
    else if(l.type==='image')inner=`<img style="object-fit:${l.crop??'cover'}" src="${srcs.get(l.assetRef).src}"/>`;
    else if(l.type==='path'||l.type==='rect'&&(s.gradient||s.stroke||s.blur||s.glow||s.mask||s.texture))inner=vector(l);
    else if(l.type==='rect')css+=`background:${s.fill};`;
    else {
      const src=await QR.toDataURL(l.text,{errorCorrectionLevel:'M',margin:4,width:Math.min(2048,Math.max(300,Math.round(b.w*scale*2)))});
      inner=`<img style="object-fit:contain" src="${src}"/>`;
    }
    elements.push(`<div class="layer" data-layer="${escape(l.id)}" data-kind="${l.type}" style="${escape(css)}">${inner}</div>`);
  }
  if(opts.annotations!==undefined){
    check(Array.isArray(opts.annotations)&&opts.annotations.length<=50,'标注数量过多');
    opts.annotations.forEach(({box:b},i)=>{
      check(b&&number(b.x,0,1)&&number(b.y,0,1)&&number(b.w,.00001,1)&&number(b.h,.00001,1)&&b.x+b.w<=1.0001&&b.y+b.h<=1.0001,'标注区域无效');
      const fs=Math.max(12,w*.028);
      elements.push(`<div style="position:absolute;box-sizing:border-box;left:${b.x*w}px;top:${b.y*h}px;width:${b.w*w}px;height:${b.h*h}px;border:${Math.max(2,w*.005)}px solid #ef4036;box-shadow:0 0 0 2px white"><b style="position:absolute;top:0;left:0;background:#ef4036;color:white;padding:3px 9px;font:${fs}px sans-serif">${i+1}</b></div>`);
    });
  }
  if(opts.draft) elements.push(`<div style="position:absolute;top:0;right:0;font:600 ${Math.max(12,w*.023)}px 'PingFang SC','Noto Sans CJK SC',sans-serif;color:white;background:#242424dc;padding:.3em .7em">草稿 · 待核</div>`);
  const html=`<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none';img-src data:;style-src 'unsafe-inline';base-uri 'none';form-action 'none'"><style>body{margin:0;background:white;overflow:hidden}.layer{position:absolute;overflow:hidden}img,svg{display:block;width:100%;height:100%}span{display:block;line-height:1.13;white-space:pre-wrap;overflow-wrap:anywhere;flex:none;width:100%}</style></head><body>${elements.join('')}</body></html>`;
  return withPage({viewport:{width:w,height:h},deviceScaleFactor:scale},async page=>{
    await page.route('**/*',route=>route.abort());
    page.setDefaultTimeout(15000);
    await page.setContent(html,{waitUntil:'load'});
    const metrics=await page.evaluate(async()=>{
      await Promise.all(Array.from(document.images,i=>i.decode()));await document.fonts.ready;
      const g=document.createElement('canvas').getContext('2d');
      const width=f=>{g.font=`48px ${f}`;return g.measureText('开放日99Aa').width;};
      const fonts=['PingFang SC','Noto Sans CJK SC','Songti SC','Noto Serif CJK SC'].filter(f=>Math.abs(width(`'${f}',monospace`)-width('monospace'))>.01);
      const layers=[];
      for(const el of document.querySelectorAll('.layer')){
        const info={id:el.dataset.layer};const text=el.querySelector('span');
        if(text){
          const max=Math.round(Number.parseFloat(el.style.fontSize));
          const fits=()=>text.scrollWidth<=el.clientWidth&&text.scrollHeight<=el.clientHeight;
          let lo=6,hi=max;
          while(lo<hi){const mid=Math.ceil((lo+hi)/2);el.style.fontSize=mid+'px';if(fits())lo=mid;else hi=mid-1;}
          el.style.fontSize=lo+'px';info.fontSize=lo;info.overflow=!fits();info.rendered=text.textContent;
        }
        const r=el.getBoundingClientRect();info.clipped=r.x<-.01||r.y<-.01||r.right>innerWidth+.01||r.bottom>innerHeight+.01;
        info.bounds={x:Math.floor(r.x),y:Math.floor(r.y),right:Math.ceil(r.right),bottom:Math.ceil(r.bottom)};
        layers.push(info);
      }
      return {fonts,layers};
    });
    metrics.renderer='Chromium '+page.context().browser().version();
    return await run(page,metrics,srcs);
  });
}
async function raster(doc,opts={}){
  return pageFor(doc,opts,async(page,metrics,srcs)=>{
    const raw=await page.screenshot({type:'png',timeout:15000});
    if(opts.measureInk)await require('./pixels').inspectInk(page,metrics,raw,doc);
    const png=await sharp(raw).withMetadata({density:Math.round(doc.canvas.dpi*(opts.scale??1))}).png().toBuffer();
    return {png,metrics,sizes:Object.fromEntries([...srcs].map(([id,item])=>[id,{w:item.w,h:item.h}]))};
  });
}
async function render(doc,opts={}){return (await raster(doc,opts)).png;}
module.exports={render,raster,pageFor};
