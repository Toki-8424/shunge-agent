'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {create,render,patch,bundle,reopen,editableSvg,review}=require('./');
const poster=`<svg width="720" height="960" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <linearGradient id="paper" x2="0" y2="100%"><stop offset="0" stop-color="#FFF8E5"/><stop offset="1" stop-color="#F8D4AC"/></linearGradient>
    <radialGradient id="sun"><stop stop-color="#FFDA74"/><stop offset="1" stop-color="#F46B43"/></radialGradient>
    <filter id="soft"><feGaussianBlur stdDeviation="6"/></filter>
    <filter id="halo"><feDropShadow dx="0" dy="0" stdDeviation="12" flood-color="#FFBE51" flood-opacity="0.6"/></filter>
  </defs>
  <rect width="720" height="960" fill="url(#paper)"/>
  <g fill="#153D46">
    <text id="series" x="54" y="74" font-size="19" letter-spacing="3">FIELD NOTES     /     03</text>
    <text id="title" x="48" y="218" font-family="serif" font-size="106" font-weight="700">潮汐来信</text>
    <text id="subtitle" x="56" y="283" font-size="25" letter-spacing="5">海岸自然观测手记</text>
    <line x1="54" y1="99" x2="666" y2="99" stroke="#153D46" stroke-width="2"/>
  </g>
  <circle id="sunlight" cx="470" cy="496" r="156" fill="url(#sun)" filter="url(#halo)"/>
  <g transform="translate(108 374)" opacity="0.8" fill="#153D46">
    <path d="M0 8 Q34 5 46 30 Q67 0 94 3 Q57 15 46 44 Q31 19 0 8 Z"/>
    <path d="M119 39 Q137 37 149 49 Q161 29 180 28 Q160 37 150 59 Q134 44 119 39 Z"/>
  </g>
  <ellipse cx="453" cy="585" rx="200" ry="10" fill="#FFF1BB" filter="url(#soft)"/>
  <polygon points="0,540 134,494 308,597 720,579 720,960 0,960" fill="#739C8F"/>
  <path d="M0 625 Q96 684 277 633 T720 605 V960 H0 Z" fill="#32767C"/>
  <path d="M0 649 Q105 737 342 677 T720 659 V960 H0 Z" fill="#153D46"/>
  <polyline points="0 713 126 736 240 724 442 687 603 686 720 700" stroke="#FFC18C" stroke-width="2" fill="none"/>
  <text id="date" x="54" y="843" font-size="54" font-family="serif" fill="#FFF8E5">06. 18    /    16:00</text>
  <text x="56" y="898" font-size="24" fill="#FFF8E5">东湾湿地     ·     潮间带观察站</text>
</svg>`;
test('安全 SVG 输入转成旧图层后可修改、验收、导出与还原',async()=>{
  const doc=create({svg:poster});assert.equal(doc.schema,1);assert.equal(doc.layers.length,15);
  assert.ok(doc.layers.every(l=>['path','rect','text'].includes(l.type)));
  const byId=id=>doc.layers.find(l=>l.id===id);
  assert.equal(byId('sunlight').style.glow.blur,12);assert.equal(byId('title').style.fill,'#153D46');
  const bird=doc.layers[6];assert.equal(bird.box.x,108);assert.equal(bird.box.w,94);
  assert.equal(patch(doc,[{op:'move',layer:bird.id,x:125,y:360}]).layers[6].box.x,125);
  assert.ok(!JSON.stringify(doc).includes('<svg'));
  const report=await review(doc,{approvedFacts:true,approvedVisual:true,approvedRights:true});
  assert.ok(report.pass,JSON.stringify(report.issues));
  const updated=patch(doc,[{op:'replaceText',layer:'title',value:'潮起东湾'},{op:'setStyle',layer:'sunlight',style:{gradient:null,fill:'#55BBCC'}}]);
  const before=await render(doc);assert.ok(!before.equals(await render(updated)));
  const reopened=await reopen(await bundle(doc));assert.ok(before.equals(await render(reopened.doc)));
  const svg=String(await editableSvg(updated));assert.match(svg,/潮起东湾/);assert.doesNotMatch(svg,/<script|onload|foreignObject/);
});
test('输入拒绝外链、事件、声明、异构语法、循环引用及资源超限',()=>{
  const root=content=>`<svg viewBox="0 0 500 500">${content}</svg>`;
  const rect='<rect width="300" height="200"/>';
  for(const bad of ['<script/>','<foreignObject/>','<image href="file:///etc/passwd"/>','<use href="#self"/>','<style/>','<g onload="alert(1)"/>','<path d="M1 1 L1 3" style="fill:red"/>','<text x="10" y="10">&lt;</text>','<!DOCTYPE svg>','<?xml version="1.0"?>','<g fill="url(https://example.org)"/>','<g filter="url(#self)" id="self"/>','<g transform="rotate(2)"/>','<g fill="red;url(a)"/>','<g fill="#fff" fill="#000"/>','<g></svg>','<rect width="1e30" height="1"/>','<g>'.repeat(16)+rect+'</g>'.repeat(16),rect.repeat(512),'<defs/>'.repeat(1200),'星'.repeat(45000)])assert.throws(()=>create({svg:root(rect+bad)}),{code:'INVALID'},bad.slice(0,40));
  assert.throws(()=>create({svg:root(rect),layers:[]}));assert.throws(()=>create({svg:root(rect),w:400}));
  const translated=create({svg:root(`<g opacity="0.5" transform="translate(12,13)"><g opacity="0.5">${rect}</g></g>`)}).layers[0];
  assert.deepEqual(translated.box,{x:12,y:13,w:300,h:200});assert.equal(translated.style.opacity,.25);
});
module.exports={poster};
