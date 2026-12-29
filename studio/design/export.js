'use strict';
const {spawn}=require('node:child_process');
const {createHash}=require('node:crypto');
const JSZip=require('jszip');
const sharp=require('sharp');
const {check,validate,number}=require('./document');
const {render,pageFor}=require('./render');
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const maxZip=80*1024*1024;

// SVG text lines come from actual DOM ranges. Keep them as text, never flatten the poster.
async function editableSvg(doc,opts={}){
  validate(doc);
  for(const id of Object.keys(doc.assets))check(typeof opts.rights==='function'&&await opts.rights(id)===true,'缺少素材源文件再分发许可','DENIED');
  return pageFor(doc,{asset:opts.asset},async page=>{
    const svg=await page.evaluate(()=>{
      const ns='http://www.w3.org/2000/svg';
      function node(tag,attrs={}){const el=document.createElementNS(ns,tag);for(const [k,v] of Object.entries(attrs))el.setAttribute(k,v);return el;}
      const root=node('svg',{viewBox:`0 0 ${innerWidth} ${innerHeight}`,width:innerWidth,height:innerHeight});
      for(const el of document.querySelectorAll('.layer')){
        const s=el.style,w=parseFloat(s.width),h=parseFloat(s.height),x=parseFloat(s.left),y=parseFloat(s.top),rotation=parseFloat(s.transform.replace('rotate(',''))||0;
        const group=node('g',{id:'layer-'+el.dataset.layer,transform:`translate(${x} ${y}) rotate(${rotation} ${w/2} ${h/2})`});
        group.setAttribute('opacity',s.opacity||'1');root.appendChild(group);
        if(parseFloat(s.borderRadius)>0){const clip=node('clipPath',{id:'clip-'+el.dataset.layer});clip.appendChild(node('rect',{width:w,height:h,rx:parseFloat(s.borderRadius)}));root.appendChild(clip);group.setAttribute('clip-path',`url(#${clip.id})`);}
        const img=el.querySelector('img'),text=el.querySelector('span'),art=el.querySelector('svg');
        if(art&&!text){
          const v=art.cloneNode(true);
          for(const item of v.querySelectorAll('[id]')){
            const old=item.id;item.id=`svg-${root.childElementCount}-${old}`;
            for(const target of v.querySelectorAll('[fill],[clip-path],[mask],[filter]'))for(const k of ['fill','clip-path','mask','filter']){
              if(target.getAttribute(k)==='url(#'+old+')')target.setAttribute(k,'url(#'+item.id+')');
            }
          }
          v.setAttribute('width',w);v.setAttribute('height',h);group.appendChild(v);
        }
        else if(img)group.appendChild(node('image',{width:w,height:h,href:img.src,preserveAspectRatio:'xMidYMid '+(img.style.objectFit==='cover'?'slice':'meet')}));
        else if(text&&text.firstChild){
          el.style.transform='none';
          const rows=[];let offset=0;
          for(const c of text.textContent){
            const r=document.createRange();r.setStart(text.firstChild,offset);offset+=c.length;r.setEnd(text.firstChild,offset);
            if(c==='\n')continue;
            const p=r.getBoundingClientRect();if(!rows.length||Math.abs(rows.at(-1).y-p.y)>.5)rows.push({y:p.y,x:p.x,value:''});rows.at(-1).value+=c;
          }
          const label=node('text',{'font-family':s.fontFamily,'font-size':s.fontSize,'font-weight':s.fontWeight,'letter-spacing':s.letterSpacing,fill:s.color,'xml:space':'preserve'});
          if(art){
            const defs=art.querySelector('defs').cloneNode(true);group.appendChild(defs);
            for(const item of defs.children)label.setAttribute(item.localName==='filter'?'filter':'fill',`url(#${item.id})`);
          }
          for(const line of rows){const part=node('tspan',{x:line.x-x,y:line.y-y+parseFloat(s.fontSize)});part.textContent=line.value;label.appendChild(part);}
          group.appendChild(label);
        }else if(!text)group.appendChild(node('rect',{width:w,height:h,rx:parseFloat(s.borderRadius)||0,fill:s.backgroundColor}));
      }
      return new XMLSerializer().serializeToString(root);
    });
    return Buffer.from(svg);
  });
}
async function bundle(doc,opts={}){
  validate(doc);const zip=new JSZip();const files={};const assets={};const cache=new Map();
  let bytes=0;
  function add(name,value){
    const b=Buffer.isBuffer(value)?value:Buffer.from(value);bytes+=b.length;check(bytes<maxZip-65536,'源包超过大小限制');
    zip.file(name,b,{createFolders:false});files[name]={sha256:sha(b),bytes:b.length};
  }
  for(const [i,id] of Object.keys(doc.assets).entries()){
    check(typeof opts.rights==='function'&&await opts.rights(id)===true,'缺少素材源文件再分发许可','DENIED');
    const b=await opts.asset(id);
    check(Buffer.isBuffer(b)&&b.length<=12*1024*1024,'素材太大');
    const img=sharp(b,{limitInputPixels:32e6});const meta=await img.metadata();
    check(['jpeg','png','webp'].includes(meta.format)&&!meta.pages,'源文件只支持静态图片');
    const png=await img.rotate().png().toBuffer();check(png.length<=12*1024*1024,'解码后素材超出可重开限制');
    const name=`images/${i}.png`;assets[id]=name;add(name,png);cache.set(id,png);
  }
  const asset=async id=>cache.get(id);
  add('document.json',JSON.stringify(doc,null,2));
  check(files['document.json'].bytes<=16*1024*1024,'主档超过 16 MB');
  add('preview.png',await render(doc,{asset}));
  add('editable.svg',await editableSvg(doc,{asset,rights:async id=>cache.has(id)}));
  if(opts.report)add('review.json',JSON.stringify(opts.report,null,2));
  add('README.txt','顺哥分层设计文件\npreview.png 是参考成品。使用支持 SVG 的编辑器打开 editable.svg 可调整文字和图形，字体和行距在不同软件间可能变化，请比对预览。\ndocument.json 是顺哥图层主档，供授权的顺哥工具 reopen 重开，保留原图层标识、几何和锁。素材按 manifest.json 映射。\n宿主须自行安装有权使用的字体，包内不分发字体。不得超出原许可使用素材。校验摘要仅用于检测文件变化，不构成身份或授权证明。\n');
  zip.file('manifest.json',JSON.stringify({format:1,files,assets,fonts:doc.fonts,renderer:'studio-design/1',distribution:'另核授权'},null,2));
  return zip.generateAsync({type:'nodebuffer',compression:'STORE'});
}
async function reopen(buf){
  check(Buffer.isBuffer(buf)&&buf.length<=maxZip,'源包大小无效');
  const zip=await JSZip.loadAsync(buf,{createFolders:false});const names=Object.keys(zip.files);
  check(names.length<=106&&names.every(n=>/^(?:document\.json|manifest\.json|review\.json|preview\.png|editable\.svg|README\.txt|images\/\d+\.png)$/.test(n)),'源包内容异常');
  let total=0;
  for(const n of names){const f=zip.files[n];check(!f.dir&&f.unsafeOriginalName===n&&f._data?.compression?.magic==='\x00\x00','请使用未变更压缩方式的顺哥源包');total+=f._data.uncompressedSize;check(total<=maxZip,'源包展开过大');}
  const get=async (name,max)=>{const item=zip.file(name);check(item&&item._data.uncompressedSize<=max,'源包缺文件或文件过大');return item.async('nodebuffer');};
  const manifest=JSON.parse(await get('manifest.json',65536));
  check(manifest.format===1&&Object.keys(manifest.files).length===names.length-1,'清单不匹配');
  for(const name of names.filter(n=>n!=='manifest.json'))check(sha(await get(name,maxZip))===manifest.files[name]?.sha256,'文件校验失败');
  const doc=validate(JSON.parse(await get('document.json',16*1024*1024)));
  for(const key of ['editable.svg','preview.png','README.txt'])check(names.includes(key),'缺少交付组件');
  const cache=new Map();
  for(const id of Object.keys(doc.assets)){
    const path=manifest.assets[id];check(/^images\/\d+\.png$/.test(path),'素材引用错误');
    cache.set(id,await get(path,12*1024*1024));
  }
  return {doc,asset:async id=>{check(cache.has(id),'素材不存在');return cache.get(id);}};
}
async function animate(doc,opts={}){
  validate(doc);
  const seconds=opts.seconds??3,fps=opts.fps??15;
  check(number(seconds,1,6)&&Number.isInteger(fps)&&number(fps,8,30),'预览时长为 1–6 秒，帧率为 8–30');
  const count=Math.round(seconds*fps),scale=Math.min(1,1280/Math.max(doc.canvas.w,doc.canvas.h));
  return pageFor(doc,{asset:opts.asset,scale,draft:opts.draft},async page=>{
    const encoder=spawn(require('@ffmpeg-installer/ffmpeg').path,['-hide_banner','-loglevel','error','-f','image2pipe','-vcodec','mjpeg','-framerate',String(fps),'-i','pipe:0','-an','-vf','pad=ceil(iw/2)*2:ceil(ih/2)*2','-c:v','libx264','-pix_fmt','yuv420p','-preset','veryfast','-crf','18','-movflags','frag_keyframe+empty_moov','-f','mp4','pipe:1'],{stdio:['pipe','pipe','ignore'],timeout:90000});
    const chunks=[];encoder.stdout.on('data',buf=>chunks.push(buf));
    let failed=false;encoder.stdin.on('error',()=>{failed=true;});encoder.on('error',()=>{failed=true;});
    const done=new Promise(resolve=>encoder.once('close',resolve));
    try{
      for(let frame=0;frame<count;frame++){
        opts.signal?.throwIfAborted();check(!failed&&encoder.exitCode==null,'视频编码未完成');
        await page.evaluate(t=>{
          for(const el of document.querySelectorAll('.layer')){
            const name=el.dataset.layer,type=el.dataset.kind;
            if(type==='rect'||type==='qr')continue;
            const start=name==='hero'?.02:name==='title'?.06:name==='subtitle'?.14:.20;
            const k=Math.min(1,Math.max(0,(t-start)/.32));
            el.dataset.originalOpacity??=el.style.opacity||'1';el.style.opacity=String(Number(el.dataset.originalOpacity)*(1-(1-k)**3));el.style.translate=`0 ${(1-k)**3*innerHeight*.043}px`;
          }
        },frame/(count-1));
        const data=await page.screenshot({type:'jpeg',quality:95});
        await new Promise((resolve,reject)=>encoder.stdin.write(data,e=>e?reject(e):resolve()));
      }
      encoder.stdin.end();check((await done)===0&&!failed&&chunks.length>0,'视频编码失败');return Buffer.concat(chunks);
    }finally{if(encoder.exitCode==null)encoder.kill();}
  });
}
module.exports={bundle,reopen,editableSvg,animate};
