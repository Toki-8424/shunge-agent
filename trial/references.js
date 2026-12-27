'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const jpeg = require('jpeg-js');
const { PNG } = require('pngjs');

const root = path.join(__dirname, 'references');
const catalog = new Map([
    ['春日山景.jpg', ['d5a6943ceaed5590', '春日山景', 'B', '原创示意图', '山景 绿意 自然 暖橘 操场 全景']],
    ['蓝天钟楼.jpg', ['192ef9467ad8234c', '蓝天钟楼', 'A', '原创示意图', '学校 建筑 校门 蓝白 清新 简约 留白']],
    ['PIA14417.jpg', ['a223cd179dabc64a', '哑铃星云', 'C', 'NASA · PIA14417', '深紫 科技 星空 宇宙 红色']],
    ['PIA04216.jpg', ['805a91a4878cc5cc', '蚂蚁星云', 'C', 'NASA · PIA04216', '科技 星空 宇宙 对称 光影']],
    ['PIA04220.jpg', ['ffcba9a8452eedac', '三叶星云', 'C', 'NASA · PIA04220', '深紫 科技 星空 竖版']],
    ['PIA07902.jpg', ['00abb80af15decca', '螺旋星云', 'C', 'NASA · PIA07902', '深蓝 科技 星空 光环']],
]);

// Only fetch known public IDs. Never follow links supplied by search results.
async function publicBytes(url) {
    const res = await fetch(url, { credentials: 'omit', redirect: 'error', signal: AbortSignal.timeout(4000) });
    if (!res.ok) throw Error('Public catalog unavailable');
    const chunks = [];
    let total = 0;
    for await (const chunk of res.body) {
        total += chunk.length;
        if (total > 512 * 1024) throw Error('Oversized response');
        chunks.push(chunk);
    }
    return Buffer.concat(chunks);
}

async function cacheCandidate(id) {
    const name = `${id}.jpg`;
    const file = path.join(root, name);
    if (fs.existsSync(file)) return;
    const bytes = await publicBytes(`https://images-assets.nasa.gov/image/${id}/${id}~small.jpg`);
    const {width,height,data} = jpeg.decode(bytes, {maxResolutionInMP: 1, maxMemoryUsageInMB: 32});
    const clean = jpeg.encode({width,height,data},90).data;
    if (createHash('sha256').update(clean).digest('hex').slice(0,16) !== catalog.get(name)[0]) return;
    if (fs.realpathSync(root) === root) fs.writeFileSync(file, clean, {flag:'wx', mode:0o600});
}

async function publicMatches() {
    try {
        const body = await publicBytes('https://images-api.nasa.gov/search?q=nebula&media_type=image&page_size=12');
        const results = JSON.parse(body).collection.items.map(item => item.data[0].nasa_id);
        const hits = [...catalog.keys()].map(name => path.parse(name).name).filter(id => /^PIA\d+$/.test(id) && results.includes(id));
        await Promise.allSettled(hits.map(cacheCandidate));
        return hits;
    } catch { return []; }
}

function load(file) {
    if (path.dirname(file) !== root || fs.realpathSync(root) !== root) return null;
    const name = path.basename(file);
    const known = catalog.get(name);
    const own = /^([ABC])-([\p{L}\p{N} _·-]{1,32})\.(?:jpe?g|png)$/iu.exec(name);
    if (!known && (!own || !own[2].trim() || /人像|人物|人脸|内部|二维码|证件|隐私|机密/.test(name))) return null;
    const fd = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW | fs.constants.O_NONBLOCK);
    let bytes;
    try {
        const stat = fs.fstatSync(fd);
        if (!stat.isFile() || stat.nlink !== 1 || stat.size > 8 * 1024 * 1024) return null;
        bytes = fs.readFileSync(fd);
    } finally { fs.closeSync(fd); }
    const id = createHash('sha256').update(bytes).digest('hex').slice(0, 16);
    if (known && id !== known[0]) return null;
    const [, label, style, source, tags] = known || [id, own[2].trim(), own[1].toUpperCase(), '自备图库', ''];
    let image;
    if (/\.png$/i.test(name)) {
        if (bytes.readUInt32BE(16) * bytes.readUInt32BE(20) > 12000000) return null;
        image = PNG.sync.read(bytes);
    } else {
        image = jpeg.decode(bytes, { maxResolutionInMP: 12, maxMemoryUsageInMB: 192, tolerantDecoding: false });
    }
    const { width, height, data } = image;
    if (!width || !height) return null;
    const scale = Math.min(1, 640 / Math.max(width, height));
    const w = Math.max(1, Math.round(width * scale)), h = Math.max(1, Math.round(height * scale));
    const pixels = Buffer.alloc(w * h * 4, 255);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const i = (Math.floor(y / scale) * width + Math.floor(x / scale)) * 4;
        for (let c = 0; c < 3; c++) pixels[(y * w + x) * 4 + c] = 255 - (255 - data[i + c]) * data[i + 3] / 255;
    }
    return { item: { id, label, style, source, path: file }, tags, pixels, w, h };
}

// Rank colors by their frequency and saturation, preserving contrast for text and paper.
function colors(pixels) {
    const bins = new Map();
    for (let i = 0; i < pixels.length; i += 16) {
        const r = pixels[i], g = pixels[i+1], b = pixels[i+2];
        const key = (r >> 5) * 64 + (g >> 5) * 8 + (b >> 5);
        const bin = bins.get(key) || { sum: [0,0,0], n: 0 };
        bin.sum[0] += r; bin.sum[1] += g; bin.sum[2] += b; bin.n++;
        bins.set(key, bin);
    }
    const ranked = Array.from(bins.values(), ({sum, n}) => {
        const rgb = sum.map(v => v / n);
        return { rgb, weight: n * (5 + Math.max(...rgb) - Math.min(...rgb)) ** 2 };
    }).sort((a,b) => b.weight - a.weight);
    const vivid = ranked.filter(({rgb}) => Math.max(...rgb) >= 95 && Math.max(...rgb) - Math.min(...rgb) >= 32);
    const primary = (vivid[0] || ranked[0]).rgb;
    const accent = [...vivid, ...ranked].find(({rgb}) => Math.hypot(...rgb.map((v,i) => v - primary[i])) > 135)?.rgb || primary;
    const hex = (rgb, factor, add = 0) => '#' + rgb.map(v => Math.round(v * factor + add).toString(16).padStart(2,'0')).join('');
    return [hex(primary, .77, 10), hex(primary, .21, 12), hex(primary, .08, 234), hex(accent, .85, 16)];
}

async function findReferences(brief = {}, { online = false, synthetic = false } = {}) {
    const hits = !synthetic && online === true ? await publicMatches() : [];
    const text = typeof brief === 'string' ? brief : [brief.title, brief.subtitle, brief.school, brief.query].join(' ');
    let files;
    try { files = synthetic ? [...catalog.keys()].filter(k=>!k.startsWith('PIA')).sort() : fs.readdirSync(root).sort(); } catch { return []; }
    const found = new Map();
    for (const name of files) {
        try {
            const known = catalog.get(name);
            const remote = known?.[3].startsWith('NASA');
            if (remote && !hits.includes(path.parse(name).name) && brief.referenceId !== known[0]) continue;
            const loaded = load(path.join(root, name));
            if (!loaded) continue;
            const { item, tags } = loaded;
            const pairs = (item.label + ' ' + tags).matchAll(/(?=(\S\S))/gu);
            let score = [...pairs].filter(m => text.includes(m[1])).length * 4;
            if (text.includes(item.label)) score++;
            if (brief.style === item.style) score += 8;
            if (remote) score += 100;
            if (item.id === brief.referenceId) score += 1000;
            if (!found.has(item.id)) found.set(item.id, { item, score, rgb: colors(loaded.pixels)[0].slice(1).match(/../g) });
        } catch { /* Ignore missing, corrupt or unreviewed files independently. */ }
    }
    const selected = found.get(brief.referenceId);
    if (selected) for (const entry of found.values()) {
        const distance = Math.hypot(...entry.rgb.map((v,i) => parseInt(v,16) - parseInt(selected.rgb[i],16)));
        entry.score += 12 - distance / 32;
    }
    return [...found.values()].sort((a,b) => b.score - a.score).slice(0,12).map(v => v.item);
}

function referencePreview(item) {
    try {
        const loaded = load(item.path);
        if (!loaded || loaded.item.id !== item.id) return null;
        const { pixels, w, h, item: {label, source} } = loaded;
        const jpg = jpeg.encode({ width: w, height: h, data: pixels }, 85);
        return { dataUrl: 'data:image/jpeg;base64,' + jpg.data.toString('base64'), label, source, palette: colors(pixels) };
    } catch { return null; }
}

function searchLinks() {
    const topics = [['蓝白简约 招生海报','zhaoshenghaibao'], ['暖橘插画 教育海报','jiaoyuhaibao'], ['深紫科技 直播海报','zhibohaibao']];
    return topics.map(([topic,key]) => {
        const q = encodeURIComponent(topic);
        const links = [['站酷',`https://www.zcool.com.cn/search/content?word=${q}`], ['花瓣',`https://huaban.com/search?q=${q}`], ['千图',`https://www.58pic.com/tupian/${key}.html`], ['包图',`https://ibaotu.com/tupian/${key}.html`]];
        return `<p>${topic}　${links.map(([name,url]) => `<a href="${url}" target="_blank" rel="noopener noreferrer nofollow">${name}</a>`).join('　')}</p>`;
    }).join('') + `<p>直播场景　<a href="https://m.ibaotu.com/tupian/zhibokehaibao.html" target="_blank" rel="noopener noreferrer nofollow">直播课海报</a>　<a href="https://m.ibaotu.com/tupian/zhiboyurehaibao.html" target="_blank" rel="noopener noreferrer nofollow">直播预热海报</a></p>`;
}

function renderReferences(items, selectedId) {
    const cards = items.map((item, i) => {
        const preview = referencePreview(item);
        if (!preview) return `<article>${i+1} · 图片已不可用，请重新检索</article>`;
        const { label, source, palette, dataUrl } = preview;
        return `<article><h2>${i+1} · ${label}${selectedId === item.id ? '　✓ 已选' : ''}</h2>
            <img src="${dataUrl}" alt="${label}"><p>${source}</p><div>${palette.map((c,k) => `<span><b style="background:${c}"></b>${['主色','正文','底色','强调'][k]}<br>${c}</span>`).join('')}</div></article>`;
    }).join('');
    return `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>海报参考图库</title><style>
body{margin:5%;background:#f4f5ef;color:#193832;font:16px/1.55 system-ui}main{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,340px),1fr));gap:22px;max-width:1180px}article{background:white;border-radius:18px;padding:5%}h2{font-size:20px;margin:0 0 12px}img{width:100%;aspect-ratio:16/10;object-fit:contain;background:#f4f5ef}div{display:flex;gap:2%}span{flex:1;font-size:clamp(11px,3vw,14px)}b{display:block;height:28px;border-radius:5px;margin-bottom:6px}p{color:#506660}</style>
<body><h1>海报参考图库</h1><p>在聊天中回复「第 1 张参考图」选择风格和配色。原图仅作参考。</p><main>${cards || '暂无可用图片'}</main>
<footer><h2 style="margin-top:2em">手动搜索更多设计</h2><p>点击才会打开外部网站。站酷、花瓣按风格和主题搜索，千图、包图按主题搜索。</p>${searchLinks()}</footer></body></html>`;
}
module.exports = { findReferences, renderReferences, referencePreview };
