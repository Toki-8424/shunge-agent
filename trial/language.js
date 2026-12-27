'use strict';

// Preserve relative dates as spoken. The caller owns defaults and conversation state.
const date = /(?:(?:\d{4}年)?\d{1,2}月\d{1,2}[日号]?|(?:\d{4}[-/.])?\d{1,2}[-/.]\d{1,2}|(?:本|这|下下?)?(?:周|星期|礼拜)[一二三四五六日天末]|今天|明天|后天|今晚|明晚|后晚)(?:\s*(?:上午|下午|晚上|傍晚|中午|早上|晚)?\s*(?:[零〇一二两三四五六七八九十\d]+[点时](?:半|\d+分?)?|\d{1,2}[:：]\d{2}))?|(?:上午|下午|晚上|傍晚|中午|早上|晚)?(?:[一二两三四五六七八九十\d]+[点时](?:半|\d+分?)?|\d{1,2}[:：]\d{2})/;
const platform = /(?:微信)?视频号|抖音|快手|小红书|哔哩哔哩|B站|微信公众号|腾讯会议|钉钉/iu;
const action = /(?:请|欢迎)?(?:长按识别|扫描|扫码|扫一扫|关注|搜索|点击|戳|添加|拨打|私信|联系|立即预约|立即报名|预约直播|预约观看|报名参加|进入直播间|直接到场|现场报名|凭票入场|免费参加|无需报名|线上报名|提前预约|到场参加|免预约).*/;
const eventName = /(?:校园开放日|家长开放日|学校开放日|开放日|家长会|运动会|艺术节|读书节|科技节|毕业典礼|开学典礼|招生说明会|宣讲会|分享会|报告会|见面会|讲座|夏令营|冬令营|游园会|亲子活动|研学活动|音乐会|义卖会|比赛)/u;
const statedTopic = /(?:幼升小|小升初|初升高|中考|高考|升学|择校|入学|招生|家庭教育|亲子沟通)(?:招生|入学|报名|升学|择校)?(?:政策解读|政策答疑|政策|解读|答疑|咨询|指导|规划|分享|攻略|说明|讲解)/u;
const asksForValue = /^(?:时间地点|地点|时间)?(?:再说|再讲|再发|重复|重说|说一下|说下|提醒|看看|看下|看一下|给我看|帮我|告诉我|你来|你帮|你定|重新|换个|改一下|调整一下|改改|换换|改下|怎么|如何|哪|什么|啥|谁|叫啥|叫什|是啥|是什么|待定|稍后|晚点|还没|不要|先不|暂时|那[个条句]|这[个条句]|之前的|刚才的|用原来)/u;
const venue = /(?:^|在|于|到|\s)([^，。\s]{0,16}(?:报告厅|礼堂|体育馆|操场|会议室|教室|图书馆|多功能厅|剧场|广场|大厅|校区|校门口|活动中心|阶梯教室|教学楼|实验楼|音乐厅|展厅|会堂|馆)(?:[A-Za-z\d一二三四五六七八九十]+[楼层室号]?)?)/u;
const timeRange = new RegExp(`^\\s*(?:到|至|[-~—～])\\s*(?:${date.source})`);
const labels = {
  school: '学校名称|学校名|校名|学校', title: '主标题|标题', subtitle: '副标题|副标',
  time: '直播时间|活动时间|开播时间|时间|日期', platform: '直播平台|发布平台|平台|活动地点|举办地点|地点|地址|场地|会场',
  action: '行动号召|行动指引|行动文案|引导语|按钮文案|报名方式|参与方式|参加方式|观看方式|入场方式|预约方式|行动|CTA',
  audience: '目标受众|受众|主要面向|面向|针对|招生对象|活动对象|参加对象|适合人群', style: '风格|样式|方案',
  speaker: '主讲嘉宾|主讲老师|主讲人|主讲|演讲人|讲者|分享人|嘉宾|讲师|主播',
  topic: '活动主题|活动名称|讲座主题|主题',
};
const byLabel = new Map(Object.entries(labels).flatMap(([k,v]) => v.split('|').map(name => [name, k])));
const labelPattern = [...byLabel.keys()].sort((a,b) => b.length-a.length).join('|');
const marker = new RegExp(`(?:请)?(?:把|将)?(${labelPattern})\\s*(?:给我|就|先)?(?:修改为|调整为|改成|换成|改为|改到|换到|换为|变成|改|写成|写|定在|定为|设为|选用|选择|选|用|是|为|叫|放在|在|由)?\\s*[:：]?\\s*`, 'giu');
const remove = new RegExp(`^(?:先)?(?:删除|去掉|删掉|删了|取消|清空|移除|拿掉|不要|不写|不放|不用|不需要|别写|别放|不显示)(?:这个|掉)?(${labelPattern})了?$|^(${labelPattern})(?:先)?(?:删掉|删除|去掉|清空|移除|取消|留空|不要了?|不用了?|不需要了?|不写了?|不放了?|不显示|别写了?)$`, 'iu');
const beginsWithLabel = new RegExp(`^(?:${labelPattern})`, 'iu');
const uncertain = /^(?:待定|未知|不知道|未定|还?没(?:有)?(?:想好|定好?|确定)|怎么改|不改|先不改|不用改|不要改|别改|不确定|不变|照旧|保持原样|保持不变|随便|都行|你定|再说|晚点说|暂无|没有|等等|之后再说|先空着|待补充|不清楚|暂时没定|还不知道|暂时不确定|好像|可能)$/u;
const numeral = n => Number(n) || '零一二三四五六七八九十'.indexOf(n.replace('两', '二'));
const clean = value => value.trim().replace(/^[“「『《"']|[”」』》"']$/gu, '');
const indirect = /(?:刚才|之前|前面|原来|上次|还是|同一|上一|上述|那所|这所|那个|这个|我们|咱们|本校|我校|不变|照旧|沿用|和上次一样)/u;

// Keep corrections in speech order. Quoted copy is already masked here.
function clauses(masked) {
  return masked
    .replace(/(改回|换回|切回|恢复)(?:原来|之前|刚才|最初|原先|以前|上次)的?\s*(?=(?:风格|方案)?[ABC]|(?:微信)?视频号|抖音|快手|小红书|哔哩哔哩|B站|微信公众号|腾讯会议|钉钉)/giu,'$1')
    .replace(/(?:然后|之后|接着|后来|最后|最终|再|后|并且|同时|以及|和|但|还是|\s+)(?=(?:把|将)?(?:平台|风格|样式|方案|时间|校名|改成|换成|改回|换回|改到|换到|用[ABC]|选[ABC]|别用|不是|不要用))/giu, '，')
    .replace(/(?<=[ABC]|视频号|抖音|快手|小红书|B站|公众号|腾讯会议|钉钉)(?=不是|别用|别选|不要用|不用)/giu, '，')
    .replace(/(?<=[\p{Script=Han}A-Za-z0-9])(?=(?:平台|风格|时间|校名|样式|方案)(?:不是|不要|别用|别选|不用|不改|不变|不动|先|改|换|选|用|从|由))/gu, '，')
    .replace(/(?<=[\p{Script=Han}A-Za-z](?:学校|中学|小学|书院|大学|学院|幼儿园))(?=不是|别用|不用|不要)/gu, '，')
    .split(/[，,。；;！!\n、]+/u);
}

function valueKey(value) {
  if (/^(?:风格|方案|样式)?[abc](?:款|版|风格|方案)?$/i.test(value)) return 'style';
  if (platform.test(value)) return 'platform';
  if (/(?:学校|中学|小学|书院|大学|学院|幼儿园)$/u.test(value)) return 'school';
  if (date.test(value)) return 'time';
}

function extract(text, brief, context) {
  const fields = {};
  const cleared = new Set();
  const info = {fields};
  let physical;
  const set = (key, value) => {
    if (!key || !value || uncertain.test(value) || /^(?:不要|不用|别改|不改|不是|先不|暂不|保持|还没|不需要)/u.test(value)) return;
    if (['topic','title','subtitle','time','platform'].includes(key) && (asksForValue.test(value) || /^(?:一下|下|一改|一换|再说一下|来着|弄一下|改写|重写|再来一版)$/u.test(value))) return;
    if (key === 'school' && indirect.test(value)) return;
    if (key === 'platform' && (venue.test(value) || /^(?:线下|校内|校门|校舍)|楼\d+/.test(value))) {
      const channel = value.match(platform)?.[0];
      physical = value.replace(channel || '', '').replace(/^(?:线下|在|地点[：:])+/u,'').trim();
      if (!channel) return;
      value = channel;
    }
    if (key === 'style') {
      const choice = value.match(/^(?:风格|方案|样式)?\s*([abc])\s*(?:款|版|风格|方案|样式)?$/i);
      if (choice) info.style = choice[1].toUpperCase();
    } else if (key === 'topic') info.topic = value;
    else if (Object.hasOwn(labels, key)) {
      cleared.delete(key);
      fields[key] = value;
    }
  };
  // Keep punctuation and field names inside quoted copy intact.
  const quotes = [];
  const masked = text.replace(/“[^”]*”|「[^」]*」|『[^』]*』|《[^》]*》|"[^"]*"/gu, s => `\u0000${quotes.push(s)-1}\u0000`);
  const restore = s => clean(s.replace(/\x00(\d+)\x00/g, (_, n) => quotes[n] ?? ''));
  const parts = clauses(masked);
  let correction;
  for (const part of parts) {
    let clause = part.trim().replace(/^(?:嗯|那就|那个|麻烦你|请|麻烦)?(?:帮我|给我)?(?:把|将)?/u, '').replace(/(?:吧|哈|啦|啊|哦|呢|就好|就行)$/u, '').trim();
    if (!clause || uncertain.test(clause) || /(?:不要|别|不用|不必|不需要|先不|暂不|不)(?:改|动|换|删|调|修改|清空)|(?:没变|没有变|没改|不变|照旧|保持原样)(?:的|了)?$/u.test(clause)) continue;
    if (/^(?:不在|不去|不做直播|不开播|不直播|不安排在|不放在|不要在|别在)/u.test(clause)) continue;
    const shift = clause.match(/^(?:开播时间|直播时间|活动时间|时间|开播|直播)(?:从[^，,]{1,24}?)?(?:调整到|调到|调成|调整为|推迟到|提前到|挪到|改到|调为)\s*(.+)$/u);
    if (shift && date.test(shift[1])) clause = '时间改到' + shift[1];
    if (/.+一点(?:儿)?$/u.test(clause) && !/(?:上午|早上|下午|中午|晚上|晚|凌晨|周[一二三四五六日]|今天|明天|后天|改成|改为|调整到|改到|定在|换到|换成|时间[：:]?|标题[：:]?)一点$/u.test(clause)) continue;
    const deletion = clause.match(remove);
    if (deletion) {
      const key = byLabel.get((deletion[1] || deletion[2]).toUpperCase());
      if (!['style','topic'].includes(key)) {
        if (key === 'platform' && /地点|地址|场地|会场/.test(clause)) {
          physical = undefined;
          if ((info.kind || context.kind || brief?.kind) === 'live') {
            cleared.add('venue');
            continue;
          }
        }
        delete fields[key];
        cleared.add(key);
      }
      continue;
    }
    // Bind the replacement to the rejected field, never to the rejected value.
    const pending = correction;
    correction = undefined;
    clause = clause.replace(/^(?:最后|最终|后来|然后|接着|再|先|还是|不过|但|其实)\s*/u, '').trim();
    const change = clause.match(/^(.{0,10}?)(?:不是|不要用|不要选|不要|不用|别用|别选|别写|不选|(?:从|由)(?=.*(?:改|换)))(.+?)(?:(?:而是|应该是|是|改成|换成|改为|改到|换到|换为|换用|换回|改回|要用|就用|得用|要|选|用|改|换)(.+))?$/u);
    if (change) {
      const old = change[2].trim().replace(/了$/u, '');
      correction = byLabel.get(change[1].trim()) || Object.keys(labels).find(k => brief?.[k] === old) || valueKey(old);
      if (correction === 'style' && info.style === old.toUpperCase()) delete info.style;
      else if (correction && fields[correction] === old) delete fields[correction];
      if (!change[3]) continue;
      clause = change[3];
    }
    if (/^(?:不想|不要|不用|别|先不|暂不|取消|不需要|先别|不确认|如果|要是|假如|能不能|可能|大概)/u.test(clause)) continue;
    const swap = clause.match(/^(?:平台|风格|样式|方案)?(.+?)(?:换回|改回|换成|改为|改成|换到|改到|换|改)(.+)$/u);
    if (swap && ['platform','style'].includes(valueKey(swap[1])) && valueKey(swap[1]) === valueKey(swap[2])) clause = swap[2];
    clause = clause.replace(/^(?:说错了|更正一下|改一下|改成|改为|换成|改到|换到|而是|应该是|就用|还是用|是)/u,'').trim();
    const target = clause.replace(/^(?:换回|改回|切回|切到|换用|选择|选|用|要|换|改)\s*/u, '').trim();
    const key = correction || pending;
    correction = undefined;
    if (valueKey(target) === 'style' && (!key || key === 'style' || !change)) {
      set('style', target);
      continue;
    }
    if (key && target && !beginsWithLabel.test(target) && (!valueKey(target) || valueKey(target) === key)) {
      set(key, restore(target));
      continue;
    }
    clause = clause.replace(/^(平台|风格|方案|样式|直播平台|校名|时间)?(?:先)?(?:换回|改回|切回|切到|换用|换到|换成|改成|选回|恢复成|恢复为)/u, '$1');
    if (/^(?:时间|地点|主题|标题).*(?:再念|再说|念一下|写在一起|复述|列一下|等会儿说)/.test(clause)) continue;
    const subject = clause.match(/(?:初[一二三]|高[一二三]|[一二三四五六]年级)(?:招生答疑|入学准备|课程介绍|政策解读)/)?.[0] || clause.match(statedTopic)?.[0];
    const replacement=clause.match(/^(?:换|改)(?:成|为)?([\p{Script=Han}]{1,3}(?:老师|校长|教授))$/u);
    if (replacement && brief?.speaker) { set('speaker',replacement[1]); continue; }
    const topic = clause.match(eventName)?.[0];
    if (/直播|开播/.test(clause) && !/不直播|不做直播|不是直播|不开播|不在直播/.test(clause)) info.kind = 'live';
    else if (!info.kind && (topic || /活动海报|线下活动|活动地点|举办地点|活动名称|活动主题/.test(clause))) info.kind = 'event';
    if (subject && !/^(?:副?标题|主标题)/u.test(clause)) info.topic = subject;
    if (topic && !info.topic) info.topic = topic;
    const teacher = clause.match(/(?:^|由|请|加上|补上|加个|增加|邀请)(?:加上|补上|加个|增加|邀请|由|请)?([\p{Script=Han}·]{1,4}?(?:老师|校长|教授|博士|主任|先生|女士))(?:来|负责)?(?:主讲|分享|开讲|演讲|主持|讲|谈|聊|说)(.*)$/u);
    const speaker = teacher || clause.match(/(?:由|请|^)([\p{Script=Han}·]{1,8}?)(?:来|负责)?(?:主讲|分享|开讲|演讲|主持)$/u);
    if (speaker) {
      set('speaker', speaker[1]);
      if (!info.topic && /^(?:选课|课程安排|升学政策|报名流程|课程设置|招生政策)$/.test(speaker[2])) info.topic=speaker[2];
      clause = clause.slice(0, speaker.index) + (speaker[2] || '');
    }
    const marks = [...clause.matchAll(marker)].filter(m => {
      const before = clause.slice(0, m.index);
      if (before.match(action) && !/^(?:把|将)/.test(m[0]) && !m[0].includes('改')) return false;
      if (before && m[1] === '学校' && /^学校写/.test(m[0])) return false;
      if (m[1] === '学校' && /^学校(?:(?:微信)?视频号|开放日|礼堂|报告厅|操场|体育馆|图书馆|公众号|举办|要做|准备|招生|直播)/.test(clause.slice(m.index))) return false;
      return !before || /[\s和及再]/u.test(before) || m[0].trim() !== m[1] || /面向|针对/.test(m[1]);
    });
    for (const [i, match] of marks.entries()) {
      const key = byLabel.get(match[1].toUpperCase());
      const raw = clause.slice(match.index + match[0].length, marks[i+1]?.index);
      const value = restore(raw.replace(/(?:再把|然后|以及|并且|再|和|及)$/u, ''));
      set(key, key === 'speaker' ? value.replace(/(老师|校长|教授|主任)(?:主讲|讲|谈|聊|分享).*$/u, '$1') : value);
    }
    clause = clause.slice(0, marks[0]?.index);
    const call = clause.match(action);
    if (call) {
      set('action', restore(call[0]));
      clause = clause.slice(0, call.index);
    }
    const firstTime = clause.match(date);
    if (firstTime && !(firstTime[0] === '一点' && firstTime.index > 0 && !/^(?:改到|调到|调整到|改为|改成|定在|在|到|从)$/.test(clause.slice(0, firstTime.index)))) {
      const rest = clause.slice(firstTime.index + firstTime[0].length);
      const when = firstTime[0] + (rest.match(timeRange)?.[0] || '');
      set('time', when);
      clause = clause.replace(when, '');
    }
    const where = clause.match(platform)?.[0];
    if (where) set('platform', where);
    const school = clause.replace(/^(?:这次是|本次是|这回是|这次给|这回给|我们是|我是|我们|我想|我要|请|想|要|给|为|帮|(?:写|做|来|整|出)一?[张个份段条篇]|在|由|的|\s)+/u, '')
      .match(/^[\p{Script=Han}A-Za-z0-9·]{1,32}?(?:高级中学|中学|小学|大学|学院|书院|高中|初中|学校|幼儿园|校区)/u)?.[0];
    if (school && !/^(?:讲|谈|聊|面向|搜索|关注|招生|一个|某个|哪所)/u.test(school) && !/^(?:在|到|于)/u.test(clause)) {
      set('school', school);
      clause = clause.replace(school, '');
    }
    const place = clause.replace(/^.*(?:在|于|到)/u,'').replace(/^线下/u,'').match(venue)?.[1];
    if (place) {
      set('platform', place);
      if (!info.kind && !context.kind && !brief?.kind) info.kind = 'event';
    }
  }
  // Decide after parsing all clauses so the venue can precede the live-stream request.
  if (physical) {
    const key = (info.kind || context.kind || brief?.kind) === 'live' ? 'venue' : 'platform';
    fields[key] = physical;
    cleared.delete(key);
  }
  if (cleared.size) info.clear = [...cleared];
  return info;
}

function parse(text, brief = null, {step, kind, missing = [], lastQuestion} = {}) {
  const s = typeof text === 'string' ? text.trim().replace(/[。！!\s]+$/u, '') : '';
  const result = (intent, extra) => ({intent, fields: {}, ...extra});
  if (!s) return result('unknown');
  const command = s.replace(/^(?:请|麻烦你|麻烦)?(?:帮我|给我)?\s*/u, '').replace(/(?:吧|哈|啦|就好|就行)$/u,'');
  if (/(?:改回|换回|切回|恢复)(?:(?:原来|之前|刚才|上一|最初|原先|以前|上次)的?(?:平台|风格|方案|版本|那版|那个)?|原样|去|的)?(?:[，,。；;]|$)/iu.test(command)) return result('clarify');
  if (/^(?:算[啦了吧]|先停[一下]*|不做了|取消)[，,。；;\s]+(?:今天|明天|这次|这张|现在|暂时|先|就|都|还是)*(?:不(?:做|弄|搞|要|用做)|取消|停下|放弃)(?:了|啦)?$/u.test(command)) return result('cancel');
  if (/出图|付费生成|生成图片|生图/u.test(command)) return result('unknown');
  if (!/海报|别写|不要写|不用写/.test(command) && /(?:写|拟|来)一?[句条段]提醒/.test(command)) return result('copy',extract(command,brief,{kind}));
  if (/^(?:不要|别|先别|不用|先不|暂不|不想|不需要)/u.test(command) && /撤销|取消|交付|确认|查询|同步|建议|出稿|定稿|清空|删除|删掉/.test(command) && !/[，,。；;]/.test(command)) return result('unknown');
  if (/物料(?:查询|规格|规范|尺寸|标准)|(?:尺寸|多大|规格|规范|多少厘米|多少米|多宽|多高|长宽).*(?:展架|展板|海报|横幅|易拉宝|指示牌|物料)|(?:展架|展板|海报|横幅|易拉宝|指示牌|物料|背景板|门型架|道旗|桁架).*(?:尺寸|多大|规格|规范|多少厘米|多少米|多宽|多高|长宽)|^(?:查一下|查询|查查|查)?(?:物料|易拉宝|指示牌|展架|展板|横幅)$/u.test(command)) return result('material');
  if (/(?:准备|提供|需要|补充|告诉你|发你|给你)(?:些|点|一些|哪些|哪几项|点儿)?(?:啥|什么|哪些|哪几|多少)|(?:怎么|如何)(?:开始|操作|使用|做海报|制作海报)|(?:能做|会做|可以做)(?:哪些|什么|啥)/u.test(command)) return result('clarify');
  if (!/海报|展板|易拉宝|指示牌|横幅|主视觉|设计稿|^(?:别|不用|不要|暂不|先不|不需要|主标题|副标题|标题|主题|行动|参与方式)/u.test(command)
      && /(?:简短|短短|短|一[句段条则份封]|群里|家长群|朋友圈|微信|活动|直播|开播|会前|入场|报名|温馨|开场|招生|讲座|开放日|家长会|^)(?:的)?(?:提醒|预告|邀请)(?:语|函|信|短信|话术|文案|消息|一下)?|(?:结尾|收尾|最后一句|结束语).*(?:修改|重写|改写|换|改|润色|短|精简|自然|温柔)|(?:改写|润色|重写|改改|换个).*(?:结尾|收尾|最后一句|结束语)/u.test(command)) {
    return result('copy', extract(command, brief, {kind}));
  }
  if ((!command.includes('海报') || /海报文案|写一句|拟一句|文案建议|标题怎么写/.test(command)) && /(?:推荐|建议|润色|优化|想一?个|写|起一?个|改一?下|换一?个|拟|来一?[段句个版]).*(?:文案|标题|引导语|邀请|一句话|宣传语|短句)|(?:文案|标题|引导语).*(?:建议|润色|优化|怎么写|怎么改|帮我写|吸引人|简短点|精简|高级点|活泼点|换一个|你来定)|短邀请|拟一句话|写一句话/u.test(command) && !/^(?:别|不用|不要|暂不|先不)/.test(command)) {
    const source = command.replace(/(?:帮我|给我)?(?:想|推荐|建议|润色|优化|写|拟|来|起|改|换)(?:一?[个条段版句篇下张])?(?:简短的?|短的?|有吸引力的?)?(?:海报)?(?:文案|标题|引导语|邀请函?|邀请语|一句话|宣传语|短句)[^，,。；;！!\n]*/gu, '');
    const details = extract(source, brief, {kind});
    delete details.clear;
    return result('copy', details);
  }
  if (/[?？]|(?:吗|么|能否|可否|怎么样|怎么办|如何|几点|在哪|哪里|谁|啥|什么)$/u.test(s) || /^(?:怎么|如何|能不能|能否|是否|有没有|是不是|可不可以|可以不|要不要|请问|如果|假如|要是)/.test(command)) return result('clarify');
  if (/^(?:撤销|撤回|退回|回到|回退|返回|恢复)(?:刚才的?|上次的?|上一个|这次|本次|上一)?(?:修改|操作|改动|步|版|版本|原样|原版)?$|^上一步$/u.test(command)) return result('undo');
  if (/^(?:取消|放弃|终止|结束)(?:当前|本次|这次)?(?:任务|项目|制作|设计|海报|流程)?$|^(?:先?不(?:做|弄|搞)了|算了?|停下|停止制作)$/u.test(command)) return result('cancel');
  if (/^(?:确认交付|交付|定稿|确认定稿|导出海报|交付成品)$/u.test(command)) return result('deliver');
  if (/^(?:确认|确认无误|信息确认|信息没问题|确认信息|没问题|可以|对|对的|好的?|行|确定|就这样|没错|对了|就按这个来|可以了|确认一下信息无误|ok)$/iu.test(command)) return result('confirm');
  if (/^(?:查看|看看|查一下|打开)?(?:我的)?(?:历史(?:项目|记录|工程)?|项目列表|工程列表|过往项目)$/u.test(command)) return result('history');
  if (/^(?:立即|重新|手动)?同步(?:到)?(?:本地|本机)?(?:画布|项目|工程)?$/u.test(command)) return result('sync');
  const reuse = command.match(/^(?:复用|沿用|重用|复制)(?:\s*(?:项目|工程))?[\s#：:]*([\da-f]{8})$/i);
  if (reuse) return result('reuse', {id: reuse[1].toLowerCase()});
  const score = command.match(/^(?:打分|评分|评价|打|给)?[\s：:]*([1-5一二三四五两])\s*[分星](?:[，,。\s]+(.+))?$/u);
  if (score) return result('rate', {rating: numeral(score[1]), ...(score[2] && {comment: score[2].trim()})});
  if (/^(?:打分|评分|评价|打|给)?\s*[\d.]+\s*[分星]/u.test(command)) return result('unknown');
  const ref = command.match(/^(?:选择|选|参考|用|就用|喜欢)?\s*(?:参考图?|图片?)?\s*第?\s*([1-9]\d*|[一二两三四五六七八九十])\s*(?:张|个|号)?(?:参考图?|图片?)?$/u);
  if (ref && Number.isSafeInteger(numeral(ref[1]))) return result('reference', {index: numeral(ref[1])});
  const style = command.match(/^(?:选择|选|就用|用|要|喜欢|换成|改成)?\s*(?:风格|方案|样式)?\s*([ABC])\s*(?:款|风格|方案|版)?$/i);
  if (style) return result('style', {style: style[1].toUpperCase()});
  if (command === '随便聊聊') return result('unknown');
  const info = extract(s, brief, {kind});
  const mode = info.kind || kind || brief?.kind;
  const hasFields = Object.keys(info.fields).length > 0;
  if (!hasFields && !info.topic && info.clear) return result('clear', info);
  if (!hasFields && !info.topic && info.style) return result('style', info);
  const start = /(?:做|制作|生成|设计|来|需要|想要|新建|出一?张|整一?张|写一?张).*海报|招生(?:直播|海报|宣传)|活动海报|直播海报|^海报$/u.test(s) && !/^(?:不要|不想|别|取消|不用|先不|暂不|不需要|不做)/u.test(s);
  if (start && (!brief || step === 'idle' || /新建|重新做|再做|另做|另开/.test(s))) return result('start', info);
  if (hasFields || info.topic || info.kind) return result(brief ? 'edit' : 'start', info);
  if (/^(?:主标题|标题|副标题|主题|时间地点|地点|时间)(?:是|叫|改成|换成)?(?:啥|什么|哪|谁|怎么|再说|再讲|再发|告诉我|重复|看下|看看|提醒|给我看|你来|帮我|换个|改一下|那个|这个|刚才的|之前的)/u.test(command)) return result('clarify');
  // Only short, unambiguous replies may fill a pending field. Never guess a slot in a draft.
  const slot = lastQuestion || (missing.length === 1 && missing[0]);
  if (mode === 'live' && slot === 'platform' && (venue.test(command) || /线下|现场|校内|会场|校门|校舍|楼\d+/.test(command))) return result('clarify');
  const reply = clean(command.replace(/^(?:是|就用|改成|换成|在|叫)/u, ''));
  const vague = uncertain.test(reply) || /^(?:改一下|改改|换一下|换一个|重来|调整一下|再改改|不对|修改|不行|重新来|改一改|好看点|高级点|随便|等等|等一下|再想想|你看着办|还没想好|暂时|不好|不满意|不太对|不确定|这个|那个|再来一版|先等等|先这样|再说|帮帮我|有点|想改|我要改|想换|不太好)/u.test(reply);
  if (vague || indirect.test(reply) || /一点|(?:高级|好看|简洁|好|亮|大|小|年轻|活泼|清爽|漂亮|专业|精致|清新|明亮|清楚)点/.test(reply)) return result('clarify');
  if (brief && (!step || step === 'review') && Object.hasOwn(labels, slot) && slot !== 'style'
    && reply && reply.length <= 40 && !/[，,。；;！!\n]|^(?:不|别|先|暂|没有|取消|撤销|清空|删除|算了|确认|交付|帮我|能|我想|我觉得|请|再|随便|查|选|可能|等|改|换|好像|大概|随意)|(?:海报|谢谢|不变|照旧)/u.test(reply)
    && !beginsWithLabel.test(reply) && !/(?:不要|不动|不改|别改|不用|不需要|没定|待定|不确定|没想好)/u.test(reply)
    && (slot !== 'time' || /(?:上午|中午|下午|傍晚|晚上|周末|节假日|月初|月底|开学当天)/u.test(reply))) {
    return result('edit', slot === 'topic' ? {topic:reply} : {fields:{[slot]:reply}});
  }
  return result('unknown');
}

module.exports = {parse};
