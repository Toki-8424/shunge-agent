'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const sharp=require('sharp');
const {search}=require('./index');
const transport=require('./transport');
const [origin,cdn]=transport.sites[0];
const thumb=n=>`${cdn}/preimg/AA00EF/700/AA00EF/9a/1234567${n}.jpg?x-oss-process=image/resize,w_320/format,webp`;
const page=n=>`${origin}/sucai/${n}.html`;
const listing=(n,title='招生海报',image=thumb(n))=>`<a href="/sucai/${n}.html"><img alt="${title}" data-src="${image}"></a>`;
const detail=n=>'仅供网友学习交流 '+thumb(n).split('?')[0];
async function picture(color){
  const image=sharp({create:{width:300,height:500,channels:3,background:color}});
  return image.composite([{input:{create:{width:100,height:100,channels:3,background:'white'}}}]).withMetadata().png().toBuffer();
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
  const rows=await search({query:'虚构校名招生海报',origins:[origin,cdn]});
  assert.equal(calls[0],origin+'/searchlist/zhaoshenghaibao.html');
  assert.deepEqual(rows.map(x=>x.url),[page(1),page(4)]);
  for(const n of [3,5,6,7,8])assert.ok(!calls.includes(thumb(n)));
  for(const row of rows){
    assert.equal(row.partial,false);assert.equal(row.permissions.preview,true);
    for(const key of ['commercial','save','adapt','publish','screenshot']) assert.equal(row.permissions[key],false);
    const meta=await sharp(row.buffer).metadata();assert.equal(meta.format,'jpeg');assert.equal(meta.exif,undefined);assert.equal(meta.width,300);
  }
});
test('不信任网页异常，不回显失败原因，中途取消可停止',async t=>{
  const ac=new AbortController();
  t.mock.method(transport,'load',async(_url,_image,signal)=>{if(signal.aborted)throw Error('aborted');throw Error('secret');});
  assert.deepEqual(await search({query:'校园开放日'}),[]);
  transport.load.mock.mockImplementation(()=>{ac.abort('secret');throw Error('secret');});
  await assert.rejects(search({query:'招生海报',signal:ac.signal}),e=>e.code==='ABORTED' && !e.message.includes('secret'));
});
if(process.env.SHUNGE_PUBLIC_SEARCH_TEST==='1')test('指定公开主题实图与来源核验',async()=>{
  for(const query of ['招生直播海报','校园开放日','电影人物海报']){
    const rows=await search({query,origins:[origin,cdn]});
    assert.ok(rows.length>=2,query);
    assert.equal(new Set(rows.map(x=>x.id)).size,rows.length);
    for(const row of rows){
      assert.ok(transport.valid(row.url,false));assert.ok(transport.valid(row.imageUrl,true));
      assert.equal((await sharp(row.buffer).metadata()).format,'jpeg');
      assert.equal(row.permissions.save,false);
      console.log(query,row.title,row.width,row.height,row.matched.join('/'),row.url);
    }
    const matched=new Set(rows.flatMap(r=>r.matched));
    for(const term of terms[query])assert.ok(matched.has(term),term);
  }
});
const terms={'招生直播海报':['招生','直播','海报'],'校园开放日':['校园','开放日'],'电影人物海报':['电影','人物','海报']};
