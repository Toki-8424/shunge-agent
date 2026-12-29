'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const sharp=require('sharp');
const JSZip=require('jszip');
const {create,patch,review,bundle,render,reopen,guidance}=require('./');
const approved={approvedFacts:true,approvedRights:true,approvedVisual:true};
const layer=(id,style,box=[0,0,720,960],extra={})=>{
  const [x,y,w,h]=box;
  return {type:'rect',id,box:{x,y,w,h},style:{fill:'#FFFFFF',...style},...extra};
};
const linear=(colors,angle=90)=>({type:'linear',colors,angle});
const circle='M50 0 A50 50 0 1 1 50 100 A50 50 0 1 1 50 0 Z';
function aurora(){
  const layers=[];
  const add=(...args)=>layers.push(layer(...args));
  const text=(id,value,box,fontSize,style)=>add(id,{fontSize,...style},box,{type:'text',text:value});
  const path=(id,d,box,style)=>add(id,style,box,{type:'path',d});
  add('sky',{gradient:linear(['#070E24','#13284F','#519599','#D6AE88','#141B34'])});
  path('light','M-5 6 Q10 66 41 50 T110 2 L110 60 Q71 31 41 69 T-5 18 Z',[0,90,720,610],{fill:'#61FFCA',blur:27,opacity:.6});
  path('haze','M-10 0 Q30 72 61 30 T110 6 V40 Q76 12 57 50 T-10 20 Z',[0,220,720,455],{fill:'#86F7EF',blur:18,opacity:.46});
  add('stars',{mask:{d:'M4 6 H73 V41 H49 V49 H4 Z',invert:true},texture:{type:'stars',seed:812,count:830,size:2.4}},[0,0,720,620]);
  add('moon',{gradient:linear(['#FFF8D8','#FCA972'],65),mask:{d:circle}},[430,345,162,162]);
  add('craters',{fill:'#7F391B',opacity:.45,texture:{type:'grain',count:3000,seed:77,size:1.4},mask:{d:circle}},[430,345,162,162]);
  path('orbit','M6 84 C-3 58 76 9 93 20 C106 29 28 98 6 84 Z',[270,227,450,398],{fill:'none',stroke:'#FFDBA4',strokeWidth:1.6,glow:{color:'#FFCB92',blur:3}});
  path('star','M50 12 Q54 46 77 50 Q54 54 50 88 Q46 54 23 50 Q46 46 50 12 Z',[346,372,78,78],{glow:{color:'#FFF8A3',blur:6}});
  path('peaks','M0 48 L18 30 L25 36 L41 5 L45 11 L48 8 L69 44 L83 33 L100 41 V100 H0 Z',[0,455,720,360],{gradient:linear(['#EAD5B5','#467387','#1A3653'])});
  path('shadows','M0 53 L18 30 L13 52 L27 40 L41 5 L39 22 L42 26 L38 30 L51 54 L56 41 L69 44 L83 33 L79 46 L100 37 V100 H0 Z',[0,455,720,360],{gradient:linear(['#2D586E','#0A1531'])});
  path('ridge','M0 3 Q33 47 65 19 T100 8 V100 H0 Z',[0,587,720,373],{fill:'#08112A'});
  text('kicker','N° 07    /    POLAR   OBSERVATORY',[52,42,620,46],19,{spacing:3});
  add('rule',{opacity:.5},[52,104,616,1]);
  text('title','极夜微光',[43,117,640,144],111,{font:'serif',weight:700,spacing:9,gradient:linear(['#FFF5CF','#AAFCFF'],13),glow:{color:'#69BCFC',blur:9,opacity:.45}});
  text('subtitle','冬 季 星 空 观 测 计 划',[54,259,606,50],24,{spacing:2});
  text('date','12. 21    /    20:30',[50,740,610,94],56,{font:'serif',weight:600,fill:'#FFE5BB'});
  text('place','北境天文台      ·      山巅观测区',[54,844,610,50],24,{spacing:2});
  return create({w:720,h:960,layers});
}
function change(doc,layer,style){return patch(doc,[{op:'setStyle',layer,style}]);}
test('扩展图层、修改批次与受控参数边界',()=>{
  const layers=Array.from({length:512},(_,i)=>layer('r'+i,{}));
  const doc=create({layers});
  assert.ok(patch(doc,layers.map(l=>({op:'hide',layer:l.id,value:true}))).layers.every(l=>l.hidden));
  assert.throws(()=>create({layers:[...layers,layer('extra',{})]}));
  assert.throws(()=>patch(doc,Array(513).fill({op:'hide',layer:'r0',value:true})));
  const sky=aurora();
  for(const style of [{blur:Infinity},{blur:65},{glow:{color:'url(file:///x)',blur:2}},{mask:{d:circle+'" onload="'}},{mask:{d:circle,invert:'true'}},{texture:{type:'stars',count:5001}},{texture:{type:'grain',seed:1.5}},{texture:{type:'grain',href:'https://example.invalid'}},{filter:'<script>'}])assert.throws(()=>change(sky,'stars',style));
  assert.throws(()=>create({layers:layers.slice(0,5).map(l=>({...l,style:{...l.style,texture:{type:'grain',count:5000}}}))}));
  assert.throws(()=>change(sky,'title',{gradient:linear(['#000000','url(x)'])}));
  assert.match(guidance,/stars/);
});
test('实际像素验证遮罩正反、模糊和发光',async()=>{
  const doc=create({w:160,h:160,layers:[layer('bg',{fill:'#000000'},[0,0,160,160]),layer('disc',{mask:{d:circle}},[0,0,160,160])]});
  const pixels=async d=>sharp(await render(d)).removeAlpha().raw().toBuffer();
  const a=await pixels(doc),b=await pixels(change(doc,'disc',{mask:{d:circle,invert:true}}));
  const center=(80*160+80)*3;
  assert.deepEqual([a[0],a[center],b[0],b[center]],[0,255,255,0]);
  const spot=create({w:160,h:160,layers:[doc.layers[0],layer('square',{},[0,0,160,160],{type:'path',d:'M30 30 H70 V70 H30 Z'})]});
  const edge=(80*160+42)*3;
  const blur=await pixels(change(spot,'square',{blur:9})),glow=await pixels(change(spot,'square',{glow:{color:'#FF0000',blur:9}}));
  assert.ok(blur[edge]>15&&blur[edge]<128);assert.ok(glow[edge]>15&&glow[edge+1]===0);
});
test('渐变文字验收、效果源包重开、可编辑 SVG 内部引用与确定性',async()=>{
  const doc=aurora(),report=await review(doc,approved);
  assert.ok(report.pass,JSON.stringify(report.issues));
  const dim=await review(change(doc,'title',{gradient:linear(['#071330','#152040'])}),approved);
  assert.ok(dim.issues.some(i=>i.layer==='title'&&i.code==='CONTRAST'));
  const zip=await bundle(doc),opened=await reopen(zip),raw=await JSZip.loadAsync(zip);
  assert.deepEqual(opened.doc,doc);
  const png=await render(opened.doc);
  assert.ok(png.equals(await raw.file('preview.png').async('nodebuffer')));
  assert.ok(!png.equals(await render(change(doc,'stars',{texture:{...doc.layers[3].style.texture,seed:813}}))));
  const svg=await raw.file('editable.svg').async('text');
  for(const tag of ['<mask','<feGaussianBlur','<feDropShadow','<circle','<text','url(#paint-title)','极夜微光'])assert.ok(svg.includes(tag),tag);
  assert.doesNotMatch(svg,/<script|onload=|NaN/);
  for(const [,id] of svg.matchAll(/url\(#([^)]+)\)/g))assert.ok(svg.includes(`id="${id}"`),id);
});
module.exports={aurora};
