'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {parse} = require('./language');
const brief = Object.freeze({school: '星云中学', style: 'A'});

test('发起需求只返回明确提供的信息', () => {
  assert.deepEqual(parse('帮我做一张招生直播海报', null), {intent:'start', fields:{}});
  assert.deepEqual(parse('下周五晚上七点，星云高级中学有一场招生直播，主要面向初三学生家长，帮我做张海报。'), {
    intent:'start', fields:{school:'星云高级中学', time:'下周五晚上七点', audience:'初三学生家长'},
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
    assert.ok(['unknown','edit'].includes(parse(text, brief).intent), text);
  }
  assert.deepEqual(parse('不确认，标题改成明天见', brief).fields, {title:'明天见'});
});

test('选风格和参考图，序号从一开始', () => {
  assert.deepEqual(parse('选b'), {intent:'style', fields:{style:'B'}, style:'B'});
  for (const text of ['选第2张参考图','第二张','参考图2']) assert.deepEqual(parse(text), {intent:'reference', fields:{}, index:2});
});

test('评分保留评价原话，拒绝无效指令', () => {
  assert.deepEqual(parse('打4分，喜欢蓝色'), {intent:'rate', fields:{}, rating:4, comment:'喜欢蓝色'});
  assert.deepEqual(parse('五星'), {intent:'rate', fields:{}, rating:5});
  for (const text of ['出图','确认出图','请帮我付费生成海报','0分','打6分','评分4.5分','第0张','选D','复用项目 123','复用项目 01234567/..','随便聊聊']) {
    assert.deepEqual(parse(text, brief), {intent:'unknown', fields:{}}, text);
  }
});
