'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { createProjects } = require('./projects');

const brief = {
  school: '虚构学校', title: '星空公开课', subtitle: '一起认识星座', time: '周五晚七点',
  platform: '线上课堂', action: '点击预约', style: 'B', referenceId: 'abcde01234567890',
  palette: ['#2200aa', '#222222', '#ffffff', '#0011bb'], layout: { title: { x: 12, y: -40, size: 96 } }
};

function fixture(t) {
  const parent = fs.realpathSync(os.tmpdir());
  const sandbox = fs.mkdtempSync(path.join(parent, 'trial-projects-'));
  t.after(() => {
    assert.equal(fs.realpathSync(sandbox), sandbox);
    assert.equal(path.dirname(sandbox), parent);
    assert.match(path.basename(sandbox), /^trial-projects-[\w-]+$/);
    fs.rmSync(sandbox, { recursive: true });
  });
  const root = path.join(sandbox, 'one');
  const dir = path.join(root, 'demo');
  const projects = createProjects(root);
  fs.mkdirSync(dir);
  return { root, dir, projects, sandbox, delivery: { dir, data: brief, status: 'delivered' } };
}

test('活动保留主题讲者受众，缺地点不以直播平台提示', t => {
  const { projects, dir } = fixture(t);
  const data = {...brief,kind:'event',topic:'校园开放日',speaker:'林老师',audience:'初三家长',platform:'大礼堂'};
  const {id} = projects.save({dir,data,status:'delivered'});
  assert.deepEqual(projects.get(id).data,data);
  assert.deepEqual(projects.check({...data,platform:''}).issues,['请补充地点']);
  assert.ok(!projects.check({...data,speaker:'<输入>'}).ok);
});

test('同目录更新，重启后可复用配色、参考和布局，改副本不会改历史', t => {
  const { projects, dir, root, delivery } = fixture(t);
  const { id } = projects.save({ dir, data: {}, status: 'draft' });
  assert.match(id, /^[0-9a-f]{8}$/);
  assert.deepEqual(projects.save(delivery), { id });
  const rated = { ...delivery, status: 'rated', rating: 5, comment: '喜欢留白' };
  assert.deepEqual(projects.save(rated), { id });
  const reopened = createProjects(root);
  const previous = reopened.get(id.toUpperCase());
  assert.deepEqual(previous, rated);
  assert.deepEqual(reopened.list(), [{ id, school: brief.school, title: brief.title, status: 'rated', rating: 5 }]);
  previous.data.layout.title.x = 56;
  const copy = path.join(root, 'copy');
  fs.mkdirSync(copy);
  const next = reopened.save({ dir: copy, data: previous.data, status: 'draft' });
  assert.notEqual(id, next.id);
  assert.deepEqual(projects.get(id), rated);
  assert.equal(projects.get(next.id).rating, null);
  assert.equal(projects.get(next.id).data.layout.title.x, 56);
  assert.deepEqual(projects.list().map(row => row.id), [next.id, id]);
});

test('隔离不同用户，拒绝路径穿越、嵌套、软链接和替换后的目录', t => {
  const { projects, sandbox, root, dir, delivery } = fixture(t);
  const other = path.join(sandbox, 'two');
  const account = createProjects(other);
  const sibling = path.join(other, 'demo');
  fs.mkdirSync(sibling);
  const { id } = projects.save(delivery);
  assert.equal(account.get(id), null);
  assert.deepEqual(account.list(), []);
  for (const bad of ['../demo', '', null, {}, `${id}/`, `${id}1`]) assert.equal(projects.get(bad), null);
  const link = path.join(root, 'alias');
  fs.symlinkSync(sibling, link);
  const child = path.join(dir, 'nested');
  fs.mkdirSync(child);
  for (const invalid of [root, child, link, sibling, 'demo', `${root}/../two/demo`, `${root}/missing`]) {
    assert.throws(() => projects.save({ ...delivery, dir: invalid }));
  }
  assert.equal(fs.realpathSync(dir), path.join(root, 'demo'));
  fs.renameSync(dir, path.join(root, 'old'));
  fs.symlinkSync(sibling, dir);
  assert.equal(projects.get(id), null);
  assert.deepEqual(projects.list(), []);
  assert.throws(() => createProjects(dir));
});

test('索引损坏或指向别处时拒绝读写，保留原始内容', t => {
  const { projects, root, sandbox, delivery } = fixture(t);
  const index = path.join(root, '.projects.json');
  const outside = path.join(sandbox, 'outside');
  fs.writeFileSync(outside, '[]');
  fs.symlinkSync(outside, index);
  assert.throws(() => projects.list());
  assert.throws(() => projects.save(delivery));
  assert.equal(fs.readFileSync(outside, 'utf8'), '[]');
  assert.equal(fs.readlinkSync(index), outside);
  fs.unlinkSync(index);
  fs.writeFileSync(index, '{');
  assert.throws(() => projects.save(delivery));
  assert.equal(fs.readFileSync(index, 'utf8'), '{');
});

test('交付前校验六字段、占位符、风格、参考、颜色及布局', t => {
  const { projects, delivery } = fixture(t);
  assert.deepEqual(projects.check(brief), { ok: true, issues: [] });
  assert.equal(projects.check(null).ok, false);
  const offCanvas = { ...brief, layout: { title: { x: -1080, y: 1920, size: 180 } } };
  assert.equal(projects.check(offCanvas).ok, false);
  assert.throws(() => projects.save({ ...delivery, data: offCanvas }));
  const overlap = { ...brief, layout: { title: { x: 0, y: 180, size: 96 } } };
  assert.match(projects.check(overlap).issues.join(''), /重叠/);
  assert.throws(() => projects.save({ ...delivery, data: overlap }), /重叠/);
  for (const change of [
    ...['title', 'school', 'time', 'platform', 'action', 'subtitle'].map(key => ({ [key]: '  ' })),
    { time: '待确认' }, { style: 'D' }, { palette: ['red'] }, { referenceId: '../x' },
    { layout: { title: { x: 1081, y: 0, size: 48 } } }, { layout: { title: { x: 0, y: 0, size: 15 } } }
  ]) {
    const data = { ...brief, ...change };
    const result = projects.check(data);
    assert.equal(result.ok, false);
    assert.ok(result.issues.length && result.issues.every(issue => typeof issue === 'string'));
    assert.throws(() => projects.save({ ...delivery, data }));
  }
  assert.deepEqual(projects.list(), []);
});

test('分数范围与状态校验，重复评价不重复计数，摘要不带评语或身份', t => {
  const { projects, delivery, root } = fixture(t);
  assert.throws(() => projects.save({ ...delivery, status: 'rated', rating: 5 }), /先交付/);
  projects.save({ ...delivery, status: 'draft' });
  assert.throws(() => projects.save({ ...delivery, status: 'rated', rating: 5 }), /先交付/);
  const { id } = projects.save(delivery);
  assert.throws(() => projects.save({ ...delivery, data: { ...brief, title: '新版本' }, status: 'rated', rating: 4 }), /先交付/);
  assert.throws(() => projects.save({ ...delivery, comment: '未评分评语' }), /评价时/);
  assert.throws(() => projects.save({ ...delivery, status: 'other' }));
  for (const rating of [null, undefined, 0, 3.5, 6, NaN, '5']) {
    assert.throws(() => projects.save({ ...delivery, status: 'rated', rating }));
  }
  assert.equal(projects.get(id).status, 'delivered');
  const rated = { ...delivery, status: 'rated', rating: 4, comment: '虚构隐私' };
  projects.save(rated);
  projects.save(rated);
  assert.deepEqual(projects.preferences(), { style: 'B', summary: '你给过高分的作品中，B 风格最多（1 件）。' });
  const dir = path.join(root, 'second');
  fs.mkdirSync(dir);
  const data = { ...brief, style: 'C' };
  projects.save({ ...delivery, dir, data });
  projects.save({ ...rated, dir, data });
  assert.deepEqual(projects.preferences(), {});
  projects.save({ ...rated, rating: 1 });
  assert.equal(projects.preferences().style, 'C');
  assert.equal(projects.forgetRatings(), 2);
  const reopened = createProjects(root);
  assert.deepEqual(reopened.preferences(), {});
  assert.deepEqual(reopened.get(id), { ...delivery, rating: null, comment: '' });
  assert.equal(reopened.forgetRatings(), 0);
});
