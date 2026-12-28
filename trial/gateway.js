'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { createSession } = require('./session');
const { createWorkspace } = require('./design');

function readCode(input) {
    return new Promise((resolve, reject) => {
        let line = '';
        function done(error) {
            input.pause();
            input.off('data', read).off('error', done).off('end', end);
            if (input.isTTY) input.setRawMode(false);
            if (error) reject(Error('输入失败'));
            else resolve(line);
        }
        function end() { done(); }
        function read(chunk) {
            for (const c of chunk.toString()) {
                if (c === '\n' || c === '\r') return done();
                if (c === '\x03' || c === '\x04' || line.length >= 64) return done(true);
                line += c;
            }
        }
        if (input.isTTY) {
            input.setRawMode(true);
            console.info('请粘贴一次性随机串并回车，输入隐藏。');
        }
        input.on('data', read).once('error', done).once('end', end).resume();
    });
}

function createReceiver({team, allowed, code, root, provider, reply, stop, showFile, services={}}) {
    const open = ownerKey => createWorkspace(path.join(root, ownerKey), {
        ...services, provider, showFile:team ? undefined : showFile,
    });
    if (team) {
        if (!provider) throw Error('请配置模型服务');
        return require('./team').createTeam({allowed, bind:open, reply});
    }
    let workspace;
    const receive=createSession({code,bind:key=>{
        workspace=open(key);
        return workspace.talk;
    },reply,stop});
    return {receive,close:async()=>workspace?.close()};
}

async function main() {
    if (process.argv.length !== 3 || !['--live','--team'].includes(process.argv[2])) throw Error();
    const team=process.argv[2]==='--team';
    const provider=await require('./provider').connect();
    let client, ws, receiver, closing = false;
    async function stop() {
        if (closing) return;
        closing = true;
        try {
            ws?.close({ force: true });
            await receiver?.close();
            process.exit(0);
        } catch { process.exit(1); }
    }
    receiver = createReceiver({
        team, provider, root:path.join(__dirname,'个人项目'),
        allowed:process.env.SHUNGE_ALLOWED?.split(',').map(v=>v.trim()),
        code:team ? undefined : await readCode(process.stdin),
        showFile(file) {
            if (process.stdout.isTTY) console.info('在访达按 ⇧⌘G，粘贴下一行并回车打开。\n' + file);
        },
        reply: payload => client.im.message.reply(payload),
        stop,
    });
    process.once('SIGINT', stop);
    process.once('SIGTERM', stop);
    const { appId, appSecret } = process.env.FEISHU_APP_ID || process.env.FEISHU_APP_SECRET
        ? {appId:process.env.FEISHU_APP_ID,appSecret:process.env.FEISHU_APP_SECRET}
        : JSON.parse(fs.readFileSync(path.join(__dirname, '../data/feishu.json'), 'utf8'));
    if (typeof appId !== 'string' || !appId.trim() || typeof appSecret !== 'string' || !appSecret.trim()) throw Error();
    const sdk = require('@larksuiteoapi/node-sdk');
    const silent = () => {};
    const logger = { trace: silent, debug: silent, info: silent, warn: silent, error: silent };
    const options = { appId, appSecret, domain: sdk.Domain.Feishu, logger };
    client = new sdk.Client(options);
    const eventDispatcher = new sdk.EventDispatcher({ logger }).register({ 'im.message.receive_v1': receiver.receive });
    ws = new sdk.WSClient({ ...options, onReady: () => console.info('试用连接已就绪。'),
        onError: () => console.error('试用连接异常。') });
    await ws.start({ eventDispatcher });
}
if (require.main === module) main().catch(() => {
    console.error('试用未启动，请检查启动参数、随机串和本机配置。');
    process.exit(1);
});
module.exports = { readCode, createReceiver };
