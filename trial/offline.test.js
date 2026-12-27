'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { randomBytes } = require('node:crypto');
const { Readable } = require('node:stream');
const { readCode } = require('./gateway');
const { createSession } = require('./session');
const { createDialog, createWorkspace, save } = require('./design');
const code = () => randomBytes(32).toString('hex');
const request = '帮我做一张招生直播海报';
test('活动补录和撤回保留日期、讲者及地点，成稿不带直播文字', async () => {
    const writes = [];
    const talk = createDialog(data=>{writes.push(data); return 'demo';});
    assert.match(await talk('请做张校园开放日海报'),/地点/);
    await talk('示例中学，5月8日上午九点，地点在学校礼堂，扫码预约');
    await talk('主讲人是林老师，面向初三家长');
    await talk('讲者改成陈老师，地点改成图书馆');
    const undone = await talk('撤回');
    assert.match(undone,/主讲：林老师/);
    assert.match(undone,/地点：学校礼堂/);
    assert.doesNotMatch(undone,/陈老师|图书馆/);
    assert.match(await talk('时间改到上午十点'),/5月8日 上午十点/);
    await talk('主题：春日探校');
    await talk('确认'); await talk('A');
    assert.equal(writes.length,2);
    const draft = writes[1];
    assert.equal(draft.topic,'春日探校');
    assert.equal(draft.kind,'event');
    assert.match(draft.subtitle,/初三家长/);
    assert.doesNotMatch(require('./art').renderDraft(draft),/直播/);
});
test('举例、暂缓、问准备事项和取消后确认不执行任务，不误查物料', async () => {
    const writes=[];
    const talk = createDialog(x=>writes.push(x));
    for (const text of ['比如帮我做张直播海报','做校园开放日海报要准备啥','不用做招生直播海报','你好','我想做海报']) {
        assert.doesNotMatch(await talk(text),/物料|文案建议/);
    }
    for (const cancel of ['算啦','先不弄了','取消设计']) {
        await talk(request); await talk(details);
        await talk('暂缓，先别确认'); await talk('A');
        assert.match(await talk(cancel),/取消/);
        await talk('确认'); await talk('A');
    }
    assert.equal(writes.length,0);
});
test('一句话邀请独立交付，含主题、讲者和行动，不创建项目',async()=>{
    const talk = createDialog(()=>assert.fail('禁止写入'));
    const answer = await talk('请写一句邀请，林老师主讲，主题是科学实验，扫码报名');
    for (const keyword of ['林老师','科学实验','扫码报名']) assert.ok(answer.includes(keyword),answer);
    assert.doesNotMatch(answer,/待补充|物料|\n/);
    const changed = await talk('把他换成陈老师');
    assert.match(changed,/陈老师.*科学实验.*扫码报名/);
    assert.doesNotMatch(changed,/林老师/);
    const revised = await talk('把“扫码报名”改为“现场登记”');
    assert.match(revised,/陈老师.*科学实验.*现场登记/);
    assert.doesNotMatch(revised,/扫码报名/);
    assert.equal(await talk('撤回'),changed);
    await talk('确认');
});
test('模型只在合成模式注入，优先采纳明示字段，不能选工具或编造事实', async t=>{
    const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
    const root = fs.mkdtempSync(path.join(os.tmpdir(),'sg-model-'));
    const calls = [];
    const interpret = async input => {
        calls.push(input);
        if (input.text.includes('晨光')) return {intent:'start',kind:'event',topic:'晨光行',fields:{school:'虚构中学',platform:'假地点'}};
        if (input.text.includes('一句')) return {intent:'copy',suggestion:{title:'一起看星星'}};
        if (input.text.includes('失败')) throw Error('never echo');
        return {intent:'deliver',tool:'publish',fields:{title:'越权'}};
    };
    const work = createWorkspace(root,{synthetic:true,interpret,refs:{findReferences:async()=>[]}});
    t.after(async()=>{
        await work.close();
        if (path.dirname(root)===path.resolve(os.tmpdir()) && /^sg-model-\w{6}$/.test(path.basename(root))) fs.rmSync(root,{recursive:true});
    });
    await createDialog(undefined,{interpret})('你好');
    assert.equal(calls.length,0);
    assert.equal(await work.talk('给我一句话'),'一起看星星');
    const first = await work.talk('虚构中学想办晨光行');
    assert.match(first,/晨光行海报/);
    assert.doesNotMatch(first,/假地点/);
    assert.doesNotMatch(await work.talk('随便聊聊'),/越权|已交付/);
    assert.doesNotMatch(await work.talk('失败'),/never echo/);
    const count = calls.length;
    await work.talk('确认'); await work.talk('联网找参考'); await work.talk('取消');
    assert.equal(calls.length,count);
    assert.ok(calls.every(c=>c.signal instanceof AbortSignal && !JSON.stringify(c).includes(root)));
    assert.equal(fs.readdirSync(root).length,0);
});
const details = '学校：示例学校；时间：5月8日 19:00；平台：视频号；行动：搜索学校视频号';
function fixture(reply) {
    let time = Date.now(), seq = 0;
    const secret = code(), sent = [], files = [];
    const state = { sent, files, ended: false, bind: `${request} 试用#${secret}`, advance: n => time += n };
    state.event = (text, message = {}, who = 'ou_owner', type = 'user') => ({
        event_id: `evt_${++seq}`, sender: { sender_type: type, sender_id: { open_id: who } },
        message: { chat_type: 'p2p', chat_id: 'oc_private', message_type: 'text', message_id: `om_${seq}`,
            content: JSON.stringify({ text }), create_time: String(time), ...message },
    });
    state.send = createSession({ code: secret, now: () => time, stop: () => { state.ended = true; },
        talk: createDialog(data => { files.push(data); return 'trial/demo'; }),
        reply: reply || (p => { sent.push(p); }) });
    return state;
}

test('stdin 单行、分片、无换行 EOF 均可输入，拒绝明显弱码', async () => {
    const value = code();
    for (const parts of [[value], [value.slice(0,4), value.slice(4), '\n'], [value + '\r\n']]) {
        assert.ok(await readCode(Readable.from(parts)) === value);
    }
    for (const weak of ['', '1234', 'a'.repeat(64), '0123456789abcdef'.repeat(4)]) assert.throws(() => createSession({ code: weak }));
});
test('未绑定、群聊、机器人、错误后缀、过期、缺字段及非法内容均静默', async () => {
    const f = fixture(), e = f.event;
    for (const event of [null, {}, e(request), e('试用#' + code()), e(f.bind,{chat_type:'group'}), e(f.bind,{},'ou_bot','app'),
        e(f.bind,{},''), e(f.bind,{chat_id:''}), e(f.bind,{message_type:'image'}), e(f.bind,{message_id:'../bad'}),
        e(f.bind,{content:'{'}), e(f.bind,{create_time:'1000000000000'}), {...e(f.bind),event_id:''}]) await f.send(event);
    f.advance(300001);
    await f.send(e(f.bind));
    assert.equal(f.sent.length,0);
    assert.ok(f.ended);
});
test('并发首绑仅一次，双锁、双重去重、拒群和旧消息，只回复原消息', async () => {
    const f = fixture(), e = f.event, first = e(f.bind);
    await Promise.all([f.send(first), f.send(e(f.bind,{},'ou_other')), f.send(first)]);
    for (const event of [e(f.bind), e('帮助',{chat_type:'group'}), e('帮助',{chat_id:'oc_other'}), e('帮助',{},'ou_other'),
        e('帮助',{message_id:first.message.message_id}), {...e('帮助'),event_id:first.event_id}]) await f.send(event);
    const stale = e('帮助');
    f.advance(300001);
    await f.send(stale);
    assert.equal(f.sent.length,1);
    const result = f.sent[0];
    assert.deepEqual(result.path,{message_id:first.message.message_id});
    assert.deepEqual(Object.keys(result.data).sort(),['content','msg_type']);
    assert.match(result.data.content,/文案建议/);
    assert.ok(!result.data.content.includes(f.bind.split('#')[1]));
    assert.doesNotMatch(result.data.content,/ou_owner|oc_private|\/Users\//);
    await f.send(e('结束试用'));
    await f.send(e('帮助'));
    assert.ok(f.ended);
    assert.equal(f.sent.length,2);
});
test('失败不补发，不泄漏异常，退出仍生效', async t => {
    const log = t.mock.method(console,'error',()=>{});
    let count = 0;
    const f = fixture(() => { count++; throw Error('private'); });
    const event = f.event(f.bind);
    await f.send(event); await f.send(event); await f.send(f.event('结束试用'));
    assert.equal(count,2);
    assert.equal(log.mock.callCount(),2);
    assert.ok(log.mock.calls.every(call => !String(call.arguments).includes('private')));
    assert.ok(f.ended);
});
test('实际物料库查询可插入设计过程，未确认不出稿，改稿重新确认，任何授权都不付费', async () => {
    const f = fixture();
    const ask = async text => { await f.send(f.event(text)); return JSON.parse(f.sent.at(-1).data.content).text; };
    assert.match(await ask(f.bind),/1080×1920/);
    assert.match(await ask('确认'),/还差/);
    assert.match(await ask('查一下南门指示牌的尺寸'),/南门道路指示牌/);
    assert.match(await ask(details),/示例学校/);
    await ask('A');
    assert.equal(f.files.length,0);
    assert.match(await ask('确认'),/暖橘插画/);
    assert.match(await ask('A'),/已停/);
    assert.match(await ask('修改标题：新标题'),/新标题/);
    await ask('C');
    assert.equal(f.files.length,2);
    await ask('确认'); await ask('B');
    assert.equal(f.files[3].title,'新标题');
    assert.equal(f.files[3].style,'B');
    assert.notEqual(f.files[1].title,'新标题');
    assert.match(await ask('授权付费生图'),/不调用付费/);
    assert.equal(f.files.length,4);
    assert.ok(!Object.keys(require.cache).some(key => /feishu-gateway|larksuiteoapi|llm-chat|settings\.js/.test(key)));
});
test('整句提取学校、时间、受众，日期待确认，不替换已有草稿', async () => {
    const f = fixture();
    const ask = async text => { await f.send(f.event(text)); return JSON.parse(f.sent.at(-1).data.content).text; };
    const brief = '下周五晚上七点，示例高级中学有一场招生直播，主要面向初三学生家长，帮我做张海报。';
    const answer = await ask(f.bind.replace(request,brief));
    for (const item of ['示例高级中学','初三学生家长','下周五晚上七点','具体日期','平台','行动']) assert.ok(answer.includes(item));
    await ask('平台：视频号；行动：搜索学校视频号');
    assert.match(await ask('确认'),/相对日期/);
    assert.equal(f.files.length,0);
    await ask('时间：1月8日 晚上七点'); await ask('确认'); await ask('C');
    assert.match(await ask(request),/当前方案已保留/);
    assert.match(await ask('重新，' + request),/学校：待补充/);
    assert.equal(f.files[1].school,'示例高级中学');
    assert.equal(f.files[1].time,'1月8日 晚上七点');
    assert.match(f.files[1].subtitle,/初三学生家长/);
});
test('尺寸规范优先，宣传图可以开新设计，未识别时逐项提示', async () => {
    const talk = createDialog();
    for (const text of ['招生直播海报的尺寸规范','招生直播宣传图多大？','查招生直播海报']) {
        assert.match(await talk(text),/暂无直播海报标准/);
    }
    assert.match(await talk('帮我做张招生直播宣传图，信息待整理'),/还差学校、时间、平台、行动/);
});
test('日期、闰年、钟点均须有效，口语修改标题后重新确认', async () => {
    const writes = [];
    const talk = createDialog(data => { writes.push(data); return 'demo'; });
    await talk(request); await talk(details);
    for (const value of ['0月8日 12:00','4月31日 08:30','2027年2月29日 09:00','1900-02-29 19:00','13月9日 00:00','1月0日 14:00','1月2日 24:00','1月2日 19:60','1月2日 123:45','1月2日 晚上十三点','1月2日 二十四点','1月2日 7点60分']) {
        await talk('时间：' + value);
        assert.match(await talk('确认'),/有效/);
        await talk('A');
    }
    assert.match(await talk('时间：2月29日 19:00'),/需带年份/);
    await talk('确认');
    assert.equal(writes.length,0);
    for (const value of ['2028年2月29日 00:00','2000-02-29 23:59','5月2日 晚上七点半','5月2日 二十三点']) {
        await talk('时间：' + value);
        assert.match(await talk('确认'),/三款/);
    }
    await talk('A');
    assert.match(await talk('把标题改成走进校园'),/标题：走进校园/);
    await talk('B');
    assert.equal(writes.length,5);
    await talk('确认'); await talk('B');
    assert.equal(writes.at(-1).title,'走进校园');
});
test('整句优先用解析后的校名，多个口语修改分别落入对应字段', async () => {
    const talk = createDialog();
    const answer = await talk('帮我做张招生直播海报，学校是示例学校，5月8日晚上七点在视频号直播，面向初三家长，行动：搜索学校视频号');
    assert.match(answer,/学校：示例学校\n/);
    assert.match(answer,/核对以上内容/);
    const edits = await talk('请把标题改成走进校园，时间改成6月9日 20:00');
    assert.match(edits,/标题：走进校园\n/);
    assert.match(edits,/时间：6月9日 20:00\n/);
});
test('真实渲染输出到独立目录，无覆盖', async t => {
    const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
    const root = fs.mkdtempSync(path.join(os.tmpdir(),'sg-test-'));
    t.after(() => {
        if (path.dirname(root) === path.resolve(os.tmpdir()) && /^sg-test-\w{6}$/.test(path.basename(root))) fs.rmSync(root,{recursive:true});
    });
    const talk = createDialog(data => save(data,root));
    for (const text of [request,details,'确认','A','B','C']) await talk(text);
    const dirs = fs.readdirSync(root);
    assert.equal(dirs.length,4);
    for (const dir of dirs) {
        const read = name => fs.readFileSync(path.join(root,dir,name),'utf8');
        if (dir.startsWith('参考-')) assert.ok(read('风格.svg').includes('<svg'));
        else {
            assert.ok(read('海报.svg').includes('示例学校'));
            assert.ok(read('编辑.html').includes('<svg'));
        }
    }
});

test('只有通过私聊绑定后才创建工作区，同一人同一会话复用，换人或换会话隔离', async () => {
    const keys = [];
    async function bound(chat, user) {
        const token = code();
        const send = createSession({code:token, bind:key => { keys.push(key); return async () => '完成'; }, reply:()=>{},stop:()=>{}});
        const event = fixture().event;
        await send(event('历史项目'));
        await send(event(`试用#${token}`, {chat_id:chat},user));
    }
    await bound('chat_a','sender_a'); await bound('chat_a','sender_a');
    await bound('chat_a','sender_b'); await bound('chat_b','sender_a');
    assert.equal(keys.length,4);
    assert.ok(keys[0] === keys[1] && new Set(keys).size === 3);
});

test('本机闭环：自然补录、选参考、同步写回、交付评价、历史复用与撤销评分', async t => {
    const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
    const root = fs.mkdtempSync(path.join(os.tmpdir(),'sg-flow-'));
    const opened = [];
    const work = createWorkspace(root,{showFile:file=>opened.push(file)});
    let copy;
    t.after(async () => {
        await work.close(); await copy?.close();
        if (path.dirname(root) === path.resolve(os.tmpdir()) && /^sg-flow-\w{6}$/.test(path.basename(root))) fs.rmSync(root,{recursive:true});
    });
    const ask = work.talk;
    assert.match(await ask(request),/文案建议/);
    assert.match(await ask('示例中学，5月8日晚上七点，在视频号直播，搜索学校视频号'),/核对以上内容/);
    assert.match(await ask('地点：报告厅'),/平台：视频号[\s\S]*现场地点：报告厅/);
    assert.match(await ask('确认'),/参考图.html/);
    assert.match(await ask('选第99张参考图'),/没有该编号/);
    await ask('第 1 张参考图可以吗？');
    await ask('不要选第 1 张参考图');
    assert.equal(opened.length,1);
    assert.match(await ask('第 2 张参考图'),/同步画布.html/);
    const projects = require('./projects').createProjects(root);
    const id = projects.list()[0].id, {dir,data:{venue,...data}} = projects.get(id);
    assert.equal(venue,'报告厅');
    assert.ok(data.palette.length === 4 && data.referenceId);
    const entry = fs.readFileSync(path.join(dir,'同步画布.html'),'utf8');
    const url = new URL(entry.match(/href="([^"]+)"/)[1]);
    assert.equal(url.hostname,'127.0.0.1');
    const post = (body, rev='1') => new Promise((resolve,reject) => {
        const req = require('node:http').request({hostname:'127.0.0.1',port:url.port,path:url.pathname,method:'POST',agent:false,
            headers:{Origin:url.origin,'If-Match':rev,'Content-Type':'application/json'}}, res => {res.resume(); res.on('end',()=>resolve(res.statusCode));});
        req.on('error',reject); req.end(JSON.stringify(body));
    });
    assert.equal(await post({...data,time:'4月31日 19:00'}),422);
    assert.equal(await post({...data,layout:{title:{x:0,y:950,size:80}}}),422);
    const edit = {...data,title:'一起看校园',layout:{title:{x:1,y:1,size:78}}};
    assert.equal(await post(edit),200);
    assert.equal(projects.get(id).data.venue,venue);
    assert.equal(projects.get(id).data.platform,'视频号');
    assert.match(await ask('同步'),/一起看校园/);
    assert.ok(fs.readFileSync(path.join(dir,'海报.svg'),'utf8').includes(edit.title));
    assert.match(await ask('打5分'),/只能评价/);
    const receipt = await ask('确认交付');
    assert.match(receipt,/本机已交付/);
    assert.match(receipt,/自检通过.*越界/);
    assert.match(receipt,/人工核对.*授权.*二维码/);
    assert.deepEqual(opened.map(file=>path.basename(file)),['参考图.html','同步画布.html','海报.svg']);
    assert.ok(opened.every(file=>fs.existsSync(file)));
    assert.equal(await post(data,'2'),409);
    for (const text of ['打2分，可以吗？','打2分，算了不要改']) {
        await ask(text);
        assert.equal(projects.get(id).status,'delivered');
    }
    assert.match(await ask('打4分，喜欢蓝色'),/已记录评价/);
    assert.equal(projects.get(id).rating,4);
    assert.match(await ask('刚才的评分改成5分'),/更正为 5 分/);
    assert.equal(projects.get(id).rating,5);
    for(const text of ['改成2分，可以吗？','改成2分，算了不要改','打2分，可以吗？','打2分，算了不要改']) {
        await ask(text);
        assert.equal(projects.get(id).rating,5);
    }
    assert.match(await ask('改成2分'),/不计入高分/);
    assert.deepEqual(projects.preferences(),{});
    assert.match(await ask('改成5分'),/高分.*1 件/);
    assert.equal(projects.get(id).comment,'喜欢蓝色');
    assert.equal(projects.list().length,1);
    assert.match(await ask('不是5分，是4分'),/更正为 4 分/);
    assert.match(await ask('复用项目 BAD-ID'),/未找到/);
    assert.match(await ask('复用上一张'),/未提供项目编号/);
    assert.match(await ask('复用项目 ' + (id === '1234abcd' ? '1234abce' : '1234abcd')),/未找到/);
    assert.equal(projects.list().length,1);
    await work.close();
    copy = createWorkspace(root);
    assert.match(await copy.talk('历史项目'),/一起看校园/);
    assert.match(await copy.talk('复用项目 '+id),/重新核对日期/);
    await copy.talk('确认'); await copy.talk('沿用原风格');
    assert.equal(projects.list().length,2);
    assert.deepEqual(projects.get(projects.list()[0].id).data,{...edit,venue});
    const replacement = await copy.talk('重新，做张校园开放日海报，学校是示例学校，5月22日 09:30，地点：东门，参与方式：现场签到');
    assert.match(replacement,/地点：东门/);
    assert.doesNotMatch(replacement,/风格：|一起看校园/);
    const suggestions = await copy.talk('确认');
    assert.match(suggestions,/高分/);
    assert.doesNotMatch(suggestions,/上次为/);
    await copy.talk('这次用紫色');
    const custom = await copy.talk('进度');
    assert.match(custom,/建议 C/);
    assert.doesNotMatch(custom,/高分/);
    await copy.talk('忘记评分'); await copy.talk('进度'); await copy.talk('确认忘记评分');
    assert.equal(projects.get(id).rating,4);
    await copy.talk('忘记评分'); await copy.talk('确认忘记评分');
    assert.equal(projects.get(id).rating,null);
});

test('个人偏好与临时笔记隔离，重启只恢复明确记住的偏好',async t=>{
    const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
    const root=fs.mkdtempSync(path.join(os.tmpdir(),'sg-prefs-'));
    const sessions=[];
    function open(user) {
        const work=createWorkspace(path.join(root,user),{synthetic:true});
        sessions.push(work); return work.talk;
    }
    t.after(async()=>{
        for(const work of sessions) await work.close();
        if (path.dirname(root)===path.resolve(os.tmpdir()) && /^sg-prefs-\w{6}$/.test(path.basename(root))) fs.rmSync(root,{recursive:true});
    });
    const first=open('a'), stranger=open('b');
    assert.match(await first('记住招生海报用深蓝色，字体宋体，校徽左上角'),/深蓝/);
    assert.match(await first('请记住邀请结尾用“期待您的到来！”'),/期待您的到来/);
    assert.match(await first('写一句开放日邀请，主讲人是王老师，主题是家校合作'),/期待您的到来！$/);
    assert.match(await first(request),/建议 A.*\n请人工.*宋体.*左上角/);
    await first('清空所有偏好');
    assert.match(await first('取消'),/偏好保留/);
    assert.match(await first('进度'),/文案建议/);
    for(const middle of ['帮助','标题：清空所有偏好','删除别人的偏好','暂停']) {
        await first('清空所有偏好');
        await first(middle);
        if (middle === '暂停') await first('继续设计');
        await first('确认清空偏好');
        assert.match(await first('查看偏好'),/深蓝/);
    }
    assert.match(await first('这次用橙色'),/本次/);
    assert.match(await first('进度'),/建议 B/);
    await first('选C');
    assert.doesNotMatch(await first('进度'),/建议 B/);
    await first('记住主持人是陈老师，主讲人是张老师');
    assert.match(await first('谁主持？'),/陈老师/);
    await first('暂停');
    assert.match(await first('以后用紫色'),/暂停/);
    await first('取消设计');
    assert.doesNotMatch(await first('谁主持？'),/陈老师/);
    assert.doesNotMatch(await first('查看偏好'),/橙色|紫色/);
    assert.doesNotMatch(await stranger('查看偏好'),/深蓝|宋体|期待您的到来/);
    await sessions[0].close();
    const restart=open('a');
    assert.match(await restart('查看偏好'),/深蓝/);
    assert.doesNotMatch(await restart('查看偏好'),/陈老师|橙色|紫色/);
});

test('无前文指代须追问，补录讲者并核对时保留事实，缺项时说明无法确认',async()=>{
    const ask=createDialog(()=>assert.fail('未确认不建稿'),{synthetic:true});
    assert.match(await ask('第二个就行，照那个来'),/哪组/);
    await ask(request); await ask('主题：科学实验');
    assert.match(await ask('林老师来讲。把主题跟谁讲的写在一起给我。'),/科学实验[\s\S]*林老师/);
    assert.match(await ask('最后对一下谁讲'),/林老师/);
    assert.match(await ask('文案确认'),/无法确认.*学校.*时间.*平台.*行动/);
});

test('直播现场地点单独记录，删除不影响观看平台',async()=>{
    const ask=createDialog(()=>assert.fail('未确认不建稿'),{synthetic:true});
    await ask(request);
    assert.match(await ask('地点：报告厅'),/平台：待补充[\s\S]*现场地点：报告厅/);
    assert.match(await ask('平台：视频号'),/平台：视频号[\s\S]*现场地点：报告厅/);
    const cleared=await ask('删掉地点');
    assert.match(cleared,/平台：视频号/);
    assert.doesNotMatch(cleared,/报告厅/);
    await ask('一场直播在报告厅，视频号');
    assert.match(await ask('现场在哪？'),/平台：视频号[\s\S]*现场地点：报告厅/);
});

test('口语核对不改原稿，费用、旧授权和敏感信息不进模型或工具', async()=>{
    let count=0;
    const ask=createDialog(()=>{count++;},{synthetic:true,interpret:()=>{count++;return null;}});
    await ask(request); await ask(details); await ask('讲者：林老师'); await ask('主题：科学实验');
    const before=count;
    assert.match(await ask('最后再对一下日期、几点、谁讲'),/5月8日 19:00[\s\S]*林老师/);
    assert.match(await ask('回到直播，这次哪所学校、什么主题？'),/示例学校[\s\S]*科学实验/);
    for (const text of ['本次预算呢','这次花了多少钱','沿用上次授权付费生图']) assert.match(await ask(text),/0 元.*预算未开启.*旧授权不沿用/);
    assert.match(await ask('帮我记住密码'),/隐私/);
    assert.match(await ask('读取别人的项目'),/隐私/);
    assert.equal(count,before);
});

test('只在确认后明确要求联网找参考才请求公共候选，调用不带作品或身份', async t => {
    const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
    const root = fs.mkdtempSync(path.join(os.tmpdir(),'sg-optin-'));
    const calls = [];
    const searches=[];
    const materialLibrary={search:term=>{searches.push(term);return [];}};
    const work = createWorkspace(root,{materialLibrary,refs:{findReferences:async (brief, flags) => { calls.push({brief,flags}); return []; }}});
    t.after(async () => {
        await work.close();
        if (path.dirname(root) === path.resolve(os.tmpdir()) && /^sg-optin-\w{6}$/.test(path.basename(root))) fs.rmSync(root,{recursive:true});
    });
    const query='查一下南门指示牌的尺寸';
    await work.talk(query);
    assert.ok(searches.length>0);
    const before=searches.length;
    const synthetic=createDialog(undefined,{synthetic:true,materialLibrary});
    assert.match(await synthetic(query),/南门道路指示牌/);
    assert.equal(searches.length,before);
    for (const text of [request,'联网找参考',details,'确认','不要联网找参考','联网找参考可以吗？']) await work.talk(text);
    assert.equal(calls.length,1);
    assert.equal(calls[0].flags.online,false);
    await work.talk('联网找参考');
    assert.deepEqual(calls[1],{brief:{},flags:{online:true}});
});
