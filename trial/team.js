'use strict';
const { createHash } = require('node:crypto');
const digest = value => createHash('sha256').update(value).digest('hex');
const validId = value => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,160}$/.test(value);
const TTL = 300000, IDLE = 1800000, MAX_SESSIONS = 64, MAX_PENDING = 16, MAX_SEEN = 4096;

// Optional internal adapter. The caller authenticates Feishu events before dispatch.
function createTeam({ allowed, bind, reply, now = Date.now }) {
    if (!Array.isArray(allowed) || !allowed.length ||
        Array.from(allowed).some(id => !validId(id) || !/^ou_[a-zA-Z0-9][a-zA-Z0-9_-]*$/.test(id))) {
        throw Error('需要明确的飞书用户 open_id 名单');
    }
    if (![bind, reply, now].every(fn => typeof fn === 'function')) throw Error('企业服务配置无效');
    const users = new Set(allowed.map(digest));
    const started = now(), sessions = new Map(), queues = new Map();
    const messages = new Map(), events = new Set();
    let closing;

    async function release(slot) {
        const session = slot.session;
        slot.session = null;
        try { await session?.close(); } catch { /* Never log adapter errors or payloads. */ }
    }

    function enqueue(slot, work, isMessage = true) {
        const queue = queues.get(slot.user) || { tail: Promise.resolve(), count: 0, jobs: 0 };
        queues.set(slot.user, queue);
        queue.jobs++;
        if (isMessage) queue.count++;
        slot.pending++;
        queue.tail = queue.tail.then(work).catch(() => {}).finally(() => {
            if (isMessage) queue.count--;
            if (!--queue.jobs) queues.delete(slot.user);
            if (!--slot.pending) {
                if (!slot.session) sessions.delete(slot.key);
                else slot.last = now();
            }
        });
        return queue.tail;
    }

    function sweep(current) {
        for (const slot of sessions.values()) {
            if (!slot.pending && current - slot.last >= IDLE) enqueue(slot, () => release(slot), false);
        }
        for (const [id, record] of messages) {
            if (record.until >= current) break;
            messages.delete(id);
            events.delete(record.event);
        }
    }
    const timer = setInterval(() => sweep(now()), 60000);
    timer.unref();

    async function receive(event) {
        const m = event?.message, s = event?.sender;
        const chat = m?.chat_id, open = s?.sender_id?.open_id, id = m?.message_id;
        if (closing || m?.chat_type !== 'p2p' || s?.sender_type !== 'user' || m.message_type !== 'text' ||
            ![chat, open, id, event.event_id].every(validId) || typeof m.content !== 'string' ||
            m.content.length > 4096 || !['string', 'number'].includes(typeof m.create_time) ||
            !/^\d{13}$/.test(String(m.create_time))) return;
        const user = digest(open), current = now(), time = Number(m.create_time);
        if (!users.has(user) || time < started || time < current - TTL || time > current + 10000) return;
        let text;
        try { text = JSON.parse(m.content)?.text; } catch { return; }
        if (typeof text !== 'string' || !text.trim() || /试用#|[a-f0-9]{64}/i.test(text)) return;
        text = text.trim();
        sweep(current);
        const msg = digest(id), evt = digest(event.event_id), key = digest(JSON.stringify([chat, open]));
        const slot = sessions.get(key) || { key, user, pending: 0, time: 0 };
        // Keep every accepted ID until its entire replay window has passed.
        if (messages.has(msg) || events.has(evt) || messages.size >= MAX_SEEN || time < slot.time ||
            queues.get(user)?.count >= MAX_PENDING || (!sessions.has(key) && sessions.size >= MAX_SESSIONS)) return;
        messages.set(msg, { event: evt, until: current + TTL + 10000 });
        events.add(evt);
        sessions.set(key, slot);
        slot.time = time;
        return enqueue(slot, async () => {
            if (now() - time > TTL) return;
            const end = text === '结束试用';
            if (end) await release(slot);
            else slot.session ??= await bind(key);
            const answer = end ? '本次试用已结束。' : await slot.session.talk(text);
            if (typeof answer !== 'string') return;
            await reply({ path: { message_id: id }, data: { msg_type: 'text', content: JSON.stringify({ text: answer }) } });
        });
    }

    async function close() {
        if (!closing) {
            clearInterval(timer);
            closing = Promise.all([...queues.values()].map(queue => queue.tail)).then(async () => {
                for (const slot of sessions.values()) await release(slot);
                sessions.clear();
                messages.clear();
                events.clear();
                users.clear();
            });
        }
        await closing;
    }
    return { receive, close };
}
module.exports = { createTeam };
