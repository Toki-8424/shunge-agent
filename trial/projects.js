'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { randomBytes } = require('node:crypto');
const { isDeepStrictEqual } = require('node:util');
const { inspectLayout } = require('./art');

const labels = { school: '学校', title: '标题', subtitle: '副标题', time: '时间', platform: '平台', action: '行动提示' };
const fields = Object.keys(labels);
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const inRange = (n, min, max) => Number.isInteger(n) && n >= min && n <= max;
const validId = id => typeof id === 'string' && /^[a-f0-9]{8}$/i.test(id);

function check(data) {
  const issues = [];
  if (data?.kind !== undefined && !['live', 'event'].includes(data.kind)) issues.push('请核对海报类型');
  for (const key of ['speaker','audience','topic']) {
    if (data?.[key] !== undefined && (typeof data[key] !== 'string' || !data[key].trim() || Array.from(data[key]).length > 20 || /[<>\p{Cc}]/u.test(data[key]))) issues.push('请核对主题、讲者和受众');
  }
  for (const key of fields) {
    const value = data?.[key];
    const name = data?.kind === 'event' && key === 'platform' ? '地点' : labels[key];
    if (typeof value !== 'string' || !value.trim()) issues.push(`请补充${name}`);
    else if (/待填写|待补充|待确认|待定|未填写|占位|\b(?:TBD|TODO)\b/i.test(value)) issues.push(`请核对${name}中的占位内容`);
  }
  if (!['A', 'B', 'C'].includes(data?.style)) issues.push('请选择 A、B 或 C 风格');
  const { layout, palette, referenceId } = data ?? {};
  if (referenceId != null && (typeof referenceId !== 'string' || !/^[a-f0-9]{16}$/.test(referenceId))) issues.push('参考编号无效');
  if (palette != null && (!Array.isArray(palette) || palette.length !== 4 ||
      !Array.from(palette).every(color => typeof color === 'string' && /^#[0-9a-f]{6}$/i.test(color)))) issues.push('请核对四个配色值');
  if (layout != null && (!object(layout) || !Object.entries(layout).every(([key, pos]) =>
    fields.includes(key) && object(pos) && inRange(pos.x, -1080, 1080) && inRange(pos.y, -1920, 1920) && inRange(pos.size, 16, 180)))) {
    issues.push('请核对文字位置和字号');
  }
  if (!issues.length) issues.push(...inspectLayout(data));
  return { ok: issues.length === 0, issues };
}

function createProjects(root) {
  if (typeof root !== 'string' || !root.trim()) throw new Error('缺少个人工程目录');
  const base = path.resolve(root);
  const index = path.join(base, '.projects.json');
  fs.mkdirSync(base, { recursive: true, mode: 0o700 });
  const identity = fs.lstatSync(base);
  if (!identity.isDirectory()) throw new Error('个人工程目录无效');

  function verifyRoot() {
    const current = fs.lstatSync(base);
    if (!current.isDirectory() || current.dev !== identity.dev || current.ino !== identity.ino) throw new Error('个人工程目录已变化');
  }

  function validDir(dir) {
    return typeof dir === 'string' && dir !== base && path.dirname(dir) === base && path.resolve(dir) === dir &&
      !!fs.lstatSync(dir, { throwIfNoEntry: false })?.isDirectory();
  }

  function read() {
    verifyRoot();
    const info = fs.lstatSync(index, { throwIfNoEntry: false });
    if (!info) return [];
    if (!info.isFile() || info.nlink !== 1) throw new Error('工程记录文件无效');
    const rows = JSON.parse(fs.readFileSync(index, 'utf8'));
    if (!Array.isArray(rows) || !rows.every(row => validId(row?.id) && object(row.data) && typeof row.folder === 'string' &&
        row.folder === path.basename(row.folder) && !['', '.', '..'].includes(row.folder))) throw new Error('工程记录损坏');
    return rows;
  }

  function save({ dir, data, status, rating, comment = '' }) {
    const rows = read();
    if (!validDir(dir)) throw new Error('请选择本人目录下的工程');
    if (!object(data) || !['draft', 'delivered', 'rated'].includes(status)) throw new Error('工程数据或状态无效');
    if (status !== 'draft') {
      const result = check(data);
      if (!result.ok) throw new Error(result.issues.join('，'));
    }
    if (status === 'rated' ? !inRange(rating, 1, 5) : rating != null) throw new Error('评价须为 1 至 5 的整数且仅用于已评价工程');
    if (typeof comment !== 'string') throw new Error('评语须为文字');
    if (status !== 'rated' && comment) throw new Error('请在评价时填写评语');
    const folder = path.basename(dir);
    const prior = rows.find(row => row.folder === folder);
    if (status === 'rated' && (!['delivered', 'rated'].includes(prior?.status) ||
        !isDeepStrictEqual(prior.data, JSON.parse(JSON.stringify(data))))) throw new Error('请先交付此版本再评价');
    let id = prior?.id;
    if (!id) {
      do { id = randomBytes(4).toString('hex'); } while (rows.some(row => row.id === id));
    }
    const record = { id, folder, data, status, rating: rating ?? null, comment };
    write([record, ...rows.filter(row => row.id !== id)]);
    return { id };
  }

  function write(rows) {
    const contents = JSON.stringify(rows);
    const temp = `${index}.${randomBytes(8).toString('hex')}`;
    const fd = fs.openSync(temp, 'wx', 0o600);
    try {
      try { fs.writeFileSync(fd, contents); } finally { fs.closeSync(fd); }
      fs.renameSync(temp, index);
    } catch (error) {
      fs.rmSync(temp, { force: true });
      throw error;
    }
  }

  function forgetRatings() {
    const rows = read();
    let count = 0;
    for (const row of rows) {
      if (row.status !== 'rated') continue;
      Object.assign(row, { status: 'delivered', rating: null, comment: '' });
      count++;
    }
    if (count) write(rows);
    return count;
  }

  function list() {
    return read().filter(row => validDir(path.join(base, row.folder)))
      .map(({ id, data, status, rating }) => ({ id, title: data.title, school: data.school, status, rating }));
  }

  function get(id) {
    if (!validId(id)) return null;
    const row = read().find(item => item.id === id.toLowerCase());
    if (!row) return null;
    const dir = path.join(base, row.folder);
    if (!validDir(dir)) return null;
    const { data, status, rating, comment } = row;
    return { data, dir, status, rating, comment };
  }

  function preferences() {
    const counts = { A: 0, B: 0, C: 0 };
    for (const { data, folder, status, rating } of read()) {
      if (status === 'rated' && inRange(rating, 4, 5) && Object.hasOwn(counts, data.style) && validDir(path.join(base, folder))) counts[data.style]++;
    }
    const [style, second] = Object.keys(counts).sort((a, b) => counts[b] - counts[a]);
    if (counts[style] === counts[second]) return {};
    return { style, summary: `你给过高分的作品中，${style} 风格最多（${counts[style]} 件）。` };
  }

  return { save, list, get, check, preferences, forgetRatings };
}

module.exports = { createProjects };
