'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { createMaterialLibrary } = require('../server/module-a/material-library');
const { lookupMaterial, cropPlan } = require('../server/module-s/s7-material');
const materialLibrary = createMaterialLibrary({ libraryDir: fs.existsSync(path.join(__dirname, '../data/material-library')) ? path.join(__dirname, '../data/material-library') : path.join(__dirname, '../examples') });
const help = '发「帮我做一张招生直播海报」开始，也可以查「南门指示牌」或「历史项目」。发「结束试用」退出。';
const fields = {
    学校: ['school', 22], 标题: ['title', 20], 副标题: ['subtitle', 30],
    时间: ['time', 24], 平台: ['platform', 22], 行动: ['action', 14],
};
const styles = { A: '蓝白现代简约', B: '暖橘插画', C: '深紫科技' };
const size = '建议手机竖版 1080×1920，物料库暂无直播海报标准。';
const stop = '已停在正式生图授权前。本试用只做本地排版，不调用付费服务，也不发布。';
const relative = /(?:[今明后]天|[今明后]晚|[上下本这]?(?:周|星期|礼拜)[一二三四五六日天])/;
function hourNumber(value) {
    if (/^\d{1,2}$/.test(value)) return Number(value);
    if (!/^(?:[零一二两三四五六七八九]|[一二]?十[一二三四五六七八九]?)$/.test(value)) return NaN;
    const digit = s => '零一二三四五六七八九'.indexOf(s.replace('两', '二'));
    if (!value.includes('十')) return digit(value);
    const [tens, units] = value.split('十');
    return 10 * digit(tens || '一') + digit(units || '零');
}

function timeIssue(value) {
    const parts = /^(?:(\d{4})年)?(\d{1,2})月(\d{1,2})[日号]\s*(.*)$/.exec(value) ||
        /^(?:(\d{4})[-/.])?(\d{1,2})[-/.](\d{1,2})\s+(.+)$/.exec(value);
    if (!parts) return relative.test(value) ? '具体日期（请把相对日期换成月日，重发完整时间）' : '有效日期与开播时刻';
    const [, year, month, day, clock] = parts;
    const y = Number(year || 2000), m = Number(month), d = Number(day);
    if (!year && m === 2 && d === 29) return '2月29日需带年份，请重发完整时间';
    const leap = y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0);
    if (!y || m < 1 || m > 12 || d < 1 || d > [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1]) return '有效日期（请核对年月日）';
    const match = /^(早上|上午|中午|下午|晚上|晚间|晚)?\s*(?:(\d{1,2})[:：](\d{2})|([零一二两三四五六七八九十\d]{1,3})[点时](?:半|(\d{1,2})分?)?)$/.exec(clock);
    if (match) {
        const hour = hourNumber(match[2] || match[4]);
        const minutes = Number(match[3] || match[5] || 0);
        if (hour >= (match[1] ? 1 : 0) && hour <= (match[1] ? 12 : 23) && minutes <= 59) return null;
    }
    return '有效开播时刻（请用 00:00 至 23:59，重发完整时间）';
}

function newBrief(text) {
    const brief = { title: '招生直播面对面', subtitle: '从课程到报名，家长关心的问题一起聊' };
    const school = text.match(/(?:^|[，,。；;\s])([\p{Script=Han}A-Za-z0-9]{2,18}(?:中学|学校|学院|大学|小学|高中))(?=有|将|举办|举行|[，,。；;\s]|$)/u)?.[1];
    const time = text.match(/(?<![\d年])(?:[今明后]天|[今明后]晚|[上下本这]?(?:周|星期|礼拜)[一二三四五六日天]|(?:\d{4}年)?\d{1,2}月\d{1,2}[日号])\s*(?:早上|上午|中午|下午|晚上|晚间|晚)?\s*(?:\d{1,2}[:：]\d{2}|[零一二两三四五六七八九十\d]{1,3}[点时](?:半|\d{1,2}分?)?)(?![\d零一二两三四五六七八九十])/)?.[0];
    const audience = text.match(/(?:主要)?面向([^，,。；;\s]{1,14})(?=[，,。；;\s]|$)/)?.[1];
    if (school && !/^(?:帮我|我们|请|给|为|在)/.test(school)) brief.school = school;
    if (time && time.length <= 24) brief.time = time;
    if (audience && !/[<>]/.test(audience)) brief.subtitle = `给${audience}的课程与报名指南`;
    return brief;
}

async function material(text) {
    const keyword = text.replace(/^(?:请问|请|麻烦)?(?:查物料|查规范|帮我查一下|帮我查|查一下|查)?[\s，,:：]*/, '')
        .replace(/(?:的)?(?:规范|尺寸|要求|参数|规格|情况|怎么样|怎么设计|如何设计|是什么)?[?？!！。.]*$/, '').trim();
    const noun = keyword.match(/指示牌|背景板|工作证|羽毛旗|条幅|横幅|展架|展板|地贴|海报|物料/g)?.at(-1);
    const terms = [keyword];
    if (noun && keyword.endsWith(noun)) terms.push(keyword.slice(0, -noun.length), noun);
    for (const term of new Set(terms)) {
        if (term.length < 2) continue;
        const result = await lookupMaterial(term, { materialLibrary });
        if (!result.ok) return '本机物料库暂不可用。';
        if (result.card) {
            let note = '';
            try { note = '\n首条裁切建议：' + cropPlan(result.hits[0].sizeText).note; } catch { /* no usable dimensions */ }
            return (result.card + note).slice(0, 3500);
        }
    }
    return null;
}

function save(data, root = __dirname) {
    const art = require('./art');
    const files = data.style ? { '海报.svg': art.renderDraft(data), '编辑.html': art.renderEditor(data) }
        : { '风格.svg': art.renderStyles(data) };
    const folder = fs.mkdtempSync(path.join(root, data.style ? '草稿-' : '参考-'));
    for (const [name, body] of Object.entries(files)) {
        fs.writeFileSync(path.join(folder, name), body, { flag: 'wx', mode: 0o600 });
    }
    return 'trial/' + path.basename(folder);
}

function createWorkspace(root, services = {}) {
    fs.mkdirSync(root, { recursive: true, mode: 0o700 });
    if (fs.lstatSync(root).isSymbolicLink() || fs.lstatSync(path.dirname(root)).isSymbolicLink()) throw Error('无效目录');
    const projects = require('./projects').createProjects(root);
    const refs = services.refs || require('./references');
    const startSync = services.startSync || require('./sync').startSync;
    let server, closed = false, queue = Promise.resolve();
    function serialize(fn) {
        const pending = queue.then(() => {
            if (closed) throw Error('已结束');
            return fn();
        });
        queue = pending.catch(() => {});
        return pending;
    }
    const dialog = createDialog(data => path.join(root, path.basename(save(data, root))), {
        projects, refs, showFile: services.showFile,
        invalidate: () => server?.invalidate(),
        async publish(dir, data) {
            if (!server) server = await startSync({ root, onSave: update => serialize(() => dialog.sync(update)) });
            await server.publish({ dir, data });
        },
    });
    return {
        talk: text => serialize(() => dialog(text)).catch(() => '本机处理失败，请发「进度」核对当前状态。'),
        async close() {
            closed = true;
            await queue;
            await server?.close();
        },
    };
}

function validateFields(data) {
    for (const [label, [key, max]] of Object.entries(fields)) {
        if (!(key in data)) continue;
        const value = data[key];
        if (typeof value !== 'string' || !value.trim() || Array.from(value).length > max || /[\p{Cc}<>]|^(待补充|待定|未知)$|试用#|[a-f0-9]{64}/iu.test(value)) return `未修改。${label}请填 1 至 ${max} 个有效文字，不含尖括号。`;
    }
    return null;
}

function createDialog(write = save, options = {}) {
    const { projects, refs } = options;
    let data, step, location, dir, projectId, synced, syncing, preferred;
    let items = [], forgetting = false;
    function detach() {
        options.invalidate?.();
        dir = projectId = syncing = synced = undefined;
    }
    function edit(changes) {
        const problem = validateFields(changes);
        if (problem) return problem;
        detach();
        preferred = data.style || preferred;
        data = { ...data, ...changes };
        delete data.style;
        step = 'review';
        return review();
    }
    function extract(parsed) {
        const updates = {};
        for (const [key] of Object.values(fields)) {
            if (parsed.fields?.[key]) updates[key] = parsed.fields[key];
        }
        if (parsed.fields?.audience && !updates.subtitle) updates.subtitle = `给${parsed.fields.audience}的课程与报名指南`;
        return updates;
    }
    function missingFields() {
        const missing = Object.keys(fields).filter(key => !data[fields[key][0]]);
        const issue = data.time && timeIssue(data.time);
        if (issue) missing.push(issue);
        return missing;
    }
    function review() {
        const missing = missingFields();
        const copy = Object.entries(fields).map(([label, [key]]) => label + '：' + (data[key] || '待补充')).join('\n');
        const next = missing.length ? `还差${missing.join('、')}。按字段发给我，可分次补。\n例如「学校：示例学校；时间：5月8日 19:00；平台：视频号；行动：搜索学校视频号」`
            : '核对以上内容，回复「确认」查看风格。';
        return `招生直播海报 · 文案建议\n${copy}\n${size}\n${next}\n想改文案可发「修改标题：招生面对面」。`;
    }
    function choices() {
        const photos = items.length ? `本机参考图见 ${location}/参考图.html。回复「选第2张参考图」等编号，海报只取配色。\n` : '';
        const preference = projects?.preferences();
        const suggestion = preferred ? `上次为 ${preferred}，回复「沿用原风格」可保留原配色。\n` : preference?.summary ? `${preference.summary}\n` : '';
        return `${photos}${suggestion}三款本机参考见 ${location}/风格.svg\nA 蓝白现代简约，突出时间和信息\nB 暖橘插画，适合亲子家庭\nC 深紫科技，适合科技主题\n回复 A、B 或 C 做可编辑草稿。`;
    }
    async function offer(online = false) {
        items = refs ? await refs.findReferences(online ? {} : { ...data }, { online }) : [];
        const folder = write({ ...data });
        if (items.length) fs.writeFileSync(path.join(folder, '参考图.html'), refs.renderReferences(items, data.referenceId), { flag: 'wx', mode: 0o600 });
        options.showFile?.(path.join(folder, items.length ? '参考图.html' : '风格.svg'));
        location = projects ? '个人项目内搜索 ' + path.basename(folder) : folder;
        step = 'choose';
        const source = online ? (items.some(item => item.source?.startsWith('NASA')) ? '已加入公开参考。' : '未取得公开参考，仅显示本机内容。') : '';
        return source + choices();
    }
    async function draft(style, reference, retain = false) {
        const selected = { ...data, style };
        if (!retain) {
            delete selected.referenceId;
            delete selected.palette;
        }
        if (reference) {
            const preview = refs.referencePreview(reference);
            if (!preview?.palette) return '参考图已不可用，请换一张或直接选 A/B/C。';
            selected.referenceId = reference.id;
            selected.palette = preview.palette;
        }
        const folder = write(selected);
        const record = projects?.save({ dir: folder, data: selected, status: 'draft' });
        detach();
        dir = folder;
        projectId = record?.id;
        location = projects ? '个人项目内搜索 ' + path.basename(folder) : folder;
        data = selected;
        step = 'draft';
        if (options.publish) {
            try { await options.publish(dir, data); syncing = true; }
            catch { syncing = false; }
            options.showFile?.(path.join(dir, syncing ? '同步画布.html' : '编辑.html'));
        }
        return progress();
    }
    function progress() {
        if (step === 'choose') return choices();
        if (step === 'delivered' || step === 'rated') return `本机已交付 ${projectId}，${location}/海报.svg。\n` + (step === 'rated' ? '已记录评价，可查「历史项目」。' : '请按 1 至 5 分评价，例如「打4分，喜欢蓝色」。');
        if (step === 'draft') {
            const canvas = (syncing ? '打开「同步画布.html」修改并保存，再回「同步」核对。' : '「编辑.html」仅离线修改，不回写聊天。') + '自行加入的图片请直接下载留存，不随项目同步。';
            return `本机草稿 ${location}（${styles[data.style]}${data.referenceId ? '，已应用参考配色' : ''}）\n${canvas}「海报.svg」可预览。\n发「修改标题：走进校园」重新确认，或直接回 A/B/C 换风格。\n${projects ? '核对后发「确认交付」，仅在本机归档。\n' : ''}${stop}`;
        }
        return data ? review() : help;
    }
    async function talk(text) {
        const confirmed = forgetting && text === '确认忘记评分';
        forgetting = false;
        if (projects && confirmed) {
            const count = projects.forgetRatings();
            if (step === 'rated') step = 'delivered';
            return `已清除 ${count} 项评分和评语，项目文件保留。`;
        }
        if (projects && text === '忘记评分') {
            forgetting = true;
            return '会永久清除本人全部评分和评语，保留作品。下一条回复「确认忘记评分」执行，其他消息取消。';
        }
        if (/^(帮助|菜单|进度|help)$/i.test(text)) return progress();
        if (text === '取消设计') { detach(); data = step = location = preferred = undefined; return '已退出设计，已有本机文件保留。\n' + help; }
        if (/^(?:授权|确认生图|生成正式|付费|发布|开始生图|生图|同意生图|出图)/.test(text)) return stop;
        const parsed = require('./language').parse(text, data || null);
        const { intent } = parsed;
        if (projects && intent === 'history') {
            const rows = projects.list().slice(0, 20);
            const states = { draft: '草稿', delivered: '已交付', rated: '已评价' };
            return rows.length ? rows.map(row => `${row.id} ${row.school} · ${row.title} ${states[row.status]}${row.rating ? ` ${row.rating}分` : ''}`).join('\n') + `\n发「复用项目 ${rows[0].id}」另开副本。` : '本次绑定人暂无本机项目。';
        }
        if (projects && intent === 'reuse') {
            const previous = projects.get(parsed.id);
            if (!previous) return '未找到这个项目，请查「历史项目」。';
            detach();
            data = { ...previous.data };
            preferred = data.style;
            delete data.style;
            step = 'review';
            return '已复制历史方案，原件保留。请重新核对日期和平台。\n' + review();
        }
        if (projects && intent === 'deliver') {
            if (step !== 'draft') return '请先确认文案并选定一张草稿。\n' + progress();
            const issues = [...missingFields(), ...projects.check(data).issues];
            if (issues.length) return '交付前请处理：' + issues.join('、');
            projects.save({ dir, data, status: 'delivered' });
            options.invalidate();
            options.showFile?.(path.join(dir, '海报.svg'));
            step = 'delivered';
            return '文案、时间和版式字段自检通过，未外发。\n' + progress();
        }
        if (projects && intent === 'rate') {
            if (step !== 'delivered') return '只能评价刚交付的项目。\n' + progress();
            projects.save({ dir, data, status: 'rated', rating: parsed.rating, comment: parsed.comment || '' });
            step = 'rated';
            return `${parsed.rating} 分。${progress()}\n${projects.preferences().summary || ''}`;
        }
        if (intent === 'sync' && step === 'draft') {
            if (!syncing) return '本机同步不可用。请选择风格另出一稿重试。';
            const summary = Object.entries(fields).map(([label, [key]]) => `${label}：${data[key]}`).join('\n');
            return (synced ? '已同步画布，已更新本机海报和项目。' : '尚未收到修改，请在同步画布保存。') + '\n' + summary + '\n核对后发「确认交付」。';
        }
        if (text === '联网找参考') return step === 'choose' && refs ? offer(true) : '请先确认文案，再发「联网找参考」。';
        if (step === 'choose' && preferred && text === '沿用原风格') return draft(preferred, null, true);
        if (intent === 'reference') {
            if (step !== 'choose' && step !== 'draft') return progress();
            const item = items[parsed.index - 1];
            if (!item) return '没有该编号，请按参考页编号选择或回复 A/B/C。';
            return draft(item.style, item);
        }
        if (data && intent === 'edit' && Object.keys(extract(parsed)).length > 1 && /(?:改成|改为|换成|换为|改到|修改为)/.test(text)) return edit(extract(parsed));
        if (data) text = text.replace(/^(?:请|帮我)?把(副?标题|时间|平台|学校|行动)\s*(?:修改|改|换)(?:成|为)\s*[:：]?\s*/, '$1：');
        const poster = /直播.*(?:海报|宣传图)/s.test(text);
        if (poster && /(?:尺寸|规格|规范|比例|多大)(?:是?多少|是什么|要求|建议|呢)?[吗？?。！!]*$/.test(text)) return size;
        if (/^(?:请问|请|麻烦)?(?:查|帮我查)/.test(text)) return poster ? size : await material(text) || '未找到该物料。';
        if ((poster && /招生/.test(text) || intent === 'start' && /海报|宣传图/.test(text)) && !/^(?:修改)?(?:副?标题|学校|平台|时间|行动)[:：]/.test(text)) {
            if (/^(?:不要|不想|别|取消|不用|先不|暂不)/.test(text)) return progress();
            if (data && !/^(重新|新建|再做)/.test(text)) return '当前方案已保留。要另开一张，请在完整需求前加「重新，」。\n' + progress();
            detach();
            preferred = undefined;
            const extra = extract(parsed);
            data = { ...newBrief(text), ...extra };
            const problem = validateFields(data);
            if (problem) data = newBrief(text);
            step = 'review';
            text = text.replace(/^.*?(?:海报|宣传图)[\s，,；;。]*/s, '');
            if (!/^(?:学校|副?标题|时间|平台|行动|校名|直播时间|直播平台|行动引导|报名方式)\s*[:：]/.test(text)) return review();
        }
        if (data && /^(?:修改|改)?(?:学校|副?标题|时间|平台|行动|校名|直播时间|直播平台|行动引导|报名方式)\s*[:：]/.test(text)) {
            const updates = {};
            for (const line of text.split(/[；;\n]+|[，,\s]+(?=(?:学校|副?标题|时间|平台|行动|校名|直播时间|直播平台|行动引导|报名方式)[:：])/).filter(x => x.trim())) {
                const match = /^(?:修改|改)?([^:：]+)[:：]\s*(.+)$/.exec(line.trim());
                if (!match) return '未修改。请用「字段：内容」，多项用分号隔开。';
                const label = match[1].trim().replace(/^校名$/, '学校').replace(/^直播(时间|平台)$/, '$1').replace(/^(行动引导|报名方式)$/, '行动');
                if (!Object.hasOwn(fields, label)) return '未修改。支持学校、标题、副标题、时间、平台、行动。';
                updates[fields[label][0]] = match[2].trim();
            }
            return edit(updates);
        }
        if (data && (intent === 'confirm' || /^(确认|确认文案|文案确认)[。！!]?$/.test(text))) {
            if (step !== 'review' || missingFields().length) return progress();
            return offer();
        }
        if (intent === 'style' && data) {
            if (!['choose','draft'].includes(step)) return progress();
            return draft(parsed.style);
        }
        if (intent === 'edit' && data && Object.keys(extract(parsed)).length) return edit(extract(parsed));
        return await material(text) || (data ? progress() : '未找到该物料。\n' + help);
    }
    talk.sync = update => {
        if (!projects || !syncing || step !== 'draft' || update.dir !== dir || !update.data || fs.lstatSync(dir).isSymbolicLink()) throw Error('画布已失效');
        const next = { ...data, layout: update.data.layout };
        for (const [key] of Object.values(fields)) next[key] = update.data[key];
        if (validateFields(next) || timeIssue(next.time) || !projects.check(next).ok) {
            throw Object.assign(Error('请核对画布文字、时间和版式'), { code: 'INVALID_DRAFT' });
        }
        const art = require('./art');
        const atomic = require('write-file-atomic').sync;
        const svg = art.renderDraft(next), editor = art.renderEditor(next);
        for (const name of ['海报.svg', '编辑.html']) {
            if (!fs.lstatSync(path.join(dir, name)).isFile()) throw Error('无效文件');
        }
        atomic(path.join(dir, '海报.svg'), svg, {mode: 0o600});
        atomic(path.join(dir, '编辑.html'), editor, {mode: 0o600});
        projects.save({ dir, data: next, status: 'draft' });
        data = next;
        synced = true;
    };
    return talk;
}
module.exports = { createDialog, createWorkspace, save };
