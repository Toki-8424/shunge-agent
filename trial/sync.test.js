'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const {startSync} = require('./sync');
const data = {school:'学校',title:'宣讲',subtitle:'看课程',time:'今晚八点',platform:'视频号',action:'预约',style:'B',referenceId:'ref1',palette:['#000000','#111111','#eeeeee','#ff0000']};
async function setup(t, onSave) {
    const base = fs.mkdtempSync(path.join(os.tmpdir(), 'canvas-test-'));
    const root = path.join(base, 'root'), dir = path.join(root, '草稿');
    fs.mkdirSync(dir, {recursive:true});
    const sync = await startSync({root,onSave});
    t.after(async () => {
        await sync.close();
        assert.equal(path.dirname(base), path.resolve(os.tmpdir()));
        assert.ok(path.basename(base).startsWith('canvas-test-'));
        fs.rmSync(base, {recursive:true});
    });
    const publish = (target, brief = data) => {
        const entry = sync.publish({dir:target, data:brief});
        assert.equal(fs.statSync(entry).mode & 0o777, 0o600);
        const url = new URL(fs.readFileSync(entry, 'utf8').match(/href="([^"]+)"/)[1]);
        assert.equal(url.hostname, '127.0.0.1');
        return url;
    };
    return {base, root, dir, sync, publish, url:publish(dir)};
}
function request(url, body, headers = {}, suffix = '') {
    const post = body !== undefined;
    return new Promise((resolve,reject) => {
        const req = http.request({hostname:'127.0.0.1', port:url.port, path:url.pathname + suffix, agent:false,
            method:post ? 'POST' : 'GET', headers:{...(post && {Origin:url.origin, 'If-Match':'1','Content-Type':'application/json'}), ...headers}}, res => {
            let text = '';
            res.setEncoding('utf8');
            res.on('data', chunk => { text += chunk; });
            res.on('end', () => resolve({status:res.statusCode, text, headers:res.headers}));
        });
        req.on('error', reject);
        req.end(typeof body === 'string' ? body : JSON.stringify(body));
    });
}

test('双击入口指向回环，完整保存，旧标签失效，新版可继续保存', async t => {
    const saves = [];
    const {dir,url} = await setup(t, value => saves.push(value));
    const page = await request(url);
    assert.equal(page.status,200);
    assert.ok(page.text.includes('<svg') && !page.text.includes(dir));
    assert.equal(page.headers['cache-control'],'no-store');
    assert.equal(page.headers['referrer-policy'],'strict-origin');
    assert.match(page.headers['content-security-policy'], /img-src blob: data:; connect-src 'self'/);
    const changed = {...data,title:'最新标题',layout:{title:{x:-21,y:40,size:89}}};
    const res = await request(url,changed);
    assert.equal(res.status,200);
    assert.deepEqual(JSON.parse(res.text),{ok:true,revision:2});
    assert.ok((await request(url)).text.includes(changed.title));
    assert.equal((await request(url,data)).status,409);
    assert.equal((await request(url,{...changed,palette:undefined},{'If-Match':'2'})).status,200);
    assert.deepEqual(saves,[{dir,data:changed},{dir,data:changed}]);
});

test('活动和直播类型锁定，旧版直播兼容，活动信息由服务端保留', async t => {
    const saves = [];
    const {url,dir,publish} = await setup(t, ({data}) => saves.push(data));
    const event = {...data,kind:'event',topic:'校园开放日',audience:'家长',platform:'操场',action:'现场签到'};
    assert.equal((await request(url,event)).status,400);
    assert.equal((await request(url,{...data,kind:'live'})).status,200);
    assert.deepEqual(saves,[data]);
    assert.throws(() => publish(dir,{...event,kind:'other'}));
    assert.throws(() => publish(dir,{...event,topic:'字'.repeat(21)}));
    const current = publish(dir,event);
    const page = await request(current);
    assert.equal(page.status,200);
    assert.ok(page.text.includes('"kind":"event"') && page.text.includes('"topic":"校园开放日"'));
    for (const patch of [{kind:undefined},{kind:'live'},{kind:null},{kind:'other'},{topic:'替换'},{audience:'学生'},{speaker:'新增'}]) {
        assert.equal((await request(current,{...event,...patch})).status,400);
    }
    const edited = {...event,title:'访校邀请'};
    assert.equal((await request(current,{...edited,audience:undefined})).status,200);
    assert.deepEqual(saves,[data,edited]);
    const live = {...data,kind:'live',speaker:'张老师'};
    const latest = publish(dir,live);
    assert.equal((await request(latest,{...live,kind:'event'})).status,400);
    assert.equal((await request(latest,data)).status,200);
    assert.deepEqual(saves,[data,edited,live]);
});

test('参考构图由服务端锁定，画布改文字和排版不丢构图', async t => {
    const saves = [];
    const {url,dir,publish} = await setup(t, ({data}) => saves.push(data));
    const analysis = {focusX:0,focusY:1,lightRatio:0.6,darkRatio:0.2,spaceRatio:0.35,
        space:'left',layout:'left',summary:'重心靠下',advice:'左侧留白',limitation:'仅据明暗估计'};
    assert.equal((await request(url,{...data,referenceAnalysis:analysis})).status,400);
    for (const patch of [{focusX:1.01},{focusY:'1'},{layout:'top'},{space:'center'},{extra:true},{summary:null}]) {
        assert.throws(() => publish(dir,{...data,referenceAnalysis:{...analysis,...patch}}));
    }
    const current = publish(dir,{...data,referenceAnalysis:analysis});
    assert.equal((await request(current)).status,200);
    for (const changed of [null,{...analysis,layout:'right'},{...analysis,focusY:0.2},{...analysis,advice:'改动'}]) {
        assert.equal((await request(current,{...data,referenceAnalysis:changed})).status,400);
    }
    const edited = {...data,title:'新标题',layout:{title:{x:1,y:2,size:70}}};
    assert.equal((await request(current,edited)).status,200);
    assert.equal((await request(current,{...edited,palette:undefined},{'If-Match':'2'})).status,200);
    assert.deepEqual(saves,[{...edited,referenceAnalysis:analysis},{...edited,referenceAnalysis:analysis}]);
});

test('拒绝陌生 Host、跨域、陌生路径、伪造目录、无效内容和超限请求', async t => {
    let count = 0;
    const {url,base} = await setup(t, () => count++);
    for (const headers of [{Host:'localhost'}, {Origin:'null'}, {Origin:'http://127.0.0.1:1'}, {'Sec-Fetch-Site':'cross-site'}, {'Content-Type':'text/plain'}]) {
        const result = await request(url,data,headers);
        assert.ok([403,415].includes(result.status));
        assert.equal(result.headers['access-control-allow-origin'],undefined);
    }
    for (const suffix of ['/', '?dir=other', '/../../']) assert.equal((await request(url,data,{},suffix)).status,404);
    for (const body of ['{',{}, {...data,dir:base}, {...data,style:'A'}, {...data,referenceId:'else'}, {...data,layout:{title:{x:0,y:0,size:181}}}]) assert.equal((await request(url,body)).status,400);
    assert.equal((await request(url,'x'.repeat(33000))).status,413);
    assert.equal(count,0);
});

test('不同会话、越界目录、链接、替换目录、重发和退出均隔离', async t => {
    let count = 0;
    const {url,publish,base,root,dir,sync} = await setup(t, () => count++);
    const other = await setup(t, () => count++);
    assert.equal((await request(new URL(url.pathname,other.url),data)).status,404);
    const link = path.join(root,'link');
    fs.symlinkSync(base,link,'dir');
    for (const target of [root,base,link,'relative']) assert.throws(() => publish(target));
    const next = publish(dir);
    assert.equal((await request(url,data)).status,409);
    fs.renameSync(dir,path.join(root,'old'));
    fs.mkdirSync(dir);
    assert.equal((await request(next,data)).status,409);
    const latest = publish(dir);
    sync.invalidate();
    assert.equal((await request(latest,data)).status,409);
    await sync.close();
    await assert.rejects(request(latest),{code:'ECONNREFUSED'});
    assert.throws(() => publish(dir));
    assert.equal(count,0);
});

test('排版不合格返回 422，原页修正后可用相同版本保存', async t => {
    const saved = [];
    const {url} = await setup(t, async ({data}) => {
        if (data.layout.title.y === 400) throw Object.assign(Error('排版冲突'), {code:'INVALID_DRAFT'});
        saved.push(data);
    });
    const draft = {...data,title:'新标题',layout:{title:{x:0,y:400,size:72}}};
    const rejected = await request(url,draft);
    assert.equal(rejected.status,422);
    assert.deepEqual(JSON.parse(rejected.text),{ok:false});
    assert.ok(!(await request(url)).text.includes(draft.title));
    draft.layout.title.y = 0;
    const corrected = await request(url,draft);
    assert.equal(corrected.status,200);
    assert.deepEqual(JSON.parse(corrected.text),{ok:true,revision:2});
    assert.deepEqual(saved,[draft]);
    assert.equal((await request(url,draft)).status,409);
});

test('保存冲突不推进版本，同一版本并发只接收一次', async t => {
    const started = Promise.withResolvers(), gate = Promise.withResolvers();
    let count = 0;
    const {url} = await setup(t, async () => {
        if (++count === 1) throw Error('旧项目');
        started.resolve();
        await gate.promise;
    });
    assert.equal((await request(url,data)).status,409);
    const first = request(url,data);
    await started.promise;
    try { assert.equal((await request(url,data)).status,409); }
    finally { gate.resolve(); }
    assert.equal((await first).status,200);
    assert.equal(count,2);
});
