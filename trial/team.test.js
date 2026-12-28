'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createTeam } = require('./team');
const A = 'ou_alice', B = 'ou_bob', start = 1_800_000_000_000;

function setup(t, overrides = {}) {
    let seq = 0, time = start;
    const keys = [], replies = [], closed = [];
    const team = createTeam({ allowed: [A, B], now: () => time,
        bind(key) {
            const index = keys.push(key);
            return { talk: text => `${index}:${text}`, close: () => closed.push(index) };
        }, reply: request => replies.push(request), ...overrides });
    t.after(team.close);
    function event(user = A, text = '帮助', chat = 'oc_demo') {
        return { event_id: `evt_${++seq}`, sender: { sender_type: 'user', sender_id: { open_id: user } },
            message: { chat_type: 'p2p', chat_id: chat, message_id: `om_${seq}`, message_type: 'text',
                create_time: String(time), content: JSON.stringify({ text }) } };
    }
    return { ...team, keys, replies, closed, event, advance: ms => { time += ms; } };
}

test('名单须明确且逐项有效', () => {
    for (const allowed of [undefined, [], Array(1), '*', ['*'], [A, 'ou_*'], ['ou_'], ['all'], ['oc_demo'], [1]]) {
        assert.throws(() => createTeam({ allowed, bind() {}, reply() {} }), /open_id/);
    }
});

test('过滤未授权、群聊、机器人、异常或过时消息与两类重放', async t => {
    const { receive, event, keys, replies, advance } = setup(t);
    const old = event();
    advance(300001);
    const good = event();
    for (const bad of [null, old, event('ou_unknown'), event(A, '试用#abc'), event(A, 'a'.repeat(64)),
        { ...good, sender: { ...good.sender, sender_type: 'app' } },
        ...[{ chat_type: 'group' }, { message_type: 'image' }, { content: '{' }, { content: ' '.repeat(4097) },
            { create_time: start + 310002 }, { message_id: '../bad' }].map(change =>
            ({ ...good, message: { ...good.message, ...change } }))]) await receive(bad);
    assert.equal(keys.length, 0);
    await Promise.all([receive(good), receive({ ...good, event_id: 'new' }), receive({ ...good, message: event().message })]);
    assert.deepEqual(replies, [{ path: { message_id: good.message.message_id },
        data: { msg_type: 'text', content: JSON.stringify({ text: '1:帮助' }) } }]);
});

test('用户和私聊分别绑定，结束只释放当前会话，关闭幂等', async t => {
    const { receive, event, keys, closed, replies, close } = setup(t);
    for (const e of [event(), event(B), event(A, '帮助', 'oc_other'), event(A, '结束试用'), event(B), event()]) await receive(e);
    assert.deepEqual(closed, [1]);
    assert.equal(new Set(keys).size, 3);
    assert.equal(keys[0], keys[3]);
    for (const key of keys) assert.match(key, /^[a-f0-9]{64}$/);
    assert.equal(JSON.parse(replies[4].data.content).text, '2:帮助');
    await Promise.all([close(), close()]);
    await receive(event());
    assert.equal(replies.length, 6);
    assert.deepEqual(closed.sort(), [1, 2, 3, 4]);
});

test('同用户跨私聊串行且队列有界，其他用户可并行，关闭等待在途工作', async t => {
    let resume;
    const gate = new Promise(resolve => { resume = resolve; });
    const seen = [];
    const { event, receive, close } = setup(t, { bind: async () => ({
        async talk(text) { seen.push(text); if (text === '0') await gate; return text; }, close() {} }) });
    const pending = Array.from({ length: 20 }, (_, i) => receive(event(A, String(i), `oc_${i % 2}`)));
    await receive(event(B, 'other'));
    const before = [...seen];
    const done = close();
    resume();
    await done;
    assert.deepEqual(before, ['0', 'other']);
    assert.deepEqual(seen, ['0', 'other', ...Array.from({ length: 15 }, (_, i) => String(i + 1))]);
    await Promise.all(pending);
});

test('会话满载拒绝新增，闲置后释放并重新绑定', async t => {
    const { event, receive, keys, closed, advance } = setup(t);
    for (let i = 0; i < 65; i++) await receive(event(A, '帮助', `oc_${i}`));
    assert.equal(keys.length, 64);
    advance(1800001);
    await receive(event(A, '回来', 'oc_0'));
    assert.equal(closed.length, 64);
    assert.equal(keys.length, 65);
    assert.equal(keys[0], keys[64]);
    await receive(event(B));
    assert.equal(keys.length, 66);
});

test('去重满载时保留有效记录，到期后恢复', async t => {
    const { event, receive, replies, advance } = setup(t);
    for (let i = 0; i < 4097; i++) await receive(event());
    assert.equal(replies.length, 4096);
    advance(310001);
    await receive(event());
    assert.equal(replies.length, 4097);
});

test('回复失败不改投、不重放、不阻塞后续消息', async t => {
    const ids = [];
    const { event, receive } = setup(t, { reply({ path }) { ids.push(path.message_id); throw Error('模拟失败'); } });
    const first = event();
    await receive(first);
    await receive(first);
    await receive(event());
    assert.deepEqual(ids, ['om_1', 'om_2']);
});
