'use strict';

function freeze(value) {
  if (value && typeof value === 'object') {
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
  return value;
}


const styles = freeze([
  {
    id:'s1', name:'海天光弧', summary:'蓝天与海面之间，一道白色细弧落在水光上。适合开放日和发布会主画面。',
    aliases:['海天光弧风','海天一线','海天弧光','海面光弧','发布会风格一'],
    keywords:['开放日','发布会','开屏','海天','海面','水面','水纹','光弧','天空','清透','明亮','成长','希望','启航','迎新','毕业季','开学'],
    palette:{background:'#052995',primary:'#0056EC',secondary:'#439EFF',accent:'#BCEAFF',text:'#FFFFFF'},
    layout:{anchor:'左上标题，视线沿弧线移向地平线，底部独立放时间等会务信息',portrait:'上部留题，下部延长水面，避免拉伸原有弧度'},
    typography:{title:'白色粗无衬线，短句优先，左对齐',detail:'副题降低字重，会务行统一对齐，置于暗蓝区'},
    decoration:{main:'单一白色光弧',support:'海平线柔光、局部落点与疏密不同的水平反射短线'},
    rules:[
      '上深下浅的蓝天在画面中下部汇入亮色海平线，下方水面重新渐深。',
      '只画一道向水面收束的细白弧，落点与水中反射对齐，近处波纹比远处宽。',
      '左上深蓝留白放白色无衬线主标题，副题与日期分级，避开最亮的弧线和反光。'
    ],
    boundaries:['用于开屏、活动主视觉及少量会务信息。','长表格或密集正文另起信息页。无授权时不加标志，无目标时不画报名码。'],
    checks:['天、水、地平线三层可辨。','只有一处弧线落点且下方有倒影。','文字未压在强光处，缩至手机宽仍能读清日期。']
  },
  {
    id:'s2', name:'深蓝叠浪', summary:'深靛蓝留白衬托蓝紫宽幅曲面，亮边聚在局部。适合大会投屏和科技活动。',
    aliases:['深蓝叠浪风','蓝紫叠浪','蓝紫光浪','深蓝波浪','发布会风格二'],
    keywords:['科技','未来','大会','论坛','舞台','大屏','投屏','发布会','深蓝','靛蓝','蓝紫','紫光','曲面','叠浪','波浪','动感','力量感'],
    palette:{background:'#091875',primary:'#0829BC',secondary:'#174DEC',accent:'#70DBFF',text:'#FFFFFF',violet:'#4124D4'},
    layout:{anchor:'横版留出连续的深色文字区，宽曲面从边缘进入，右边局部提紫',portrait:'亮部转向左上，调整弧面切入位置，主标题居中，保留连续暗区'},
    typography:{title:'示意排版用白色粗黑体，单一主标题',detail:'次级文字减小字号，与主标题组形成稳定对齐'},
    decoration:{main:'前后交叠的宽弧面',support:'局部蓝紫光晕与短亮边，点阵仅在需要方向提示时少量使用'},
    rules:[
      '靛蓝作为连续底色，用数片宽幅弧面形成前后遮挡，弧面间有明显明度差。',
      '横版让紫光靠右，竖版把高光引向左上，只提亮部分边缘，保留整块深蓝负空间。',
      '白色粗黑体主标题置于深色平缓区，副题跟随标题对齐，会务行独立置底，避开高光交点。'
    ],
    boundaries:['适合舞台与论坛背景。文字层级可独立编辑。','不加海平线、倒影、满屏霓虹线或大面积点阵。'],
    checks:['宽面有前后关系，不能只剩细线。','亮边有起止，蓝紫光未侵入标题。','横竖版留白随方向重排。']
  },
  {
    id:'s3', name:'蓝白书卷', summary:'蓝色章节区叠建筑线稿，弧形书页展开白底信息区。适合学校介绍和成果汇报。',
    aliases:['蓝白书卷风','蓝白知页','蓝白书页','蓝白章节','蓝白建筑线稿'],
    keywords:['书卷','书页','蓝白','建筑','线稿','读书','阅读','书香','学校介绍','学校简介','校情','汇报','成果','报告','章节','目录','信息图','学术','正式','稳重','ppt','演示稿','宣传册'],
    palette:{background:'#FFFFFF',primary:'#305B9A',secondary:'#2A81C4',accent:'#D8C5A3',text:'#414042'},
    layout:{anchor:'蓝色章节区与白色正文区以书页弧边衔接，信息沿竖标排齐',portrait:'蓝白两区上下展开，线稿退至蓝区边缘，保留正文净空'},
    typography:{title:'章节用大号衬线序数，活动海报用白色衬线主标题和大号日期',detail:'白底用深灰无衬线正文、蓝色数字和细分隔线'},
    decoration:{main:'低对比透视建筑线稿与翻页弧边',support:'蓝色竖标和少量浅金细线'},
    rules:[
      '设置沉稳中蓝章节区，以低对比的原创校园建筑透视线稿衬底。章节用大号衬线序数，活动海报改用主标题与日期。',
      '用平滑书页弧边过渡至白色信息区，蓝色竖标引导阅读，标题和正文按同一网格排齐。',
      '蓝底用白色衬线主标题，白底以深蓝大号日期配深灰无衬线正文。线稿避开字面，浅金只作细节点缀。'
    ],
    boundaries:['适合章节封面、校园介绍和信息页。海报采用章节封面与信息页组合。','序数只标示章节，不引申为排名、届数或成绩。建筑线稿仅作示意。'],
    checks:['区分蓝章与白页，弧边连贯。','建筑线稿退后，活动日期放在白区。','竖标和正文对齐，浅金不承担正文。']
  }
]);
const catalog = freeze(Object.fromEntries(styles.map(s => [s.id,s])));
const normalize = text => typeof text === 'string' ? text.normalize('NFKC').trim().toLowerCase() : '';
function getStyle(id) {
  const key = normalize(id);
  return styles.find(s => s.id === key || s.name === key || s.aliases.includes(key)) ?? null;
}

// Caller owns feedback and user isolation. No history, identities or writes here.
function recommendStyles(text, preferences = {}) {
  const query = normalize(text);
  return styles.map(s => {
    const named = [s.name,...s.aliases].some(a => query.includes(a)) || new RegExp(`\\b${s.id}\\b`).test(query);
    const hits = s.keywords.filter(k => query.includes(k)).length;
    const score = preferences?.scores?.[s.id];
    const feedback = Number.isFinite(score) ? Math.max(-5,Math.min(5,score)) : 0;
    return {id:s.id, named, hits, feedback, last:s.id === preferences?.lastStyleId};
  }).sort((a,b) => b.named-a.named || b.hits-a.hits || b.feedback-a.feedback || b.last-a.last).map(s => s.id);
}

function abstractRules(id) {
  return getStyle(id)?.rules.join('\n') ?? '';
}

function sampleDocument(id, portrait = false) {
  const style = getStyle(id);
  if (!style) throw new RangeError('未知风格');
  const {create} = require('./design/document');
  const {applyStyle} = require('./design/style');
  return applyStyle(create({
    school:'星河实验学校', title:'看见成长的力量', subtitle:'校园开放日', date:'2027年4月10日 09:00',
    w:portrait ? 1080 : 1920, h:portrait ? 1440 : 1080
  }), style.id);
}
async function previewStyle(id) {
  const doc = sampleDocument(id);
  return require('./design/render').render(doc,{scale:0.5});
}

module.exports = {styles,catalog,getStyle,recommendStyles,abstractRules,previewStyle,sampleDocument};
