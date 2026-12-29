'use strict';
const sharp=require('sharp');
const linear=Array.from({length:256},(_,i)=>{const x=i/255;return x<=.04045?x/12.92:((x+.055)/1.055)**2.4;});
const lin=x=>linear[Math.round(Math.min(255,Math.max(0,x)))];
const lum=(r,g,b)=>.2126*lin(r)+.7152*lin(g)+.0722*lin(b);
const rgb=b=>sharp(b).removeAlpha().raw().toBuffer();
const intersects=(a,b)=>a.x<b.right&&b.x<a.right&&a.y<b.bottom&&b.y<a.bottom;
// Sample a layer's actual strokes, never its empty layout box. Hide that layer
// to recover its local background; recolor the same glyphs to measure how much
// of the original ink survived higher layers, including transparent overlays.
async function inspectInk(page,metrics,raw,doc){
  const {w,h}=doc.canvas,groups=[];
  const byId=new Map(doc.layers.map(l=>[l.id,l]));
  for(const m of metrics.layers.filter(m=>m.rendered?.trim())){
    const group=groups.find(g=>g.every(n=>!intersects(n.bounds,m.bounds)));
    if(group)group.push(m);else groups.push([m]);
  }
  // Dense stacks must be reviewed, not silently accepted or rendered unboundedly.
  if(groups.length>10){metrics.unmeasured=true;return;}
  const output=await rgb(raw);
  const codes=metrics.layers.filter(m=>byId.get(m.id).type==='qr');
  if(codes.length){
    await page.evaluate(()=>{for(const el of document.querySelectorAll('[data-kind="qr"]')){el.dataset.before=el.style.cssText;el.style.zIndex='2';}});
    const uncovered=await rgb(await page.screenshot({type:'png',timeout:15000}));
    for(const m of codes){
      const b=m.bounds;
      m.obstructed=codes.some(n=>n!==m&&intersects(n.bounds,b));
      for(let y=Math.max(0,b.y);y<Math.min(h,b.bottom)&&!m.obstructed;y++)for(let x=Math.max(0,b.x);x<Math.min(w,b.right);x++){
        const k=(y*w+x)*3;
        if(output[k]!==uncovered[k]||output[k+1]!==uncovered[k+1]||output[k+2]!==uncovered[k+2]){m.obstructed=true;break;}
      }
    }
  }
  for(const group of groups){
    const ids=group.map(m=>m.id);
    const hasEffects=group.some(m=>{const s=byId.get(m.id).style;return s.gradient||s.blur||s.glow;});
    const capture=async mode=>{
      await page.evaluate(({ids,mode})=>{
        document.body.style.backgroundColor=mode==='mask'?'black':'white';
        for(const el of document.querySelectorAll('.layer')){
          el.dataset.before??=el.style.cssText;el.style.cssText=el.dataset.before;
          const span=el.querySelector('span');
          if(span){span.dataset.before??=span.style.cssText;span.style.cssText=span.dataset.before;}
          if(!ids.includes(el.dataset.layer)){if(mode==='mask')el.style.visibility='hidden';continue;}
          if(mode!=='bg'){span.style.backgroundImage='none';span.style.color='inherit';span.style.filter='none';}
          if(mode==='white'||mode==='black')el.style.color=mode;
          if(mode==='mask'){el.style.color='white';el.style.opacity='1';}
          if(mode==='bg')el.style.visibility='hidden';
          if(mode==='probe')el.style.color=parseInt(el.style.color.match(/\d+/)[0],10)<128?'white':'black';
        }
      },{ids,mode});
      return rgb(await page.screenshot({type:'png',timeout:15000}));
    };
    const bg=await capture('bg'),probe=await capture(hasEffects?'black':'probe');
    const white=hasEffects?await capture('white'):output,mask=await capture('mask');
    for(const m of group){
      const s=byId.get(m.id).style,b=m.bounds,red=parseInt(s.fill.slice(1,3),16),delta=hasEffects?255:Math.max(red,255-red);
      const required=m.fontSize*390/w>=18?3:4.5;
      let ink=0,low=0,covered=0,min=Infinity;
      for(let y=Math.max(0,b.y);y<Math.min(h,b.bottom);y++)for(let x=Math.max(0,b.x);x<Math.min(w,b.right);x++){
        const k=(y*w+x)*3,a=mask[k]/255;if(a<.55)continue;
        if(Math.abs(white[k]-probe[k])<delta*a*(s.opacity??1)*.3)covered++;
        // Chromium adjusts edge coverage by ink color. Use only the solid core
        // for contrast, while keeping antialiased edges for occlusion checks.
        if(a<.98)continue;
        ink++;
        const fg=c=>bg[k+c]+(output[k+c]-bg[k+c])/a;
        const f=lum(fg(0),fg(1),fg(2)),back=lum(bg[k],bg[k+1],bg[k+2]);
        const ratio=(Math.max(f,back)+.05)/(Math.min(f,back)+.05);
        if(ratio<required)low++;
        min=Math.min(min,ratio);
      }
      m.ink={samples:ink,covered,low,required,min:ink?Number(min.toFixed(2)):0};
    }
  }
}
module.exports={inspectInk};
