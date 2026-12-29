'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const JSZip=require('jszip');
const {create,patch,review,bundle,render,reopen,guidance}=require('./');
const clear={approvedFacts:true,approvedRights:true,approvedVisual:true};
function night(){
  const layers=[];
  function add(type,id,x,y,w,h,fill,style={},attrs={}){layers.push({id,type,box:{x,y,w,h},style:{fill,...style},...attrs});}
  const label=(id,x,y,w,h,text,size,style={})=>add('text',id,x,y,w,h,'#FFF3D6',{fontSize:size,...style},{text});
  const path=(id,x,y,w,h,d,fill,style)=>add('path',id,x,y,w,h,fill,style,{d});
  add('rect','dusk',0,0,720,960,'#091730',{gradient:{type:'linear',angle:90,colors:['#081729','#183E57','#35748B','#101C31']}});
  label('school',52,40,610,40,'星河书院     /     秋季天文开放夜',21,{weight:500,spacing:2});
  add('rect','line',52,92,616,1,'#B6D5D9',{opacity:.5});
  label('title',45,114,630,174,'星河入梦',110,{font:'serif',spacing:8,weight:700,lineHeight:1.23,valign:'top'});
  label('subtitle',54,256,500,62,'把城市的灯光留在山下',25,{spacing:4});
  add('rect','gold-glow',302,86,418,592,'#FFEBCA',{gradient:{type:'radial',colors:['#F7C567','#FFD587','#EBAE44'],alphas:[.4,.12,0],cx:.55,cy:.7,r:.49}});
  add('rect','moon',393,340,204,204,'#FFDA85',{radius:102,gradient:{type:'linear',angle:82,colors:['#FFF6DB','#FBBD53']}});
  path('orbit',8,168,704,491,'M1 80 C18 41 64 27 86 26 Q99 25 92 43','none',{stroke:'#FFE8B4',strokeWidth:1.2,opacity:.64});
  for(const [i,[x,y,r]] of [[122,417,16],[568,291,20],[368,354,7],[632,426,9],[231,335,6],[97,494,7]].entries())path('star'+i,x,y,r,r,'M50 0 Q53 47 100 50 Q53 53 50 100 Q47 53 0 50 Q47 47 50 0 Z','#FFF4DB');
  path('ridge',0,413,720,355,'M0 60 Q13 42 31 46 L48 20 L61 32 L71 16 L100 38 V100 H0 Z','#487586',{gradient:{type:'linear',angle:112,colors:['#76A4AD','#1A445C']}});
  path('fold',0,445,720,343,'M0 37 L16 12 L40 51 L62 42 Q80 20 100 18 V100 H0 Z','#1A3F55');
  path('ground',0,525,720,435,'M0 32 Q27 40 55 19 T100 0 V100 H0 Z','#081729');
  path('trail',0,567,720,252,'M76 3 C63 11 43 18 58 31 S57 47 49 54 Q28 72 13 76 C28 71 51 60 53 54 C68 46 61 37 59 33 Q45 23 76 3 Z','#E9BA71');
  label('date',50,782,560,85,'10. 18   /   19:30',53,{font:'serif',spacing:2,weight:600});
  label('location',54,871,570,45,'山顶观测台      ·      请带上你的第一颗愿望',22,{spacing:1});
  return create({w:720,h:960,layers});
}
test('自由路径只接收几何，禁止脚本、越界样式和无限参数',()=>{
  const doc=night();assert.match(guidance,/path/);
  for(const d of ['M0 0 L1 1" onload="','M1 1 Q2 2','M0 0 L1e99 2','M5 5 A10 10 0 3 5 2 4','M1 1'+' L1 1'.repeat(201)])assert.throws(()=>patch(doc,[{op:'setPath',layer:'trail',d}]),/路径/);
  for(const style of [{opacity:1.01},{stroke:'url(https://example.org)'},{gradient:{type:'radial',colors:['#000000','script']}},{gradient:{type:'linear',colors:['#EEEEEE','#000000'],alphas:[1]}}])assert.throws(()=>patch(doc,[{op:'setStyle',layer:'trail',style}]));
});
test('虚构中文天文夜海报光晕与留白不误报，分层矢量重开保真',async()=>{
  const doc=night(),result=await review(doc,clear);assert.ok(result.pass,JSON.stringify(result.issues));
  const thumb=await render(doc),zip=await bundle(doc),copy=await reopen(zip);
  assert.ok((await render(copy.doc)).equals(thumb));
  const svg=await (await JSZip.loadAsync(zip)).file('editable.svg').async('string');
  for(const tag of ['<path','radialGradient','linearGradient','星河入梦','stroke-width="1.2"','stop-opacity="0.4"'])assert.ok(svg.includes(tag),tag);
  assert.ok(!svg.includes('<script'));assert.ok(!svg.includes('NaN'));
});
test('真实笔画压盖、渐变低对比、文字框空白区域和码边界均单独检查',async()=>{
  const label={type:'text',id:'label',box:{x:20,y:32,w:470,h:82},text:'星河',style:{fill:'#142340',fontSize:52,weight:700}};
  const decoration={type:'rect',id:'gold',box:{x:240,y:50,w:200,h:38},style:{fill:'#A96E22',radius:19}};
  const doc=create({w:512,h:256,layers:[label,decoration]});
  assert.ok((await review(doc,clear)).pass);
  const covered=await review(patch(doc,[{op:'move',layer:'gold',x:20,y:60}]),clear);
  assert.ok(covered.issues.some(x=>x.code==='OVERLAP'&&x.layer==='label'));
  const dim=await review(patch(doc,[{op:'setStyle',layer:'label',style:{opacity:.16}}]),clear);
  assert.ok(dim.issues.some(x=>x.code==='CONTRAST'));
  const grad={type:'rect',id:'gradient',box:{x:0,y:0,w:512,h:256},style:{fill:'#FFFFFF',gradient:{type:'linear',colors:['#142340','#FFFFFF']}}};
  const clash=await review(create({w:512,h:256,layers:[grad,label]}),clear);
  assert.ok(clash.issues.some(x=>x.code==='CONTRAST'));
  const url='https://example.org/',qr={type:'qr',id:'qr',box:{x:280,y:35,w:205,h:205},text:url,style:{fill:'#FFFFFF'}};
  const speck={...decoration,box:{x:283,y:44,w:6,h:6}};
  const code=await review(create({w:512,h:256,layers:[label,qr,speck]}),{...clear,expectedQr:url});
  assert.ok(code.issues.some(x=>x.layer==='qr'&&x.code==='OVERLAP'));
});
module.exports={night};
