'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const { join, dirname, basename } = require('node:path');
const { randomBytes, createHash } = require('node:crypto');
const sharp = require('sharp');
const { admin, context, normalizeMask } = require('.');

test('局部编辑蒙版只接受无损纯黑白双区 PNG，白改黑保', async () => {
  const image = raw => sharp(Buffer.from(raw), { raw: { width: 2, height: 1, channels: 4 } });
  const black = [0, 0, 0, 255], white = [255, 255, 255, 255];
  const valid = [...black, ...white];
  const result = await normalizeMask(await image(valid).png().toBuffer());
  assert.deepEqual(await sharp(result).raw().toBuffer(), Buffer.from(valid));
  for (const pixel of [black, [128, 128, 128, 255], [255, 0, 0, 255], [255, 255, 255, 128], [0, 0, 0, 0]]) {
    await assert.rejects(normalizeMask(await image([...black, ...pixel]).png().toBuffer()), /INVALID_MASK/);
  }
  await assert.rejects(normalizeMask(await image([...white, ...white]).png().toBuffer()), /INVALID_MASK/);
  await assert.rejects(normalizeMask(await image(valid).jpeg().toBuffer()), /INVALID_MASK/);
});
const { openStore } = require('../store');
const { createMemory } = require('../memory');

test('临时 PGlite 管理入口从入库、改权到删除后恢复，保留撤销记录', async t => {
  const base = await fs.realpath(__dirname);
  const dir = await fs.mkdtemp(join(base, '.fixture-'));
  t.after(async () => {
    const resolved = await fs.realpath(dir);
    assert.ok(dirname(resolved) === base && basename(resolved).startsWith('.fixture-') && resolved === dir);
    await fs.rm(resolved, { recursive: true });
  });
  const key = randomBytes(32);
  const config = { mode: 'personal' };
  const ctx = context(config);
  const make = () => openStore({ dir: 'memory://', key: Buffer.from(key) });
  let db = await make();
  t.after(async () => db.close());
  const exec = (action, data = {}) => admin({ db, config }, { action, confirm: action, evidence: 'fixture', ...data });
  const read = async file => JSON.parse(await fs.readFile(file));
  const file = join(dir, 'sample.png');
  const bytes = await sharp({ create: { width: 120, height: 150, channels: 3, background: '#adefee' } }).png().toBuffer();
  await fs.writeFile(file, bytes, { mode: 0o600 });
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  const rights = { view: true, store: true, edit: true, sourceExport: true, model: false, media: false };
  const data = { file, title: '蓝绿色', source: 'fixture', minor: false, rights, sha256 };
  await assert.rejects(exec('asset-add', { ...data, minor: true }), /MINOR_DENIED/);
  await assert.rejects(exec('asset-add', { ...data, sha256: 'bad' }), /HASH_MISMATCH/);
  const { id, rev } = await exec('asset-add', data);
  const m = createMemory({ db });
  const asset = (await db.get(ctx, 'asset', id)).value;
  assert.equal(asset.blobId, id);
  assert.equal((await m.search(ctx, { query: '蓝绿色', purpose: 'edit' }))[0].id, id);
  const copy = join(dir, 'copy.png');
  assert.equal((await exec('asset-export', { id, out: copy })).sha256, sha256);
  assert.equal((await fs.stat(copy)).mode & 0o777, 0o600);
  await assert.rejects(exec('asset-export', { id, out: copy }), { code: 'EEXIST' });
  await exec('asset-rights', { id, ifRev: rev, rights: { ...rights, edit: false, sourceExport: false, model: true, media: true } });
  const amended = (await db.get(ctx, 'asset', id)).value.rights;
  assert.ok(amended.model && amended.media);
  await assert.rejects(exec('asset-export', { id, out: join(dir, 'blocked.png') }), /DENIED/);
  assert.equal((await m.search(ctx, { query: '蓝绿色', purpose: 'edit' })).length, 0);
  const rating = { version: 'v1', score: 5, feature: '短标题', direction: 1 };
  const r = await exec('rate', { data: rating });
  assert.ok(r.eventId);
  await exec('rate', { data: { ...rating, score: 2, direction: -1, supersedes: r.eventId } });
  assert.equal((await m.preferences(ctx))[0].count, 1);
  await exec('withdraw', { id: r.id });
  const prefs = join(dir, 'prefs.json');
  await exec('preferences', { out: prefs });
  assert.deepEqual(await read(prefs), []);
  const pc = context(config, null, 'open-day');
  await db.put(pc, 'project', pc.project, { id: pc.project, head: 'v1' });
  await db.put(pc, 'version', 'v1', { id: 'v1', project: pc.project, parents: [], doc: { title: '演示' } }, { scope: 'project' });
  const audit = join(dir, 'audit.json');
  await exec('version-audit', { out: audit, project: pc.project });
  assert.equal((await read(audit)).headMissing, false);
  const backup = join(dir, 'backup.enc'), guards = join(dir, 'guards.enc');
  const backupHash = (await exec('backup', { out: backup })).sha256;
  await assert.rejects(exec('asset-delete', { id, ifRev: rev }), /STALE/);
  await assert.rejects(exec('asset-delete', { id, ifRev: rev + 1, confirm: '' }), /CONFIRM_REQUIRED/);
  await exec('asset-delete', { id, ifRev: rev + 1 });
  const guardsHash = (await exec('safeguards', { out: guards })).sha256;
  await db.close(); db = await make();
  await exec('restore', { backup, backupHash, guards, guardsHash });
  assert.equal(await db.readBlob(ctx, asset.original), null);
  assert.equal(await db.readBlob(ctx, asset.blobId), null);
  assert.equal(await db.get(ctx, 'asset', id), null);
  assert.equal(await db.get(ctx, 'visual', id), null);
  assert.equal((await db.get(pc, 'version', 'v1')).value.doc.title, '演示');
});

test('企业身份及受众取自目录，不能在请求中冒领角色或跨空间', async () => {
  const policy = structuredClone(require('../eval/policy.example.json'));
  policy.audience = { private: true, group: false, chats: ['c'] };
  policy.access.spaces = ['s'];
  const binding = { tenant: policy.tenant, space: 's', chat: 'c', actor: 'a' };
  const config = { mode: 'enterprise', policy, directory: [{ tenant: policy.tenant, space: 's', aclRev: 1,
    members: { a: ['editor'] }, chats: { c: ['a'] }, privateChats: ['c'] }] };
  assert.throws(() => context(config, { ...binding, space: 't' }), /DENIED/);
  assert.deepEqual(context(config, { ...binding, roles: ['owner'] }).roles, ['editor']);
  await assert.rejects(admin({ db: { authorize: async () => true }, config, binding },
    { action: 'backup', roles: ['admin'] }), /DENIED/);
});

test('目录同步只接受已配置且版本更高的目录，旧权限立即失效', async t => {
  const db = await openStore({ dir: 'memory://', key: randomBytes(32), strict: true });
  t.after(() => db.close());
  const policy = structuredClone(require('../eval/policy.example.json'));
  policy.audience = { private: true, group: false, chats: ['c'] };
  policy.access.spaces = ['s'];
  const binding = { tenant: policy.tenant, space: 's', chat: 'c', actor: 'a' };
  const old = { tenant: policy.tenant, space: 's', aclRev: 1, members: { a: ['admin'], b: ['editor'] },
    chats: { c: ['a'], d: ['b'] }, privateChats: ['c', 'd'] };
  await db.configureSpace(old);
  const config = { mode: 'enterprise', policy, directory: [old] };
  const previous = context(config, binding);
  const exec = () => admin({ db, config, binding }, { action: 'directory-sync', confirm: 'directory-sync', evidence: 'fixture',
    members: { a: ['owner'] } });
  await assert.rejects(exec(), /STALE/);
  config.directory = [{ ...old, aclRev: 2, members: { a: ['admin'] }, chats: { c: ['a'] }, privateChats: ['c'] }];
  assert.deepEqual(await exec(), { aclRev: 2 });
  await assert.rejects(db.authorize(previous), /DENIED/);
  assert.deepEqual((await db.directory(binding)).members, { a: ['admin'] });
});
