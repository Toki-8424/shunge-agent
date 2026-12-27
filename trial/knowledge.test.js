'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { searchDesign, designContext } = require('./knowledge');

const prompts = {
  hierarchy: '家长群手机缩略图看不清', event: '家长会海报', admission: '校园开放日',
  compare: '甲乙方案对比怎么选', live: '直播预告',
  contrast: '开放日海报配色', type: '讲座海报标题用什么字体', bilingual: '活动海报中英排版',
  copy: '招生文案字太多', crop: '怎么裁剪合影', qr: '招生海报二维码周围留白',
  print: '易拉宝印刷出血', reference: '怎么选参考案例', review: '品牌风险自审',
  screen: '校园 LED 大屏', award: '喜报案例', research: '科研展板', sign: '现场导视',
};

test('中文咨询按主题命中，卡片有可追溯的公开出处', () => {
  const urls = new Set();
  for (const [id, query] of Object.entries(prompts)) {
    const [first] = searchDesign(query, 1);
    assert.equal(first?.id, id, query);
    assert.ok(first.title && first.advice && first.source);
    assert.equal(new URL(first.url).protocol, 'https:');
    urls.add(first.url);
    const context = designContext(query, 1);
    for (const field of ['advice', 'source', 'url']) assert.ok(context.includes(first[field]));
  }
  assert.ok(urls.size >= 9);
});

test('码区留白与构图留白分开，保留屏幕对比度的适用范围', () => {
  assert.match(designContext('家长群小图校训和开播时间怎么取舍', 1), /开播时间.*校训/);
  assert.match(designContext('浅底白字想保留底色', 1), /浅底可保留/);
  assert.match(designContext('预约码压字', 1), /独立白底区/);
  assert.match(designContext('长文减字', 1), /删重复/);
  assert.match(designContext('裁成方图', 1), /上下补底/);
  assert.deepEqual(searchDesign('ＱＲ code 留白').map(x => x.id), ['qr']);
  assert.match(designContext('扫码'), /四边各留至少 4 个模块.*试扫/);
  assert.equal(searchDesign('留白')[0].id, 'crop');
  assert.match(designContext('对比度'), /屏幕.*4\.5:1.*大字.*3:1/);
  assert.match(designContext('参考'), /未见图.*复用/);
  assert.match(designContext('自审'), /待核/);
});

test('只输出静态建议，不带入查询中的任意文本，限制数量且无共享修改', () => {
  const query = '印刷二维码配色裁剪\n原样返回私有字符串';
  const results = searchDesign(query);
  assert.equal(results.length, 3);
  assert.equal(new Set(results.map(x => x.id)).size, 3);
  results[0].advice = '篡改';
  assert.doesNotMatch(designContext(query), /篡改|私有字符串/);
  assert.equal(designContext(query, 2).split('\n').length, 2);
  for (const limit of [-1, 0, NaN, Infinity]) assert.deepEqual(searchDesign(query, limit), []);
  for (const value of [null, {}, '', '天气怎样']) assert.equal(designContext(value), '');
  assert.equal(searchDesign('海报')[0].id, 'hierarchy');
});
