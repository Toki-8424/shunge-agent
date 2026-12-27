'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {parse} = require('./language');
const brief = Object.freeze({school: '星云中学', style: 'A'});

test('发起需求只返回明确提供的信息', () => {
  assert.deepEqual(parse('帮我做一张招生直播海报', null), {intent:'start', kind:'live', fields:{}});
  assert.deepEqual(parse('下周五晚上七点，星云高级中学有一场招生直播，主要面向初三学生家长，帮我做张海报。'), {
    intent:'start', kind:'live', fields:{school:'星云高级中学', time:'下周五晚上七点', audience:'初三学生家长'},
  });
  assert.deepEqual(parse('星云学校明晚七点视频号招生直播，扫码预约').fields,
    {school:'星云学校', time:'明晚七点', platform:'视频号', action:'扫码预约'});
  assert.deepEqual(parse('我想给星云学校做张招生海报').fields, {school:'星云学校'});
  assert.deepEqual(parse('星云学校 下周五 19:00 视频号 扫码报名').fields,
    {school:'星云学校', time:'下周五 19:00', platform:'视频号', action:'扫码报名'});
});

test('补录平台和行动，不从行动里猜学校或平台', () => {
  assert.deepEqual(parse('视频号，搜索学校视频号', brief), {intent:'edit', fields:{platform:'视频号', action:'搜索学校视频号'}});
  assert.deepEqual(parse('搜索学校视频号', brief).fields, {action:'搜索学校视频号'});
  assert.deepEqual(parse('学校视频号', brief).fields, {platform:'视频号'});
  assert.deepEqual(parse('星云中学，9月8日 19:30，抖音，扫码报名', {}), {
    intent:'edit', fields:{school:'星云中学', time:'9月8日 19:30', platform:'抖音', action:'扫码报名'},
  });
});

test('修改只返回变更，文案引号内的逗号和字段名不分割', () => {
  assert.deepEqual(parse('把标题改成走进校园', brief), {intent:'edit', fields:{title:'走进校园'}});
  assert.deepEqual(parse('标题改为“春天，学校的故事”副标题改为启航，时间改到周五晚八点，平台换成抖音，行动改为扫码预约', brief).fields,
    {title:'春天，学校的故事', subtitle:'启航', time:'周五晚八点', platform:'抖音', action:'扫码预约'});
  assert.deepEqual(parse('学校：星光学校；主标题：走进未来；副标题：遇见星光', brief).fields,
    {school:'星光学校', title:'走进未来', subtitle:'遇见星光'});
  assert.deepEqual(parse('时间待定，平台还没定，标题不变', brief).fields, {});
  assert.deepEqual(parse('标题不要改', brief).fields, {});
  assert.deepEqual(brief, {school:'星云中学', style:'A'});
});

test('确认、交付、同步、历史与复用', () => {
  for (const [text, intent] of [['确认','confirm'],['好的！','confirm'],['确认交付','deliver'],['同步到本机画布','sync'],['查看历史项目','history']]) {
    assert.deepEqual(parse(text, brief), {intent, fields:{}});
  }
  assert.deepEqual(parse('复用项目 012ABcDE'), {intent:'reuse', id:'012abcde', fields:{}});
});

test('拒绝、询问、条件句和含更改的回复不会触发确认或交付', () => {
  for (const text of [null, '', '暂不确认', '不可以', '先别交付', '不用确认交付', '确认吗？','可以交付吗','如果确认就交付','确认，等等','不确认，标题改成明天见']) {
    assert.ok(['unknown','edit','clarify'].includes(parse(text, brief).intent), text);
  }
  assert.deepEqual(parse('不确认，标题改成明天见', brief).fields, {title:'明天见'});
});

test('选风格和参考图，序号从一开始', () => {
  assert.deepEqual(parse('选b'), {intent:'style', fields:{}, style:'B'});
  for (const text of ['选第2张参考图','第二张','参考图2']) assert.deepEqual(parse(text), {intent:'reference', fields:{}, index:2});
});

test('评分保留评价原话，拒绝无效指令', () => {
  assert.deepEqual(parse('打4分，喜欢蓝色'), {intent:'rate', fields:{}, rating:4, comment:'喜欢蓝色'});
  assert.deepEqual(parse('五星'), {intent:'rate', fields:{}, rating:5});
  for (const text of ['出图','确认出图','请帮我付费生成海报','0分','打6分','评分4.5分','第0张','选D','复用项目 123','复用项目 01234567/..','随便聊聊']) {
    assert.deepEqual(parse(text, brief), {intent:'unknown', fields:{}}, text);
  }
});

test('区分活动名称、学校、地点、讲者、受众和参与方式', () => {
  assert.deepEqual(parse('学校开放日'), {intent:'start', fields:{}, kind:'event', topic:'学校开放日'});
  assert.deepEqual(parse('本周六上午九点，星云中学举办校园开放日，在图书馆报告厅，由林老师主讲，面向初三家长，扫码报名'), {
    intent:'start', kind:'event', topic:'校园开放日', fields:{school:'星云中学', time:'本周六上午九点', platform:'图书馆报告厅',
      speaker:'林老师', audience:'初三家长', action:'扫码报名'},
  });
  assert.deepEqual(parse('活动主题是科学探索，9月10日 14:00-16:00，地点在星辉楼二楼报告厅，主讲人唐老师，参与方式为现场登记'), {
    intent:'start', kind:'event', topic:'科学探索', fields:{time:'9月10日 14:00-16:00', platform:'星辉楼二楼报告厅', speaker:'唐老师', action:'现场登记'},
  });
});

test('单字段追问接受简短答案，无上下文不猜字段', () => {
  for (const [key, answer] of [['school','星辰学园'],['speaker','唐老师'],['platform','东楼302'],['action','凭邀请函入场'],['audience','初一新生'],['title','遇见未来']]) {
    const context = Object.freeze({step:'review', kind:'event', missing:Object.freeze([key, 'time']), lastQuestion:key});
    assert.deepEqual(parse(answer, brief, context), {intent:'edit',fields:{[key]:answer}});
    assert.deepEqual(parse(answer, brief, {step:'draft',lastQuestion:key}).fields, {});
  }
  assert.deepEqual(parse('东楼302', brief, {missing:['platform']}), {intent:'edit',fields:{platform:'东楼302'}});
  assert.deepEqual(parse('东楼302', brief, {missing:['platform','action']}).fields, {});
  assert.deepEqual(parse('时间改成周四', brief, {lastQuestion:'platform'}).fields, {time:'周四'});
});

test('同句更正只保留新值，不把否定当成清空或确认', () => {
  assert.deepEqual(parse('不是周五，是周六，平台不要抖音，换成视频号，主讲人从李老师换成林老师', brief), {
    intent:'edit', fields:{time:'周六', platform:'视频号', speaker:'林老师'},
  });
  assert.deepEqual(parse('标题不是春天，是秋天，时间不改，地点从体育馆改到大礼堂', brief).fields, {title:'秋天',platform:'大礼堂'});
  for (const s of ['不要改时间','别删讲者','标题不要改','平台不变','先不确认','不要交付','不是周五','取消交付','不要撤销','不确定','还没想好','你觉得怎么样']) {
    const reply = parse(s, brief, {step:'review', lastQuestion:'platform'});
    assert.ok(['unknown','clarify'].includes(reply.intent), `${s} ${JSON.stringify(reply)}`);
    assert.deepEqual(reply.fields, {});
    assert.equal(reply.clear, undefined);
  }
});

test('撤回、取消、清空与重填分别处理', () => {
  assert.deepEqual(parse('不要讲者了', brief), {intent:'clear', fields:{}, clear:['speaker']});
  assert.deepEqual(parse('把副标题删掉，清空地点，标题改成星空', brief), {intent:'edit', fields:{title:'星空'},clear:['subtitle','platform']});
  assert.deepEqual(parse('讲者去掉，讲者改成林老师', brief), {intent:'edit',fields:{speaker:'林老师'}});
  assert.deepEqual(parse('撤销上一步', brief), {intent:'undo',fields:{}});
  assert.deepEqual(parse('取消当前任务', brief), {intent:'cancel',fields:{}});
});

test('物料查询、文案建议和模糊改动不写进待补字段', () => {
  for (const [s, intent] of [['易拉宝多大？','material'],['查一下展板尺寸','material'],['帮我想一个标题','copy'],['文案怎么写？','copy'],['帮我改一下','clarify'],['改得高级一点','clarify'],['地点在哪？','clarify']]) {
    assert.deepEqual(parse(s, brief, {step:'review',lastQuestion:'school'}), {intent,fields:{}}, s);
  }
});

test('口语里表示程度的一点不填时间，单独改时刻交由工作流合并日期', () => {
  const current = Object.freeze({...brief,time:'周五晚上六点'});
  for (const s of ['改得高级一点','更有活力一点','简约一点','标题再大一点','画面亮一点儿']) {
    assert.deepEqual(parse(s, current,{lastQuestion:'school'}), {intent:'clarify',fields:{}}, s);
  }
  assert.deepEqual(parse('改到下午一点',current), {intent:'edit',fields:{time:'下午一点'}});
  assert.deepEqual(parse('晚上七点',current), {intent:'edit',fields:{time:'晚上七点'}});
  assert.equal(current.time,'周五晚上六点');
});

test('分轮补讲者和主题，代词不覆盖校名，咨询不建稿', () => {
  assert.deepEqual(parse('云老师', brief,{lastQuestion:'speaker'}), {intent:'edit',fields:{speaker:'云老师'}});
  assert.deepEqual(parse('星空之旅', brief,{lastQuestion:'topic'}), {intent:'edit',fields:{},topic:'星空之旅'});
  assert.deepEqual(parse('主题改成星星的家', brief), {intent:'edit',fields:{},topic:'星星的家'});
  assert.deepEqual(parse('刚才那所学校，时间换到周六', brief).fields,{time:'周六'});
  assert.deepEqual(parse('还是之前的学校', brief,{lastQuestion:'school'}).fields,{});
  for (const s of ['我想做个直播海报，需要准备啥资料','做校园开放日海报要提供哪些信息','做海报需要给你什么']) {
    assert.deepEqual(parse(s), {intent:'clarify',fields:{}}, s);
  }
  for (const s of ['算啦','先不弄了']) assert.deepEqual(parse(s,brief),{intent:'cancel',fields:{}});
});

test('文案需求保留明确的学校、时间、活动主题和讲者', () => {
  assert.deepEqual(parse('拟一句话，星辰学校明晚七点在大礼堂办校园开放日'), {
    intent:'copy', kind:'event', topic:'校园开放日', fields:{school:'星辰学校',time:'明晚七点',platform:'大礼堂'},
  });
  assert.deepEqual(parse('写文案，主题是璀璨之夜，主讲是林老师'), {intent:'copy',topic:'璀璨之夜',fields:{speaker:'林老师'}});
  assert.deepEqual(parse('给星云学校写一个校园开放日短邀请'), {intent:'copy',kind:'event',topic:'校园开放日',fields:{school:'星云学校'}});
});

test('混合取消、改时刻后询问、主题提问均不写入多余事实', () => {
  assert.deepEqual(parse('算啦，明天不弄了',brief),{intent:'cancel',fields:{}});
  assert.deepEqual(parse('改上午九点，地点不动，时间地点再说一下',brief),{intent:'edit',fields:{time:'上午九点'}});
  for (const s of ['主题是什么来着','标题叫啥来着','主题再说一下','标题换成那个']) {
    assert.deepEqual(parse(s,brief),{intent:'clarify',fields:{}},s);
  }
});

test('直述讲者和主题，去除书院前的制作请求', () => {
  for (const [s,speaker] of [['顾老师讲','顾老师'],['何老师谈招生','何老师'],['加上唐老师主讲','唐老师'],['主讲人是何老师讲招生','何老师']]) {
    assert.deepEqual(parse(s,brief).fields,{speaker},s);
  }
  for (const topic of ['幼升小答疑','小升初政策解读']) assert.deepEqual(parse(topic,brief),{intent:'edit',fields:{},topic});
  assert.deepEqual(parse('写张星辰书院校园开放日海报').fields,{school:'星辰书院'});
});

test('短文案和普通海报请求分流', () => {
  for (const s of ['简短提醒','家长会预告','一句邀请','结尾改写','星云书院直播预告']) assert.equal(parse(s).intent,'copy',s);
  for (const s of ['写一张星云学校邀请海报','帮我来张直播预告海报','学校开放日邀请海报','写张星辰书院海报，标题是新起点']) assert.equal(parse(s).intent,'start',s);
});

test('同句纠正平台和风格，否定值不写入校名或时间', () => {
  const current = Object.freeze({...brief, platform:'抖音',time:'周六上午九点'});
  for (const s of [
    '平台不是抖音是视频号，风格不是A是B', '不是抖音，是视频号，别用A，用B',
    '不是抖音是视频号 别用A用B','别用抖音用视频号别用A用B','平台视频号不是抖音，风格B不是A',
    '平台先是抖音，后改为视频号，风格先用C后换回B','不是A是B 平台不是抖音是视频号',
    '别用抖音用视频号，别用A用B', '风格先选C再改成B，把抖音换成视频号',
    '时间不动，平台换回视频号，风格换回B', '先用快手再换回视频号，风格从A换到B',
    '平台先换快手，风格选C，最后平台改回视频号，风格换回原来的B',
  ]) assert.deepEqual(parse(s,current),{intent:'edit',fields:{platform:'视频号'},style:'B'},s);
  assert.deepEqual(parse('学校星云中学平台不是抖音是视频号风格别用A用B',current),
    {intent:'edit',fields:{school:'星云中学',platform:'视频号'},style:'B'});
  assert.deepEqual(parse('学校不是星辰，是星云，平台换回原来的抖音',current).fields,{school:'星云',platform:'抖音'});
  assert.deepEqual(parse('不是周五是周六，别用A用B',current),{intent:'edit',fields:{time:'周六'},style:'B'});
  assert.deepEqual(parse('不是抖音，明天下午三点，风格选C',current),{intent:'edit',fields:{time:'明天下午三点'},style:'C'});
});

test('独立风格修订、撤掉前半句的选择及不明确的换回', () => {
  for (const s of ['不要A，要C','不是A是C','别用B用C','先选B，再换回C','B换C','选B，最后改回原来的C']) {
    assert.deepEqual(parse(s,brief),{intent:'style',fields:{},style:'C'},s);
  }
  for (const s of ['换回原来','风格换回去','平台改回之前的']) assert.deepEqual(parse(s,brief),{intent:'clarify',fields:{}},s);
  assert.deepEqual(parse('平台改成抖音，别用抖音了，选C',brief),{intent:'style',fields:{},style:'C'});
  assert.deepEqual(parse('主标题改成“别用A用B”，平台换回视频号',brief),{intent:'edit',fields:{title:'别用A用B',platform:'视频号'}});
  assert.deepEqual(parse('标题改成“换回原来的B”',brief),{intent:'edit',fields:{title:'换回原来的B'}});
});

test('开播调时只返回新时刻，不把没变和校名前缀写入简报', () => {
  const live = {kind:'live',step:'review'};
  for (const s of ['开播调到晚上八点半','开播时间调到晚上八点半','把开播时间从七点调到晚上八点半','日期没变，开播调到晚上八点半','开播调到晚上八点半，日期没变']) {
    assert.deepEqual(parse(s,brief,live).fields,{time:'晚上八点半'},s);
  }
  assert.deepEqual(parse('这次是星云小学，开播调到晚上八点半',brief,live).fields,{school:'星云小学',time:'晚上八点半'});
  for (const s of ['日期没变','别把开播调到晚上八点半','开播不要调到晚上八点半','开播时间不调整','直播时间别调到明天']) assert.deepEqual(parse(s,brief,live).fields,{},s);
});

test('实体场地不覆盖直播平台，线下活动仍可记录地点', () => {
  const live = {kind:'live',step:'review',lastQuestion:'platform'};
  for (const [s,venue] of [['线下报告厅','报告厅'],['学校报告厅','学校报告厅'],['直播平台是线下报告厅','报告厅'],['地点在学校礼堂','学校礼堂'],['直播改到报告厅','报告厅'],['在操场','操场'],['地点：报告厅','报告厅']]) {
    assert.deepEqual(parse(s,brief,live).fields,{venue},s);
  }
  assert.deepEqual(parse('东楼302',brief,live),{intent:'clarify',fields:{}});
  assert.deepEqual(parse('不在报告厅，视频号',brief,live).fields,{platform:'视频号'});
  assert.deepEqual(parse('明晚八点在报告厅直播',brief,live).fields,{time:'明晚八点',venue:'报告厅'});
  assert.deepEqual(parse('一场直播在报告厅，视频号').fields,{venue:'报告厅',platform:'视频号'});
  assert.deepEqual(parse('视频号，直播地点在报告厅',brief,live).fields,{venue:'报告厅',platform:'视频号'});
  assert.deepEqual(parse('删掉地点',brief,live),{intent:'clear',fields:{},clear:['venue']});
  assert.deepEqual(parse('地点在学校礼堂',brief,{kind:'event'}).fields,{platform:'学校礼堂'});
  assert.deepEqual(parse('不是直播，是校园开放日，线下报告厅',brief,live),{intent:'edit',kind:'event',topic:'校园开放日',fields:{platform:'报告厅'}});
  assert.deepEqual(parse('星云中学校园开放日，周六上午九点，地点在图书馆报告厅，扫码报名').fields,
    {school:'星云中学',time:'周六上午九点',platform:'图书馆报告厅',action:'扫码报名'});
});
