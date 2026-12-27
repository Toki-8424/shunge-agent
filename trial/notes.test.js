'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {createNotes} = require('./notes');

test('临时清单按名删除，只报剩下的环节', () => {
  const {handle} = createNotes();
  assert.match(handle('星云中学直播有课程介绍和家长答疑帮我列成两项'), /星云中学直播清单\n1\. 课程介绍\n2\. 家长答疑/);
  const remaining = handle('别写课程介绍只报剩下那一项');
  assert.match(remaining,/家长答疑/);
  assert.doesNotMatch(remaining,/课程介绍/);
  assert.equal(handle('现在还剩什么？'), remaining);
});

test('按序号删除，否定和超出范围的序号不删除', () => {
  const {handle} = createNotes();
  const all = handle('请列成清单：星辰书院直播有两个环节：课程介绍、现场答疑');
  assert.match(all,/1\. 课程介绍\n2\. 现场答疑/);
  assert.equal(handle('不要删除第二项'), all);
  assert.match(handle('删除第九项'), /课程介绍[\s\S]*现场答疑/);
  assert.doesNotMatch(handle('只删第二项，再报剩下的'), /现场答疑/);
  assert.match(handle('还有哪几项？'), /课程介绍/);
});

test('主持与主讲分别记下、更正、复述', () => {
  const {handle} = createNotes();
  assert.match(handle('星云书院直播由林老师主持、夏老师主讲，列一下分工'),/^主持由林老师负责，主讲由夏老师负责/);
  assert.match(handle('星云中学直播由顾老师主持、何老师主讲，记一下'),/^主持由顾老师负责，主讲由何老师负责/);
  assert.match(handle('主持改由云老师，主讲不变'), /主持由云老师负责，主讲由何老师负责/);
  const changed = handle('主讲不是何老师，是陈老师');
  assert.match(changed,/主持由云老师负责，主讲由陈老师负责/);
  assert.equal(handle('谁主持，谁主讲？'), changed);
  assert.equal(handle('再说一下分工'), changed);
  assert.match(handle('主持、主讲分别是林老师和夏老师'),/主持由林老师负责，主讲由夏老师负责/);
  assert.match(handle('主持换成王老师，主讲还是原来的'),/主持由王老师负责，主讲由夏老师负责/);
  assert.match(handle('这两人分别是谁？'),/主持由王老师负责，主讲由夏老师负责/);
});

test('列表与分工彼此独立，重置与另一个会话都不泄露旧内容', () => {
  const a = createNotes(), b = createNotes();
  a.handle('星云学校直播有两个环节，先校园介绍，再家长答疑，列成清单');
  a.handle('记下主持是林老师，主讲是夏老师');
  assert.match(a.handle('只删校园介绍'),/家长答疑/);
  assert.match(a.handle('谁主讲？'),/夏老师/);
  for (const notes of [b,a]) {
    if (notes === a) a.reset();
    assert.doesNotMatch(notes.handle('剩下哪些环节？'),/星云学校|家长答疑/);
    assert.doesNotMatch(notes.handle('谁主持、谁主讲？'),/林老师|夏老师/);
  }
});

test('拒绝敏感内容，不回显、不覆盖已有记录', () => {
  const {handle} = createNotes();
  const current = handle('主持是林老师，主讲是夏老师');
  assert.match(handle('记住主持的密码和验证码'),/不接收敏感资料/);
  assert.equal(handle('谁主持，谁主讲？'), current);
});

test('普通海报、活动补录、设计操作不走临时记录', () => {
  const {handle} = createNotes();
  handle('主持是林老师，主讲是夏老师');
  handle('直播有两个环节：校园介绍和答疑，列个清单');
  for (const s of ['给星云中学做张招生直播海报，林老师主持，唐老师主讲','星云书院直播，主讲何老师','活动地点在报告厅，主讲夏老师','去掉副标题','取消','同步画布','主讲人唐老师，周五晚七点，扫码预约','设计一张学校开放日海报，列出活动流程']) assert.equal(handle(s),null,s);
});
