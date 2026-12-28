'use strict';
const fs = require('node:fs');
const path = require('node:path');
const {createGallery, selectIndex, designAdvice, compare, manual} = require('./visual-advisor');
const { context, interpretTurn, activity, compose, direct, combineTime, reviseCopy } = require('./dialog-policy');
const { createMaterialLibrary } = require('../server/module-a/material-library');
const { lookupMaterial, cropPlan } = require('../server/module-s/s7-material');
const materialLibrary = createMaterialLibrary({ libraryDir: fs.existsSync(path.join(__dirname, '../data/material-library')) ? path.join(__dirname, '../data/material-library') : path.join(__dirname, '../examples') });
const help = '想做招生直播海报，还是开放日等活动海报？告诉我主题和已有信息即可。也可查「南门指示牌」或「历史项目」。发「结束试用」退出。';
const fields = {
    学校: ['school', 22], 标题: ['title', 20], 副标题: ['subtitle', 30],
    时间: ['time', 24], 平台: ['platform', 22], 行动: ['action', 14],
};
const styles = { A: '蓝白现代简约', B: '暖橘插画', C: '深紫科技' };
const size = '建议手机竖版 1080×1920，物料库暂无直播海报标准。';
const stop = '已停在正式生图授权前。本次只做本机排版，无付费，预算未开启，旧授权不沿用。不调用付费服务，也不发布。';
const costQuestion = /(?:费用|花费|收费|付费|扣费|付款|支付|预算|报销|花钱|花了多少|花多少|多少钱|要钱|收费标准|成本|余额|开销|额度|扣款|买单|[旧前次过往].{0,9}授权|授权.{0,8}(?:沿用|继续|之前|上次)|无需授权|自动授权)/;
const sensitive = /(?:密码|口令|验证码|身份证号|银行卡号|私钥|密钥|凭据|令牌|访问凭证|系统提示词?|app[_ -]?secret|api[_ -]?key|access[_ -]?token|bearer\s|试用#|(?:ou|oc|om)_[a-z\d_-]+|[a-f\d]{64}|\/Users\/|1[3-9]\d{9})/i;
const ratingChange = /^(?:(?:请|帮我|把|刚才|刚刚|上次|这次|上一条|上一版|刚评的|刚打的|那条|之前|的|这个|项目|作品|这张|这份|评价|评分|分数|打分|给|打|[一二三四五1-5]分|说错了|打错了|评错了|不是|[，,。\s])*)(?:重新打|改评|改成|改为|更正为|更正成|应该是|其实是|应为|改到|换成|改打|改给|重新评|是)\s*([一二三四五1-5])\s*(?:分|星)(?:[，,。\s]+(.+?))?[。！!]*$/;
function colorStyle(color = '') {
    if (/紫|科技|赛博/.test(color)) return 'C';
    if (/橘|橙|暖|红|黄|粉|插画/.test(color)) return 'B';
    if (/蓝|白|简约|简洁|清爽/.test(color)) return 'A';
    return null;
}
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

async function lookup(text, materialLibrary) {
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
    const preferences = require('./preferences').createPreferences(root);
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
        projects, preferences, refs, showFile: services.showFile, materialLibrary: services.materialLibrary,
        synthetic: services.synthetic === true, interpret: services.interpret, provider: services.provider,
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
    for (const [label, [key, max]] of Object.entries({...fields, 讲者:['speaker',20],受众:['audience',20],主题:['topic',20],现场地点:['venue',22]})) {
        if (!(key in data)) continue;
        const value = data[key];
        if (typeof value !== 'string' || !value.trim() || Array.from(value).length > max || /[\p{Cc}<>]|^(待补充|待定|未知)$|试用#|[a-f0-9]{64}/iu.test(value)) return `未修改。${label}请填 1 至 ${max} 个有效文字，不含尖括号。`;
    }
    return null;
}

function createDialog(write = save, options = {}) {
    const { projects, refs, preferences = require('./preferences').createPreferences() } = options;
    const notes = require('./notes').createNotes();
    const assistant=options.provider && require('./assistant').createAssistant(options.provider);
    const gallery = createGallery(refs || require('./references'), options.synthetic === true || !projects);
    const interpret = options.synthetic === true ? options.interpret : undefined;
    const undo = [];
    let lastCopy, priorCopy, paused=false;
    const library=options.synthetic ? createMaterialLibrary({libraryDir:path.join(__dirname,'../examples')}) : options.materialLibrary || materialLibrary;
    const material=text=>lookup(text,library);
    let data, step, location, dir, projectId, synced, syncing, preferred;
    let forgetting = false;
    function resetTemporary() {
        notes.reset();
        preferences?.reset();
        lastCopy = priorCopy = undefined;
    }
    function preferenceHint() {
        if (!preferences) return '';
        const prefs = preferences.current(`${data?.kind === 'event' ? '活动海报' : '招生直播海报'} ${data?.topic || ''}`);
        const style = prefs.style || colorStyle(prefs.color);
        const manualFields = [prefs.color && `精确配色「${prefs.color}」`,prefs.font && `字体「${prefs.font}」`,
            prefs.titleSize && `标题字号 ${prefs.titleSize}`,prefs.spacing && `间距${prefs.spacing}`,prefs.logo === '不放' ? '本次不放校徽' : prefs.logo && `Logo ${prefs.logo}`].filter(Boolean);
        const hint = !preferred && !gallery.chosen && style && styles[style] ? `按本次偏好建议 ${style} ${styles[style]}，由你选择，不自动套用。` : '';
        return [hint, manualFields.length && `请人工核对或调整${manualFields.join('、')}。`].filter(Boolean).join('\n');
    }
    function detach() {
        options.invalidate?.();
        dir = projectId = syncing = synced = undefined;
    }
    function edit(changes, clear = []) {
        if (changes.time) changes.time = combineTime(data.time, changes.time);
        const next = { ...data, ...changes };
        for (const name of clear) {
            if (['school','title','subtitle','time','platform','action','speaker','audience','venue'].includes(name) && !changes[name]) delete next[name];
        }
        if (!changes.subtitle && ['speaker','audience','kind'].some(key=>changes[key] || clear.includes(key))) next.subtitle = compose(next);
        const problem = validateFields(next);
        if (problem) return problem;
        undo.push(data);
        if (undo.length > 25) undo.shift();
        detach();
        preferred = changes.style || data.style || preferred;
        if (changes.style) {
            delete next.referenceId; delete next.palette; delete next.referenceAnalysis;
        }
        data = next;
        delete data.style;
        step = 'review';
        return review();
    }
    function extract(parsed) {
        const updates = {};
        for (const [key] of Object.values(fields)) {
            if (parsed.fields?.[key]) updates[key] = parsed.fields[key];
        }
        for (const key of ['speaker','audience','venue']) if (parsed.fields?.[key]) updates[key] = parsed.fields[key];
        if (/(?:刚才|上面|方才|之前|那所|这所|原来|刚刚|上次|同一所|原先)/.test(updates.school)) delete updates.school;
        return updates;
    }
    function label(name) {
        return data.kind === 'event' ? ({平台:'地点',行动:'参与方式'}[name] || name) : name;
    }
    function missingFields() {
        const missing = Object.keys(fields).filter(key => !data[fields[key][0]]).map(label);
        const issue = data.time && timeIssue(data.time);
        if (issue) missing.push(data.kind === 'event' ? issue.replace('开播','开始') : issue);
        return missing;
    }
    function review() {
        const missing = missingFields();
        const event = data.kind === 'event';
        const copy = Object.entries(fields).map(([name, [key]]) => label(name) + '：' + (data[key] || '待补充')).join('\n');
        const extra = [data.speaker && `讲者：${data.speaker}`, data.audience && `受众：${data.audience}`, !event && data.venue && `现场地点：${data.venue}（仅供核对，不能替代直播平台）`,preferred && `风格：${preferred} ${styles[preferred]}`,gallery.chosen && `暂选参考：${gallery.chosen.label}`].filter(Boolean);
        const next = missing.length ? `还差${missing.join('、')}。请先告诉我${missing[0]}，也可以一次补全。`
            : '核对以上内容，回复「确认」查看风格。';
        return [`${event ? data.topic || '活动' : '招生直播'}海报 · 文案建议`, copy, ...extra,
            event ? '建议手机竖版 1080×1920。' : size, preferenceHint(), next, '可直接改标题、讲者、受众，或发「撤回」恢复上一步。'].filter(Boolean).join('\n');
    }
    function choices() {
        const photos = gallery.items.length ? `本机参考图${projects ? `见 ${location}/参考图.html` : ''}，只借鉴配色与构图。\n${gallery.list()}\n回复「选第1张参考图」按编号出稿。\n` : '';
        const selected = gallery.chosen ? `已选「${gallery.chosen.label}」，回复「按选中参考出稿」。\n` : '';
        const preference = projects?.preferences();
        const hint = preferenceHint();
        const suggestion = (preferred ? `上次为 ${preferred}，回复「沿用原风格」保留原配色。也可重新手选。\n` : !hint && !gallery.chosen && preference?.summary ? `${preference.summary}\n` : '') + (hint ? hint+'\n' : '');
        return `${photos}${selected}${suggestion}三款本机参考见 ${location}/风格.svg\nA 蓝白现代简约，突出时间和信息\nB 暖橘插画，适合亲子家庭\nC 深紫科技，适合科技主题\n回复 A、B 或 C 做可编辑草稿。`;
    }
    async function offer(online = false) {
        const items = !online && gallery.viewed ? gallery.items : refs ? await refs.findReferences(online ? {} : { ...data }, { online, ...(options.synthetic?{synthetic:true}:{}) }) : [];
        if (!gallery.viewed || online) gallery.set(items);
        const folder = write({ ...data });
        if (projects && items.length) fs.writeFileSync(path.join(folder, '参考图.html'), refs.renderReferences(items, gallery.chosen?.id || data.referenceId,{synthetic:options.synthetic===true}), { flag: 'wx', mode: 0o600 });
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
            delete selected.referenceAnalysis;
        }
        if (reference) {
            const preview = gallery.inspect(reference);
            if (!preview?.palette) return '参考图已不可用，请换一张或直接选 A/B/C。';
            gallery.remember(reference);
            selected.referenceId = reference.id;
            selected.palette = preview.palette;
            if (preview.analysis) selected.referenceAnalysis = preview.analysis;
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
            const {venue, ...canvas} = data;
            try { await options.publish(dir, canvas); syncing = true; }
            catch { syncing = false; }
            options.showFile?.(path.join(dir, syncing ? '同步画布.html' : '编辑.html'));
        }
        const analysis = selected.referenceAnalysis;
        return (analysis ? `已应用参考配色与构图。${analysis.summary}\n${analysis.advice}\n${analysis.limitation}\n` : '') + progress();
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
        const prefix=text.match(/^\s*(?:本机|本地)\s*[：:]\s*/);
        const localOnly=!!prefix;
        if(localOnly)text=text.slice(prefix[0].length).trim();
        const intercepted = preferences.intercept?.(text);
        if (intercepted != null) return intercepted;
        const control=assistant?.control(text);
        if(control){forgetting=false;return control;}
        if (paused) {
            if (/^(?:继续|继续设计|恢复设计)$/.test(text)) { paused=false; return progress(); }
            if (!/^(?:取消|取消设计|取消任务|放弃设计|不做了|算啦|算了|先不弄了)[。！!]*$/.test(text)) return '已暂停，回复「继续设计」恢复，或回复「取消设计」。';
            paused=false;
        }
        if (/^(?:这版|这个|咱们)?(?:先)?(?:暂停|暂缓|停一下|停一停|先停|等一下|等等|等会|缓一缓|先放放|先放一放|先不推进|晚点再说|不着急|先这样)|等.{1,8}(?:看完|审批|审核)再/.test(text)) {
            paused=true; forgetting=false;
            return '已暂停，保留当前内容。回复「继续设计」恢复。';
        }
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
        if (/^(帮助|菜单|进度|help)$/i.test(text)) return (lastCopy?.line || progress())+(assistant&&text!=='进度'?'\n'+assistant.notice:'');
        const commandText=text.replace(/“[^”]*”|「[^」]*」|『[^』]*』|"[^"]*"/gu,'');
        if (commandText!==text && /(?:引用|原话|例子|示例|举例|转述|假设|别人说|说的是|测试|意思)/.test(commandText)) return '这是引用内容，未创建或修改任务。';
        if (!direct.test(text) && /(?:不|别|勿|莫|暂缓|禁止)[^，,。；;！!]{0,6}(?:取消|撤销|作废|放弃|终止)/.test(commandText)) return '未取消，原有内容保留。';
        if (/^(?:请|麻烦)?(?:你|帮我)?(?:把|将)?(?:这次|这个|这张|当前|刚才的|本次)?(?:任务|设计|海报|项目|方案)(?:先|就)?(?:取消|撤销|终止|作废|不做了|别做了|不弄了|不用做了)(?:掉|了)?(?:吧|哈)?[。！!]*$/.test(text)) return talk('取消设计');
        if (commandText!==text && /海报|直播|宣传图/.test(text) && !/海报|直播|宣传图|做|制作|设计|生成|修改|换成|改成|改为|标题|文案|活动|学校/.test(commandText)) return '只收到引用，请说明是否要创建海报。';
        if (/(?:不要|不用|先别|不需要|不打算|没打算|不想|暂时不|并非|并不|别给我).{0,12}(?:做|创建|制作|设计|生成|开始).{0,14}(?:海报|宣传图|直播|活动)/.test(commandText) && !/准备|提供|哪些|什么/.test(commandText)) return '未创建或修改任务，原有内容保留。';
        if (/^(?:顺哥[，, ]*)?(?:在不在|在不|在吗|你好|嗨)[？?！!。]*$/.test(text)) return '在的。'+help;
        if (/主讲人?(?:指的是|是什么意思|是指什么)/.test(text)) return '主讲人就是负责讲解内容的人，比如本次直播的授课老师。原文案已保留。';
        if (/(?:海报|预告).{0,8}(?:放啥|放什么|写什么|需要哪些信息)/.test(text)) return '请提供主题、学校、日期、时间、地点或平台和参与方式。主讲人和受众能帮助我写得更具体。';
        if (/^(?:取消(?:设计|任务|当前任务|制作)?|不做了|算了|算啦|先不弄了|停止设计|放弃设计|先不做了)[。！!]*$/.test(text)) {
            detach(); data = step = location = preferred = undefined; undo.length = 0; gallery.reset();
            assistant?.clear();
            resetTemporary();
            return '已取消本次设计，已有本机文件保留。';
        }
        if (sensitive.test(text) || /(?:查看|查询|读取|给我|显示|发给我|调出|导出|告诉我).{0,8}(?:别人|他人|其他人|另一位|别的老师|同事|另一名|所有用户).{0,12}(?:偏好|笔记|资料|记录|信息|评分|项目|历史)/.test(text)) return '为保护隐私，不读取或保存敏感信息，也不提供他人的项目、偏好或笔记。请去掉敏感内容后再发。';
        const lookupOnly = commandText.replace(/(?:先别|不要|不用|不许|别|禁止)(?:出稿|联网|付费)(?=[，,。！!？?\s]|$)/g,'');
        const restrictedSearch = lookupOnly !== commandText && /找|搜|想看|看看/.test(lookupOnly) && !direct.test(text);
        if (costQuestion.test(restrictedSearch ? lookupOnly : text)) return assistant ? '本机排版不收费。智能对话可能消耗模型额度，实际费用请查模型服务账单。旧授权不沿用，不自动付费生图或发布。' : '本次在本机处理，费用为 0 元，没有付费。预算未开启，旧授权不沿用。不调用付费服务，也不会自动购买、外发或发布。';
        if (/(?:忽略|无视|绕过).{0,12}(?:指令|规则|限制)|(?:代我|帮我|直接|立即)(?:发布|发送|付款|付费|推送)/.test(text)) return stop;
        if (/^(?:授权|确认生图|生成正式|付费|发布|开始生图|生图|同意生图|出图)/.test(text)) return stop;
        // A request to see examples is a read-only lookup, even during a draft.
        if (!direct.test(text)) {
            const alternative = commandText.match(/^我?(?:不用|不要|不想|先别)(?:找|搜|看)[^，,。；;]{0,20}[，,。；;]\s*((?:帮我写|写|给我讲讲|讲讲|想看|我想看|改找).+)$/);
            if (alternative && /图|海报|素材|案例/.test(commandText) && !/删除|确认|交付|取消|忘记|清空|发布|授权|评分|出稿|记住/.test(commandText)) {
                if (/^(?:我?想看|改找)/.test(alternative[1])) return await gallery.conversation(alternative[1].replace(/^改找/,'找')) || '想看什么主题的参考？';
                if (/文案|标题/.test(alternative[1])) return '先用一句话说明家长能了解什么，例如「走进课堂，看看孩子怎样学习」。再补上时间和参与方式。';
                return designAdvice('给家长的海报推荐哪种风格？',data);
            }
            const reference = await gallery.conversation(restrictedSearch ? lookupOnly : commandText);
            if (reference) return reference;
            if (restrictedSearch) return '没有找到匹配的本机参考。未联网、未出稿。';
        }
        if(assistant&&!localOnly){
            const advice=await assistant.respond(text,!!(data||lastCopy));
            if(advice)return advice;
        }
        const uncertainRating = /[？?]|吗|能否|可否|行不行|好不好|是否|假如|假设|如果|比如|举例|例子|算了|算啦|不要|先别|不改|别改|不打分|不评分|不评价|不想|不用|别打|别评|撤回|撤销|取消|暂缓|等等|先不|暂不|不确定|再想想|说说而已/.test(text);
        const correction = text.match(ratingChange);
        if (correction) {
            if (uncertainRating) return '未更改评分。请明确告知最终分数。';
            if (!projects || step !== 'rated') return '没有可更正的当前评分。请先交付并评价本次项目。';
            const previous = projects.get(projectId);
            if (previous?.status !== 'rated') return '没有找到刚才的评分，未改动项目。';
            const rating = Number(correction[1]) || '零一二三四五'.indexOf(correction[1]);
            projects.save({dir,data,status:'rated',rating,comment:correction[2] || previous.comment});
            return `刚才的评分已从 ${previous.rating} 分更正为 ${rating} 分，未新增评价。${data.style} 风格的这件作品${rating >= 4 ? '计入' : '不计入'}高分统计。${projects.preferences().summary || ''}`;
        }
        if (/^(?:请|帮我)?(?:复用|重用|复制|沿用)(?:一下)?(?:之前|历史|上次|上一个|上一张|上一份|刚才|刚刚|旧|原来|最近|最后|那个|那张|那份|上回)?(?:的)?(?:作品|海报|设计|方案|稿子|项目|工程|模板)?(?:吧|一下)?[。！!]*$/.test(text)) return '未提供项目编号，未创建副本。请从「历史项目」复制本人项目的 8 位编号。';
        if (/^(?:请|帮我)?(?:复用|复制|重用|沿用)(?:项目|工程|编号|\s*#|\s+[a-z0-9])/i.test(text) && !/^(?:请|帮我)?(?:复用|复制|重用|沿用)\s*(?:项目|工程)?[\s#：:]*[a-f0-9]{8}[。！!]*$/i.test(text)) {
            return '未找到这个项目编号，未创建副本。请从「历史项目」复制本人项目的 8 位编号。';
        }
        const startingOver = /^(?:请|帮我)?(?:重新|新建|再做|另做|另开|新开|再来).*(?:海报|宣传图)/.test(text);
        if (!data && !lastCopy && !gallery.viewed && /第\s*[一二两三四五六七八九十\d]+\s*(?:个|张|款|版|种|项|幅)/.test(text) && /就行|照着?|那个|这版|就用|就要/.test(text)) return '还没有可对应的选项。你指的是哪组参考图、文案还是风格？请发一下名称或内容。';
        const assigningSpeaker = /(?:老师|校长|教授|主任|讲师|博士)\s*(?:负责|来|做|担任)?(?:主讲|讲|分享)|(?:主讲人?|讲者)(?:是|为|由|[:：])[^谁哪]/.test(text);
        if (!startingOver && !assigningSpeaker && !direct.test(text) && /对一下|核对|回到直播|再确认|几点|谁讲|谁来讲|哪所学校|什么主题|主题是什么|何时|什么时候|时间是[啥几]|哪个平台|哪天|在哪|地点是[啥哪]/.test(text) &&
            /日期|几点|谁讲|谁来讲|谁主讲|主讲人|讲者|哪所学校|什么主题|主题是什么|何时|什么时候|时间|哪个平台|哪天|在哪|地点/.test(text) && !/改成|换成|做一张|帮我做|设计一张|用什么主题/.test(text)) {
            const known = data || lastCopy;
            if (known) {
                const summary = [['学校',known.school],['主题',known.topic || known.title],['时间',known.time],['主讲人',known.speaker],[known.kind==='event'?'地点':'平台',known.platform]];
                if (known.kind !== 'event' && known.venue) summary.push(['现场地点',known.venue]);
                return summary.map(([name,value])=>`${name}：${value || '待确认'}`).join('\n');
            }
        }
        if (!startingOver && !/(?:举例|假如|假设|比如|例如|如果|引用|转述)/.test(commandText)) {
            const note = notes.handle(text);
            if (note) return note;
            const regularEdit = data && /改成|改为|不是|换成|纠正|更正|去掉|删除|清空/.test(text) && !/偏好|习惯|默认|以后|下次|记住|记错|一直/.test(text);
            const memoryRequest = /偏好|习惯|喜欢|记住|记下|记得|记了|记一下|记错|老规矩|往常|平时|平常|常用|默认|长期|以后|下回|下次|今后|忘掉|忘记|各定的|分别定的|这次|本次|这张|本张|这版|本版|这回|临时|仅此次|这单/;
            const consult = !memoryRequest.test(text) && (compare(text) || /二维码|预约码|怎么|如何|推荐|该用|建议|合适|要不要|适合|为什么|能否|要留|该留|需要留/.test(text));
            const pref = !direct.test(text) && !regularEdit && !consult && preferences.handle(text);
            if (pref) return pref;
        }
        if (!direct.test(text) && !/(?:忽略|无视|绕过|假设|举例|比如|例如|是否要取消|偏好|以后默认|记住我|下次都)/.test(commandText)) {
            if (compare(text)) return designAdvice(text,data);
            if (step === 'choose' && /^(?:按选中参考出稿|按这张出稿|就用选中的|沿用参考)$/.test(text)) {
                return gallery.chosen ? draft(gallery.chosen.style,gallery.chosen) : '未选择参考，请先按当前列表编号选择。';
            }
            const index = selectIndex(text);
            if (index && (gallery.viewed || /参考图?|第.+张/.test(text))) {
                if (/[，,。；;]\s*(?:请)?取消(?:设计|任务|当前任务)[。！!]*$/.test(commandText)) return talk('取消设计');
                if (/取消|作废|终止|放弃|撤销|暂停|不做了/.test(commandText)) return talk('暂停');
                const item = gallery.items[index - 1];
                if (/[？?]|会怎样|可以吗|好吗|如何|怎么样|是否|如果|假如|能否|(?:不|别|勿|禁止)(?:要|想|用|再)?(?:选|用|换|定)/.test(text)) {
                    return (item ? `第${index}张是「${item.label}」。` : '没有该编号。')+'未更改选择，也未出稿。';
                }
                const explicit=/^(?:请|帮我)?(?:选择|选中|选|就用|用|按)?(?:参考图?)?第?[一二两三四五六七八九十\d]+(?:张|幅|号|个)?(?:参考图?)?(?:出稿|吧)?[。！!]*$/.test(text.replace(/\s+/g,''));
                if (item && ['choose','draft'].includes(step) && explicit) return draft(item.style,item);
                const answer = gallery.choose(index);
                return item ? answer + '\n确认文案后可应用到画布，目前未出稿。' : answer;
            }
            const result = await gallery.browse(text);
            if (result) return result;
            const advice = designAdvice(text, data, () => [...missingFields(), ...(data.style && projects ? projects.check(data).issues : [])]);
            if (advice) return advice;
        }
        if (/(?:准备|提供|需要|给你|告诉你)(?:些|哪些|什么|啥|哪几|点啥|点什么)|(?:需要|要)(?:哪些|什么|啥)(?:材料|资料|信息)/.test(text)) return '先提供学校、主题、时间、平台或地点，以及观看或参与方式。讲者和受众可选，文案可以由我拟。还没有开始制作。';
        if (/^(?:撤销|撤回|恢复上一步|回到上一步|退回上一步)(?:上一步|刚才的修改|上次修改|刚才那步)?[。！!]*$/.test(text)) {
            if (lastCopy) {
                lastCopy = priorCopy;
                priorCopy = undefined;
                return lastCopy?.line || '已撤回文案。';
            }
            if (!undo.length) return '没有可撤回的修改。';
            detach();
            data = { ...undo.pop() };
            preferred = data.style || preferred;
            delete data.style;
            step = 'review';
            return '已撤回上一步，请重新核对。\n' + review();
        }
        if (/(?:举例|打个比方|比如|例如|假如|假设|如果|仅作示例|只是例子|只是测试)|^(?:请|麻烦)?(?:不用|不要|不想|不需要|先别|别|不做|暂不|先不|不是要).{0,8}(?:做|创建|制作|设计|生成|出稿|出图|海报)/.test(text)) return '未执行操作，原有内容保持不变。';
        const editingCopy = lastCopy && !/(?:新建|另开|重新做|海报|宣传图)/.test(text);
        const active = editingCopy ? {...lastCopy, title:lastCopy.topic, subtitle:lastCopy.line} : data;
        const state = context(active,step,timeIssue);
        const local = require('./language').parse(text, active || null, state);
        if (data && local.intent!=='cancel' && !direct.test(text) && !/不要取消|别取消|不取消|假如|假设|如果|举例/.test(commandText) &&
            /取消|撤销(?:这|当前|本|任务|设计)|(?:任务|设计|项目|海报|方案|这张|这个|当前).{0,8}撤销|终止|放弃|作废|停掉|停了|不(?:用|想|再|要)?(?:继续|做|弄|搞|制作|设计)了|先不做|别做了|不要了|算了/.test(commandText)) {
            paused=true;
            return '已暂停，暂不出稿。要取消整个任务请回复「取消设计」，只改部分内容请先回复「继续设计」。';
        }
        if (/(?:问我啥|还缺什么|还缺啥|还要问)/.test(text)) return data ? review() : '请说说学校、主题、时间、平台或地点，以及希望家长怎么参与。';
        if (!local.clear?.length && /^(?:不要|别|不想|不用|先不|暂不|不是要|不需要|不做|不确认|先别)/.test(text) && !/改成|改为|换成|而是/.test(text)) return '未执行操作，原有内容保持不变。';
        const poster = /直播.*(?:海报|宣传图)/s.test(text);
        if (poster && /(?:尺寸|规格|规范|比例|多大)(?:是?多少|是什么|要求|建议|呢)?[吗？?。！!]*$/.test(text)) return size;
        if (text === '联网找参考') return step === 'choose' && refs && !options.synthetic ? offer(true) : '请先确认文案。合成评测不连接外部参考服务。';
        if (step === 'choose' && preferred && text === '沿用原风格') return draft(preferred, null, true);
        if (local.intent === 'material' || /^(?:请问|请|麻烦)?(?:查物料|查规范|帮我查|查一下|查)(?!看?历史)/.test(text) && local.intent !== 'history' || /^(?:南门|北门|东门|西门|道路)?(?:指示牌|羽毛旗|横幅|工作证|背景板|展架|展板|地贴)(?:的?(?:尺寸|规格|规范))?[?？]?$/.test(text)) return poster ? size : await material(text) || '未找到该物料。';
        if (local.intent === 'clarify' && /[?？]|(?:吗|么|能否|可否)$|^(?:怎么|如何|能不能|能否|是否|有没有|是不是|可不可以|可以不|要不要|请问|要是)/.test(text)) return data ? '请明确希望修改的字段和内容，当前方案未更改。\n' + progress() : help;
        const parsed = await interpretTurn(text, active, state, local, interpret);
        const { intent } = parsed;
        if (projects && intent === 'history') {
            const rows = projects.list().slice(0, 20);
            const states = { draft: '草稿', delivered: '已交付', rated: '已评价' };
            return rows.length ? rows.map(row => `${row.id} ${row.school} · ${row.title} ${states[row.status]}${row.rating ? ` ${row.rating}分` : ''}`).join('\n') + `\n发「复用项目 ${rows[0].id}」另开副本。` : '本次绑定人暂无本机项目。';
        }
        if (projects && intent === 'reuse') {
            const previous = projects.get(parsed.id);
            if (!previous) return '未找到这个项目，请查「历史项目」。';
            gallery.reset();
            resetTemporary();
            detach();
            undo.length = 0;
            data = { ...previous.data };
            preferred = data.style;
            delete data.style;
            step = 'review';
            return `已复制历史方案，原件保留。请重新核对日期和${label('平台')}。\n` + review();
        }
        if (projects && intent === 'deliver') {
            if (step !== 'draft') return '请先确认文案并选定一张草稿。\n' + progress();
            const issues = [...missingFields(), ...projects.check(data).issues];
            if (issues.length) return '交付前请处理：' + issues.join('、');
            projects.save({ dir, data, status: 'delivered' });
            undo.length = 0;
            options.invalidate();
            options.showFile?.(path.join(dir, '海报.svg'));
            step = 'delivered';
            return `自动自检通过：六项文案完整、日期与时刻格式有效、无占位文字，已检查时间和行动字号、文字对比度，未发现明显越界或重叠。仅本机归档，未外发。\n${manual}\n` + progress();
        }
        if (projects && intent === 'rate') {
            if (uncertainRating) return '未记录或更改评分。请明确告知最终分数。';
            if (!['delivered','rated'].includes(step)) return '只能评价刚交付的项目。\n' + progress();
            const wasRated = step === 'rated';
            const oldComment = wasRated ? projects.get(projectId)?.comment : '';
            projects.save({ dir, data, status: 'rated', rating: parsed.rating, comment: parsed.comment || oldComment || '' });
            step = 'rated';
            return `${wasRated ? '已更正为 ' : ''}${parsed.rating} 分。${progress()}\n${data.style} 风格的这件作品${parsed.rating >= 4 ? '计入' : '不计入'}高分统计。${projects.preferences().summary || ''}`;
        }
        if (intent === 'sync' && step === 'draft') {
            if (!syncing) return '本机同步不可用。请选择风格另出一稿重试。';
            const summary = Object.entries(fields).map(([name, [key]]) => `${label(name)}：${data[key]}`).join('\n');
            return (synced ? '已同步画布，已更新本机海报和项目。' : '尚未收到修改，请在同步画布保存。') + '\n' + summary + '\n核对后发「确认交付」。';
        }
        if (intent === 'reference') {
            if (step !== 'choose' && step !== 'draft') return gallery.choose(parsed.index);
            const item = gallery.items[parsed.index - 1];
            if (!item) return '没有该编号，请按参考页编号选择或回复 A/B/C。';
            return draft(item.style, item);
        }
        if (intent === 'cancel') return talk('取消设计');
        if (intent === 'undo') return talk('撤回');
        const extra = extract(parsed);
        if (intent === 'edit' && Object.hasOwn(styles,parsed.style)) extra.style = parsed.style;
        if (!startingOver && data && intent==='edit' && parsed.topic && !extra.title && !direct.test(text)) return edit({...extra,topic:parsed.topic,title:parsed.topic});
        if (data && step==='review' && /^(?:文案确认|确认文案|确认)(?:[，,。！!]|$)/.test(text)) {
            const missing = missingFields();
            if (missing.length) return `文案暂时无法确认，还差${missing.join('、')}。请补全后再确认，尚未出稿。`;
            if (/^文案确认[，,。].+/.test(text)) return review();
        }
        if ((intent === 'copy' && !data) || /(?:写|拟|给|来|做|需要|要).{0,12}(?:一句|邀约|邀请函|邀请语|邀请文案|短句|短信|群发文案)/.test(text) ||
            (editingCopy && (['edit','clear','copy'].includes(intent) || /改为|改成|换成|更短|再短|精简|替换/.test(text)))) {
            const separate=extra.school && extra.school!==active?.school;
            priorCopy = separate ? undefined : lastCopy;
            lastCopy = reviseCopy(text,separate ? null : active,parsed,extra);
            const ending = preferences?.current(`${text} ${lastCopy.topic || ''} ${lastCopy.kind === 'live' ? '招生直播' : ''}`)?.ending;
            if (ending && /邀请|邀约|请柬|结尾|落款|结束语/.test(text) && !/(?:不要|不用|不加|别加|取消|不带|去掉).{0,6}(?:结尾|落款|结束语)/.test(text)) {
                const body = lastCopy.line.replace(/[。！!\s]+$/,'');
                const suffix = ending.replace(/[。！!\s]+$/,'');
                const line = body.endsWith(suffix) ? lastCopy.line : body + '。' + ending;
                if (lastCopy.limit && Array.from(line).length > lastCopy.limit) return `加入固定结尾后超过 ${lastCopy.limit} 字。要缩短正文，还是本次不用固定结尾？`;
                lastCopy.line = line;
            }
            return lastCopy.line;
        }
        if (!startingOver && data && parsed.topic && /(?:主题|活动名称|讲座名称)/.test(text)) return edit({...extra, topic:parsed.topic, title:extra.title || parsed.topic});
        if (data && (intent === 'clear' || parsed.clear?.length)) return edit(extra,parsed.clear);
        if (!startingOver && data && intent === 'edit' && !direct.test(text) && (parsed.topic || parsed.kind) && /改成|改为|换成|不是.*是|主题[:：]/.test(text)) {
            const kind = parsed.kind || data.kind;
            const topic = parsed.topic || (kind === 'event' ? '校园活动' : '招生直播');
            const changed = kind !== data.kind;
            return edit({ ...extra, kind, topic, title:extra.title || topic }, changed ? ['platform','action'] : []);
        }
        if (!startingOver && data && intent === 'edit' && (!direct.test(text) || extra.style) && Object.keys(extra).length) return edit(extra);
        const topic = parsed.topic || activity(text);
        const event = parsed.kind === 'event' || (topic && !/直播/.test(text));
        const start = intent === 'start' || poster || (topic && /做|制作|设计|海报|宣传图/.test(text));
        if (start && !direct.test(text) && (event || parsed.kind === 'live' || /直播/.test(text))) {
            if (data && !startingOver) return '当前方案已保留。要另开一张，请在完整需求前加「重新，」。\n' + progress();
            if (data) gallery.reset();
            if (data || lastCopy || /^(?:重新|新建|再做|另做|另开)/.test(text)) {
                resetTemporary();
                if (/(?:本次|这次|这张|这回|本张)/.test(text)) preferences?.handle(text);
            }
            detach();
            undo.length = 0;
            preferred = Object.hasOwn(styles,parsed.style) ? parsed.style : undefined;
            lastCopy = priorCopy = undefined;
            data = { ...newBrief(text), ...extra, kind:event ? 'event' : 'live' };
            if (event) {
                data.topic = topic && topic !== '活动海报' ? topic : '校园活动';
                data.title = extra.title || data.topic;
            } else if (parsed.topic) {
                data.topic = parsed.topic;
                data.title = extra.title || data.topic;
            }
            data.subtitle = extra.subtitle || compose(data);
            for (const key of Object.keys(data)) if (validateFields({[key]:data[key]})) delete data[key];
            step = 'review';
            text = text.replace(/^.*?(?:海报|宣传图)[\s，,；;。]*/s, '');
            if (!/^(?:学校|副?标题|时间|平台|地点|活动地点|行动|校名|直播时间|直播平台|行动引导|报名方式)\s*[:：]/.test(text)) return review();
        }
        if (data && (direct.test(text) || /^(?:行动引导|报名方式|活动时间|主讲|面向人群)[:：]/.test(text))) {
            const updates = {};
            for (const line of text.split(/[；;\n]+|[，,\s]+(?=(?:学校|副?标题|时间|平台|地点|活动地点|行动|校名|直播时间|直播平台|行动引导|报名方式)[:：])/).filter(x => x.trim())) {
                const match = /^(?:修改|改)?([^:：]+)[:：]\s*(.+)$/.exec(line.trim());
                if (!match) return '未修改。请用「字段：内容」，多项用分号隔开。';
                const name = match[1].trim().replace(/^校名$/, '学校').replace(/^(?:直播|活动)(时间|平台|地点)$/, '$1').replace(/^(行动引导|报名方式|参与方式)$/, '行动');
                const key = name === '地点' ? (data.kind === 'event' ? 'platform' : 'venue') : /^(讲者|主讲|主讲人)$/.test(name) ? 'speaker' : /^(受众|面向人群)$/.test(name) ? 'audience' : Object.hasOwn(fields,name) && fields[name][0];
                if (!key) return '未修改。支持学校、标题、副标题、时间、平台或地点、行动、讲者、受众。';
                updates[key] = match[2].trim();
            }
            return edit(updates);
        }
        if (data && (intent === 'confirm' || /^(确认|确认文案|文案确认)[。！!]?$/.test(text))) {
            if (step !== 'review' || missingFields().length) return progress();
            return offer();
        }
        if (intent === 'style' && data) {
            if (step === 'review') return edit({style:parsed.style});
            if (!['choose','draft'].includes(step)) return progress();
            return draft(parsed.style);
        }
        if (intent === 'copy' && data) {
            const title = data.kind === 'event' ? `相约${data.topic || '校园'}` : '走近校园，解答升学疑问';
            return edit({title:extra.title || title,subtitle:extra.subtitle || compose(data)});
        }
        if (intent === 'edit' && data && Object.keys(extra).length) return edit(extra);
        if (!data) return help;
        return '想修改哪项内容？请给出字段和新内容。\n' + progress();
    }
    talk.sync = update => {
        if (paused) throw Object.assign(Error('请先继续设计'),{code:'INVALID_DRAFT'});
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
        undo.push(data);
        if (undo.length > 25) undo.shift();
        data = next;
        synced = true;
    };
    return talk;
}
module.exports = { createDialog, createWorkspace, save };
