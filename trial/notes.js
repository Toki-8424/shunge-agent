'use strict';

// One closure per conversation. Nothing here is written to a project or shared cache.
const sensitive = /密码|口令|验证码|身份证|身份信息|护照|住址|家庭地址|手机号|电话号码|银行卡|账号|密钥|秘钥|凭据|令牌|token|secret|api[ _-]?key|password|\d{7,}|@/iu;
const role = /主持人?|主讲人?/u;
const listWord = /环节|流程|议程|清单|事项|安排表|待办|列表|列(?:成|为|出)?[两二三四五六七八九十\d]+[项条点]/u;
const deletion = /删|去掉|移除|取消|拿掉|划掉|撤掉|去除|别写|不写|去掉|别列|不要列|不再列|不再写|略去|略过/u;
const query = /谁|哪些|还有啥|剩下|还剩|还留|有什么|哪几|分别是啥|复述|再说|说一遍|报一下|念一下|列一下|回顾|回忆|记得|记了什么|看看|看一下|核对|重复|再报|还在|告诉我|再发|[?？]/u;
const skip = /(?:海报|出图|交付|同步画布|主标题|副标题|改标题|写文案|做张图|设计图|参考图|选风格)/u;
const trim = s => s.trim().replace(/^[“「『《"'：:、，\s]+|[”」』》"'。！!？?，\s]+$/gu, '');

function readList(text) {
  if (!listWord.test(text)) return null;
  const body = text.replace(/(?:请|麻烦)?(?:帮我|给我)?(?:把它们|把这[两三四]项)?(?:列成|列个|列为|整理成|做成|记成|记个|写成|记在|列出|列一下|做个|生成)(?:一?[个份张]|一个)?(?:临时)?(?:清单|列表|待办|流程表|[两二三四五六七八九十\d]+[项条点])(?:里|吧|一下)?/gu, '，')
    .replace(/(?:请|帮我|先)?(?:记住|记下|记一下|记录一下|记一记|记个|记好)/gu,'')
    .replace(/(?:[一二两三四五六七八九十\d]+个)?(?:环节|流程|议程|清单|事项|安排表|待办|列表)(?:分别)?(?:是|有|包括|为|如下)?[\s:：]*/u, '：');
  const at = body.lastIndexOf('：');
  let items = at < 0 ? body : body.slice(at+1);
  if (!trim(items)) items = (at < 0 ? body : body.slice(0, at)).replace(/^.*?(?:直播|活动)(?:有|包括|分为)?/u,'');
  items = items.replace(/^.*?(?:直播|活动)(?:有|包括|分为|的)?/u,'');
  const values = items.split(/[、，,；;。\n+＋]|(?:以及|然后|接着|最后|还有|和|与)|(?=第[一二三四五六七八九十\d]+(?:个|项|环节))/u)
    .map(s => trim(s).replace(/^(?:分别是|分别为|包括|先是|先|再是|再|一是|二是|三是|另?一个是|第[一二三四五六七八九十\d]+(?:个|项|环节)?(?:是|为)?|\d+[.．])[:：\s]*/u,''))
    .filter(s => s && !/^(?:请|帮我|给我|吧|一下|分别|清单|列表|记下来|列出来|列一下|就行|以上|有|是|为)$/u.test(s));
  return values.length >= 2 && values.length <= 12 && values.every(v => v.length <= 60) ? [...new Set(values)] : null;
}

function readRoles(text) {
  const out = {};
  const pair = text.match(/(主持|主讲)人?[、和与，,]?(主持|主讲)人?分别(?:是|为|由)([\p{Script=Han}A-Za-z·]{1,10})[、和与，,]([\p{Script=Han}A-Za-z·]{1,10}?)(?:负责|担任)?$/u);
  if (pair && pair[1] !== pair[2]) return {[pair[1]]:pair[3], [pair[2]]:pair[4]};
  let pending;
  const parts = text.replace(/(?:麻烦|请)?(?:帮我|给我)?(?:先)?(?:记住|记下|记一下|记好|记录一下|更正一下|更正|分工如下|分工是|分工|把|将)/gu, '')
    .split(/[，,；;。\n、]|(?:以及|和|再)(?=主持|主讲)|(?<=[\p{Script=Han}])(?=主持人?(?:是|由|改)|主讲人?(?:是|由|改))/u);
  for (let part of parts) {
    part = trim(part).replace(/^.*?(?:本次|这次|这场|今天的|明天的)?直播(?:的)?(?:由|让|请)?/u, '').replace(/^(?:另外|还有|另外一位|再由|则由)/u,'');
    if (!part || query.test(part) || /不变|不动|不改|别改|不要改|照旧|不换|别换|保持|别动|不用改|不要动|暂定不了|没定|待定|谁|分别|原来|原先|之前|和刚才一样|照常|老样子/.test(part)) continue;
    const first = part.match(/^(?:.*?[:：]|.*?直播(?:的)?|这次|现在|新的)?\s*(主持人?|主讲人?)(.*)$/u);
    const last = part.match(/(?:^|由|让|请|[:：])([\p{Script=Han}·A-Za-z]{1,10}?)(?:来|负责|担任|做|当)?(主持人?|主讲人?)$/u);
    const key = (first?.[1] || last?.[2] || pending)?.slice(0,2);
    if (!key) continue;
    let value = first ? first[2] : last ? last[1].replace(/^(?:由|让|请)/u,'') : part;
    pending = undefined;
    if (/^(?:不是|不要|不用|别用)/u.test(value)) {
      const corrected = value.match(/^(?:不是|不要|不用|别用).+?(?:而是|改成|换成|改为|换为|是|用)(.+)$/u);
      if (!corrected) { pending = key; continue; }
      value = corrected[1];
    }
    value = trim(value.replace(/^.*(?:改成|换成|改为|换为|更正为|换回|改回|调整为|交给|改由|换由)/u,'')
      .replace(/^(?:改|换|是|为|由|让|请|还是|就用|用|而是|应该是|现在是|确定为|叫|[:：])\s*/u,'').replace(/(?:来|负责|担任|吧|哈)$/u,''));
    if (/^[\p{Script=Han}·A-Za-z]{1,12}$/u.test(value) && !/^(?:不|别|先|怎么|什么|哪个|哪位|呢|讲|主讲|主持|和|的|再|要|没有|取消|忘了)/u.test(value)) out[key] = value;
  }
  return out;
}

function createNotes() {
  let items = [], roles = {}, heading = '', last = '';
  function reset() { items = []; roles = {}; heading = last = ''; }
  const showList = () => items.length ? `${heading}清单\n${items.map((item,i) => `${i+1}. ${item}`).join('\n')}` : '当前没有已记录的环节。';
  const showRoles = () => ['主持','主讲'].map(k => `${k}由${roles[k] || '待确认人员'}负责`).join('，') + '。';
  function handle(input) {
    if (typeof input !== 'string') return null;
    const text = input.trim().replace(/[。！!]+$/u,'');
    if (!text || text.length > 1000 || skip.test(text)) return null;
    const isList = listWord.test(text);
    const isRole = role.test(text) || /分工/.test(text);
    const memory = /记住|记好|记下|记一下|记录|分工|暂存|备忘|记一笔|帮我记/.test(text);
    if ((memory || isList || isRole) && sensitive.test(text)) return '临时记录不接收敏感资料，请去掉后再发。';
    if (items.length && deletion.test(text)) {
      const first = text.split(/[，,。；;\n]/).find(p => deletion.test(p));
      if (/(?:别|不|不要|不能|不必|不用)(?:删|去掉|移除|取消|拿掉|划掉|撤掉|去除)|[?？]|能否|可不可以|可以吗/.test(first)) return showList();
      const ordinal = first.match(/第\s*([1-9]\d*|[一二三四五六七八九十])\s*(?:个|项|条|步)/u)?.[1];
      const hits = items.filter(v => first.includes(v));
      const index = ordinal ? (Number(ordinal) || '零一二三四五六七八九十'.indexOf(ordinal))-1 : hits.length === 1 ? items.indexOf(hits[0]) : -1;
      if (index >= 0 && index < items.length) {
        items.splice(index,1); last = 'list';
        return showList();
      }
      if (isList || ordinal || hits.length) return '请指定清单中要删除的一项。\n' + showList();
    }
    const dual = /主持/.test(text) && /主讲/.test(text);
    if (!memory && !isList && !dual && /直播|活动|讲座|开放日|招生|学校|书院|中学|小学|视频号|抖音|扫码|地点|时间|周[一二三四五六日]/.test(text)) return null;
    if (isRole && (dual || memory || Object.keys(roles).length || query.test(text))) {
      const update = readRoles(text.replace(/(?:请|麻烦)?(?:帮我|给我)?(?:列一下|列出|复述|再说一遍|报一下)(?:分工|安排)?/gu,''));
      if (Object.keys(update).length && (!/^(?:谁|请问)|[?？]|(?:吗|呢)$/u.test(text) || memory && dual && !/谁|哪位/.test(text))) {
        Object.assign(roles,update); last = 'roles';
        return showRoles();
      }
      if (query.test(text) || Object.keys(roles).length) return showRoles();
    }
    if (isList && /清单|列表|待办|列出|列一下|列成|列为|整理|记住|记下|记一下|记录|[两二三四五六七八九十\d]个环节/u.test(text)) {
      const next = readList(text);
      if (next) {
        items = next; last = 'list';
        heading = text.match(/([\p{Script=Han}A-Za-z0-9]{1,18}(?:中学|小学|书院|学校|学院|大学)(?:的)?(?:招生)?直播)/u)?.[1]?.replace(/^.*?(?:记一下|记住|记下|给|为|帮我|把)/u,'') || '';
        return showList();
      }
    }
    if (query.test(text) && (isList || last === 'list' && /剩下|还剩|还留|还有哪|还有什么|还有啥|复述|再报|再念|再说一遍|重复一下/.test(text))) return showList();
    if (last === 'roles' && /^(?:请|帮我)?(?:(?:复述|再说|再报|再念|重复)(?:一遍|一下)?|(?:这|那|刚才的?)?两(?:人|位|个老师)(?:分别)?是谁)[？?]?$/u.test(text)) return showRoles();
    return null;
  }
  return {handle, reset};
}

module.exports = {createNotes};
