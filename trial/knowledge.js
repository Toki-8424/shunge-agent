'use strict';

// Sources identify public text. Advice adapts it to school communications.
const social = ['GOV.UK · Social', 'https://brand.design-system.service.gov.uk/typography/social/'];
const campus = ['密苏里大学 · 品牌模板', 'https://brand.missouri.edu/brand-visuals/brand-templates/'];
const event = ['开罗美国大学 · 活动传单', 'https://www.aucegypt.edu/services/editorial-style-guide/poster-template'];
const photo = ['奥古斯塔大学 · 摄影指南', 'https://brand.augusta.edu/photography/'];

function card(id, title, terms, advice, [source, url]) {
  return { id, title, terms: terms.split(' '), advice, source, url };
}

const cards = [
  card('hierarchy', '小屏阅读层级', '手机 小屏 小图 缩略图 层级 主次 重点 阅读 朋友圈 微信 家长群 看不清 字太小 版式 排版 布局 太挤 太乱 高级感',
    '缩到聊天列表里的预览大小，先看能否读出主题，再找时间和下一步。只放大一个主标题，时间地点成组左对齐，长说明移到配文。', social),
  card('live', '直播预告', '直播 开播 开播时间',
    '优先保证开播时间和进入方式清楚，校训可降到署名区。把预告缩到群聊小图大小，确认家长无需放大就知道何时参加。', social),
  card('compare', '方案比较', '甲乙 甲版 乙版 甲方案 乙方案 方案比较 方案对比 两版 哪版 哪一版 哪个好 二选一 ab版 a版 b版',
    '把两版缩到同一投放尺寸，比较哪版更快读出主题、关键时间和下一步。若都清楚，再比品牌一致性与裁切风险。只有描述时按已知差异给条件判断。', social),
  card('event', '校园活动与讲座', '讲座 活动 论坛 工作坊 分享会 邀请函 家长会 沙龙 讲者 嘉宾 通知',
    '先写听众能带走什么，再列讲者和相关身份。把日期、起止时间、校区楼室排在一起，末尾给一个报名或咨询入口。缺项先确认。', event),
  card('admission', '招生与开放日', '招生 开放日 体验课 宣讲 招新 课程 夏令营 冬令营 招募 报名 转化 家长',
    '把适合的年级和能体验的具体活动放在第一屏。下一行写场次和校区，把“预约参观”紧贴入口。名额、截止日只写已确认的信息。', event),
  card('contrast', '配色与对比', '配色 颜色 用色 色彩 色调 色板 对比 反差 撞色 背景色 品牌色 底色 浅底 浅色 白字 深色 红色 蓝色 绿色 黄字 wcag',
    '浅底可保留，白字改深色，必须用白字就局部加深色实底。屏幕普通文字对比度参考 WCAG AA 至少 4.5:1，符合大字定义才用 3:1。照片上取最难读处测。',
    ['W3C · WCAG 2.2 1.4.3', 'https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum']),
  card('type', '标题与字体', '标题 字体 字号 字重 字型 黑体 宋体 书法 选字 多大字 字多大 艺术字 行距 对齐',
    '先用有授权的同一字体试两档字重，标题加粗，说明用常规体。长标题按语义断行，短标题可居中，多行说明靠左。缩小后笔画粘连就减轻字重或换字形。', social),
  card('bilingual', '中英混排', '中英 中文 英文 英语 双语 西文 混排 标点 字距 断行 换行 行首 禁则 基线 孤字',
    '按读者选主语言，译文紧跟原文，共用对齐线。横排时检查英文字母与汉字的视觉高度，英文单词和时间段尽量完整，避免逗号落行首、左括号落行尾。',
    ['W3C · 中文排版需求草案', 'https://www.w3.org/TR/clreq/']),
  card('copy', '文案精简', '文案 长文 精简 简洁 简化 减字 删减 字太多 太长 冗长 压缩 缩短 短句 口号 话术 改写 卖点 信息太多',
    '把“诚邀您莅临参加本次校园开放日活动”收成“校园开放日，欢迎预约”。保留对象、时间地点、必要条件和一个动作，删重复口号，把背景说明放进详情。',
    ['英国国家统计局 · 内容结构', 'https://service-manual.ons.gov.uk/content/writing-for-users/structuring-content']),
  card('crop', '构图裁切与留白', '构图 裁切 裁剪 裁图 方图 正方形 裁成 主体 焦点 留白 空白 图片 照片 摄影 人像 人物 人脸 合影 配图 主视觉 主图 背景图 图文',
    '先圈出要保留的人脸、动作和道具，再套目标比例的框。把字放在主体旁的干净区域，检查边缘是否切到人。方图放不下合影就保留全图，上下补底放字。', photo),
  card('qr', '扫码留白', '二维码 扫码 扫一扫 扫不出 扫不了 扫不上 扫不到 静区 预约码 报名码 群码 收款码 码压字 qr',
    '标准二维码四边各留至少 4 个模块宽的空白，一个模块就是码内最小方格。压字时把码移到独立白底区，说明放在留白外。缺真码先占位，拿到后按最终尺寸和观看距离试扫，核对落地页。',
    ['DENSO WAVE · QR Code', 'https://www.qrcode.com/en/howto/code.html/index.html']),
  card('print', '印刷与出血', '印刷 印前 打印 出血 裁线 裁边 裁切线 物料 喷绘 单页 传单 折页 展架 易拉宝 打样 分辨率 色差 cmyk dpi a4 a3 pdf',
    '先问印厂成品尺寸、出血、色彩和分辨率要求。满版底图延伸到出血边，正文和码退进安全区，折页避开折线，展架避开底座。打样看小字和裁边。',
    ['科罗拉多州立大学 · FastPrint', 'https://fastprint.colostate.edu/bleed-printing-at-fast-print/']),
  card('reference', '参考选择', '参考 案例 灵感 模板 作品 借鉴 模仿 照搬 复刻 风格 behance',
    '先按用途和阅读距离筛选。密苏里大学目录把社交图、传单、展架分开。挑同类案例比较标题顺序和信息量，记录出处，只借方法。未见图不猜画面，公开展示不代表获准复用。', campus),
  card('review', '品牌与风险自审', '风险 自审 审核 自检 检查 校对 审稿 验收 评审 点评 侵权 肖像 隐私 授权 版权 品牌 校徽 标识 标志 安全 未成年 商用 合规 logo',
    '对照原稿核校名、日期、数据和承诺，核实校徽版本、字体许可、学生肖像授权及隐私。缩图读标题，实扫核去向。未见图、缺授权或未实测的项目标待核。', photo),
  card('screen', '多尺寸与校园屏', '场景 渠道 大屏 电子屏 横屏 竖屏 横版 竖版 尺寸 比例 社交 平台 封面 适配 led',
    '社交图可分别试方形、竖幅和横幅，按发布位重排。校园大屏先确认实际比例和停留时间，远看只保留活动名、时间与方向，再到最远观看点试读。', campus),
  card('award', '喜报与表彰', '喜报 获奖 表彰 荣誉 奖状 证书 榜单 成绩',
    '先突出已核实的奖项全名和级别，再放获奖对象与授予单位。多人按奖项分组，长名单另页列出。公开姓名和照片前确认授权范围。', campus),
  card('research', '学术成果展板', '科研 学术 研究 展板 科普 成果展 课题',
    '把核心发现写成一句标题，下方用一张带单位和来源的图支撑结论。近读区再列方法、样本与局限，避免把论文整页缩印。', campus),
  card('sign', '现场导视', '导视 指路 路牌 指引 签到处 导引 标牌',
    '在岔路前先给目的地和方向箭头，到达处重复相同名称。按来宾步行路线逐段试走，检查遮挡和反向来客能否看懂。', campus),
];

const broadTerms = new Set(['活动', '家长群', '家长', '报名', '排版', '留白', '图片', '对齐', '尺寸', '参考', '案例']);
const scenes = new Set(['event', 'admission', 'screen', 'award', 'research', 'sign']);

function searchDesign(query, limit = 3) {
  if (typeof query !== 'string' || !Number.isFinite(limit) || limit < 1) return [];
  const text = query.normalize('NFKC').toLowerCase().replace(/\s+/g, '');
  // Broad formats should never outrank a specific production question.
  const hasQR = cards.find(item => item.id === 'qr').terms.some(term => text.includes(term));
  return cards.map(({ terms, ...item }) => {
    let score = 0;
    for (const term of terms) {
      if (!text.includes(term)) continue;
      if (term === '留白' && hasQR) continue;
      if (term === '家长' && /家长[会群]/.test(text)) continue;
      if (term === '对比' && text.includes('方案对比') && !text.includes('对比度')) continue;
      score += broadTerms.has(term) ? 2 : scenes.has(item.id) ? 4 : 6;
    }
    if (!score && text.includes('海报') && item.id === 'hierarchy') score = 1;
    return { item, score };
  }).filter(row => row.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit).map(row => row.item);
}

function designContext(query, limit = 3) {
  return searchDesign(query, limit).map(({ title, advice, source, url }) =>
    `${title}：${advice}（${source} ${url}）`).join('\n');
}

module.exports = { searchDesign, designContext };
