'use strict';
const test=require('node:test');const assert=require('node:assert/strict');const http=require('node:http');
const {createEditor,feishuLogin}=require('./');const {create,patch,render}=require('../design');const sharp=require('sharp');
const ctx={actor:'a',tenant:'dept',project:'open-day',space:'design'};
const doc=create({title:'校园开放日',school:'星河实验学校',date:'5月25日',subtitle:'在实验室，打开一百种可能',location:'探索园区 · 南门',action:'预约参观'});
async function serverFor(t,opts={}){
 let editor;const server=http.createServer((req,res)=>editor.handler(req,res));
 await new Promise((ok,fail)=>server.on('error',fail).listen(0,'127.0.0.1',ok));
 const origin='http://127.0.0.1:'+server.address().port;
 editor=createEditor({origin,patch,authorize:()=>true,load:()=>doc,save:()=>({version:'v2'}),render:(_,d)=>render(d,{scale:.5}),...opts});
 t.after(()=>{editor.close();server.closeAllConnections();server.close()});
 const post=(path,body,cookie='',extra={})=>fetch(origin+path,{method:'POST',headers:{'content-type':'application/json',cookie,origin,...extra},body:JSON.stringify(body)});
 async function launch(){const ticket=new URL(editor.issue(ctx,'v1')).hash.slice(1);const res=await post('/editor/start',{ticket});assert.equal(res.status,200);const {target}=await res.json();const cookie=res.headers.get('set-cookie').split(';')[0];return {ticket,cookie,target,api:(path,value={},args)=>post(target+path,value,cookie,args)};}
 return {editor,origin,post,launch};
}
test('路径渐变与描边可改色，保留蒙版，拒绝注入或偷改渐变角度',async t=>{
 const gradient={type:'linear',colors:['#111111','#778899'],angle:30},mask={d:'M0 0 L100 0 L0 100 Z'};
 const source=create({layers:[{id:'shape',type:'path',box:{x:10,y:10,w:300,h:300},d:'M0 0 H100 V100 H0 Z',style:{fill:'#ffffff',stroke:'#111111',gradient,mask}}]});
 let saved;
 const {launch}=await serverFor(t,{load:()=>source,save:(_,args)=>{saved=patch(source,args.ops);return {version:'v2'};}});
 const {api}=await launch();
 const body=style=>({baseVersion:'v1',requestId:'color-test',ops:[{op:'setStyle',layer:'shape',style}],comments:[]});
 for(const style of [{gradient:{...gradient,angle:1}},{stroke:'url(https://example.invalid)'},{gradient:{...gradient,colors:['#123456','<script>']}}])assert.equal((await api('preview',body(style))).status,400);
 const style={gradient:{...gradient,colors:['#123456','#ff4433']},stroke:'#ff0000'};
 assert.equal((await api('preview',body(style))).status,200);
 assert.equal((await api('save',body(style))).status,200);
 assert.deepEqual(saved.layers[0].style,{...source.layers[0].style,...style});
});
test('企业登录绑定当前浏览器、账号及租户，回调不可重放或在撤权后完成',async t=>{
 const origin='https://canvas.example.invalid';let actor='a',tenant='dept',calls=0,revoking=false;
 const login=feishuLogin({appId:'cli_demo',appSecret:'synthetic',fetchImpl:async(url,options)=>{
   calls++;assert.equal(options.redirect,'error');
   if(url==='https://open.feishu.cn/open-apis/authen/v2/oauth/token'){
     assert.equal(JSON.parse(options.body).redirect_uri,origin+'/editor/callback');
     return Response.json({code:0,access_token:'test-access'});
   }
   assert.equal(url,'https://open.feishu.cn/open-apis/authen/v1/user_info');assert.equal(options.headers.Authorization,'Bearer test-access');
   if(revoking)editor.revoke(ctx);
   return Response.json({code:0,data:{open_id:actor,tenant_key:tenant}});
 }});
 const editor=createEditor({origin,...login,authorize:()=>true,load:()=>doc,save:()=>{},render});t.after(()=>editor.close());
 async function request(url,cookie='',body){
   const req=Object.assign(require('node:stream').Readable.from(body?[Buffer.from(JSON.stringify(body))]:[]),{url,method:body?'POST':'GET',headers:{origin,host:new URL(origin).host,cookie,'content-type':'application/json'}});
   const res={setHeader(k,v){this[k]=v;},writeHead(status,headers){this.status=status;Object.assign(this,headers);},end(data){if(data)this.data=JSON.parse(data);}};
   await editor.handler(req,res);return res;
 }
 for(const scenario of ['actor','tenant','revoke','ok']){
   actor=scenario==='actor'?'other':'a';tenant=scenario==='tenant'?'other':'dept';revoking=scenario==='revoke';
   const ticket=new URL(editor.issue(ctx,'v1')).hash.slice(1);
   const r=await request('/editor/start','',{ticket}),target=new URL(r.data.target);
   assert.equal(target.origin,'https://accounts.feishu.cn');assert.ok(!target.href.includes('synthetic'));
   const callback='/editor/callback?code=demo&state='+target.searchParams.get('state'),cookie=r['Set-Cookie'].split(';')[0];
   assert.equal((await request(callback)).status,403);
   const result=await request(callback,cookie);assert.equal(result.status,scenario==='ok'?303:403);
   if(scenario==='ok'){assert.match(result.Location,/^\/editor\/w\//);for(const c of result['Set-Cookie'])assert.match(c,/HttpOnly.*Secure/);}
   assert.equal((await request(callback,cookie)).status,403);
 }
 assert.equal(calls,8);
});
test('一次性链接、跨域、过期、撤权和身份校验',async t=>{
 let authorized=true,time=12345;const {editor,post,launch}=await serverFor(t,{authorize:()=>authorized,now:()=>time});
 const {api,ticket,target}=await launch();assert.equal((await post('/editor/start',{ticket})).status,401);
 assert.equal((await post(target+'load',{})).status,401);assert.equal((await api('load',{}, {origin:'https://example.invalid'})).status,403);
 assert.equal((await api('load')).status,200);authorized=false;assert.equal((await api('load')).status,403);
 authorized=true;editor.revoke(ctx);assert.equal((await api('load')).status,401);
 const other=await launch();time+=3600001;assert.equal((await other.api('load')).status,401);
 assert.throws(()=>createEditor({origin:'https://example.invalid',load:()=>doc,save:()=>{},patch,authorize:()=>true,render}));
});
test('版本、图片、标注和权限不允许穿透，重复保存幂等',async t=>{
 let calls=0;const {launch}=await serverFor(t,{save:async(_,s)=>{calls++;assert.equal(s.comments[0].text,'标题缩小');return {version:'branch',conflict:true};}});
 const {api}=await launch();const body={baseVersion:'v1',requestId:'sample-1234',ops:[],comments:[{version:'v1',layer:'title',rect:{x:0,y:0,w:.3,h:.2},text:'标题缩小'}]};
 assert.equal((await api('save',{...body,baseVersion:'v0'})).status,409);
 assert.equal((await api('save',{...body,comments:[{...body.comments[0],version:'v0'}]})).status,400);
 assert.equal((await api('preview',{...body,ops:[{op:'replaceImage',layer:'hero',assetRef:'untrusted'}]})).status,403);
 assert.equal((await api('save',{...body,ops:[{op:'lock',layer:'hero',value:false}]})).status,403);
 for(let i=0;i<2;i++)assert.deepEqual(await (await api('save',body)).json(),{version:'branch',conflict:true});assert.equal(calls,1);
 assert.equal((await api('save',{...body,ops:[{op:'hide',layer:'title',value:true}]})).status,409);
});
test('审核按用户和版本去重，拒绝越权、错版和伪成功，失败允许再次核对',async t=>{
 let count=0,allowed=false,fail=true;
 const {launch}=await serverFor(t,{authorize:(_,a)=>a.action!=='review'||allowed,submitReview:async(c,v)=>{
   assert.equal(c.actor,ctx.actor);assert.equal(v,'v1');count++;return {ok:!fail};
 }});
 const a=await launch(),b=await launch();const payload={baseVersion:'v1'};
 assert.equal((await a.api('review',payload)).status,403);allowed=true;
 assert.equal((await a.api('review',{baseVersion:'other'})).status,409);
 assert.equal((await a.api('review',payload)).status,502);fail=false;
 const all=await Promise.all([a,b,a].map(x=>x.api('review',payload)));
 for(const r of all)assert.deepEqual(await r.json(),{ok:true,version:'v1'});
 assert.equal(count,2);allowed=false;assert.equal((await b.api('review',payload)).status,403);
});
test('真实 Chromium 桌面和移动画布、拖动、撤销、替图、标注及冲突分支',{timeout:85000},async t=>{
 const {chromium}=require('playwright-core');const fs=require('node:fs');
 const executablePath=[process.env.SHUNGE_CHROME,'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome','/usr/bin/chromium','/usr/bin/google-chrome'].find(p=>p&&fs.existsSync(p));
 assert.ok(executablePath,'需要安装 Chromium');const browser=await chromium.launch({headless:true,executablePath,chromiumSandbox:true,args:['--disable-background-networking']});
 t.after(()=>browser.close());
 const saved=[],imgs=new Map(),errors=[];
  const {editor,origin}=await serverFor(t,{submitReview:async()=>({ok:true}),save:async(_,args)=>{saved.push(args);return {version:'branch',conflict:true};},upload:async(_,{buffer})=>{imgs.set('sample',buffer);return {id:'sample'};},render:async(_,d)=>render(d,{scale:.5,asset:async id=>imgs.get(id)})});
 for(const mobile of [false,true]){
  const page=await browser.newPage({viewport:mobile?{width:375,height:812}:{width:1350,height:900},isMobile:mobile,hasTouch:mobile});
  page.setDefaultTimeout(17000);page.on('pageerror',err=>errors.push(err.message));await page.route('**/*',route=>route.request().url().startsWith(origin+'/')?route.continue():route.abort());
  await page.goto(editor.issue(ctx,'v1'));await page.waitForFunction(()=>document.querySelector('#photo').naturalWidth>0);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  if(process.env.SG_EDITOR_SHOTS==='1')await page.screenshot({path:__dirname+(mobile?'/mobile.png':'/desktop.png'),fullPage:true,animations:'disabled'});
  const box=await page.locator('#canvas').boundingBox();const a=box.x+box.width*.5,b=box.y+box.height*.18;
  if(mobile){await page.tap('#mark');await page.touchscreen.tap(a,b);}
  else{
   const previous=Number(await page.inputValue('#x'));await page.mouse.move(a,b);await page.mouse.down();await page.mouse.move(a+8,b+8);
   assert.equal(await page.locator('#local').isVisible(),true);assert.match(await page.locator('#local [data-id=title]').evaluate(n=>n.style.transform),/^translate\([1-9]/);await page.mouse.up();
   assert.ok(Number(await page.inputValue('#x'))>previous);await page.click('#undo');assert.equal(Number(await page.inputValue('#x')),previous);await page.click('#redo');
   await page.fill('#text','一次相遇');await page.locator('#text').blur();
   await page.selectOption('#layer','hero');await page.setInputFiles('#file',{name:'fake.png',mimeType:'image/png',buffer:await sharp({create:{width:120,height:90,channels:3,background:'#abc'}}).png().toBuffer()});
   await page.waitForFunction(()=>document.querySelector('#layer').selectedOptions[0].textContent.includes('主画面')&&!document.querySelector('#tools').disabled);
   await page.click('#mark');await page.mouse.move(a-40,b-10);await page.mouse.down();await page.mouse.move(a+40,b+10);await page.mouse.up();
  }
  await page.fill('#comment','向上移动');await page.click('#add');await page.click('#save');await page.waitForSelector('dialog[open]');
  assert.equal(await page.innerText('#resultTitle'),'已保留为独立分支');assert.equal(await page.isDisabled('#review'),true);const payload=saved.at(-1);assert.equal(payload.comments[0].layer,'title');assert.equal(payload.comments[0].version,'v1');assert.equal(payload.baseVersion,'v1');
  if(!mobile)assert.deepEqual(payload.ops.map(o=>o.op),['setBox','replaceText','replaceImage']);
  await page.close();
 }
 assert.deepEqual(errors,[]);assert.equal(saved.length,2);
 let active=doc,now=1000,saves=0,first=true,saveFail=true;const reviews=[],frames=[];
 const reviewStarted=Promise.withResolvers(),reviewEnded=Promise.withResolvers(),slow=Promise.withResolvers(),resume=Promise.withResolvers();
 const host=await serverFor(t,{now:()=>now,load:()=>active,save:(_,input)=>{
   if(saveFail){saveFail=false;throw Error('private');}
   saves++;active=patch(active,input.ops);return {version:'v2'};
 },submitReview:async(_,v)=>{
   reviews.push(v);if(first){first=false;return {ok:false};}
   reviewStarted.resolve();await reviewEnded.promise;return {ok:true};
 },render:async(_,d)=>{frames.push(d.layers.find(l=>l.id==='title').text);if(frames.at(-1)==='慢预览'){slow.resolve();await resume.promise;}return render(d,{scale:.4});}});
 const originalLink=host.editor.issue(ctx,'v1');const page=await browser.newPage({viewport:{width:375,height:812},isMobile:true,hasTouch:true});
 const stranger=await browser.newPage();
 for(const p of [page,stranger]){p.setDefaultTimeout(16000);p.on('pageerror',e=>errors.push(e.message));await p.route('**/*',r=>r.request().url().startsWith(host.origin+'/')?r.continue():r.abort());}
 const opened=async()=>{await page.goto(originalLink);await page.waitForFunction(()=>document.querySelector('#photo').naturalWidth>0);};
 await opened();await stranger.goto(originalLink);await stranger.waitForSelector('#opening:text("同一浏览器"),#opening:text("首次打开")');
 await page.locator('#text').evaluate(el=>{for(const s of ['新','新标','新标题']){el.value=s;el.dispatchEvent(new Event('input'));}});
 assert.equal(await page.textContent('#local [data-id=title]'),'新标题');
 const notice=async title=>{await page.waitForSelector('dialog[open]');assert.equal(await page.innerText('#resultTitle'),title);await page.click('#dismiss');};
 await page.tap('#review');await notice('保存未确认');assert.equal(await page.inputValue('#text'),'新标题');assert.deepEqual(reviews,[]);
 assert.deepEqual(frames,['校园开放日','新标题']);
 await page.tap('#review');await notice('未确认送审状态');assert.equal(saves,1);assert.equal(await page.innerText('#version'),'v2');
 await page.tap('#review');await page.waitForFunction(()=>document.querySelector('#status').textContent.includes('等待飞书'));
 await page.locator('#review').evaluate(el=>el.click());assert.equal(await page.isDisabled('#review'),true);
 await reviewStarted.promise;reviewEnded.resolve();await page.waitForSelector('dialog[open]');
 if(process.env.SG_EDITOR_SHOTS==='1')await page.screenshot({path:__dirname+'/review.png',animations:'disabled'});
 await notice('已提交审核');assert.deepEqual(reviews,['v2','v2']);assert.equal(saves,1);
 await opened();assert.equal(await page.inputValue('#text'),'新标题');assert.equal(await page.isDisabled('#review'),true);
 assert.equal(await page.innerText('#status'),'审核卡已发到飞书');assert.equal(await page.innerText('#version'),'v2');
 await page.fill('#text','慢预览');await slow.promise;await page.fill('#text','最终标题');resume.resolve();
 await page.waitForSelector('#status:text("修改未保存")');await page.waitForSelector('#local[hidden]',{state:'attached'});
 assert.equal(frames.at(-1),'最终标题');assert.equal(await page.inputValue('#text'),'最终标题');
 await page.click('#undo');now+=3600001;await page.goto(originalLink);await page.waitForSelector('#opening:text("重新发一个画布链接")');
 assert.deepEqual(errors,[]);await page.close();await stranger.close();
});
