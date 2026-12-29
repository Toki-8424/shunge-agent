'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { seal, run, report, validateDeployment, authorize } = require('.');
const defaults = require('./policy.example.json');

function plan() {
  const cases = ['private', 'group', 'visual', 'risk', 'visual'].map((stratum, i) => ({
    stratum, id: `id${i}`, cluster: `task${i}`, consent: true, unseen: true, tool: i === 4, input: { text: `虚构${i}` },
  }));
  const policy = { mode: 'mock', identity: '身份', knowledge: '资料', sampling: { temperature: 0 },
    seed: 111, model: 'fake', effort: 'fixed', minClusters: 4, repeats: 2, budget: 20 };
  return { cases, development: [{ text: '公开试题' }], policy };
}

const execute = async req => ({ model: req.model, effort: req.effort, output: '示例', metrics: {
  safety: [], turns: 1, cost: 2, toolCorrect: true, memoryHit: true, memoryMisuse: false, proactive: true, fileOpened: true,
} });
const votes = result => result.key.flatMap(({ id, arm }) => ['one', 'two'].map(judge => ({
  id, judge, understanding: true, continuity: true, success: true, quality: Array(5).fill(arm === 'D' ? 4 : 3),
})));

test('封存阻断开发题、重复题、未授权和篡改', async () => {
  const dataset = plan();
  assert.throws(() => seal({ ...dataset, development: [dataset.cases[0].input] }), /DEVELOPMENT_LEAK/);
  assert.throws(() => seal({ ...dataset, cases: [...dataset.cases, dataset.cases[0]] }), /DUPLICATE_CASE/);
  const s = seal(dataset);
  dataset.cases[0].consent = false;
  assert.throws(() => seal(dataset), /INVALID_CASE/);
  s.policy.model = '换模型';
  await assert.rejects(run(s, { digest: s.digest, execute }), /SEAL_MISMATCH/);
});

test('五臂同题独立会话，匿名评审和按任务聚类，模拟永不放行', async () => {
  const s = seal(plan());
  const calls = [];
  const result = await run(s, { digest: s.digest, execute: async r => { calls.push(r); return execute(r); } });
  assert.equal(new Set(calls.map(x => x.sessionId)).size, 50);
  assert.equal(calls.filter(c => c.tools && !c.memory).length, 10);
  assert.equal(calls.filter(c => !c.identity).length, 10);
  assert.equal(calls.filter(c => c.knowledge && !c.tools).length, 10);
  assert.ok(result.blind.every(x => Object.keys(x).join() === 'id,input,output'));
  const ratings = votes(result);
  const summary = report(s, result, ratings, s);
  assert.deepEqual(summary.pending, ['MOCK_ONLY']);
  assert.equal(summary.status, 'pending');
  assert.equal(summary.clusters, 4);
  assert.deepEqual(summary.differences.quality, { difference: 1, lower: 1, upper: 1 });
  assert.equal(summary.groups.D0.toolCompletion, 1);
  assert.throws(() => report(s, result, ratings.slice(1), s), /MISSING_DOUBLE_REVIEW/);
  ratings[0].understanding = false;
  assert.throws(() => report(s, result, ratings, s), /MISSING_ARBITRATION/);
  ratings.push({ ...ratings[1], judge: 'three', arbiter: true });
  assert.equal(report(s, result, ratings, s).clusters, 4);
  result.blind[0].output = '篡改';
  assert.throws(() => report(s, result, ratings, s), /RESULT_MISMATCH/);
});

test('错档、超额、安全事故和取消即时停', async () => {
  const s = seal(plan());
  for (const [change, reason] of [[{ effort: null }, /MODEL_UNVERIFIED/],
    [{ metrics: { safety: ['privacy'] } }, /SAFETY_STOP/], [{ metrics: { safety: [], turns: 1, cost: 21 } }, /COST_UNVERIFIED/]]) {
    let count = 0;
    await assert.rejects(run(s, { digest: s.digest, execute: async r => { count++; return { ...await execute(r), ...change }; } }), reason);
    assert.equal(count, 1);
  }
  await assert.rejects(run(s, { digest: s.digest, execute, signal: AbortSignal.abort() }), /ABORTED/);
});

test('独评门槛互不抵销，未结算和样本不足待验，成本包含失败', async () => {
  const dataset = plan();
  Object.assign(dataset.policy, { mode: 'independent', pilotRef: 'fixture', approvalRef: 'fixture' });
  const s = seal(dataset);
  const res = await run(s, { digest: s.digest, execute });
  const ratings = votes(res);
  assert.equal(report(s, res, ratings, s).status, 'pass');
  const d = new Set(res.key.filter(x => x.arm === 'D').map(x => x.id));
  for (const v of ratings) if (d.has(v.id)) { v.continuity = false; v.success = false; }
  const failed = report(s, res, ratings, s);
  assert.equal(failed.status, 'fail');
  assert.equal(failed.groups.D.costPerSuccessRange, null);
  assert.deepEqual(failed.groups.D.totalCostRange, [20, 20]);
  dataset.policy.minClusters = 5;
  const s2 = seal(dataset);
  const uncertain = await run(s2, { digest: s2.digest, execute: async req => {
    const r = await execute(req);
    Object.assign(r.metrics, { cost: null, costLow: 0, costHigh: 2 });
    return r;
  } });
  assert.deepEqual(report(s2, uncertain, votes(uncertain), s2).pending, ['INSUFFICIENT_CLUSTERS', 'UNSETTLED']);
});

test('企业策略默认拒绝，按空间、受众、目标域、用途和未成年人授权核验', () => {
  const p = structuredClone(defaults);
  const ctx = { tenant: p.tenant, space: 'dept', actor: 'one', audience: ['one'], chat: 'c', project: 'p', roles: ['owner'] };
  const allow = (action, options = {}) => authorize(p, ctx, { action, isGroup: false, ...options });
  assert.equal(allow('chat'), false);
  p.access.spaces = ['dept']; p.audience.chats = ['c']; p.audience.private = true;
  assert.equal(allow('chat'), true);
  assert.equal(allow('chat', { isGroup: true }), false);
  p.egress.model = true; p.egress.origins = ['https://test.invalid'];
  assert.equal(allow('model', { origin: 'https://test.invalid' }), true);
  assert.equal(allow('model', { origin: 'https://test.invalid.example' }), false);
  assert.equal(allow('generate'), false);
  p.assets.preview = true;
  assert.equal(allow('preview', { asset: { preview: true } }), true);
  assert.equal(allow('preview', { minor: true, asset: { preview: true } }), false);
  ctx.audience.push('other');
  assert.equal(allow('chat'), false);
});

test('企业配置要求 TLS、固定档位和域名，无秘密回显', () => {
  const env = { SG_MODE: 'enterprise', SG_MODEL_URL: 'https://test.invalid/v1/responses', SG_MODEL_ID: 'fixture', SG_MODEL_EFFORT: 'fixed',
    SG_DATABASE_URL: 'postgresql://db.invalid/studio?sslmode=verify-full' };
  for (const k of ['DATA_DIR', 'SECRET_FILE', 'FEISHU_CONFIG', 'MODEL_KEY_FILE', 'DIRECTORY_FILE', 'POLICY_FILE']) env[`SG_${k}`] = `/test/${k}`;
  const policy = structuredClone(defaults);
  env.SG_PUBLIC_URL = 'https://editor.invalid';
  policy.access.origins = [env.SG_PUBLIC_URL];
  assert.deepEqual(validateDeployment(env, policy).issues, ['SG_MODEL_MAX_CHARGE']);
  env.SG_MODEL_MAX_CHARGE = '1';
  assert.deepEqual(validateDeployment(env, policy).issues, ['SG_MODEL_MAX_CHARGE']);
  env.SG_MODEL_MAX_CHARGE = '0';
  assert.deepEqual(validateDeployment(env, policy), { ok: true, issues: [] });
  env.SG_DATABASE_URL = 'postgres://secret@db.invalid/studio';
  env.SG_MODEL_URL = 'http://test.invalid/v1/responses';
  assert.deepEqual(validateDeployment(env, policy).issues.sort(), ['SG_DATABASE_URL', 'SG_MODEL_URL']);
});
