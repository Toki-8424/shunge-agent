'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { PNG } = require('pngjs');
const { findReferences, renderReferences, referencePreview } = require('./references');

const root = path.join(__dirname, 'references');
const stock = ['春日山景.jpg', '蓝天钟楼.jpg', 'PIA04216.jpg', 'PIA14417.jpg'];
function fixture(t, extra = []) {
    t.mock.method(fs, 'readdirSync', dir => { assert.equal(dir, root); return stock.concat(extra); });
}

test('默认离线，按关键词和风格排序，编号与选择一致', async t => {
    fixture(t);
    const fetch = t.mock.method(global, 'fetch', () => { throw Error('offline'); });
    const items = await findReferences({title:'蓝白钟楼', online:true});
    assert.deepEqual(items.map(i => i.label), ['蓝天钟楼','春日山景']);
    assert.equal((await findReferences({style:'B'}))[0].style, 'B');
    assert.equal(fetch.mock.callCount(), 0);
    for (const item of items) {
        assert.equal(path.dirname(item.path), root);
        const preview = referencePreview(item);
        assert.match(preview.dataUrl, /^data:image\/jpeg;base64,/);
        assert.equal(preview.palette.length, 4);
        preview.palette.forEach(c => assert.match(c, /^#[0-9a-f]{6}$/));
    }
    const html = renderReferences(items, items[1].id);
    assert.match(html, /1 · 蓝天钟楼/);
    assert.match(html, /2 · 春日山景　✓ 已选/);
    assert.match(html, /default-src 'none'/);
    assert.doesNotMatch(html.replace(/<a [^>]*>/g,''), /https?:|file:|\/Users\/|<script/i);
    assert.equal(html.match(/rel="noopener noreferrer nofollow"/g).length,14);
});

test('不信任传入路径、编号、名称或来源，失效时保留原编号', async t => {
    fixture(t);
    const [a,b] = await findReferences();
    assert.equal(referencePreview({...a,path:path.join(__dirname,'other.jpg')}), null);
    assert.equal(referencePreview({...a,path:b.path}), null);
    const html = renderReferences([{...a,id:'x'}, {...b,label:'<script>',source:'https://bad.example'}]);
    assert.match(html, /1 · 图片已不可用/);
    assert.ok(html.includes('2 · ' + b.label));
    assert.doesNotMatch(html, /<script|bad\.example/);
});

test('只检索固定公共词，不传需求，不加载远程链接，断网仍可按编号恢复', async t => {
    fixture(t);
    const fetch = t.mock.method(global, 'fetch', async () => Response.json({collection:{items:[
        {data:[{nasa_id:'PIA04216'}], links:[{href:'https://bad.example'}]}, {data:[{nasa_id:'unknown'}]},
    ]}}));
    const items = await findReferences({school:'不能外传'}, {online:true});
    assert.equal(items.length, 2);
    assert.equal(fetch.mock.calls[1].arguments[0], 'https://images-assets.nasa.gov/image/PIA04216/PIA04216~small.jpg');
    assert.equal(fetch.mock.callCount(), 2);
    const [url, opts] = fetch.mock.calls[0].arguments;
    assert.equal(url, 'https://images-api.nasa.gov/search?q=nebula&media_type=image&page_size=12');
    assert.deepEqual({...opts,signal:null},{credentials:'omit',redirect:'error',signal:null});
    fetch.mock.mockImplementation(async () => { throw Error('offline'); });
    assert.equal((await findReferences({referenceId:items[0].id}))[0].id, items[0].id);
    assert.equal(fetch.mock.callCount(), 2);
    assert.equal((await findReferences({}, {online:true})).length, 2);
});

test('用户维护的 PNG 可检索，损坏图与未标记图跳过', async t => {
    fixture(t, ['A-春季花园.png','B-坏图.png','未标记.jpg']);
    const png = PNG.sync.write({width:1,height:1,data:Buffer.from([250,100,40,255])});
    const {openSync,fstatSync,readFileSync,closeSync} = fs;
    t.mock.method(fs,'openSync',(name,flags) => name.endsWith('.png') ? (name.endsWith('花园.png') ? -2 : -3) : openSync(name,flags));
    t.mock.method(fs,'fstatSync',fd => fd < 0 ? {isFile:()=>true,size:png.length,nlink:1} : fstatSync(fd));
    t.mock.method(fs,'readFileSync',fd => fd === -2 ? png : fd === -3 ? Buffer.alloc(0) : readFileSync(fd));
    t.mock.method(fs,'closeSync',fd => { if (fd >= 0) closeSync(fd); });
    const items = await findReferences('春季');
    assert.deepEqual(items.map(i=>i.label),['春季花园','春日山景']);
    assert.equal(items[0].label,'春季花园');
    assert.equal(referencePreview(items[0]).palette[0], '#cb5729');
});

test('合成模式不扫描目录、不读取自备或网络图，不发请求', async t => {
    const listing=t.mock.method(fs,'readdirSync',()=>{ throw Error('no directory scan'); });
    const fetch=t.mock.method(global,'fetch',()=>{ throw Error('no network'); });
    const opened=t.mock.method(fs,'openSync');
    const items=await findReferences({query:'查图库'},{synthetic:true,online:true});
    assert.equal(items.length,8);
    assert.equal(new Set(items.map(i=>i.id)).size,8);
    assert.ok(items.every(i=>i.source.startsWith('原创')));
    const fake={...items[0],path:path.join(root,'A-样本.png')};
    assert.equal(referencePreview(fake,{synthetic:true}),null);
    assert.match(renderReferences([fake],null,{synthetic:true}),/图片已不可用/);
    assert.equal(opened.mock.callCount(),8);
    assert.equal(listing.mock.callCount(),0);
    assert.equal(fetch.mock.callCount(),0);
});

test('意图、场景、风格、名称和排除条件都生效，空结果不补无关图', async()=>{
    const labels=async q=>(await findReferences(typeof q==='string'?{query:q}:q,{synthetic:true})).map(i=>i.label);
    for (const [query,label] of [
        ['只看运动相关','追风跑道'],['找几张暖色调的亲子插画','亲子共读'],['找科技实验参考图','荧光实验室'],
        ['找《几何图书馆》','几何图书馆'],['找阅览室','几何图书馆'],['找自然，不要春日山景','松林湖光'],
        [{name:'蓝天钟楼'},'蓝天钟楼'],[{intent:'招生',scene:'校园',style:'蓝白简约',exclude:['晴空校园']},'蓝天钟楼'],
    ]) assert.deepEqual(await labels(query),[label],JSON.stringify(query));
    for (const query of ['招生海报不要人物','校园开放日','蓝色系招生直播海报','招生海报，不要老师照片']) {
        assert.deepEqual((await labels(query)).sort(),['晴空校园','蓝天钟楼']);
    }
    assert.equal((await labels('排除人像')).length,8);
    assert.deepEqual(await labels('找鲸鱼素材'),[]);
    assert.deepEqual(await labels('找《蓝天》'),[]);
    assert.deepEqual(await labels('找运动素材，不要运动'),[]);
    const [near]=await findReferences({query:'机器人',style:'C'},{synthetic:true});
    assert.equal(near.label,'荧光实验室');
    assert.match(near.matchNote,/相近.*不含机器人/);
    assert.deepEqual(await labels('找《机器人》'),[]);
});

test('换批不重复，翻完后返回空数组', async()=>{
    const page=options=>findReferences({query:'找几张参考图'},{synthetic:true,limit:4,...options});
    const first=await page({}), second=await page({offset:4});
    assert.equal(new Set([...first,...second].map(i=>i.id)).size,8);
    assert.deepEqual(await page({excludeIds:first.map(i=>i.id)}),second);
    assert.deepEqual(await page({offset:8}),[]);
});

test('根据真实画面重心推荐左右留白，明暗分布和局限随预览返回',async()=>{
    const items=await findReferences({},{synthetic:true});
    const analysis=label=>referencePreview(items.find(i=>i.label===label),{synthetic:true}).analysis;
    const a=analysis('亲子共读'),b=analysis('荧光实验室');
    assert.ok(a.focusX<.4 && b.focusX>.6);
    assert.equal(a.space,'right'); assert.equal(b.space,'left');
    assert.equal(a.layout,'right'); assert.equal(b.layout,'left');
    assert.ok(a.lightRatio>.5 && b.darkRatio>.8);
    assert.ok(a.spaceRatio>0 && a.spaceRatio<1);
    assert.match(a.limitation,/估算/);
    assert.match(renderReferences(items.slice(0,1),null,{synthetic:true}),/视觉重心/);
});
