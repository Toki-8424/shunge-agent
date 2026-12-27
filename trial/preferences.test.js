'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { createPreferences } = require('./preferences');

function fixture(t) {
  const parent = fs.realpathSync(os.tmpdir());
  const dir = fs.mkdtempSync(path.join(parent, 'prefs-test-'));
  t.after(() => {
    assert.equal(fs.realpathSync(dir), dir);
    assert.equal(path.dirname(dir), parent);
    assert.match(path.basename(dir), /^prefs-test-[\w-]+$/);
    fs.rmSync(dir, { recursive: true });
  });
  return path.join(dir, 'one');
}

test('无目录时各会话独立，多字段互不覆盖，只纠正明确要求的长期偏好', () => {
  const p = createPreferences();
  p.handle('记住我喜欢靛蓝，字体用思源黑体，标题字号96，留白多些，校徽在左上角');
  assert.deepEqual(p.current(), { color: '靛蓝', font: '思源黑体', titleSize: 96, spacing: '宽松', logo: '左上角' });
  assert.deepEqual(createPreferences().current(), {});
  for (const text of ['更正，换成青绿色', '平台不是甲是乙，风格不是A是B', '记一下主持是虚构甲，主讲是虚构乙', '做一份邀请函，结尾用“请光临”']) assert.equal(p.handle(text), null);
  assert.equal(p.current().color, '靛蓝');
  p.handle('纠正颜色偏好，不是靛蓝，是青绿色');
  assert.equal(p.current().color, '青绿色');
  p.handle('也记下标题字大些，多留点白');
  assert.equal(p.current().titleSize, 112);
  assert.equal(p.current().spacing, '宽松');
  p.handle('我习惯用深蓝');
  assert.equal(p.current().color, '深蓝');
});

test('分活动记忆，临时制作请求让行，跨轮沿用，查询只给对应长期值', () => {
  const p = createPreferences();
  p.handle('默认大字，校徽右上角，颜色靛蓝');
  p.handle('记住招生用深蓝，运动会用青绿色');
  assert.equal(p.handle('这次做一张招生海报，改用橙色'), null);
  assert.equal(p.current('招生直播海报').color, '橙色');
  for (const q of ['主色哪种', '平常用什么色', '两类各定的颜色']) {
    assert.match(p.handle(q), /深蓝/);
    assert.match(p.handle(q), /青绿色/);
    assert.doesNotMatch(p.handle(q), /橙色|右上角|标题/);
  }
  assert.equal(p.handle('下回校徽放哪'), '通用 · 校徽位置右上角');
  assert.match(p.handle('标题习惯'), /大字.*建议字号 112/);
  assert.match(p.handle('本张特殊不放校徽'), /不放校徽/);
  assert.equal(p.current('招生').logo, '不放');
  p.reset();
  assert.equal(p.current('招生').logo, '右上角');
  assert.equal(p.current('招生直播海报').color, '深蓝');
  assert.equal(p.current('运动会').color, '青绿色');
  assert.equal(p.current('讲座').color, '靛蓝');
  p.handle('忘记招生颜色');
  assert.equal(p.current('招生').color, '靛蓝');
  assert.equal(p.current('运动会').color, '青绿色');
});

test('只删明确指定项，清空需要紧邻且精确的二次确认', () => {
  const p = createPreferences();
  p.handle('记住颜色深蓝，标题字号100，字体宋体');
  for (const text of ['不要忘记颜色', '会删除颜色偏好吗？', '别忘记字体', '忘记颜色吗']) p.handle(text);
  assert.equal(p.current().color, '深蓝');
  p.handle('忘掉颜色，标题保留');
  assert.deepEqual(p.current(), { titleSize: 100, font: '宋体' });
  p.handle('记住深蓝');
  p.handle('颜色偏好忘了，标题保留');
  assert.deepEqual(p.current(), { titleSize: 100, font: '宋体' });
  for (const text of ['确认', '取消', '确认清空偏好？', '确定清空偏好', '我的偏好']) {
    assert.match(p.handle('清空所有偏好'), /确认清空偏好/);
    p.handle(text);
    p.handle('确认清空偏好');
    assert.equal(p.current().font, '宋体');
  }
  p.handle('清空所有偏好');
  p.reset();
  p.handle('确认清空偏好');
  assert.equal(p.current().font, '宋体');
  p.handle('清空所有偏好');
  p.handle('确认清空偏好');
  assert.deepEqual(p.current(), {});
});

test('文案和编辑命令让行，拒绝跨用户偏好，不误删本人', () => {
  const p = createPreferences();
  p.handle('记住深蓝，标题字号98');
  for (const text of ['删除标题', '移除标题', '删除标题，偏好保留', '标题：忘记颜色偏好', '标题改为忘记颜色偏好', '文案写“忘记颜色偏好”', '移除校徽']) {
    assert.equal(p.handle(text), null);
  }
  p.handle('我不希望删除颜色偏好');
  p.handle('忘记标题字号以外的所有偏好');
  for (const text of ['查看别人的偏好', '忘记其他人的颜色偏好', '删除不是本人的颜色偏好', '记住她的颜色偏好是青绿色', '清空其他用户的偏好']) {
    assert.match(p.handle(text), /只能.*本人/);
  }
  assert.deepEqual(p.current(), { color: '深蓝', titleSize: 98 });
  p.handle('删除标题字号偏好');
  assert.deepEqual(p.current(), { color: '深蓝' });
});

test('临时询问不落地，撤销和紧邻撤回不改长期值', () => {
  const p = createPreferences();
  p.handle('记住靛蓝');
  p.handle('这次用橙色合适吗？');
  assert.equal(p.current('这次用橙色合适吗？').color, '靛蓝');
  p.handle('这次用橙色');
  assert.equal(p.current().color, '橙色');
  p.handle('这次不用橙色了');
  assert.equal(p.current().color, '靛蓝');
  p.handle('这次用橙色');
  assert.match(p.intercept('撤回'), /临时/);
  assert.equal(p.current().color, '靛蓝');
  p.handle('这次用青绿色');
  assert.equal(p.intercept('帮助'), null);
  assert.equal(p.intercept('撤回'), null);
  assert.equal(p.current().color, '青绿色');
  p.reset();
  assert.equal(p.current().color, '靛蓝');
});

test('消息入口先检查清空，任意其他消息都会使待确认失效', () => {
  const p = createPreferences();
  p.handle('记住靛蓝');
  assert.equal(p.intercept('确认清空偏好'), null);
  for (const first of ['确认', '帮助', '生成海报', '确认清空偏好！', ' 确认清空偏好', '']) {
    p.handle('清空所有偏好');
    assert.equal(p.intercept(first), null);
    assert.equal(p.intercept('确认清空偏好'), null);
    assert.equal(p.current().color, '靛蓝');
  }
  p.handle('清空所有偏好');
  assert.match(p.intercept('取消'), /已取消/);
  assert.equal(p.current().color, '靛蓝');
  p.handle('清空所有偏好');
  assert.match(p.intercept('确认清空偏好'), /已清空/);
  assert.deepEqual(p.current(), {});
});

test('仅存固定字段与安全引文，重开隔离，不保留完整对话、隐私或临时例外', t => {
  const root = fixture(t);
  const p = createPreferences(root);
  p.handle('请记住我偏爱的颜色是深蓝，这是合成测试句');
  p.handle('记住邀请函固定结尾“期待与您相聚云端！”');
  assert.equal(p.current('邀请函').ending, '期待与您相聚云端！');
  assert.equal(p.current('招生海报').ending, undefined);
  p.handle('记住邀请结尾“我们直播间见！”');
  for (const value of ['虚构甲校', '虚构乙老师', '凭据', '授权', 'https://example.invalid', '随便写一段']) p.handle(`记住邀请结尾“${value}”`);
  for (const text of ['记住凭据和深红色', '记住校名为虚构学校', '记住旧授权可用绿色', '请记住我的密码是蓝色']) p.handle(text);
  p.handle('这次用青绿色');
  const restored = createPreferences(root);
  assert.deepEqual(restored.current('邀请函'), { color: '深蓝', ending: '我们直播间见！' });
  assert.deepEqual(createPreferences(path.join(root, '..', 'two')).current('邀请函'), {});
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(root, '.preferences.json'), 'utf8')), { 通用: { color: '深蓝' }, 邀请: { ending: '我们直播间见！' } });
});

test('拒绝目录软链接、索引软硬链接和篡改字段', t => {
  const root = fixture(t);
  const p = createPreferences(root);
  const alias = path.join(root, '..', 'alias');
  fs.symlinkSync(root, alias);
  assert.throws(() => createPreferences(alias));
  const outside = path.join(root, '..', 'other');
  fs.writeFileSync(outside, '{}');
  const file = path.join(root, '.preferences.json');
  for (const link of [fs.symlinkSync, fs.linkSync]) {
    link(outside, file);
    assert.throws(() => p.current());
    assert.throws(() => p.handle('记住深蓝'));
    assert.equal(fs.readFileSync(outside, 'utf8'), '{}');
    assert.equal(fs.realpathSync(root), root);
    fs.unlinkSync(file);
  }
  fs.writeFileSync(file, JSON.stringify({ 通用: { color: '非规范输入' } }));
  assert.throws(() => p.handle('我的偏好'));
});
