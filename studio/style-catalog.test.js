'use strict';
const assert = require('node:assert/strict');
const test = require('node:test');
const {styles,catalog,getStyle,abstractRules,recommendStyles,previewStyle,sampleDocument} = require('./style-catalog');

test('风格名称、别名和编号唯一，未知输入不会误选',async () => {
  assert.deepEqual(styles.map(s=>s.id),['s1','s2','s3']);
  for (const s of styles) {
    assert.equal(s,catalog[s.id]);
    for (const key of [s.id,s.name,...s.aliases]) assert.equal(getStyle(key),s);
    assert.ok(Object.isFrozen(s.palette));
    assert.ok(s.boundaries.length && s.checks.length && s.rules.length);
  }
  assert.equal(getStyle(' Ｓ１ '),catalog.s1);
  for (const key of [undefined,1,'1','__proto__','free','s10']) {
    assert.equal(getStyle(key),null);
    assert.equal(abstractRules(key),'');
    await assert.rejects(previewStyle(key),RangeError);
  }
});
test('公开版不含原件索引，抽象规则仅包含固定构图建议',() => {
  assert.equal(Object.hasOwn(require('./style-catalog'),'localSourceIndex'),false);
  assert.doesNotMatch(JSON.stringify(styles),/视觉风格|\.pptx|\.jpg|\.png|\/Users/);
  for (const s of styles) {
    assert.equal(abstractRules(s.id),s.rules.join('\n'));
    assert.doesNotMatch(abstractRules(s.id),/海天光弧|深蓝叠浪|蓝白书卷|星河|[a-z]/i);
  }
});
test('推荐优先明确要求，偏好只用于同分，互不污染',() => {
  const pref = {scores:{s2:100},lastStyleId:'s3'};
  assert.deepEqual(recommendStyles('',pref),['s2','s3','s1']);
  assert.equal(recommendStyles('校园开放日',pref)[0],'s1');
  assert.equal(recommendStyles('未来科技论坛')[0],'s2');
  assert.equal(recommendStyles('学校介绍PPT')[0],'s3');
  assert.equal(recommendStyles('深蓝叠浪做学校介绍PPT')[0],'s2');
  assert.deepEqual(recommendStyles('',null),['s1','s2','s3']);
});
test('三套同题原生绘制，预览为真实 PNG，横竖版均无外部素材',async () => {
  const previews = [];
  for (const s of styles) {
    for (const portrait of [true,false]) {
      const doc = sampleDocument(s.id,portrait);
      assert.equal(doc.canvas.h > doc.canvas.w,portrait);
      assert.equal(doc.layers.find(l=>l.id==='title').text,'看见成长的力量');
      assert.deepEqual(Object.keys(doc.assets),[]);
      assert.doesNotMatch(JSON.stringify(doc),/视觉风格|\.pptx|\.jpg|\.png|\/Users/);
    }
    const buf = await previewStyle(s.id);
    assert.ok(Buffer.isBuffer(buf));
    assert.equal(buf.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
    assert.equal(buf.readUInt32BE(16),960);
    assert.equal(buf.readUInt32BE(20),540);
    assert.ok(!previews.some(prev=>prev.equals(buf)));
    previews.push(buf);
  }
});
