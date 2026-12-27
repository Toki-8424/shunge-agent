'use strict';
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { randomBytes } = require('node:crypto');
const { isDeepStrictEqual } = require('node:util');
const { renderEditor } = require('./art');

const fields = ['school', 'title', 'subtitle', 'time', 'platform', 'action'];
const metadata = ['topic', 'speaker', 'audience'];
const locked = [...metadata, 'palette', 'referenceAnalysis'];
const keys = [...fields, ...locked, 'kind', 'style', 'referenceId', 'layout'];
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const within = (n, low, high) => Number.isInteger(n) && n >= low && n <= high;
function validAnalysis(value) {
    return record(value) && Object.keys(value).length === 10 &&
        ['focusX','focusY','lightRatio','darkRatio','spaceRatio'].every(k =>
            Number.isFinite(value[k]) && value[k] >= 0 && value[k] <= 1) &&
        ['top','bottom','left','right'].includes(value.space) && ['center','left','right'].includes(value.layout) &&
        ['summary','advice','limitation'].every(k => typeof value[k] === 'string' && value[k].length <= 512 && !/[\x00-\x1f\x7f]/.test(value[k]));
}
function valid(data) {
    if (!record(data) || Object.keys(data).some(k => !keys.includes(k)) || !['A','B','C'].includes(data.style)) return false;
    if (data.kind !== undefined && !['live','event'].includes(data.kind)) return false;
    if (data.referenceAnalysis !== undefined && !validAnalysis(data.referenceAnalysis)) return false;
    if (!metadata.every(k => data[k] === undefined || (typeof data[k] === 'string' && Array.from(data[k]).length <= 20 && !/[\x00-\x1f\x7f]/.test(data[k])))) return false;
    if (!fields.every(k => typeof data[k] === 'string' && data[k].length <= 512 && !/[\x00-\x1f\x7f]/.test(data[k]))) return false;
    const { referenceId, palette, layout } = data;
    if (referenceId !== undefined && (typeof referenceId !== 'string' || !/^[\w.-]{1,160}$/.test(referenceId))) return false;
    if (palette !== undefined && !(Array.isArray(palette) && palette.length === 4 && palette.every(c => typeof c === 'string' && /^#[\da-f]{6}$/i.test(c)))) return false;
    return layout === undefined || (record(layout) && Object.entries(layout).every(([key, v]) =>
        fields.includes(key) && record(v) && Object.keys(v).length === 3 && within(v.x,-1080,1080) &&
        within(v.y,-1920,1920) && within(v.size,16,180)));
}

// Check both the selected path and its physical destination, including on every save.
function directory(root, dir) {
    if (!path.isAbsolute(dir) || path.resolve(dir) !== dir) throw Error('需要草稿绝对路径');
    const rel = path.relative(root, dir);
    if (!rel || rel.split(path.sep)[0] === '..' || fs.realpathSync(dir) !== path.join(fs.realpathSync(root), rel)) throw Error('草稿目录越界');
    const stat = fs.statSync(dir);
    if (!stat.isDirectory()) throw Error('草稿目录无效');
    return `${stat.dev}:${stat.ino}`;
}

async function startSync({ root, onSave }) {
    root = path.resolve(root);
    const base = fs.realpathSync(root);
    let active, closing, saving, host, origin;
    const retired = new Set();
    const server = http.createServer({ requestTimeout: 15000, headersTimeout: 10000 }, (req, res) => {
        res.setHeader('Cache-Control', 'no-store');
        // Keep the POST Origin for same-origin fetch, without sending the secret path.
        res.setHeader('Referrer-Policy', 'strict-origin');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Content-Security-Policy', "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src blob: data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'");
        function reply(status, body = {ok:false}) {
            res.writeHead(status, {'Content-Type': typeof body === 'string' ? 'text/html; charset=utf-8' : 'application/json'});
            res.end(typeof body === 'string' ? body : JSON.stringify(body));
        }
        const h = req.headers, page = active;
        if (h.host !== host || req.headersDistinct.host?.length !== 1 || (h.origin !== undefined && h.origin !== origin)) return reply(403);
        if (!page || req.url !== page.route) return reply(req.method === 'POST' && h.origin === origin && retired.has(req.url) ? 409 : 404);
        if (req.method === 'GET') {
            try { return reply(200, renderEditor(page.data, {revision:page.revision})); }
            catch { return reply(500); }
        }
        if (req.method !== 'POST' || h.origin !== origin || (h['sec-fetch-site'] && h['sec-fetch-site'] !== 'same-origin')) return reply(403);
        if (!/^application\/json(?:;\s*charset=utf-8)?$/i.test(h['content-type'] || '')) return reply(415);
        const chunks = [];
        let size = 0;
        req.on('data', chunk => {
            size += chunk.length;
            if (size <= 32768) chunks.push(chunk);
            else if (!res.writableEnded) reply(413);
        });
        req.on('end', async () => {
            if (res.writableEnded || closing) return;
            if (active !== page || saving || h['if-match'] !== String(page.revision)) return reply(409);
            let data;
            try {
                data = JSON.parse(new TextDecoder('utf-8', {fatal:true}).decode(Buffer.concat(chunks)));
                if (!valid(data) || data.style !== page.data.style || data.referenceId !== page.data.referenceId) return reply(400);
                // Old live canvases omit kind. Preserve the published shape and locked details.
                if ((data.kind ?? 'live') !== (page.data.kind ?? 'live')) return reply(400);
                if (page.data.kind === undefined) delete data.kind;
                else data.kind = page.data.kind;
                for (const key of locked) {
                    if (data[key] !== undefined && !isDeepStrictEqual(data[key], page.data[key])) return reply(400);
                    if (page.data[key] !== undefined) data[key] = structuredClone(page.data[key]);
                }
                if (fs.realpathSync(root) !== base || directory(root, page.dir) !== page.identity) return reply(409);
            } catch { return reply(400); }
            try {
                saving = Promise.resolve(onSave({dir:page.dir, data:structuredClone(data)}));
                await saving;
                if (page !== active) return reply(409);
                page.data = data;
                reply(200, {ok:true, revision:++page.revision});
            } catch (err) { reply(err?.code === 'INVALID_DRAFT' ? 422 : 409); }
            finally { saving = undefined; }
        });
    });
    await new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(0, '127.0.0.1', resolve);
    });
    host = `127.0.0.1:${server.address().port}`;
    origin = `http://${host}`;
    function invalidate() {
        if (active) retired.add(active.route);
        active = undefined;
    }
    function publish({dir, data}) {
        if (closing || fs.realpathSync(root) !== base || !valid(data)) throw Error('无法发布同步画布');
        const identity = directory(root, dir);
        const route = '/' + randomBytes(32).toString('hex');
        const entry = path.join(dir, '同步画布.html');
        const temp = path.join(dir, '.' + randomBytes(16).toString('hex'));
        const url = origin + route;
        fs.writeFileSync(temp, `<!doctype html><meta charset="utf-8"><meta name="referrer" content="no-referrer"><meta http-equiv="refresh" content="0;url=${url}"><title>打开本机画布</title><a href="${url}">打开本机画布</a>`, {flag:'wx', mode:0o600});
        try { fs.renameSync(temp, entry); }
        catch (err) { fs.unlinkSync(temp); throw err; }
        invalidate();
        active = {dir, identity, route, data:structuredClone(data), revision:1};
        return entry;
    }
    function close() {
        invalidate();
        retired.clear();
        closing ??= Promise.allSettled([saving, new Promise(resolve => {
            server.close(resolve);
            server.closeAllConnections();
        })]).then(() => undefined);
        return closing;
    }
    return { publish, invalidate, close };
}
module.exports = { startSync };
