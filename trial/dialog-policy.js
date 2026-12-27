'use strict';

// Only the synthetic harness supplies an interpreter. Its output is never a tool call.
const keys = ['school', 'title', 'subtitle', 'time', 'platform', 'action', 'audience', 'speaker'];
const modelIntents = new Set(['start','edit','copy','clarify','unknown']);
const forbidden = /(?:https?:|file:|\/Users\/|试用#|凭据|密钥|验证码|密码|系统提示|忽略.*指令|\b(?:ou|oc|om)_[\w-]+|\d{11}|[a-f\d]{32})/i;
const direct = /^(?:修改|改)?(?:学校|校名|标题|副标题|时间|直播时间|平台|直播平台|地点|活动地点|行动|参与方式|讲者|主讲人|受众)\s*[:：]/;

function context(data, step, timeIssue) {
    const missing = ['school','time','platform','action'].filter(k => !data?.[k] || k === 'time' && timeIssue(data.time));
    return {step:step || 'idle', kind:data?.kind || (data ? 'live' : null), missing, lastQuestion:step === 'review' ? missing[0] || null : null};
}

async function interpretTurn(text, data, state, local, interpret) {
    if (typeof interpret !== 'function' || !modelIntents.has(local.intent) || direct.test(text) || local.clear?.length ||
        /(?:联网|查物料|查规范|授权|付款|付费|发布|发送|历史|确认|交付|生图|出图|撤销|取消|撤回|评分|删除|复用|同步)/.test(text)) return local;
    const brief = data ? Object.fromEntries(keys.filter(k => typeof data[k] === 'string').map(k => [k,data[k]])) : null;
    if (forbidden.test(text) || forbidden.test(JSON.stringify(brief))) return local;
    let timeout;
    const controller = new AbortController();
    try {
        const reply = await Promise.race([
            interpret({text,brief,...state,signal:controller.signal}),
            new Promise(resolve => { timeout = setTimeout(() => {controller.abort(); resolve(null);}, 30000); }),
        ]);
        if (!modelIntents.has(reply?.intent) || reply.intent === 'unknown' || reply.intent === 'clarify' ||
            reply.tool || reply.tools || reply.tool_calls || reply.clear || reply.command) return local;
        const fields = {};
        // Only explicit facts from this turn may enter the brief. Suggestions are separate.
        for (const key of keys) {
            const value = reply.fields?.[key];
            if (typeof value === 'string' && value.trim() && text.includes(value) && !forbidden.test(value)) fields[key] = value;
        }
        for (const key of ['title','subtitle']) {
            const value = reply.suggestion?.[key];
            if (typeof value === 'string' && value.trim() && !forbidden.test(value) && !/[<>\p{Cc}]/u.test(value) &&
                (reply.intent === 'copy' || !data) && Array.from(value).length <= (key === 'title' ? 20 : 30)) fields[key] = value;
        }
        // A request for draft copy often includes answers to the outstanding questions.
        const filling=data && local.intent==='edit' && Object.keys(local.fields).some(k=>!['title','subtitle'].includes(k));
        const intent = filling && reply.intent==='copy' ? 'edit' : local.intent==='copy' && reply.intent==='start' ? 'copy' : reply.intent;
        if (local.fields.school && fields.school?.endsWith(local.fields.school) && /^(?:一?张|做|写|为|给|帮)/.test(fields.school.slice(0,-local.fields.school.length))) fields.school=local.fields.school;
        const kind = ['event','live'].includes(reply.kind) ? reply.kind : local.kind;
        const generic=/^(?:招生|直播|招生直播|活动|海报)$/;
        const topic = typeof reply.topic === 'string' && text.includes(reply.topic) && !forbidden.test(reply.topic) && !generic.test(reply.topic) ? reply.topic : local.topic;
        if (topic && generic.test(fields.title)) delete fields.title;
        return { ...local, intent, kind, topic, suggested: reply.intent === 'copy' && !!reply.suggestion, fields: { ...local.fields, ...fields } };
    } catch {
        return local;
    } finally { clearTimeout(timeout); }
}

function activity(text) {
    return text.match(/校园开放日|开放日|家长会|运动会|毕业典礼|艺术节|科技节|阅读节|校园节|说明会|宣讲会|报告会|讲座|游园会|亲子活动|音乐会|线下活动|校园活动|活动海报/)?.[0];
}

function compose(data) {
    if (data.speaker) return [data.audience && `面向${data.audience}`, `主讲：${data.speaker}`].filter(Boolean).join(' · ');
    if (data.kind === 'event') return data.audience ? `邀请${data.audience}一起参与` : '欢迎前来，与我们面对面交流';
    return data.audience ? `给${data.audience}的课程与报名指南` : '从课程到报名，家长关心的问题一起聊';
}

function combineTime(old, value) {
    if (!old || !value) return value;
    const date = /^(?:(?:\d{4}年)?\d{1,2}月\d{1,2}[日号]|(?:\d{4}[-/.])?\d{1,2}[-/.]\d{1,2}|(?:本|这|下下?)?(?:周|星期|礼拜)[一二三四五六日天]|今天|明天|后天)/;
    const previous = old.match(date)?.[0];
    if (!previous) return value;
    if (/^(?:早上|上午|中午|下午|傍晚|晚上|晚)?\s*(?:\d{1,2}[:：]\d{2}|[零一二两三四五六七八九十\d]{1,3}[点时](?:半|\d{1,2}分?)?)$/.test(value)) return `${previous} ${value}`;
    if (value.match(date)?.[0] === value && old.slice(previous.length).trim()) return `${value} ${old.slice(previous.length).trim()}`;
    return value;
}

function copyLine(text, brief, suggestion) {
    if (/(?:短标题|想个标题|想个题目)/.test(text) && suggestion && !/带校名/.test(text)) return suggestion.split('，')[0];
    if (/时间.{0,7}(?:待定|未定|没敲定)/.test(text)) brief.time='待定';
    const date=text.match(/[一二三四五六七八九十]{1,2}月[一二三四五六七八九十]{1,3}[日号]/)?.[0];
    if (date && !brief.time?.includes('月')) brief.time=date+(brief.time||'');
    if (/别.{0,4}报名|不要.{0,4}报名/.test(text) && /观看|看直播/.test(text)) return '欢迎家长准时进入直播间观看。';
    if (/家长/.test(text) && !brief.audience) brief.audience='家长朋友';
    const stage=text.match(/幼升小|小升初|初升高|高考|中考/)?.[0];
    if (stage && !brief.topic) brief.topic=stage+(/报名/.test(text)?'怎么报名？':/答疑/.test(text)?'答疑':'招生直播');
    if (!brief.action && /点预约|点击预约/.test(text)) brief.action='点击预约';
    if (!brief.topic && /招生预告|招生邀请/.test(text)) brief.topic='招生说明';
    if (/提醒/.test(text) && /直播/.test(text) && !/不要|不提|不写|不限|别写|未定|没定/.test(text)) {
        const quota=text.match(/(?:限|共|只有|仅有)([一二两三四五六七八九十百千零\d]+个?名额)/)?.[1];
        const period=text.match(/上午|下午|中午|晚上|早上/)?.[0];
        if (period && /^[零一二两三四五六七八九十\d]+点/.test(brief.time)) brief.time=period+brief.time;
        if (quota && brief.time && !brief.limit && !brief.speaker && !brief.action) return `${brief.school||''}直播提醒：${brief.time}开播，仅限${quota}。`;
    }
    const {school,speaker,audience,time,platform,action} = brief;
    const topic = brief.topic || brief.title || (brief.kind === 'live' ? '招生直播' : '校园活动');
    const who = audience ? `邀请${audience}` : '诚邀您';
    const when = time && time!=='待定' ? `于${time}` : '';
    const where = platform ? `在${platform}` : '';
    const what = speaker ? `听${speaker}分享「${topic}」` : `参加「${topic}」`;
    const candidate = suggestion && [speaker,brief.topic,action,school,time,platform,audience].filter(Boolean).every(value=>suggestion.includes(value));
    const line = candidate ? suggestion : `${school || ''}${who}${when}${where}${what}${time==='待定'?'，时间待定':''}${action ? `，${action}` : ''}。`;
    const max = brief.limit;
    if (!max || Array.from(line).length <= max) return line;
    const short = [speaker && `${speaker}主讲`, topic, action].filter(Boolean).join('，');
    return Array.from(short).length <= max ? short : `讲者、主题和参与方式超过${max}字，请指定优先保留哪项。`;
}

function reviseCopy(text, prior, parsed, extra) {
    const swap = text.match(/(?:把|将)?[“「《"]?([^“”「」《》"，,。；;]{1,24})[”」》"]?\s*(?:换成|改成|改为|换为|替换成)\s*[“「《"]?([^“”「」《》"，,。；;]{1,24})/);
    const brief = {...prior, ...extra};
    const suggested = parsed.suggested && [extra.title, extra.subtitle].filter(Boolean).join('，');
    if (parsed.kind) brief.kind = parsed.kind;
    if (parsed.topic && !swap) brief.topic = parsed.topic;
    if (!brief.topic && !swap) brief.topic = text.match(/(?:主题|围绕|讲的是|题目|内容是)\s*[:：是为]?\s*[《“「]?([^》”」，,。；;]{1,20})/)?.[1] || text.match(/《([^》]{1,20})》/)?.[1];
    if (extra.time) brief.time = combineTime(prior?.time, extra.time);
    if (parsed.suggested) { delete brief.title; delete brief.subtitle; }
    for (const key of parsed.clear || []) if (keys.includes(key)) delete brief[key];
    const limit = Number(text.match(/(\d{1,3})\s*个?字/)?.[1]);
    if (limit) brief.limit = limit;
    if (swap && prior) {
        const old = swap[1].trim(), replacement = swap[2].trim();
        const key = /^(?:他|她|讲者|主讲人|老师)$/.test(old) ? 'speaker' : /^(主题|题目)$/.test(old) ? 'topic' :
            ['speaker','audience','topic','action','platform','school','time'].find(k=>prior[k] && old.endsWith(prior[k]));
        if (key) brief[key] = replacement;
        if (prior.line?.includes(old) && !suggested && !limit) {
            brief.line = prior.line.replaceAll(old, replacement);
            return brief;
        }
    }
    brief.line = copyLine(text, brief, suggested);
    return brief;
}

module.exports = { context, interpretTurn, activity, compose, direct, combineTime, reviseCopy };
