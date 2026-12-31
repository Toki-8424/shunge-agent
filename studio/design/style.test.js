'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const d=require('./');
const ids=['s1','s2','s3'];
const spec={title:'春天，来学校走走',school:'星河实验学校',subtitle:'校园开放日 · 一起发现孩子的兴趣',
  date:'2027年4月10日 09:00',location:'星河校区 · 东门集合',action:'欢迎全家参加',qrUrl:'https://example.org/'};
const layer=(doc,id)=>doc.layers.find(l=>l.id===id);
const alternate='校园科技成果发布会';

test('旧稿、素材、锁定层、自由文案和二维码',()=>{
  const orig=d.create({...spec,assetRef:'asset1'}),ref=structuredClone(orig);
  assert.deepEqual(d.reviewStyle(orig),{ok:true,issues:[]});
  assert.throws(()=>d.applyStyle(orig,'constructor'));
  const locked=d.patch(orig,[{op:'lock',layer:'school',value:true}]);
  assert.throws(()=>d.applyStyle(locked,'s1'),{code:'LOCKED'});
  let doc=orig;
  for(const id of ids){
    doc=d.applyStyle(doc,id);
    assert.equal(doc.styleId,id);
    assert.deepEqual(d.applyStyle(doc,id),doc);
    assert.deepEqual(doc.assets,ref.assets);
    assert.equal(layer(doc,'hero').assetRef,'asset1');
    for(const l of ref.layers.filter(l=>l.text))assert.equal(layer(doc,l.id).text,l.text);
    assert.ok(doc.layers.length<=512);
    assert.ok(d.reviewStyle(doc).ok);
    assert.ok(!d.reviewStyle(d.patch(doc,[{op:'hide',layer:doc.layers[0].id,value:true}])).ok);
    assert.ok(!d.reviewStyle(d.patch(doc,[{op:'setStyle',layer:'title',style:{fill:'#FF0000'}}])).ok);
  }
  assert.deepEqual(orig,ref);
  const free=d.create({layers:[{...layer(orig,'title'),id:'headline'},layer(orig,'hero')]});
  const next=d.applyStyle(free,'s2');
  assert.equal(layer(next,'headline').text,spec.title);
  assert.deepEqual(next.assets,free.assets);
});

test('按题材构图，单改标题保留旧版图形',()=>{
  for(const id of ids){
    const plain=d.applyStyle(d.create(spec),id);
    const science=d.applyStyle(d.create({...spec,title:alternate}),id);
    const shapes=doc=>doc.layers.filter(l=>l.type==='path');
    assert.notDeepEqual(shapes(plain),shapes(science));
    for(const [doc,value] of [[plain,alternate],[science,spec.title]]){
      const edited=d.patch(doc,[{op:'replaceText',layer:'title',value}]);
      assert.deepEqual(shapes(edited),shapes(doc));
      assert.deepEqual(d.reviewStyle(edited),{ok:true,issues:[]});
    }
  }
});

test('退稿换版保留原文、素材和扫码，拒绝锁定层',()=>{
  for(const id of ids){
    const doc=d.applyStyle(d.create({...spec,assetRef:'image1'}),id);
    const next=d.applyStyle(doc,id,{retry:true});
    assert.equal(next.styleId,id);
    assert.deepEqual(d.reviewStyle(next),{ok:true,issues:[]});
    assert.notDeepEqual(next.layers.filter(l=>l.d),doc.layers.filter(l=>l.d));
    assert.deepEqual(next.assets,doc.assets);
    for(const l of doc.layers.filter(l=>l.text))assert.equal(layer(next,l.id).text,l.text);
    const locked=d.patch(doc,[{op:'lock',layer:'title',value:true}]);
    assert.throws(()=>d.applyStyle(locked,id,{retry:true}),{code:'LOCKED'});
  }
});

test('离线渲染三套横竖方稿，实测文字和扫码',async()=>{
  const failures=[];
  for(const [w,h,title] of [[1280,720,spec.title],[720,960,spec.title],[720,720,alternate],[1280,720,alternate]]){
    for(const id of ids){
      const doc=d.applyStyle(d.create({...spec,w,h,title}),id);
      const result=await d.review(doc,{approvedFacts:true,approvedRights:true,approvedVisual:true,expectedQr:spec.qrUrl,expected:{title}});
      if(!result.pass)failures.push({id,w,h,title,issues:result.issues});
    }
  }
  assert.deepEqual(failures,[]);
});
