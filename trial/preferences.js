'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { randomBytes } = require('node:crypto');

const labels = { color: '颜色', font: '字体', titleSize: '标题字号', spacing: '留白', logo: '校徽位置', ending: '邀请结尾', style: '风格' };
const categories = {
  招生: /招生|招新/, 开放日: /开放日/, 家长会: /家长会|家长学校/, 运动会: /运动会|体育节|体育赛/,
  毕业: /毕业/, 开学: /开学|迎新/, 讲座: /讲座|讲堂|分享会/, 直播: /直播/, 教研: /教研|培训|公开课/,
  艺术节: /艺术节|文艺汇演/, 科技节: /科技节|科创节/, 晚会: /晚会|演出/, 研学: /研学|春游|秋游/,
  节日: /节日|节庆|春节|元旦|中秋|国庆|教师节/, 邀请: /邀请|邀约|请柬/, 通知: /通知|公告/
};
const colors = '靛蓝 深蓝 青绿 墨绿 藏蓝 天蓝 海蓝 湖蓝 浅蓝 宝蓝 海军蓝 雾霾蓝 孔雀蓝 青蓝 蓝绿 藏青 暖黄 橙黄 米白 乳白 暖白 深红 砖红 酒红 中国红 正红 橙红 珊瑚红 玫红 粉红 浅绿 草绿 翠绿 薄荷绿 森林绿 浅紫 深紫 淡紫 深灰 浅灰 金黄 蓝 绿 青 红 橙 黄 白 黑 紫 粉 金 灰'.split(' ');
const fonts = '思源黑体 思源宋体 微软雅黑 苹方 阿里巴巴普惠体 黑体 宋体 楷体 仿宋 圆体 隶书 手写体 无衬线体 衬线体'.split(' ');
const logoPositions = ['左上角', '右上角', '左下角', '右下角', '顶部居中', '底部居中', '居中'];
const sensitive = /密码|口令|验证码|密钥|凭据|授权|通行证|秘钥|身份证|住址|手机号|电话|微信号|邮箱|账号|真实姓名|姓名|人名|校名|学校名|联系人|学校叫|我叫|我是|老师叫|同学叫|https?:|www\.|@|token|secret|api[ _-]?key|cookie|\d{6,}/i;
const temporary = /这(?:一)?(?:次|张|回|份|版|个活动)|本次|本张|本版|临时|仅此次|只这次|今天先|这单/;
const forgetAction = /忘记|忘掉|忘了|删除|移除|清除|清空|别再记|不再记/;
const questionPattern = /[?？]|吗[。！!]*$|么$|会不会|能不能|是否|如何|怎么|哪种|放哪|什么|哪些|多少|合适不合适|好不好/;
const cancelOnce = /(?:不用|不再用|不要用|撤销|取消|撤回|不想用|不需要)/;
const otherOwner = /别人|他人|其他人|其它人|其他用户|其他老师|另一个|另一位|隔壁|同事|对方|他们|她们|他的|她的|不是我|不是本人|非本人|不属于我|不属于本人|他校|别的|代替|(?:老师|校长|同学|主任|先生|女士|用户)的/;
const contentEdit = /(?:标题|副标题|文案|正文|内容|引文|文字|海报|台词|例句|例子|示例|备注|标语|原话)\s*(?:[:：]|写|用|为|是|改|换|设)|[“”「」『』"\n]/;
const production = /(?:做|出|生成|设计|制作|画|来|写|排).{0,18}(?:海报|邀请函|邀请信|通知|封面|传单|展板|推文|物料|宣传图)|(?:做|出|画|来)(?:一|个|张|份|幅|套)/;
const persistent = /记住|记一下|记下来|记下|存为偏好|保存偏好|以后|今后|往后|长期偏好|默认|习惯用|更新偏好|修改偏好|调整偏好|偏好.{0,8}改|(?:纠正|更正|改成|改为).{0,10}(?:偏好|记忆)/;
const refusal = '只支持安全的设计偏好，不记录身份、凭据、授权或完整对话。';
const choices = { font: fonts, spacing: ['宽松', '适中', '紧凑'], logo: logoPositions, style: ['A', 'B', 'C'] };

// Only a short invitation formula can be quoted. Never persist arbitrary free text.
function safeEnding(value) {
  return typeof value === 'string' && value.length <= 26 &&
    /^(?:(?:让我们|我们|诚挚|真诚|衷心|热忱|热烈|恭候|诚邀|敬邀|欢迎|期待|盼望|敬请|恳请|特邀|静候|诚候|恭请|邀请|诚请|您|你|各位|家长|朋友|老师|同学|的|们|拨冗|莅临|光临|出席|到来|参与|参加|赴约|指导|相见|相聚|相约|相会|共赴|共襄|盛会|美好|未来|校园|现场|云端|线上|直播间|直播|到时|等您|见面|再见|见|届时|如约|携手|同行|与|在|不见不散|不负美好|共话成长|一起成长|共同见证|，|、))+[！!。]?$/u.test(value) && /见|等您|莅临|光临|出席|到来|参与|参加|赴约|指导|相见|相聚|相约|相会|共赴|共襄|不见不散|同行|共话成长|一起成长|共同见证/.test(value);
}

function allowed(key, value) {
  if (key === 'titleSize') return Number.isInteger(value) && value >= 16 && value <= 180;
  if (key === 'ending') return safeEnding(value);
  if (key === 'color') return typeof value === 'string' && colors.includes(value.replace(/色$/, ''));
  return Object.hasOwn(choices, key) && choices[key].includes(value);
}

function parse(text) {
  const fields = {};
  const clean = text.replace(/[“「『"‘][^”」』"’]*[”」』"’]/gu, '');
  const right = clean.replace(/不是.+?(?:而是|才是|是)/, '').split(/改成|改为|换成|换为|而是|才是/).at(-1);
  const positive = right.replace(/(?:不要|不用|别用|不是|不喜欢|不再用|避免)[^，。；,、]+/g, '');
  const color = positive.match(new RegExp(colors.map(name => name.length === 1 ? `${name}色` : `${name}色?`).join('|'), 'g'))?.at(-1);
  if (color) fields.color = color;
  const font = positive.match(new RegExp(fonts.join('|'), 'g'))?.at(-1);
  if (font) fields.font = font;
  if (/标题|字号|字大|大字/.test(clean)) {
    const size = positive.match(/(?:标题|字号)\D{0,8}(\d{2,3})(?!\d)/)?.[1] ?? positive.match(/^\s*(\d{2,3})(?!\d)/)?.[1];
    if (size && allowed('titleSize', Number(size))) fields.titleSize = Number(size);
    else if (/标题.{0,5}(?:大一?点|大些|偏大|大号|加大)|字大|大字/.test(positive)) fields.titleSize = 112;
    else if (/标题.{0,5}(?:小一?点|小些|偏小|小号|缩小)/.test(positive)) fields.titleSize = 72;
  }
  if (/留.{0,3}白|空白|间距|疏密|排版/.test(clean)) {
    if (/宽松|疏朗|多.{0,3}留.{0,3}白|留白.{0,4}(?:多|大|足|宽)|简洁|松一点|大面积留白/.test(positive)) fields.spacing = '宽松';
    else if (/紧凑|少.{0,3}留白|留白.{0,4}(?:少|小)|减少留白/.test(positive)) fields.spacing = '紧凑';
    else if (/适中|正常/.test(positive)) fields.spacing = '适中';
  }
  if (/校徽|徽标|logo/i.test(clean)) {
    const position = positive.match(/[左右][上下]角?|[顶底]部居中|居中/)?.[0];
    if (position) fields.logo = position.length === 2 && position !== '居中' ? `${position}角` : position;
    if (temporary.test(text) && /(?:不放|不加|不要|不用|不显示|去掉|隐藏|取消|不带|不摆|不印).{0,3}(?:校徽|徽标|logo)|(?:校徽|徽标|logo).{0,3}(?:不放|不加|不要|不用|不显示|去掉|隐藏|取消)/i.test(text)) fields.logo = '不放';
  }
  const style = positive.match(/(?:风格|方案|款式)\s*([ABC])|([ABC])\s*(?:风格|方案|款式)/i);
  if (style) fields.style = (style[1] || style[2]).toUpperCase();
  if (/结尾|结束语|落款|收尾|尾句|最后一句/.test(text)) {
    const quote = text.match(/[“「『"‘]([^”」』"’]+)[”」』"’]/u)?.[1];
    if (!safeEnding(quote)) return null;
    fields.ending = quote;
  }
  return fields;
}

function store(root) {
  let memory = {};
  if (root == null) return { read: () => structuredClone(memory), write: rows => { memory = rows; } };
  if (typeof root !== 'string' || !root.trim()) throw new Error('个人目录无效');
  const base = path.resolve(root);
  fs.mkdirSync(base, { recursive: true, mode: 0o700 });
  const original = fs.lstatSync(base);
  if (!original.isDirectory()) throw new Error('个人目录无效');
  const file = path.join(base, '.preferences.json');
  function verify() {
    const now = fs.lstatSync(base);
    if (!now.isDirectory() || now.ino !== original.ino || now.dev !== original.dev) throw new Error('个人目录已变更');
    const info = fs.lstatSync(file, { throwIfNoEntry: false });
    if (info && (!info.isFile() || info.nlink !== 1 || info.size > 32768)) throw new Error('偏好文件无效');
    return info;
  }
  function read() {
    if (!verify()) return {};
    const fd = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW);
    let rows;
    try { rows = JSON.parse(fs.readFileSync(fd, 'utf8')); } finally { fs.closeSync(fd); }
    const record = obj => obj && typeof obj === 'object' && !Array.isArray(obj);
    if (!record(rows) || !Object.entries(rows).every(([group, data]) => (group === '通用' || Object.hasOwn(categories, group)) &&
      record(data) && Object.entries(data).every(([key, value]) => allowed(key, value)))) throw new Error('偏好文件格式无效');
    return rows;
  }
  function write(rows) {
    verify();
    const temp = `${file}.${randomBytes(8).toString('hex')}`;
    const fd = fs.openSync(temp, 'wx', 0o600);
    try {
      try { fs.writeFileSync(fd, JSON.stringify(rows)); } finally { fs.closeSync(fd); }
      fs.renameSync(temp, file);
    } catch (err) {
      fs.rmSync(temp, { force: true });
      throw err;
    }
  }
  return { read, write };
}

function groups(text) {
  const plain = text.replace(/[“「『"‘][^”」』"’]*[”」』"’]/gu, '');
  return Object.keys(categories).filter(key => categories[key].test(plain));
}
function describe(data) {
  return Object.entries(data).map(([key, value]) => {
    if (key === 'titleSize' && value === 112) return '标题用大字（建议字号 112）';
    if (key === 'logo' && value === '不放') return '不放校徽';
    return `${labels[key]}${value}`;
  }).join('、');
}
function selected(text) {
  return Object.entries({ color: /色|蓝|绿|红|黄|靛|紫|灰/, font: /字体|字型|黑体|宋体|楷体/,
    titleSize: /字号|标题/, spacing: /留白|间距|空白/, logo: /校徽|徽标|logo/i, ending: /结尾|结束语|尾句|收尾|落款/, style: /风格|方案/ })
    .filter(([, pattern]) => pattern.test(text)).map(([key]) => key);
}

function createPreferences(root) {
  const saved = store(root);
  let once = {};
  let beforeOnce = null;
  let confirmUntil = 0;
  function reset() { once = {}; beforeOnce = null; confirmUntil = 0; }
  function current(text = '') {
    const rows = saved.read();
    const result = { ...rows.通用 };
    for (const group of groups(text).reverse()) Object.assign(result, rows[group]);
    Object.assign(result, once);
    if (temporary.test(text) && !sensitive.test(text) && !questionPattern.test(text)) Object.assign(result, parse(text));
    if (!categories.邀请.test(text)) delete result.ending;
    return result;
  }
  function intercept(input) {
    const pending = confirmUntil > Date.now();
    confirmUntil = 0;
    const previous = beforeOnce;
    beforeOnce = null;
    if (previous && input === '撤回') {
      once = previous;
      return '已撤回刚才的临时偏好，长期偏好不变。';
    }
    if (!pending) return null;
    if (input === '确认清空偏好') {
      saved.read();
      saved.write({});
      reset();
      return '已清空所有设计偏好。';
    }
    return input === '取消' ? '已取消，偏好保留。' : null;
  }
  function handle(input) {
    const reply = intercept(input);
    if (reply !== null) return reply;
    if (typeof input !== 'string' || !input.trim()) return null;
    const text = input.trim().replace(/[。！!？?]+$/, '');
    if (text === '确认清空偏好') return '尚未申请清空偏好。';
    if (otherOwner.test(text.replace(/\s+/g, '')) && (/偏好|习惯|喜欢|记忆/.test(text) || persistent.test(text) || forgetAction.test(text))) return '只能查看和修改你本人的设计偏好。';
    if (/主持|主讲|讲师|分工|环节清单/.test(text) && !/偏好/.test(text)) return null;
    const question = questionPattern.test(input);
    const forget = forgetAction.test(text);
    const target = forget ? text.split(/[,，。；;]|保留|但/)[0] : text;
    if (forget && (contentEdit.test(text) || /这次|本次|临时/.test(text))) return null;
    if (/删除|移除|清除|清空/.test(text) && !/偏好|记忆|习惯/.test(target)) return null;
    if (forget && (question || /别忘|不|别删|别清|请勿|禁止|假如|如果|我忘了|你忘了|以外|之外|除了|除外|只保留|并非|勿删|希望保留/.test(text.replace('不再记', '')))) return '没有删除任何偏好。';
    if (/^(?:请|帮我|把|将|我的|个人|设计|所有|全部|一键|都|的|长期|已记住|偏好|清空|清除|删除|忘记|忘掉|忘了|重置)+$/.test(text) && /偏好/.test(text) && /清空|清除|删除|忘记|忘掉|忘了|重置/.test(text)) {
      confirmUntil = Date.now() + 60000;
      return '要清空所有设计偏好吗？请在一分钟内回复“确认清空偏好”，或回复“取消”。';
    }
    const query = /(?:查看|查询|看看|显示|列出|告诉我|有哪些|有什么|是什么|还记得|记了|记得|记住了).*(?:偏好|喜欢|习惯|主色|颜色|字体|校徽|字号|留白|结尾)|^(?:我的|查看)?(?:设计)?偏好(?:设置|列表)?$|你(?:都)?记住了什么|各定的|分别定的|标题习惯$/.test(text) ||
      (question && /偏好|习惯|喜欢|默认|平常|下回|长期|记住|记得|主色|校徽|字号|颜色|字体|留白|结尾/.test(text));
    const group = groups(target)[0] || (/结尾|结束语|尾句|收尾/.test(target) ? '邀请' : '通用');
    if ((persistent.test(text) || forget || query) && sensitive.test(text)) return refusal;
    if (/别记|不要记|不用记|无需记|不记住|不保存/.test(text) && !temporary.test(text)) return '好的，这句话不会写入长期偏好。';
    if (forget && (selected(text).length || /偏好/.test(text))) {
      const subject = target.replace(forgetAction, '').replace(/(?:请|帮我|麻烦|将|把|我的|本人|自己|个人|通用|默认|长期|设计|之前|以前|已记住|记住|设置|偏好|习惯|记忆|的|那条|这一项|这一条|了|掉|吧|、|和|与|\s)/g, '');
      const keyText = Object.values(categories).reduce((value, category) => value.replace(category, ''), subject);
      if (keyText && !/^(?:配色|颜色|主色调?|色彩|字体|字型|主标题|标题|字号|留白|间距|校徽|位置|标志|徽标|logo|结尾|结束语|尾句|收尾|落款|风格|方案|固定|大小|海报|活动|函)+$/i.test(keyText) && !colors.includes(keyText.replace(/色$/, ''))) return '请明确要忘记的偏好，例如“忘记颜色偏好”。';
      const rows = saved.read();
      const keys = selected(target);
      if (!forgetAction.test(target) || (!keys.length && (group === '通用' || !/偏好/.test(target)))) return '请说明想忘记哪一项，例如“忘记字体偏好”。';
      const data = rows[group] || {};
      const remove = keys.length ? keys : Object.keys(data);
      const removed = remove.filter(key => Object.hasOwn(data, key));
      if (!removed.length) return `没有匹配的${group}偏好。`;
      for (const key of removed) delete data[key];
      if (!Object.keys(data).length) delete rows[group];
      saved.write(rows);
      return `已忘记${group}的${removed.map(key => labels[key]).join('、')}。`;
    }
    if (query) {
      const rows = saved.read();
      const keys = selected(text);
      const wanted = groups(text);
      const entries = wanted.length ? wanted.map(name => [name, { ...rows.通用, ...rows[name] }]) : Object.entries(rows);
      const lines = entries
        .map(([key, data]) => [key, Object.fromEntries(Object.entries(data).filter(([field]) => !keys.length || keys.includes(field)))])
        .filter(([, data]) => Object.keys(data).length)
        .map(([key, data]) => `${key} · ${describe(data)}`);
      return lines.join('\n') || '还没有记录设计偏好。';
    }
    const temp = temporary.test(text);
    if (question) return null;
    if (!temp && !persistent.test(text)) return null;
    if (sensitive.test(text)) return temp && !persistent.test(text) ? null : refusal;
    if (temp && cancelOnce.test(text) && !/校徽|徽标|logo|改成|换成|改用/i.test(text)) {
      const keys = selected(text);
      if (!keys.length && !/临时偏好/.test(text)) return null;
      beforeOnce = { ...once };
      for (const key of keys.length ? keys : Object.keys(once)) delete once[key];
      return '已撤销对应临时偏好，长期偏好不变。';
    }
    const values = parse(text);
    if (!values) return temp && production.test(text) ? null : '邀请结尾只接受加引号的简短礼貌用语，例如“期待您的到来！”。';
    if (!Object.keys(values).length) return temp || production.test(text) || /记一下|记下来|记下/.test(text) ? null : '请指定设计偏好，例如“记住以后用靛蓝色”。';
    if (temp) {
      beforeOnce = { ...once };
      Object.assign(once, values);
      return production.test(text) ? null : `仅本次使用${describe(values)}，长期偏好不变。`;
    }
    const rows = saved.read();
    const parts = text.split(/[，,；;]/).map(part => [groups(part)[0], parse(part)]);
    if (parts.length > 1 && parts.every(([name, data]) => name && data && Object.keys(data).length)) {
      for (const [name, data] of parts) rows[name] = { ...rows[name], ...data };
      saved.write(rows);
      return parts.map(([name, data]) => `已记住${name}偏好，${describe(data)}。`).join('\n');
    }
    rows[group] = { ...rows[group], ...values };
    saved.write(rows);
    return `已记住${group}偏好，${describe(values)}。`;
  }
  return { handle, current, reset, intercept };
}

module.exports = { createPreferences };
