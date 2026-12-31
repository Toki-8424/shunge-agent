'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join, dirname, basename } = require('node:path');
const { createHash } = require('node:crypto');
const JSZip = require('jszip');
const { auditFile, build, verify } = require('.');

async function fixture(t) {
  const base = await fs.realpath(tmpdir());
  const dir = await fs.mkdtemp(join(base, 'studio-mock-release-'));
  t.after(async () => {
    const target = await fs.realpath(dir);
    assert.ok(target === dir && dirname(target) === base && basename(target).startsWith('studio-mock-release-'));
    await fs.rm(target, { recursive: true });
  });
  for (const folder of ['design', 'editor', 'ledger', 'memory', 'search', 'store', 'admin', 'eval', 'release']) {
    await fs.mkdir(join(dir, folder));
    await fs.writeFile(join(dir, folder, 'index.js'), 'module.exports={}');
  }
  for (const f of ['gateway.js', 'runtime.js', 'outbox.js', 'actions.js', 'tools.js', 'model.js', 'identity.md', 'config.js', 'material.js', 'projects.js', 'feishu.js',
    'group-brain.js', 'group-context.js', 'group-input.js', 'group-ocr.js', 'group-ocr.m', 'group-vision.js', 'style-catalog.js', 'style-runtime.js', 'style-session.js', 'team-binding.js', 'team-queue.js', 'team-tools.js', 'design/style.js']) {
    await fs.writeFile(join(dir, f), 'fixture');
  }
  const p = { name: 'fixture', version: '1.0.0', private: true, scripts: {}, dependencies: {} };
  await fs.writeFile(join(dir, 'package.json'), JSON.stringify(p));
  await fs.writeFile(join(dir, 'package-lock.json'), JSON.stringify({ ...p, lockfileVersion: 3, packages: { '': p } }));
  return dir;
}

test('拒绝私有路径、仓库、二进制、可疑凭据和软链接，依赖不入包', async t => {
  for (const path of ['../private', 'data/settings.json', '.git/config', 'node_modules/fake.js', 'store/export.zip']) {
    assert.throws(() => auditFile(path, Buffer.from('fixture')), /NOT_ALLOWLISTED/);
  }
  assert.throws(() => auditFile('model.js', Buffer.from([0])), /NON_SOURCE/);
  const name = ['app', 'Secret'].join('');
  assert.throws(() => auditFile('model.js', Buffer.from(name + ':' + JSON.stringify('fixture-'.repeat(3)))), /POSSIBLE_SECRET/);
  const dir = await fixture(t);
  await fs.mkdir(join(dir, 'node_modules'));
  assert.deepEqual((await build(dir)).omitted, ['node_modules']);
  await fs.symlink(join(dir, 'gateway.js'), join(dir, 'config.test.js'));
  await assert.rejects(build(dir), /NOT_ALLOWLISTED/);
  const second = await fixture(t);
  await fs.writeFile(join(second, 'private.txt'), 'fixture');
  await assert.rejects(build(second), /NOT_ALLOWLISTED/);
});

test('可复现构建，拒绝包或条目篡改，故障后先停候选再核旧包与事件水位', async t => {
  const dir = await fixture(t);
  const a = await build(dir);
  assert.deepEqual((await build(dir)).bytes, a.bytes);
  await fs.writeFile(join(dir, 'README.md'), 'candidate', { flag: 'wx' });
  const b = await build(dir);
  await assert.rejects(verify(b.bytes, a.digest), /HASH_MISMATCH/);
  const zip = await JSZip.loadAsync(b.bytes);
  zip.file('README.md', 'tampered');
  const tampered = await zip.generateAsync({ type: 'nodebuffer' });
  await assert.rejects(verify(tampered, createHash('sha256').update(tampered).digest('hex')), /ENTRY_MISMATCH/);
  const receipts = new Set(['m1']);
  let active = null;
  const switchTo = async candidate => {
    assert.equal(active, null);
    await verify(candidate.bytes, candidate.digest);
    active = candidate.digest;
  };
  await switchTo(b);
  receipts.add('m2');
  active = null; // failed health check, stopped before replay
  await switchTo(a);
  const replay = ['m1', 'm2', 'm3'].filter(id => !receipts.has(id));
  assert.equal(active, a.digest);
  assert.deepEqual(replay, ['m3']);
});
