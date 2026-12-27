'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const jpeg = require('jpeg-js');
const { PNG } = require('pngjs');

const root = path.join(__dirname, 'references');
const catalog = new Map([
    ['春日山景.jpg', ['d5a6943ceaed5590', '春日山景', 'B', '原创示意图', '春天 春季 山景 绿意 自然 风景 暖橘 全景 研学 户外']],
    ['蓝天钟楼.jpg', ['192ef9467ad8234c', '蓝天钟楼', 'A', '原创示意图', '校园 学校 建筑 校门 蓝白 清新 简约 留白 招生 开放日']],
    ['晴空校园.jpg', ['0e582e3f203ed450','晴空校园','A','原创插画','校园 学校 教学楼 钟楼 建筑 纸飞机 蓝天 开学 招生 开放日 校庆 蓝白 清新 简约 留白']],
    ['追风跑道.jpg', ['0faa78b94421e89d','追风跑道','B','原创插画','校园 运动会 运动 跑步 操场 田径 体育 比赛 活力 红色 暖橘 热血 彩旗']],
    ['亲子共读.jpg', ['7dd13d1001a6acdd','亲子共读','B','原创插画','亲子 家庭 家长 儿童 幼儿园 阅读 读书 绘本 书香 小熊 可爱 温馨 暖橘 暖色 留白']],
    ['荧光实验室.jpg', ['ce8372bf82febd56','荧光实验室','C','原创插画','科技 科学 实验 科创 创新 化学 理科 烧瓶 星空 深紫 深色 未来 霓虹 留白']],
    ['几何图书馆.jpg', ['04f938822489be87','几何图书馆','A','原创插画','校园 建筑 现代 简约 几何 图书馆 阅览室 阅读 书香 阶梯 极简 蓝色 设计']],
    ['松林湖光.jpg', ['ccb109c1e3339679','松林湖光','A','原创插画','风景 山景 山水 湖水 森林 松树 清新 绿色 自然 户外 研学 生态 春游 环保 留白']],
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

function load(file, synthetic = false) {
    if (path.dirname(file) !== root || fs.realpathSync(root) !== root) return null;
    const name = path.basename(file);
    const known = catalog.get(name);
    if (synthetic && (!known || !known[3].startsWith('原创'))) return null;
    const own = /^([ABC])-([\p{L}\p{N} _·-]{1,32})\.(?:jpe?g|png)$/iu.exec(name);
    if (!known && (!own || !own[2].trim() || /人像|人物|人脸|肖像|写真|合影|真人|老师照片|内部|二维码|证件|隐私|机密/.test(name))) return null;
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

// Edge contrast estimates visual weight. Low-detail tiles approximate usable space.
function analyzeComposition({pixels, w, h}) {
    let light=0, dark=0, total=0, mx=0, my=0;
    const tiles = Array.from({length: 48}, () => ({n:0, energy:0}));
    const row = new Float32Array(w);
    for (let y=0; y<h; y++) {
        let previous=0;
        for (let x=0; x<w; x++) {
            const i=(y*w+x)*4;
            const lum=.213*pixels[i]+.715*pixels[i+1]+.072*pixels[i+2];
            if (lum>=180) light++;
            if (lum<85) dark++;
            const edge=(x ? Math.abs(lum-previous) : 0)+(y ? Math.abs(lum-row[x]) : 0);
            const weight=Math.max(0,edge-4);
            row[x]=previous=lum;
            const u=(x+.5)/w, v=(y+.5)/h;
            total+=weight; mx+=weight*u; my+=weight*v;
            const tile=tiles[Math.floor(v*6)*8+Math.floor(u*8)];
            tile.n++; tile.energy+=weight;
        }
    }
    const round=n=>Math.round(n*1000)/1000;
    const focusX=total ? round(mx/total) : .5, focusY=total ? round(my/total) : .5;
    const lightRatio=round(light/(w*h)), darkRatio=round(dark/(w*h));
    const scores={top:[], bottom:[], left:[], right:[]};
    let quiet=0, count=0;
    tiles.forEach(({energy,n},i)=>{
        if (!n) return;
        count++;
        const activity=energy/n;
        if (activity<2) quiet++;
        if (i<16) scores.top.push(activity);
        if (i>=32) scores.bottom.push(activity);
        if (i%8<3) scores.left.push(activity);
        if (i%8>=5) scores.right.push(activity);
    });
    const spaceRatio=round(quiet/count);
    const mean=values=>values.length ? values.reduce((a,b)=>a+b,0)/values.length : Infinity;
    const space=Object.keys(scores).sort((a,b)=>mean(scores[a])-mean(scores[b]))[0];
    const layout=['left','right'].includes(space) ? space : focusX>.58 ? 'left' : focusX<.42 ? 'right' : 'center';
    const pct=v=>Math.round(100*v)+'%';
    const area={top:'上方',bottom:'下方',left:'左侧',right:'右侧'}[space];
    const align={left:'左对齐',right:'右对齐',center:'居中'}[layout];
    const summary=`视觉重心距左 ${pct(focusX)}、距顶 ${pct(focusY)}。低细节区约 ${pct(spaceRatio)}，亮部 ${pct(lightRatio)}，暗部 ${pct(darkRatio)}。`;
    const advice=`${area}相对简洁，标题可放在${area}并${align}。${darkRatio>.5?'深底配浅字':lightRatio>.5?'浅底配深字':'建议加纯色文字底板'}。`;
    const limitation='按像素边缘和亮度估算，低细节区域可能包含主体，套用后请检查遮挡和文字对比度。';
    return {focusX,focusY,lightRatio,darkRatio,spaceRatio,space,layout,summary,advice,limitation};
}

const groups = ['校园 学校 校园风','建筑 楼房','科技 科创 科技感','运动 体育 运动会','亲子 家庭','自然 山水 自然风','阅读 读书','清新 小清新','暖橘 暖色 暖橙 橙色 橘色','蓝白 蓝色','深紫 紫色','简约 极简','插画 手绘 卡通','实验 实验室','星空 星云','招新 招生','户外 研学','温馨 温暖','绿色 绿意','深色 暗色','留白 空白'].map(s=>s.split(' '));
const styleTerms={A:'现代 简约',B:'插画',C:'科技'};
const robotics=/机器人(?:社团|课程|大赛|比赛|竞赛|活动|编程)?|人工智能|编程|机器学习|创客|\b(?:AI|STEM|STEAM)\b/gi;
const nearbyNote='仅为相近的科技插画，画面是实验烧瓶，不含机器人。';
const cleanQuery=s=>s.replace(/色调/g,'色').replace(/只看|仅看|只要|仅要|只想看|能否|帮忙|风格的|为我|我想|一批|几幅|一套|有没有|无人物|无人像|参考用|供参考/g,'')
    .replace(/帮我|给我|麻烦|请|能不能|有没有|想要|需要|来点|来些|看一下|看看|换一批|下一批|换批|再来|搜索|检索|查找|搜搜|找找|推荐|查询|查|搜|找|看|展示|提供|素材库|参考图库|图库|图片库|参考图片|参考图|参考|灵感|素材|图片|配图|海报|模板|风格|主题|场景|本地|本机|联网|在线|网上|类似|相关|适合|关于|一些|一组|几张|[一二三四五六七八九十\d]+张|一下|里面|图(?!书馆)|[里张个点些的吧吗呢要想来用和与及、，。？！？,\s]/gu,'');

function criteria(query, excluded) {
    const negative=[].concat(excluded || []);
    const positive=String(query || '').slice(0,512).replace(/(?:不要有|不要|不想要|不含|排除|去掉|别用|不带|避开|除了|不看|别给|不喜欢|不想看|不需要|别带)\s*([^，,。；;！!\s]+)/g,(_,part)=>{
        negative.push(...part.split(/、|和|或/)); return ' ';
    });
    const exact=positive.match(/[《「“"]([^》」”"]+)[》」”"]|(?:名称|名字|名叫|叫做|精确匹配)[:：为是\s]*([^，。\s]+)/);
    const terms=cleanQuery(positive.replace(robotics,'科技'));
    const styles=positive.match(/(?:^|[^a-z])([ABC])(?:款|类|风|版|型|$|[^a-z])/i)?.[1].toUpperCase();
    const includes=(text,s)=>text.includes(s) || groups.some(g=>g.includes(s) && g.some(t=>text.includes(t)));
    return (item,tags)=>{
        const text=[item.label,tags,item.source,styleTerms[item.style]].join(' ');
        if (negative.some(raw=>{
            const s=cleanQuery(String(raw)).replace(/(?:风|色系|以外|之外)$/,'');
            if ([...catalog.values()].some(entry=>entry[1]===s)) return s===item.label;
            return s && (includes(text,s) || s===item.style || String(raw).includes(item.label) ||
                groups.some(g=>g.some(word=>s.includes(word)) && g.some(word=>text.includes(word))));
        })) return false;
        if (exact) return item.label===(exact[1] || exact[2]);
        if (styles && item.style!==styles) return false;
        if (!terms || terms===item.label) return true;
        let remain=terms.replace(/[ABC](款|类|风|版|型)?/gi,'');
        const keywords=[...groups.flat(),...tags.split(' '),item.label,item.source,'原创','示意图','现代','简约','插画','科技'];
        for (const word of keywords.sort((a,b)=>b.length-a.length)) {
            if (word && remain.includes(word) && includes(text,word)) remain=remain.replaceAll(word,'');
        }
        remain=remain.replace(/(?:风|感|色系|类|系|做|有|偏|带|为主|更多|全部|所有|首页|列表|看看|可选|可用|名称|教育|直播|活动|宣传|设计|一批|第\d+批)/g,'');
        return !remain || text.includes(remain);
    };
}

async function findReferences(brief = {}, options = {}) {
    const { online=false, limit=12, offset=0, excludeIds=[] }=options;
    const synthetic=options.synthetic || brief.synthetic===true;
    const hits = !synthetic && online === true ? await publicMatches() : [];
    const intent=typeof brief.intent==='string' && /\p{Script=Han}/u.test(brief.intent) ? brief.intent : '';
    const query=typeof brief==='string' ? brief : [brief.query,intent,brief.scene,brief.style && !/^[ABC]$/.test(brief.style) ? brief.style : ''].filter(Boolean).join(' ');
    const text = [brief.title, brief.subtitle, brief.school,query].join(' ');
    const matches=criteria(query,brief.exclude || options.exclude);
    let files;
    try { files = synthetic ? [...catalog.keys()].filter(k=>!k.startsWith('PIA')).sort() : fs.readdirSync(root).sort(); } catch { return []; }
    const found = new Map();
    for (const name of files) {
        try {
            const known = catalog.get(name);
            const remote = known?.[3].startsWith('NASA');
            if (remote && !hits.includes(path.parse(name).name) && brief.referenceId !== known[0]) continue;
            const loaded = load(path.join(root, name), synthetic);
            if (!loaded) continue;
            const { item, tags } = loaded;
            if (excludeIds.includes(item.id) || !matches(item,tags) || (brief.name && brief.name!==item.label)) continue;
            if (item.label==='荧光实验室' && query.match(robotics)) item.matchNote=nearbyNote;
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
    const start=Number.isInteger(offset) && offset>0 ? offset : 0;
    const size=Number.isInteger(limit) ? Math.min(12,Math.max(0,limit)) : 12;
    return [...found.values()].sort((a,b) => b.score - a.score).slice(start,start+size).map(v => v.item);
}

function referencePreview(item, {synthetic=false}={}) {
    try {
        const loaded = load(item.path,synthetic);
        if (!loaded || loaded.item.id !== item.id) return null;
        const { pixels, w, h, item: {label, source} } = loaded;
        const jpg = jpeg.encode({ width: w, height: h, data: pixels }, 85);
        return { dataUrl: 'data:image/jpeg;base64,' + jpg.data.toString('base64'), label, source, palette: colors(pixels), analysis:analyzeComposition(loaded) };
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

function renderReferences(items, selectedId, options) {
    const cards = items.map((item, i) => {
        const preview = referencePreview(item,options);
        if (!preview) return `<article>${i+1} · 图片已不可用，请重新检索</article>`;
        const { label, source, palette, dataUrl } = preview;
        return `<article><h2>${i+1} · ${label}${selectedId === item.id ? '　✓ 已选' : ''}</h2>
            <img src="${dataUrl}" alt="${label}"><p>${source}${item.matchNote===nearbyNote ? ' · '+nearbyNote : ''}</p><div>${palette.map((c,k) => `<span><b style="background:${c}"></b>${['主色','正文','底色','强调'][k]}<br>${c}</span>`).join('')}</div>
            <p>${preview.analysis.summary}</p><strong>${preview.analysis.advice}</strong><p><small>${preview.analysis.limitation}</small></p></article>`;
    }).join('');
    return `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>海报参考图库</title><style>
body{margin:5%;background:#f4f5ef;color:#193832;font:16px/1.55 system-ui}main{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,340px),1fr));gap:22px;max-width:1180px}article{background:white;border-radius:18px;padding:5%}h2{font-size:20px;margin:0 0 12px}img{width:100%;aspect-ratio:16/10;object-fit:contain;background:#f4f5ef}div{display:flex;gap:2%}span{flex:1;font-size:clamp(11px,3vw,14px)}b{display:block;height:28px;border-radius:5px;margin-bottom:6px}p{color:#506660}</style>
<body><h1>海报参考图库</h1><p>在聊天中回复「第 1 张参考图」选择风格和配色。原图仅作参考。</p><main>${cards || '暂无可用图片'}</main>
<footer><h2 style="margin-top:2em">手动搜索更多设计</h2><p>点击才会打开外部网站。站酷、花瓣按风格和主题搜索，千图、包图按主题搜索。</p>${searchLinks()}</footer></body></html>`;
}
module.exports = { findReferences, renderReferences, referencePreview };
