'use strict';
const { createHash, timingSafeEqual } = require('node:crypto');
const digest = value => createHash('sha256').update(value).digest();
const validId = value => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,160}$/.test(value);
const ttl = 300000;

function createSession({ code, talk, bind, reply, stop, now = Date.now }) {
    if (typeof code !== 'string' || !/^[0-9a-f]{64}$/.test(code) || new Set(code).size < 10 ||
        [16, 32].some(n => code.slice(0, n).repeat(64/n) === code)) throw Error('随机串无效');
    let expected = digest(code);
    code = null;
    const started = now();
    const messages = new Set(), events = new Set();
    let owner, closed = false, tail = Promise.resolve();
    function finish() {
        if (closed) return;
        closed = true;
        expected = null;
        clearTimeout(timer);
        return stop();
    }
    const timer = setTimeout(() => { Promise.resolve(finish()).catch(() => console.error('关闭失败。')); }, ttl);
    timer.unref();

    async function handle(event) {
        const m = event?.message, s = event?.sender;
        const chat = m?.chat_id, user = s?.sender_id?.open_id, id = m?.message_id;
        if (closed || m?.chat_type !== 'p2p' || s?.sender_type !== 'user' || m.message_type !== 'text' ||
            ![chat, user, id, event.event_id].every(validId) || messages.has(id) || events.has(event.event_id) ||
            typeof m.content !== 'string' || m.content.length > 4096 || !/^\d{13}$/.test(String(m.create_time))) return;
        const time = Number(m.create_time), current = now();
        if (time < started || time < current - ttl || time > current + 10000) return;
        let text;
        try { text = JSON.parse(m.content)?.text; } catch { return; }
        if (typeof text !== 'string' || !text.trim()) return;
        text = text.trim();
        let greeting = '';
        if (!owner) {
            if (current >= started + ttl) return finish();
            const match = /^(?:(.+?)\s+)?试用#([a-f0-9]{64})$/s.exec(text);
            if (!match || !timingSafeEqual(digest(match[2]), expected)) return;
            text = (match[1] || '帮助').trim();
            if (/试用#|[a-f0-9]{64}/i.test(text)) return;
            if (bind) talk = bind(digest(JSON.stringify([chat, user])).toString('hex'));
            owner = { chat, user, time };
            expected = null;
            clearTimeout(timer);
            greeting = '已绑定本次私聊。\n';
        } else if (owner.chat !== chat || owner.user !== user || time < owner.time || /试用#|[a-f0-9]{64}/i.test(text)) return;
        messages.add(id);
        events.add(event.event_id);
        const end = text === '结束试用';
        try {
            const answer = end ? '本次试用已结束。' : await talk(text);
            await reply({ path: { message_id: id }, data: { msg_type: 'text', content: JSON.stringify({ text: greeting + answer }) } });
        } finally {
            if (end) await finish();
        }
    }
    // Serialize binding, edits and replies. Never retry with a different destination.
    return event => {
        tail = tail.then(() => handle(event)).catch(() => console.error('处理或回复失败，未转发。'));
        return tail;
    };
}
module.exports = { createSession };
