'use strict';

// Preserve relative dates as spoken. The caller owns defaults and conversation state.
const date = /(?:(?:\d{4}年)?\d{1,2}月\d{1,2}[日号]?|(?:\d{4}[-/.])?\d{1,2}[-/.]\d{1,2}|(?:本|这|下下?)?(?:周|星期|礼拜)[一二三四五六日天末]|今天|明天|后天|今晚|明晚|后晚)(?:\s*(?:上午|下午|晚上|傍晚|中午|早上|晚)?\s*(?:[零〇一二两三四五六七八九十\d]+[点时](?:半|\d+分?)?|\d{1,2}[:：]\d{2}))?|(?:上午|下午|晚上|傍晚|中午|早上|晚)?(?:[一二两三四五六七八九十\d]+[点时](?:半|\d+分?)?|\d{1,2}[:：]\d{2})/;
const platform = /(?:微信)?视频号|抖音|快手|小红书|哔哩哔哩|B站|微信公众号|腾讯会议|钉钉/iu;
const action = /(?:请|欢迎)?(?:长按识别|扫描|扫码|扫一扫|关注|搜索|点击|戳|添加|拨打|私信|联系|立即预约|立即报名|预约直播|预约观看|报名参加|进入直播间).*/;
const labels = {
  school: '学校名称|学校名|校名|学校', title: '主标题|标题', subtitle: '副标题|副标',
  time: '直播时间|活动时间|开播时间|时间|日期', platform: '直播平台|发布平台|平台',
  action: '行动号召|行动指引|行动文案|引导语|按钮文案|报名方式|参与方式|行动|CTA',
  audience: '目标受众|受众|主要面向|面向|针对|招生对象', style: '风格|样式|方案',
};
const marker = new RegExp(`(?:请)?(?:把|将)?(${Object.values(labels).join('|')})\\s*(?:给我)?(?:修改为|调整为|改成|换成|改为|改到|换为|变成|改|写成|写|定为|选用|选择|选|用|是|为|叫|放在|在)?\\s*[:：]?\\s*`, 'giu');
const numeral = n => Number(n) || '零一二三四五六七八九十'.indexOf(n.replace('两', '二'));
const clean = value => value.trim().replace(/^[“「『《"']|[”」』》"']$/gu, '');

function extract(text) {
  const fields = {};
  // Keep punctuation and field names inside quoted copy intact.
  const quotes = [];
  const masked = text.replace(/“[^”]*”|「[^」]*」|『[^』]*』|《[^》]*》|"[^"]*"/gu, s => `\u0000${quotes.push(s)-1}\u0000`);
  for (const part of masked.split(/[，,。；;！!\n、]+/u)) {
    let clause = part.trim().replace(/^(?:请|麻烦)?(?:帮我|给我)?(?:把|将)?(?:改成|改为|换成|改到)?/u, '');
    if (!clause || /^(?:不想|不要|不用|别|先不|暂不|取消)/u.test(clause)) continue;
    const marks = [...clause.matchAll(marker)].filter(m => {
      const before = clause.slice(0, m.index);
      if (before.match(action) && !/^(?:把|将)/.test(m[0])) return false;
      if (m[1] === '学校' && /^学校(?:微信)?视频号/.test(clause.slice(m.index))) return false;
      return !before || /[\s和及再]/u.test(before) || m[0].trim() !== m[1] || /面向|针对/.test(m[1]);
    });
    for (const [i, match] of marks.entries()) {
      const key = Object.keys(labels).find(k => labels[k].split('|').includes(match[1].toUpperCase()));
      const raw = clause.slice(match.index + match[0].length, marks[i+1]?.index);
      const value = clean(raw.replace(/\x00(\d+)\x00/g, (_, n) => quotes[n]).replace(/不变$|保持原样$/u, ''));
      if (!value || /^(?:待定|未知|不知道|未定|还没定|怎么改|不改|先不改|不用改|不要改|别改|不确定)$/u.test(value)) continue;
      if (key === 'style') {
        if (/^[abc]款?$/i.test(value)) fields.style = value[0].toUpperCase();
      } else fields[key] = value;
    }
    clause = clause.slice(0, marks[0]?.index);
    const call = clause.match(action);
    if (call) {
      fields.action = call[0];
      clause = clause.slice(0, call.index);
    }
    const when = clause.match(date)?.[0];
    if (when) {
      fields.time = when;
      clause = clause.replace(when, '');
    }
    const where = clause.match(platform)?.[0];
    if (where) fields.platform = where;
    const school = clause.replace(/^(?:我们是|我是|我们|我想|我要|请|想|要|给|为|帮|做一?张|做个|在|由|的|\s)+/u, '')
      .match(/^[\p{Script=Han}A-Za-z0-9·]{1,32}?(?:高级中学|中学|小学|大学|学院|高中|初中|学校|幼儿园|校区)/u)?.[0];
    if (school && !/^(?:面向|搜索|关注|招生|一个|某个|哪所)/u.test(school)) fields.school = school;
  }
  return fields;
}

function parse(text, brief = null) {
  const s = typeof text === 'string' ? text.trim().replace(/[。！!\s]+$/u, '') : '';
  const result = (intent, extra) => ({intent, fields: {}, ...extra});
  if (!s || /[?？]|(?:吗|么|能否|可否)$/u.test(s)) return result('unknown');
  const command = s.replace(/^(?:请|麻烦)?(?:帮我|给我)?\s*/u, '');
  if (/出图|付费生成|生成图片|生图/u.test(command)) return result('unknown');
  if (/^(?:确认交付|交付|定稿|确认定稿|导出海报|交付成品)$/u.test(command)) return result('deliver');
  if (/^(?:确认|确认无误|确认信息|没问题|可以|对|对的|好的?|行|确定|就这样|ok)$/iu.test(command)) return result('confirm');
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
  if (style) return result('style', {style: style[1].toUpperCase(), fields: {style: style[1].toUpperCase()}});
  const fields = extract(s);
  const start = /(?:做|制作|生成|设计|来|需要|想要|新建).*海报|招生(?:直播|海报|宣传)/u.test(s) && !/^(?:不要|不想|别|取消|不用|先不|暂不)/u.test(s);
  if (start && (!brief || /新建|重新做|再做/.test(s))) return result('start', {fields});
  if (Object.keys(fields).length) return result(brief ? 'edit' : 'start', {fields});
  return result('unknown');
}

module.exports = {parse};
