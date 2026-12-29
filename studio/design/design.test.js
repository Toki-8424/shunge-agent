'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const sharp=require('sharp');
const JSZip=require('jszip');
const {spawnSync}=require('node:child_process');
const {create,validate,patch,render,review,diff,bundle,reopen,animate}=require('./');
const url='https://example.org/';
const spec={title:'星河实验室招生直播主题开放日活动即将正式开始',school:'星河书院',subtitle:'把课堂打开，让好奇走进来。',date:'05.25   09:00 – 12:00',location:'校园南门 · 接待大厅',action:'扫码预约，带上你的好奇心。',qrUrl:url};
const cleared={approvedFacts:true,approvedRights:true,approvedVisual:true,expectedQr:url};
const sample=()=>sharp({create:{width:1200,height:800,channels:3,background:'#6AA8E3'}}).png().toBuffer();
const get=(d,id)=>d.layers.find(l=>l.id===id);

test('图层合同拒绝越界、外部资源、样式注入和非法二维码',()=>{
  assert.throws(()=>create({w:0}),/画布/);
  assert.throws(()=>create({assetRef:'file:///invalid/example'}),/素材/);
  assert.throws(()=>create({palette:['url(a)','#FFFFFF']}),/色板/);
  assert.throws(()=>create({qrUrl:'javascript:void 0'}),/二维码/);
  assert.throws(()=>patch(create(spec),[{op:'move',layer:'title',x:-2,y:0}]),/越过/);
  assert.throws(()=>patch(create(spec),[{op:'setStyle',layer:'title',style:{fill:'#ffffff;'}}]),/颜色/);
  const d=create(spec);d.layers.push(d.layers[0]);assert.throws(()=>validate(d),/重复/);
});
test('锁、跨版主档、单批原子性及撤回重用',()=>{
  const original=create(spec),locked=patch(original,[{op:'lock',layer:'date',value:true}]);
  const action={op:'replaceText',layer:'date',value:'05.17'};
  assert.throws(()=>patch(locked,[action]),{code:'LOCKED'});
  assert.throws(()=>patch(locked,[{op:'lock',layer:'date',value:false}]),{code:'LOCKED'});
  const newDoc=patch(locked,[{op:'lock',layer:'date',value:false},action],{allowUnlock:true});
  assert.equal(get(newDoc,'date').text,'05.17');assert.equal(get(original,'date').text,spec.date);
  assert.throws(()=>patch(original,[action,{op:'move',layer:'school',x:-20,y:42}]));assert.equal(get(original,'date').text,spec.date);
  const copy={op:'copy',layer:'date',version:'v5'};
  assert.throws(()=>patch(original,[copy],{versions:{v5:locked}}),{code:'LOCKED'});
  const combined=patch(original,[copy],{versions:{v5:newDoc}});assert.equal(get(combined,'date').sourceVersion,'v5');assert.equal(get(combined,'date').text,'05.17');
  const group=structuredClone(original);get(group,'date').parent='footer';get(group,'footer').lock=true;
  assert.throws(()=>patch(group,[action]),{code:'LOCKED'});
  assert.throws(()=>patch(original,[copy],{versions:{v5:group}}),{code:'LOCKED'});
});
test('渲染三张真实预览和可点选标注的色卡',async()=>{
  const results=[];for(const theme of ['paper','orbit','garden','swatches']){
    const doc=create({...spec,theme});const img=await render(doc,{scale:.5,annotations:[{box:{x:.4,y:.4,w:.3,h:.2}}]});
    const {width,format}=await sharp(img).metadata();assert.equal(width,540);assert.equal(format,'png');results.push(img.length);
  }assert.equal(new Set(results).size,4);
});
test('版面验收针对长标题、实际二维码、尺寸、待核事实与压字',async()=>{
  const doc=create(spec);const result=await review(doc,{...cleared,expected:{title:spec.title}});
  assert.equal(result.pass,true,JSON.stringify(result.issues));
  const bad=patch(doc,[{op:'replaceText',layer:'title',value:'x'.repeat(3400)},{op:'setStyle',layer:'subtitle',style:{fill:doc.palette[0]}},{op:'setBox',layer:'action',box:get(doc,'date').box}]);
  const blocked=await review(bad,{expectedQr:'https://example.org/wrong',print:{dpi:300,bleed:2,colorSpace:'CMYK'}});
  assert.equal(blocked.pass,false);for(const c of ['FACTS','VISUAL','RIGHTS','BAD_QR','CONTRAST','OVERLAP','PRINT','SMALL_TEXT'])assert.ok(blocked.issues.some(i=>i.code===c),c);
});
test('单改日期只作用于允许文字框，拒绝放大框绕过',async()=>{
  const doc=create(spec);const changed=patch(doc,[{op:'replaceText',layer:'date',value:'05.31'}]);
  const result=await diff(doc,changed,{layers:['date']});assert.equal(result.outside,0);assert.ok(result.inside>0);
  assert.equal((await diff(doc,changed,{layers:['title']})).pass,false);
  assert.equal((await diff(doc,patch(doc,[{op:'setBox',layer:'date',box:{x:0,y:0,w:1080,h:1440}}]),{layers:['date']})).pass,false);
});
test('源包校验素材分发权，可重开、重编和重新导出，拒绝篡改',async()=>{
  const asset=sample;const doc=create({...spec,title:'<校园> & 新作',assetRef:'fixture1'});
  await assert.rejects(bundle(doc,{asset}),{code:'DENIED'});
  const zip=await bundle(doc,{asset,rights:async id=>id==='fixture1'});
  const opened=await reopen(zip);assert.deepEqual(opened.doc,doc);
  const raw=await JSZip.loadAsync(zip);const svg=await raw.file('editable.svg').async('text');assert.match(svg,/<text/);assert.match(svg,/&lt;校园&gt;/);assert.doesNotMatch(svg,/<script/);
  const next=patch(opened.doc,[{op:'replaceText',layer:'title',value:'新标题'}]);assert.ok((await render(next,{asset:opened.asset})).length>2000);
  raw.file('document.json','{}');await assert.rejects(reopen(await raw.generateAsync({type:'nodebuffer'})),/校验/);
});
test('有方向信息的 JPEG 去除元数据后重开，精确复现高清图',async()=>{
  const doc=create({title:'开放日',assetRef:'fixture',w:300,h:400});
  const pixels=Buffer.alloc(451*673*3);for(let i=0;i<pixels.length;i++)pixels[i]=(i*7+i%91)%256;
  const bytes=await sharp(pixels,{raw:{width:451,height:673,channels:3}}).jpeg().withMetadata({orientation:6}).toBuffer();
  const opts={asset:async()=>bytes,rights:async()=>true};
  const [before,zip]=await Promise.all([render(doc,opts),bundle(doc,opts)]);
  const opened=await reopen(zip);assert.equal((await sharp(await opened.asset('fixture')).metadata()).orientation,undefined);
  assert.ok(before.equals(await render(opened.doc,opened)));
});
test('分层短视频输出 H.264，解码实际帧且没有音频',async()=>{
  const bytes=await animate(create({...spec,w:432,h:576}),{fps:8,seconds:1});assert.equal(bytes.subarray(4,8).toString(),'ftyp');
  const result=spawnSync(require('@ffmpeg-installer/ffmpeg').path,['-hide_banner','-i','pipe:0','-f','framemd5','pipe:1'],{input:bytes});
  assert.equal(result.status,0);assert.match(result.stderr.toString(),/Video: h264/);assert.doesNotMatch(result.stderr.toString(),/Audio:/);
  const frames=result.stdout.toString().split('\n').filter(s=>/^0,/.test(s));assert.equal(frames.length,8);assert.notEqual(frames[0].split(',').at(-1),frames.at(-1).split(',').at(-1));
});
