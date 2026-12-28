'use strict';
const assert = require('node:assert/strict');
const test = require('node:test');
const {createDialog} = require('./design');
const {createGallery} = require('./visual-advisor');

const photos = ['晨光操场','篮球场','跑道一角','校园看台','校门','图书馆'].map((label,i)=>({label,id:String(i+1),style:'B'}));
const analysis = {focusX:.4,focusY:.6,lightRatio:.5,darkRatio:.2,spaceRatio:.3,space:'left',layout:'left',summary:'左侧较空',advice:'标题靠左',limitation:'只能估算留白'};
function makeRefs() {
    const calls = [];
    return {
        calls,
        async findReferences(brief, options) {
            calls.push({brief,options});
            assert.equal(options.synthetic,true);
            assert.equal(options.online,false);
            const list = /运动/.test(brief.query) ? photos.slice(0,4) : photos;
            return list.filter(p=>!options.excludeIds.includes(p.id)).slice(0,options.limit);
        },
        referencePreview(item,options) {
            assert.equal(options.synthetic,true);
            return {palette:['#0044ff','#222222','#ffffff','#ff3300'],analysis};
        },
    };
}
test('口语询图在模型前执行，否定、制作和设计咨询不触发检索',async()=>{
    const refs=makeRefs(), questions=[];
    const ask=createDialog(()=>assert.fail('不应出稿'),{refs,synthetic:true,provider:{model:'test',chat:async m=>{questions.push(m);return '建议';}}});
    await ask('开启智能对话');
    const searches=['找几张招生海报','想看看其他学校的招生海报','有没优秀的招生案例？','能帮忙搜一搜开放日海报吗','找图','有好看的招生海报吗？','帮我找几张招生海报，不要联网','帮我找几张招生海报，不要付费','不要出稿，只帮我找几张招生海报'];
    for(const line of searches) {
        assert.match(await ask(line),/晨光操场/);
    }
    assert.match(await ask('第二张好在哪？'),/标题靠左/);
    assert.match(await ask('就选第二张'),/已选第2张/);
    assert.equal(refs.calls.length,searches.length);
    assert.equal(questions.length,0);
    for (const line of ['不要帮我找招生海报','假设我让你找招生海报','帮我看看这张海报怎么样','给我推荐一个招生海报设计方向','给我做张海报']) await ask(line);
    assert.equal(refs.calls.length,searches.length);
});
test('图库换批排除旧编号，保留筛选限制，精确名称无结果不返回相似图', async()=>{
    const refs = makeRefs(), gallery = createGallery(refs,true);
    assert.match(await gallery.browse('查图库'),/晨光操场/);
    assert.match(await gallery.browse('换一批'),/图书馆/);
    assert.equal(refs.calls[1].options.excludeIds.length,4);
    assert.match(await gallery.browse('换一批'),/没有新一批/);
    assert.match(await gallery.browse('只看运动相关'),/篮球场/);
    await gallery.browse('排除人像');
    assert.match(refs.calls.at(-1).brief.query,/运动.*排除人像/);
    assert.match(await gallery.browse('帮我查图库，精确名称「晨光」'),/没有找到/);
    assert.match(gallery.choose(1),/没有该编号/);
});
test('未确认时选图与取消独立于文案，确认后将参考分析传给画布',async()=>{
    const refs=makeRefs(), writes=[];
    const ask = createDialog(data=>{writes.push(data);return 'demo';},{refs,synthetic:true});
    assert.match(await ask('做运动会海报之前，先帮我找参考图'),/晨光操场/);
    assert.match(await ask('选第一张'),/左侧较空/);
    assert.match(await ask('取消选择'),/取消参考/);
    assert.match(await ask('选第2张'),/篮球场/);
    assert.equal(writes.length,0);
    await ask('帮我做一张招生直播海报');
    await ask('学校：示例中学；时间：5月8日 19:00；平台：抖音；行动：点击预约');
    const updated = await ask('平台不是抖音是视频号，风格不是A是B');
    assert.match(updated,/平台：视频号/);
    assert.match(updated,/风格：B/);
    assert.equal(writes.length,0);
    assert.match(await ask('确认'),/按选中参考出稿/);
    assert.match(await ask('按选中参考出稿'),/标题靠左/);
    assert.equal(writes.length,2);
    assert.equal(writes[1].referenceId,'2');
    assert.deepEqual(writes[1].referenceAnalysis,analysis);
    assert.equal(writes[1].platform,'视频号');
    await ask('找图库参考');
    assert.equal(writes.length,2);
});
test('设计咨询和自审不调用模型、不写草稿，知识库有来源',async()=>{
    let calls = 0;
    const ask=createDialog(()=>{calls++;},{synthetic:true,interpret:()=>{calls++;}});
    assert.match(await ask('二维码周围需要留白吗？'),/QR Code|DENSO|四个模块|4 个模块/i);
    assert.match(await ask('交付前怎么自检？'),/人工核对/);
    assert.equal(calls,0);
});
test('真实内置图库口语检索、排除、选图追问与构图传递',async()=>{
    const writes=[];
    const ask=createDialog(data=>{writes.push(data);return 'demo';},{synthetic:true});
    assert.match(await ask('库里搜建筑'),/几何图书馆/);
    assert.match(await ask('物料库找操场照片'),/追风跑道/);
    assert.match(await ask('找图书馆做背景'),/几何图书馆/);
    assert.match(await ask('找《几何图书馆》'),/找到 1 张/);
    assert.match(await ask('找《云端猫头鹰》'),/没有找到.*关键词|没有找到.*可试/);
    assert.doesNotMatch(await ask('找校园参考图，不要钟楼'),/蓝天钟楼/);
    assert.match(await ask('只看运动主题'),/追风跑道/);
    assert.match(await ask('排除人像'),/追风跑道/);
    assert.match(await ask('先用第一张做参考'),/重心/);
    assert.match(await ask('刚才选的是哪张？'),/追风跑道/);
    assert.equal(writes.length,0);
    await ask('帮我做一张运动会海报');
    await ask('学校：示例中学；时间：5月8日 19:00；地点：操场；参与方式：直接到场');
    await ask('确认');
    assert.match(await ask('按选中参考出稿'),/已应用参考配色与构图/);
    assert.ok(writes[1].referenceAnalysis.layout);
    assert.equal(writes[1].palette.length,4);
});
test('带约束的视觉咨询先给操作建议，不触发图库或建稿',async()=>{
    const ask=createDialog(()=>assert.fail('意外建稿'),{synthetic:true,refs:{findReferences:()=>assert.fail('不应检索图库')}});
    for (const [query,answer] of [
        ['家长群小图，校训和开播时间选哪个？',/^优先保留开播时间/],['浅底白字看不清，要保留底色',/^保留浅色底/],
        ['预约码压字了怎么处理',/^把预约码移到/],['甲：参考图铺满字小，乙：大字清晰留白。哪个合适？',/^按文字描述，我建议先用乙/],
        ['文案太长，怎么减字？',/^先删/],['竖版海报裁成方图怎么办？',/^先套 1:1/],
    ]) assert.match(await ask(query),answer);
});
