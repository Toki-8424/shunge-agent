'use strict';
const sharp = require('sharp');
const { createHash } = require('node:crypto');
const SIZE = 96, COLS = 6, CELL = SIZE / COLS;
const round = x => Math.round(x * 10000) / 10000;
function error(code) { return Object.assign(new Error(code), {code}); }
function hex(col) { return '#' + col.map(v => Math.round(v).toString(16).padStart(2,'0')).join(''); }
function unpack(s) {
  if (!/^#[0-9a-f]{6}$/i.test(s)) throw error('INVALID_COLOR');
  return [1,3,5].map(i => parseInt(s.slice(i,i+2),16));
}
function distance(a,b) {
  return Math.sqrt((a[0]-b[0])**2+(a[1]-b[1])**2+(a[2]-b[2])**2) / (255*Math.sqrt(3));
}
function box(region,w,h) {
  const {x,y,w:rw,h:rh}=region;
  if (![x,y,rw,rh].every(Number.isFinite) || x<0 || y<0 || rw<=0 || rh<=0 || x+rw>1.000001 || y+rh>1.000001) throw error('INVALID_REGION');
  let left=Math.floor(x*w),top=Math.floor(y*h);
  if(left>=w||top>=h)throw error('INVALID_REGION');
  return {left,top,width:Math.min(w-left,Math.max(1,Math.round(rw*w))),height:Math.min(h-top,Math.max(1,Math.round(rh*h)))};
}
// Compute local signatures from a flattened, EXIF-oriented raster. No path or remote input.
async function analyze(buffer,{region}={}) {
  if(!Buffer.isBuffer(buffer)||!buffer.length||buffer.length>24*1024*1024)throw error('UNREADABLE');
  let w,h,pixels;
  try {
    const image=sharp(buffer,{limitInputPixels:36000000,failOn:'error'});
    const meta=await image.metadata();
    if(!['png','jpeg','webp','gif','avif','heif'].includes(meta.format)) throw error('UNREADABLE');
    w=meta.width;h=meta.height;
    if([5,6,7,8].includes(meta.orientation))[w,h]=[h,w];
    image.autoOrient().flatten({background:'#ffffff'}).toColourspace('srgb');
    if(region){const crop=box(region,w,h);image.extract(crop);w=crop.width;h=crop.height;}
    pixels=await image.resize(SIZE,SIZE,{fit:'fill'}).removeAlpha().raw().toBuffer();
    if(pixels.length!==SIZE*SIZE*3)throw error('UNREADABLE');
  } catch(e){throw error(e.code==='INVALID_REGION'?'INVALID_REGION':'UNREADABLE');}
  const histogram=new Map(),grid=Array.from({length:COLS**2},()=>[0,0,0,0]);
  const luma=new Float32Array(SIZE**2);
  let bright=0,dark=0,sum=0,xsum=0,ysum=0;
  for(let i=0;i<SIZE*SIZE;i++){
    const x=i%SIZE,y=Math.floor(i/SIZE),r=pixels[i*3],g=pixels[i*3+1],b=pixels[i*3+2];
    const key=(r>>5)*64+(g>>5)*8+(b>>5),bucket=histogram.get(key)||[0,0,0,0];
    bucket[0]+=r;bucket[1]+=g;bucket[2]+=b;bucket[3]++;histogram.set(key,bucket);
    const cell=grid[Math.floor(y/CELL)*COLS+Math.floor(x/CELL)];
    cell[0]+=r;cell[1]+=g;cell[2]+=b;
    const light=luma[i]=(.2126*r+.7152*g+.0722*b)/255;
    if(light>.8)bright++;if(light<.2)dark++;
    const weight=(x?Math.abs(light-luma[i-1]):0)+(y?Math.abs(light-luma[i-SIZE]):0);
    cell[3]+=weight;sum+=weight;xsum+=(x+.5)*weight;ysum+=(y+.5)*weight;
  }
  const bins=Array.from(histogram.entries()).sort((a,b)=>b[1][3]-a[1][3]);
  const palette=bins.slice(0,6).map(([,bucket])=>({hex:hex(bucket.slice(0,3).map(v=>v/bucket[3])),ratio:round(bucket[3]/SIZE**2)}));
  const x=sum?round(xsum/sum/SIZE):.5,y=sum?round(ysum/sum/SIZE):.5;
  const layout=sum<1?'平色':(y<.37?'上':y>.63?'下':'')+(x<.37?'左':x>.63?'右':'')||'居中';
  const cells=grid.map(([r,g,b,v])=>[hex([r,g,b].map(n=>n/CELL**2)),sum?round(v/sum):0]);
  return {encoder:'local-rgb-edge-1',width:w,height:h,hash:createHash('sha256').update(buffer).update(JSON.stringify(region?[region.x,region.y,region.w,region.h]:[])).digest('hex'),
    palette,layout,focus:{x,y},bright:round(bright/SIZE**2),dark:round(dark/SIZE**2),
    quiet:round(cells.filter(c=>c[1]<.005).length/cells.length),cells,
    histogram:Object.fromEntries(bins.map(([k,b])=>[k,round(b[3]/SIZE**2)])),
    limitation:'按明暗边缘估算重心及低细节区，不能证明人物、字体或实际留白。'};
}
function compare(a,b) {
  if(!a || !b || a.encoder!==b.encoder)return null;
  if(a.hash===b.hash)return {image:1,color:1,layout:1};
  const overlap=Object.keys(a.histogram).reduce((s,k)=>s+Math.min(a.histogram[k],b.histogram[k]||0),0);
  let d=0,edge=0;
  for(let i=0;i<a.cells.length;i++){
    d+=distance(unpack(a.cells[i][0]),unpack(b.cells[i][0]));
    edge+=Math.min(a.cells[i][1],b.cells[i][1]);
  }
  const color=Math.min(1,overlap),image=1-d/a.cells.length;
  const bothFlat=a.layout==='平色' && b.layout==='平色';
  const layout=bothFlat?image:.55*image+.45*Math.min(1,edge);
  return {image:round(image**3),color:round(color),layout:round(layout)};
}
function colorScore(features,query) {
  const rgb=unpack(query);
  return Math.max(...features.palette.map(p=>Math.exp(-22*distance(unpack(p.hex),rgb)**2)*(.55+.45*Math.sqrt(p.ratio))));
}
module.exports={analyze,compare,colorScore,error,round};
