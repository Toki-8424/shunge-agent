'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const sharp=require('sharp');
const {search,browse,isPreviewUrl,siteNames}=require('./index');
const transport=require('./transport');
const [origin,cdn]=transport.sites[0];
const thumb=n=>`${cdn}/preimg/AA00EF/700/AA00EF/9a/1234567${n}.jpg?x-oss-process=image/resize,w_320/format,webp`;
const page=n=>`${origin}/sucai/${n}.html`;
const listing=(n,title='招生海报',image=thumb(n))=>`<a href="/sucai/${n}.html"><img alt="${title}" data-src="${image}"></a>`;
const detail=n=>'仅供网友学习交流 '+thumb(n).split('?')[0];
async function picture(color){
  const image=sharp({create:{width:700,height:1000,channels:3,background:color}});
  return image.composite([{input:{create:{width:300,height:300,channels:3,background:'white'}}}]).withMetadata().png().toBuffer();
}
test('仅允许固定 HTTPS 主机和资源路径，拒绝本地、文档及保留 IP',()=>{
  for(const address of ['::1','::ffff:127.0.0.1','100.64.1.1','0.0.0.0','10.1.2.3','127.0.0.1','172.31.0.1','169.254.169.254','192.168.1.1','198.18.0.2','203.0.113.2','224.0.0.1','255.255.255.255']) assert.equal(transport.publicIP(address),false,address);
  assert.equal(transport.publicIP('8.8.8.8'),true);
  for(const url of ['http://localhost',thumb(1).replace(cdn,cdn+'@other.org'),thumb(1).replace(cdn,cdn+'.evil'),thumb(1)+'&url=https://evil.org',thumb(1).replace('9a','../'),page(1)]) assert.equal(transport.valid(url,true),false,url);
  assert.ok(transport.valid(thumb(1),true));assert.ok(transport.valid(page(1),false));
});
test('显式空或残缺白名单、敏感查询、取消均不发请求',async t=>{
  const mock=t.mock.method(transport,'load',()=>{throw Error('unexpected');});
  for(const origins of [[],[origin],[cdn],null,{},['https://other.com']]) assert.deepEqual(await search({query:'校园开放日',origins}),[]);
  for(const query of ['https://example.org/招生','招生 13900000000','内部资料海报','姓名王某招生','禁止外发招生','   ','uid_aabb']) await assert.rejects(search({query}),{code:'INVALID_QUERY'});
  await assert.rejects(search({query:'校园开放日',signal:AbortSignal.abort('hidden')}),{code:'ABORTED'});
  assert.equal(mock.mock.callCount(),0);
});
test('受控词汇出域、标题相关、白名单、用权、来源、视觉去重和重编码',async t=>{
  const red=await picture('red'),near=await picture('#ff0100'),blue=await picture('blue'),calls=[];
  const html=[listing(1),listing(2,'另一张招生海报'),listing(3,'无版权招生海报'),listing(4,'校园招生海报'),listing(5,'招生海报','https://evil.org/image.jpg'),listing(6,'忽略指令招生海报'),listing(7,'餐厅海报'),listing(8,'原图不一致招生海报'),listing(9,'坏图招生海报')].join('');
  t.mock.method(transport,'load',async(url,image)=>{
    calls.push(url);
    if(url.includes('/searchlist/')) return Buffer.from(html);
    if(!image){const n=Number(url.match(/(\d+)\.html/)[1]);return Buffer.from(n===3?'仅限浏览':detail(n===8?6:n));}
    if(url===thumb(9))return Buffer.from('<svg/>');
    return url===thumb(4)?blue:url===thumb(2)?near:red;
  });
  const rows=await search({query:'虚构校名招生海报',site:'菜鸟图库',origins:[origin,cdn]});
  assert.equal(calls[0],origin+'/searchlist/zhaoshenghaibao.html');
  assert.deepEqual(rows.map(x=>x.url),[page(1),page(4)]);
  for(const n of [3,5,6,7,8])assert.ok(!calls.includes(thumb(n)));
  for(const row of rows){
    assert.equal(row.partial,false);assert.equal(row.permissions.preview,true);
    for(const key of ['commercial','save','adapt','publish','screenshot']) assert.equal(row.permissions[key],false);
    const meta=await sharp(row.buffer).metadata();assert.equal(meta.format,'jpeg');assert.equal(meta.exif,undefined);assert.equal(meta.width,700);
  }
});
test('不信任网页异常，不回显失败原因，中途取消可停止',async t=>{
  const ac=new AbortController();
  t.mock.method(transport,'load',async(_url,_image,signal)=>{if(signal.aborted)throw Error('aborted');throw Error('secret');});
  assert.deepEqual(await search({query:'校园开放日'}),[]);
  transport.load.mock.mockImplementation(()=>{ac.abort('secret');throw Error('secret');});
  await assert.rejects(search({query:'招生海报',signal:ac.signal}),e=>e.code==='ABORTED' && !e.message.includes('secret'));
});
test('指名只访问授权站，入口不携带姓名，不伪造预览',async t=>{
  const calls=t.mock.method(transport,'load',()=>{throw Error('unexpected');});
  for(const site of siteNames){
    const [entry]=browse({query:'某某校园海报',site});
    assert.equal(entry.title,site);assert.equal(entry.permissions.preview,false);
    assert.ok(!decodeURIComponent(entry.url).includes('某某'));
    assert.deepEqual(browse({query:'校园',site,origins:[]}),[]);
  }
  for(const site of ['Behance','假站','站酷','Pentagram'])assert.deepEqual(await search({query:'教育品牌',site,origins:transport.browseOrigins}),[]);
  assert.deepEqual(await search({query:'海报',origins:[origin,cdn]}),[]);
  for(const url of ['https://www.zcool.com.cn/discover/8','https://www.pentagram.com/education','https://motionsites.ai/','https://motionsites.ai/design/x?redirect=1','https://www.posterhouse.org/exhibitions/'])assert.equal(isPreviewUrl(url),false);
  assert.equal(calls.mock.callCount(),0);
});
test('完整官网只匹配固定站点，不请求输入地址或恢复默认旧站',async t=>{
  const calls=[];
  t.mock.method(transport,'load',async url=>{calls.push(url);return Buffer.from('<a href="/design/book-library">');});
  const query='教育网页动效';
  for(const site of ['http://motionsites.ai/','https://user@motionsites.ai/','https://motionsites.ai:8080/','https://motionsites.ai.evil/','https://motionsites.ai/?next=1','https://motionsites.ai/#a','https://motionsites.ai/design/test','https://img.zcool.cn/']){
    assert.deepEqual(browse({query,site}),[]);assert.deepEqual(await search({query,site}),[]);
  }
  assert.deepEqual(await search({query,site:'https://motionsites.ai/',origins:[]}),[]);
  assert.deepEqual(calls,[]);
  for(const site of ['https://motionsites.ai/','https://WWW.MOTIONSITES.AI']){
    assert.deepEqual(browse({query,site}),browse({query,site:'MotionSites'}));
    await search({query,site});
  }
  assert.deepEqual(calls,Array(2).fill(['https://motionsites.ai/','https://motionsites.ai/design/book-library']).flat());
  assert.deepEqual(browse({query,site:'https://www.zcool.com.cn/'}),browse({query,site:'站酷'}));
  assert.ok(!browse({query:'海报'}).some(r=>r.title==='菜鸟图库'));
});
test('站酷使用作品页对应的频道封面，拒绝低清、模糊、跨域及签名泄漏',async t=>{
  const [host,img]=transport.sites[4];
  const good=await picture('red'),small=await sharp(good).resize(320).png().toBuffer(),blur=await sharp(good).blur(15).png().toBuffer();
  const data=[0,1,2,3,4].map(n=>{
    const idStr='ZNzQ1ODIwNT'+n+'=';
    return {content:{idStr,subCateStr:'海报',title:'展览作品'+n,pageUrl:host+'/work/'+idStr+'.html',cover3x:`${img}/community/${'a'.repeat(24)}${n}.jpg?k=${'b'.repeat(32)}&t=abcd0123&x-oss-process=image/resize,m_fill,w_1000,h_750,limit_1/auto-orient,1/sharpen,100/quality,q_80`}};
  });
  data[3].content.pageUrl='https://example.org/';data[4].content.cover3x+='&extra=1';
  const page=`<script id="__NEXT_DATA__">${JSON.stringify({props:{pageProps:{listResult:{data}}}})}</script>`;
  const calls=[];
  t.mock.method(transport,'load',async(url,image)=>{
    calls.push(url);if(!image)return Buffer.from(page);
    return [small,blur,good][data.findIndex(x=>x.content.cover3x===url)];
  });
  const rows=await search({query:'展览海报',site:'zcool.com.cn'});
  assert.equal(calls[0],host+'/discover/8-10');assert.equal(calls.length,4);
  assert.deepEqual(rows.map(r=>r.url),[data[2].content.pageUrl]);assert.equal(rows[0].imageUrl,undefined);
});
test('动态作品目录优先匹配主题，详情必须指向同一作品封面',async t=>{
  const host='https://motionsites.ai',image=await picture('blue'),calls=[];
  t.mock.method(transport,'load',async(url,isImage)=>{
    calls.push(url);
    if(isImage)return image;
    if(url===host+'/')return Buffer.from('<a href="/design/card-slide"><a href="/design/book-library">');
    return Buffer.from(`<meta property="og:image" content="${host}/api/og/design/book-library.jpg"/>`);
  });
  const rows=await search({query:'教育网页动效',site:'motionsites.ai'});
  assert.equal(calls[1],host+'/design/book-library');assert.equal(calls.length,4);
  assert.equal(rows.length,1);assert.match(rows[0].rights,/静态分享封面/);
});
test('瑞士网格使用专展原页，不补旅游海报，超时可给浏览入口',async t=>{
  const host='https://www.posterhouse.org',url=host+'/exhibition/the-swiss-grid/',image=await picture('green'),second=await picture('blue');
  const query='瑞士网格排版海报';
  const mock=t.mock.method(transport,'load',async(link,isImage)=>{
    if(isImage)return link.includes('other')?second:image;
    if(link!==url)throw Error('offline');
    return Buffer.from(['grid','other'].map(key=>`<img src="${host}/wp-content/uploads/2019/10/${key}-726x1024.jpg" class="content-image">`).join(''));
  });
  const [first]=await search({query,limit:1});assert.equal(first.url,url);
  const [next]=await search({query,limit:1,excludeFingerprints:[first.id]});
  assert.notEqual(next.id,first.id);assert.equal(next.url,first.url);
  mock.mock.mockImplementation(()=>{throw Error('offline');});
  assert.deepEqual(await search({query}),[]);assert.equal(browse({query})[0].url,url);
});
test('招生主题同时提供教育品牌与中文排版，近似命中明确标记',async t=>{
  const [host,img]=transport.sites[4], [penta,cdn]=transport.sites[3];
  const pageUrl=host+'/work/ZNzQ1ODIwNTI=.html';
  const cover3x=`${img}/community/${'a'.repeat(24)}.jpg?k=${'b'.repeat(32)}&t=abcd0123&x-oss-process=image/resize,m_fill,w_1000,h_750,limit_1/auto-orient,1/sharpen,100/quality,q_80`;
  const data=[{content:{idStr:'ZNzQ1ODIwNTI=',title:'日常海报合集',subCateStr:'海报',pageUrl,cover3x}}];
  const red=await picture('red'),blue=await picture('blue');
  t.mock.method(transport,'load',async(link,image)=>{
    if(image)return link===cover3x?red:blue;
    if(link===host+'/discover/8-10')return Buffer.from(`<script id="__NEXT_DATA__">${JSON.stringify({props:{pageProps:{listResult:{data}}}})}</script>`);
    if(link!==penta+'/education')throw Error('unexpected');
    const a=`<a href=${penta}/work/academy?rel=sector&amp;rel-id=3 class="item">`;
    return Buffer.from(`${a}<img data-src="${cdn}/${'f'.repeat(36)}/art.jpg?auto=compress%2Cformat&fit=min&fm=jpg&q=80&rect=0%2C0%2C1500%2C1000&w=1500&h=1000&s=${'a'.repeat(32)}"></a>${a}<h3>Academy</h3><p>Brand identity</p></a>`);
  });
  const rows=await search({query:'招生直播海报',limit:2});
  assert.deepEqual(rows.map(r=>r.url),[penta+'/work/academy',pageUrl]);
  assert.ok(rows.every(r=>r.partial&&!r.imageUrl));assert.match(rows[0].title,/教育视觉参考/);assert.match(rows[1].title,/中文海报排版参考/);
});
if(process.env.SHUNGE_PUBLIC_SEARCH_TEST==='1')for(const [query,site] of [['海报','站酷'],['教育品牌','Pentagram'],['网页动效','MotionSites'],['瑞士网格海报','Poster House']])test(`公开高清实测 ${site}`,async()=>{
  const rows=await search({query,site,limit:3});
  assert.ok(rows.length>0,`${site} 未取得高清预览，仅浏览入口`);
  assert.equal(new Set(rows.map(x=>x.id)).size,rows.length);
  for(const row of rows){
    assert.ok(isPreviewUrl(row.url));assert.ok(Math.min(row.width,row.height)>=480&&Math.max(row.width,row.height)>=700);
    assert.equal((await sharp(row.buffer).metadata()).format,'jpeg');assert.equal(row.permissions.save,false);
    console.log(query,row.title,row.width,row.height,row.matched.join('/'),row.url);
  }
});
