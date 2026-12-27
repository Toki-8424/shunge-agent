'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const {renderDraft, renderStyles, renderEditor, inspectLayout} = require('./art');

function imageFixture(ui,svg) {
  for(const key of ['picture','pictureNote','undoPicture','removePicture','kind']) ui[key]={};
  ui.kind.value='photo';
  const slots={};
  const query=svg.querySelector;
  svg.querySelector=selector=>{
    if(selector.startsWith('circle')) return {setAttribute(){}};
    if(!selector.startsWith('[data-slot')) return query(selector);
    return slots[selector]??={children:[],get childElementCount(){return this.children.length;},replaceChildren(...nodes){this.children=nodes;}};
  };
}

for (const style of ['A','B','C']) {
  test(`poster ${style} exposes six editable fields and no external assets`,()=>{
    const data = {style,title:'家长公开课',subtitle:'了解校园',school:'某校待确认',time:'时间待定',platform:'平台待定',action:'了解更多'};
    const svg = renderDraft(data);
    assert.match(svg,/width="1080" height="1920"/);
    assert.match(svg,/具体信息以校方发布为准/);
    assert.match(svg,/>LIVE<\/text>/);
    assert.doesNotMatch(svg,/LIVE \/|视觉示意/);
    assert.doesNotMatch(svg,/<(?:image|script|foreignObject)|href=|二维码/i);
    for(const [key,value] of Object.entries(data)) if(key!=='style') {
      assert.ok(svg.includes(`data-field="${key}"`));
      assert.ok(svg.includes(value));
    }
  });
}

test('triptych shows all variants with unique local resources',()=>{
  const svg = renderStyles();
  assert.equal((svg.match(/data-field=/g)||[]).length,18);
  const ids = Array.from(svg.matchAll(/ id="([^"]+)"/g),m=>m[1]);
  assert.equal(ids.length,new Set(ids).size);
  for(const [,ref] of svg.matchAll(/url\(#([^)]+)\)/g)) assert.ok(ids.includes(ref));
  assert.ok(svg.includes('#007BFF'));
  assert.equal(renderDraft({style:'__proto__'}),renderDraft());
});

test('escaping, Unicode, length and wrapping',()=>{
  const svg = renderDraft({title:'学'.repeat(1000),subtitle:'\u0000\ud800🎨<&>"\'',time:'时'.repeat(26)});
  assert.match(svg,/🎨&lt;&amp;&gt;&quot;&apos;/);
  assert.equal((svg.match(/学/g)||[]).length,20); // 19 title characters and 学校名称待确认
  assert.equal((svg.match(/…/g)||[]).length,2);
  assert.equal((svg.match(/<tspan/g)||[]).length,7);
  assert.doesNotMatch(svg,/[\u0000\ud800]/u);
});

test('editor keeps input out of script and contains a parsable offline application',()=>{
  const html = renderEditor({subtitle:'</script><img>'});
  assert.match(html,/&lt;\/script&gt;&lt;img&gt;/);
  assert.doesNotMatch(html,/<img|fetch\(|\bsrc=/);
  const scripts = Array.from(html.matchAll(/<script>([\s\S]*?)<\/script>/g));
  assert.equal(scripts.length,1);
  new vm.Script(scripts[0][1]);
  assert.match(html,/setPointerCapture/);
  assert.match(html,/serializeToString/);
});

test('two-line titles use a full line of relative spacing',()=>{
  const sample=renderDraft({title:'走进校园招生直播专场'});
  assert.match(sample,/font-size="96"[^>]*><tspan[^>]*>走进校园<\/tspan><tspan[^>]*>招生直播专场<\/tspan>/);
  for (const style of 'ABC') {
    const svg=renderDraft({style,title:'招生直播答疑专场欢迎关注'});
    const [,size,spans]=svg.match(/data-field="title"[^>]*font-size="(\d+)"[^>]*>(.*?)<\/text>/);
    const dy=Array.from(spans.matchAll(/dy="([^"]+)"/g),m=>Number(m[1]));
    assert.deepEqual(dy,[-size*0.575,size*1.15]);
  }
});

test('offline editor updates line spacing, separates overlapping boxes and restores positions',()=>{
  const ui = Object.fromEntries(['field','copy','size','value','note','undo','tidy','reset','save','png','status'].map(id=>[id,{}]));
  function node(y,offset,field='title',height=180) {
    const attrs = {'font-size':'110',x:'80',transform:offset};
    return {attrs, classList:{add(){},remove(){}}, dataset:{field,width:940,max:166},
      getBBox:()=>({x:80,y,width:800,height}),
      getCTM:()=>({inverse:()=>({multiply:()=>({e:0,f: -Number(attrs.transform?.split(' ')[1].slice(0,-1)||0)})})}),
      hasAttribute:key=>key in attrs,getAttribute:key=>attrs[key]??null,
      setAttribute:(key,val)=>{attrs[key]=val;},removeAttribute:key=>{delete attrs[key];},
      replaceChildren(...spans){this.spans=spans;}};
  }
  const title=node(270,'translate(0 0)'), subtitle=node(530,'translate(0 -250)','subtitle',60);
  const svg={querySelector:()=>title,querySelectorAll:s=>s==='[data-field]'?[title,subtitle]:[],getCTM:()=>({})};
  imageFixture(ui,svg);
  const document={querySelector:()=>svg,getElementById:id=>ui[id],createElementNS:()=>node(0)};
  vm.runInNewContext(renderEditor().match(/<script>([\s\S]*?)<\/script>/)[1],{document});
  ui.copy.value='招生直播答疑专场欢迎关注';
  ui.copy.oninput({target:ui.copy});
  assert.equal(title.spans[1].attrs.dy,1.15*title.attrs['font-size']);
  ui.tidy.onclick();
  const top=n=>n.getBBox().y-n.getCTM().inverse().multiply().f;
  assert.ok(Math.abs(top(title)-top(subtitle))>=192);
  ui.undo.onclick();
  assert.equal(subtitle.attrs.transform,'translate(0 -250)');
  assert.equal(ui.undo.disabled,true);
  title.attrs.transform='translate(0 145)';
  subtitle.attrs.transform='translate(0 0)';
  ui.tidy.onclick();
  assert.ok(top(title)+180<=513);
  assert.ok(top(title)+192<=top(subtitle));
  assert.ok(top(subtitle)+60<=599);
  const arranged=title.attrs.transform;
  subtitle.getBBox=()=>({x:80,y:530,width:800,height:140});
  ui.tidy.onclick();
  assert.match(ui.note.textContent,/副标题区域空间不足/);
  assert.equal(title.attrs.transform,arranged);
  ui.undo.onclick();
  assert.equal(title.attrs.transform,'translate(0 145)');
});

test('palette and offsets round trip without copying reference paths or untrusted values',()=>{
  const palette=['#684838','#221306','#f6f6fa','#fa9031'];
  const input={palette,referenceId:'demo',layout:{title:{x:15,y:-3,size:90}}};
  for(const style of 'ABC') {
    const svg=renderDraft({...input,style});
    assert.ok(palette.every(c=>svg.includes(c)));
    assert.ok(/data-field="title"[^>]*translate\(15 -3\)[^>]*font-size="90"/.test(svg));
    assert.deepEqual(inspectLayout({...input,style}),[]);
  }
  const html=renderEditor({palette:['#ffaa22','bad','bad','bad'],referenceId:'/private/picture',layout:{school:{x:'onload',y:99999,size:900}}},{revision:1});
  assert.ok(!html.includes('/private/picture')&&!html.includes('onload')&&!html.includes('#ffaa22'));
  assert.ok(inspectLayout({layout:{title:{x:1000}}}).some(s=>s.includes('越界')));
  assert.ok(inspectLayout({layout:{title:{y:145}}}).some(s=>s.includes('重叠')));
});

for (const event of [false,true]) test(`simulated ${event?'event':'live'} saves retain revision, reference, offset and handle conflict`,async()=>{
  const palette=['#684838','#221306','#f6f6fa','#fa9031'];
  const metadata=event?{kind:'event',topic:'春日运动会'}:{};
  const html=renderEditor({palette,referenceId:'demo',style:'C',...metadata},{revision:3});
  const script=html.match(/<script>([\s\S]*?)<\/script>/)[1];
  const ui={}, requests=[];
  const nodes=['title','school','subtitle','time','platform','action'].map(field=>({
    dataset:{field},textContent:'文字',classList:{add(){}},getAttribute:()=>42,
    getCTM:()=>({inverse:()=>({multiply:()=>({e:12,f:-6})})})
  }));
  const svg={querySelector:()=>nodes[0],querySelectorAll:()=>nodes,getCTM:()=>({})};
  if(event) {
    nodes[4].textContent='体育馆';
    nodes[5].textContent='班级报名';
  }
  imageFixture(ui,svg);
  const document={getElementById:id=>ui[id]??={},querySelector:()=>svg};
  const location={hostname:'127.0.0.1',protocol:'http:',pathname:'/mock'};
  const fetch=async(path,request)=>{
    requests.push({path,request});
    if(requests.length===1) return {status:422};
    return requests.length===2 ? {ok:true,status:200,json:async()=>({ok:true,revision:4})} : {status:409};
  };
  const imageCalls=[];
  document.createElementNS=()=>({setAttribute(k,v){this[k]=v;}});
  document.createElement=()=>({getContext:()=>({drawImage(...args){imageCalls.push(args);}}),toDataURL:()=> 'data:image/png;base64,AAAA'});
  const createImageBitmap=async()=>({width:640,height:480,close(){}});
  vm.runInNewContext(script,{document,location,fetch,createImageBitmap});
  assert.match(ui.mode.textContent,/本机同步/);
  const png=new Blob([Uint8Array.from([137,80,78,71,13,10,26,10])],{type:'image/png'});
  ui.picture.files=[png];
  for (const key of ['photo','logo','qr']) {
    ui.kind.value=key;
    await ui.picture.onchange();
    const [back,image]=svg.querySelector('[data-slot="'+key+'"]').children;
    assert.equal(image.href,'data:image/png;base64,AAAA');
    assert.equal(image.preserveAspectRatio,key==='photo'?'xMidYMid slice':'xMidYMid meet');
    if(key==='qr') {
      assert.equal(back.fill,'#fff');
      assert.equal(image.x-back.x,42);
      assert.equal(image.width,back.width-84);
      assert.ok((image.x-back.x)*21/image.width>=4);
    }
  }
  assert.equal(imageCalls.length,3);
  ui.undoPicture.onclick();
  assert.equal(svg.querySelector('[data-slot="qr"]').childElementCount,0);
  ui.picture.files=[new Blob(['<svg/>'],{type:'image/png'})];
  await ui.picture.onchange();
  assert.match(ui.pictureNote.textContent,/无法读取/);
  assert.equal(imageCalls.length,3);
  await ui.sync.onclick();
  assert.equal(ui.sync.disabled,false);
  assert.ok(ui.status.textContent.includes(event?'核对活动时间并整理排版':'核对直播时间并整理排版'));
  await ui.sync.onclick();
  await ui.sync.onclick();
  assert.deepEqual(requests.map(r=>r.request.headers['If-Match']),['3','3','4']);
  assert.equal(requests[0].path,'/mock');
  const body=JSON.parse(requests[0].request.body);
  assert.equal(body.kind,metadata.kind);
  assert.equal(body.topic,metadata.topic);
  if(event) {
    assert.equal(body.platform,'体育馆');
    assert.equal(body.action,'班级报名');
  }
  assert.ok(!requests[0].request.body.includes('data:image'));
  assert.equal(body.referenceId,'demo');
  assert.deepEqual(body.palette,palette);
  assert.deepEqual(body.layout.title,{x:-12,y:6,size:42});
  assert.equal(ui.sync.disabled,true);
  assert.match(ui.status.textContent,/最新画布/);
});

test('event copy covers all styles, previews, editors, download and preflight',()=>{
  for(const style of 'ABC') {
    const input={kind:'event',style};
    for(const output of [renderDraft(input),renderStyles(input),renderEditor(input),renderEditor(input,{revision:2})]) {
      assert.ok(!/招生|直播|平台|ADMISSIONS|LIVE/i.test(output));
      for(const value of ['校园开放日','走进校园，和我们面对面交流','活动时间','活动地点','参与方式待确认','地点待确认']) assert.ok(output.includes(value));
    }
    assert.ok(renderEditor(input).includes('校园活动海报'));
    assert.ok(renderDraft({...input,topic:'秋日游园会'}).includes('秋日游园会'));
    assert.ok(renderDraft({...input,topic:'秋日游园会',title:'自定标题'}).includes('自定标题'));
    assert.deepEqual(inspectLayout(input),[]);
    assert.ok(inspectLayout({...input,layout:{platform:{y:-500}}}).includes('活动地点侵入主插画区域'));
    assert.equal(renderDraft({style}),renderDraft({kind:'live',style}));
  }
  const html=renderEditor({kind:'event',topic:'</script><img>'},{revision:1});
  assert.ok(!html.includes('<img>'));
  assert.equal((html.match(/<\/script>/g)||[]).length,1);
  new vm.Script(html.match(/<script>([\s\S]*?)<\/script>/)[1]);
});

test('preflight flags text in the illustration without rejecting valid titles',()=>{
  assert.ok(renderEditor().includes('离线编辑 · 修改不会同步到项目'));
  for (const style of 'ABC') {
    for (const title of ['招生直播','走进校园招生直播专场','春'.repeat(20)]) {
      assert.deepEqual(inspectLayout({style,title}),[]);
      const problems=inspectLayout({style,title,layout:{title:{x:0,y:380,size:96}}});
      assert.ok(problems.includes('主标题侵入主插画区域'));
    }
    assert.ok(inspectLayout({style,layout:{time:{y:-200}}}).includes('直播时间侵入主插画区域'));
  }
});

test('theme illustration, line breaks and small-screen hierarchy follow the actual content',()=>{
  for (const [title,subject] of [['小升初报名家长直播','admission'],['亲子开放日','family'],['机器人实验室直播','robot']]) {
    for (const style of 'ABC') {
      const input={title,style,time:'12月31日 19:30',kind:subject==='family'?'event':'live'};
      const svg=renderDraft(input);
      assert.ok(svg.includes(`data-subject="${subject}"`));
      const font=key=>Number(svg.match(new RegExp(`data-field="${key}"[^>]*font-size="(\\d+)"`))[1]);
      assert.ok(font('time')>=60 && font('action')>=60 && font('time')>font('platform'));
      assert.deepEqual(inspectLayout(input),[]);
      if(subject==='admission') assert.ok(/小升初报名<\/tspan><tspan[^>]*>家长直播/.test(svg));
      if(subject==='robot') assert.ok(!svg.includes('ADMISSIONS'));
    }
  }
  const warnings=inspectLayout({layout:{action:{size:22},time:{size:21}}});
  assert.equal(warnings.filter(s=>s.includes('字号偏小')).length,2);
});

test('reference analysis affects composition without injecting raw annotation or file data',()=>{
  const referenceAnalysis={focusX:.75,focusY:.7,spaceRatio:.5,layout:'right',summary:'<script>bad</script>'};
  const data={title:'编程课',referenceAnalysis};
  const svg=renderDraft(data);
  assert.ok(svg.includes('translate(580 384) scale(0.94)'));
  assert.ok(/data-field="title"[^>]*text-anchor="end"/.test(svg));
  assert.ok(!renderEditor(data,{revision:2}).includes('bad</script>'));
  assert.deepEqual(inspectLayout(data),[]);
  assert.ok(/data-field="title"[^>]*text-anchor="start"/.test(renderDraft({...data,title:'走进校园招生直播专场'})));
  const hostile=renderDraft({title:'编程课',referenceAnalysis:{layout:'onclick',focusX:'NaN',focusY:Infinity,spaceRatio:-2}});
  assert.ok(!/onclick|NaN|Infinity/.test(hostile));
});
