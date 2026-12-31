'use strict';

const { styles, getStyle, recommendStyles } = require('./style-catalog');
const preset = id => styles.some(style => style.id === id);
const known = id => id === 'free' || preset(id);
const label = id => id === 'free' ? '自由创作' : getStyle(id).name;
const task = /海报|展板|邀请函|宣传单|宣传图|宣传物料|封面|长图|横幅|易拉宝|通知单|喜报|招贴|宣传页|主视觉|背景板|手抄报|展架|单页|招生简章/;
const create = /做|画|设计|制作|创作|生成|来[一张个份幅]|出[一张个份幅图稿]|需要|想要/;
const elsewhere = /找[找一下几张些]|搜索|搜[一几张些]|参考图|素材|图库|画布|编辑器|审稿|项目列表|切换项目|打开项目|查版本|导出|下载|发布(?!会)|授权|付费|生图额度|智能对话|为什么|怎么做|如何设计|(?:刚才|上次)(?:那个|用的|选的)(?:项目|图|文件|链接|版本)/;

function decideStyle({ text, session, preferences, hasDocument = false } = {}) {
  if (typeof text !== 'string') return null;
  const raw = text.trim();
  const t = raw.replace(/\s+/g, '').replace(/[。！!，,吧啦呀啊]+$/, '');
  if (!t || elsewhere.test(t) || /^(?:请|帮我|帮忙|给我)*(?:找|搜|查询)|(?:找|搜).*参考/.test(t)) return null;
  // Text inside a requested copy edit can itself be the name of a style.
  if (/(?:标题|文案|文字|日期|校名|时间|地点).{0,5}(?:改为|换为|改成|换成|写成|改一下|替换为)|只(?:把|改|换|调整).{0,5}(?:标题|文案|文字|日期|校名|时间|地点)/.test(t)) return null;

  const s = { ...session }, p = { ...preferences };
  const result = (action, reply, extra) => ({ action, reply, session: s, preferences: p, ...extra });
  const clarify = reply => result('clarify', reply);
  const current = known(s.styleId) ? s.styleId : undefined;
  const last = known(p.lastStyleId) ? p.lastStyleId : undefined;
  const order = Array.isArray(s.options) ? s.options.filter(preset) : [];
  const pending = !!s.pending;
  const topic = task.test(t) && (create.test(t) || (!/改|删|调|换|发我|撤销|看|搜|找|取消/.test(t) && /^(?:[\p{Script=Han}a-zA-Z0-9]{0,20})(?:海报|邀请函|展板|宣传单|喜报)$/u.test(t)));
  const newTask = topic && !/这[张份版个]|原稿|现有|只改|保留内容|不变|不动|改成|换成/.test(t);
  const newProject = !hasDocument || newTask || (pending && !!s.newProject);
  const brief = newTask ? raw : s.brief || '';
  const ranked = () => recommendStyles(brief || raw, p);
  const named = styles.filter(style => [style.id, style.name, ...(style.aliases || [])].some(alias =>
    alias && (alias === style.id ? new RegExp(`(?<![a-z0-9])${alias}(?![a-z0-9])`, 'i').test(t) : t.includes(alias))));
  const index = t.match(/(?:第([一二两三四五六七八九\d]+)(?:个|款|种|套|号|版|张)?|([一二三123])号)/);
  const bare = t.match(/^(?:就|请)?(?:选|用|要|来)?([一二三123])(?:款|号)?$/);
  const number = index?.[1] || index?.[2] || bare?.[1];
  const n = Number(number) || '零一二三四五六七八九'.indexOf(number === '两' ? '二' : number);
  const styleIntent = /风格|预设|样式|模板|版式|感觉/.test(t);
  const selection = /^(?:保留内容[，,]?|内容不变[，,]?)?(?:就|请|我|帮我|给我|还是|那|先|想|按|用|选|要|来|换|试|改|做|照|喜欢|不喜欢|不要|不想|别用|更|最|挺|很|比较|觉得){0,8}(?:成|看|一下|到)?第?[一二两三四五六七八九\d]+(?:个|款|号|种|套|版)?(?:的|做|出稿|就行|就好|试试|看看|好看|不错|挺好|更好|很好|太花了|吧)?(?:[，,].*)?$/.test(t);
  const evaluation = /第[一二两三123](?:个|款|种|套|版)[，,]?(?:太|有点|有些)(?:暗|亮|花|乱|挤)了?$/;
  const adjust = /(?:再|更|稍微|调|调得|改得|想要)(?:亮|暗|明亮|鲜亮|清爽)(?:一?点|些|一点儿)?$/;
  const localElement = /第[一二两三四五六七八九十\d]+(?:行|段|页|列|条|次|届|期|班|年级|个字|个标题|张图)/;
  const ordinal = !!number && (styleIntent || (order.length && (bare || selection || evaluation.test(t) || adjust.test(t)))) && !localElement.test(t);
  const negative = /不喜欢|不满意|不合适|不好看|太花|太暗|太亮|太乱|太挤|不太喜欢|以后别用|以后不要|不想再用/.test(t) || evaluation.test(t);
  const positive = /喜欢|满意|好看|不错|很棒|挺好|更好|以后.*用|记住.*(?:风格|款|这个)|偏爱|首选/.test(t);
  const feedback = (positive || negative) && (styleIntent || named.length || ordinal || /^(?:我|很|真|挺|比较|更|很是|非常|这[个款版种张]|刚才那个|就|最)*(?:不太喜欢|不喜欢|喜欢|不满意|满意|好看|不好看|不错|挺好|太花了|太暗了|太乱了)(?:这[个款版种张])?$/.test(t));
  const free = /自由创作|自由发挥|不[想要用套].{0,3}(?:预设|模板)|别[用套].{0,3}(?:预设|模板)|不用风格|跳过预设/.test(t);
  const change = /换(?:一个|个|一种|种|套|一套|一下|一款|款|别的|其他)?(?:风格|感觉|样式|模板|预设|版式)|来点不一样的/.test(t) || ((pending || current) && /^(?:再)?换(?:一个|个|一种|一款|一套)$/.test(t));
  const auto = /(?:你|替我|帮我|你来|你帮我|你替我)(?:来)?(?:选|挑|决定|定夺|做主)|听你的|你看着办|按你推荐的|就用推荐的/.test(t);
  const previous = /^(?:用|和|按)?上次$|上次(?:用的|选的|那个|那种|的风格|一样|那款|那套)/.test(t);
  const recent = /刚才(?:那个|那种|那款|选的|用的|的风格)|^(?:就|用|选|按|还是)*(?:这款|这一个|这一款|这一种|某个|这个|那个)(?:风格|模板|预设)?$/.test(t);
  const keep = /(?:沿用|保持|保留|继续用|还是用|不要换|别换).{0,4}(?:风格|样式|模板|预设)|(?:风格|预设|样式)(?:保持)?(?:不变|不要变|别动|不动|不改)/.test(t);
  const browse = /(?:看|有|展示|推荐|介绍|选|挑|哪些|几种|几款|什么).{0,16}(?:风格|模板|预设|样式)|(?:风格|模板|预设|样式)(?:有|列表|推荐|有哪些|看看|选择)|^(?:风格|预设|模板)$/.test(t);

  function show(options, unsolicited = false) {
    Object.assign(s, { options: [...options], pending: true, brief, newProject });
    delete s.adjustment;
    delete s.awaitingBrief;
    const list = options.map((id, i) => `${i + 1}. ${label(id)}　${getStyle(id).summary}`).join('\n');
    const first = getStyle(options[0]);
    const hit = first.keywords.find(word => brief.includes(word));
    const reason = hit ? `这次是${hit}主题，` : '';
    return result('show', `${reason}我推荐「${first.name}」。\n${list}\n可以说“第二个”“替我选”，也可以说“自由创作”。`, { options, unsolicited });
  }
  function apply(id, content = brief) {
    if (!known(id)) return clarify('你指的是哪一款？可以说风格名，或说“看看风格”。');
    if (newProject && !content) {
      Object.assign(s, { awaitingBrief: id, pending: true, newProject: true });
      return clarify(`选好了「${label(id)}」。这次想做什么主题？`);
    }
    Object.assign(s, { styleId: id, pending: false, brief: content });
    delete s.adjustment;
    delete s.newProject;
    delete s.awaitingBrief;
    p.lastStyleId = id;
    return result('apply', newProject ? `用「${label(id)}」来做。` : `保留原稿内容，换成「${label(id)}」。`, { styleId: id, brief: content, newProject });
  }

  if (pending && /^(?:算了|取消|先不做了?|先不选了?|不做了|停|不要做了|都不(?:要|用|喜欢|选|合适)|全都不要|不用了|不要|不选|别推荐了)$/.test(t)) {
    for (const key of ['pending', 'options', 'awaitingBrief', 'newProject', 'brief', 'adjustment']) delete s[key];
    return result('feedback', '好，先停在这里。');
  }
  // A reference identifies a candidate. It is not permission to change a draft.
  const mentions = t.match(/第[一二两三四五六七八九\d]+(?:个|款|种|套|版)|[一二三123]号(?:风格|预设|模板)/g) || [];
  const choiceIntent = ordinal || named.length || auto || recent || previous || change || free || ((order.length || styleIntent) && mentions.length);
  // Reported speech and objections can contain an otherwise complete command.
  const objection = /谁|哪有|何时|何曾|凭什么|什么时候|擅自|自作主张|越俎代庖|不是|不该|不曾|并非|没让|没叫|没要|未让|未授权|未经|从没|从未/;
  if (choiceIntent && objection.test(t)) return result('feedback', '好，由你来选，我先不改动。');
  if (choiceIntent && (named.length + mentions.length > 1 || /区别|有什么不同|哪[个种款]更|比较一下|对比/.test(t))) {
    return clarify('还没替你选。请告诉我最终想用哪一款。');
  }
  if (choiceIntent && /有没有|是不是|能不能|要不要|能否|可不可以|行不行|怎么|好不好|合适不|如何|什么|哪里|哪种|哪个|哪款|想知道|介绍一下|叫啥|[？?]|[吗呢么]$/.test(t)) {
    return clarify('还没改动。确定要用时，可以说“就用第二个”或直接说风格名。');
  }
  const veto = /不考虑|不需要|不想要|不想用|(?:别|不用|不要|不想|不能|不许|不可|不准|暂不|先不|不再|不愿|拒绝).{0,6}(?:选|挑|改成|换|上次|刚才|自由|替我|帮我|出稿|出图|画|做)|不选|不换|不画|不做|不出稿|不出图/;
  if (choiceIntent && (veto.test(t) || /(?:没|没有|没说|并未|未曾).{0,6}(?:让|叫|请|要|同意|授权|选|换|改|挑)/.test(t))) {
    return result('feedback', '好，先不选，也不改稿。');
  }
  if ((recent || previous) && /调亮|调暗|放大|缩小|改字|颜色|字号|间距/.test(t)) return null;
  if (keep && !newTask) {
    if (/改|调|移|放大|缩小|换|加上|删/.test(t.replace(/不改|不要换|别换/g, ''))) return null;
    return result('feedback', hasDocument ? '好，保留当前风格。' : '好，暂时不换风格。');
  }
  if (free && preset(s.adjustment?.id) && !newTask) {
    const reference = getStyle(s.adjustment.id);
    return apply('free', [brief, `参考「${reference.name}」的感觉。${reference.summary}`, s.adjustment.request].filter(Boolean).join('\n'));
  }
  if (free) return apply('free');
  if (s.adjustment && /^(?:就)?按原样(?:做)?$/.test(t)) return apply(s.adjustment.id);
  if (/某个|某种/.test(t) && (pending || styleIntent) && !named.length && !number) return clarify('想用哪一款？可以说风格名，或说“替我选”。');
  if (ordinal && !order[n - 1]) return clarify('你想用哪一款？请说展示过的编号或风格名。');
  const selected = named[0]?.id || (ordinal ? order[n - 1] : undefined);
  if (selected && adjust.test(t)) {
    s.adjustment = { id: selected, request: raw };
    return clarify(`你选的是「${label(selected)}」，希望“${t.match(adjust)[0]}”。预设的配色固定，要按原样做，还是改用自由创作？`);
  }
  if (pending && order.length > 1 && !selected && !s.awaitingBrief && recent && !previous) {
    return clarify('刚才展示了几款，你指的是第几个？');
  }
  if (feedback && !newTask) {
    const id = selected || (previous ? last : pending ? s.awaitingBrief || order[0] : current);
    if (!id) return styleIntent ? clarify('你评价的是哪一种风格？') : null;
    const score = Number(p.scores?.[id]) || 0;
    p.scores = { ...p.scores, [id]: Math.max(-5, Math.min(5, score + (negative ? -1 : 1))) };
    if (selected && !negative && /就按|就用|就选|开始做|出稿/.test(t)) return apply(selected);
    if (!change) return result('feedback', `以后${negative ? '少' : '优先'}推荐「${label(id)}」。`, { styleId: id });
  }
  if (selected && /不要|别用|不用|不选/.test(t)) return show(ranked().filter(id => id !== selected));
  if (selected && (!feedback || newTask)) {
    const details = pending && newProject && !newTask && raw.match(/[，,]\s*(.+)$/s)?.[1];
    return apply(selected, details ? [brief, details].filter(Boolean).join('\n') : brief);
  }
  if (/不要这个风格|不想用这个风格|不用这款/.test(t)) return show(ranked().filter(id => id !== (pending ? order[0] : current)));
  if (previous) return last ? apply(last) : clarify('还没有上次使用的风格。要看看可选风格吗？');
  if (recent && (pending || styleIntent || /刚才|某个/.test(t))) return apply(s.awaitingBrief || (pending ? order[0] : current));
  if (keep && newTask) return apply(current || last);
  if (change) {
    const old = pending ? order[0] : current;
    const choices = ranked().filter(id => id !== old);
    if (hasDocument && !pending) return apply(choices[0]);
    return show(preset(old) ? [...choices, old] : choices);
  }
  if (auto && (topic || styleIntent || pending || current || /^(?:替我选|帮我选|你选|你来选)$/.test(t))) {
    const direct = /(?:^|[，,。！!])(?:顺哥|请|那|就|还是|麻烦|这次|这个|直接|先|想让|我想让|由|让){0,5}(?:你|替我|帮我|听你的|按你推荐的|就用推荐的)/;
    if (!direct.test(t) && !newTask) return clarify('要我替你选一款吗？');
    return apply(pending && !newTask ? order[0] || ranked()[0] : ranked()[0]);
  }
  if (browse) return show(ranked());
  if (known(s.awaitingBrief) && (topic || /^(?:主题|标题|内容|做|画|关于)|开放日|运动会|读书节|家长会|招生|毕业季/.test(t))) return apply(s.awaitingBrief, raw);
  if (newTask) return show(ranked(), true);
  return null;
}

module.exports = { decideStyle };
